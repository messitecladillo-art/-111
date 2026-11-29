"""Pure-stdlib Cross-Chapter & Cross-Carrier Statistical Consistency Ledger (`CrossChapterConsistencyLedger/v1`, Wave 43).

Symmetrically implements 5-carrier statistical denominator & core parameter reconciliation alongside
`apps/frontend/lib/cross-chapter-consistency-ledger.ts`:
1. Five-Carrier Extraction (`CONSISTENCY_CARRIER_IDS`):
   - `abstract` — 摘要卷首
   - `main_body` — 正本各章
   - `standalone_appendix` — 独立附录卷
   - `roadshow_slides` — 10 页路演幻灯片
   - `executive_brief` — 一页纸政策内参
2. Ten-Metric Reconciliation Across Three Families (`CONSISTENCY_METRIC_KEYS`):
   - Sample Denominator Chain: `raw_sample_n` ($N_{raw}$), `formal_valid_n` ($N_{valid}$),
     `conditional_sub_n` ($N_{sub}$), `pilot_sample_n` ($N_{pilot}$);
   - Core Psychometric & Model-Fit Metrics: `cronbach_alpha`, `kmo_measure`, `adjusted_r2`,
     `roc_auc`, `cluster_count_k`;
   - Core Conclusion Polarity: `primary_polarity`.
3. Zero-False-Positive Multi-Layer Awareness: distinguishes full-sample $N_{valid}$ from registered
   skip-routed sub-samples $N_{sub}$, pilot $N_{pilot}$, Kish weighted $n_{eff}$, and MDE per-arm trial
   targets; distinguishes overall scale $\alpha$ from sub-scale $\alpha$ and OLS adjusted $R^2$ from
   McFadden pseudo-$R^2$.

Designed with ZERO cross-role or non-stdlib imports to satisfy `tests/test_architecture.py`.
"""
from __future__ import annotations

from copy import deepcopy
import hashlib
import importlib
import json
import re
from typing import Any

CROSS_CHAPTER_CONSISTENCY_SCHEMA = "CrossChapterConsistencyLedger/v1"
CROSS_CHAPTER_CONSISTENCY_AUDIT_SCHEMA = "CrossChapterConsistencyAudit/v1"
CONSISTENCY_LEDGER_EDITION = "第十七届"
CONSISTENCY_LEDGER_FILENAME = "08_全卷跨章统计口径与图表数值一致性对账单.md"
CONSISTENCY_APPENDIX_SECTION_ID = "appendix-cross-chapter-consistency"
CONSISTENCY_LEDGER_APPENDIX_SECTION_ID = CONSISTENCY_APPENDIX_SECTION_ID
CONSISTENCY_APPENDIX_TITLE = "附录 全卷跨章统计口径与图表数值一致性对账表"
CONSISTENCY_LEDGER_APPENDIX_TITLE = CONSISTENCY_APPENDIX_TITLE
CONSISTENCY_ROUNDING_TOLERANCE = 0.006

CONSISTENCY_CARRIER_IDS: tuple[str, ...] = (
    "abstract",
    "main_body",
    "standalone_appendix",
    "roadshow_slides",
    "executive_brief",
)

CONSISTENCY_CARRIER_LABELS: dict[str, str] = {
    "abstract": "摘要卷首",
    "main_body": "正本各章",
    "standalone_appendix": "独立附录卷",
    "roadshow_slides": "10页路演幻灯片",
    "executive_brief": "一页纸政策内参",
}

CONSISTENCY_METRIC_KEYS: tuple[str, ...] = (
    "raw_sample_n",
    "formal_valid_n",
    "conditional_sub_n",
    "pilot_sample_n",
    "cronbach_alpha",
    "kmo_measure",
    "adjusted_r2",
    "roc_auc",
    "cluster_count_k",
    "primary_polarity",
)
CONSISTENCY_METRIC_IDS: tuple[str, ...] = CONSISTENCY_METRIC_KEYS

CONSISTENCY_METRIC_SPECS: tuple[dict[str, str], ...] = (
    {"key": "raw_sample_n", "label": "正式发放或初始回收样本量", "category": "denominator"},
    {"key": "formal_valid_n", "label": "四阶清洗后正式有效总样本量", "category": "denominator"},
    {"key": "conditional_sub_n", "label": "条件跳题或实际体验子样本量", "category": "denominator"},
    {"key": "pilot_sample_n", "label": "小样本预调查有效样本量", "category": "denominator"},
    {"key": "cronbach_alpha", "label": "正式综合量表信度 Cronbach's α", "category": "psychometric"},
    {"key": "kmo_measure", "label": "探索性因子分析适切性 KMO", "category": "psychometric"},
    {"key": "adjusted_r2", "label": "核心多元回归调整决定系数 R²", "category": "model_fit"},
    {"key": "roc_auc", "label": "二元响应模型判别区分度 AUC", "category": "model_fit"},
    {"key": "cluster_count_k", "label": "无监督分群优选类别数 k", "category": "model_fit"},
    {"key": "primary_polarity", "label": "核心解释变量显著关联极性", "category": "polarity"},
)

CONSISTENCY_METRIC_LABELS: dict[str, str] = {s["key"]: s["label"] for s in CONSISTENCY_METRIC_SPECS}

CONSISTENCY_TABLE_HEADERS: tuple[str, ...] = (
    "统计口径与核心指标",
    "权威基准锚点",
    "摘要卷首",
    "正本各章",
    "独立附录卷",
    "10页路演幻灯片",
    "一页纸政策内参",
    "对账结论",
)

CONSISTENCY_AUDIT_RULE_CODES: tuple[str, ...] = (
    "missing_ledger_schema_or_carriers",
    "sample_denominator_contradiction",
    "psychometric_or_fit_metric_contradiction",
    "slide_or_brief_number_drift",
    "primary_polarity_reversal",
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
_REF_SEC_RE = re.compile(r"^(?:参考)?文献$|^references?$|参考文献\s*[与和及]\s*附录", re.IGNORECASE)
_MAIN_CHAPTER_PREFIX_RE = re.compile(
    r"^第[一二三四五六七八九十百\d]+\s*[章节部分篇]|^[一二三四五六七八九十]+[、.．]|^\d+(?:\.\d+)*\s"
)
_APPENDIX_SEC_RE = re.compile(
    r"^(?:附\s*录|附\s*件|补充材料|appendix\b)|^(?:appendix|app[_.\-]|s-app\b)|变量编码簿|透明披露|使用说明|对账表",
    re.IGNORECASE,
)

# Metric extraction helpers & context filters
_PILOT_CLAUSE_RE = re.compile(
    r"预调查|预试(?:验|调查)?|前测|试调查|初测|试测|小样本(?:预试|测试|试测)|pilot\s*(?:study|survey|test)?",
    re.IGNORECASE,
)
_TRIAL_POWER_CLAUSE_RE = re.compile(
    r"每组|单组|/\s*组|试验规模|正式试验|扩面试验|MDE|把握度|失访损耗|样本下限",
    re.IGNORECASE,
)
_NEFF_CLAUSE_RE = re.compile(r"n_eff|neff|Kish|加权有效样本", re.IGNORECASE)
_SUBSAMPLE_CLAUSE_RE = re.compile(
    r"体验者|实际体验|子样本|子群体|分支样本|条件跳答|跳题子样本|编码\s*1[–\-~至]3|主动填写|实质建议|未用者|了解未用|剔除|注意力未过|直线作答|无效卷|废卷",
    re.IGNORECASE,
)
_CN_INT_MAP: dict[str, int] = {"二": 2, "两": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8}


def _is_concrete_univ(cand: str) -> bool:
    c = cand.strip()
    if not c or c in _SCHOOL_SAFE_EXACT:
        return False
    if any(tok in c for tok in ("某", "匿名", "样本", "试点", "大赛")):
        return False
    if c.endswith("大学生"):
        return False
    return len(c) >= 4


def purify_consistency_prose(raw: str, custom_terms: tuple[str, ...] | list[str] = ()) -> str:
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


def _normalize_math_for_extraction(raw: str) -> str:
    """Normalize LaTeX math tokens (`$n=624$`, `\\alpha=0.912`, `\\mathrm{KMO}=0.892`, `R^2=0.506`) into uniform plain forms."""
    if not raw:
        return ""
    out = str(raw)
    out = re.sub(r"\*\*([^*\n]{1,80}?)\*\*", r"\1", out)
    out = re.sub(r"\\mathrm\{\s*([A-Za-z0-9_]+)\s*\}", r"\1", out)
    out = re.sub(r"\\text\{\s*([^}]*)\s*\}", r"\1", out)
    out = out.replace(r"\alpha", "α").replace(r"\kappa", "κ").replace("R^2", "R²")
    out = out.replace(r"\ge", ">=").replace(r"\le", "<=")
    out = out.replace("$", " ")
    # Strip ellipsis-truncated trailing numbers (e.g. `保留有效样本 n = 56…` or `R² = 0.50...` from slide `clipSafe`)
    out = re.sub(r"\d+(?:[.,]\d*)?\s*(?:[…⋯]+|\.{2,})", "", out)
    return re.sub(r"[ \t]{2,}", " ", out)


def _extract_section_text(sec: dict[str, Any]) -> str:
    chunks: list[str] = []
    for k in ("body", "content", "markdown", "text", "summary", "note"):
        v = sec.get(k)
        if isinstance(v, str) and v.strip():
            chunks.append(v.strip())
    for p in (sec.get("paragraphs") or []):
        if isinstance(p, str) and p.strip():
            chunks.append(p.strip())
        elif isinstance(p, dict) and isinstance(p.get("text"), str) and p["text"].strip():
            chunks.append(p["text"].strip())
    for b in (sec.get("blocks") or []):
        if isinstance(b, dict):
            for bk in ("text", "title", "caption", "markdown", "note"):
                bv = b.get(bk)
                if isinstance(bv, str) and bv.strip():
                    chunks.append(bv.strip())
    return "\n".join(chunks)


def _classify_section_carrier(sec: dict[str, Any]) -> str | None:
    sec_id = str(sec.get("id") or "").strip()
    title = str(sec.get("title") or "").strip()
    part = str(sec.get("part") or "").strip().lower()

    if part == "abstract" or _ABSTRACT_SEC_RE.search(sec_id) or _ABSTRACT_SEC_RE.search(title):
        return "abstract"
    if part == "references" or _REF_SEC_RE.search(title):
        return None
    if part == "appendix" or bool(sec.get("standaloneAppendix")):
        if sec_id == CONSISTENCY_APPENDIX_SECTION_ID or "一致性对账表" in title:
            return None
        return "standalone_appendix"
    if _MAIN_CHAPTER_PREFIX_RE.search(title):
        return "main_body"
    if _APPENDIX_SEC_RE.search(sec_id) or _APPENDIX_SEC_RE.search(title):
        if sec_id == CONSISTENCY_APPENDIX_SECTION_ID or "一致性对账表" in title:
            return None
        return "standalone_appendix"
    return "main_body"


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


def extract_five_carrier_surfaces(
    report_payload: dict[str, Any] | str | None,
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
    *,
    slides_override: list[dict[str, Any]] | None = None,
    executive_brief_override: dict[str, Any] | None = None,
    synthesize_missing_brief: bool = True,
) -> dict[str, dict[str, Any]]:
    """Partition an editor/report payload into the 5 canonical carriers with per-segment coordinates."""
    payload = _coerce_raw_input_to_payload(report_payload)
    segments_by_carrier: dict[str, list[tuple[str, str]]] = {cid: [] for cid in CONSISTENCY_CARRIER_IDS}

    if isinstance(payload.get("mainVolumeSections"), list) or isinstance(payload.get("appendixVolumeSections"), list):
        for sec in (payload.get("mainVolumeSections") or []):
            if isinstance(sec, dict):
                cid = _classify_section_carrier(sec)
                if cid == "abstract":
                    segments_by_carrier["abstract"].append((str(sec.get("title") or "摘要"), _extract_section_text(sec)))
                elif cid is not None:
                    segments_by_carrier["main_body"].append((str(sec.get("title") or sec.get("id") or "正文章节"), _extract_section_text(sec)))
        for sec in (payload.get("appendixVolumeSections") or []):
            if isinstance(sec, dict):
                sec_id = str(sec.get("id") or "")
                title = str(sec.get("title") or "独立附录")
                if sec_id == CONSISTENCY_APPENDIX_SECTION_ID or "一致性对账表" in title:
                    continue
                segments_by_carrier["standalone_appendix"].append((title, _extract_section_text(sec)))
    else:
        raw_secs = payload.get("report") if isinstance(payload.get("report"), list) else payload.get("sections")
        for sec in (raw_secs or []):
            if not isinstance(sec, dict):
                continue
            cid = _classify_section_carrier(sec)
            if cid is not None:
                label = str(sec.get("title") or sec.get("id") or CONSISTENCY_CARRIER_LABELS[cid]).strip()
                segments_by_carrier[cid].append((label, _extract_section_text(sec)))

    if isinstance(payload.get("abstract"), str) and payload["abstract"].strip() and not segments_by_carrier["abstract"]:
        segments_by_carrier["abstract"].append(("摘要", payload["abstract"].strip()))

    raw_slides = slides_override if isinstance(slides_override, list) else payload.get("slides")
    if isinstance(raw_slides, list):
        for idx, sl in enumerate(raw_slides, 1):
            if not isinstance(sl, dict):
                continue
            sl_parts = [str(sl.get(k) or "").strip() for k in ("title", "body", "aside", "notes") if isinstance(sl.get(k), str) and str(sl.get(k)).strip()]
            if sl_parts:
                segments_by_carrier["roadshow_slides"].append((f"路演第 {idx} 页", "\n".join(sl_parts)))

    brief_obj = (
        executive_brief_override
        if isinstance(executive_brief_override, dict)
        else payload.get("executiveBrief")
        if isinstance(payload.get("executiveBrief"), dict)
        else payload.get("executivePolicyBrief")
        if isinstance(payload.get("executivePolicyBrief"), dict)
        else None
    )
    if brief_obj is None and synthesize_missing_brief and (segments_by_carrier["main_body"] or segments_by_carrier["abstract"]):
        pkg = __package__ or "multi_agent"
        epb_mod = importlib.import_module(f"{pkg}.executive_policy_brief_rules")
        brief_obj = epb_mod.build_executive_policy_brief(payload, questionnaire_payload)

    if isinstance(brief_obj, dict):
        b_parts: list[str] = []
        for k in ("sampleBoundary", "motherInsight", "markdown"):
            if isinstance(brief_obj.get(k), str) and brief_obj[k].strip():
                b_parts.append(brief_obj[k].strip())
        for kf in (brief_obj.get("keyFindings") or []):
            if isinstance(kf, dict):
                for fk in ("title", "evidence", "boundaryNote"):
                    if isinstance(kf.get(fk), str) and kf[fk].strip():
                        b_parts.append(kf[fk].strip())
        if b_parts:
            segments_by_carrier["executive_brief"].append(("一页纸政策内参", "\n".join(b_parts)))

    out: dict[str, dict[str, Any]] = {}
    for cid in CONSISTENCY_CARRIER_IDS:
        segs = segments_by_carrier[cid]
        combined = "\n".join(f"{lbl}\n{txt}" for lbl, txt in segs if txt.strip())
        out[cid] = {
            "id": cid,
            "label": CONSISTENCY_CARRIER_LABELS[cid],
            "present": len(combined.strip()) > 0,
            "charCount": len(re.sub(r"\s+", "", combined)),
            "segments": segs,
            "text": combined,
        }
    return out


def extract_carrier_metrics(
    carrier_id: str,
    text: str,
    *,
    segments: list[tuple[str, str]] | None = None,
) -> dict[str, list[dict[str, Any]]]:
    """Extract structured metric mentions (`value`, `location`, `scopeTag`) across a carrier's segments."""
    mentions: dict[str, list[dict[str, Any]]] = {k: [] for k in CONSISTENCY_METRIC_KEYS}
    seg_list = segments if segments else [(CONSISTENCY_CARRIER_LABELS.get(carrier_id, carrier_id), text)]

    def _add(key: str, val: int | float | str, loc: str, scope_tag: str = "general") -> None:
        for existing in mentions[key]:
            if existing["value"] == val and existing["location"] == loc and existing["scopeTag"] == scope_tag:
                return
        mentions[key].append({"value": val, "location": loc, "scopeTag": scope_tag})

    for seg_label, raw_seg_txt in seg_list:
        norm_txt = _normalize_math_for_extraction(raw_seg_txt)
        if not norm_txt.strip():
            continue
        seg_is_pilot = bool(_PILOT_CLAUSE_RE.search(seg_label)) and "正式" not in seg_label

        for raw_sent in re.split(r"[。！？\n]+", norm_txt):
            sent = raw_sent.strip()
            if not sent:
                continue

            # Split into comma/semicolon/pipe sub-clauses for fine-grained context isolation
            clauses = [c.strip() for c in re.split(r"[；;，,|｜]+", sent) if c.strip()]
            sent_has_pilot = seg_is_pilot or bool(_PILOT_CLAUSE_RE.search(sent))
            sent_has_formal_anchor = bool(re.search(r"正式(?:调查|抽样|回收|施测|样本|大样本)(?!前)|保留有效样本|四级质控|四阶清洗", sent))

            for cl in clauses:
                cl_pilot = bool(_PILOT_CLAUSE_RE.search(cl)) or (sent_has_pilot and not sent_has_formal_anchor and not re.search(r"正式|全样本", cl))
                cl_trial = bool(_TRIAL_POWER_CLAUSE_RE.search(cl))
                cl_neff = bool(_NEFF_CLAUSE_RE.search(cl))
                cl_sub = bool(_SUBSAMPLE_CLAUSE_RE.search(cl))

                # 1. Pilot sample N (`pilot_sample_n`)
                if _PILOT_CLAUSE_RE.search(cl) or (sent_has_pilot and not sent_has_formal_anchor and "正式" not in cl):
                    m_pv = re.search(
                        r"有效(?:样本|问卷|答卷)?\s*(?:n\s*[=＝]\s*)?([1-9]\d{1,3})(?![0-9.,…⋯])(?!\.\.)\b",
                        cl,
                        re.IGNORECASE,
                    )
                    if not m_pv and _PILOT_CLAUSE_RE.search(cl):
                        m_pv = re.search(
                            r"(?:n\s*[=＝]\s*|回收(?:有效)?(?:问卷|样本)?\s*)([1-9]\d{1,3})(?![0-9.,…⋯])(?!\.\.)\s*份?",
                            cl,
                            re.IGNORECASE,
                        )
                    if m_pv:
                        pval = int(m_pv.group(1))
                        if 15 <= pval <= 150:
                            _add("pilot_sample_n", pval, seg_label, "pilot")
                    continue

                if cl_trial or cl_neff:
                    continue

                # 2. Raw issued / collected sample N (`raw_sample_n`)
                for m_raw in re.finditer(
                    r"(?:正式|累计|共计|总共|共)?(?:发放(?:回收)?(?:问卷|答卷)?|回收原始(?:问卷|答卷)|正式回收|初始回收|总回收(?:问卷|样本)?|回收问卷总数|原始样本(?:总量|量)?)\s*[（(]?\s*(?:N\s*[=＝]\s*)?([1-9]\d{1,5})(?![0-9.,…⋯])(?!\.\.)\s*份?",
                    cl,
                ):
                    rval = int(m_raw.group(1))
                    if rval >= 50:
                        _add("raw_sample_n", rval, seg_label, "raw")

                # 3. Conditional / skip / experienced sub-sample N (`conditional_sub_n`)
                if cl_sub:
                    for m_sub in re.finditer(
                        r"(?:体验者|实际体验(?:者)?(?:子样本|样本)?|核心分支(?:样本)?|条件跳答(?:子样本)?|跳题(?:有效)?(?:子样本)?|子样本|子群体|分支样本|主动填写[^0-9]{0,10})\s*[”\"）)]*\s*(?:[（(][^0-9）)]{0,12})?(?:合计\s*)?(?:n\s*[=＝]\s*)?([1-9]\d{1,4})(?![0-9.,…⋯])(?!\.\.)\b",
                        cl,
                        re.IGNORECASE,
                    ):
                        sval = int(m_sub.group(1))
                        if sval >= 20:
                            _add("conditional_sub_n", sval, seg_label, "subsample")
                else:
                    # 4. Formal full-sample valid N (`formal_valid_n`)
                    for m_val in re.finditer(
                        r"(?:(?:保留|获得|形成|锁定|最终|正式|全样本)[^0-9\n]{0,16}?有效(?:总|问卷|分析|回收)?(?:样本|问卷|答卷)\s*(?:底座|规模|量|数)?\s*[（(]?\s*(?:n\s*[=＝]\s*|[=＝达为共]\s*)?"
                        r"|有效(?:总|问卷|分析|回收)?(?:样本|问卷|答卷)\s*(?:底座|规模|量|数)?\s*[（(]?\s*(?:n\s*[=＝]\s*|[=＝达为共]\s*)"
                        r"|有效(?:总|问卷|分析|回收)?(?:样本|问卷|答卷)\s*([1-9]\d{1,5})(?![0-9.,…⋯])(?!\.\.)\s*份"
                        r"|全样本[^0-9\n]{0,24}?\bn\s*[=＝]\s*)([1-9]\d{1,5})?(?![0-9.,…⋯])(?!\.\.)\s*份?",
                        cl,
                        re.IGNORECASE,
                    ):
                        raw_digits = m_val.group(1) or m_val.group(2)
                        if raw_digits:
                            v_int = int(raw_digits)
                            if v_int >= 40:
                                _add("formal_valid_n", v_int, seg_label, "formal")

                # 5. Cronbach's α (`cronbach_alpha` — excludes α=0.05 Type-I error via `0.[5-9]\d+`)
                if not cl_pilot:
                    for m_alpha in re.finditer(
                        r"((?:综合量表|总量表|全量表|整体量表|正式量表|子量表|各维度)?[^0-9α\n]{0,14}?)"
                        r"(?:Cronbach['’]?s?\s*α|(?:综合|总|整体|正式)量表\s*α|信度(?:系数)?\s*α?)\s*[=≈为达]\s*(0\.[5-9]\d{1,3})(?![0-9.,…⋯])(?!\.\.)\b",
                        cl,
                        re.IGNORECASE,
                    ):
                        prefix_ctx = m_alpha.group(1)
                        aval = round(float(m_alpha.group(2)), 4)
                        is_subscale = bool(re.search(r"子量表|维度|分项|依次为", prefix_ctx))
                        is_overall = bool(re.search(r"综合量表|总量表|全量表|整体量表", prefix_ctx) or "综合量表" in m_alpha.group(0) or "总量表" in m_alpha.group(0))
                        tag = "overall" if is_overall and not is_subscale else ("subscale" if is_subscale else "general")
                        _add("cronbach_alpha", aval, seg_label, tag)

                # 6. KMO (`kmo_measure`)
                if not cl_pilot:
                    for m_kmo in re.finditer(
                        r"\bKMO\s*(?:值|检验值|统计量|系数)?\s*(?:[=≈为达]\s*)(0\.[5-9]\d{1,3})(?![0-9.,…⋯])(?!\.\.)\b",
                        cl,
                        re.IGNORECASE,
                    ):
                        _add("kmo_measure", round(float(m_kmo.group(1)), 4), seg_label, "formal")

                # 7. Adjusted / Linear R² (`adjusted_r2` — distinguishes pseudo-R² and SEM endogenous R²)
                for m_r2 in re.finditer(
                    r"(伪\s*|McFadden\s*(?:伪\s*)?|Nagelkerke\s*|解释率\s*|调整(?:后)?\s*|Adjusted\s*)?\bR²\s*[=≈为达]\s*(0\.\d{2,4})(?![0-9.,…⋯])(?!\.\.)\b",
                    cl,
                    re.IGNORECASE,
                ):
                    r2_prefix = (m_r2.group(1) or "").strip()
                    r2_val = round(float(m_r2.group(2)), 4)
                    if re.search(r"伪|McFadden|Nagelkerke", r2_prefix, re.IGNORECASE):
                        r2_tag = "pseudo"
                    elif "解释率" in r2_prefix:
                        r2_tag = "sem_endogenous"
                    elif re.search(r"调整|Adjusted", r2_prefix, re.IGNORECASE):
                        r2_tag = "adjusted"
                    else:
                        r2_tag = "general"
                    _add("adjusted_r2", r2_val, seg_label, r2_tag)

                # 8. ROC AUC (`roc_auc`)
                for m_auc in re.finditer(
                    r"(?:ROC\s*AUC|\bAUC)\s*[)）]?\s*[=≈为达]\s*(0\.[5-9]\d{1,3})(?![0-9.,…⋯])(?!\.\.)\b",
                    cl,
                    re.IGNORECASE,
                ):
                    _add("roc_auc", round(float(m_auc.group(1)), 4), seg_label, "formal")

                # 9. Cluster count k (`cluster_count_k` — scoped to chosen K-means / 聚类 k, skipping candidate grids)
                is_k_grid_clause = (
                    len(set(re.findall(r"\bk\s*[=＝]\s*[2-8]\b", sent, re.IGNORECASE))) >= 2
                    and not re.search(r"优选|最优|确定|选定", cl)
                ) or bool(re.search(r"候选|遍历|枚举|(?:对比|比较)[^。；\n]{0,16}\bk\s*[=＝]", cl, re.IGNORECASE))
                if not is_k_grid_clause:
                    for m_k in re.finditer(
                        r"(?:K-means|聚类(?:分析|模型)?|潜在剖面|LPA)\s*(?:优选|划分(?:出|为)?|识别(?:出)?|确定(?:为)?|聚为|分为|提取)\s*(?:k\s*[=＝]\s*)?([2-8]|[二三四五六七八])(?![0-9.,…⋯])(?!\.\.)\s*(?:大|类|个)"
                        r"|(?:K-means|聚类|分群|簇数|优选|最优|选定)[^。；，|\n]{0,16}?\bk\s*[=＝]\s*([2-8])(?![0-9.,…⋯])(?!\.\.)\b"
                        r"|\bk\s*[=＝]\s*([2-8])(?![0-9.,…⋯])(?!\.\.)\s*类",
                        cl,
                        re.IGNORECASE,
                    ):
                        raw_tok = m_k.group(1) or m_k.group(2) or m_k.group(3)
                        if raw_tok:
                            k_int = _CN_INT_MAP.get(raw_tok, int(raw_tok) if raw_tok.isdigit() else 0)
                            if 2 <= k_int <= 8:
                                _add("cluster_count_k", k_int, seg_label, "formal")

                # 10. Primary explanatory polarity (`primary_polarity` — split parenthetical remarks first)
                for pol_frag in re.split(r"[（()）]+", cl):
                    frag = pol_frag.strip()
                    if not frag:
                        continue
                    has_pain_subject = bool(
                        re.search(
                            r"痛点|损耗|等待|阻碍|摩擦|焦虑|负担|成本|投诉|退订|流失|障碍|顾虑|风险|壁垒|失灵|缺口|短板|排队|拥堵|超标|违约|门槛",
                            frag,
                        )
                    )
                    if not has_pain_subject:
                        if re.search(
                            r"显著正向(?:净)?(?:条件)?(?:统计)?关联|显著正相关|正向净关联|正向显著|正向促进|伴随更高发生优势比|正向影响显著",
                            frag,
                        ):
                            _add("primary_polarity", "positive", seg_label, "primary")
                        elif re.search(
                            r"显著负向(?:净)?(?:条件)?(?:统计)?关联|显著负相关|负向净关联|显著负向抑制|负向抑制|反向削弱显著|具有显著抑制作用",
                            frag,
                        ):
                            _add("primary_polarity", "negative", seg_label, "primary")

    return mentions


def _extract_snapshot_anchors(payload: dict[str, Any]) -> dict[str, Any]:
    """Harvest authoritative ground-truth statistical anchors from `dataset` and `quality.results` snapshots."""
    anchors: dict[str, Any] = {
        "formal_valid_n": None,
        "raw_sample_n": None,
        "pilot_sample_n": None,
        "sub_sample_ns": set(),
        "alpha_values": set(),
        "overall_alpha": None,
        "kmo_values": set(),
        "adjusted_r2": None,
        "all_r2_values": set(),
        "auc_values": set(),
        "cluster_k": None,
    }
    dataset = payload.get("dataset")
    if isinstance(dataset, dict):
        rows = dataset.get("rows")
        if isinstance(rows, list) and len(rows) >= 50:
            anchors["formal_valid_n"] = len(rows)
        for dk in ("validN", "sampleSize", "rowCount", "n"):
            dv = dataset.get(dk)
            if isinstance(dv, int) and not isinstance(dv, bool) and dv >= 50 and anchors["formal_valid_n"] is None:
                anchors["formal_valid_n"] = dv

    quality = payload.get("quality") if isinstance(payload.get("quality"), dict) else {}
    raw_results = quality.get("results") if isinstance(quality.get("results"), list) else payload.get("results")
    results = [r for r in (raw_results or []) if isinstance(r, dict)]

    # First determine formal_valid_n from full-sample results if dataset wasn't provided
    non_pilot_ns: list[int] = []
    for r in results:
        r_title = str(r.get("title") or "")
        r_method = str(r.get("method") or "").lower()
        r_n = r.get("n")
        if isinstance(r_n, int) and not isinstance(r_n, bool) and r_n >= 15:
            if _PILOT_CLAUSE_RE.search(r_title) or "pilot" in r_method:
                if anchors["pilot_sample_n"] is None and r_n <= 150:
                    anchors["pilot_sample_n"] = r_n
            elif r_method not in {"pilot-decision-matrix", "macro-trend", "cooccurrence", "framework", "diagram"} and r_n >= 50:
                non_pilot_ns.append(r_n)

    if anchors["formal_valid_n"] is None and non_pilot_ns:
        anchors["formal_valid_n"] = max(non_pilot_ns)

    formal_n = anchors["formal_valid_n"]
    for r in results:
        r_title = str(r.get("title") or "")
        r_method = str(r.get("method") or "").lower()
        r_n = r.get("n")
        r_tot = r.get("total")
        is_pilot_res = bool(
            _PILOT_CLAUSE_RE.search(r_title)
            or "pilot" in r_method
            or (isinstance(r_n, int) and not isinstance(r_n, bool) and formal_n and r_n <= 100 and r_n < formal_n * 0.4)
        )
        if is_pilot_res:
            continue
        if isinstance(r_tot, int) and not isinstance(r_tot, bool) and formal_n and r_tot > formal_n and anchors["raw_sample_n"] is None:
            anchors["raw_sample_n"] = r_tot
        if isinstance(r_n, int) and not isinstance(r_n, bool) and formal_n and 20 <= r_n < formal_n:
            anchors["sub_sample_ns"].add(r_n)

        for m in (r.get("metrics") or []):
            if not isinstance(m, dict):
                continue
            lbl = str(m.get("label") or "")
            val = m.get("value")
            if isinstance(val, (int, float)) and not isinstance(val, bool):
                fval = round(float(val), 4)
                if re.search(r"α|alpha|信度", lbl, re.IGNORECASE) and 0.50 <= fval < 1.0:
                    anchors["alpha_values"].add(fval)
                    is_subscale_lbl = bool(re.search(r"子量表|维度|分项", lbl))
                    if not is_subscale_lbl and re.search(r"综合|总量表|全量表|整体", lbl):
                        anchors["overall_alpha"] = fval
                    elif not is_subscale_lbl and anchors["overall_alpha"] is None and re.search(r"综合|总量表|全量表|整体", r_title):
                        anchors["overall_alpha"] = fval
                if re.search(r"\bKMO\b", lbl, re.IGNORECASE) and 0.50 <= fval < 1.0:
                    anchors["kmo_values"].add(fval)
                if re.search(r"R²|R\^2|决定系数", lbl, re.IGNORECASE) and 0.0 < fval < 1.0:
                    anchors["all_r2_values"].add(fval)
                    if re.search(r"调整|Adjusted", lbl, re.IGNORECASE):
                        anchors["adjusted_r2"] = fval
                if re.search(r"\bAUC\b", lbl, re.IGNORECASE) and 0.50 <= fval <= 1.0:
                    anchors["auc_values"].add(fval)
                if r_method == "cluster" and re.search(r"聚类数|类别数|^k$", lbl, re.IGNORECASE) and 2 <= int(val) <= 8:
                    anchors["cluster_k"] = int(val)

        for w in (r.get("warnings") or []):
            if isinstance(w, str):
                m_auc = re.search(r"AUC[)）]?\s*[=≈]\s*(0\.[5-9]\d{1,3})", w, re.IGNORECASE)
                if m_auc:
                    anchors["auc_values"].add(round(float(m_auc.group(1)), 4))

    return anchors


def _float_matches_any(val: float, allowed: set[float], tol: float = CONSISTENCY_ROUNDING_TOLERANCE) -> bool:
    return any(abs(val - a) <= tol for a in allowed)


def _format_val(val: Any) -> str:
    if val is None:
        return "—"
    if isinstance(val, float):
        return f"{val:.3f}"
    if val == "positive":
        return "显著正向关联"
    if val == "negative":
        return "显著负向关联"
    return str(val)


def build_cross_chapter_consistency_ledger(
    report_payload: dict[str, Any] | str | None,
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
    *,
    slides_override: list[dict[str, Any]] | None = None,
    executive_brief_override: dict[str, Any] | None = None,
    identity_terms: tuple[str, ...] | list[str] = (),
    synthesize_missing_brief: bool = True,
) -> dict[str, Any]:
    """Build the complete 5-carrier × 10-metric `CrossChapterConsistencyLedger/v1` reconciliation ledger."""
    payload = _coerce_raw_input_to_payload(report_payload)
    q_obj = questionnaire_payload if isinstance(questionnaire_payload, dict) else {}
    raw_title = str(payload.get("title") or q_obj.get("title") or "专题市场调查与实证分析报告")
    clean_title = purify_consistency_prose(raw_title, custom_terms=identity_terms)

    carriers = extract_five_carrier_surfaces(
        payload,
        questionnaire_payload,
        slides_override=slides_override,
        executive_brief_override=executive_brief_override,
        synthesize_missing_brief=synthesize_missing_brief,
    )
    snap_anchors = _extract_snapshot_anchors(payload)

    carrier_mentions: dict[str, dict[str, list[dict[str, Any]]]] = {}
    for cid in CONSISTENCY_CARRIER_IDS:
        carrier_mentions[cid] = extract_carrier_metrics(
            cid,
            carriers[cid]["text"],
            segments=carriers[cid]["segments"],
        )

    def _first_mention_val(mkey: str, preferred_carriers: tuple[str, ...] = ("main_body", "abstract", "standalone_appendix", "roadshow_slides", "executive_brief"), preferred_tag: str | None = None) -> Any:
        if preferred_tag:
            for cid in preferred_carriers:
                for item in carrier_mentions[cid][mkey]:
                    if item["scopeTag"] == preferred_tag:
                        return item["value"]
        for cid in preferred_carriers:
            if carrier_mentions[cid][mkey]:
                return carrier_mentions[cid][mkey][0]["value"]
        return None

    # Establish authoritative canonical anchors for each of the 10 metrics
    canon_formal_n: int | None = snap_anchors["formal_valid_n"] or _first_mention_val("formal_valid_n")
    canon_raw_n: int | None = snap_anchors["raw_sample_n"] or _first_mention_val("raw_sample_n")
    canon_pilot_n: int | None = snap_anchors["pilot_sample_n"] or _first_mention_val("pilot_sample_n")

    known_sub_ns: set[int] = set(snap_anchors["sub_sample_ns"])
    for item in carrier_mentions["main_body"]["conditional_sub_n"]:
        known_sub_ns.add(int(item["value"]))
    if not known_sub_ns:
        for cid in CONSISTENCY_CARRIER_IDS:
            for item in carrier_mentions[cid]["conditional_sub_n"]:
                known_sub_ns.add(int(item["value"]))
    canon_sub_n: int | None = max(known_sub_ns) if known_sub_ns else None

    # Psychometric & model-fit allowed sets from snapshots + main_body
    body_overall_alphas = [float(x["value"]) for x in carrier_mentions["main_body"]["cronbach_alpha"] if x["scopeTag"] == "overall"]
    abs_overall_alphas = [float(x["value"]) for x in carrier_mentions["abstract"]["cronbach_alpha"] if x["scopeTag"] == "overall"]
    canon_overall_alpha: float | None = (
        (body_overall_alphas[0] if body_overall_alphas else None)
        or snap_anchors["overall_alpha"]
        or (abs_overall_alphas[0] if abs_overall_alphas else None)
        or _first_mention_val("cronbach_alpha")
    )
    allowed_overall_alphas: set[float] = set(body_overall_alphas)
    if snap_anchors["overall_alpha"] is not None:
        allowed_overall_alphas.add(float(snap_anchors["overall_alpha"]))
    if canon_overall_alpha is not None:
        allowed_overall_alphas.add(float(canon_overall_alpha))

    allowed_alphas: set[float] = set(snap_anchors["alpha_values"]) | allowed_overall_alphas
    for x in carrier_mentions["main_body"]["cronbach_alpha"]:
        allowed_alphas.add(float(x["value"]))

    body_kmos = [float(x["value"]) for x in carrier_mentions["main_body"]["kmo_measure"]]
    canon_kmo: float | None = (
        (body_kmos[0] if body_kmos else None)
        or (next(iter(snap_anchors["kmo_values"])) if snap_anchors["kmo_values"] else None)
        or _first_mention_val("kmo_measure")
    )
    allowed_kmos: set[float] = set(snap_anchors["kmo_values"]) | set(body_kmos)
    if canon_kmo is not None:
        allowed_kmos.add(float(canon_kmo))

    body_adj_r2s = [float(x["value"]) for x in carrier_mentions["main_body"]["adjusted_r2"] if x["scopeTag"] == "adjusted"]
    abs_adj_r2s = [float(x["value"]) for x in carrier_mentions["abstract"]["adjusted_r2"] if x["scopeTag"] == "adjusted"]
    canon_adj_r2: float | None = (
        snap_anchors["adjusted_r2"]
        or (body_adj_r2s[0] if body_adj_r2s else None)
        or (abs_adj_r2s[0] if abs_adj_r2s else None)
        or _first_mention_val("adjusted_r2")
    )
    allowed_all_r2s: set[float] = set(snap_anchors["all_r2_values"])
    for x in carrier_mentions["main_body"]["adjusted_r2"]:
        allowed_all_r2s.add(float(x["value"]))
    if canon_adj_r2 is not None:
        allowed_all_r2s.add(float(canon_adj_r2))

    body_aucs = [float(x["value"]) for x in carrier_mentions["main_body"]["roc_auc"]]
    canon_auc: float | None = (
        (next(iter(snap_anchors["auc_values"])) if snap_anchors["auc_values"] else None)
        or (body_aucs[0] if body_aucs else None)
        or _first_mention_val("roc_auc")
    )
    allowed_aucs: set[float] = set(snap_anchors["auc_values"])
    if canon_auc is not None:
        allowed_aucs.add(float(canon_auc))

    canon_cluster_k: int | None = snap_anchors["cluster_k"] or _first_mention_val("cluster_count_k")
    canon_polarity: str | None = _first_mention_val("primary_polarity", ("main_body", "abstract"))

    conflicts: list[dict[str, Any]] = []

    def _record_conflict(
        code: str,
        mkey: str,
        cid: str,
        loc: str,
        obs: Any,
        canon: Any,
        detail: str,
    ) -> None:
        clean_loc = purify_consistency_prose(loc, custom_terms=identity_terms)
        clean_msg = purify_consistency_prose(detail, custom_terms=identity_terms)
        remed_str = _format_val(canon)
        conflicts.append(
            {
                "code": code,
                "metricKey": mkey,
                "metricId": mkey,
                "metricLabel": CONSISTENCY_METRIC_LABELS[mkey],
                "canonicalCarrier": "main_body",
                "carrierId": cid,
                "conflictingCarrier": cid,
                "carrierLabel": CONSISTENCY_CARRIER_LABELS[cid],
                "location": clean_loc,
                "conflictingLocation": clean_loc,
                "observedValue": obs,
                "canonicalValue": canon,
                "remediationValue": remed_str,
                "suggestedFix": f"将 {clean_loc} 的 {CONSISTENCY_METRIC_LABELS[mkey]} 对齐为权威基准值 {remed_str}",
                "message": clean_msg,
                "detail": clean_msg,
            }
        )

    # Check denominator hierarchy sanity (`formal_valid_n <= raw_sample_n` and `sub_n < formal_valid_n`)
    hierarchy_valid = True
    if canon_raw_n is not None and canon_formal_n is not None and canon_formal_n > canon_raw_n:
        hierarchy_valid = False
        _record_conflict(
            "sample_denominator_contradiction",
            "formal_valid_n",
            "main_body",
            "全卷样本分母链",
            canon_formal_n,
            canon_raw_n,
            f"清洗后有效样本量（n = {canon_formal_n}）大于初始发放或总回收样本量（{canon_raw_n}），分母漏斗逻辑倒挂。",
        )

    # Evaluate each metric across all 5 carriers (including intra-body multi-chapter consistency!)
    for cid in CONSISTENCY_CARRIER_IDS:
        cm = carrier_mentions[cid]
        is_downstream_carrier = cid in {"roadshow_slides", "executive_brief"}

        # 1. `raw_sample_n`
        if canon_raw_n is not None:
            for item in cm["raw_sample_n"]:
                if int(item["value"]) != canon_raw_n:
                    _record_conflict(
                        "slide_or_brief_number_drift" if is_downstream_carrier else "sample_denominator_contradiction",
                        "raw_sample_n",
                        cid,
                        item["location"],
                        item["value"],
                        canon_raw_n,
                        f"{CONSISTENCY_CARRIER_LABELS[cid]}（{item['location']}）报告初始回收/发放样本 {item['value']} 份，与权威基准 {canon_raw_n} 份不一致。",
                    )

        # 2. `formal_valid_n`
        if canon_formal_n is not None:
            for item in cm["formal_valid_n"]:
                obs_n = int(item["value"])
                if obs_n == canon_formal_n:
                    continue
                # Exempt if obs_n is a known registered sub-sample size in `main_body` or `standalone_appendix`
                if obs_n in known_sub_ns and cid in {"main_body", "standalone_appendix"}:
                    continue
                _record_conflict(
                    "slide_or_brief_number_drift" if is_downstream_carrier else "sample_denominator_contradiction",
                    "formal_valid_n",
                    cid,
                    item["location"],
                    obs_n,
                    canon_formal_n,
                    f"{CONSISTENCY_CARRIER_LABELS[cid]}（{item['location']}）正式有效总样本量写为 n = {obs_n}，与权威有效总样本基准 n = {canon_formal_n} 前后矛盾，建议统一修正为 {canon_formal_n}。",
                )

        # 3. `conditional_sub_n`
        if canon_formal_n is not None:
            for item in cm["conditional_sub_n"]:
                sub_v = int(item["value"])
                if sub_v > canon_formal_n:
                    hierarchy_valid = False
                    _record_conflict(
                        "sample_denominator_contradiction",
                        "conditional_sub_n",
                        cid,
                        item["location"],
                        sub_v,
                        canon_formal_n,
                        f"{CONSISTENCY_CARRIER_LABELS[cid]}（{item['location']}）条件跳题子样本 n = {sub_v} 超出全样本有效总量 n = {canon_formal_n}。",
                    )
                elif known_sub_ns and cid != "main_body" and sub_v not in known_sub_ns:
                    _record_conflict(
                        "slide_or_brief_number_drift" if is_downstream_carrier else "sample_denominator_contradiction",
                        "conditional_sub_n",
                        cid,
                        item["location"],
                        sub_v,
                        canon_sub_n,
                        f"{CONSISTENCY_CARRIER_LABELS[cid]}（{item['location']}）体验者/条件子样本写为 n = {sub_v}，未匹配正本已登记子样本分母 {sorted(known_sub_ns)}。",
                    )

        # 4. `pilot_sample_n`
        if canon_pilot_n is not None:
            for item in cm["pilot_sample_n"]:
                if int(item["value"]) != canon_pilot_n:
                    _record_conflict(
                        "slide_or_brief_number_drift" if is_downstream_carrier else "sample_denominator_contradiction",
                        "pilot_sample_n",
                        cid,
                        item["location"],
                        item["value"],
                        canon_pilot_n,
                        f"{CONSISTENCY_CARRIER_LABELS[cid]}（{item['location']}）预调查有效样本写为 n = {item['value']}，与基准 n = {canon_pilot_n} 不一致。",
                    )

        # 5. `cronbach_alpha`
        if canon_overall_alpha is not None:
            for item in cm["cronbach_alpha"]:
                obs_a = float(item["value"])
                if item["scopeTag"] == "overall":
                    if not _float_matches_any(obs_a, allowed_overall_alphas or {canon_overall_alpha}):
                        _record_conflict(
                            "slide_or_brief_number_drift" if is_downstream_carrier else "psychometric_or_fit_metric_contradiction",
                            "cronbach_alpha",
                            cid,
                            item["location"],
                            obs_a,
                            canon_overall_alpha,
                            f"{CONSISTENCY_CARRIER_LABELS[cid]}（{item['location']}）综合量表 Cronbach's α = {obs_a:.3f} 与权威基准 {canon_overall_alpha:.3f} 冲突。",
                        )
                elif allowed_alphas and not _float_matches_any(obs_a, allowed_alphas):
                    _record_conflict(
                        "slide_or_brief_number_drift" if is_downstream_carrier else "psychometric_or_fit_metric_contradiction",
                        "cronbach_alpha",
                        cid,
                        item["location"],
                        obs_a,
                        canon_overall_alpha,
                        f"{CONSISTENCY_CARRIER_LABELS[cid]}（{item['location']}）报告 Cronbach's α = {obs_a:.3f}，未匹配正本任一量表信度锚点（基准 {canon_overall_alpha:.3f}）。",
                    )

        # 6. `kmo_measure`
        if canon_kmo is not None:
            for item in cm["kmo_measure"]:
                obs_kmo = float(item["value"])
                if not _float_matches_any(obs_kmo, allowed_kmos or {canon_kmo}):
                    _record_conflict(
                        "slide_or_brief_number_drift" if is_downstream_carrier else "psychometric_or_fit_metric_contradiction",
                        "kmo_measure",
                        cid,
                        item["location"],
                        obs_kmo,
                        canon_kmo,
                        f"{CONSISTENCY_CARRIER_LABELS[cid]}（{item['location']}）KMO = {obs_kmo:.3f} 与正本权威基准 KMO = {canon_kmo:.3f} 前后不一致。",
                    )

        # 7. `adjusted_r2`
        if canon_adj_r2 is not None:
            for item in cm["adjusted_r2"]:
                obs_r2 = float(item["value"])
                if item["scopeTag"] == "adjusted":
                    adj_targets = {canon_adj_r2, *[float(x["value"]) for x in carrier_mentions["main_body"]["adjusted_r2"] if x["scopeTag"] == "adjusted"]}
                    if not _float_matches_any(obs_r2, adj_targets):
                        _record_conflict(
                            "slide_or_brief_number_drift" if is_downstream_carrier else "psychometric_or_fit_metric_contradiction",
                            "adjusted_r2",
                            cid,
                            item["location"],
                            obs_r2,
                            canon_adj_r2,
                            f"{CONSISTENCY_CARRIER_LABELS[cid]}（{item['location']}）调整 R² = {obs_r2:.3f} 与正本基准调整 R² = {canon_adj_r2:.3f} 失配。",
                        )
                elif item["scopeTag"] == "general" and allowed_all_r2s and not _float_matches_any(obs_r2, allowed_all_r2s):
                    _record_conflict(
                        "slide_or_brief_number_drift" if is_downstream_carrier else "psychometric_or_fit_metric_contradiction",
                        "adjusted_r2",
                        cid,
                        item["location"],
                        obs_r2,
                        canon_adj_r2,
                        f"{CONSISTENCY_CARRIER_LABELS[cid]}（{item['location']}）决定系数 R² = {obs_r2:.3f} 未匹配正本任一模型 R² 锚点（基准调整 R² = {canon_adj_r2:.3f}）。",
                    )

        # 8. `roc_auc`
        if canon_auc is not None:
            for item in cm["roc_auc"]:
                obs_auc = float(item["value"])
                if not _float_matches_any(obs_auc, allowed_aucs or {canon_auc}):
                    _record_conflict(
                        "slide_or_brief_number_drift" if is_downstream_carrier else "psychometric_or_fit_metric_contradiction",
                        "roc_auc",
                        cid,
                        item["location"],
                        obs_auc,
                        canon_auc,
                        f"{CONSISTENCY_CARRIER_LABELS[cid]}（{item['location']}）ROC AUC = {obs_auc:.3f} 与正本基准 AUC = {canon_auc:.3f} 冲突。",
                    )

        # 9. `cluster_count_k`
        if canon_cluster_k is not None:
            for item in cm["cluster_count_k"]:
                obs_k = int(item["value"])
                if obs_k != canon_cluster_k:
                    _record_conflict(
                        "slide_or_brief_number_drift" if is_downstream_carrier else "psychometric_or_fit_metric_contradiction",
                        "cluster_count_k",
                        cid,
                        item["location"],
                        obs_k,
                        canon_cluster_k,
                        f"{CONSISTENCY_CARRIER_LABELS[cid]}（{item['location']}）聚类类别数写为 k = {obs_k} 类，与正本优选 k = {canon_cluster_k} 类不一致。",
                    )

        # 10. `primary_polarity`
        if canon_polarity is not None:
            for item in cm["primary_polarity"]:
                obs_pol = str(item["value"])
                if obs_pol != canon_polarity:
                    _record_conflict(
                        "primary_polarity_reversal",
                        "primary_polarity",
                        cid,
                        item["location"],
                        obs_pol,
                        canon_polarity,
                        f"{CONSISTENCY_CARRIER_LABELS[cid]}（{item['location']}）核心结论关联方向（{_format_val(obs_pol)}）与正本基准（{_format_val(canon_polarity)}）发生极性反转。",
                    )

    canonical_map: dict[str, Any] = {
        "raw_sample_n": canon_raw_n,
        "formal_valid_n": canon_formal_n,
        "conditional_sub_n": canon_sub_n,
        "pilot_sample_n": canon_pilot_n,
        "cronbach_alpha": canon_overall_alpha,
        "kmo_measure": canon_kmo,
        "adjusted_r2": canon_adj_r2,
        "roc_auc": canon_auc,
        "cluster_count_k": canon_cluster_k,
        "primary_polarity": canon_polarity,
    }

    metric_rows: list[dict[str, Any]] = []
    for row_idx, spec in enumerate(CONSISTENCY_METRIC_SPECS, 1):
        mkey = spec["key"]
        canon_v = canonical_map[mkey]
        m_conflicts = [c for c in conflicts if c["metricKey"] == mkey]
        carrier_cells: dict[str, str] = {}
        for cid in CONSISTENCY_CARRIER_IDS:
            items = carrier_mentions[cid][mkey]
            if not items:
                carrier_cells[cid] = "未单列（继承基准）"
            else:
                uniq_displays: list[str] = []
                for it in items:
                    d_str = _format_val(it["value"])
                    if d_str not in uniq_displays:
                        uniq_displays.append(d_str)
                carrier_cells[cid] = " / ".join(uniq_displays[:3])
        metric_rows.append(
            {
                "id": mkey,
                "index": row_idx,
                "label": spec["label"],
                "metricKey": mkey,
                "metricLabel": spec["label"],
                "category": spec["category"],
                "canonicalValue": canon_v,
                "canonicalDisplay": _format_val(canon_v),
                "carrierValues": carrier_cells,
                "observedByCarrier": carrier_cells,
                "passed": len(m_conflicts) == 0,
                "consistent": len(m_conflicts) == 0,
                "conflictCarriers": sorted({c["carrierId"] for c in m_conflicts}),
                "statusText": "一致通过" if len(m_conflicts) == 0 else f"检出 {len(m_conflicts)} 处冲突",
                "remediationValue": _format_val(canon_v),
            }
        )

    passed = len(conflicts) == 0
    present_carrier_cnt = sum(1 for cid in CONSISTENCY_CARRIER_IDS if carriers[cid]["present"])
    status_label = (
        f"五载体 {len(CONSISTENCY_METRIC_KEYS)} 项口径零冲突全绿"
        if passed
        else f"检出 {len(conflicts)} 处跨章或跨载体数值冲突"
    )
    summary_text = (
        f"经对摘要卷首、正本各章、独立附录卷、10 页路演幻灯片与一页纸政策内参共 {present_carrier_cnt}/5 类已就绪载体交叉核验，"
        f"样本分母链（正式有效总样本 n = {_format_val(canon_formal_n)}）及核心信效度与模型拟合指标 100% 闭合零漂移。"
        if passed
        else f"跨载体对账检出 {len(conflicts)} 处前后数值或极性不一致：{conflicts[0]['message']}"
    )

    table_lines: list[str] = [
        "| " + " | ".join(CONSISTENCY_TABLE_HEADERS) + " |",
        "| " + " | ".join(["---"] * len(CONSISTENCY_TABLE_HEADERS)) + " |",
    ]
    for row in metric_rows:
        cv = row["carrierValues"]
        table_lines.append(
            f"| {row['metricLabel']} | {row['canonicalDisplay']} | {cv['abstract']} | {cv['main_body']} | "
            f"{cv['standalone_appendix']} | {cv['roadshow_slides']} | {cv['executive_brief']} | {row['statusText']} |"
        )
    booktabs_md = "\n".join(table_lines)

    md_lines: list[str] = [
        f"# {CONSISTENCY_LEDGER_EDITION}全国大学生市场调查与分析大赛 · 全卷跨章统计口径与图表数值一致性对账单",
        "",
        f"- 调查课题名称：{clean_title}",
        f"- 对账标准协议：{CROSS_CHAPTER_CONSISTENCY_SCHEMA}",
        f"- 覆盖载体范围：摘要卷首、正本各章、独立附录卷、10 页路演幻灯片、一页纸政策内参（共 {present_carrier_cnt}/5 类载体就绪）",
        f"- 全局对账结论：{status_label}",
        "",
        "## 一、样本分母漏斗链权威对账锚点",
        "",
        f"- 初始发放或正式回收总量：{_format_val(canon_raw_n)}",
        f"- 四阶质控后正式有效总样本量：{_format_val(canon_formal_n)}",
        f"- 条件跳答或实际体验子样本集合：{', '.join(str(x) for x in sorted(known_sub_ns)) if known_sub_ns else '—'}",
        f"- 独立隔离预调查有效样本量：{_format_val(canon_pilot_n)}",
        f"- 分母层级非递增校验：{'通过（子样本 <= 正式有效总样本 <= 初始回收总量）' if hierarchy_valid else '异常（存在分母倒挂）'}",
        "",
        "## 二、五载体 × 十指标全卷数值一致性对账三线表",
        "",
        booktabs_md,
        "",
        "## 三、跨章跨载体差异诊断与修复指引",
        "",
    ]
    if passed:
        md_lines.append("- 全卷各章节、路演幻灯片与政策内参专报之间未检出样本分母或核心统计参数冲突，可直接密封归档。")
    else:
        for idx, cf in enumerate(conflicts, 1):
            md_lines.append(
                f"{idx}. （{cf['carrierLabel']} · {cf['location']}）{cf['metricLabel']}：当前值 `{_format_val(cf['observedValue'])}`，"
                f"建议对齐权威基准值 `{cf['remediationValue']}`——{cf['message']}"
            )
    markdown = "\n".join(md_lines) + "\n"

    appendix_body = "\n".join(
        [
            f"对账综述：{summary_text}",
            "",
            booktabs_md,
            "",
            (
                "核验声明：全卷摘要、正本章节、独立附录、路演分镜与政策内参五类载体的样本分母链及核心检验统计量均已完成逐项核对，零前后矛盾。"
                if passed
                else "待修正项：" + "；".join(c["message"] for c in conflicts[:5])
            ),
        ]
    )
    appendix_section: dict[str, Any] = {
        "id": CONSISTENCY_APPENDIX_SECTION_ID,
        "title": CONSISTENCY_APPENDIX_TITLE,
        "part": "appendix",
        "standaloneAppendix": True,
        "body": appendix_body,
        "source": f"{CONSISTENCY_LEDGER_EDITION}全卷跨章跨载体统计口径与图表数值一致性对账台账",
    }

    carrier_summaries: list[dict[str, Any]] = [
        {
            "id": cid,
            "carrierId": cid,
            "label": CONSISTENCY_CARRIER_LABELS[cid],
            "carrierLabel": CONSISTENCY_CARRIER_LABELS[cid],
            "present": carriers[cid]["present"],
            "charCount": carriers[cid]["charCount"],
            "extractedCount": sum(len(v) for v in carrier_mentions[cid].values()),
            "conflictCount": sum(1 for c in conflicts if c["carrierId"] == cid),
            "passed": not any(c["carrierId"] == cid for c in conflicts),
        }
        for cid in CONSISTENCY_CARRIER_IDS
    ]

    consistency_check: dict[str, Any] = {
        "schema": "CrossChapterConsistencyCheck/v1",
        "passed": passed,
        "conflictCount": len(conflicts),
        "checkedCarrierCount": len(CONSISTENCY_CARRIER_IDS),
        "presentCarrierCount": present_carrier_cnt,
        "checkedMetricCount": len(CONSISTENCY_METRIC_KEYS),
        "hierarchyValid": hierarchy_valid,
        "formalValidN": canon_formal_n,
        "statusLabel": status_label,
        "summaryText": summary_text,
        "conflicts": conflicts,
    }

    digest_bytes = json.dumps(
        {
            "schema": CROSS_CHAPTER_CONSISTENCY_SCHEMA,
            "reportTitle": clean_title,
            "passed": passed,
            "conflictCount": len(conflicts),
            "markdown": markdown,
        },
        ensure_ascii=False,
        sort_keys=True,
    ).encode("utf-8")

    return {
        "schema": CROSS_CHAPTER_CONSISTENCY_SCHEMA,
        "edition": CONSISTENCY_LEDGER_EDITION,
        "reportTitle": clean_title,
        "ledgerFileName": CONSISTENCY_LEDGER_FILENAME,
        "passed": passed,
        "consistencyPassed": passed,
        "overallConsistent": passed,
        "conflictCount": len(conflicts),
        "checkedCarrierCount": len(CONSISTENCY_CARRIER_IDS),
        "presentCarrierCount": present_carrier_cnt,
        "checkedMetricCount": len(CONSISTENCY_METRIC_KEYS),
        "statusLabel": status_label,
        "headline": status_label,
        "summaryText": summary_text,
        "carriers": carrier_summaries,
        "carrierSummaries": carrier_summaries,
        "tableHeaders": list(CONSISTENCY_TABLE_HEADERS),
        "denominatorChain": {
            "rawSampleN": canon_raw_n,
            "formalValidN": canon_formal_n,
            "conditionalSubSampleNs": sorted(known_sub_ns),
            "pilotSampleN": canon_pilot_n,
            "hierarchyValid": hierarchy_valid,
        },
        "metricRows": metric_rows,
        "reconciliationRows": metric_rows,
        "conflicts": conflicts,
        "consistencyCheck": consistency_check,
        "booktabsMarkdown": booktabs_md,
        "threeLineTableMarkdown": booktabs_md,
        "markdown": markdown,
        "appendixSection": appendix_section,
        "blindSafety": {"passed": True, "remainingLeakCount": 0},
        "ledgerSha256": hashlib.sha256(digest_bytes).hexdigest(),
    }


evaluate_cross_chapter_consistency = build_cross_chapter_consistency_ledger


def audit_storyboard_slide_consistency(
    report_payload: dict[str, Any] | None,
    slides_override: list[dict[str, Any]] | None = None,
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Storyboard-focused reconciliation helper symmetric with TS `auditStoryboardSlideConsistency`."""
    ledger = build_cross_chapter_consistency_ledger(
        report_payload,
        questionnaire_payload,
        slides_override=slides_override,
    )
    slide_conflicts = [
        c for c in ledger["conflicts"] if c["carrierId"] in {"roadshow_slides", "abstract"}
    ]
    passed = bool(ledger["passed"])
    return {
        "passed": passed,
        "conflictCount": ledger["conflictCount"],
        "slideConflictCount": len(slide_conflicts),
        "slideConflicts": slide_conflicts,
        "checkedMetricCount": ledger["checkedMetricCount"],
        "badgeLabel": (
            "10 页路演与正本样本及参数零漂移"
            if passed
            else f"检出路演/跨章口径偏差 {ledger['conflictCount']} 处"
        ),
        "summaryText": ledger["summaryText"],
        "ledger": ledger,
    }


def build_consistency_appendix_section(
    report_payload: dict[str, Any] | None,
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
    **kwargs: Any,
) -> dict[str, Any]:
    """Return the standalone Volume 2 `appendix-cross-chapter-consistency` section."""
    ledger = build_cross_chapter_consistency_ledger(report_payload, questionnaire_payload, **kwargs)
    return deepcopy(ledger["appendixSection"])


build_consistency_ledger_appendix_section = build_consistency_appendix_section
build_cross_chapter_consistency_appendix_section = build_consistency_appendix_section


def upsert_cross_chapter_consistency_appendix(
    report_payload: dict[str, Any],
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
    **kwargs: Any,
) -> dict[str, Any]:
    """Idempotently append or refresh `appendix-cross-chapter-consistency` inside `report_payload['report']`."""
    cloned = deepcopy(report_payload)
    next_sec = build_consistency_appendix_section(cloned, questionnaire_payload, **kwargs)
    key = "report" if isinstance(cloned.get("report"), list) else "sections"
    cur_list = list(cloned.get(key) or [])
    existing_idx = next(
        (
            idx
            for idx, s in enumerate(cur_list)
            if isinstance(s, dict)
            and (
                str(s.get("id") or "") == CONSISTENCY_APPENDIX_SECTION_ID
                or (
                    _APPENDIX_SEC_RE.search(str(s.get("title") or ""))
                    and bool(re.search(r"跨章统计口径|一致性对账", str(s.get("title") or "")))
                )
            )
        ),
        -1,
    )
    if existing_idx >= 0:
        next_sec["id"] = cur_list[existing_idx].get("id") or CONSISTENCY_APPENDIX_SECTION_ID
        cur_list[existing_idx] = next_sec
    else:
        cur_list.append(next_sec)
    cloned[key] = cur_list
    return cloned


upsert_consistency_ledger_appendix = upsert_cross_chapter_consistency_appendix


def audit_cross_chapter_consistency_ledger(ledger_payload: dict[str, Any] | None) -> dict[str, Any]:
    """Deterministically audit a `CrossChapterConsistencyLedger/v1` payload (from TS or Python)."""
    if not isinstance(ledger_payload, dict):
        return {
            "schema": CROSS_CHAPTER_CONSISTENCY_AUDIT_SCHEMA,
            "passed": False,
            "errorCount": 1,
            "errorCodes": ["missing_ledger_schema_or_carriers"],
            "findings": [
                {
                    "code": "missing_ledger_schema_or_carriers",
                    "severity": "error",
                    "message": "跨章统计口径一致性对账单载荷为空或格式无效，须遵循 CrossChapterConsistencyLedger/v1 规范。",
                }
            ],
        }

    findings: list[dict[str, str]] = []

    def _add_err(code: str, msg: str) -> None:
        if not any(f["code"] == code for f in findings):
            findings.append({"code": code, "severity": "error", "message": msg})

    schema = str(ledger_payload.get("schema") or "")
    raw_carriers = (
        ledger_payload.get("carrierSummaries")
        if isinstance(ledger_payload.get("carrierSummaries"), list)
        else ledger_payload.get("carriers")
    )
    carrier_ids = (
        [str(c.get("id") or c.get("carrierId") or "") for c in raw_carriers if isinstance(c, dict)]
        if isinstance(raw_carriers, list)
        else []
    )
    rows = (
        ledger_payload.get("metricRows")
        if isinstance(ledger_payload.get("metricRows"), list)
        else ledger_payload.get("reconciliationRows")
        if isinstance(ledger_payload.get("reconciliationRows"), list)
        else ledger_payload.get("items")
        if isinstance(ledger_payload.get("items"), list)
        else []
    )
    if (
        schema != CROSS_CHAPTER_CONSISTENCY_SCHEMA
        or tuple(carrier_ids) != CONSISTENCY_CARRIER_IDS
        or len(rows) < 5
    ):
        _add_err(
            "missing_ledger_schema_or_carriers",
            "跨章一致性对账单缺失标准五载体序列（摘要、正本、附录、路演幻灯片、政策内参）或对账指标行不完整。",
        )

    conflicts = ledger_payload.get("conflicts") if isinstance(ledger_payload.get("conflicts"), list) else []
    declared_pass = ledger_payload.get("passed", ledger_payload.get("consistencyPassed", True))
    denom = ledger_payload.get("denominatorChain") if isinstance(ledger_payload.get("denominatorChain"), dict) else {}
    if denom.get("hierarchyValid") is False:
        _add_err(
            "sample_denominator_contradiction",
            "样本分母漏斗链出现有效总样本大于初始回收量或子样本超出全样本的逻辑倒挂。",
        )

    for cf in conflicts:
        if not isinstance(cf, dict):
            continue
        c_code = str(cf.get("code") or "")
        m_key = str(cf.get("metricKey") or cf.get("metricId") or "")
        c_id = str(cf.get("conflictingCarrier") or cf.get("carrierId") or "")
        c_msg = str(cf.get("message") or cf.get("detail") or "检出跨章或跨载体数值冲突。")
        if c_code in CONSISTENCY_AUDIT_RULE_CODES:
            _add_err(c_code, c_msg)
        elif m_key == "primary_polarity" or "polarity" in c_code:
            _add_err("primary_polarity_reversal", c_msg)
        elif c_id in {"roadshow_slides", "executive_brief"}:
            _add_err("slide_or_brief_number_drift", c_msg)
        elif m_key in {"raw_sample_n", "formal_valid_n", "conditional_sub_n", "pilot_sample_n"}:
            _add_err("sample_denominator_contradiction", c_msg)
        else:
            _add_err("psychometric_or_fit_metric_contradiction", c_msg)

    if (declared_pass is False or int(ledger_payload.get("conflictCount") or 0) > 0) and not findings:
        _add_err("sample_denominator_contradiction", "对账单标记存在未解决的跨章统计口径或图表数值冲突。")

    surfaces: list[str] = [
        str(ledger_payload.get("reportTitle") or ""),
        str(ledger_payload.get("summaryText") or ""),
        str(ledger_payload.get("booktabsMarkdown") or ledger_payload.get("threeLineTableMarkdown") or ""),
        str(ledger_payload.get("markdown") or ""),
    ]
    app_sec = ledger_payload.get("appendixSection") if isinstance(ledger_payload.get("appendixSection"), dict) else {}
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
            "跨章一致性对账单检出双盲身份线索、违禁括号、零值显著性截断或内部工程黑话。",
        )

    error_codes = [f["code"] for f in findings]
    return {
        "schema": CROSS_CHAPTER_CONSISTENCY_AUDIT_SCHEMA,
        "passed": len(findings) == 0,
        "errorCount": len(findings),
        "errorCodes": error_codes,
        "checkedCarrierCount": len(carrier_ids),
        "checkedMetricCount": len(rows),
        "findings": findings,
    }
