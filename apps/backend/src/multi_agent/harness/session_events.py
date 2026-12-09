"""Append-only event-sourced session log, keyless replay, and outbound Chinese prose hygiene."""

from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime, timezone
import json
import re
from typing import Any, Callable, Literal, Mapping

SessionEventType = Literal[
    "turn/start",
    "step/start",
    "system/message",
    "user/message",
    "assistant/message",
    "assistant/attempt",
    "tool/call",
    "tool/ptc-dispatch",
    "tool/result",
    "compaction/prune",
    "compaction/summary",
    "workspace/deliverable",
    "step/end",
    "turn/end",
]

SESSION_EVENT_TYPES: frozenset[str] = frozenset({
    "turn/start",
    "step/start",
    "system/message",
    "user/message",
    "assistant/message",
    "assistant/attempt",
    "tool/call",
    "tool/ptc-dispatch",
    "tool/result",
    "compaction/prune",
    "compaction/summary",
    "workspace/deliverable",
    "step/end",
    "turn/end",
})

SURFACE_EVENT_TYPES: frozenset[str] = frozenset({
    "system/message",
    "user/message",
    "assistant/message",
    "tool/result",
    "compaction/summary",
})

AUDIT_ONLY_EVENT_TYPES: frozenset[str] = SESSION_EVENT_TYPES - SURFACE_EVENT_TYPES

_FORBIDDEN_BRACKET_OPEN_RE = re.compile("[\u3010\u300c\u300e]")
_FORBIDDEN_BRACKET_CLOSE_RE = re.compile("[\u3011\u300d\u300f]")
_FORBIDDEN_BRACKETS_ANY_RE = re.compile("[\u3010\u3011\u300c\u300d\u300e\u300f]")
_CTRL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]+")

_WORD_JARGON_SUBS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\bRe" + r"Act\b", re.IGNORECASE), "多步实证推演"),
    (re.compile(r"\bEpistemic" + r"Graph\b", re.IGNORECASE), "研究证据链"),
    (re.compile(r"\bRun" + r"Lease\b", re.IGNORECASE), "执行授权机制"),
    (re.compile(r"\bBY" + r"OK\b", re.IGNORECASE), "专属服务配置"),
    (re.compile(r"\bBen" + r"to\b", re.IGNORECASE), "复合信息图"),
    (re.compile(r"\bAty" + r"pica\b", re.IGNORECASE), "深度访谈模块"),
    (re.compile(r"\bDA" + r"G\b"), "研究论证脉络"),
)

_PHRASE_JARGON_SUBS: tuple[tuple[str, str], ...] = (
    ("统计\u7b97\u5b50\u6c99\u76d2", "受控统计检验环境"),
    ("统计\u6c99\u76d2", "受控统计检验环境"),
    ("绘图\u6c99\u76d2", "统计图表绘制环境"),
    ("只读统计\u6c99\u76d2", "只读汇总统计环境"),
    ("探索\u6c99\u76d2", "自主统计探索流程"),
    ("\u6c99\u76d2", "受控分析环境"),
    ("\u7b97\u5b50实证回执", "统计检验实证结果"),
    ("\u7b97\u5b50快照", "统计检验快照"),
    ("统计\u7b97\u5b50", "统计分析步骤"),
    ("\u7b97\u5b50", "分析步骤"),
    ("\u8ba4\u77e5\u56fe\u8c31", "研究证据链"),
    ("\u6709\u5411\u65e0\u73af\u56fe", "研究论证脉络"),
    ("\u6709\u5411\u56fe", "研究论证脉络"),
    ("\u5927\u8bed\u8a00\u6a21\u578b", "智能分析引擎"),
    ("\u5927\u6a21\u578b", "智能分析引擎"),
)

_FORBIDDEN_JARGON_DETECT_RE = re.compile(
    r"\b(?:Re" + r"Act|Epistemic" + r"Graph|Run" + r"Lease|BY" + r"OK|Ben" + r"to|Aty" + r"pica|DA" + r"G)\b"
    r"|\u6c99\u76d2|\u7b97\u5b50|\u8ba4\u77e5\u56fe\u8c31|\u6709\u5411\u65e0\u73af\u56fe"
    r"|\u5927\u8bed\u8a00\u6a21\u578b|\u5927\u6a21\u578b",
    re.IGNORECASE,
)

_HOST_PATH_RE = re.compile(
    r"(?:[A-Za-z]:[\\/][^\s\"'<>，。；：！？（）()]+)"
    r"|(?:/(?:tmp|Users|home|var|private|etc|opt|root)/[^\s\"'<>，。；：！？（）()]*)",
    re.IGNORECASE,
)

_ZERO_P_VALUE_RE = re.compile(r"(?<![A-Za-z0-9_])[pP]\s*[=＝]\s*0(?:\.0+)?(?![0-9.])")

_KEYLESS_SENSITIVE_KEYS: frozenset[str] = frozenset({
    "api_key",
    "apikey",
    "authorization",
    "cookie",
    "set-cookie",
    "x-api-key",
    "secret",
    "token",
    "password",
    "access_token",
    "refresh_token",
    "client_secret",
})


def sanitize_harness_prose(value: Any, max_len: int = 400) -> str:
    """Purify model-visible or user-visible Chinese prose without leaking brackets, jargon, or host paths."""
    text = _CTRL_CHARS_RE.sub(" ", str(value or "")).strip()
    if not text:
        return ""
    text = text.replace("\u300c", "“").replace("\u300d", "”").replace("\u300e", "“").replace("\u300f", "”")
    text = _FORBIDDEN_BRACKET_OPEN_RE.sub("（", text)
    text = _FORBIDDEN_BRACKET_CLOSE_RE.sub("）", text)
    text = _HOST_PATH_RE.sub("（本地受保护路径已隐去）", text)
    for src, dst in _PHRASE_JARGON_SUBS:
        text = text.replace(src, dst)
    for pattern, replacement in _WORD_JARGON_SUBS:
        text = pattern.sub(replacement, text)
    if max_len > 0 and len(text) > max_len:
        return text[: max(1, max_len - 1)].rstrip() + "…"
    return text


def find_prose_hygiene_issues(text: str, *, check_zero_p: bool = False) -> list[str]:
    """Audit text for forbidden brackets, banned internal jargon, host paths, and optional p=0.000 leaks."""
    if not text:
        return []
    issues: list[str] = []
    if _FORBIDDEN_BRACKETS_ANY_RE.search(text):
        issues.append("FORBIDDEN_BRACKET_PUNCTUATION")
    if _FORBIDDEN_JARGON_DETECT_RE.search(text):
        issues.append("FORBIDDEN_INTERNAL_JARGON")
    if _HOST_PATH_RE.search(text):
        issues.append("RAW_HOST_PATH_LEAK")
    if check_zero_p and _ZERO_P_VALUE_RE.search(text):
        issues.append("BANNED_ZERO_P_VALUE_FORMAT")
    return issues


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _scrub_keyless_data(value: Any) -> Any:
    if isinstance(value, Mapping):
        out: dict[str, Any] = {}
        for k, v in value.items():
            key_str = str(k)
            if key_str.strip().lower() in _KEYLESS_SENSITIVE_KEYS:
                out[key_str] = "[REDACTED]"
            else:
                out[key_str] = _scrub_keyless_data(v)
        return out
    if isinstance(value, list):
        return [_scrub_keyless_data(item) for item in value]
    if isinstance(value, tuple):
        return [_scrub_keyless_data(item) for item in value]
    if isinstance(value, str):
        return _HOST_PATH_RE.sub("（本地受保护路径已隐去）", value)
    return deepcopy(value)


@dataclass(frozen=True)
class SurfaceReplaceOp:
    """Atomic model-visible surface range replacement preserving append-only history."""

    start_seq: int
    end_seq: int

    def __post_init__(self) -> None:
        if type(self.start_seq) is not int or type(self.end_seq) is not int:
            raise ValueError("surface_replace_seq_must_be_int")
        if self.start_seq < 1 or self.end_seq < self.start_seq:
            raise ValueError(f"invalid_surface_replace_range:{self.start_seq}..{self.end_seq}")


@dataclass(frozen=True)
class SessionEvent:
    """Immutable append-only session event record."""

    seq: int
    event_type: str
    timestamp: str
    data: dict[str, Any]
    surface_replace: SurfaceReplaceOp | None = None


class HarnessSessionLog:
    """Append-only event-sourced session log separating durable audit from model-visible surface."""

    def __init__(
        self,
        session_id: str = "default",
        *,
        clock: Callable[[], str] | None = None,
    ) -> None:
        clean_sid = str(session_id or "default").strip() or "default"
        self.session_id: str = clean_sid
        self._clock: Callable[[], str] = clock or _utc_now_iso
        self._events: list[SessionEvent] = []
        self._event_by_seq: dict[int, SessionEvent] = {}
        self._surface_seqs: list[int] = []
        self._turn_open: bool = False
        self._step_open: bool = False

    @property
    def events(self) -> list[SessionEvent]:
        """Return shallow copy of committed events; underlying log is strictly append-only."""
        return list(self._events)

    @property
    def surface_seqs(self) -> list[int]:
        """Return active model-visible sequence numbers in prompt order."""
        return list(self._surface_seqs)

    @property
    def turn_open(self) -> bool:
        return self._turn_open

    @property
    def step_open(self) -> bool:
        return self._step_open

    def append(
        self,
        event_type: SessionEventType | str,
        data: Mapping[str, Any] | None = None,
        *,
        surface_replace: SurfaceReplaceOp | None = None,
        timestamp: str | None = None,
        auto_seal: bool = False,
    ) -> SessionEvent:
        """Validate turn-enclosure invariants and commit an immutable event."""
        if event_type not in SESSION_EVENT_TYPES:
            raise ValueError(f"unknown_session_event_type:{event_type}")
        if surface_replace is not None and event_type not in SURFACE_EVENT_TYPES:
            raise ValueError(f"surface_replace_disallowed_for_audit_event:{event_type}")

        if event_type == "turn/start":
            if self._turn_open:
                raise RuntimeError("turn_already_open")
        elif event_type == "step/start":
            if not self._turn_open:
                raise RuntimeError("step_start_requires_open_turn")
            if self._step_open:
                raise RuntimeError("step_already_open")
        elif event_type == "step/end":
            if not self._turn_open or not self._step_open:
                raise RuntimeError("no_open_step_to_end")
        elif event_type == "turn/end":
            if not self._turn_open:
                raise RuntimeError("no_open_turn_to_end")
            if self._step_open:
                if auto_seal:
                    self._commit_event(
                        "step/end",
                        {"auto_sealed": True},
                        surface_replace=None,
                        timestamp=timestamp,
                    )
                    self._step_open = False
                else:
                    raise RuntimeError("unclosed_step_at_turn_end")

        event = self._commit_event(
            event_type,
            dict(data or {}),
            surface_replace=surface_replace,
            timestamp=timestamp,
        )

        if event_type == "turn/start":
            self._turn_open = True
        elif event_type == "step/start":
            self._step_open = True
        elif event_type == "step/end":
            self._step_open = False
        elif event_type == "turn/end":
            self._turn_open = False

        return event

    def _commit_event(
        self,
        event_type: str,
        payload: dict[str, Any],
        *,
        surface_replace: SurfaceReplaceOp | None,
        timestamp: str | None,
    ) -> SessionEvent:
        seq = len(self._events) + 1
        if surface_replace is not None and surface_replace.end_seq >= seq:
            raise ValueError(f"surface_replace_future_seq:{surface_replace.end_seq}>={seq}")
        ts = str(timestamp or self._clock())
        frozen_payload = deepcopy(payload)
        event = SessionEvent(
            seq=seq,
            event_type=event_type,
            timestamp=ts,
            data=frozen_payload,
            surface_replace=surface_replace,
        )
        self._events.append(event)
        self._event_by_seq[seq] = event

        if event_type in SURFACE_EVENT_TYPES:
            self._apply_surface_update(seq, surface_replace)

        return event

    def _apply_surface_update(self, new_seq: int, surface_replace: SurfaceReplaceOp | None) -> None:
        if surface_replace is None:
            self._surface_seqs.append(new_seq)
            return

        start_s = surface_replace.start_seq
        end_s = surface_replace.end_seq
        matching_indices = [
            idx
            for idx, existing_seq in enumerate(self._surface_seqs)
            if start_s <= existing_seq <= end_s
        ]
        if not matching_indices:
            self._surface_seqs.append(new_seq)
            return

        first_idx = matching_indices[0]
        last_idx = matching_indices[-1]
        self._surface_seqs[first_idx : last_idx + 1] = [new_seq]

    def start_turn(self, data: Mapping[str, Any] | None = None) -> SessionEvent:
        return self.append("turn/start", data)

    def end_turn(self, data: Mapping[str, Any] | None = None, *, auto_seal: bool = False) -> SessionEvent:
        return self.append("turn/end", data, auto_seal=auto_seal)

    def start_step(self, data: Mapping[str, Any] | None = None) -> SessionEvent:
        return self.append("step/start", data)

    def end_step(self, data: Mapping[str, Any] | None = None) -> SessionEvent:
        return self.append("step/end", data)

    def record_message(
        self,
        role: Literal["system", "user", "assistant"] | str,
        content: Any = "",
        *,
        tool_calls: list[dict[str, Any]] | None = None,
        extra: Mapping[str, Any] | None = None,
    ) -> SessionEvent:
        if isinstance(content, Mapping) and content.get("role") in ("system", "user", "assistant", "tool"):
            msg_dict = dict(content)
            eff_role = str(msg_dict.get("role") or role)
            if eff_role == "tool":
                return self.record_tool_result(
                    tool_name=str(msg_dict.get("name") or "tool"),
                    content=msg_dict.get("content", ""),
                    tool_call_id=str(msg_dict.get("tool_call_id") or ""),
                )
            eff_content = msg_dict.get("content", "")
            eff_tcs = tool_calls if tool_calls is not None else msg_dict.get("tool_calls")
            rem_extra = {k: v for k, v in msg_dict.items() if k not in ("role", "content", "tool_calls")}
            if extra:
                rem_extra.update(extra)
            role = eff_role
            content = eff_content
            tool_calls = list(eff_tcs) if isinstance(eff_tcs, (list, tuple)) else None
            extra = rem_extra
        if role not in ("system", "user", "assistant"):
            raise ValueError(f"unsupported_message_role:{role}")
        payload: dict[str, Any] = dict(extra or {})
        payload["role"] = role
        if content is not None:
            payload["content"] = content
        if tool_calls is not None:
            payload["tool_calls"] = deepcopy(tool_calls)
        return self.append(f"{role}/message", payload)

    def record_attempt(
        self,
        *,
        error: str = "",
        reason: str = "",
        attempt: int = 1,
        usage: Mapping[str, Any] | None = None,
        raw_preview: str = "",
        **extra: Any,
    ) -> SessionEvent:
        """Log failed, retried, cancelled, or malformed model attempts strictly off the model surface."""
        err_text = error or reason or "attempt_failed"
        raw_prev = raw_preview or str(extra.pop("raw_text", "") or extra.pop("partial_stream", "") or "")
        payload: dict[str, Any] = {
            "attempt": int(attempt),
            "error": sanitize_harness_prose(err_text, 300),
            "reason": sanitize_harness_prose(reason or err_text, 160),
            "usage": dict(usage or {}),
            "raw_preview": sanitize_harness_prose(raw_prev, 300),
        }
        for k, v in extra.items():
            payload[str(k)] = v
        return self.append("assistant/attempt", payload)

    def record_tool_call(
        self,
        *,
        tool_name: str,
        arguments: Mapping[str, Any],
        tool_call_id: str = "",
        call_id: str = "",
    ) -> SessionEvent:
        eff_id = str(tool_call_id or call_id or "")
        return self.append(
            "tool/call",
            {
                "tool_name": str(tool_name),
                "tool_call_id": eff_id,
                "arguments": deepcopy(dict(arguments)),
            },
        )

    def record_tool_result(
        self,
        *,
        tool_name: str,
        content: Any,
        tool_call_id: str = "",
        call_id: str = "",
        ok: bool = True,
        is_error: bool | None = None,
        snapshot_id: str | None = None,
        surface_replace: SurfaceReplaceOp | None = None,
    ) -> SessionEvent:
        if is_error is not None:
            ok = not bool(is_error)
        tool_call_id = str(tool_call_id or call_id or "")
        serialized = (
            content
            if isinstance(content, str)
            else json.dumps(content, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        )
        return self.append(
            "tool/result",
            {
                "role": "tool",
                "name": str(tool_name),
                "tool_name": str(tool_name),
                "tool_call_id": str(tool_call_id),
                "content": serialized,
                "ok": bool(ok),
                "snapshot_id": snapshot_id,
            },
            surface_replace=surface_replace,
        )

    def derive_model_messages(self) -> list[dict[str, Any]]:
        """Pure projection over active surface_seqs producing valid system/user/assistant/tool message dicts."""
        messages: list[dict[str, Any]] = []
        for seq in self._surface_seqs:
            event = self._event_by_seq[seq]
            etype = event.event_type
            d = event.data

            if etype == "system/message":
                messages.append({
                    "role": "system",
                    "content": str(d.get("content") or ""),
                })
            elif etype == "user/message":
                msg: dict[str, Any] = {
                    "role": "user",
                    "content": str(d.get("content") or ""),
                }
                if d.get("name"):
                    msg["name"] = str(d["name"])
                messages.append(msg)
            elif etype == "assistant/message":
                msg = {"role": "assistant"}
                tcs = d.get("tool_calls")
                has_tcs = isinstance(tcs, list) and len(tcs) > 0
                if "content" in d and d["content"] is not None:
                    if not has_tcs or str(d["content"]).strip():
                        msg["content"] = str(d["content"])
                elif not has_tcs:
                    msg["content"] = ""
                if has_tcs:
                    msg["tool_calls"] = deepcopy(tcs)
                messages.append(msg)
            elif etype == "tool/result":
                raw_content = d.get("content", "")
                content_str = (
                    raw_content
                    if isinstance(raw_content, str)
                    else json.dumps(raw_content, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
                )
                msg = {
                    "role": "tool",
                    "content": content_str,
                }
                if d.get("tool_call_id"):
                    msg["tool_call_id"] = str(d["tool_call_id"])
                tool_nm = d.get("name") or d.get("tool_name")
                if tool_nm:
                    msg["name"] = str(tool_nm)
                messages.append(msg)
            elif etype == "compaction/summary":
                bridge_msgs = d.get("messages")
                if isinstance(bridge_msgs, list) and bridge_msgs:
                    for item in bridge_msgs:
                        if isinstance(item, Mapping) and item.get("role") in ("system", "user", "assistant", "tool"):
                            messages.append(deepcopy(dict(item)))
                else:
                    role = str(d.get("role") or "user")
                    if role not in ("system", "user", "assistant", "tool"):
                        role = "user"
                    messages.append({
                        "role": role,
                        "content": str(d.get("content") or ""),
                    })
        return messages

    def export_keyless_replay_fixture(self) -> dict[str, Any]:
        """Export deterministic secret-free event log snapshot for keyless replay testing."""
        serialized_events: list[dict[str, Any]] = []
        for ev in self._events:
            item: dict[str, Any] = {
                "seq": ev.seq,
                "event_type": ev.event_type,
                "timestamp": ev.timestamp,
                "data": _scrub_keyless_data(ev.data),
                "surface_replace": (
                    {
                        "start_seq": ev.surface_replace.start_seq,
                        "end_seq": ev.surface_replace.end_seq,
                    }
                    if ev.surface_replace is not None
                    else None
                ),
            }
            serialized_events.append(item)
        return {
            "schema": "HarnessSessionReplayFixture/v1",
            "session_id": self.session_id,
            "events": serialized_events,
            "surface_seqs": list(self._surface_seqs),
            "derived_messages": _scrub_keyless_data(self.derive_model_messages()),
        }

    @classmethod
    def from_replay_fixture(cls, fixture: Mapping[str, Any]) -> HarnessSessionLog:
        """Reconstruct a HarnessSessionLog deterministically from an exported replay fixture."""
        if not isinstance(fixture, Mapping):
            raise ValueError("invalid_replay_fixture")
        session_id = str(fixture.get("session_id") or "default")
        raw_events = fixture.get("events")
        if not isinstance(raw_events, list):
            raise ValueError("replay_fixture_missing_events")

        log = cls(session_id=session_id)
        for idx, raw_ev in enumerate(raw_events, start=1):
            if not isinstance(raw_ev, Mapping):
                raise ValueError(f"invalid_replay_event_at:{idx}")
            expected_seq = raw_ev.get("seq")
            if expected_seq != idx:
                raise ValueError(f"non_contiguous_replay_seq:{expected_seq}!={idx}")
            raw_sr = raw_ev.get("surface_replace")
            sr = (
                SurfaceReplaceOp(
                    start_seq=int(raw_sr["start_seq"]),
                    end_seq=int(raw_sr["end_seq"]),
                )
                if isinstance(raw_sr, Mapping)
                else None
            )
            log.append(
                str(raw_ev["event_type"]),
                dict(raw_ev.get("data") or {}),
                surface_replace=sr,
                timestamp=str(raw_ev.get("timestamp") or "1970-01-01T00:00:00Z"),
            )

        expected_surface = fixture.get("surface_seqs")
        if isinstance(expected_surface, list) and log.surface_seqs != [int(s) for s in expected_surface]:
            raise ValueError("replay_surface_seqs_mismatch")
        return log
