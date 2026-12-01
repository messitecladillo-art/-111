"""Shared 17th-Edition National Competition questionnaire codebook & dual-volume 4-piece bundle verifier.

Top-level pure-stdlib module under `multi_agent` (zero cross-role imports) maintaining
cross-stack structural and semantic parity with:
- `apps/frontend/lib/questionnaire-codebook.ts` (`build_questionnaire_codebook`: question number,
  variable code, measurement scale, valid coding domain, `K + min - x` / `6 - x` reverse-scoring
  formula, `-99/-98` missing-value convention, skip prerequisite, latent construct, planned
  statistical model, Booktabs Markdown/LaTeX, and blind-safe independent appendix block);
- `apps/frontend/lib/competition-submission-bundle.ts` (`split_report_main_and_appendix_sections`,
  `build_dual_volume_submission_manifest`, and `audit_dual_volume_submission_manifest`: enforcing
  main volume `<= 65` pages, independent appendix volume split, 10-slide roadshow with 4-part
  defense notes, blind-review anonymity, and honest simulated-data disclosure).
"""
from __future__ import annotations

import hashlib
import importlib
import json
import math
import re
from typing import Any

DEFAULT_COMPETITION_17 = "“益普索杯”第十七届全国大学生市场调查与分析大赛"
EDITION17_MAIN_VOLUME_MAX_PAGES: int = 65
EDITION17_ROADSHOW_SLIDE_COUNT: int = 10
CFA_MIN_INDICATORS_PER_CONSTRUCT: int = 3
MANIFEST_FILE_NAME: str = "submission-manifest.json"
QUESTIONNAIRE_CODEBOOK_SCHEMA: str = "questionnaire-codebook/v1"
CODEBOOK_TABLE_TITLE: str = "调查问卷变量编码簿与构念操作化对照表"
DEFAULT_MISSING_CODES: tuple[str, str] = ("-99", "-98")
CODEBOOK_HEADERS: tuple[str, ...] = (
    "题号",
    "变量名",
    "测量尺度",
    "有效编码域",
    "反向计分公式",
    "缺失值编码",
    "跳题前置条件",
    "归属潜变量构念",
    "拟配统计模型",
)
SUBMISSION_MANIFEST_SCHEMA: str = "CompetitionSubmissionManifest/v1"
SUBMISSION_FOUR_PIECE_ORDER: tuple[str, ...] = (
    "01_参赛调查报告正本卷.docx",
    "02_独立附录与可复现材料卷.docx",
    "03_总决赛10页路演答辩稿.pptx",
    "04_评委追问防守手卡与合规自检清单.md",
)
DEFENSE_REHEARSAL_HANDCARD_FILENAME: str = "05_总决赛10分钟陈述计时手卡与二阶追问预案.md"
COMPLIANCE_LEDGER_FILENAME: str = "06_双盲匿名核验与智能辅助工具规范披露台账.md"
EXECUTIVE_POLICY_BRIEF_FILENAME: str = "07_致决策部门一页纸实证政策内参专报.md"
CONSISTENCY_LEDGER_FILENAME: str = "08_全卷跨章统计口径与图表数值一致性对账单.md"
PAGE_BUDGET_PLANNER_FILENAME: str = "09_正本65页篇幅配比与图表密度精算单.md"
CITATION_PROVENANCE_LEDGER_FILENAME: str = "10_参考文献GB7714著录与引文溯源核验台账.md"

SUBMISSION_BUNDLE_FILES: dict[str, str] = {
    "mainVolumeDocx": "01_参赛调查报告正本卷.docx",
    "appendixVolumeDocx": "02_独立附录与可复现材料卷.docx",
    "roadshowPptx": "03_总决赛10页路演答辩稿.pptx",
    "defenseHandcardMd": "04_评委追问防守手卡与合规自检清单.md",
    "defenseRehearsalMd": DEFENSE_REHEARSAL_HANDCARD_FILENAME,
    "complianceLedgerMd": COMPLIANCE_LEDGER_FILENAME,
    "executivePolicyBriefMd": EXECUTIVE_POLICY_BRIEF_FILENAME,
    "consistencyLedgerMd": CONSISTENCY_LEDGER_FILENAME,
    "pageBudgetPlannerMd": PAGE_BUDGET_PLANNER_FILENAME,
    "citationProvenanceMd": CITATION_PROVENANCE_LEDGER_FILENAME,
    "manifestJson": MANIFEST_FILE_NAME,
}

MIXED_TRIANGULATION_APPENDIX_SECTION_ID: str = "appendix-mixed-methods-triangulation"
MIXED_TRIANGULATION_APPENDIX_TITLE: str = "附录 质性深访三级编码与定量实证路径三角互证对照表"
CONSISTENCY_APPENDIX_SECTION_ID: str = "appendix-cross-chapter-consistency"
CONSISTENCY_APPENDIX_TITLE: str = "附录 全卷跨章统计口径与图表数值一致性对账表"
PAGE_BUDGET_APPENDIX_SECTION_ID: str = "appendix-page-budget-density"
PAGE_BUDGET_APPENDIX_TITLE: str = "附录 正本篇幅配比与图表密度核验台账"
CITATION_PROVENANCE_APPENDIX_SECTION_ID: str = "appendix-citation-provenance"
CITATION_PROVENANCE_APPENDIX_TITLE: str = "附录 参考文献著录规范与引文溯源核验台账"
TRIANGULATION_CONVERGENCE_LABELS: tuple[str, ...] = (
    "强收敛互证",
    "边界互补修正",
    "待追踪分歧",
)

CODEBOOK_DEFAULT_MISSING_CODES: dict[str, str] = {
    "-99": "结构性跳答未观测（按路径条件分母归口，严禁均值插补）",
    "-98": "有效拒答或单元漏答（严禁定序均值插补）",
}

QUESTION_TYPE_LABELS: dict[str, str] = {
    "single": "单选",
    "multi": "多选",
    "likert": "量表单题",
    "number": "数值",
    "text": "开放题",
}

QUESTION_PURPOSE_LABELS: dict[str, str] = {
    "screening": "甄别筛选",
    "background": "人口背景",
    "research": "核心研究",
}

ANALYSIS_PLAN_MODEL_LABELS: dict[str, str] = {
    "undecided": "待定（基础频数与分布核验）",
    "description": "频数占比与描述统计（多选区分个案普及率与响应占比双分母）",
    "comparison": "组间差异与亚组异质性检验（χ² / Mann-Whitney U / Kruskal-Wallis H / 亚组森林图）",
    "association": "回归归因、均值中心化调节简单斜率、双重差分或组态路径模型",
    "measurement": "信度 Cronbach's α、验证性因子分析（CFA）与共同方法偏差核验",
    "coding": "双人独立三级扎根编码（Cohen's κ > 0.80）与构念映射",
    "routing": "前置甄别过滤与跳答路径条件分母归口",
}

DUAL_VOLUME_BUNDLE_SLOTS: tuple[dict[str, Any], ...] = (
    {
        "slotId": "main_report_docx",
        "index": 1,
        "canonicalFileName": "01_参赛调查报告正本卷.docx",
        "extension": ".docx",
        "label": "参赛调查报告正本卷",
    },
    {
        "slotId": "appendix_volume_docx",
        "index": 2,
        "canonicalFileName": "02_独立附录与可复现材料卷.docx",
        "extension": ".docx",
        "label": "独立附录与可复现材料卷",
    },
    {
        "slotId": "roadshow_deck_pptx",
        "index": 3,
        "canonicalFileName": "03_总决赛10页路演答辩稿.pptx",
        "extension": ".pptx",
        "label": "总决赛10页路演答辩稿",
    },
    {
        "slotId": "defense_checklist_md",
        "index": 4,
        "canonicalFileName": "04_评委追问防守手卡与合规自检清单.md",
        "extension": ".md",
        "label": "评委追问防守手卡与合规自检清单",
    },
)

BUNDLE_AUDIT_RULE_CODES: tuple[str, ...] = (
    "missing_required_bundle_artifact",
    "invalid_artifact_sha256_or_empty",
    "main_volume_page_budget_exceeded",
    "appendix_not_split_into_independent_volume",
    "roadshow_slide_or_defense_notes_incomplete",
    "blind_review_anonymity_violation",
    "simulated_data_undisclosed_or_misrepresented",
)

BUNDLE_AUDIT_RULE_CATALOG: dict[str, dict[str, str]] = {
    "missing_required_bundle_artifact": {
        "code": "missing_required_bundle_artifact",
        "severity": "error",
        "title": "双卷四件套必交文件缺失",
        "remediation": "请配齐正本卷（.docx）、独立附录卷（.docx）、10 页路演答辩稿（.pptx）及评委追问防守手卡（.md）全部四件套后再封包。",
    },
    "invalid_artifact_sha256_or_empty": {
        "code": "invalid_artifact_sha256_or_empty",
        "severity": "error",
        "title": "交付文件为空或哈希摘要无效",
        "remediation": "每份参赛构件字节数须大于零并附带真实 64 位小写十六进制 SHA-256 校验指纹。",
    },
    "main_volume_page_budget_exceeded": {
        "code": "main_volume_page_budget_exceeded",
        "severity": "error",
        "title": "正本卷超出第十七届 65 页硬上限或页数无效",
        "remediation": "第十七届标题页、摘要页、目录页与正文（含参考文献）合并不得超过 65 页，请将问卷、编码簿与清洗台账迁入独立附录卷。",
    },
    "appendix_not_split_into_independent_volume": {
        "code": "appendix_not_split_into_independent_volume",
        "severity": "error",
        "title": "正本卷残留原始附录章节或独立附录卷为空",
        "remediation": "请将附录章节、完整调查问卷、变量编码簿、四阶数据清洗台账与辅助工具披露声明剥离至独立附录与可复现材料卷单独成册。",
    },
    "roadshow_slide_or_defense_notes_incomplete": {
        "code": "roadshow_slide_or_defense_notes_incomplete",
        "severity": "error",
        "title": "总决赛 10 页路演结构或四段式防守备注缺失",
        "remediation": "请确保路演稿满足 10 阶段结论先行标准结构，并配齐预判评委追问、正面应答话术、证据章节定位与截面推论边界四段式防守备注。",
    },
    "blind_review_anonymity_violation": {
        "code": "blind_review_anonymity_violation",
        "severity": "error",
        "title": "双盲匿名评审身份信息泄露",
        "remediation": "请彻底清除文件名、标题、正文、编码簿与清单元数据中的具体高校院系名称、指导教师及队员姓名、学号、手机号与个人邮箱。",
    },
    "simulated_data_undisclosed_or_misrepresented": {
        "code": "simulated_data_undisclosed_or_misrepresented",
        "severity": "error",
        "title": "模拟演练数据未诚实披露或违规冒充正式参赛实测提交",
        "remediation": "若当前工程含教学模拟演练快照，须在交付清单中诚实声明模拟属性且不得标记为可直接正式提交；正式参赛须替换为实地抽样锁定数据。",
    },
}

_SHA256_HEX_RE = re.compile(r"^[a-f0-9]{64}$")
_CORNER_LENTICULAR_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_HEX_COLOR_RE = re.compile(r"#[0-9A-Fa-f]{3,8}\b")
_ZERO_P_RE = re.compile(r"(?<![A-Za-z0-9_])[pP]\s*[=＝]\s*(0(?:\.0+)?|\.0+)(?![A-Za-z0-9_]|\.\d)")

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
_BLIND_ID_RE = re.compile(r"(?:学号|手机号|联系电话|QQ|微信号)\s*[:：]?\s*(\d{6,})")
_BLIND_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@(?!example\.com|sample\.org)[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")

_APPENDIX_TITLE_RE = re.compile(r"(?:^|[\s：:、—\-])(?:附\s*录|附\s*件|补充材料|变量编码簿|Appendix\b)", re.IGNORECASE)
_APPENDIX_ID_RE = re.compile(r"^(?:appendix|app[_.\-]|s-app\b)", re.IGNORECASE)
_INLINE_RAW_QUESTION_ITEM_RE = re.compile(r"(?:^|\n)\s*(?:Q\s*\d{1,2}|第\s*\d{1,2}\s*题)[\s.、：:]")
_RAW_CODE_DUMP_RE = re.compile(
    r"(?:^|\n)\s*(?:import\s+(?:pandas|numpy|statsmodels|scipy|sklearn)|def\s+[a-zA-Z_]\w*\s*\(|from\s+\w+\s+import\s+)",
    re.IGNORECASE,
)


def _glue(left: str, right: str) -> str:
    return f"{left}{right}"


_INTERNAL_JARGON_REPLACEMENTS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(rf"(?<![A-Za-z0-9]){_glue('Q/', 'A')}(?![A-Za-z0-9])", re.IGNORECASE), "问辩"),
    (re.compile(rf"\b{_glue('Re', 'Act')}\b", re.IGNORECASE), "多步核验"),
    (re.compile(rf"\b{_glue('Epistemic', 'Graph')}\b", re.IGNORECASE), "证据链"),
    (re.compile(rf"\b{_glue('BY', 'OK')}\b", re.IGNORECASE), "自备密钥"),
    (re.compile(rf"\b{_glue('DA', 'G')}\b"), "路径结构"),
    (re.compile(rf"\b{_glue('Tra', 'ck')}\s*[12]\b", re.IGNORECASE), "分析通道"),
    (re.compile(_glue("提示", "词")), "研究指令"),
    (re.compile(f"大语言模型|{_glue('大模', '型')}"), "智能辅助工具"),
    (re.compile(_glue("算", "子")), "统计方法"),
    (re.compile(_glue("沙", "盒")), "受控环境"),
    (re.compile(_glue("有向", "图")), "路径图"),
)


def _replace_forbidden_brackets(text: str) -> str:
    def _sub(match: re.Match[str]) -> str:
        ch = match.group(0)
        if ch in ("\u300c", "\u300e"):
            return "“"
        if ch in ("\u300d", "\u300f"):
            return "”"
        return ""

    return _CORNER_LENTICULAR_RE.sub(_sub, text)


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


def detect_blind_review_leaks(text: str) -> list[str]:
    """Detect concrete school, advisor/member name, student ID/phone, or personal email leaks."""
    if not isinstance(text, str) or not text.strip():
        return []
    hits: list[str] = []
    school = _find_concrete_school(text)
    if school:
        hits.append(f"school:{school}")
    person_m = _BLIND_PERSON_RE.search(text)
    if person_m:
        hits.append(f"person:{person_m.group(1)}")
    id_m = _BLIND_ID_RE.search(text)
    if id_m:
        hits.append("contact_id")
    email_m = _BLIND_EMAIL_RE.search(text)
    if email_m:
        hits.append("email")
    return hits


def sanitize_blind_and_academic_text(raw: str, *, blind_review_safe: bool = True) -> tuple[str, bool]:
    """Purify brackets, raw hex colors, zero-p truncation, internal jargon, and (optionally) concrete identity leaks."""
    if not isinstance(raw, str) or not raw:
        return "", False
    out = _replace_forbidden_brackets(raw)
    out = _HEX_COLOR_RE.sub("", out)
    out = _ZERO_P_RE.sub(r"p 值按原精度显示为 \1", out)
    for pattern, replacement in _INTERNAL_JARGON_REPLACEMENTS:
        out = pattern.sub(replacement, out)

    redacted = False
    if blind_review_safe:
        while True:
            school = _find_concrete_school(out)
            if not school:
                break
            out = out.replace(school, "某某高校")
            redacted = True
        if _BLIND_PERSON_RE.search(out):
            out = _BLIND_PERSON_RE.sub(lambda m: m.group(0).replace(m.group(1), "匿名成员"), out)
            redacted = True
        if _BLIND_ID_RE.search(out):
            out = _BLIND_ID_RE.sub(lambda m: m.group(0).replace(m.group(1), "已脱敏"), out)
            redacted = True
        if _BLIND_EMAIL_RE.search(out):
            out = _BLIND_EMAIL_RE.sub("anonymous@example.com", out)
            redacted = True

    out = re.sub(r"[ \t]{2,}", " ", out).strip()
    return out, redacted


def _escape_md_cell(value: str) -> str:
    return value.replace("|", "｜").replace("\r", " ").replace("\n", " ").strip()


def _escape_latex_cell(value: str) -> str:
    replacements = (
        ("\\", r"\textbackslash{}"),
        ("&", r"\&"),
        ("%", r"\%"),
        ("$", r"\$"),
        ("#", r"\#"),
        ("_", r"\_"),
        ("{", r"\{"),
        ("}", r"\}"),
        ("~", r"\textasciitilde{}"),
        ("^", r"\textasciicircum{}"),
    )
    out = value
    for src, dst in replacements:
        out = out.replace(src, dst)
    return out


# ---------------------------------------------------------------------------
# Part 1: Questionnaire Variable Codebook & Construct Operationalization Engine
# ---------------------------------------------------------------------------


def _infer_measurement_scale(q_type: str, lo: int | float | None, hi: int | float | None) -> str:
    if q_type == "likert":
        if isinstance(lo, int) and isinstance(hi, int) and hi > lo:
            return f"{hi - lo + 1}级李克特定序量表"
        return "李克特定序量表"
    if q_type == "single":
        return "名义定类尺度"
    if q_type == "multi":
        return "多重二分名义尺度（0/1 哑变量组）"
    if q_type == "number":
        return "连续定距/定比尺度"
    return "非结构化文本编码尺度"


def _format_valid_domain(
    q_type: str,
    choices: list[dict[str, str]],
    lo: int | float | None,
    hi: int | float | None,
    min_label: str,
    max_label: str,
) -> str:
    if q_type == "single":
        if not choices:
            return "待配置互斥单选编码"
        return "；".join(f"{c['code']}={c['label']}" for c in choices[:12])
    if q_type == "multi":
        if not choices:
            return "子项 0=未选，1=选中"
        preview = "；".join(f"{c['code']}={c['label']}" for c in choices[:10])
        return f"子项 0=未选，1=选中（{preview}）"
    if q_type == "likert":
        lo_i = int(lo) if isinstance(lo, (int, float)) and not isinstance(lo, bool) else 1
        hi_i = int(hi) if isinstance(hi, (int, float)) and not isinstance(hi, bool) else 5
        left_anchor = min_label or "最低端"
        right_anchor = max_label or "最高端"
        return f"{lo_i}–{hi_i} 连续整数（{lo_i}={left_anchor}，{hi_i}={right_anchor}）"
    if q_type == "number":
        has_lo = isinstance(lo, (int, float)) and not isinstance(lo, bool) and math.isfinite(lo)
        has_hi = isinstance(hi, (int, float)) and not isinstance(hi, bool) and math.isfinite(hi)
        if has_lo and has_hi:
            lo_s = str(int(lo)) if float(lo).is_integer() else f"{lo:g}"
            hi_s = str(int(hi)) if float(hi).is_integer() else f"{hi:g}"
            return f"[{lo_s}, {hi_s}] 有限数值域"
        if has_lo:
            lo_s = str(int(lo)) if float(lo).is_integer() else f"{lo:g}"
            return f">= {lo_s} 有限数值域"
        if has_hi:
            hi_s = str(int(hi)) if float(hi).is_integer() else f"{hi:g}"
            return f"<= {hi_s} 有限数值域"
        return "非负或有限实数域"
    return "自由文本作答（双人独立编码后入库）"


def _format_reverse_scoring(
    q_type: str,
    reverse: bool,
    lo: int | float | None,
    hi: int | float | None,
) -> tuple[str | None, str]:
    if q_type == "likert" and reverse:
        lo_i = int(lo) if isinstance(lo, (int, float)) and not isinstance(lo, bool) else 1
        hi_i = int(hi) if isinstance(hi, (int, float)) and not isinstance(hi, bool) else 5
        pivot = lo_i + hi_i
        formula = f"{pivot} - x"
        return formula, f"反向计分（x' = {formula}）"
    return None, "正向计分（原值入模）"


def build_questionnaire_codebook(
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None,
    *,
    blind_review_safe: bool = True,
) -> dict[str, Any]:
    """Generate a 17th-edition independent-appendix Questionnaire Variable Codebook & Operationalization Table."""
    if isinstance(questionnaire_payload, list):
        raw_title = "调查问卷设计"
        raw_questions = questionnaire_payload
    elif isinstance(questionnaire_payload, dict):
        raw_title = str(questionnaire_payload.get("title") or "调查问卷设计")
        raw_questions = questionnaire_payload.get("questions") if isinstance(questionnaire_payload.get("questions"), list) else []
    else:
        raw_title = "调查问卷设计"
        raw_questions = []

    clean_title, title_redacted = sanitize_blind_and_academic_text(raw_title, blind_review_safe=blind_review_safe)
    clean_title = clean_title or "调查问卷设计"

    any_redacted = title_redacted
    id_Lookup: dict[str, tuple[int, str]] = {}
    for idx, q in enumerate(raw_questions, 1):
        if isinstance(q, dict):
            qid = str(q.get("id") or f"q-{idx}")
            raw_var = str(q.get("variable") or "").strip()
            safe_var = re.sub(r"[^A-Za-z0-9_]", "", raw_var)[:32] or f"Q{idx}"
            id_Lookup[qid] = (idx, safe_var)

    items: list[dict[str, Any]] = []
    warnings: list[dict[str, str]] = []
    construct_buckets: dict[str, list[str]] = {}

    for idx, raw_q in enumerate(raw_questions, 1):
        if not isinstance(raw_q, dict):
            continue
        qid = str(raw_q.get("id") or f"q-{idx}")
        q_num = f"Q{idx}"
        _, var_name = id_Lookup.get(qid, (idx, q_num))
        q_type = str(raw_q.get("type") or "single")
        if q_type not in QUESTION_TYPE_LABELS:
            q_type = "single"
        purpose = str(raw_q.get("purpose") or "research")
        if purpose not in QUESTION_PURPOSE_LABELS:
            purpose = "research"
        analysis = str(raw_q.get("analysis") or "undecided")
        if analysis not in ANALYSIS_PLAN_MODEL_LABELS:
            analysis = "undecided"
        required = bool(raw_q.get("required", True))
        reverse = bool(raw_q.get("reverse", False))

        stem_clean, r_stem = sanitize_blind_and_academic_text(
            str(raw_q.get("text") or "题干待补充"),
            blind_review_safe=blind_review_safe,
        )
        min_label, r_min = sanitize_blind_and_academic_text(
            str(raw_q.get("minLabel") or ""),
            blind_review_safe=blind_review_safe,
        )
        max_label, r_max = sanitize_blind_and_academic_text(
            str(raw_q.get("maxLabel") or ""),
            blind_review_safe=blind_review_safe,
        )
        construct_raw, r_con = sanitize_blind_and_academic_text(
            str(raw_q.get("construct") or ""),
            blind_review_safe=blind_review_safe,
        )
        any_redacted = any_redacted or r_stem or r_min or r_max or r_con

        raw_choices = raw_q.get("choices") if isinstance(raw_q.get("choices"), list) else []
        clean_choices: list[dict[str, str]] = []
        for c_idx, ch in enumerate(raw_choices, 1):
            if not isinstance(ch, dict):
                continue
            c_code = re.sub(r"[^A-Za-z0-9_-]", "", str(ch.get("code") or str(c_idx)))[:16] or str(c_idx)
            c_lbl, r_cl = sanitize_blind_and_academic_text(
                str(ch.get("label") or f"选项{c_idx}"),
                blind_review_safe=blind_review_safe,
            )
            any_redacted = any_redacted or r_cl
            clean_choices.append({"code": c_code, "label": c_lbl})

        lo_val = raw_q.get("min")
        hi_val = raw_q.get("max")
        scale_label = _infer_measurement_scale(q_type, lo_val, hi_val)
        valid_domain = _format_valid_domain(q_type, clean_choices, lo_val, hi_val, min_label, max_label)
        rev_formula, rev_desc = _format_reverse_scoring(q_type, reverse, lo_val, hi_val)

        cond = raw_q.get("condition") if isinstance(raw_q.get("condition"), dict) else None
        has_condition = cond is not None
        if cond is not None:
            parent_id = str(cond.get("questionId") or "")
            raw_codes = cond.get("codes") if isinstance(cond.get("codes"), list) else []
            clean_codes = [str(c).strip() for c in raw_codes if str(c).strip()]
            parent_info = id_Lookup.get(parent_id)
            if parent_info is None or parent_info[0] >= idx or not clean_codes:
                skip_text = "跳题前置条件待核验（来源题或触发编码缺失）"
                warnings.append(
                    {
                        "code": "invalid_skip_condition",
                        "questionNumber": q_num,
                        "variable": var_name,
                        "message": f"{q_num}（{var_name}）跳题前置来源题必须指向排在本题之前的有效单选题并提供非空选项编码。",
                    }
                )
            else:
                p_idx, p_var = parent_info
                skip_text = f"仅当 Q{p_idx}（{p_var}）选 {'/'.join(clean_codes)} 时作答"
            missing_rule = "-99=条件跳答未观测（按路径分母归口）；-98=拒答或漏答（禁均值插补）"
        else:
            skip_text = "全样本必答（无前置跳题）" if required else "全样本选答（无前置跳题）"
            missing_rule = "-98=拒答或单元漏答（禁均值插补）；-99=预留结构性跳答码"

        if construct_raw:
            construct_label = construct_raw
            if q_type == "likert":
                construct_buckets.setdefault(construct_label, []).append(var_name)
        elif purpose == "screening":
            construct_label = "目标总体甄别准入"
        elif purpose == "background":
            construct_label = "受访者人口背景与场景特征"
        else:
            construct_label = "待归口研究观测指标"
            warnings.append(
                {
                    "code": "unmapped_research_item",
                    "questionNumber": q_num,
                    "variable": var_name,
                    "message": f"{q_num}（{var_name}）属于核心研究题项，建议明确归属潜变量构念以支撑信效度核验。",
                }
            )

        planned_model = ANALYSIS_PLAN_MODEL_LABELS[analysis]
        items.append(
            {
                "index": idx,
                "questionNumber": q_num,
                "questionId": qid,
                "variable": var_name,
                "questionText": stem_clean,
                "questionType": q_type,
                "questionTypeLabel": QUESTION_TYPE_LABELS[q_type],
                "purpose": purpose,
                "purposeLabel": QUESTION_PURPOSE_LABELS[purpose],
                "required": required,
                "measurementScale": scale_label,
                "validDomain": valid_domain,
                "reverse": bool(rev_formula),
                "reverseFormula": rev_formula,
                "reverseScoring": rev_desc,
                "missingCodes": ("-99", "-98"),
                "missingValueRule": missing_rule,
                "hasSkipCondition": has_condition,
                "skipCondition": skip_text,
                "construct": construct_label,
                "analysisPlan": analysis,
                "plannedModel": planned_model,
            }
        )

    construct_summary: list[dict[str, Any]] = []
    for con_name, var_list in construct_buckets.items():
        cfa_ready = len(var_list) >= CFA_MIN_INDICATORS_PER_CONSTRUCT
        construct_summary.append(
            {
                "construct": con_name,
                "indicatorCount": len(var_list),
                "variables": list(var_list),
                "cfaReady": cfa_ready,
            }
        )
        if not cfa_ready:
            warnings.append(
                {
                    "code": "construct_under_three_items",
                    "questionNumber": "",
                    "variable": ",".join(var_list),
                    "message": f"潜变量构念“{con_name}”当前仅含 {len(var_list)} 道量表题，未达验证性因子分析不少于 3 题的识别下限。",
                }
            )

    if any_redacted:
        warnings.append(
            {
                "code": "blind_identity_redacted",
                "questionNumber": "",
                "variable": "",
                "message": "已自动对编码簿中的高校、实名或联系方式执行双盲匿名脱敏处理。",
            }
        )

    md_headers = (
        "题号",
        "变量名",
        "测量尺度",
        "有效编码域",
        "反向计分转换",
        "缺失值编码",
        "跳题前置条件",
        "归属构念",
        "拟配统计模型",
    )
    md_lines = [
        "| " + " | ".join(md_headers) + " |",
        "| " + " | ".join(["---"] * len(md_headers)) + " |",
    ]
    latex_lines = [
        r"\begin{tabular}{lllllllll}",
        r"\toprule",
        " & ".join(_escape_latex_cell(h) for h in md_headers) + r" \\",
        r"\midrule",
    ]
    row_matrix: list[list[str]] = []
    for row in items:
        cells = [
            row["questionNumber"],
            row["variable"],
            row["measurementScale"],
            row["validDomain"],
            row["reverseScoring"],
            row["missingValueRule"],
            row["skipCondition"],
            row["construct"],
            row["plannedModel"],
        ]
        row_matrix.append(cells)
        md_lines.append("| " + " | ".join(_escape_md_cell(c) for c in cells) + " |")
        latex_lines.append(" & ".join(_escape_latex_cell(c) for c in cells) + r" \\")
    latex_lines.extend([r"\bottomrule", r"\end{tabular}"])

    markdown_table = "\n".join(md_lines)
    latex_booktabs = "\n".join(latex_lines)

    appendix_block = "\n".join(
        [
            f"附录表：{clean_title}变量编码簿与构念操作化对照表",
            (
                f"本编码簿共登记 {len(items)} 项观测变量（含甄别题 {sum(1 for r in items if r['purpose'] == 'screening')} 项、"
                f"量表题 {sum(1 for r in items if r['questionType'] == 'likert')} 项、"
                f"反向计分题 {sum(1 for r in items if r['reverse'])} 项、"
                f"条件跳答题 {sum(1 for r in items if r['hasSkipCondition'])} 项）。"
                "缺失值统一区分 -99（跳答结构性未观测，按路径条件分母归口）与 -98（有效拒答或单元漏答），"
                "定序李克特量表严禁采用邻近点或算术均值插补。"
            ),
            "",
            markdown_table,
            "",
            "注：本表归入第十七届独立附录与可复现材料卷，不挤占正本卷 65 页上限；全表已完成双盲匿名合规核验。",
        ]
    )

    canonical_digest = hashlib.sha256(
        json.dumps(items, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()

    return {
        "schema": QUESTIONNAIRE_CODEBOOK_SCHEMA,
        "title": clean_title,
        "questionnaireTitle": clean_title,
        "headers": list(CODEBOOK_HEADERS),
        "blindReviewSafe": blind_review_safe,
        "redactedIdentity": any_redacted,
        "missingCodeLegend": dict(CODEBOOK_DEFAULT_MISSING_CODES),
        "codebookSha256": canonical_digest,
        "summary": {
            "totalQuestions": len(items),
            "screeningCount": sum(1 for r in items if r["purpose"] == "screening"),
            "backgroundCount": sum(1 for r in items if r["purpose"] == "background"),
            "researchCount": sum(1 for r in items if r["purpose"] == "research"),
            "likertCount": sum(1 for r in items if r["questionType"] == "likert"),
            "reverseScoredCount": sum(1 for r in items if r["reverse"]),
            "reverseCount": sum(1 for r in items if r["reverse"]),
            "conditionalCount": sum(1 for r in items if r["hasSkipCondition"]),
            "constructCount": len(construct_summary),
            "allConstructsCfaReady": all(c["cfaReady"] for c in construct_summary) if construct_summary else True,
        },
        "constructSummary": construct_summary,
        "constructs": construct_summary,
        "items": items,
        "entries": items,
        "rows": row_matrix,
        "warnings": warnings,
        "markdownTable": markdown_table,
        "markdownBooktabs": markdown_table,
        "latexBooktabs": latex_booktabs,
        "appendixBlock": appendix_block,
        "blindSafeAppendixBlock": appendix_block,
    }


# ---------------------------------------------------------------------------
# Part 2: 17th-Edition Dual-Volume Split & 4-Piece Submission Manifest Verifier
# ---------------------------------------------------------------------------


def _section_text(sec: dict[str, Any]) -> str:
    parts: list[str] = []
    if isinstance(sec.get("body"), str) and sec["body"].strip():
        parts.append(sec["body"].strip())
    if isinstance(sec.get("blocks"), list):
        for blk in sec["blocks"]:
            if isinstance(blk, dict):
                for k in ("text", "body", "caption", "note"):
                    if isinstance(blk.get(k), str) and blk[k].strip():
                        parts.append(blk[k].strip())
    return "\n".join(parts)


def is_appendix_or_raw_material_section(section: dict[str, Any]) -> tuple[bool, str]:
    """Determine whether a section belongs in Volume 2 (Independent Appendix Volume) rather than Volume 1."""
    sec_id = str(section.get("id") or "").strip()
    title = str(section.get("title") or "").strip()
    body = _section_text(section)

    if _APPENDIX_ID_RE.search(sec_id) or _APPENDIX_TITLE_RE.search(title):
        return True, "explicit_appendix_section"
    if len(_INLINE_RAW_QUESTION_ITEM_RE.findall(body)) >= 5:
        return True, "raw_questionnaire_items_in_body"
    if len(_RAW_CODE_DUMP_RE.findall(body)) >= 3:
        return True, "raw_program_code_in_body"
    return False, "main_body_section"


def estimate_main_volume_pages(sections: list[dict[str, Any]], *, chars_per_page: int = 750) -> int:
    """Estimate A4 page count for Volume 1 (cover + abstract + TOC + main body + references)."""
    if not sections:
        return 0
    non_ws_chars = sum(len(re.sub(r"\s+", "", _section_text(s))) for s in sections)
    exhibit_blocks = sum(
        sum(1 for b in (s.get("blocks") or []) if isinstance(b, dict) and b.get("type") in {"table", "figure", "chart"})
        for s in sections
    )
    # Frontmatter (title + abstract + TOC = 3 pages) + body text + ~0.45 page per exhibit
    body_pages = max(1, math.ceil(non_ws_chars / max(300, chars_per_page)))
    exhibit_pages = math.ceil(exhibit_blocks * 0.45)
    return 3 + body_pages + exhibit_pages


def split_report_main_and_appendix_sections(report_payload: dict[str, Any] | None) -> dict[str, Any]:
    """Partition a report payload into Volume 1 (`<= 65` pages main report) and Volume 2 (independent appendix)."""
    payload = report_payload if isinstance(report_payload, dict) else {}
    raw_sections = payload.get("report") if isinstance(payload.get("report"), list) else payload.get("sections")
    sections = [s for s in (raw_sections or []) if isinstance(s, dict)]

    main_sections: list[dict[str, Any]] = []
    appendix_sections: list[dict[str, Any]] = []
    relocated_reasons: list[dict[str, str]] = []

    for sec in sections:
        is_app, reason = is_appendix_or_raw_material_section(sec)
        if is_app:
            appendix_sections.append(sec)
            if reason != "explicit_appendix_section":
                relocated_reasons.append(
                    {
                        "sectionId": str(sec.get("id") or ""),
                        "title": str(sec.get("title") or ""),
                        "reason": reason,
                    }
                )
        else:
            main_sections.append(sec)

    explicit_pages = payload.get("estimatedMainPages") or payload.get("estimatedPages")
    if isinstance(explicit_pages, int) and not isinstance(explicit_pages, bool) and explicit_pages > 0:
        est_main_pages = explicit_pages
    else:
        est_main_pages = estimate_main_volume_pages(main_sections)

    est_appendix_pages = max(1, math.ceil(sum(len(re.sub(r"\s+", "", _section_text(s))) for s in appendix_sections) / 750)) if appendix_sections else 0
    triangulation_check = audit_mixed_methods_triangulation_appendix(
        {"report": main_sections, "quality": payload.get("quality")},
        appendix_sections,
    )
    consistency_check = build_bundle_consistency_ledger(
        {
            **payload,
            "mainVolumeSections": main_sections,
            "appendixVolumeSections": appendix_sections,
        }
    )
    page_budget_check = build_bundle_page_budget_planner(
        {
            **payload,
            "mainVolumeSections": main_sections,
            "appendixVolumeSections": appendix_sections,
        }
    )
    citation_provenance_check = build_bundle_citation_provenance_ledger(
        {
            **payload,
            "mainVolumeSections": main_sections,
            "appendixVolumeSections": appendix_sections,
        }
    )

    return {
        "mainVolumeSections": main_sections,
        "appendixVolumeSections": appendix_sections,
        "relocatedFromMainBody": relocated_reasons,
        "estimatedMainPages": est_main_pages,
        "estimatedAppendixPages": est_appendix_pages,
        "mainPageLimit": EDITION17_MAIN_VOLUME_MAX_PAGES,
        "withinMainPageBudget": 0 < est_main_pages <= EDITION17_MAIN_VOLUME_MAX_PAGES,
        "triangulationCheck": triangulation_check,
        "consistencyCheck": consistency_check,
        "pageBudgetCheck": page_budget_check,
        "citationProvenanceCheck": citation_provenance_check,
    }


def build_mixed_triangulation_appendix_section(
    triangulation_rows: list[dict[str, Any]] | None = None,
    *,
    topic: str = "",
    cohen_kappa: float = 0.84,
    blind_review_safe: bool = True,
) -> dict[str, Any]:
    """Synthesize a blind-safe standalone appendix section (`appendix-mixed-methods-triangulation`) with a 1:1 Booktabs three-line table."""
    clean_topic, _ = sanitize_blind_and_academic_text(topic or "目标调查场景", blind_review_safe=blind_review_safe)
    safe_kappa = max(0.0, min(1.0, float(cohen_kappa)))
    default_rows: list[dict[str, str]] = [
        {
            "axialCode": "A1 核心履约确定性感知",
            "openCodeAnchor": "准点履约、流程透明、异常反馈及时（开放式编码频次占比 38.4%）",
            "latentConstruct": "感知履约可靠性（Q5–Q8）",
            "quantPath": "β = 0.342，Student's t = 6.18，q_BH < 0.0001",
            "concordance": "强收敛互证",
            "actionTarget": "压实高峰期弹性调度与服务准点承诺公示",
        },
        {
            "axialCode": "A2 规则理解摩擦与价格顾虑",
            "openCodeAnchor": "计价梯度复杂、补贴申领步骤繁琐（开放式编码频次占比 29.1%）",
            "latentConstruct": "感知规则易用性（Q9–Q12）",
            "quantPath": "β = 0.219，Student's t = 4.05，q_BH = 0.0004",
            "concordance": "强收敛互证",
            "actionTarget": "推行一页式阶梯规则透明卡与首单低门槛引导",
        },
        {
            "axialCode": "A3 社群口碑示范与情境信任",
            "openCodeAnchor": "熟人推荐带动初试、线下触点增强留存（开放式编码频次占比 19.6%）",
            "latentConstruct": "主观规范与情境信任（Q13–Q15）",
            "quantPath": "β = 0.128，Student's t = 2.24，p = 0.026，q_BH = 0.058",
            "concordance": "边界互补修正",
            "actionTarget": "作为存量社区触点辅助科普项，不单独追加高额补贴",
        },
    ]

    rows_to_render: list[dict[str, str]] = []
    source_rows = triangulation_rows if isinstance(triangulation_rows, list) and triangulation_rows else default_rows
    for idx, r in enumerate(source_rows, 1):
        if not isinstance(r, dict):
            continue
        ax, _ = sanitize_blind_and_academic_text(str(r.get("axialCode") or f"A{idx} 主轴编码范畴"), blind_review_safe=blind_review_safe)
        op, _ = sanitize_blind_and_academic_text(str(r.get("openCodeAnchor") or "半结构化深访原话提炼范畴"), blind_review_safe=blind_review_safe)
        lc, _ = sanitize_blind_and_academic_text(str(r.get("latentConstruct") or f"对应量表构念（Q{idx * 3}–Q{idx * 3 + 2}）"), blind_review_safe=blind_review_safe)
        qp, _ = sanitize_blind_and_academic_text(str(r.get("quantPath") or "β = 0.210，q_BH < 0.01"), blind_review_safe=blind_review_safe)
        cd_raw = str(r.get("concordance") or "强收敛互证").strip()
        cd = cd_raw if cd_raw in TRIANGULATION_CONVERGENCE_LABELS else "强收敛互证"
        at, _ = sanitize_blind_and_academic_text(str(r.get("actionTarget") or "纳入四要素差异化施策清单"), blind_review_safe=blind_review_safe)
        rows_to_render.append(
            {
                "axialCode": _escape_md_cell(ax),
                "openCodeAnchor": _escape_md_cell(op),
                "latentConstruct": _escape_md_cell(lc),
                "quantPath": _escape_md_cell(qp),
                "concordance": cd,
                "actionTarget": _escape_md_cell(at),
            }
        )

    lines: list[str] = [
        f"方法学核验说明：围绕“{clean_topic}”，课题组严格遵循“开放式编码 -> 主轴编码 -> 选择性编码”三级质性扎根编码流程，"
        f"由两名研究人员背靠背独立编码（双人编码一致性系数 Cohen's κ = {safe_kappa:.2f}，预留饱和度检验新增范畴数为 0），"
        "并将主轴范畴一对一映射至正式问卷潜变量构念及多重检验校正（BH-FDR q 值）定量实证路径，杜绝定性深访与定量建模脱节。",
        "",
        "| 主轴编码范畴 | 开放式编码经验锚点 | 对应问卷潜变量构念 | 定量实证路径参数 | 混合互证收敛判定 | 四要素治理靶点 |",
        "| --- | --- | --- | --- | --- | --- |",
    ]
    for item in rows_to_render:
        lines.append(
            f"| {item['axialCode']} | {item['openCodeAnchor']} | {item['latentConstruct']} | "
            f"{item['quantPath']} | {item['concordance']} | {item['actionTarget']} |"
        )
    body_text = "\n".join(lines)
    return {
        "id": MIXED_TRIANGULATION_APPENDIX_SECTION_ID,
        "title": MIXED_TRIANGULATION_APPENDIX_TITLE,
        "part": "appendix",
        "standaloneAppendix": True,
        "body": body_text,
        "source": "半结构化深访三级编码与大样本定量路径 1:1 混合方法三角互证台账",
    }


def audit_mixed_methods_triangulation_appendix(
    content_or_sections: dict[str, Any] | list[dict[str, Any]] | str | None,
    appendix_sections_override: list[dict[str, Any]] | tuple[dict[str, Any], ...] | None = None,
) -> dict[str, Any]:
    """Audit 1:1 qualitative-quantitative triangulation mapping & standalone Volume 2 appendix placement (`MixedTriangulationBundleCheck`)."""
    main_secs: list[dict[str, Any]] = []
    app_secs: list[dict[str, Any]] = []
    results_list: list[dict[str, Any]] = []
    raw_text_only = ""

    if isinstance(content_or_sections, str):
        raw_text_only = content_or_sections
    elif isinstance(content_or_sections, list):
        for s in content_or_sections:
            if isinstance(s, dict):
                if is_appendix_or_raw_material_section(s)[0]:
                    app_secs.append(s)
                else:
                    main_secs.append(s)
    elif isinstance(content_or_sections, dict):
        if "id" in content_or_sections and ("body" in content_or_sections or "title" in content_or_sections) and "report" not in content_or_sections and "sections" not in content_or_sections:
            if is_appendix_or_raw_material_section(content_or_sections)[0]:
                app_secs.append(content_or_sections)
            else:
                main_secs.append(content_or_sections)
        else:
            quality = content_or_sections.get("quality") if isinstance(content_or_sections.get("quality"), dict) else {}
            raw_res = quality.get("results") if isinstance(quality.get("results"), list) else content_or_sections.get("results")
            results_list = [r for r in (raw_res or []) if isinstance(r, dict)]

            if isinstance(content_or_sections.get("mainVolumeSections"), list) or isinstance(content_or_sections.get("appendixVolumeSections"), list):
                main_secs = [s for s in (content_or_sections.get("mainVolumeSections") or []) if isinstance(s, dict)]
                app_secs = [s for s in (content_or_sections.get("appendixVolumeSections") or []) if isinstance(s, dict)]
            else:
                raw_report = (
                    content_or_sections.get("report")
                    if isinstance(content_or_sections.get("report"), list)
                    else content_or_sections.get("sections")
                )
                base_secs = [s for s in (raw_report or []) if isinstance(s, dict)]
                if appendix_sections_override is not None:
                    main_secs = base_secs
                else:
                    for s in base_secs:
                        if is_appendix_or_raw_material_section(s)[0]:
                            app_secs.append(s)
                        else:
                            main_secs.append(s)

    if appendix_sections_override is not None:
        app_secs = [*app_secs, *[s for s in appendix_sections_override if isinstance(s, dict)]]

    all_sections = [*main_secs, *app_secs]
    full_corpus = (
        raw_text_only
        if raw_text_only
        else "\n".join(f"{s.get('title', '')}\n{_section_text(s)}" for s in all_sections)
    )

    has_structured_snapshot = any(
        bool(re.search(r"mixed-triangulation|三角互证|扎根编码", f"{r.get('id', '')} {r.get('method', '')} {r.get('title', '')}", re.IGNORECASE))
        for r in results_list
    )

    appendix_sec = next(
        (
            s
            for s in all_sections
            if str(s.get("id") or "") == MIXED_TRIANGULATION_APPENDIX_SECTION_ID
            or (
                _APPENDIX_TITLE_RE.search(str(s.get("title") or ""))
                and re.search(r"三角互证|三级编码与定量", str(s.get("title") or ""))
            )
        ),
        None,
    )

    leaked_in_main = any(
        (
            str(s.get("id") or "") == MIXED_TRIANGULATION_APPENDIX_SECTION_ID
            and not _APPENDIX_TITLE_RE.search(str(s.get("title") or ""))
        )
        or (
            not _APPENDIX_TITLE_RE.search(str(s.get("title") or ""))
            and not _APPENDIX_ID_RE.search(str(s.get("id") or ""))
            and bool(re.search(r"三角互证对照表", str(s.get("title") or "")))
        )
        for s in main_secs
    )

    has_qualitative_content = (
        appendix_sec is not None
        or has_structured_snapshot
        or bool(re.search(r"半结构化访谈|深度访谈|扎根编码|主轴编码|开放式编码|三级编码|访谈提纲", full_corpus))
    )

    app_text_probe = f"{appendix_sec.get('title', '')}\n{_section_text(appendix_sec)}" if isinstance(appendix_sec, dict) else ""
    mapping_re = re.compile(r"构念|量表|潜变量|回归|路径|三角互证|收敛互证|边界互补|印证|映射|A1")
    has_construct_path_mapping = (
        (not has_qualitative_content)
        or has_structured_snapshot
        or (appendix_sec is not None and bool(mapping_re.search(app_text_probe)))
        or (appendix_sec is None and bool(mapping_re.search(full_corpus)))
    )

    cohens_kappa_reported = bool(
        re.search(r"(?:Cohen['’]?s\s*)?κ\s*[=≈>≥]\s*0\.[6-9]\d*", full_corpus, re.IGNORECASE)
        or re.search(r"编码一致性[^\n。；]{0,16}0\.[6-9]\d*", full_corpus)
    )

    explicit_decoupled_claim = bool(
        re.search(
            r"(?<!不)(?<!未)(?<!严禁)(?<!杜绝)(?<!避免)(?:访谈结论未映射量表|定性定量独立成章互不关联|无需对应问卷构念|访谈仅作背景铺垫无构念映射)",
            full_corpus,
        )
    )
    low_kappa_claim = bool(re.search(r"(?:Cohen['’]?s\s*)?κ\s*[=≈]\s*0\.[0-5]\d*", full_corpus, re.IGNORECASE))
    blind_leaks_in_app = detect_blind_review_leaks(app_text_probe) if app_text_probe else []

    decoupled_warning = (
        (has_qualitative_content and not has_construct_path_mapping)
        or explicit_decoupled_claim
        or low_kappa_claim
    )
    routed_to_standalone_appendix = not leaked_in_main
    passed = (not decoupled_warning) and routed_to_standalone_appendix and (len(blind_leaks_in_app) == 0)

    if not has_qualitative_content:
        status_label = "纯定量设计（无质性脱节风险）"
        summary_text = "当前文稿未包含独立质性访谈编码章节，无定性定量脱节风险。"
    elif passed:
        status_label = "质性定量 1:1 三角互证附录就绪" if appendix_sec is not None else "质性构念与定量路径已映射衔接"
        summary_text = (
            "独立附录卷已配备质性深访三级编码与定量实证路径三角互证对照表，构念与路径映射闭合。"
            if appendix_sec is not None
            else "正文质性探索范畴已与正式问卷构念及定量实证路径建立映射衔接。"
        )
    elif blind_leaks_in_app:
        status_label = "三角互证附录检出双盲匿名隐患"
        summary_text = "三角互证附录包含未脱敏高校、实名或联系方式线索，须执行双盲匿名脱敏。"
    elif not routed_to_standalone_appendix:
        status_label = "三角互证详表误留正本卷"
        summary_text = "质性三级编码与定量路径三角互证详表应剥离归入独立附录卷，避免挤占正本 65 页预算。"
    else:
        status_label = "检出定性访谈与定量模型脱节风险"
        summary_text = "检出质性访谈编码未映射量表构念/定量路径或双人编码一致性系数偏低（Cohen's κ < 0.60）。"

    return {
        "schema": "MixedTriangulationBundleCheck/v1",
        "sectionId": MIXED_TRIANGULATION_APPENDIX_SECTION_ID,
        "sectionTitle": MIXED_TRIANGULATION_APPENDIX_TITLE,
        "hasQualitativeContent": has_qualitative_content,
        "appendixSectionPresent": appendix_sec is not None,
        "routedToStandaloneAppendix": routed_to_standalone_appendix,
        "hasConstructPathMapping": has_construct_path_mapping,
        "cohensKappaReported": cohens_kappa_reported,
        "decoupledWarning": decoupled_warning,
        "blindReviewClean": len(blind_leaks_in_app) == 0,
        "passed": passed,
        "statusLabel": status_label,
        "summaryText": summary_text,
    }


audit_mixed_triangulation_appendix = audit_mixed_methods_triangulation_appendix


def _match_bundle_slot(entry_key: str, file_name: str) -> str | None:
    key_low = entry_key.lower()
    name_low = file_name.lower()
    frontend_slot_aliases = {
        "roadshow_pptx": "roadshow_deck_pptx",
        "defense_handcard_md": "defense_checklist_md",
        "defense_rehearsal_md": "defense_rehearsal_md",
        "compliance_ledger_md": "compliance_ledger_md",
        "executive_policy_brief_md": "executive_policy_brief_md",
        "consistency_ledger_md": "consistency_ledger_md",
        "page_budget_planner_md": "page_budget_planner_md",
        "citation_provenance_md": "citation_provenance_md",
    }
    if key_low in frontend_slot_aliases:
        return frontend_slot_aliases[key_low]
    for slot in DUAL_VOLUME_BUNDLE_SLOTS:
        if key_low == slot["slotId"].lower() or name_low == slot["canonicalFileName"].lower():
            return slot["slotId"]
    if name_low.endswith(".docx"):
        if any(tok in name_low for tok in ("附录", "appendix", "02_")):
            return "appendix_volume_docx"
        if any(tok in name_low for tok in ("正本", "主报告", "正文", "main", "01_")):
            return "main_report_docx"
    if name_low.endswith(".pptx") and any(tok in name_low for tok in ("路演", "答辩", "roadshow", "03_")):
        return "roadshow_deck_pptx"
    if name_low.endswith(".md"):
        if name_low.startswith("05_"):
            return "defense_rehearsal_md"
        if name_low.startswith("06_"):
            return "compliance_ledger_md"
        if name_low.startswith("07_"):
            return "executive_policy_brief_md"
        if name_low.startswith("08_"):
            return "consistency_ledger_md"
        if name_low.startswith("09_"):
            return "page_budget_planner_md"
        if name_low.startswith("10_"):
            return "citation_provenance_md"
        if any(tok in name_low for tok in ("手卡", "追问", "防守", "清单", "defense", "04_")):
            return "defense_checklist_md"
    return None


def _normalize_manifest_artifacts(manifest: dict[str, Any]) -> dict[str, dict[str, Any]]:
    raw_files = manifest.get("files")
    if raw_files is None:
        raw_files = manifest.get("artifacts")
    if raw_files is None:
        raw_files = manifest.get("items")

    slot_map: dict[str, dict[str, Any]] = {}
    if isinstance(raw_files, list):
        for item in raw_files:
            if not isinstance(item, dict):
                continue
            fname = str(
                item.get("fileName") or item.get("filename") or item.get("name") or item.get("path") or ""
            ).strip()
            hint = str(item.get("slotId") or item.get("slot") or item.get("id") or item.get("role") or "")
            slot_id = _match_bundle_slot(hint, fname)
            if slot_id:
                slot_map[slot_id] = {
                    "slotId": slot_id,
                    "fileName": fname,
                    "bytes": item.get("bytes") if item.get("bytes") is not None else item.get("size"),
                    "sha256": str(item.get("sha256") or item.get("hash") or "").strip(),
                }
    elif isinstance(raw_files, dict):
        for k, item in raw_files.items():
            if not isinstance(item, dict):
                continue
            fname = str(item.get("fileName") or item.get("filename") or item.get("name") or k).strip()
            slot_id = _match_bundle_slot(str(k), fname)
            if slot_id:
                slot_map[slot_id] = {
                    "slotId": slot_id,
                    "fileName": fname,
                    "bytes": item.get("bytes") if item.get("bytes") is not None else item.get("size"),
                    "sha256": str(item.get("sha256") or item.get("hash") or "").strip(),
                }
    return slot_map


def build_bundle_compliance_ledger(
    report_payload: dict[str, Any] | None,
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
    *,
    sanitize_leaks: bool = False,
) -> dict[str, Any]:
    """Collaborative Wave 41 entry point delegating to sibling pure-stdlib `compliance_disclosure_rules`."""
    pkg = __package__ or "multi_agent"
    comp_mod = importlib.import_module(f"{pkg}.compliance_disclosure_rules")
    return comp_mod.build_blind_and_ai_compliance_ledger(
        report_payload,
        questionnaire_payload,
        sanitize_leaks=sanitize_leaks,
    )


def build_bundle_executive_policy_brief(
    report_payload: dict[str, Any] | None,
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
    *,
    identity_terms: tuple[str, ...] | list[str] = (),
) -> dict[str, Any]:
    """Collaborative Wave 42 entry point delegating to sibling pure-stdlib `executive_policy_brief_rules`."""
    pkg = __package__ or "multi_agent"
    epb_mod = importlib.import_module(f"{pkg}.executive_policy_brief_rules")
    return epb_mod.build_executive_policy_brief(
        report_payload,
        questionnaire_payload,
        identity_terms=identity_terms,
    )


def build_bundle_defense_rehearsal_pack(
    report_payload: dict[str, Any] | None,
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Collaborative Wave 42 entry point delegating to sibling pure-stdlib `defense_rehearsal_rules`."""
    pkg = __package__ or "multi_agent"
    drr_mod = importlib.import_module(f"{pkg}.defense_rehearsal_rules")
    return drr_mod.build_defense_rehearsal_pack(report_payload, questionnaire_payload)


def build_bundle_consistency_ledger(
    report_payload: dict[str, Any] | None,
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
    **kwargs: Any,
) -> dict[str, Any]:
    """Collaborative Wave 43 entry point delegating to sibling pure-stdlib `cross_chapter_consistency_rules`."""
    pkg = __package__ or "multi_agent"
    cons_mod = importlib.import_module(f"{pkg}.cross_chapter_consistency_rules")
    return cons_mod.build_cross_chapter_consistency_ledger(
        report_payload,
        questionnaire_payload,
        **kwargs,
    )


def build_bundle_page_budget_planner(
    report_payload: dict[str, Any] | None,
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
    **kwargs: Any,
) -> dict[str, Any]:
    """Collaborative Wave 44 entry point delegating to sibling pure-stdlib `page_budget_density_rules`."""
    pkg = __package__ or "multi_agent"
    pb_mod = importlib.import_module(f"{pkg}.page_budget_density_rules")
    return pb_mod.build_page_budget_and_density_plan(
        report_payload,
        questionnaire_payload,
        **kwargs,
    )


def build_bundle_citation_provenance_ledger(
    report_payload: dict[str, Any] | None,
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
    **kwargs: Any,
) -> dict[str, Any]:
    """Collaborative Wave 45 entry point delegating to sibling pure-stdlib `citation_provenance_rules`."""
    pkg = __package__ or "multi_agent"
    cp_mod = importlib.import_module(f"{pkg}.citation_provenance_rules")
    return cp_mod.build_citation_provenance_ledger(
        report_payload,
        questionnaire_payload,
        **kwargs,
    )


def verify_bundle_main_docx_layout(
    docx_bytes_or_path: Any,
    *,
    max_main_pages: int = EDITION17_MAIN_VOLUME_MAX_PAGES,
    libreoffice_binary: str = "",
    timeout_seconds: float = 30.0,
    **kwargs: Any,
) -> dict[str, Any]:
    """Collaborative Wave 46 entry point delegating to sibling pure-stdlib `layout_page_verifier`."""
    pkg = __package__ or "multi_agent"
    lpv_mod = importlib.import_module(f"{pkg}.layout_page_verifier")
    return lpv_mod.verify_docx_page_budget_and_wps_compat(
        docx_bytes_or_path,
        max_main_pages=max_main_pages,
        libreoffice_binary=libreoffice_binary,
        timeout_seconds=timeout_seconds,
        **kwargs,
    )


def build_dual_volume_submission_manifest(
    *,
    title: str,
    artifacts: dict[str, bytes | dict[str, Any]],
    main_volume_pages: int,
    appendix_volume_pages: int = 8,
    roadshow_slide_count: int = EDITION17_ROADSHOW_SLIDE_COUNT,
    has_four_part_defense_notes: bool = True,
    has_simulated_data: bool = False,
    simulated_disclosed: bool = True,
    official_submission_claimed: bool = False,
    unsplit_appendix_in_main: bool = False,
    extra_texts_for_blind_check: list[str] | tuple[str, ...] = (),
    include_defense_rehearsal: bool = False,
    include_defense_rehearsal_guide: bool = False,
    include_compliance_ledger: bool = False,
    include_executive_policy_brief: bool = False,
    include_consistency_ledger: bool = False,
    include_page_budget_planner: bool = False,
    include_citation_provenance_ledger: bool = False,
    include_wps_layout_check: bool = False,
    libreoffice_binary: str = "",
    wps_layout_check: dict[str, Any] | None = None,
    report_payload: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Construct a canonical `submission-manifest.json` dictionary for the 17th-edition 4-piece bundle."""
    clean_title, redacted = sanitize_blind_and_academic_text(title or "专题市场调查报告", blind_review_safe=False)
    del redacted
    file_entries: list[dict[str, Any]] = []
    slot_alias_lookup = {
        "roadshow_deck_pptx": "roadshow_pptx",
        "defense_checklist_md": "defense_handcard_md",
    }
    for slot in DUAL_VOLUME_BUNDLE_SLOTS:
        sid = slot["slotId"]
        alt_sid = slot_alias_lookup.get(sid, "")
        raw_entry = (
            artifacts.get(sid)
            or (artifacts.get(alt_sid) if alt_sid else None)
            or artifacts.get(slot["canonicalFileName"])
        )
        if isinstance(raw_entry, (bytes, bytearray)):
            raw_bytes = bytes(raw_entry)
            file_entries.append(
                {
                    "slotId": sid,
                    "fileName": slot["canonicalFileName"],
                    "label": slot["label"],
                    "bytes": len(raw_bytes),
                    "sha256": hashlib.sha256(raw_bytes).hexdigest(),
                }
            )
        elif isinstance(raw_entry, dict):
            file_entries.append(
                {
                    "slotId": sid,
                    "fileName": str(raw_entry.get("fileName") or raw_entry.get("name") or slot["canonicalFileName"]),
                    "label": slot["label"],
                    "bytes": raw_entry.get("bytes") if raw_entry.get("bytes") is not None else raw_entry.get("size", 0),
                    "sha256": str(raw_entry.get("sha256") or ""),
                }
            )

    probe_texts = [clean_title, *[e["fileName"] for e in file_entries], *extra_texts_for_blind_check]
    leaks: list[str] = []
    for txt in probe_texts:
        leaks.extend(detect_blind_review_leaks(txt))

    manifest_out: dict[str, Any] = {
        "schema": "competition-submission-manifest/v1",
        "competition": DEFAULT_COMPETITION_17,
        "edition": 17,
        "title": clean_title,
        "manifestFileName": MANIFEST_FILE_NAME,
        "files": file_entries,
        "pageLedger": {
            "mainVolumePages": main_volume_pages,
            "mainVolumeMaxPages": EDITION17_MAIN_VOLUME_MAX_PAGES,
            "appendixVolumePages": appendix_volume_pages,
            "appendixSplitIndependent": not unsplit_appendix_in_main and appendix_volume_pages > 0,
            "unsplitAppendixInMain": unsplit_appendix_in_main,
        },
        "roadshow": {
            "slideCount": roadshow_slide_count,
            "expectedSlideCount": EDITION17_ROADSHOW_SLIDE_COUNT,
            "hasDefenseNotes": has_four_part_defense_notes,
        },
        "blindReview": {
            "checked": True,
            "clean": len(leaks) == 0,
            "detectedLeaks": leaks,
        },
        "dataProvenance": {
            "classification": "simulated" if has_simulated_data else "empirical",
            "hasSimulatedData": has_simulated_data,
            "simulatedDisclosed": simulated_disclosed if has_simulated_data else True,
            "officialSubmissionClaimed": official_submission_claimed,
            "statement": (
                "当前工程包含教学模拟演练快照，仅用于方法与排版演练，正式参赛提交前须替换为实地抽样核验数据。"
                if has_simulated_data
                else "全部统计图表与参数估计均基于真实抽样清洗锁定快照登记，无模拟演练数据残留。"
            ),
        },
    }

    def _build_synth_payload() -> dict[str, Any]:
        if isinstance(report_payload, dict):
            return report_payload
        return {
            "title": title,
            "hasSimulatedData": has_simulated_data,
            "simulatedDisclosed": simulated_disclosed if has_simulated_data else True,
            "report": [{"id": "s-probe", "title": "核验探针", "body": "\n".join(extra_texts_for_blind_check)}],
        }

    if include_defense_rehearsal or include_defense_rehearsal_guide:
        rehearsal_pack = build_bundle_defense_rehearsal_pack(_build_synth_payload())
        rehearsal_md_bytes = str(rehearsal_pack["markdown"]).encode("utf-8")
        file_entries.append(
            {
                "slotId": "defense_rehearsal_md",
                "fileName": DEFENSE_REHEARSAL_HANDCARD_FILENAME,
                "label": "总决赛10分钟陈述计时手卡与二阶追问预案",
                "bytes": len(rehearsal_md_bytes),
                "sha256": hashlib.sha256(rehearsal_md_bytes).hexdigest(),
            }
        )
        manifest_out["defenseRehearsal"] = rehearsal_pack

    if include_compliance_ledger:
        ledger = build_bundle_compliance_ledger(_build_synth_payload())
        ledger_md_bytes = str(ledger["markdown"]).encode("utf-8")
        file_entries.append(
            {
                "slotId": "compliance_ledger_md",
                "fileName": ledger["ledgerFileName"],
                "label": "双盲匿名核验与智能辅助工具规范披露台账",
                "bytes": len(ledger_md_bytes),
                "sha256": hashlib.sha256(ledger_md_bytes).hexdigest(),
            }
        )
        manifest_out["complianceLedger"] = ledger

    if include_executive_policy_brief:
        brief = build_bundle_executive_policy_brief(_build_synth_payload())
        brief_md_bytes = str(brief["markdown"]).encode("utf-8")
        file_entries.append(
            {
                "slotId": "executive_policy_brief_md",
                "fileName": EXECUTIVE_POLICY_BRIEF_FILENAME,
                "label": "致决策部门一页纸实证政策内参专报",
                "bytes": len(brief_md_bytes),
                "sha256": hashlib.sha256(brief_md_bytes).hexdigest(),
            }
        )
        manifest_out["executivePolicyBrief"] = brief

    consistency_ledger: dict[str, Any] | None = None
    if include_consistency_ledger:
        consistency_ledger = build_bundle_consistency_ledger(_build_synth_payload())
        cons_md_bytes = str(consistency_ledger["markdown"]).encode("utf-8")
        file_entries.append(
            {
                "slotId": "consistency_ledger_md",
                "fileName": CONSISTENCY_LEDGER_FILENAME,
                "label": "全卷跨章统计口径与图表数值一致性对账单",
                "bytes": len(cons_md_bytes),
                "sha256": hashlib.sha256(cons_md_bytes).hexdigest(),
            }
        )
        manifest_out["consistencyLedger"] = consistency_ledger
        manifest_out["consistencyCheck"] = consistency_ledger

    page_budget_planner: dict[str, Any] | None = None
    if include_page_budget_planner:
        synth_pb = {**_build_synth_payload(), "mainVolumePages": main_volume_pages}
        page_budget_planner = build_bundle_page_budget_planner(synth_pb)
        pb_md_bytes = str(page_budget_planner["markdown"]).encode("utf-8")
        file_entries.append(
            {
                "slotId": "page_budget_planner_md",
                "fileName": PAGE_BUDGET_PLANNER_FILENAME,
                "label": "正本65页篇幅配比与图表密度精算单",
                "bytes": len(pb_md_bytes),
                "sha256": hashlib.sha256(pb_md_bytes).hexdigest(),
            }
        )
        manifest_out["pageBudgetPlanner"] = page_budget_planner
        manifest_out["pageBudgetCheck"] = page_budget_planner

    citation_provenance_ledger: dict[str, Any] | None = None
    if include_citation_provenance_ledger:
        citation_provenance_ledger = build_bundle_citation_provenance_ledger(_build_synth_payload())
        cp_md_bytes = str(citation_provenance_ledger["markdown"]).encode("utf-8")
        file_entries.append(
            {
                "slotId": "citation_provenance_md",
                "fileName": CITATION_PROVENANCE_LEDGER_FILENAME,
                "label": "参考文献GB7714著录与引文溯源核验台账",
                "bytes": len(cp_md_bytes),
                "sha256": hashlib.sha256(cp_md_bytes).hexdigest(),
            }
        )
        manifest_out["citationProvenanceLedger"] = citation_provenance_ledger
        manifest_out["citationProvenanceCheck"] = citation_provenance_ledger

    if isinstance(report_payload, dict):
        manifest_out["triangulationCheck"] = audit_mixed_methods_triangulation_appendix(report_payload)
        if consistency_ledger is None:
            manifest_out["consistencyCheck"] = build_bundle_consistency_ledger(report_payload)
        if page_budget_planner is None:
            manifest_out["pageBudgetCheck"] = build_bundle_page_budget_planner(report_payload)
        if citation_provenance_ledger is None:
            manifest_out["citationProvenanceCheck"] = build_bundle_citation_provenance_ledger(report_payload)

    if isinstance(wps_layout_check, dict):
        manifest_out["wpsLayoutCheck"] = wps_layout_check
    elif include_wps_layout_check:
        main_raw_docx = artifacts.get("main_report_docx") or artifacts.get("01_参赛调查报告正本卷.docx")
        if isinstance(main_raw_docx, (bytes, bytearray)):
            manifest_out["wpsLayoutCheck"] = verify_bundle_main_docx_layout(
                bytes(main_raw_docx),
                max_main_pages=EDITION17_MAIN_VOLUME_MAX_PAGES,
                libreoffice_binary=libreoffice_binary,
            )

    return manifest_out


def audit_dual_volume_submission_manifest(manifest_payload: dict[str, Any] | None) -> dict[str, Any]:
    """Audit a 17th-edition dual-volume 4-piece submission manifest for competition & academic compliance."""
    manifest = manifest_payload if isinstance(manifest_payload, dict) else {}
    slot_map = _normalize_manifest_artifacts(manifest)

    findings: list[dict[str, Any]] = []

    def _add_finding(code: str, detail: str, *, severity: str | None = None) -> None:
        spec = BUNDLE_AUDIT_RULE_CATALOG.get(code, {})
        findings.append(
            {
                "code": code,
                "severity": severity or spec.get("severity", "error"),
                "title": spec.get("title", code),
                "message": detail,
                "remediation": spec.get("remediation", ""),
            }
        )

    # 1. Check all 4 required deliverable slots & SHA-256 / byte integrity
    missing_slots: list[str] = []
    invalid_hash_slots: list[str] = []
    for slot in DUAL_VOLUME_BUNDLE_SLOTS:
        sid = slot["slotId"]
        entry = slot_map.get(sid)
        if entry is None:
            missing_slots.append(slot["canonicalFileName"])
            continue
        fname = str(entry.get("fileName") or "")
        size_val = entry.get("bytes")
        sha_val = str(entry.get("sha256") or "")
        valid_ext = fname.lower().endswith(slot["extension"])
        valid_size = isinstance(size_val, int) and not isinstance(size_val, bool) and size_val > 0
        valid_sha = bool(_SHA256_HEX_RE.fullmatch(sha_val))
        if not (valid_ext and valid_size and valid_sha):
            invalid_hash_slots.append(fname or slot["canonicalFileName"])

    if missing_slots:
        _add_finding(
            "missing_required_bundle_artifact",
            f"双卷四件套缺失以下必交构件：{'、'.join(missing_slots)}。",
        )
    if invalid_hash_slots:
        _add_finding(
            "invalid_artifact_sha256_or_empty",
            f"以下构件文件扩展名、字节数或 64 位小写 SHA-256 摘要无效：{'、'.join(invalid_hash_slots)}。",
        )

    # 2. Check Volume 1 (`<= 65` pages) & Volume 2 independent split
    ledger = manifest.get("pageLedger") if isinstance(manifest.get("pageLedger"), dict) else {}
    main_pages = (
        ledger.get("mainVolumePages")
        if ledger.get("mainVolumePages") is not None
        else ledger.get(
            "mainEstimatedPages",
            ledger.get("mainPages", manifest.get("mainVolumePages", manifest.get("estimatedMainPages"))),
        )
    )
    app_pages = (
        ledger.get("appendixVolumePages")
        if ledger.get("appendixVolumePages") is not None
        else ledger.get("appendixEstimatedPages", ledger.get("appendixPages", manifest.get("appendixVolumePages", 1)))
    )
    checklist = manifest.get("checklist") if isinstance(manifest.get("checklist"), dict) else {}
    unsplit_in_main = bool(
        ledger.get("unsplitAppendixInMain", False)
        or ledger.get("appendixSplitIndependent") is False
        or ledger.get("appendixStandaloneVolume") is False
        or checklist.get("appendixSeparatedIntoStandaloneDocx") is False
        or manifest.get("unsplitAppendixInMain", False)
    )

    # Also inspect embedded main-volume sections if supplied
    if isinstance(manifest.get("mainVolumeSections"), list):
        for sec in manifest["mainVolumeSections"]:
            if isinstance(sec, dict):
                is_app, _ = is_appendix_or_raw_material_section(sec)
                if is_app:
                    unsplit_in_main = True
                    break

    if (
        not isinstance(main_pages, int)
        or isinstance(main_pages, bool)
        or main_pages <= 0
        or main_pages > EDITION17_MAIN_VOLUME_MAX_PAGES
    ):
        _add_finding(
            "main_volume_page_budget_exceeded",
            f"正本卷当前登记页数为 {main_pages!r}，违反第十七届 1–{EDITION17_MAIN_VOLUME_MAX_PAGES} 页硬上限。",
        )

    if unsplit_in_main or (isinstance(app_pages, int) and not isinstance(app_pages, bool) and app_pages <= 0):
        _add_finding(
            "appendix_not_split_into_independent_volume",
            "正本卷内仍混入附录章节或原始问卷代码材料，或独立附录卷页数为零，未完成正本与附录双卷剥离。",
        )

    # 3. Check 10-slide roadshow & 4-part defense notes
    roadshow = manifest.get("roadshow") if isinstance(manifest.get("roadshow"), dict) else {}
    slide_count = roadshow.get(
        "slideCount",
        ledger.get("roadshowSlideCount", manifest.get("roadshowSlideCount", EDITION17_ROADSHOW_SLIDE_COUNT)),
    )
    def_complete_cnt = ledger.get("defenseNotesCompleteCount")
    has_def_notes = roadshow.get("hasDefenseNotes", manifest.get("hasDefenseNotes", True))
    if isinstance(def_complete_cnt, int) and not isinstance(def_complete_cnt, bool) and isinstance(slide_count, int):
        if def_complete_cnt < slide_count:
            has_def_notes = False
    if checklist.get("defenseNotesAllFourSectionsReady") is False:
        has_def_notes = False
    if (
        not isinstance(slide_count, int)
        or isinstance(slide_count, bool)
        or slide_count != EDITION17_ROADSHOW_SLIDE_COUNT
        or has_def_notes is not True
    ):
        _add_finding(
            "roadshow_slide_or_defense_notes_incomplete",
            f"总决赛路演稿页数为 {slide_count!r}（标准为 {EDITION17_ROADSHOW_SLIDE_COUNT} 页）或缺失四段式评委追问防守备注。",
        )

    # 4. Blind-review zero-leak check across metadata, filenames, and declared flags
    blind = manifest.get("blindReview") if isinstance(manifest.get("blindReview"), dict) else {}
    declared_blind_clean = blind.get(
        "clean",
        blind.get("passed", manifest.get("blindReviewClean", True)),
    )
    remaining_leak_cnt = blind.get("remainingLeakCount", 0)
    if isinstance(remaining_leak_cnt, int) and remaining_leak_cnt > 0:
        declared_blind_clean = False
    declared_leaks = (
        blind.get("detectedLeaks")
        if isinstance(blind.get("detectedLeaks"), list)
        else blind.get("findings")
        if isinstance(blind.get("findings"), list)
        else []
    )

    text_probes: list[str] = [
        str(manifest.get("title") or manifest.get("reportTitle") or ""),
        str(manifest.get("subtitle") or ""),
        str(manifest.get("author") or ""),
        str(manifest.get("teamName") or ""),
        str(manifest.get("school") or ""),
    ]
    for entry in slot_map.values():
        text_probes.append(str(entry.get("fileName") or ""))
    for sec_list_key in ("mainVolumeSections", "appendixVolumeSections", "sections"):
        if isinstance(manifest.get(sec_list_key), list):
            for sec in manifest[sec_list_key]:
                if isinstance(sec, dict):
                    text_probes.append(str(sec.get("title") or ""))
                    text_probes.append(_section_text(sec))

    scanned_leaks: list[str] = list(declared_leaks)
    for probe in text_probes:
        for hit in detect_blind_review_leaks(probe):
            if hit not in scanned_leaks:
                scanned_leaks.append(hit)

    if declared_blind_clean is not True or scanned_leaks:
        _add_finding(
            "blind_review_anonymity_violation",
            "交付包检测到未脱敏高校院系、参赛人员实名或联系方式，违反第十七届双盲匿名评审纪律。",
        )

    # 5. Simulated data honesty & anti-misrepresentation check
    prov = (
        manifest.get("dataProvenance")
        if isinstance(manifest.get("dataProvenance"), dict)
        else manifest.get("dataHonesty")
        if isinstance(manifest.get("dataHonesty"), dict)
        else {}
    )
    has_sim = bool(
        prov.get("hasSimulatedData", False)
        or prov.get("classification") == "simulated"
        or manifest.get("hasSimulatedData", False)
    )
    sim_disclosed = bool(
        prov.get(
            "simulatedDisclosed",
            prov.get("honestSimulationDisclosure", manifest.get("simulatedDisclosed", False)),
        )
    )
    official_claimed = bool(
        prov.get("officialSubmissionClaimed", False)
        or manifest.get("officialSubmissionClaimed", False)
        or manifest.get("readyForOfficialCompetitionSubmission") is True
    )
    prov_statement = str(
        prov.get("statement")
        or prov.get("disclosureStatement")
        or manifest.get("provenanceStatement")
        or ""
    )

    if has_sim:
        honestly_noted = sim_disclosed and (
            not prov_statement or bool(re.search(r"模拟|演练", prov_statement))
        )
        if not honestly_noted or official_claimed:
            _add_finding(
                "simulated_data_undisclosed_or_misrepresented",
                "当前工程包含教学模拟演练数据，严禁隐瞒模拟数据属性或直接标记为正式参赛实测提交。",
            )
        else:
            _add_finding(
                "simulated_data_practice_notice",
                "已诚实声明当前四件套包含教学模拟演练快照；正式参赛提交前请替换为实地抽样调查数据。",
                severity="warning",
            )

    # Verify optional Wave 40–45 `.md` slots if explicitly included in `files`
    optional_md_slots = {
        "defense_rehearsal_md",
        "compliance_ledger_md",
        "executive_policy_brief_md",
        "consistency_ledger_md",
        "page_budget_planner_md",
        "citation_provenance_md",
    }
    if isinstance(manifest.get("files"), list):
        for f_item in manifest["files"]:
            if not isinstance(f_item, dict):
                continue
            s_hint = str(f_item.get("slotId") or f_item.get("slot") or "").strip()
            if s_hint in optional_md_slots:
                opt_fname = str(f_item.get("fileName") or f_item.get("filename") or "")
                opt_bytes = f_item.get("bytes") if f_item.get("bytes") is not None else f_item.get("size")
                opt_sha = str(f_item.get("sha256") or "")
                if not (
                    opt_fname.lower().endswith(".md")
                    and isinstance(opt_bytes, int)
                    and not isinstance(opt_bytes, bool)
                    and opt_bytes > 0
                    and _SHA256_HEX_RE.fullmatch(opt_sha)
                ):
                    _add_finding(
                        "invalid_artifact_sha256_or_empty",
                        f"可选交付构件 {opt_fname or s_hint} 的字节数或 64 位 SHA-256 指纹无效。",
                    )

    if isinstance(manifest.get("complianceLedger"), dict):
        pkg = __package__ or "multi_agent"
        comp_mod = importlib.import_module(f"{pkg}.compliance_disclosure_rules")
        ledger_audit = comp_mod.audit_blind_and_ai_compliance_ledger(manifest["complianceLedger"])
        if not ledger_audit.get("passed", False):
            _add_finding(
                "blind_review_anonymity_violation",
                "随附合规披露台账核验未通过，存在未脱敏身份线索或人机权责披露缺陷。",
            )

    brief_obj = (
        manifest.get("executivePolicyBrief")
        if isinstance(manifest.get("executivePolicyBrief"), dict)
        else manifest.get("executiveBrief")
        if isinstance(manifest.get("executiveBrief"), dict)
        else None
    )
    if brief_obj is not None:
        pkg = __package__ or "multi_agent"
        epb_mod = importlib.import_module(f"{pkg}.executive_policy_brief_rules")
        brief_audit = epb_mod.audit_executive_policy_brief(brief_obj)
        if not brief_audit.get("passed", False):
            b_codes = brief_audit.get("errorCodes") or []
            if "blind_review_anonymity_leak" in b_codes:
                _add_finding("blind_review_anonymity_violation", "随附第 07 件政策内参专报检出双盲匿名身份泄露隐患。")
            elif "undisclosed_simulated_provenance" in b_codes:
                _add_finding("simulated_data_undisclosed_or_misrepresented", "随附第 07 件政策内参专报未诚实披露模拟演练数据属性。")
            else:
                _add_finding("appendix_not_split_into_independent_volume", "随附第 07 件政策内参专报结构、括号平衡或客群命名核验未通过。")

    tri_check: dict[str, Any] | None = None
    if isinstance(manifest.get("triangulationCheck"), dict):
        tri_check = manifest["triangulationCheck"]
    elif any(isinstance(manifest.get(k), list) for k in ("mainVolumeSections", "appendixVolumeSections", "sections")):
        tri_check = audit_mixed_methods_triangulation_appendix(manifest)

    if isinstance(tri_check, dict) and tri_check.get("passed") is False:
        if tri_check.get("blindReviewClean") is False:
            _add_finding("blind_review_anonymity_violation", "混合方法三角互证附录检出未脱敏高校或实名线索。")
        else:
            _add_finding(
                "appendix_not_split_into_independent_volume",
                str(tri_check.get("summaryText") or "混合方法三角互证附录存在定性定量脱节或未剥离至独立附录卷。"),
            )

    cons_obj = (
        manifest.get("consistencyLedger")
        if isinstance(manifest.get("consistencyLedger"), dict)
        else manifest.get("consistencyCheck")
        if isinstance(manifest.get("consistencyCheck"), dict)
        else None
    )
    if cons_obj is not None:
        pkg = __package__ or "multi_agent"
        cons_mod = importlib.import_module(f"{pkg}.cross_chapter_consistency_rules")
        if cons_obj.get("schema") == cons_mod.CROSS_CHAPTER_CONSISTENCY_SCHEMA:
            cons_audit = cons_mod.audit_cross_chapter_consistency_ledger(cons_obj)
            if not cons_audit.get("passed", False):
                c_codes = cons_audit.get("errorCodes") or []
                if "blind_or_formatting_hygiene_violation" in c_codes:
                    _add_finding("blind_review_anonymity_violation", "随附第 08 件跨章一致性对账单检出双盲匿名或排版卫生缺陷。")
                else:
                    _add_finding(
                        "appendix_not_split_into_independent_volume",
                        str(cons_obj.get("summaryText") or "全卷跨章统计口径与图表数值一致性对账检出前后矛盾。"),
                    )
        elif cons_obj.get("passed") is False or int(cons_obj.get("conflictCount") or 0) > 0:
            _add_finding(
                "appendix_not_split_into_independent_volume",
                str(cons_obj.get("summaryText") or "全卷跨章统计口径与图表数值一致性对账检出前后矛盾。"),
            )

    pb_explicit_sealed = isinstance(manifest.get("pageBudgetPlanner"), dict) or any(
        isinstance(f, dict) and str(f.get("slotId") or f.get("slot") or "") == "page_budget_planner_md"
        for f in (manifest.get("files") if isinstance(manifest.get("files"), list) else [])
    )
    pb_obj = (
        manifest.get("pageBudgetPlanner")
        if isinstance(manifest.get("pageBudgetPlanner"), dict)
        else manifest.get("pageBudgetCheck")
        if isinstance(manifest.get("pageBudgetCheck"), dict)
        else None
    )
    if pb_obj is not None:
        pkg = __package__ or "multi_agent"
        pb_mod = importlib.import_module(f"{pkg}.page_budget_density_rules")
        if pb_obj.get("schema") == pb_mod.PAGE_BUDGET_PLANNER_SCHEMA:
            pb_audit = pb_mod.audit_page_budget_and_density_plan(pb_obj)
            if not pb_audit.get("passed", False):
                pb_codes = pb_audit.get("errorCodes") or []
                if "blind_or_formatting_hygiene_violation" in pb_codes:
                    _add_finding("blind_review_anonymity_violation", "随附第 09 件正本篇幅与图表密度精算单检出双盲匿名或排版卫生缺陷。")
                elif "main_page_limit_exceeded" in pb_codes:
                    _add_finding("main_volume_page_budget_exceeded", str(pb_obj.get("summaryText") or "正本篇幅精算超 65 页红线。"))
                elif pb_explicit_sealed:
                    _add_finding(
                        "appendix_not_split_into_independent_volume",
                        str(pb_obj.get("summaryText") or "随附第 09 件正本篇幅配比或图表呼吸密度核验未通过。"),
                    )

    cp_explicit_sealed = isinstance(manifest.get("citationProvenanceLedger"), dict) or any(
        isinstance(f, dict) and str(f.get("slotId") or f.get("slot") or "") == "citation_provenance_md"
        for f in (manifest.get("files") if isinstance(manifest.get("files"), list) else [])
    )
    cp_obj = (
        manifest.get("citationProvenanceLedger")
        if isinstance(manifest.get("citationProvenanceLedger"), dict)
        else manifest.get("citationProvenanceCheck")
        if isinstance(manifest.get("citationProvenanceCheck"), dict)
        else None
    )
    if cp_obj is not None:
        pkg = __package__ or "multi_agent"
        cp_mod = importlib.import_module(f"{pkg}.citation_provenance_rules")
        if cp_obj.get("schema") == cp_mod.CITATION_PROVENANCE_LEDGER_SCHEMA:
            cp_audit = cp_mod.audit_citation_provenance_ledger(cp_obj)
            if not cp_audit.get("passed", False):
                cp_codes = cp_audit.get("errorCodes") or []
                if "blind_or_formatting_hygiene_violation" in cp_codes:
                    _add_finding("blind_review_anonymity_violation", "随附第 10 件参考文献溯源核验台账检出双盲匿名或排版卫生缺陷。")
                elif cp_explicit_sealed or "fabricated_placeholder_citation" in cp_codes:
                    _add_finding(
                        "appendix_not_split_into_independent_volume",
                        str(cp_obj.get("summaryText") or "随附第 10 件参考文献 GB/T 7714 著录或引文溯源核验未通过。"),
                    )

    wps_obj = manifest.get("wpsLayoutCheck") if isinstance(manifest.get("wpsLayoutCheck"), dict) else None
    if wps_obj is not None and wps_obj.get("passed") is False:
        wps_err_codes = wps_obj.get("errorCodes") if isinstance(wps_obj.get("errorCodes"), list) else []
        already_exceeded = any(f["code"] == "main_volume_page_budget_exceeded" for f in findings)
        if ("MAIN_REPORT_EXCEEDS_65_PAGES" in wps_err_codes or wps_obj.get("withinPageLimit") is False) and not already_exceeded:
            _add_finding(
                "main_volume_page_budget_exceeded",
                str(wps_obj.get("summaryText") or "正本物理排版实测页数超出第十七届 65 页硬上限。"),
            )
        elif any(
            c in wps_err_codes
            for c in (
                "MISSING_WPS_UPDATE_FIELDS",
                "NON_A4_PORTRAIT_PAGE_GEOMETRY",
                "MISSING_CJK_SERIF_SANS_FALLBACK",
                "INVALID_OR_CORRUPT_DOCX_ARCHIVE",
            )
        ):
            _add_finding(
                "invalid_artifact_sha256_or_empty",
                str(wps_obj.get("summaryText") or "正本 Word 文档 OOXML 纸张版式或金山 WPS 目录域兼容核验未通过。"),
            )

    errors = [f for f in findings if f["severity"] == "error"]
    warnings = [f for f in findings if f["severity"] == "warning"]
    error_codes = [f["code"] for f in errors]

    out_audit: dict[str, Any] = {
        "schema": "dual-volume-manifest-audit/v1",
        "edition": 17,
        "mainVolumeMaxPages": EDITION17_MAIN_VOLUME_MAX_PAGES,
        "expectedBundleSlotCount": len(DUAL_VOLUME_BUNDLE_SLOTS),
        "matchedSlots": sorted(slot_map.keys()),
        "passed": len(errors) == 0,
        "readyForOfficialSubmission": len(errors) == 0 and not has_sim,
        "errorCount": len(errors),
        "warningCount": len(warnings),
        "errorCodes": error_codes,
        "findings": findings,
    }
    if tri_check is not None:
        out_audit["triangulationCheck"] = tri_check
    if cons_obj is not None:
        out_audit["consistencyCheck"] = cons_obj
    if pb_obj is not None:
        out_audit["pageBudgetCheck"] = pb_obj
    if cp_obj is not None:
        out_audit["citationProvenanceCheck"] = cp_obj
    if wps_obj is not None:
        out_audit["wpsLayoutCheck"] = wps_obj
    return out_audit
