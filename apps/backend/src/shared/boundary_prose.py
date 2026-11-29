"""Common display-safe error text for service and HTTP boundaries."""

import re

_SAFE_REDACTED_MESSAGE = "当前请求暂时无法完成，请检查输入或稍后重试。"

_LEAK_TRACE_OR_URI_RE = re.compile(
    r"Traceback\s*\(most recent call last\)"
    r"|File\s+\"[^\"]+\",\s*line\s+\d+"
    r"|(?:postgresql(?:\+[a-z0-9]+)?|mysql(?:\+[a-z0-9]+)?|sqlite)://[^\s\"']+",
    re.IGNORECASE,
)
_LEAK_PATH_RE = re.compile(
    r"(?:[A-Za-z]:[\\/][^\s\"'<>]+)"
    r"|(?:/(?:Users|home|var|tmp|etc|opt|private|root)/[^\s\"'<>]+)"
)
_LEAK_CLASS_RE = re.compile(
    r"\b(?:"
    r"SQLAlchemyError|OperationalError|IntegrityError|ProgrammingError|DBAPIError|InterfaceError"
    r"|RequestValidationError|StarletteHTTPException|ValidationError|PydanticUserError"
    r"|RuntimeError|ValueError|KeyError|TypeError|AttributeError|IndexError|ZeroDivisionError"
    r"|FileNotFoundError|PermissionError|OSError|ConnectionRefusedError"
    r")\b\s*:?"
)
_BRACKET_CLEAN_MAP: dict[int, str | None] = {
    0x300C: "“",
    0x300E: "“",
    0x300D: "”",
    0x300F: "”",
    0x3010: None,
    0x3011: None,
}


def sanitize_boundary_error_message(raw: object, *, fallback: str = _SAFE_REDACTED_MESSAGE) -> str:
    """Strip stack traces, DB URIs, local filesystem paths, and Python class names from error messages."""
    text = str(raw or "").strip()
    if not text:
        return fallback
    if _LEAK_TRACE_OR_URI_RE.search(text):
        return fallback
    had_leak = bool(_LEAK_PATH_RE.search(text) or _LEAK_CLASS_RE.search(text))
    cleaned = _LEAK_PATH_RE.sub("", text)
    cleaned = _LEAK_CLASS_RE.sub("", cleaned)
    cleaned = cleaned.translate(_BRACKET_CLEAN_MAP)
    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip(" ：:;；,，.-")
    if not cleaned:
        return fallback
    if had_leak and not any("\u4e00" <= ch <= "\u9fff" for ch in cleaned):
        return fallback
    return cleaned
