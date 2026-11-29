"""Render the same autonomous research prose for reviewer input and API display."""

import re

from multi_agent.react_loop import sanitize_trace_prose
from shared.boundary_prose import sanitize_boundary_error_message

_COLON_COMPACT_RE = re.compile(r"^工作记忆压缩[：:]\s*")
_SECRET_HEADER_OR_KEY_RE = re.compile(
    r"(?:Authorization|Proxy-Authorization)\s*:\s*(?:Bearer|Basic|Token)\s+[^\s\"',;\])}]+"
    r"|\bBearer\s+[A-Za-z0-9._\-]{8,}"
    r"|\b(?:x-api-key|api[-_]?key|mail_api_key|auth_secret)\s*[=:]\s*[^\s\"',;\])}]+"
    r"|\b(?:sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_\-]{10,}|re_[A-Za-z0-9_\-]{10,}|AIza[0-9A-Za-z_\-]{20,})",
    re.IGNORECASE,
)
_BOUNDARY_LEAK_HINT_RE = re.compile(
    r"Traceback\s*\(most recent call last\)"
    r"|File\s+\"[^\"]+\",\s*line\s+\d+"
    r"|(?:postgresql(?:\+[a-z0-9]+)?|mysql(?:\+[a-z0-9]+)?|sqlite)://"
    r"|(?:[A-Za-z]:[\\/][^\s\"'<>]+)"
    r"|(?:/(?:Users|home|var|tmp|etc|opt|private|root)/[^\s\"'<>]+)"
    r"|\b(?:SQLAlchemyError|OperationalError|IntegrityError|ProgrammingError|DBAPIError|InterfaceError"
    r"|RequestValidationError|StarletteHTTPException|ValidationError|PydanticUserError"
    r"|RuntimeError|ValueError|KeyError|TypeError|AttributeError|IndexError|ZeroDivisionError"
    r"|FileNotFoundError|PermissionError|OSError|ConnectionRefusedError)\b",
    re.IGNORECASE,
)
_SAFE_SSE_FALLBACK_MSG = "当前探索步骤执行受阻，请检查输入或稍后重试。"


def clean_outbound_text(text: str, *, is_error_field: bool = False) -> str:
    raw = str(text or "")
    if not raw.strip():
        return _SAFE_SSE_FALLBACK_MSG if is_error_field else ""
    had_secret = bool(_SECRET_HEADER_OR_KEY_RE.search(raw))
    working = _SECRET_HEADER_OR_KEY_RE.sub("", raw) if had_secret else raw
    if is_error_field or had_secret or _BOUNDARY_LEAK_HINT_RE.search(working):
        working = sanitize_boundary_error_message(working, fallback=_SAFE_SSE_FALLBACK_MSG)
        if had_secret and not any("\u4e00" <= ch <= "\u9fff" for ch in working):
            working = _SAFE_SSE_FALLBACK_MSG
    cleaned = _COLON_COMPACT_RE.sub("工作记忆压缩已完成，", working)
    cleaned = cleaned.replace("\u7b97\u5b50执行失败：", "统计步骤未能完成（") + (
        "）" if "\u7b97\u5b50执行失败：" in cleaned else ""
    )
    cleaned = cleaned.replace("绘图\u6c99\u76d2执行失败：", "统计图表绘制未能完成，")
    cleaned = cleaned.replace("只读统计\u6c99\u76d2执行失败：", "汇总统计计算未能完成，")
    cleaned = cleaned.replace("无法重建\u6c99\u76d2", "无法恢复统计检验环境")
    cleaned = cleaned.replace("用于\u6c99\u76d2计算", "用于受控统计计算")
    out = sanitize_trace_prose(cleaned, max(len(cleaned) + 32, 400))
    if is_error_field and (not out or not any("\u4e00" <= ch <= "\u9fff" for ch in out)):
        return _SAFE_SSE_FALLBACK_MSG
    return out
