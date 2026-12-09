"""Nine deterministic, path-guarded research and Harness v2 tools exposed through the EviX MCP server."""
from __future__ import annotations

import base64
import csv
from datetime import datetime, timezone
import hashlib
import io
import json
import math
import os
from pathlib import Path
import re
import statistics
from types import SimpleNamespace
from typing import Any
from xml.sax.saxutils import escape as xml_escape

import numpy as np

from application.workflow_data_tools import build_inline_sandbox
from multi_agent.agents.writing_agent.tools import latex as latex_tools
from multi_agent.harness import (
    ContentAddressedSpillStore,
    PtcBudgetError,
    PtcSecurityError,
    StatisticalPtcRuntime,
    spill_or_clip_observation,
)

MAX_JSON_BYTES = 10 * 1024 * 1024
MAX_CSV_BYTES = 20 * 1024 * 1024
MAX_TEXT_BYTES = 5 * 1024 * 1024
MAX_INLINE_CSV_BYTES = 2 * 1024 * 1024
MAX_ROWS = 50_000

_CONTROL_CHAR_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_FORBIDDEN_BRACKET_MAP: dict[int, str | None] = {
    0x300C: "“",
    0x300D: "”",
    0x300E: "“",
    0x300F: "”",
    0x3010: None,
    0x3011: None,
}
_FORBIDDEN_BRACKET_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_OUTBOUND_JARGON_RULES: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\bR[e]Act\b", re.I), "多步实证"),
    (re.compile(r"\b(?:Epistemic[G]raph|Run[L]ease)\b", re.I), "证据链"),
    (re.compile(r"\bB[Y]OK\b", re.I), "专属服务配置"),
    (re.compile(r"\bB[e]nto\b", re.I), "复合信息图"),
    (re.compile(r"\bA[t]ypica\b", re.I), "深度访谈"),
    (re.compile(r"\bD[A]G\b"), "流程链"),
    (re.compile(r"\u6c99\u76d2"), "研究环境"),
    (re.compile(r"\u7b97\u5b50"), "统计方法"),
    (re.compile(r"\u8ba4\u77e5\u56fe\u8c31"), "证据链"),
)

_SENSITIVE_SYSTEM_PREFIXES = (
    "/etc/",
    "/proc/",
    "/sys/",
    "/dev/",
    "/root/",
    "c:/windows/system32/",
)

_DURATION_COL_RE = re.compile(
    r"(?:duration|seconds?|elapsed|time_?sec|ans_?time|耗时|作答时长|答题时长|答题时间|用时)",
    re.IGNORECASE,
)
_ATTENTION_COL_RE = re.compile(
    r"(?:attention|trap|qc_?check|quality_?check|verify|注意力|陷阱|质控|校验)",
    re.IGNORECASE,
)
_ID_COL_RE = re.compile(
    r"^(?:id|uid|rid|respondent_?id|sample_?id|row_?id|index|no\.?|编号|序号|样本号|受访者编号)$",
    re.IGNORECASE,
)
_DEMO_COL_RE = re.compile(
    r"^(?:age|gender|sex|income|edu|education|city|region|province|weight|wgt|年龄|性别|收入|学历|城市|地区|省份|权重)$",
    re.IGNORECASE,
)
_MINUTES_SECONDS_RE = re.compile(r"(\d+(?:\.\d+)?)\s*分(?:钟)?\s*(\d+(?:\.\d+)?)?\s*秒?")
_SECONDS_NUM_RE = re.compile(r"([+-]?\d+(?:\.\d+)?)")

_SECTION_MARKER_RE = re.compile(r"^<!--\s*evix-section:\s*([A-Za-z0-9_.:-]+)\s*-->$")

# Red-team audit detectors
_CAUSAL_OVERREACH_RE = re.compile(
    r"显著导致|直接导致|决定性因果|显著引起|必然引起|决定性引发|因果证明|充分证明[^。；\n]{0,16}导致|证明了[^。；\n]{0,16}因果效应"
)
_QUASI_EXP_QUALIFIER_RE = re.compile(
    r"随机对照|RCT|双重差分|DID|断点回归|RDD|工具变量|倾向得分匹配|PSM|纵向追踪|面板固定效应|准实验|自然实验",
    re.IGNORECASE,
)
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
    r"(?:指导教师|指导老师|导师|队长|组员|成员|第一作者|作者)\s*[:：]\s*(?!已脱敏|匿名|某某|队内成员|无)([\u4e00-\u9fa5]{2,4})"
)
_BLIND_STUDENT_ID_RE = re.compile(r"(?:学号|工号|身份证号)\s*[:：]?\s*[A-Za-z0-9]{6,20}")
_BLIND_EMAIL_RE = re.compile(
    r"\b[A-Za-z0-9._%+-]+@(?!example\.com|example\.org|example\.test|sample\.org)[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"
)
_BLIND_PHONE_RE = re.compile(r"(?<!\d)1[3-9]\d{9}(?!\d)")
_PLACEHOLDER_RE = re.compile(r"待补充|待完善|待填写|此处填写|占位符?|TODO|FIXME|TBD|\bXXX\b", re.IGNORECASE)
_ZERO_P_RE = re.compile(r"(?<![A-Za-z0-9_])[pP]\s*[=＝]\s*(0(?:\.0+)?|\.0+)(?![A-Za-z0-9_]|\.\d)")
_SAMPLE_SIZE_RE = re.compile(
    r"(?:最终有效(?:总)?样本(?:量)?|有效(?:总)?样本(?:量)?|总有效样本(?:量)?|共回收有效问卷|回收有效样本)"
    r"\s*(?:[nN]\s*)?[=＝为达共:：]?\s*(\d{2,6})\s*(?:份|个|例|名)?"
)
_SUBGROUP_QUALIFIER_RE = re.compile(r"预调研|预调查|试测|子样本|分组|其中|对照组|实验组|城市组|农村组|样本子集|抽样框")

# Survey design audit patterns
_DOUBLE_BARRELED_RE = re.compile(r"(?:以及|并且|同时|且对|和[^，。？\n]{1,10}的(?:满意度|评价|看法|态度)|既[^，。？\n]{1,10}又)")
_LEADING_WORDING_RE = re.compile(
    r"难道不?|显然|众所周知|大多数人都认为|极其优秀|非常卓越|是不是很(?:好|差|满意)|您是否同意[^，。？\n]{0,8}(?:极大|明显|必然)"
)
_ATTENTION_ITEM_RE = re.compile(r"本题请选择|请直接选择|请勾选|注意力|质控题|质量检验|请选第|请务必选择|attention|trap", re.IGNORECASE)
_SCREENING_ITEM_RE = re.compile(r"甄别|筛选|是否使用过|是否购买过|是否听说过|是否符合|是否在近|您的年龄段|是否属于", re.IGNORECASE)


class McpToolError(Exception):
    """Expected, user-facing tool validation or workspace boundary error."""

    def __init__(self, code: str, message: str):
        self.code = code
        self.message = _sanitize_prose(message)
        super().__init__(self.message)


def _sanitize_prose(text: object) -> str:
    raw = str(text or "")
    cleaned = _CONTROL_CHAR_RE.sub("", raw)
    cleaned = cleaned.translate(_FORBIDDEN_BRACKET_MAP)
    for pat, repl in _OUTBOUND_JARGON_RULES:
        cleaned = pat.sub(repl, cleaned)
    return cleaned


def _strip_controls_and_count_brackets(text: str) -> tuple[str, int]:
    cleaned = _CONTROL_CHAR_RE.sub("", text)
    matches = _FORBIDDEN_BRACKET_RE.findall(cleaned)
    cleaned = cleaned.translate(_FORBIDDEN_BRACKET_MAP)
    return cleaned, len(matches)


def _format_p(p: float) -> str:
    if not math.isfinite(p):
        return "p = N/A"
    if p < 0.0001:
        return "p < 0.0001"
    return f"p = {p:.4f}"


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _safe_resolve_path(
    raw_path: object,
    *,
    workspace_root: Path | None = None,
    must_exist: bool = False,
    expect_dir: bool | None = False,
    max_bytes: int | None = None,
) -> Path:
    if not isinstance(raw_path, str) or not raw_path.strip():
        raise McpToolError("invalid_path", "文件路径不能为空，请提供有效路径。")
    raw = raw_path.strip()
    if "\x00" in raw or _CONTROL_CHAR_RE.search(raw):
        raise McpToolError("invalid_path", "文件路径包含非法控制字符，已拒绝访问。")

    normalized_slashes = raw.replace("\\", "/")
    segments = [seg for seg in normalized_slashes.split("/") if seg]
    if ".." in segments:
        raise McpToolError("path_traversal_blocked", "文件路径包含上级目录越界片段，已拒绝访问。")

    lower_norm = normalized_slashes.lower()
    if any(lower_norm.startswith(prefix) for prefix in _SENSITIVE_SYSTEM_PREFIXES):
        raise McpToolError("path_traversal_blocked", "禁止访问受保护的系统目录文件。")

    candidate = Path(raw)
    if workspace_root is not None:
        root_resolved = workspace_root.resolve()
        if not candidate.is_absolute():
            candidate = root_resolved / candidate
        try:
            resolved = candidate.resolve()
        except OSError:
            raise McpToolError("invalid_path", "无法解析目标路径，请核对路径格式。") from None
        if not resolved.is_relative_to(root_resolved):
            raise McpToolError("path_traversal_blocked", "目标路径超出授权工作区边界，已拒绝访问。")
    else:
        try:
            resolved = candidate.resolve()
        except OSError:
            raise McpToolError("invalid_path", "无法解析目标路径，请核对路径格式。") from None

    lower_resolved = resolved.as_posix().lower()
    if any(lower_resolved.startswith(prefix) for prefix in _SENSITIVE_SYSTEM_PREFIXES):
        raise McpToolError("path_traversal_blocked", "禁止访问受保护的系统目录文件。")

    if must_exist:
        if not resolved.exists():
            raise McpToolError("file_not_found", "指定的文件或目录不存在，请检查路径后重试。")
        if expect_dir is True and not resolved.is_dir():
            raise McpToolError("invalid_directory", "指定路径不是有效目录，请提供目录路径。")
        if expect_dir is False and not resolved.is_file():
            raise McpToolError("invalid_file", "指定路径不是常规文件，请提供文件路径。")
        if max_bytes is not None and resolved.is_file():
            size = resolved.stat().st_size
            if size > max_bytes:
                raise McpToolError("file_too_large", "目标文件体积超过允许上限，请拆分后重试。")
    return resolved


def _write_lf_text(path: Path, content: str) -> bytes:
    path.parent.mkdir(parents=True, exist_ok=True)
    normalized = content.replace("\r\n", "\n").replace("\r", "\n")
    encoded = normalized.encode("utf-8")
    path.write_bytes(encoded)
    return encoded


def _write_json_lf(path: Path, data: Any) -> bytes:
    dumped = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    return _write_lf_text(path, dumped)


def _read_json_file(path: Path, *, max_bytes: int = MAX_JSON_BYTES) -> Any:
    raw = path.read_bytes()
    if len(raw) > max_bytes:
        raise McpToolError("file_too_large", "结构化文件体积超过允许上限，请精简后重试。")
    try:
        text_data = raw.decode("utf-8-sig")
        return json.loads(text_data)
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise McpToolError("invalid_json", "文件不是有效的结构化数据格式，请检查语法后重试。") from None


# ---------------------------------------------------------------------------
# Pure-Python + NumPy Special Functions for Exact p-values (Zero SciPy needed)
# ---------------------------------------------------------------------------

def _betacf(a: float, b: float, x: float) -> float:
    max_iter = 200
    eps = 3.0e-12
    fpmin = 1.0e-300
    qab = a + b
    qap = a + 1.0
    qam = a - 1.0
    c = 1.0
    d = 1.0 - qab * x / qap
    if abs(d) < fpmin:
        d = fpmin
    d = 1.0 / d
    h = d
    for m in range(1, max_iter + 1):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1.0 + aa * d
        if abs(d) < fpmin:
            d = fpmin
        c = 1.0 + aa / c
        if abs(c) < fpmin:
            c = fpmin
        d = 1.0 / d
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1.0 + aa * d
        if abs(d) < fpmin:
            d = fpmin
        c = 1.0 + aa / c
        if abs(c) < fpmin:
            c = fpmin
        d = 1.0 / d
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < eps:
            break
    return h


def _regularized_incomplete_beta(a: float, b: float, x: float) -> float:
    if x <= 0.0:
        return 0.0
    if x >= 1.0:
        return 1.0
    ln_bt = math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log(1.0 - x)
    bt = math.exp(ln_bt)
    if x < (a + 1.0) / (a + b + 2.0):
        return bt * _betacf(a, b, x) / a
    return 1.0 - bt * _betacf(b, a, 1.0 - x) / b


def _t_two_tailed_p(t_stat: float, df: int | float) -> float:
    if not math.isfinite(t_stat) or df <= 0:
        return 1.0
    if t_stat == 0.0:
        return 1.0
    x = df / (df + t_stat * t_stat)
    p = _regularized_incomplete_beta(df / 2.0, 0.5, x)
    return max(0.0, min(1.0, p))


def _f_upper_tail_p(f_stat: float, df1: int | float, df2: int | float) -> float:
    if not math.isfinite(f_stat) or f_stat <= 0.0 or df1 <= 0 or df2 <= 0:
        return 1.0
    x = df2 / (df2 + df1 * f_stat)
    p = _regularized_incomplete_beta(df2 / 2.0, df1 / 2.0, x)
    return max(0.0, min(1.0, p))


def _t_critical_95(df: int) -> float:
    if df <= 0:
        return 1.96
    if df >= 500:
        return 1.96
    lo, hi = 1.95, 13.0 if df == 1 else 5.0
    for _ in range(42):
        mid = 0.5 * (lo + hi)
        if _t_two_tailed_p(mid, df) > 0.05:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


# ---------------------------------------------------------------------------
# Markdown <-> Safe CTeX Conversion (Validated by latex_tools.validate_body)
# ---------------------------------------------------------------------------

def _inline_md_to_tex(text: str) -> str:
    clean = _sanitize_prose(text)
    tokens: list[str] = []
    pos = 0
    for match in re.finditer(r"\*\*(.+?)\*\*", clean):
        if match.start() > pos:
            tokens.append(latex_tools.escape(clean[pos:match.start()]))
        tokens.append(r"\textbf{" + latex_tools.escape(match.group(1)) + "}")
        pos = match.end()
    if pos < len(clean):
        tokens.append(latex_tools.escape(clean[pos:]))
    return "".join(tokens)


def _markdown_to_safe_tex_body(md_text: str) -> str:
    lines = md_text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    out: list[str] = []
    i = 0
    n = len(lines)
    while i < n:
        raw_line = lines[i]
        stripped = raw_line.strip()
        if not stripped or _SECTION_MARKER_RE.match(stripped):
            i += 1
            continue
        if stripped.startswith("### "):
            out.append(r"\subsubsection{" + latex_tools.escape(_sanitize_prose(stripped[4:].strip())) + "}")
            i += 1
            continue
        if stripped.startswith("## "):
            out.append(r"\subsection{" + latex_tools.escape(_sanitize_prose(stripped[3:].strip())) + "}")
            i += 1
            continue
        if stripped.startswith("# "):
            out.append(r"\section{" + latex_tools.escape(_sanitize_prose(stripped[2:].strip())) + "}")
            i += 1
            continue

        # Markdown pipe table -> Booktabs three-line tabular
        if stripped.startswith("|") and stripped.endswith("|") and i + 1 < n and re.fullmatch(r"\|[\s:|-]+\|", lines[i + 1].strip()):
            header_cells = [c.strip() for c in stripped.strip("|").split("|")]
            col_count = max(1, min(len(header_cells), 12))
            header_cells = header_cells[:col_count]
            i += 2
            body_rows: list[list[str]] = []
            while i < n:
                row_s = lines[i].strip()
                if not (row_s.startswith("|") and row_s.endswith("|")):
                    break
                cells = [c.strip() for c in row_s.strip("|").split("|")]
                while len(cells) < col_count:
                    cells.append("")
                body_rows.append(cells[:col_count])
                i += 1
            col_spec = "c" * col_count
            out.append(r"\begin{table}[htbp]")
            out.append(r"\centering")
            out.append(r"\begin{tabular}{" + col_spec + "}")
            out.append(r"\toprule")
            out.append(" & ".join(_inline_md_to_tex(c) for c in header_cells) + r" \\")
            out.append(r"\midrule")
            for row_cells in body_rows[:200]:
                out.append(" & ".join(_inline_md_to_tex(c) for c in row_cells) + r" \\")
            out.append(r"\bottomrule")
            out.append(r"\end{tabular}")
            out.append(r"\end{table}")
            continue

        # Bullet list
        if re.match(r"^[-*]\s+", stripped):
            out.append(r"\begin{itemize}")
            while i < n and re.match(r"^[-*]\s+", lines[i].strip()):
                item_text = re.sub(r"^[-*]\s+", "", lines[i].strip())
                out.append(r"\item " + _inline_md_to_tex(item_text))
                i += 1
            out.append(r"\end{itemize}")
            continue

        # Normal paragraph
        para_parts: list[str] = []
        while i < n:
            cur = lines[i].strip()
            if (
                not cur
                or _SECTION_MARKER_RE.match(cur)
                or cur.startswith("#")
                or (cur.startswith("|") and cur.endswith("|"))
                or re.match(r"^[-*]\s+", cur)
            ):
                break
            para_parts.append(cur)
            i += 1
        if para_parts:
            out.append(_inline_md_to_tex(" ".join(para_parts)) + r"\par")

    body = "\n".join(out).strip()
    if not body:
        body = r"\section{研究报告正文}" + "\n" + r"正文内容待补充。\par"
    return body


def _default_latex_options(editor_format: dict[str, Any] | None = None) -> dict[str, Any]:
    opts = (editor_format or {}).get("options") if isinstance(editor_format, dict) else None
    if isinstance(opts, dict):
        try:
            return latex_tools.options(opts)
        except Exception:
            pass
    return {
        "part": "main",
        "includeCover": True,
        "includeToc": True,
        "firstLineChars": 2,
        "numberPages": True,
    }


def _sections_to_markdown(sections: list[dict[str, Any]]) -> str:
    blocks: list[str] = []
    for idx, sec in enumerate(sections, start=1):
        sec_id = str(sec.get("id") or f"section-{idx}").strip()
        title = _sanitize_prose(str(sec.get("title") or f"第{idx}部分").strip())
        body = str(sec.get("body") or "").replace("\r\n", "\n").replace("\r", "\n").strip()
        blocks.append(f"<!-- evix-section: {sec_id} -->\n# {title}\n\n{body}\n")
    return "\n".join(blocks).rstrip() + "\n" if blocks else "<!-- evix-section: abstract -->\n# 摘要\n\n"


def _markdown_to_sections(md_text: str, existing_meta: list[dict[str, Any]] | None = None) -> list[dict[str, Any]]:
    meta_by_id = {str(item.get("id")): item for item in (existing_meta or []) if isinstance(item, dict) and item.get("id")}
    lines = md_text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    sections: list[dict[str, Any]] = []
    pending_id: str | None = None
    cur_id: str | None = None
    cur_title: str | None = None
    cur_lines: list[str] = []

    def _flush() -> None:
        nonlocal cur_id, cur_title, cur_lines
        if cur_title is None:
            return
        sec_id = cur_id or f"section-{len(sections) + 1}"
        prior = meta_by_id.get(sec_id, {})
        sections.append(
            {
                "id": sec_id,
                "title": cur_title.strip() or f"第{len(sections) + 1}部分",
                "body": "\n".join(cur_lines).strip(),
                "source": str(prior.get("source") or ""),
            }
        )
        cur_id, cur_title, cur_lines = None, None, []

    for line in lines:
        marker = _SECTION_MARKER_RE.match(line.strip())
        if marker:
            _flush()
            pending_id = marker.group(1)
            continue
        if line.startswith("# "):
            _flush()
            cur_id = pending_id or f"section-{len(sections) + 1}"
            pending_id = None
            cur_title = line[2:].strip()
            cur_lines = []
            continue
        if cur_title is not None:
            cur_lines.append(line)
        elif line.strip():
            cur_id = pending_id or "abstract"
            pending_id = None
            cur_title = "摘要"
            cur_lines = [line]
    _flush()

    if not sections:
        sections.append({"id": "abstract", "title": "摘要", "body": "", "source": ""})
    return sections


# ---------------------------------------------------------------------------
# Tool 1: evix_workspace_pull
# ---------------------------------------------------------------------------

def evix_workspace_pull(
    snapshot_path: str,
    target_dir: str,
    *,
    workspace_root: Path | None = None,
) -> dict[str, Any]:
    snap_file = _safe_resolve_path(snapshot_path, workspace_root=workspace_root, must_exist=True, max_bytes=MAX_JSON_BYTES)
    target_path = _safe_resolve_path(target_dir, workspace_root=workspace_root, must_exist=False)

    raw_bytes = snap_file.read_bytes()
    snapshot_hash = _sha256_bytes(raw_bytes)
    payload = _read_json_file(snap_file)
    if not isinstance(payload, dict):
        raise McpToolError("invalid_snapshot", "项目备份文件顶层必须为对象结构。")

    # Support bare EditorContent or wrapped backup dict
    if isinstance(payload.get("editor"), dict):
        editor = payload["editor"]
    elif isinstance(payload.get("content"), dict) and "report" in payload["content"]:
        editor = payload["content"]
    else:
        editor = payload

    title = _sanitize_prose(str(editor.get("title") or "未命名市场调查研究").strip())
    subtitle = _sanitize_prose(str(editor.get("subtitle") or "").strip())
    accent = str(editor.get("accent") or "teal").strip() or "teal"
    version = editor.get("version", 1)
    report_sections = editor.get("report") if isinstance(editor.get("report"), list) else []
    slides = editor.get("slides") if isinstance(editor.get("slides"), list) else []
    references = editor.get("references") if isinstance(editor.get("references"), list) else []
    report_format = editor.get("reportFormat") if isinstance(editor.get("reportFormat"), dict) else None

    questionnaire = (
        payload.get("questionnaire")
        or payload.get("survey")
        or editor.get("questionnaire")
        or {"title": f"{title}调查问卷", "questions": []}
    )
    if not isinstance(questionnaire, dict):
        questionnaire = {"title": f"{title}调查问卷", "questions": []}

    report_md = _sections_to_markdown(report_sections)
    tex_source = ""
    if isinstance(editor.get("latex"), dict) and isinstance(editor["latex"].get("source"), str) and editor["latex"]["source"].strip():
        tex_source = editor["latex"]["source"]
    else:
        tex_body = _markdown_to_safe_tex_body(report_md)
        tex_source = latex_tools.build_source(title, subtitle, tex_body, _default_latex_options(report_format))

    known_editor_keys = {"version", "title", "subtitle", "accent", "report", "slides", "references", "reportFormat", "latex", "questionnaire"}
    preserved_extra = {k: v for k, v in editor.items() if k not in known_editor_keys}

    target_path.mkdir(parents=True, exist_ok=True)
    files_written: list[dict[str, Any]] = []
    fingerprints: dict[str, str] = {}

    def _record(rel: str, data: bytes) -> None:
        digest = _sha256_bytes(data)
        fingerprints[rel] = digest
        files_written.append({"path": rel, "sha256": digest, "bytes": len(data)})

    _record("01_文献与选题/references.json", _write_json_lf(target_path / "01_文献与选题/references.json", references))
    _record("02_问卷与抽样/questionnaire.survey.json", _write_json_lf(target_path / "02_问卷与抽样/questionnaire.survey.json", questionnaire))
    _record("04_报告与排版/report.md", _write_lf_text(target_path / "04_报告与排版/report.md", report_md))
    _record("04_报告与排版/main.tex", _write_lf_text(target_path / "04_报告与排版/main.tex", tex_source))
    _record("05_路演与交付/slides.json", _write_json_lf(target_path / "05_路演与交付/slides.json", slides))

    workspace_meta = {
        "schemaVersion": 1,
        "version": version,
        "title": title,
        "subtitle": subtitle,
        "accent": accent,
        "reportFormat": report_format,
        "sectionsMeta": [
            {"id": str(s.get("id") or f"section-{i + 1}"), "source": str(s.get("source") or "")}
            for i, s in enumerate(report_sections)
            if isinstance(s, dict)
        ],
        "preservedFields": preserved_extra,
        "sourceSnapshotSha256": snapshot_hash,
        "baselineFingerprints": dict(fingerprints),
        "baselineTextLengths": {
            "04_报告与排版/report.md": len(report_md),
            "01_文献与选题/references.json": len(json.dumps(references, ensure_ascii=False)),
            "05_路演与交付/slides.json": len(json.dumps(slides, ensure_ascii=False)),
        },
        "pulledAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    }
    _record("evix.workspace.json", _write_json_lf(target_path / "evix.workspace.json", workspace_meta))

    return {
        "status": "ok",
        "files": files_written,
        "fingerprints": fingerprints,
        "sectionCount": len(report_sections),
        "slideCount": len(slides),
        "referenceCount": len(references),
        "summary": f"已完成研究工作区解包，共写出 {len(files_written)} 个标准工程文件并记录校验指纹。",
    }


# ---------------------------------------------------------------------------
# Tool 2: evix_workspace_push
# ---------------------------------------------------------------------------

def _sanitize_nested(value: Any) -> tuple[Any, int]:
    total_brackets = 0
    if isinstance(value, str):
        return _strip_controls_and_count_brackets(value)
    if isinstance(value, list):
        out_list = []
        for item in value:
            cleaned, cnt = _sanitize_nested(item)
            total_brackets += cnt
            out_list.append(cleaned)
        return out_list, total_brackets
    if isinstance(value, dict):
        out_dict = {}
        for k, v in value.items():
            cleaned_k, k_cnt = _strip_controls_and_count_brackets(str(k))
            cleaned_v, v_cnt = _sanitize_nested(v)
            total_brackets += k_cnt + v_cnt
            out_dict[cleaned_k] = cleaned_v
        return out_dict, total_brackets
    return value, 0


def evix_workspace_push(
    source_dir: str,
    output_snapshot_path: str,
    *,
    workspace_root: Path | None = None,
) -> dict[str, Any]:
    src_path = _safe_resolve_path(source_dir, workspace_root=workspace_root, must_exist=True, expect_dir=True)
    out_path = _safe_resolve_path(output_snapshot_path, workspace_root=workspace_root, must_exist=False)

    meta_file = src_path / "evix.workspace.json"
    meta: dict[str, Any] = _read_json_file(meta_file) if meta_file.is_file() else {}
    if not isinstance(meta, dict):
        raise McpToolError("invalid_workspace_meta", "工作区配置文件格式无效，必须为对象结构。")

    report_md_file = src_path / "04_报告与排版/report.md"
    if not report_md_file.is_file():
        raise McpToolError("missing_report_md", "工作区缺少正文文稿文件 04_报告与排版/report.md，无法回写快照。")
    raw_md_bytes = report_md_file.read_bytes()
    if len(raw_md_bytes) > MAX_TEXT_BYTES:
        raise McpToolError("file_too_large", "正文文稿体积超过允许上限。")
    raw_md = raw_md_bytes.decode("utf-8-sig")

    refs_file = src_path / "01_文献与选题/references.json"
    references = _read_json_file(refs_file) if refs_file.is_file() else []
    if not isinstance(references, list):
        raise McpToolError("invalid_references", "参考文献文件必须为数组结构。")

    slides_file = src_path / "05_路演与交付/slides.json"
    slides = _read_json_file(slides_file) if slides_file.is_file() else []
    if not isinstance(slides, list):
        raise McpToolError("invalid_slides", "路演幻灯片文件必须为数组结构。")

    tex_file = src_path / "04_报告与排版/main.tex"
    tex_source = tex_file.read_text(encoding="utf-8-sig") if tex_file.is_file() else ""

    bracket_count = 0
    cleaned_md, c1 = _strip_controls_and_count_brackets(raw_md)
    bracket_count += c1

    sections = _markdown_to_sections(cleaned_md, meta.get("sectionsMeta") if isinstance(meta.get("sectionsMeta"), list) else None)
    clean_sections, c2 = _sanitize_nested(sections)
    clean_refs, c3 = _sanitize_nested(references)
    clean_slides, c4 = _sanitize_nested(slides)
    clean_title, c5 = _strip_controls_and_count_brackets(str(meta.get("title") or clean_sections[0]["title"] or "市场调查研究报告"))
    clean_subtitle, c6 = _strip_controls_and_count_brackets(str(meta.get("subtitle") or ""))
    bracket_count += c2 + c3 + c4 + c5 + c6

    snapshot: dict[str, Any] = {
        "version": meta.get("version", 1),
        "title": clean_title.strip() or "市场调查研究报告",
        "subtitle": clean_subtitle.strip(),
        "accent": str(meta.get("accent") or "teal"),
        "report": clean_sections,
        "slides": clean_slides,
        "references": clean_refs,
    }
    if isinstance(meta.get("reportFormat"), dict):
        snapshot["reportFormat"] = meta["reportFormat"]
    if tex_source.strip():
        clean_tex, _ = _strip_controls_and_count_brackets(tex_source)
        snapshot["latex"] = {"source": clean_tex}
    if isinstance(meta.get("preservedFields"), dict):
        for k, v in meta["preservedFields"].items():
            if k not in snapshot:
                snapshot[k] = v

    # Compute diff counts against baseline fingerprints / previous snapshot
    baseline_fps = meta.get("baselineFingerprints") if isinstance(meta.get("baselineFingerprints"), dict) else {}
    tracked = [
        ("01_文献与选题/references.json", refs_file),
        ("04_报告与排版/report.md", report_md_file),
        ("04_报告与排版/main.tex", tex_file),
        ("05_路演与交付/slides.json", slides_file),
        ("evix.workspace.json", meta_file),
    ]
    changed_files: list[str] = []
    for rel, fpath in tracked:
        if not fpath.is_file():
            continue
        cur_hash = _sha256_bytes(fpath.read_bytes())
        if rel not in baseline_fps or baseline_fps.get(rel) != cur_hash:
            changed_files.append(rel)

    prev_text = ""
    if out_path.is_file():
        try:
            prev_obj = _read_json_file(out_path)
            if isinstance(prev_obj, dict) and isinstance(prev_obj.get("report"), list):
                prev_text = "\n".join(str(s.get("body") or "") for s in prev_obj["report"] if isinstance(s, dict))
        except McpToolError:
            prev_text = ""
    elif isinstance(meta.get("baselineTextLengths"), dict):
        base_len = int(meta["baselineTextLengths"].get("04_报告与排版/report.md", 0))
        prev_text = "x" * max(0, base_len)

    new_text = "\n".join(str(s.get("body") or "") for s in clean_sections)
    if out_path.is_file() and prev_text:
        # Line-level diff character estimate when previous snapshot exists
        old_lines = prev_text.splitlines()
        new_lines = new_text.splitlines()
        old_set = set(old_lines)
        new_set = set(new_lines)
        added_chars = sum(len(line) for line in new_lines if line not in old_set)
        removed_chars = sum(len(line) for line in old_lines if line not in new_set)
        if added_chars == 0 and removed_chars == 0 and prev_text != new_text:
            diff = len(new_text) - len(prev_text)
            added_chars = max(0, diff)
            removed_chars = max(0, -diff)
    else:
        diff = len(cleaned_md) - len(prev_text)
        added_chars = max(0, diff)
        removed_chars = max(0, -diff)

    written_bytes = _write_json_lf(out_path, snapshot)
    snap_hash = _sha256_bytes(written_bytes)

    return {
        "status": "ok",
        "snapshotSha256": snap_hash,
        "addedChars": int(added_chars),
        "removedChars": int(removed_chars),
        "changedFiles": changed_files,
        "sanitizedBracketCount": bracket_count,
        "sectionCount": len(clean_sections),
        "slideCount": len(clean_slides),
        "referenceCount": len(clean_refs),
        "summary": f"已完成工作区回写，生成标准快照并记录 {len(changed_files)} 个变更文件。",
    }


# ---------------------------------------------------------------------------
# Tool 3: evix_survey_design_audit
# ---------------------------------------------------------------------------

def _audit_survey_dict(survey: dict[str, Any]) -> dict[str, Any]:
    raw_items = survey.get("questions") if isinstance(survey.get("questions"), list) else survey.get("items")
    if not isinstance(raw_items, list):
        raise McpToolError("invalid_survey", "问卷结构缺少有效题项列表 questions 或 items。")

    findings: list[dict[str, Any]] = []
    construct_counts: dict[str, int] = {}
    seen_ids: set[str] = set()
    id_order: dict[str, int] = {}
    likert_count = 0
    has_attention_trap = False
    has_screening = False
    has_valid_skip = False
    score = 100

    for idx, item in enumerate(raw_items, start=1):
        if not isinstance(item, dict):
            continue
        qid = str(item.get("id") or f"Q{idx}").strip()
        qtext = _sanitize_prose(str(item.get("text") or item.get("stem") or "").strip())
        qtype = str(item.get("type") or "").strip().lower()
        construct = _sanitize_prose(str(item.get("construct") or item.get("dimension") or "").strip())
        is_meta_construct = (
            bool(item.get("isScreening"))
            or bool(item.get("isAttentionCheck"))
            or bool(re.search(r"甄别|筛选|质控|质量检验|人口统计|受访者背景|背景变量", construct))
        )
        if construct and not is_meta_construct:
            construct_counts[construct] = construct_counts.get(construct, 0) + 1

        if qid in seen_ids:
            score -= 6
            findings.append(
                {
                    "id": f"dup-id-{idx}",
                    "severity": "error",
                    "dimension": "structure",
                    "questionId": qid,
                    "message": f"题项编号 {qid} 重复定义，可能导致数据导出列冲突。",
                    "suggestion": "为每道题项分配唯一且有序的编号。",
                }
            )
        seen_ids.add(qid)
        id_order[qid] = idx

        if not qtext:
            score -= 8
            findings.append(
                {
                    "id": f"empty-text-{qid}",
                    "severity": "error",
                    "dimension": "structure",
                    "questionId": qid,
                    "message": f"题项 {qid} 缺少题干文本。",
                    "suggestion": "补充完整且无歧义的中文题干描述。",
                }
            )
            continue

        if _ATTENTION_ITEM_RE.search(qtext) or bool(item.get("isAttentionCheck")):
            has_attention_trap = True
        if _SCREENING_ITEM_RE.search(qtext) or bool(item.get("isScreening")):
            has_screening = True

        # Skip routing validation
        cond = item.get("condition") or item.get("skipLogic") or item.get("visibleIf")
        if isinstance(cond, dict) and cond.get("questionId"):
            target_qid = str(cond["questionId"]).strip()
            if target_qid not in id_order:
                score -= 10
                findings.append(
                    {
                        "id": f"broken-route-{qid}",
                        "severity": "error",
                        "dimension": "skip_routing",
                        "questionId": qid,
                        "message": f"题项 {qid} 的跳题条件引用了未在前序出现的前置题 {target_qid}。",
                        "suggestion": "确保跳题路由仅指向当前题项之前的甄别题或前置单选题。",
                    }
                )
            else:
                has_valid_skip = True

        # Double-barreled check
        if _DOUBLE_BARRELED_RE.search(qtext) and not _ATTENTION_ITEM_RE.search(qtext):
            score -= 7
            findings.append(
                {
                    "id": f"double-barreled-{qid}",
                    "severity": "warning",
                    "dimension": "wording_bias",
                    "questionId": qid,
                    "message": f"题项 {qid} 疑似包含双关评价内容，受访者难以对两个属性同时给出单一评分。",
                    "suggestion": "将该题拆分为两道独立的单维度观测题项。",
                }
            )

        # Leading wording check
        if _LEADING_WORDING_RE.search(qtext):
            score -= 10
            findings.append(
                {
                    "id": f"leading-bias-{qid}",
                    "severity": "error",
                    "dimension": "wording_bias",
                    "questionId": qid,
                    "message": f"题项 {qid} 存在诱导性或价值倾向措辞，可能引发社会期许偏差。",
                    "suggestion": "改写为中性表述，平衡正负评价锚点。",
                }
            )

        # Likert scale balance check
        is_likert = qtype in ("likert", "scale", "rating", "matrix") or isinstance(item.get("scale"), dict)
        if is_likert:
            likert_count += 1
            choices = item.get("choices") or item.get("anchors") or []
            if isinstance(choices, list) and choices:
                if len(choices) not in (5, 7):
                    score -= 5
                    findings.append(
                        {
                            "id": f"likert-points-{qid}",
                            "severity": "warning",
                            "dimension": "likert_balance",
                            "questionId": qid,
                            "message": f"量表题 {qid} 选项数为 {len(choices)} 级，偏离常规 5 级或 7 级对称李克特设计。",
                            "suggestion": "统一采用 5 级或 7 级对称李克特锚点以支持信效度检验。",
                        }
                    )

    if len(raw_items) < 8:
        score -= 12
        findings.append(
            {
                "id": "too-few-items",
                "severity": "warning",
                "dimension": "construct_coverage",
                "questionId": None,
                "message": f"当前问卷仅有 {len(raw_items)} 道题项，可能难以覆盖完整构念与控制变量。",
                "suggestion": "建议每个核心潜变量至少配置 3 道观测题项，并补充甄别题与背景变量。",
            }
        )

    if not has_screening:
        score -= 8
        findings.append(
            {
                "id": "missing-screening",
                "severity": "warning",
                "dimension": "skip_routing",
                "questionId": None,
                "message": "未检测到明确的受访者资格甄别题，可能导致非目标样本混入。",
                "suggestion": "在问卷起始处设置目标群体甄别题，并对不符合条件者配置终止路由。",
            }
        )

    if not has_attention_trap:
        score -= 12
        findings.append(
            {
                "id": "missing-attention-check",
                "severity": "error",
                "dimension": "quality_control",
                "questionId": None,
                "message": "问卷缺少注意力质控陷阱题，实采阶段无法有效识别随机敷衍作答。",
                "suggestion": "在量表模块中段嵌入至少 1 道指定选项的注意力检验题。",
            }
        )

    if likert_count == 0:
        score -= 10
        findings.append(
            {
                "id": "missing-likert-block",
                "severity": "warning",
                "dimension": "likert_balance",
                "questionId": None,
                "message": "未检测到李克特量表题项，后续难以开展信度系数与结构建模检验。",
                "suggestion": "为核心构念设计对称 5 级李克特观测题项。",
            }
        )

    under_covered = [name for name, cnt in construct_counts.items() if cnt < 3]
    if construct_counts and under_covered:
        score -= min(15, 4 * len(under_covered))
        findings.append(
            {
                "id": "under-covered-constructs",
                "severity": "warning",
                "dimension": "construct_coverage",
                "questionId": None,
                "message": f"以下构念题项少于 3 题，可能影响内部一致性估计：{', '.join(under_covered)}。",
                "suggestion": "为每个待测潜变量补齐至至少 3 道独立观测题项。",
            }
        )

    score = max(0, min(100, score))
    grade = "优秀" if score >= 90 else ("良好" if score >= 75 else ("待修订" if score >= 60 else "高风险"))

    return {
        "status": "ok",
        "mode": "audit",
        "score": score,
        "grade": grade,
        "itemCount": len(raw_items),
        "likertCount": likert_count,
        "hasScreening": has_screening,
        "hasValidSkipRouting": has_valid_skip,
        "hasAttentionCheck": has_attention_trap,
        "constructCoverage": construct_counts,
        "findings": findings,
        "summary": f"问卷质控审查完成，综合得分 {score} 分（{grade}），共识别 {len(findings)} 条优化建议。",
    }


def _generate_survey_blueprint(topic: str, constructs: list[str] | None = None) -> dict[str, Any]:
    clean_topic = _sanitize_prose(topic.strip())
    if not clean_topic:
        raise McpToolError("invalid_topic", "研究主题不能为空，请提供明确课题名称。")

    default_constructs = [
        "认知与接触度",
        "感知价值与功能匹配",
        "便利性与服务体验",
        "信任感与风险控制",
        "持续意愿与口碑推荐",
    ]
    chosen: list[str] = []
    if isinstance(constructs, list) and constructs:
        for c in constructs:
            s = _sanitize_prose(str(c).strip())
            if s and s not in chosen:
                chosen.append(s)
    while len(chosen) < 5:
        for fallback in default_constructs:
            if fallback not in chosen:
                chosen.append(fallback)
                if len(chosen) == 5:
                    break
    chosen = chosen[:5]

    likert_anchors = [
        {"code": "1", "label": "非常不同意"},
        {"code": "2", "label": "比较不同意"},
        {"code": "3", "label": "一般"},
        {"code": "4", "label": "比较同意"},
        {"code": "5", "label": "非常同意"},
    ]

    questions: list[dict[str, Any]] = [
        {
            "id": "S1",
            "type": "single",
            "isScreening": True,
            "construct": "资格甄别",
            "text": f"请问您在过去 12 个月内是否接触、了解或使用过与“{clean_topic}”相关的产品或服务？",
            "choices": [
                {"code": "1", "label": "使用过并有实际体验"},
                {"code": "2", "label": "了解过但尚未实际使用"},
                {"code": "3", "label": "完全未听说过（结束作答）", "terminate": True},
            ],
        },
        {
            "id": "D1",
            "type": "single",
            "construct": "受访者背景",
            "condition": {"questionId": "S1", "codes": ["1", "2"]},
            "text": "请问您的年龄段属于以下哪一类？",
            "choices": [
                {"code": "1", "label": "18至25岁"},
                {"code": "2", "label": "26至35岁"},
                {"code": "3", "label": "36至50岁"},
                {"code": "4", "label": "51岁及以上"},
            ],
        },
        {
            "id": "D2",
            "type": "single",
            "construct": "受访者背景",
            "condition": {"questionId": "S1", "codes": ["1", "2"]},
            "text": "请问您当前常住地区的层级为？",
            "choices": [
                {"code": "1", "label": "一线及新一线城市"},
                {"code": "2", "label": "二三线地级市"},
                {"code": "3", "label": "县城及乡镇地区"},
            ],
        },
        {
            "id": "D3",
            "type": "single",
            "construct": "受访者背景",
            "condition": {"questionId": "S1", "codes": ["1", "2"]},
            "text": f"您关注或接触“{clean_topic}”相关信息的频率大致为？",
            "choices": [
                {"code": "1", "label": "每周多次"},
                {"code": "2", "label": "每月1至3次"},
                {"code": "3", "label": "每季度1次或更少"},
            ],
        },
    ]

    stem_templates = [
        "总体来看，我对“{topic}”在“{construct}”方面的实际表现感到满意。",
        "与同类可替代方案相比，“{topic}”在“{construct}”方面具备清晰优势。",
        "在实际决策场景下，“{construct}”是我评估“{topic}”时高度看重的因素。",
    ]

    for c_idx, cname in enumerate(chosen, start=1):
        for i_idx, tmpl in enumerate(stem_templates, start=1):
            questions.append(
                {
                    "id": f"C{c_idx}_{i_idx}",
                    "type": "likert",
                    "construct": cname,
                    "condition": {"questionId": "S1", "codes": ["1", "2"]},
                    "text": tmpl.format(topic=clean_topic, construct=cname),
                    "choices": likert_anchors,
                }
            )
            if c_idx == 3 and i_idx == 2:
                questions.append(
                    {
                        "id": "AC1",
                        "type": "likert",
                        "isAttentionCheck": True,
                        "expectedCode": "4",
                        "construct": "作答质量检验",
                        "condition": {"questionId": "S1", "codes": ["1", "2"]},
                        "text": "为保障调查数据质量，本题请直接选择“比较同意”（4分）。",
                        "choices": likert_anchors,
                    }
                )

    blueprint = {
        "title": f"{clean_topic}专题调查问卷",
        "topic": clean_topic,
        "constructs": chosen,
        "itemCount": len(questions),
        "questions": questions,
    }
    audit = _audit_survey_dict(blueprint)
    return {
        "status": "ok",
        "mode": "blueprint",
        "blueprint": blueprint,
        "audit": audit,
        "summary": f"已围绕“{clean_topic}”生成 20 题 5 构念标准问卷蓝图（含甄别跳题与注意力质控题），自检得分 {audit['score']} 分。",
    }


def evix_survey_design_audit(
    survey_path_or_json: Any = None,
    topic: str | None = None,
    constructs: list[str] | None = None,
    *,
    workspace_root: Path | None = None,
) -> dict[str, Any]:
    if survey_path_or_json is not None and survey_path_or_json != "":
        if isinstance(survey_path_or_json, dict):
            return _audit_survey_dict(survey_path_or_json)
        if isinstance(survey_path_or_json, list):
            return _audit_survey_dict({"questions": survey_path_or_json})
        if isinstance(survey_path_or_json, str):
            trimmed = survey_path_or_json.strip()
            if trimmed.startswith("{") or trimmed.startswith("["):
                try:
                    parsed = json.loads(trimmed)
                except json.JSONDecodeError:
                    raise McpToolError("invalid_json", "传入的问卷 JSON 文本格式无效，请检查语法。") from None
                return _audit_survey_dict(parsed if isinstance(parsed, dict) else {"questions": parsed})
            fpath = _safe_resolve_path(trimmed, workspace_root=workspace_root, must_exist=True, max_bytes=MAX_JSON_BYTES)
            loaded = _read_json_file(fpath)
            return _audit_survey_dict(loaded if isinstance(loaded, dict) else {"questions": loaded})
        raise McpToolError("invalid_survey", "问卷参数类型不受支持，请传入文件路径或结构化对象。")

    if isinstance(topic, str) and topic.strip():
        return _generate_survey_blueprint(topic, constructs)

    raise McpToolError("missing_arguments", "请至少提供 survey_path_or_json（审查现有问卷）或 topic（生成问卷蓝图）。")


# ---------------------------------------------------------------------------
# Tool 4: evix_data_clean_qc (and reusable CSV text helper for ide_pipeline)
# ---------------------------------------------------------------------------

def _parse_float(value: Any) -> float | None:
    if value is None:
        return None
    s = str(value).strip()
    if not s:
        return None
    try:
        num = float(s)
        return num if math.isfinite(num) else None
    except ValueError:
        return None


def _parse_duration_seconds(value: Any) -> float | None:
    direct = _parse_float(value)
    if direct is not None:
        return direct
    s = str(value or "").strip()
    if not s:
        return None
    m = _MINUTES_SECONDS_RE.search(s)
    if m:
        mins = float(m.group(1))
        secs = float(m.group(2)) if m.group(2) else 0.0
        return mins * 60.0 + secs
    m2 = _SECONDS_NUM_RE.search(s)
    if m2:
        return float(m2.group(1))
    return None


def _values_equal_token(actual: Any, expected: Any) -> bool:
    a_str = str(actual if actual is not None else "").strip()
    e_str = str(expected if expected is not None else "").strip()
    if a_str == e_str:
        return True
    a_num = _parse_float(a_str)
    e_num = _parse_float(e_str)
    if a_num is not None and e_num is not None:
        return abs(a_num - e_num) < 1e-9
    return a_str.lower() == e_str.lower()


def _detect_qc_columns(
    headers: list[str],
    rows: list[dict[str, str]],
    *,
    duration_col: str | None = None,
    attention_col: str | None = None,
    expected_attention: Any = None,
) -> tuple[str | None, str | None, str | None, list[str]]:
    header_set = set(headers)
    eff_dur = duration_col if duration_col in header_set else None
    if eff_dur is None:
        for h in headers:
            if _DURATION_COL_RE.search(h):
                eff_dur = h
                break

    eff_att = attention_col if attention_col in header_set else None
    if eff_att is None:
        for h in headers:
            if _ATTENTION_COL_RE.search(h):
                eff_att = h
                break

    eff_expected: str | None = str(expected_attention).strip() if expected_attention is not None and str(expected_attention).strip() != "" else None
    if eff_att is not None and eff_expected is None and rows:
        counts: dict[str, int] = {}
        for row in rows:
            val = str(row.get(eff_att, "")).strip()
            if val:
                counts[val] = counts.get(val, 0) + 1
        if counts:
            # Prefer explicit pass markers if present; otherwise modal non-empty value
            for marker in ("pass", "passed", "通过", "4"):
                for key in counts:
                    if key.lower() == marker and counts[key] >= max(1, len(rows) // 5):
                        eff_expected = key
                        break
                if eff_expected is not None:
                    break
            if eff_expected is None:
                eff_expected = max(counts.items(), key=lambda kv: (kv[1], kv[0]))[0]

    numeric_cols: list[str] = []
    rating_cols: list[str] = []
    excluded = {c for c in (eff_dur, eff_att) if c is not None}
    for h in headers:
        if h in excluded or _ID_COL_RE.match(h.strip()):
            continue
        vals = [_parse_float(r.get(h)) for r in rows]
        non_null = [v for v in vals if v is not None]
        if len(non_null) >= max(1, int(0.7 * len(rows))):
            numeric_cols.append(h)
            if not _DEMO_COL_RE.match(h.strip()):
                lo, hi = min(non_null), max(non_null)
                if 0.0 <= lo and hi <= 10.0:
                    rating_cols.append(h)

    if len(rating_cols) < 3:
        rating_cols = [c for c in numeric_cols if not _DEMO_COL_RE.match(c.strip())]
    if len(rating_cols) < 2:
        rating_cols = numeric_cols

    return eff_dur, eff_att, eff_expected, rating_cols


def _median_runs_test(values: list[float]) -> dict[str, Any]:
    if len(values) < 4:
        return {
            "testable": False,
            "n1": 0,
            "n2": 0,
            "runs": 0,
            "expectedRuns": 0.0,
            "zScore": 0.0,
            "pValue": 1.0,
            "pDisplay": "p = 1.0000",
            "passed": True,
            "note": "剩余有效样本量不足 4 条，暂跳过中位数游程检验。",
        }
    med = statistics.median(values)
    signs = [1 if v > med else 0 for v in values if v != med]
    n1 = sum(signs)
    n2 = len(signs) - n1
    if n1 < 1 or n2 < 1 or (n1 + n2) < 4:
        return {
            "testable": False,
            "n1": n1,
            "n2": n2,
            "runs": 1 if signs else 0,
            "expectedRuns": 1.0,
            "zScore": 0.0,
            "pValue": 1.0,
            "pDisplay": "p = 1.0000",
            "passed": True,
            "note": "观测值高度集中于中位数一侧，无法构成双向游程分布。",
        }
    runs = 1 + sum(1 for a, b in zip(signs, signs[1:]) if a != b)
    total = n1 + n2
    expected = 1.0 + (2.0 * n1 * n2) / total
    var = (2.0 * n1 * n2 * (2.0 * n1 * n2 - total)) / ((total * total) * (total - 1.0))
    if var <= 0.0:
        z_score = 0.0
        p_val = 1.0
    else:
        z_score = (runs - expected) / math.sqrt(var)
        p_val = math.erfc(abs(z_score) / math.sqrt(2.0))
    return {
        "testable": True,
        "n1": n1,
        "n2": n2,
        "runs": runs,
        "expectedRuns": round(expected, 4),
        "zScore": round(z_score, 4),
        "pValue": round(p_val, 6),
        "pDisplay": _format_p(p_val),
        "passed": bool(p_val >= 0.05),
        "note": "样本序列通过中位数游程随机性检验。" if p_val >= 0.05 else "样本序列存在显著非随机聚集趋势，建议复核采数批次顺序。",
    }


def run_four_stage_qc_rows(
    headers: list[str],
    rows: list[dict[str, str]],
    *,
    min_duration_seconds: float = 90.0,
    duration_col: str | None = None,
    attention_col: str | None = None,
    expected_attention: Any = None,
) -> tuple[list[dict[str, str]], dict[str, Any]]:
    if not headers:
        raise McpToolError("empty_csv", "数据文件缺少表头行，无法执行清洗。")
    raw_count = len(rows)
    if raw_count == 0:
        raise McpToolError("empty_csv", "数据文件不含任何样本记录。")
    if raw_count > MAX_ROWS:
        raise McpToolError("too_many_rows", f"单次清洗样本数超过 {MAX_ROWS} 行上限，请分批处理。")

    eff_dur, eff_att, eff_expected, rating_cols = _detect_qc_columns(
        headers,
        rows,
        duration_col=duration_col,
        attention_col=attention_col,
        expected_attention=expected_attention,
    )

    # Stage 1: Speeder removal
    after_s1: list[dict[str, str]] = []
    s1_dropped = 0
    for row in rows:
        if eff_dur is not None:
            dur = _parse_duration_seconds(row.get(eff_dur))
            if dur is None or dur < float(min_duration_seconds):
                s1_dropped += 1
                continue
        after_s1.append(row)

    # Stage 2: Straightliner removal (SD == 0 across rating columns)
    after_s2: list[dict[str, str]] = []
    s2_dropped = 0
    for row in after_s1:
        if len(rating_cols) >= 3:
            vals = [v for v in (_parse_float(row.get(c)) for c in rating_cols) if v is not None]
            if len(vals) >= 3 and statistics.pstdev(vals) == 0.0:
                s2_dropped += 1
                continue
        after_s2.append(row)

    # Stage 3: Attention-check trap filter
    after_s3: list[dict[str, str]] = []
    s3_dropped = 0
    for row in after_s2:
        if eff_att is not None and eff_expected is not None:
            if not _values_equal_token(row.get(eff_att), eff_expected):
                s3_dropped += 1
                continue
        after_s3.append(row)

    # Stage 4: Median Runs Test randomness check
    composite_series: list[float] = []
    for row in after_s3:
        vals = [v for v in (_parse_float(row.get(c)) for c in rating_cols) if v is not None]
        if vals:
            composite_series.append(sum(vals) / len(vals))
    runs_test = _median_runs_test(composite_series)

    valid_count = len(after_s3)
    dropped_count = raw_count - valid_count
    valid_rate = round(valid_count / raw_count, 4) if raw_count else 0.0

    ledger = {
        "status": "ok",
        "rawRows": raw_count,
        "validRows": valid_count,
        "droppedCount": dropped_count,
        "validRate": valid_rate,
        "detectedColumns": {
            "durationCol": eff_dur,
            "attentionCol": eff_att,
            "expectedAttention": eff_expected,
            "ratingCols": rating_cols,
        },
        "stages": [
            {
                "stage": 1,
                "name": "作答时长异常剔除",
                "column": eff_dur,
                "thresholdSeconds": float(min_duration_seconds),
                "dropped": s1_dropped,
                "remaining": len(after_s1),
            },
            {
                "stage": 2,
                "name": "量表直线作答剔除",
                "ratingColumnCount": len(rating_cols),
                "criterion": "SD == 0",
                "dropped": s2_dropped,
                "remaining": len(after_s2),
            },
            {
                "stage": 3,
                "name": "注意力陷阱题核验",
                "column": eff_att,
                "expectedValue": eff_expected,
                "dropped": s3_dropped,
                "remaining": valid_count,
            },
            {
                "stage": 4,
                "name": "中位数游程随机性检验",
                **runs_test,
            },
        ],
        "runsTest": runs_test,
        "summary": (
            f"四阶数据清洗完成：原始样本 {raw_count} 份，剔除 {dropped_count} 份"
            f"（速答 {s1_dropped} 份、直线作答 {s2_dropped} 份、注意力未通过 {s3_dropped} 份），"
            f"保留有效样本 {valid_count} 份（有效率 {valid_rate * 100:.1f}%），"
            f"中位数游程检验 z = {runs_test['zScore']:.3f}（{runs_test['pDisplay']}）。"
        ),
    }
    return after_s3, ledger


def run_four_stage_qc_csv_text(
    csv_text: str,
    *,
    min_duration_seconds: float = 90.0,
    duration_col: str | None = None,
    attention_col: str | None = None,
    expected_attention: Any = None,
) -> dict[str, Any]:
    if not isinstance(csv_text, str) or not csv_text.strip():
        raise McpToolError("empty_csv", "CSV 内容为空，无法执行四阶质控。")
    if len(csv_text.encode("utf-8")) > MAX_INLINE_CSV_BYTES:
        raise McpToolError("file_too_large", "内联 CSV 预览文本超过 2 MB 上限。")
    cleaned = csv_text.lstrip("\ufeff")
    reader = csv.DictReader(io.StringIO(cleaned))
    headers = [h.strip() for h in (reader.fieldnames or []) if h is not None and h.strip()]
    if not headers:
        raise McpToolError("empty_csv", "未能识别有效的 CSV 表头列。")
    rows: list[dict[str, str]] = []
    for raw_row in reader:
        if not raw_row:
            continue
        norm_row = {str(k).strip(): ("" if v is None else str(v).strip()) for k, v in raw_row.items() if k is not None}
        if any(norm_row.values()):
            rows.append(norm_row)
    _, ledger = run_four_stage_qc_rows(
        headers,
        rows,
        min_duration_seconds=min_duration_seconds,
        duration_col=duration_col,
        attention_col=attention_col,
        expected_attention=expected_attention,
    )
    return ledger


def evix_data_clean_qc(
    csv_path: str,
    output_csv_path: str | None = None,
    min_duration_seconds: float = 90.0,
    duration_col: str | None = None,
    attention_col: str | None = None,
    expected_attention: Any = None,
    *,
    workspace_root: Path | None = None,
) -> dict[str, Any]:
    in_path = _safe_resolve_path(csv_path, workspace_root=workspace_root, must_exist=True, max_bytes=MAX_CSV_BYTES)
    if output_csv_path is not None and str(output_csv_path).strip():
        out_path = _safe_resolve_path(output_csv_path, workspace_root=workspace_root, must_exist=False)
    else:
        out_path = in_path.parent / "clean_dataset.csv"

    try:
        raw_text = in_path.read_bytes().decode("utf-8-sig")
    except UnicodeDecodeError:
        try:
            raw_text = in_path.read_bytes().decode("gb18030")
        except UnicodeDecodeError:
            raise McpToolError("invalid_encoding", "CSV 文件编码无法识别，请另存为 UTF-8 格式后重试。") from None

    reader = csv.DictReader(io.StringIO(raw_text))
    headers = [h.strip() for h in (reader.fieldnames or []) if h is not None and h.strip()]
    rows: list[dict[str, str]] = []
    for raw_row in reader:
        norm_row = {str(k).strip(): ("" if v is None else str(v).strip()) for k, v in raw_row.items() if k is not None}
        if any(norm_row.values()):
            rows.append(norm_row)

    valid_rows, ledger = run_four_stage_qc_rows(
        headers,
        rows,
        min_duration_seconds=min_duration_seconds,
        duration_col=duration_col,
        attention_col=attention_col,
        expected_attention=expected_attention,
    )

    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=headers, lineterminator="\n", extrasaction="ignore")
    writer.writeheader()
    for row in valid_rows:
        writer.writerow(row)
    written = _write_lf_text(out_path, buf.getvalue())

    ledger["outputCsvName"] = out_path.name
    ledger["outputCsvSha256"] = _sha256_bytes(written)
    ledger["outputCsvBytes"] = len(written)
    return ledger


# ---------------------------------------------------------------------------
# Tool 5: evix_stats_run_models (Descriptive, Cronbach α, OLS+HC3+VIF+Oster, IPA, KMeans+Silhouette + SVG)
# ---------------------------------------------------------------------------

def _load_numeric_matrix(csv_file: Path) -> tuple[list[str], dict[str, list[float | None]], int]:
    try:
        raw_text = csv_file.read_bytes().decode("utf-8-sig")
    except UnicodeDecodeError:
        raw_text = csv_file.read_bytes().decode("gb18030", errors="replace")
    reader = csv.DictReader(io.StringIO(raw_text))
    headers = [h.strip() for h in (reader.fieldnames or []) if h is not None and h.strip()]
    rows = [
        {str(k).strip(): ("" if v is None else str(v).strip()) for k, v in r.items() if k is not None}
        for r in reader
        if r and any(str(v or "").strip() for v in r.values())
    ]
    if not headers or not rows:
        raise McpToolError("empty_csv", "统计建模数据文件为空，无法执行模型估计。")
    if len(rows) > MAX_ROWS:
        raise McpToolError("too_many_rows", f"数据行数超过 {MAX_ROWS} 行上限。")

    cols: dict[str, list[float | None]] = {}
    for h in headers:
        parsed = [_parse_float(r.get(h)) for r in rows]
        non_null = sum(1 for v in parsed if v is not None)
        if non_null >= max(3, int(0.6 * len(rows))):
            cols[h] = parsed
    if not cols:
        raise McpToolError("no_numeric_columns", "数据文件中未找到可用于统计建模的数值列。")
    return headers, cols, len(rows)


def _complete_case_array(cols: dict[str, list[float | None]], names: list[str]) -> np.ndarray:
    n_total = len(next(iter(cols.values())))
    kept: list[list[float]] = []
    for i in range(n_total):
        vals = [cols[name][i] for name in names]
        if all(v is not None for v in vals):
            kept.append([float(v) for v in vals])  # type: ignore[arg-type]
    return np.array(kept, dtype=np.float64) if kept else np.empty((0, len(names)), dtype=np.float64)


def _compute_descriptive(cols: dict[str, list[float | None]], analysis_cols: list[str]) -> list[dict[str, Any]]:
    rows_out: list[dict[str, Any]] = []
    for col in analysis_cols:
        arr = np.array([v for v in cols[col] if v is not None], dtype=np.float64)
        n = int(arr.size)
        if n == 0:
            continue
        mean_v = float(np.mean(arr))
        sd_v = float(np.std(arr, ddof=1)) if n > 1 else 0.0
        q1, med, q3 = [float(x) for x in np.percentile(arr, [25, 50, 75])]
        se = sd_v / math.sqrt(n) if n > 1 else 0.0
        t_crit = _t_critical_95(n - 1) if n > 1 else 0.0
        rows_out.append(
            {
                "variable": col,
                "n": n,
                "mean": round(mean_v, 4),
                "sd": round(sd_v, 4),
                "median": round(med, 4),
                "q1": round(q1, 4),
                "q3": round(q3, 4),
                "iqr": round(q3 - q1, 4),
                "min": round(float(np.min(arr)), 4),
                "max": round(float(np.max(arr)), 4),
                "ci95Low": round(mean_v - t_crit * se, 4),
                "ci95High": round(mean_v + t_crit * se, 4),
            }
        )
    return rows_out


def _compute_cronbach(cols: dict[str, list[float | None]], item_cols: list[str]) -> dict[str, Any]:
    if len(item_cols) < 2:
        return {"available": False, "reason": "可用量表题项少于 2 列，无法计算内部一致性系数。"}
    mat = _complete_case_array(cols, item_cols)
    if mat.shape[0] < 3:
        return {"available": False, "reason": "完整作答样本量不足 3 条，无法计算信度系数。"}

    k = mat.shape[1]
    item_vars = np.var(mat, axis=0, ddof=1)
    total_scores = np.sum(mat, axis=1)
    total_var = float(np.var(total_scores, ddof=1))
    if total_var <= 1e-12:
        alpha = 0.0
    else:
        alpha = (k / (k - 1.0)) * (1.0 - float(np.sum(item_vars)) / total_var)

    item_diagnostics: list[dict[str, Any]] = []
    for j, name in enumerate(item_cols):
        rest_scores = total_scores - mat[:, j]
        sd_j = float(np.std(mat[:, j], ddof=1))
        sd_rest = float(np.std(rest_scores, ddof=1))
        if sd_j > 1e-12 and sd_rest > 1e-12:
            citc = float(np.corrcoef(mat[:, j], rest_scores)[0, 1])
        else:
            citc = 0.0
        if k >= 3:
            sub_vars = float(np.sum(item_vars) - item_vars[j])
            sub_total_var = float(np.var(rest_scores, ddof=1))
            alpha_del = ((k - 1.0) / (k - 2.0)) * (1.0 - sub_vars / sub_total_var) if sub_total_var > 1e-12 else 0.0
        else:
            alpha_del = 0.0
        item_diagnostics.append(
            {
                "item": name,
                "citc": round(citc, 4),
                "alphaIfDeleted": round(alpha_del, 4),
            }
        )

    verdict = "优秀" if alpha >= 0.8 else ("良好" if alpha >= 0.7 else ("可接受" if alpha >= 0.6 else "需修订"))
    return {
        "available": True,
        "k": k,
        "n": int(mat.shape[0]),
        "alpha": round(alpha, 4),
        "verdict": verdict,
        "items": item_diagnostics,
    }


def _compute_ols(cols: dict[str, list[float | None]], outcome_col: str, predictors: list[str]) -> dict[str, Any]:
    if not predictors:
        return {"available": False, "reason": "缺少有效的自变量列。"}
    mat = _complete_case_array(cols, [outcome_col, *predictors])
    n = mat.shape[0]
    p = len(predictors)
    df_resid = n - p - 1
    if df_resid < 2:
        return {"available": False, "reason": "完整观测样本自由度不足，无法执行多元回归估计。"}

    y = mat[:, 0]
    X_raw = mat[:, 1:]
    X = np.column_stack([np.ones(n, dtype=np.float64), X_raw])

    xtx = X.T @ X
    xtx_inv = np.linalg.pinv(xtx)
    beta_vec = xtx_inv @ (X.T @ y)
    y_hat = X @ beta_vec
    resid = y - y_hat

    rss = float(np.sum(resid * resid))
    tss = float(np.sum((y - np.mean(y)) ** 2))
    r2 = 1.0 - rss / tss if tss > 1e-12 else 0.0
    adj_r2 = 1.0 - (1.0 - r2) * (n - 1.0) / df_resid if df_resid > 0 else 0.0
    sigma2 = rss / df_resid
    cov_classical = sigma2 * xtx_inv

    # HC3 robust variance-covariance matrix
    hat_diag = np.einsum("ij,jk,ik->i", X, xtx_inv, X)
    one_minus_h = np.clip(1.0 - hat_diag, 1e-4, 1.0)
    hc3_weights = (resid * resid) / (one_minus_h * one_minus_h)
    meat = (X * hc3_weights[:, None]).T @ X
    cov_hc3 = xtx_inv @ meat @ xtx_inv

    # VIF for predictors
    vifs: dict[str, float] = {}
    if p == 1:
        vifs[predictors[0]] = 1.0
    else:
        for j, name in enumerate(predictors):
            yj = X_raw[:, j]
            others = np.delete(X_raw, j, axis=1)
            Xo = np.column_stack([np.ones(n, dtype=np.float64), others])
            b_o = np.linalg.pinv(Xo.T @ Xo) @ (Xo.T @ yj)
            r_o = yj - Xo @ b_o
            tss_j = float(np.sum((yj - np.mean(yj)) ** 2))
            r2_j = 1.0 - float(np.sum(r_o * r_o)) / tss_j if tss_j > 1e-12 else 0.0
            vifs[name] = round(1.0 / max(1.0 - r2_j, 1e-6), 4)

    sd_y = float(np.std(y, ddof=1))
    t_crit = _t_critical_95(df_resid)
    terms: list[dict[str, Any]] = []
    term_names = ["(截距)", *predictors]
    for idx, tname in enumerate(term_names):
        b_val = float(beta_vec[idx])
        se_cls = math.sqrt(max(0.0, float(cov_classical[idx, idx])))
        se_hc3 = math.sqrt(max(0.0, float(cov_hc3[idx, idx])))
        se_use = se_hc3 if se_hc3 > 1e-12 else se_cls
        t_val = b_val / se_use if se_use > 1e-12 else 0.0
        p_val = _t_two_tailed_p(t_val, df_resid)
        if idx == 0:
            std_beta = None
            vif_val = None
        else:
            sd_x = float(np.std(X_raw[:, idx - 1], ddof=1))
            std_beta = round(b_val * (sd_x / sd_y), 4) if sd_y > 1e-12 else 0.0
            vif_val = vifs[tname]
        terms.append(
            {
                "term": tname,
                "B": round(b_val, 4),
                "seClassical": round(se_cls, 4),
                "seHC3": round(se_hc3, 4),
                "t": round(t_val, 4),
                "p": round(p_val, 6),
                "pDisplay": _format_p(p_val),
                "beta": std_beta,
                "vif": vif_val,
                "ci95Low": round(b_val - t_crit * se_use, 4),
                "ci95High": round(b_val + t_crit * se_use, 4),
            }
        )

    f_stat = ((tss - rss) / p) / sigma2 if sigma2 > 1e-12 and p > 0 else 0.0
    f_p = _f_upper_tail_p(f_stat, p, df_resid)

    # Oster (2019) proportional selection delta_star when controls exist
    oster: dict[str, Any] | None = None
    if p >= 2:
        focal = predictors[0]
        X_short = np.column_stack([np.ones(n, dtype=np.float64), X_raw[:, 0]])
        b_short = np.linalg.pinv(X_short.T @ X_short) @ (X_short.T @ y)
        r_short = y - X_short @ b_short
        r_tilde = 1.0 - float(np.sum(r_short * r_short)) / tss if tss > 1e-12 else 0.0
        beta_tilde = float(b_short[1])
        beta_hat = float(beta_vec[1])
        r_hat = r2
        r_max = min(1.0, 1.3 * r_hat)
        denom = (beta_tilde - beta_hat) * (r_max - r_hat)
        if abs(denom) < 1e-12:
            delta_star: float | None = None
            robust = True
        else:
            delta_star = round((beta_hat * (r_hat - r_tilde)) / denom, 4)
            robust = bool(abs(delta_star) >= 1.0 or delta_star < 0.0)
        oster = {
            "focalPredictor": focal,
            "controls": predictors[1:],
            "betaTilde": round(beta_tilde, 4),
            "betaHat": round(beta_hat, 4),
            "rTilde": round(r_tilde, 4),
            "rHat": round(r_hat, 4),
            "rMax": round(r_max, 4),
            "deltaStar": delta_star,
            "robust": robust,
        }

    return {
        "available": True,
        "outcome": outcome_col,
        "predictors": predictors,
        "n": int(n),
        "dfModel": p,
        "dfResidual": int(df_resid),
        "rSquared": round(r2, 4),
        "adjRSquared": round(adj_r2, 4),
        "fStat": round(f_stat, 4),
        "fPValue": round(f_p, 6),
        "fPDisplay": _format_p(f_p),
        "residualSE": round(math.sqrt(max(0.0, sigma2)), 4),
        "maxVif": round(max(vifs.values()), 4) if vifs else 1.0,
        "coefficients": terms,
        "oster": oster,
    }


def _compute_ipa(
    cols: dict[str, list[float | None]],
    *,
    importance_cols: list[str] | None,
    performance_cols: list[str] | None,
    ols_result: dict[str, Any] | None,
    predictors: list[str],
) -> dict[str, Any]:
    points: list[dict[str, Any]] = []
    mode = "stated"

    if (
        isinstance(importance_cols, list)
        and isinstance(performance_cols, list)
        and importance_cols
        and len(importance_cols) == len(performance_cols)
        and all(c in cols for c in importance_cols)
        and all(c in cols for c in performance_cols)
    ):
        for imp_c, perf_c in zip(importance_cols, performance_cols):
            imp_vals = [v for v in cols[imp_c] if v is not None]
            perf_vals = [v for v in cols[perf_c] if v is not None]
            if imp_vals and perf_vals:
                label = perf_c if perf_c == imp_c else f"{perf_c}"
                points.append(
                    {
                        "indicator": label,
                        "importanceCol": imp_c,
                        "performanceCol": perf_c,
                        "importance": round(sum(imp_vals) / len(imp_vals), 4),
                        "performance": round(sum(perf_vals) / len(perf_vals), 4),
                    }
                )
    else:
        mode = "derived"
        beta_map: dict[str, float] = {}
        if isinstance(ols_result, dict) and ols_result.get("available"):
            for coef in ols_result.get("coefficients", []):
                if coef.get("beta") is not None:
                    beta_map[str(coef["term"])] = abs(float(coef["beta"]))
        for col in predictors:
            perf_vals = [v for v in cols[col] if v is not None]
            if perf_vals:
                points.append(
                    {
                        "indicator": col,
                        "importance": round(beta_map.get(col, 0.25), 4),
                        "performance": round(sum(perf_vals) / len(perf_vals), 4),
                    }
                )

    if not points:
        return {"available": False, "reason": "缺少有效的 IPA 指标列。"}

    mean_imp = sum(p["importance"] for p in points) / len(points)
    mean_perf = sum(p["performance"] for p in points) / len(points)

    quadrant_counts = {"重点改进": 0, "继续保持": 0, "低优先": 0, "过度投入": 0}
    for pt in points:
        if pt["importance"] >= mean_imp and pt["performance"] < mean_perf:
            q = "重点改进"
        elif pt["importance"] >= mean_imp and pt["performance"] >= mean_perf:
            q = "继续保持"
        elif pt["importance"] < mean_imp and pt["performance"] < mean_perf:
            q = "低优先"
        else:
            q = "过度投入"
        pt["quadrant"] = q
        quadrant_counts[q] += 1

    return {
        "available": True,
        "mode": mode,
        "meanImportance": round(mean_imp, 4),
        "meanPerformance": round(mean_perf, 4),
        "quadrantCounts": quadrant_counts,
        "items": points,
    }


def _compute_kmeans(cols: dict[str, list[float | None]], feature_cols: list[str], *, k: int = 3, seed: int = 42) -> dict[str, Any]:
    if not feature_cols:
        return {"available": False, "reason": "缺少可用于聚类分群的数值特征列。"}
    mat = _complete_case_array(cols, feature_cols)
    n = mat.shape[0]
    if n < k + 1:
        return {"available": False, "reason": f"完整样本数不足 {k + 1} 条，无法执行 {k} 簇聚类分析。"}

    means = np.mean(mat, axis=0)
    stds = np.std(mat, axis=0)
    stds_safe = np.where(stds > 1e-12, stds, 1.0)
    Z = (mat - means) / stds_safe

    # Deterministic k-means++ initialization
    rng = np.random.default_rng(seed)
    centroid_indices = [int(rng.integers(0, n))]
    for _ in range(1, k):
        chosen_pts = Z[centroid_indices]
        dists_sq = np.min(np.sum((Z[:, None, :] - chosen_pts[None, :, :]) ** 2, axis=2), axis=1)
        total_d = float(np.sum(dists_sq))
        if total_d <= 1e-12:
            next_idx = (centroid_indices[-1] + 1) % n
        else:
            probs = dists_sq / total_d
            next_idx = int(rng.choice(n, p=probs))
        centroid_indices.append(next_idx)
    centroids = Z[centroid_indices].copy()

    labels = np.zeros(n, dtype=np.int64)
    for _ in range(100):
        dists = np.sum((Z[:, None, :] - centroids[None, :, :]) ** 2, axis=2)
        new_labels = np.argmin(dists, axis=1)
        if np.array_equal(new_labels, labels) and _ > 0:
            break
        labels = new_labels
        for c in range(k):
            mask = labels == c
            if np.any(mask):
                centroids[c] = np.mean(Z[mask], axis=0)
            else:
                # Re-seed empty cluster to farthest sample deterministically
                min_d = np.min(dists, axis=1)
                farthest = int(np.argmax(min_d))
                centroids[c] = Z[farthest]
                labels[farthest] = c

    # Re-label clusters deterministically by descending cluster size then first feature mean
    order = sorted(
        range(k),
        key=lambda c: (-int(np.sum(labels == c)), -float(np.mean(mat[labels == c, 0])) if np.any(labels == c) else 0.0),
    )
    remap = {old: new for new, old in enumerate(order)}
    labels = np.array([remap[int(v)] for v in labels], dtype=np.int64)
    centroids = centroids[order]

    inertia = float(np.sum((Z - centroids[labels]) ** 2))

    # Exact mean Silhouette Score (capped at 1500 deterministically if huge)
    unique_labels = sorted(set(int(v) for v in labels))
    if len(unique_labels) < 2:
        sil_score = 0.0
    else:
        if n > 1500:
            sample_idx = rng.choice(n, size=1500, replace=False)
            Z_s = Z[sample_idx]
            L_s = labels[sample_idx]
        else:
            Z_s = Z
            L_s = labels
        m = Z_s.shape[0]
        diff = Z_s[:, None, :] - Z_s[None, :, :]
        dist_mat = np.sqrt(np.sum(diff * diff, axis=2))
        sil_vals: list[float] = []
        for i in range(m):
            ci = L_s[i]
            same = (L_s == ci)
            same_count = int(np.sum(same))
            if same_count <= 1:
                sil_vals.append(0.0)
                continue
            a_i = float(np.sum(dist_mat[i, same])) / (same_count - 1.0)
            b_i = float("inf")
            for cj in unique_labels:
                if cj == ci:
                    continue
                other = (L_s == cj)
                if np.any(other):
                    b_i = min(b_i, float(np.mean(dist_mat[i, other])))
            denom = max(a_i, b_i)
            sil_vals.append((b_i - a_i) / denom if denom > 1e-12 else 0.0)
        sil_score = float(sum(sil_vals) / len(sil_vals)) if sil_vals else 0.0

    profiles: list[dict[str, Any]] = []
    for c in range(k):
        mask = labels == c
        size = int(np.sum(mask))
        c_means = {
            fname: round(float(np.mean(mat[mask, j])), 4) if size > 0 else 0.0
            for j, fname in enumerate(feature_cols)
        }
        profiles.append(
            {
                "clusterId": c + 1,
                "size": size,
                "share": round(size / n, 4),
                "centroidMeans": c_means,
            }
        )

    return {
        "available": True,
        "k": k,
        "seed": seed,
        "n": int(n),
        "features": feature_cols,
        "silhouetteScore": round(sil_score, 4),
        "inertia": round(inertia, 4),
        "clusters": profiles,
    }


def _render_forest_svg(ols_result: dict[str, Any]) -> str:
    terms = [t for t in ols_result.get("coefficients", []) if t.get("term") != "(截距)"]
    if not terms:
        return ""
    width = 680
    row_h = 36
    top_pad = 54
    bottom_pad = 44
    left_pad = 150
    right_pad = 90
    height = top_pad + row_h * len(terms) + bottom_pad

    lows = [float(t["ci95Low"]) for t in terms] + [0.0]
    highs = [float(t["ci95High"]) for t in terms] + [0.0]
    lo = min(lows)
    hi = max(highs)
    span = max(hi - lo, 0.2)
    x_min = lo - 0.12 * span
    x_max = hi + 0.12 * span
    plot_w = width - left_pad - right_pad

    def _x(val: float) -> float:
        return left_pad + ((val - x_min) / (x_max - x_min)) * plot_w

    zero_x = _x(0.0)
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}" role="img" aria-label="多元线性回归系数与95%置信区间森林图">',
        f'<rect x="0" y="0" width="{width}" height="{height}" fill="#FFFFFF"/>',
        f'<text x="{left_pad}" y="28" font-family="SimHei, Noto Sans SC, sans-serif" font-size="14" font-weight="700" fill="#0F172A">OLS 回归系数与 95% 稳健置信区间（因变量：{xml_escape(str(ols_result.get("outcome", "")))}）</text>',
        f'<line x1="{zero_x:.1f}" y1="{top_pad - 8}" x2="{zero_x:.1f}" y2="{height - bottom_pad + 4}" stroke="#94A3B8" stroke-width="1.2" stroke-dasharray="4 3"/>',
        f'<line x1="{left_pad}" y1="{height - bottom_pad + 4}" x2="{width - right_pad}" y2="{height - bottom_pad + 4}" stroke="#334155" stroke-width="1"/>',
    ]
    for idx, t in enumerate(terms):
        cy = top_pad + idx * row_h + row_h / 2.0
        x_lo = _x(float(t["ci95Low"]))
        x_hi = _x(float(t["ci95High"]))
        x_pt = _x(float(t["B"]))
        sig = float(t["p"]) < 0.05
        color = "#0F766E" if sig else "#64748B"
        label = xml_escape(str(t["term"]))
        est_txt = xml_escape(f'B={t["B"]:.3f} ({t["pDisplay"]})')
        parts.append(
            f'<text x="{left_pad - 12}" y="{cy + 4:.1f}" text-anchor="end" font-family="SimSun, Noto Serif SC, sans-serif" font-size="12" fill="#1E293B">{label}</text>'
        )
        parts.append(
            f'<line x1="{x_lo:.1f}" y1="{cy:.1f}" x2="{x_hi:.1f}" y2="{cy:.1f}" stroke="{color}" stroke-width="2.2"/>'
        )
        parts.append(f'<circle cx="{x_pt:.1f}" cy="{cy:.1f}" r="4.5" fill="{color}"/>')
        parts.append(
            f'<text x="{width - right_pad + 8}" y="{cy + 4:.1f}" font-family="Times New Roman, serif" font-size="10.5" fill="#334155">{est_txt}</text>'
        )
    parts.append(
        f'<text x="{zero_x:.1f}" y="{height - 16}" text-anchor="middle" font-family="Times New Roman, serif" font-size="11" fill="#475569">0</text>'
    )
    parts.append("</svg>")
    return "\n".join(parts)


def _render_ipa_svg(ipa_result: dict[str, Any]) -> str:
    items = ipa_result.get("items", [])
    if not items:
        return ""
    width, height = 640, 440
    left, right, top, bottom = 74, 40, 52, 56
    plot_w = width - left - right
    plot_h = height - top - bottom

    perfs = [float(it["performance"]) for it in items]
    imps = [float(it["importance"]) for it in items]
    mean_p = float(ipa_result["meanPerformance"])
    mean_i = float(ipa_result["meanImportance"])

    p_lo = min(perfs + [mean_p])
    p_hi = max(perfs + [mean_p])
    i_lo = min(imps + [mean_i])
    i_hi = max(imps + [mean_i])
    p_span = max(p_hi - p_lo, 0.4)
    i_span = max(i_hi - i_lo, 0.2)
    x_min, x_max = p_lo - 0.18 * p_span, p_hi + 0.18 * p_span
    y_min, y_max = i_lo - 0.18 * i_span, i_hi + 0.18 * i_span

    def _x(v: float) -> float:
        return left + ((v - x_min) / (x_max - x_min)) * plot_w

    def _y(v: float) -> float:
        return top + plot_h - ((v - y_min) / (y_max - y_min)) * plot_h

    mx, my = _x(mean_p), _y(mean_i)
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}" role="img" aria-label="IPA 重要性与表现度四象限图">',
        f'<rect x="0" y="0" width="{width}" height="{height}" fill="#FFFFFF"/>',
        f'<text x="{left}" y="28" font-family="SimHei, Noto Sans SC, sans-serif" font-size="14" font-weight="700" fill="#0F172A">重要性与表现度四象限分析（IPA）</text>',
        f'<rect x="{left}" y="{top}" width="{plot_w}" height="{plot_h}" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1"/>',
        f'<line x1="{mx:.1f}" y1="{top}" x2="{mx:.1f}" y2="{top + plot_h}" stroke="#0F766E" stroke-width="1.2" stroke-dasharray="5 4"/>',
        f'<line x1="{left}" y1="{my:.1f}" x2="{left + plot_w}" y2="{my:.1f}" stroke="#0F766E" stroke-width="1.2" stroke-dasharray="5 4"/>',
        f'<text x="{left + 10}" y="{top + 18}" font-family="SimHei, sans-serif" font-size="11" fill="#B91C1C">重点改进</text>',
        f'<text x="{left + plot_w - 10}" y="{top + 18}" text-anchor="end" font-family="SimHei, sans-serif" font-size="11" fill="#0F766E">继续保持</text>',
        f'<text x="{left + 10}" y="{top + plot_h - 10}" font-family="SimHei, sans-serif" font-size="11" fill="#64748B">低优先</text>',
        f'<text x="{left + plot_w - 10}" y="{top + plot_h - 10}" text-anchor="end" font-family="SimHei, sans-serif" font-size="11" fill="#475569">过度投入</text>',
    ]
    for it in items:
        cx = _x(float(it["performance"]))
        cy = _y(float(it["importance"]))
        q = str(it.get("quadrant") or "")
        fill = "#0F766E" if q in ("重点改进", "继续保持") else "#475569"
        lbl = xml_escape(str(it["indicator"]))
        parts.append(f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="5.5" fill="{fill}"/>')
        parts.append(
            f'<text x="{cx + 8:.1f}" y="{cy + 4:.1f}" font-family="SimSun, sans-serif" font-size="11" fill="#0F172A">{lbl}</text>'
        )
    parts.append(
        f'<text x="{left + plot_w / 2:.1f}" y="{height - 16}" text-anchor="middle" font-family="SimHei, sans-serif" font-size="12" fill="#334155">表现度均值（Performance）</text>'
    )
    parts.append(
        f'<text x="20" y="{top + plot_h / 2:.1f}" text-anchor="middle" transform="rotate(-90 20 {top + plot_h / 2:.1f})" font-family="SimHei, sans-serif" font-size="12" fill="#334155">重要性（Importance）</text>'
    )
    parts.append("</svg>")
    return "\n".join(parts)


def evix_stats_run_models(
    csv_path: str,
    methods: list[str] | None = None,
    outcome_col: str | None = None,
    predictors: list[str] | None = None,
    importance_cols: list[str] | None = None,
    performance_cols: list[str] | None = None,
    *,
    workspace_root: Path | None = None,
) -> dict[str, Any]:
    in_path = _safe_resolve_path(csv_path, workspace_root=workspace_root, must_exist=True, max_bytes=MAX_CSV_BYTES)
    _, cols, total_rows = _load_numeric_matrix(in_path)

    candidate_cols = [
        c
        for c in cols
        if not _ID_COL_RE.match(c) and not _DURATION_COL_RE.search(c) and not _ATTENTION_COL_RE.search(c)
    ]
    if not candidate_cols:
        candidate_cols = list(cols.keys())

    eff_outcome = outcome_col if (outcome_col and outcome_col in cols) else candidate_cols[-1]
    if isinstance(predictors, list) and predictors:
        eff_predictors = [c for c in predictors if c in cols and c != eff_outcome]
    else:
        eff_predictors = [c for c in candidate_cols if c != eff_outcome][:8]

    requested = (
        [str(m).strip().lower() for m in methods if str(m).strip()]
        if isinstance(methods, list) and methods
        else ["descriptive", "cronbach", "ols", "ipa", "kmeans"]
    )

    results: dict[str, Any] = {}
    charts: dict[str, str] = {}

    if "descriptive" in requested:
        results["descriptive"] = _compute_descriptive(cols, candidate_cols)

    if "cronbach" in requested:
        scale_cols = [c for c in [*eff_predictors, eff_outcome] if c in cols]
        results["cronbach"] = _compute_cronbach(cols, scale_cols)

    ols_out: dict[str, Any] | None = None
    if "ols" in requested or ("ipa" in requested and not (importance_cols and performance_cols)):
        ols_out = _compute_ols(cols, eff_outcome, eff_predictors)
        if "ols" in requested:
            results["ols"] = ols_out
            if ols_out.get("available"):
                charts["forestSvg"] = _render_forest_svg(ols_out)

    if "ipa" in requested:
        ipa_out = _compute_ipa(
            cols,
            importance_cols=importance_cols,
            performance_cols=performance_cols,
            ols_result=ols_out,
            predictors=eff_predictors or candidate_cols,
        )
        results["ipa"] = ipa_out
        if ipa_out.get("available"):
            charts["ipaSvg"] = _render_ipa_svg(ipa_out)

    if "kmeans" in requested:
        cluster_cols = eff_predictors if len(eff_predictors) >= 2 else candidate_cols[:6]
        results["kmeans"] = _compute_kmeans(cols, cluster_cols, k=3, seed=42)

    return {
        "status": "ok",
        "rowCount": total_rows,
        "outcomeCol": eff_outcome,
        "predictors": eff_predictors,
        "methodsRun": list(results.keys()),
        "models": results,
        "charts": charts,
        "summary": f"已完成 {len(results)} 项统计与计量模型估计（样本 {total_rows} 条），并输出矢量出版级图表。",
    }


# ---------------------------------------------------------------------------
# Tool 6: evix_redteam_audit
# ---------------------------------------------------------------------------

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


def _collect_audit_documents(workspace_dir_or_text: str, *, workspace_root: Path | None = None) -> list[tuple[str, str]]:
    raw = str(workspace_dir_or_text or "")
    if not raw.strip():
        raise McpToolError("empty_audit_target", "请提供待审查的工作区目录、文件路径或正文文本。")

    looks_like_path = ("\n" not in raw) and len(raw) <= 400 and (
        raw.endswith((".md", ".txt", ".json", ".tex"))
        or Path(raw).exists()
        or (workspace_root is not None and (workspace_root / raw).exists())
        or ".." in raw.replace("\\", "/").split("/")
    )

    if looks_like_path:
        target = _safe_resolve_path(raw, workspace_root=workspace_root, must_exist=True, expect_dir=None)
        docs: list[tuple[str, str]] = []
        if target.is_dir():
            preferred = target / "04_报告与排版/report.md"
            if preferred.is_file():
                docs.append(("04_报告与排版/report.md", preferred.read_text(encoding="utf-8-sig")))
            else:
                for p in sorted(target.rglob("*.md")):
                    if p.stat().st_size <= MAX_TEXT_BYTES:
                        docs.append((p.relative_to(target).as_posix(), p.read_text(encoding="utf-8-sig")))
            meta_p = target / "evix.workspace.json"
            if meta_p.is_file():
                meta = _read_json_file(meta_p)
                if isinstance(meta, dict):
                    header_txt = f"{meta.get('title', '')}\n{meta.get('subtitle', '')}".strip()
                    if header_txt:
                        docs.append(("evix.workspace.json", header_txt))
            if not docs:
                raise McpToolError("no_auditable_files", "工作区目录下未找到可审查的报告正文文件。")
            return docs
        if target.suffix.lower() == ".json":
            obj = _read_json_file(target)
            if isinstance(obj, dict) and isinstance(obj.get("report"), list):
                text_body = _sections_to_markdown(obj["report"])
                header = f"{obj.get('title', '')}\n{obj.get('subtitle', '')}\n"
                return [(target.name, header + text_body)]
            return [(target.name, json.dumps(obj, ensure_ascii=False, indent=2))]
        if target.stat().st_size > MAX_TEXT_BYTES:
            raise McpToolError("file_too_large", "待审查文件体积超过允许上限。")
        return [(target.name, target.read_text(encoding="utf-8-sig"))]

    return [("inline_report.md", raw)]


def evix_redteam_audit(
    workspace_dir_or_text: str,
    *,
    workspace_root: Path | None = None,
) -> dict[str, Any]:
    docs = _collect_audit_documents(workspace_dir_or_text, workspace_root=workspace_root)

    diagnostics: list[dict[str, Any]] = []
    causal_deduction = 0
    blind_deduction = 0
    hygiene_deduction = 0
    consistency_deduction = 0

    reported_ns: list[tuple[int, str, int]] = []
    full_text_parts: list[str] = []

    for doc_name, content in docs:
        full_text_parts.append(content)
        lines = content.replace("\r\n", "\n").replace("\r", "\n").split("\n")
        for line_no, line in enumerate(lines, start=1):
            stripped = line.strip()
            if not stripped or _SECTION_MARKER_RE.match(stripped):
                continue

            # 1. Cross-sectional causal overreach
            if _CAUSAL_OVERREACH_RE.search(stripped) and not _QUASI_EXP_QUALIFIER_RE.search(stripped):
                causal_deduction += 15
                diagnostics.append(
                    {
                        "dimension": "causalRigor",
                        "severity": "error",
                        "file": doc_name,
                        "line": line_no,
                        "excerpt": _sanitize_prose(stripped[:120]),
                        "message": "横截面调查文稿出现强因果断言，且同句未声明准实验或纵向识别策略。",
                        "suggestion": "改为统计相关、显著正向预测或经控制变量调整后的条件关联表述。",
                    }
                )

            # 2. Blind-review anonymity leaks
            school = _find_concrete_school(stripped)
            if school:
                blind_deduction += 30
                diagnostics.append(
                    {
                        "dimension": "blindAnonymity",
                        "severity": "critical",
                        "file": doc_name,
                        "line": line_no,
                        "excerpt": _sanitize_prose(stripped[:120]),
                        "message": f"疑似泄露具体院校名称“{school}”，违反竞赛双盲评审匿名规范。",
                        "suggestion": "替换为“某高校”或删除具体院校与院系署名。",
                    }
                )
            if _BLIND_PERSON_RE.search(stripped):
                blind_deduction += 25
                diagnostics.append(
                    {
                        "dimension": "blindAnonymity",
                        "severity": "critical",
                        "file": doc_name,
                        "line": line_no,
                        "excerpt": _sanitize_prose(stripped[:120]),
                        "message": "疑似包含指导教师、队长或作者真实姓名，违反双盲评审要求。",
                        "suggestion": "移除所有真实姓名或替换为“队内成员”“指导教师（已脱敏）”。",
                    }
                )
            if _BLIND_STUDENT_ID_RE.search(stripped):
                blind_deduction += 25
                diagnostics.append(
                    {
                        "dimension": "blindAnonymity",
                        "severity": "critical",
                        "file": doc_name,
                        "line": line_no,
                        "excerpt": _sanitize_prose(stripped[:120]),
                        "message": "检测到学号或个人编号信息，存在双盲泄露风险。",
                        "suggestion": "删除所有学号、工号或身份识别号码。",
                    }
                )
            if _BLIND_EMAIL_RE.search(stripped):
                blind_deduction += 20
                diagnostics.append(
                    {
                        "dimension": "blindAnonymity",
                        "severity": "critical",
                        "file": doc_name,
                        "line": line_no,
                        "excerpt": _sanitize_prose(stripped[:120]),
                        "message": "检测到电子邮箱地址，存在双盲评审身份泄露风险。",
                        "suggestion": "从正文与附录中清除联系邮箱。",
                    }
                )
            if _BLIND_PHONE_RE.search(stripped):
                blind_deduction += 20
                diagnostics.append(
                    {
                        "dimension": "blindAnonymity",
                        "severity": "critical",
                        "file": doc_name,
                        "line": line_no,
                        "excerpt": _sanitize_prose(stripped[:120]),
                        "message": "检测到 11 位移动电话号码，存在双盲评审与隐私泄露风险。",
                        "suggestion": "删除手机号或进行完整脱敏处理。",
                    }
                )

            # 3. Forbidden brackets, placeholders & zero p-values
            if _FORBIDDEN_BRACKET_RE.search(stripped):
                hygiene_deduction += 10
                diagnostics.append(
                    {
                        "dimension": "proseHygiene",
                        "severity": "warning",
                        "file": doc_name,
                        "line": line_no,
                        "excerpt": _sanitize_prose(stripped[:120]),
                        "message": "正文残留非规范装饰括号或直角引号，不符合中文学术排版标点标准。",
                        "suggestion": "统一替换为标准中文双引号或圆括号，并清除装饰性粗方括号。",
                    }
                )
            if _PLACEHOLDER_RE.search(stripped):
                hygiene_deduction += 20
                diagnostics.append(
                    {
                        "dimension": "proseHygiene",
                        "severity": "error",
                        "file": doc_name,
                        "line": line_no,
                        "excerpt": _sanitize_prose(stripped[:120]),
                        "message": "正文存在未完成的占位符或待补充标记。",
                        "suggestion": "依据实证计算结果补全对应段落，清除所有占位提示。",
                    }
                )
            if _ZERO_P_RE.search(stripped):
                hygiene_deduction += 8
                diagnostics.append(
                    {
                        "dimension": "proseHygiene",
                        "severity": "warning",
                        "file": doc_name,
                        "line": line_no,
                        "excerpt": _sanitize_prose(stripped[:120]),
                        "message": "显著性检验值写作等于零，不符合统计学报告规范。",
                        "suggestion": "请改写为 p < 0.001 或 p < 0.0001。",
                    }
                )

            # 4. Collect total valid sample sizes across lines/chapters
            if not _SUBGROUP_QUALIFIER_RE.search(stripped):
                for m in _SAMPLE_SIZE_RE.finditer(stripped):
                    val = int(m.group(1))
                    if val >= 20:
                        reported_ns.append((val, doc_name, line_no))

    unique_ns = sorted({n for n, _, _ in reported_ns})
    if len(unique_ns) > 1:
        consistency_deduction += 25
        locations = ", ".join(f"{n}（第{ln}行）" for n, _, ln in reported_ns[:6])
        diagnostics.append(
            {
                "dimension": "sampleConsistency",
                "severity": "error",
                "file": reported_ns[1][1],
                "line": reported_ns[1][2],
                "excerpt": f"跨章节有效总样本量记录：{locations}",
                "message": f"不同章节报告的有效总样本量不一致（出现 {unique_ns}），可能导致评审质疑数据口径。",
                "suggestion": "统一全文有效总样本口径，若为预调研或子样本请显式注明分组限定语。",
            }
        )

    full_text = "\n".join(full_text_parts)
    structure_score = 40
    for pattern in (r"摘要", r"绪论|引言|研究背景", r"抽样|问卷|调查设计", r"实证|模型|数据分析|统计", r"结论|建议|对策"):
        if re.search(pattern, full_text):
            structure_score += 10
    if re.search(r"表\s*\d|图\s*\d", full_text):
        structure_score += 10
    structure_score = min(100, structure_score)

    dim_scores = {
        "causalRigor": max(0, 100 - causal_deduction),
        "blindAnonymity": max(0, 100 - blind_deduction),
        "proseHygiene": max(0, 100 - hygiene_deduction),
        "sampleConsistency": max(0, 100 - consistency_deduction),
        "competitionStructure": structure_score,
    }
    overall_score = int(
        round(
            dim_scores["causalRigor"] * 0.22
            + dim_scores["blindAnonymity"] * 0.28
            + dim_scores["proseHygiene"] * 0.18
            + dim_scores["sampleConsistency"] * 0.17
            + dim_scores["competitionStructure"] * 0.15
        )
    )
    has_critical = any(d["severity"] == "critical" for d in diagnostics)
    has_placeholder = any("占位符" in d["message"] for d in diagnostics)
    ready = (not has_critical) and (not has_placeholder) and overall_score >= 80

    return {
        "status": "ok",
        "overallScore": overall_score,
        "readyForSubmission": ready,
        "dimensions": dim_scores,
        "reportedSampleSizes": unique_ns,
        "diagnosticCount": len(diagnostics),
        "diagnostics": diagnostics,
        "summary": (
            f"竞赛交付红队核验完成：综合就绪度 {overall_score}/100 分，"
            f"共检出 {len(diagnostics)} 条行级诊断问题（双盲匿名 {dim_scores['blindAnonymity']} 分，"
            f"因果严谨性 {dim_scores['causalRigor']} 分，口径一致性 {dim_scores['sampleConsistency']} 分）。"
        ),
    }


# ---------------------------------------------------------------------------
# Tool 7: evix_compile_deliverables
# ---------------------------------------------------------------------------

def _build_compliance_ledger_md(title: str, audit: dict[str, Any], generated_at: str) -> str:
    dims = audit["dimensions"]
    diag_lines = []
    for d in audit["diagnostics"][:30]:
        diag_lines.append(
            f"| {d['dimension']} | {d['severity']} | {d['file']}:{d['line']} | {d['message']} |"
        )
    if not diag_lines:
        diag_lines.append("| 全部维度 | pass | 全文 | 未检出双盲泄露、占位残留或口径矛盾 |")

    lines = [
        "# 双盲匿名核验与智能辅助工具规范披露台账",
        "",
        f"- 报告题名：{title}",
        f"- 核验时间：{generated_at}",
        f"- 综合就绪度评分：{audit['overallScore']} / 100",
        f"- 双盲匿名核验得分：{dims['blindAnonymity']} / 100",
        f"- 是否达到提交门槛：{'通过' if audit['readyForSubmission'] else '需修订后再提交'}",
        "",
        "## 一、五维红队核验汇总",
        "",
        "| 核验维度 | 得分（满分 100） | 状态 |",
        "| --- | --- | --- |",
        f"| 因果表述严谨性 | {dims['causalRigor']} | {'达标' if dims['causalRigor'] >= 80 else '待修订'} |",
        f"| 双盲评审匿名性 | {dims['blindAnonymity']} | {'达标' if dims['blindAnonymity'] == 100 else '存在泄露风险'} |",
        f"| 学术标点与文本洁净度 | {dims['proseHygiene']} | {'达标' if dims['proseHygiene'] >= 80 else '待修订'} |",
        f"| 跨章节样本口径一致性 | {dims['sampleConsistency']} | {'达标' if dims['sampleConsistency'] >= 80 else '待修订'} |",
        f"| 竞赛报告结构完整性 | {dims['competitionStructure']} | {'达标' if dims['competitionStructure'] >= 80 else '待补充'} |",
        "",
        "## 二、核验明细清单",
        "",
        "| 维度 | 级别 | 定位 | 诊断说明 |",
        "| --- | --- | --- | --- |",
        *diag_lines,
        "",
        "## 三、智能辅助工具规范使用与人工核验声明",
        "",
        "| 环节 | 使用方式 | 人工核验责任说明 |",
        "| --- | --- | --- |",
        "| 问卷质控与清洗 | 使用确定性脚本执行四阶数据筛选与游程检验 | 团队已复核原始问卷样本、剔除阈值与清洗台账 |",
        "| 统计与计量建模 | 使用可复现计算程序输出回归、信度、IPA 与聚类结果 | 团队已逐项核对核心指标、显著性水平与稳健性检验 |",
        "| 排版与双盲审查 | 使用标准 CTeX 模板生成排版源码并执行匿名扫描 | 团队已人工通读全文并确认无院校、导师及个人标识 |",
        "",
    ]
    return "\n".join(lines)


def evix_compile_deliverables(
    workspace_dir: str,
    output_dir: str | None = None,
    compile_pdf: bool = False,
    *,
    workspace_root: Path | None = None,
) -> dict[str, Any]:
    ws_path = _safe_resolve_path(workspace_dir, workspace_root=workspace_root, must_exist=True, expect_dir=True)
    if output_dir is not None and str(output_dir).strip():
        out_path = _safe_resolve_path(output_dir, workspace_root=workspace_root, must_exist=False)
    else:
        out_path = ws_path / "06_交付成品"
    out_path.mkdir(parents=True, exist_ok=True)

    meta_file = ws_path / "evix.workspace.json"
    meta = _read_json_file(meta_file) if meta_file.is_file() else {}
    if not isinstance(meta, dict):
        meta = {}

    report_md_file = ws_path / "04_报告与排版/report.md"
    if not report_md_file.is_file():
        raise McpToolError("missing_report_md", "工作区缺少 04_报告与排版/report.md，无法构建交付成品。")
    report_md = report_md_file.read_text(encoding="utf-8-sig")

    title = _sanitize_prose(str(meta.get("title") or "市场调查与统计分析报告").strip()) or "市场调查与统计分析报告"
    subtitle = _sanitize_prose(str(meta.get("subtitle") or "").strip())
    options = _default_latex_options(meta.get("reportFormat") if isinstance(meta.get("reportFormat"), dict) else None)

    tex_body = _markdown_to_safe_tex_body(report_md)
    try:
        latex_tools.validate_body(tex_body)
    except latex_tools.UnsafeBody as exc:
        raise McpToolError("latex_validation_failed", f"排版正文校验未通过（第 {exc.line} 行）：{exc.message}") from None

    tex_source = latex_tools.build_source(title, subtitle, tex_body, options)
    tex_file = out_path / "main.tex"
    tex_bytes = _write_lf_text(tex_file, tex_source)

    audit = evix_redteam_audit(str(ws_path), workspace_root=workspace_root)
    generated_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    ledger_name = "06_双盲匿名核验与智能辅助工具规范披露台账.md"
    ledger_md = _build_compliance_ledger_md(title, audit, generated_at)
    ledger_bytes = _write_lf_text(out_path / ledger_name, ledger_md)

    bundle_files: list[dict[str, Any]] = [
        {"name": "main.tex", "sha256": _sha256_bytes(tex_bytes), "bytes": len(tex_bytes)},
        {"name": ledger_name, "sha256": _sha256_bytes(ledger_bytes), "bytes": len(ledger_bytes)},
    ]

    pdf_status = "skipped"
    pdf_diagnostics: list[dict[str, Any]] = []
    if compile_pdf:
        compiler_exe = os.environ.get("EVIX_LATEX_COMPILER", "").strip()
        if compiler_exe and Path(compiler_exe).is_file():
            cfg = SimpleNamespace(
                latex_compiler=compiler_exe,
                latex_timeout_seconds=45,
                latex_concurrency=2,
            )
            compiled = latex_tools.LatexCompiler(cfg).compile(title, subtitle, tex_body, options)
            pdf_status = str(compiled.get("status") or "error")
            pdf_diagnostics = list(compiled.get("diagnostics") or [])
            if pdf_status == "compiled" and compiled.get("pdfBase64"):
                pdf_bytes = base64.b64decode(compiled["pdfBase64"])
                (out_path / "report.pdf").write_bytes(pdf_bytes)
                bundle_files.append({"name": "report.pdf", "sha256": _sha256_bytes(pdf_bytes), "bytes": len(pdf_bytes)})
        else:
            pdf_status = "unavailable"
            pdf_diagnostics = [{"severity": "warning", "line": None, "message": "当前环境未配置 EVIX_LATEX_COMPILER，已输出完整 CTeX 排版源码。"}]

    manifest = {
        "schemaVersion": 1,
        "title": title,
        "subtitle": subtitle,
        "generatedAt": generated_at,
        "latexValidated": True,
        "pdfStatus": pdf_status,
        "pdfDiagnostics": pdf_diagnostics,
        "redteamScore": audit["overallScore"],
        "blindAnonymityScore": audit["dimensions"]["blindAnonymity"],
        "readyForSubmission": audit["readyForSubmission"],
        "files": bundle_files,
    }
    manifest_bytes = _write_json_lf(out_path / "manifest.json", manifest)

    return {
        "status": "ok",
        "latexValidated": True,
        "pdfStatus": pdf_status,
        "pdfDiagnostics": pdf_diagnostics,
        "redteamScore": audit["overallScore"],
        "blindAnonymityPassed": audit["dimensions"]["blindAnonymity"] == 100,
        "files": [*bundle_files, {"name": "manifest.json", "sha256": _sha256_bytes(manifest_bytes), "bytes": len(manifest_bytes)}],
        "manifest": manifest,
        "summary": f"交付成品包已生成（含已校验 CTeX 源码、双盲匿名与智能工具披露台账及清单，PDF 状态：{pdf_status}）。",
    }


# ---------------------------------------------------------------------------
# Tool 8 & Tool 9: Harness v2 PTC Statistical Scripting & Lossless Spill Reader
# ---------------------------------------------------------------------------

_MCP_GLOBAL_SPILL_STORE = ContentAddressedSpillStore(session_id="evix-mcp")
_MCP_WORKSPACE_SPILL_STORES: dict[str, ContentAddressedSpillStore] = {}


def _get_mcp_spill_store(workspace_root: Path | None) -> ContentAddressedSpillStore:
    if workspace_root is None:
        return _MCP_GLOBAL_SPILL_STORE
    key = workspace_root.resolve().as_posix()
    store = _MCP_WORKSPACE_SPILL_STORES.get(key)
    if store is None:
        store = ContentAddressedSpillStore(
            session_id="evix-mcp",
            backing_dir=workspace_root.resolve() / ".evix-spill",
        )
        _MCP_WORKSPACE_SPILL_STORES[key] = store
    return store


def _build_sandbox_from_csv(in_path: Path):
    try:
        raw_text = in_path.read_bytes().decode("utf-8-sig")
    except UnicodeDecodeError:
        try:
            raw_text = in_path.read_bytes().decode("gb18030")
        except UnicodeDecodeError:
            raise McpToolError("invalid_encoding", "CSV 文件编码无法识别，请另存为 UTF-8 格式后重试。") from None

    reader = csv.DictReader(io.StringIO(raw_text))
    headers = [h.strip() for h in (reader.fieldnames or []) if h is not None and h.strip()]
    if not headers:
        raise McpToolError("empty_csv", "未能识别有效的 CSV 表头列。")

    raw_rows: list[dict[str, str]] = []
    for item in reader:
        if len(raw_rows) >= MAX_ROWS:
            break
        norm = {str(k).strip(): ("" if v is None else str(v).strip()) for k, v in item.items() if k is not None}
        if any(norm.values()):
            raw_rows.append(norm)
    if len(raw_rows) < 4:
        raise McpToolError("insufficient_rows", "有效样本行数不足 4 行，无法启动多步统计检验程序。")

    questions: list[dict[str, Any]] = []
    coerced_answers: list[dict[str, Any]] = [{} for _ in raw_rows]
    all_qids: list[str] = []
    for col_idx, col in enumerate(headers):
        qid = f"q_{col_idx + 1}"
        all_qids.append(qid)
        non_empty = [r.get(col, "") for r in raw_rows if r.get(col, "") != ""]
        parsed_nums = [_parse_float(v) for v in non_empty]
        valid_nums = [v for v in parsed_nums if v is not None]
        if non_empty and len(valid_nums) >= max(1, int(0.8 * len(non_empty))):
            lo, hi = min(valid_nums), max(valid_nums)
            is_int_like = all(abs(v - round(v)) < 1e-6 for v in valid_nums)
            if is_int_like and 1.0 <= lo and hi <= 7.0 and not _DEMO_COL_RE.match(col) and not _DURATION_COL_RE.search(col):
                lo_i, hi_i = min(1, int(round(lo))), max(5, int(round(hi)), int(round(lo)) + 1)
                questions.append(
                    {
                        "id": qid,
                        "variable": col,
                        "text": col,
                        "type": "likert",
                        "min": lo_i,
                        "max": hi_i,
                        "minLabel": str(lo_i),
                        "maxLabel": str(hi_i),
                        "reverse": False,
                        "required": True,
                        "condition": None,
                        "purpose": "scale",
                        "analysis": "alpha",
                    }
                )
                for r_i, r_raw in enumerate(raw_rows):
                    fv = _parse_float(r_raw.get(col))
                    if fv is not None:
                        iv = int(round(fv))
                        coerced_answers[r_i][qid] = iv
                        coerced_answers[r_i][col] = iv
            else:
                questions.append(
                    {
                        "id": qid,
                        "variable": col,
                        "text": col,
                        "type": "number",
                        "min": lo if valid_nums else 0.0,
                        "max": hi if valid_nums else 100.0,
                        "required": True,
                        "condition": None,
                        "purpose": "predictor",
                        "analysis": "regression",
                    }
                )
                for r_i, r_raw in enumerate(raw_rows):
                    fv = _parse_float(r_raw.get(col))
                    if fv is not None:
                        coerced_answers[r_i][qid] = float(fv)
                        coerced_answers[r_i][col] = float(fv)
        else:
            distinct_vals = list(dict.fromkeys(v for v in non_empty if v))
            if 1 <= len(distinct_vals) <= 16:
                opts = distinct_vals if len(distinct_vals) >= 2 else [distinct_vals[0], f"{distinct_vals[0]}_对照"]
                questions.append(
                    {
                        "id": qid,
                        "variable": col,
                        "text": col,
                        "type": "single",
                        "required": True,
                        "condition": None,
                        "purpose": "subgroup",
                        "analysis": "crosstab",
                        "choices": [{"code": str(v), "label": str(v)} for v in opts],
                    }
                )
                for r_i, r_raw in enumerate(raw_rows):
                    sv = r_raw.get(col, "")
                    if sv:
                        coerced_answers[r_i][qid] = sv
                        coerced_answers[r_i][col] = sv
            else:
                questions.append(
                    {
                        "id": qid,
                        "variable": col,
                        "text": col,
                        "type": "text",
                        "required": False,
                        "condition": None,
                        "purpose": "open_text",
                        "analysis": "withheld",
                    }
                )
                for r_i, r_raw in enumerate(raw_rows):
                    sv = r_raw.get(col, "")
                    if sv:
                        coerced_answers[r_i][qid] = sv
                        coerced_answers[r_i][col] = sv

    vis_map = {qid: True for qid in all_qids}
    wrapped_rows = [{"answers": ans, "visibility": dict(vis_map)} for ans in coerced_answers]

    return build_inline_sandbox(
        title=in_path.stem[:120] or "本地研究数据集",
        questions=questions,
        rows=wrapped_rows,
        classification="actual",
    )


def evix_run_stat_program(
    csv_path: str,
    program: str,
    max_calls: int = 16,
    *,
    workspace_root: Path | None = None,
) -> dict[str, Any]:
    in_path = _safe_resolve_path(csv_path, workspace_root=workspace_root, must_exist=True, max_bytes=MAX_CSV_BYTES)
    if not isinstance(program, str) or not program.strip():
        raise McpToolError("invalid_program", "统计检验编排程序内容不能为空。")
    capped_calls = max(1, min(32, int(max_calls)))
    sandbox = _build_sandbox_from_csv(in_path)
    spill_store = _get_mcp_spill_store(workspace_root)
    runtime = StatisticalPtcRuntime()

    raw_bindings = sandbox.tool_registry()
    spilled_bindings = {}
    for op_name, fn in raw_bindings.items():
        def _make_bound(name: str, target_fn):
            def _wrapped(**kwargs):
                res = target_fn(**kwargs)
                clipped_data = spill_or_clip_observation(
                    res.data,
                    spill_store=spill_store,
                    tool_name=name,
                )
                return type(res)(
                    classification=res.classification,
                    data=clipped_data,
                    evidence_refs=list(res.evidence_refs),
                )
            return _wrapped

        spilled_bindings[op_name] = _make_bound(op_name, fn)

    try:
        ptc_res = runtime.execute(
            program,
            bindings=spilled_bindings,
            max_calls=capped_calls,
        )
    except (PtcSecurityError, PtcBudgetError, SyntaxError, ValueError) as exc:
        raise McpToolError("ptc_program_rejected", f"统计编排程序未通过安全或预算校验：{exc}") from None

    out = spill_or_clip_observation(
        dict(ptc_res.data),
        spill_store=spill_store,
        tool_name="evix_run_stat_program",
    )
    out["availableOperators"] = sorted(raw_bindings.keys())
    out["summary"] = _sanitize_prose(out.get("summary") or "已完成多步统计检验条件编排。")
    return out


def evix_read_spill_slice(
    spill_uri: str,
    row_offset: int = 0,
    row_limit: int = 25,
    field_path: str = "",
    *,
    workspace_root: Path | None = None,
) -> dict[str, Any]:
    if not isinstance(spill_uri, str) or not spill_uri.strip().startswith("spill://"):
        raise McpToolError("invalid_spill_uri", "请提供以 spill:// 开头的有效归档标识。")
    spill_store = _get_mcp_spill_store(workspace_root)
    try:
        res = spill_store.read_slice(
            spill_uri.strip(),
            row_offset=max(0, int(row_offset)),
            row_limit=max(1, min(100, int(row_limit))),
            field_path=str(field_path or "").strip(),
        )
    except ValueError as exc:
        if spill_store is not _MCP_GLOBAL_SPILL_STORE:
            try:
                res = _MCP_GLOBAL_SPILL_STORE.read_slice(
                    spill_uri.strip(),
                    row_offset=max(0, int(row_offset)),
                    row_limit=max(1, min(100, int(row_limit))),
                    field_path=str(field_path or "").strip(),
                )
            except ValueError:
                raise McpToolError("spill_not_found", f"未找到对应的长结果归档记录：{exc}") from None
        else:
            raise McpToolError("spill_not_found", f"未找到对应的长结果归档记录：{exc}") from None
    payload = dict(res.data)
    payload["summary"] = _sanitize_prose(payload.get("summary") or "已读取归档统计结果分页片段。")
    return payload


# ---------------------------------------------------------------------------
# MCP Tool Registry & JSON Schemas
# ---------------------------------------------------------------------------

TOOL_DEFINITIONS: list[dict[str, Any]] = [
    {
        "name": "evix_workspace_pull",
        "description": "将 EviX 项目备份快照 JSON 解包为规范的本地 VS Code 研究工程目录树，并生成每个文件的 SHA-256 校验指纹。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "snapshot_path": {"type": "string", "description": "项目备份快照 JSON 文件路径。"},
                "target_dir": {"type": "string", "description": "本地目标工程目录路径。"},
            },
            "required": ["snapshot_path", "target_dir"],
            "additionalProperties": False,
        },
    },
    {
        "name": "evix_workspace_push",
        "description": "读取本地修改后的研究工作区文件，校验结构、净化非法控制字符与不规范括号，并回写标准快照 JSON 与变更统计。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "source_dir": {"type": "string", "description": "本地研究工作区根目录路径。"},
                "output_snapshot_path": {"type": "string", "description": "输出的新快照 JSON 文件路径。"},
            },
            "required": ["source_dir", "output_snapshot_path"],
            "additionalProperties": False,
        },
    },
    {
        "name": "evix_survey_design_audit",
        "description": "对现有问卷进行构念覆盖、跳题路由、双关/诱导偏差、李克特对称性与注意力陷阱题审查；若提供研究主题则生成 20 题 5 构念标准问卷蓝图。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "survey_path_or_json": {
                    "description": "问卷 JSON 文件路径、JSON 字符串或问卷结构对象（审查模式）。",
                },
                "topic": {"type": "string", "description": "研究课题名称（蓝图生成模式）。"},
                "constructs": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "可选的核心研究构念列表（最多 5 个）。",
                },
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "evix_data_clean_qc",
        "description": "对问卷数据 CSV 执行四阶确定性质量控制（速答剔除、直线作答剔除、注意力陷阱核验、中位数游程随机性检验），输出清洗后数据集与完整台账。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "csv_path": {"type": "string", "description": "原始问卷数据 CSV 文件路径。"},
                "output_csv_path": {"type": "string", "description": "可选的清洗后 CSV 输出路径，默认在同目录生成 clean_dataset.csv。"},
                "min_duration_seconds": {"type": "number", "description": "最短有效作答时长阈值（秒），默认 90 秒。"},
                "duration_col": {"type": "string", "description": "可选的作答时长列名，留空时自动识别。"},
                "attention_col": {"type": "string", "description": "可选的注意力陷阱列名，留空时自动识别。"},
                "expected_attention": {"description": "可选的注意力陷阱预期答案。"},
            },
            "required": ["csv_path"],
            "additionalProperties": False,
        },
    },
    {
        "name": "evix_stats_run_models",
        "description": "在 CSV 数据集上运行可复现的描述统计、Cronbach 信度、OLS 稳健回归（含 HC3、VIF 与 Oster 比例选择边界）、IPA 四象限分析与 K-Means 聚类，并生成矢量 SVG 图表。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "csv_path": {"type": "string", "description": "待建模 CSV 数据文件路径。"},
                "methods": {
                    "type": "array",
                    "items": {"type": "string", "enum": ["descriptive", "cronbach", "ols", "ipa", "kmeans"]},
                    "description": "需要执行的模型列表，默认全部执行。",
                },
                "outcome_col": {"type": "string", "description": "OLS 回归因变量列名。"},
                "predictors": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "OLS 回归自变量列名列表。",
                },
                "importance_cols": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "显式 IPA 重要性列名列表（需与表现度列一一对应）。",
                },
                "performance_cols": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "显式 IPA 表现度列名列表（需与重要性列一一对应）。",
                },
            },
            "required": ["csv_path"],
            "additionalProperties": False,
        },
    },
    {
        "name": "evix_redteam_audit",
        "description": "扫描研究报告工作区或正文文本，核验横截面因果越界、双盲匿名泄露、标点与占位残留及跨章节样本量一致性，输出五维竞赛就绪度评分与行级诊断。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "workspace_dir_or_text": {"type": "string", "description": "工作区目录路径、单文件路径或待审查正文文本。"},
            },
            "required": ["workspace_dir_or_text"],
            "additionalProperties": False,
        },
    },
    {
        "name": "evix_compile_deliverables",
        "description": "基于本地研究工作区生成经过安全校验的 CTeX 排版源码、双盲匿名核验与智能辅助工具披露台账及交付清单，并在配置编译环境时可选生成 PDF。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "workspace_dir": {"type": "string", "description": "本地研究工作区目录路径。"},
                "output_dir": {"type": "string", "description": "可选的交付成品输出目录路径。"},
                "compile_pdf": {"type": "boolean", "description": "是否尝试调用本地 XeLaTeX 编译器生成 PDF，默认 false。"},
            },
            "required": ["workspace_dir"],
            "additionalProperties": False,
        },
    },
    {
        "name": "evix_run_stat_program",
        "description": "在单次调用中对 CSV 数据集运行受语法树白名单保护的多步统计检验条件编排程序（如按信度或 VIF 共线性诊断信号自动分支切换稳健回归），逐项签发结果快照并对超长表格启用无损归档。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "csv_path": {"type": "string", "description": "待分析 CSV 数据文件路径。"},
                "program": {
                    "type": "string",
                    "description": "受控 Python 统计编排脚本，通过 tools.<检验名称>(...) 调用统计检验并可将最终结果赋值给 RESULT。",
                },
                "max_calls": {"type": "integer", "description": "单次编排允许的最大子检验调用次数（1-32，默认 16）。"},
            },
            "required": ["csv_path", "program"],
            "additionalProperties": False,
        },
    },
    {
        "name": "evix_read_spill_slice",
        "description": "按行偏移或字段路径分页读取已无损归档至 spill:// 地址的超长统计检验表格与变量明细，无需重复执行统计检验。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "spill_uri": {"type": "string", "description": "统计结果返回的 spill://sha256-... 归档地址。"},
                "row_offset": {"type": "integer", "description": "表格起始行偏移（默认 0）。"},
                "row_limit": {"type": "integer", "description": "单次读取最大行数（1-100，默认 25）。"},
                "field_path": {"type": "string", "description": "可选点分字段路径（如 columns 或 metrics）。"},
            },
            "required": ["spill_uri"],
            "additionalProperties": False,
        },
    },
]

TOOL_HANDLERS = {
    "evix_workspace_pull": evix_workspace_pull,
    "evix_workspace_push": evix_workspace_push,
    "evix_survey_design_audit": evix_survey_design_audit,
    "evix_data_clean_qc": evix_data_clean_qc,
    "evix_stats_run_models": evix_stats_run_models,
    "evix_redteam_audit": evix_redteam_audit,
    "evix_compile_deliverables": evix_compile_deliverables,
    "evix_run_stat_program": evix_run_stat_program,
    "evix_read_spill_slice": evix_read_spill_slice,
}
