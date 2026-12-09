"""Content-addressed lossless tool output spill store with session isolation and 40/60 head-tail preview."""

from __future__ import annotations

from collections import OrderedDict
from copy import deepcopy
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path
import re
from typing import Any, Mapping

from multi_agent.agents.contracts import ToolResult
from multi_agent.harness.session_events import sanitize_harness_prose

DEFAULT_MAX_INLINE_BYTES = 18_000
_SPILL_URI_RE = re.compile(r"^spill://sha256-([0-9a-f]{16})$")
_SAFE_SESSION_SLUG_RE = re.compile(r"^[A-Za-z0-9_.-]{1,128}$")


@dataclass(frozen=True)
class SpillRef:
    """Content-addressed handle to a losslessly archived tool observation payload."""

    uri: str
    digest: str
    session_id: str
    tool_name: str
    byte_length: int
    row_count: int


def _compact_json_str(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def _canonical_json_bytes(value: Any) -> bytes:
    return json.dumps(
        value,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
        allow_nan=False,
    ).encode("utf-8")


def _extract_row_count(payload: Mapping[str, Any]) -> int:
    tbl = payload.get("table")
    if isinstance(tbl, Mapping) and isinstance(tbl.get("rows"), list):
        return len(tbl["rows"])
    rows = payload.get("rows")
    if isinstance(rows, list):
        return len(rows)
    return 0


def _safe_session_dir_name(session_id: str) -> str:
    clean = str(session_id or "default").strip()
    if not clean:
        return "default"
    if _SAFE_SESSION_SLUG_RE.match(clean) and clean not in (".", ".."):
        return clean
    digest = hashlib.sha256(clean.encode("utf-8")).hexdigest()[:24]
    return f"sess_{digest}"


def _write_owner_only_json(target: Path, envelope: Mapping[str, Any]) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    raw = (json.dumps(envelope, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n").encode("utf-8")
    flags = os.O_WRONLY | os.O_CREAT | os.O_TRUNC
    if hasattr(os, "O_BINARY"):
        flags |= os.O_BINARY
    fd = os.open(str(target), flags, 0o600)
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(raw)
            fh.flush()
    except Exception:
        try:
            os.close(fd)
        except OSError:
            pass
        raise
    try:
        os.chmod(target, 0o600)
    except OSError:
        pass


class ContentAddressedSpillStore:
    """Tenant/session-isolated content-addressed store for oversized statistical tool outputs."""

    def __init__(
        self,
        session_id: str = "default",
        backing_dir: Path | None = None,
        max_spilled_bytes: int = 2_000_000,
        max_entries: int = 256,
    ) -> None:
        if max_spilled_bytes < 1024 or max_entries < 1:
            raise ValueError("invalid_spill_store_limits")
        self.session_id: str = str(session_id or "default").strip() or "default"
        self._backing_dir: Path | None = Path(backing_dir) if backing_dir is not None else None
        self.max_spilled_bytes: int = int(max_spilled_bytes)
        self.max_entries: int = int(max_entries)
        self._entries: OrderedDict[tuple[str, str], dict[str, Any]] = OrderedDict()
        self._refs: dict[tuple[str, str], SpillRef] = {}

    def __repr__(self) -> str:
        return (
            f"ContentAddressedSpillStore(session_id={self.session_id!r}, "
            f"entries={len(self._entries)}, persistent={self._backing_dir is not None})"
        )

    def put(
        self,
        payload: dict[str, Any],
        *,
        tool_name: str = "stat_tool",
        session_id: str | None = None,
    ) -> SpillRef:
        """Archive a full tool payload losslessly under `(session_id, spill://sha256-<16hex>)`."""
        if not isinstance(payload, dict):
            raise TypeError("spill_payload_must_be_dict")
        sid = (str(session_id).strip() if session_id is not None else self.session_id) or "default"
        raw_bytes = _canonical_json_bytes(payload)
        if len(raw_bytes) > self.max_spilled_bytes:
            raise ValueError("spilled_payload_exceeds_max_bytes")

        digest = hashlib.sha256(raw_bytes).hexdigest()
        short_hex = digest[:16]
        uri = f"spill://sha256-{short_hex}"
        row_count = _extract_row_count(payload)
        ref = SpillRef(
            uri=uri,
            digest=digest,
            session_id=sid,
            tool_name=str(tool_name or "stat_tool"),
            byte_length=len(raw_bytes),
            row_count=row_count,
        )

        key = (sid, uri)
        if key in self._entries:
            self._entries.move_to_end(key)
        else:
            while len(self._entries) >= self.max_entries:
                evicted_key, _ = self._entries.popitem(last=False)
                self._refs.pop(evicted_key, None)
        frozen = deepcopy(payload)
        self._entries[key] = frozen
        self._refs[key] = ref

        if self._backing_dir is not None:
            safe_dir = self._backing_dir / _safe_session_dir_name(sid)
            target = safe_dir / f"{short_hex}.json"
            _write_owner_only_json(
                target,
                {
                    "session_id": sid,
                    "uri": uri,
                    "digest": digest,
                    "tool_name": ref.tool_name,
                    "byte_length": ref.byte_length,
                    "row_count": ref.row_count,
                    "payload": frozen,
                },
            )

        return ref

    def get(self, uri: str, *, session_id: str | None = None) -> dict[str, Any] | None:
        """Retrieve a spilled payload iff `uri` exists under the caller's exact `session_id`."""
        if not isinstance(uri, str):
            return None
        match = _SPILL_URI_RE.match(uri.strip())
        if not match:
            return None
        short_hex = match.group(1)
        sid = (str(session_id).strip() if session_id is not None else self.session_id) or "default"
        key = (sid, uri.strip())

        if key in self._entries:
            self._entries.move_to_end(key)
            return deepcopy(self._entries[key])

        if self._backing_dir is not None:
            target = self._backing_dir / _safe_session_dir_name(sid) / f"{short_hex}.json"
            if target.is_file():
                try:
                    envelope = json.loads(target.read_text(encoding="utf-8"))
                except Exception:
                    return None
                if (
                    isinstance(envelope, dict)
                    and envelope.get("session_id") == sid
                    and envelope.get("uri") == uri.strip()
                    and isinstance(envelope.get("payload"), dict)
                ):
                    loaded = deepcopy(envelope["payload"])
                    while len(self._entries) >= self.max_entries:
                        evicted_key, _ = self._entries.popitem(last=False)
                        self._refs.pop(evicted_key, None)
                    self._entries[key] = loaded
                    return deepcopy(loaded)

        return None

    def read_slice(
        self,
        uri: str,
        *,
        session_id: str | None = None,
        row_offset: int = 0,
        row_limit: int = 25,
        field_path: str = "",
        char_offset: int = 0,
        char_limit: int = 6000,
    ) -> ToolResult:
        """Paginate `table.rows` or inspect dotted `field_path` JSON slices from a spilled payload."""
        payload = self.get(uri, session_id=session_id)
        if payload is None:
            raise ValueError("unknown_or_unauthorized_spill_uri")

        clean_uri = uri.strip()
        r_offset = max(0, int(row_offset))
        r_limit = max(1, min(200, int(row_limit)))
        c_offset = max(0, int(char_offset))
        c_limit = max(64, min(16_000, int(char_limit)))
        snap_id = str(payload.get("snapshot_id") or "").strip()
        evidence = [snap_id] if snap_id else []

        clean_field = str(field_path or "").strip()
        if clean_field:
            target_val = _traverse_dotted_path(payload, clean_field)
            serialized = _compact_json_str(target_val)
            total_chars = len(serialized)
            chunk = serialized[c_offset : c_offset + c_limit]
            next_offset = c_offset + len(chunk)
            has_more = next_offset < total_chars
            return ToolResult(
                classification="actual",
                evidence_refs=evidence,
                data={
                    "status": "ok",
                    "operator": "read_spill_slice",
                    "spill_uri": clean_uri,
                    "mode": "field_slice",
                    "field_path": clean_field,
                    "char_offset": c_offset,
                    "char_limit": c_limit,
                    "total_chars": total_chars,
                    "has_more": has_more,
                    "next_char_offset": next_offset if has_more else None,
                    "slice_json": chunk,
                    "summary": sanitize_harness_prose(
                        f"已读取归档结果 {clean_uri} 字段 {clean_field} 分片（字符区间 {c_offset} 至 {next_offset}，共 {total_chars} 字符）。",
                        320,
                    ),
                },
            )

        tbl = payload.get("table")
        if isinstance(tbl, Mapping) and isinstance(tbl.get("rows"), list):
            headers = list(tbl.get("headers") or [])
            all_rows = list(tbl.get("rows") or [])
            total_rows = len(all_rows)
            sliced_rows = all_rows[r_offset : r_offset + r_limit]
            next_row = r_offset + len(sliced_rows)
            has_more = next_row < total_rows
            if sliced_rows:
                summary = f"已分页读取归档结果 {clean_uri} 表格数据（第 {r_offset + 1} 至 {next_row} 行，共 {total_rows} 行）。"
            else:
                summary = f"已读取归档结果 {clean_uri} 表格分页（起始偏移 {r_offset} 超出末尾，共 {total_rows} 行）。"
            return ToolResult(
                classification="actual",
                evidence_refs=evidence,
                data={
                    "status": "ok",
                    "operator": "read_spill_slice",
                    "spill_uri": clean_uri,
                    "mode": "table_page",
                    "headers": headers,
                    "rows": sliced_rows,
                    "row_offset": r_offset,
                    "row_limit": r_limit,
                    "returned_rows": len(sliced_rows),
                    "total_rows": total_rows,
                    "has_more": has_more,
                    "next_row_offset": next_row if has_more else None,
                    "summary": sanitize_harness_prose(summary, 320),
                },
            )

        serialized = _compact_json_str(payload)
        total_chars = len(serialized)
        chunk = serialized[c_offset : c_offset + c_limit]
        next_offset = c_offset + len(chunk)
        has_more = next_offset < total_chars
        return ToolResult(
            classification="actual",
            evidence_refs=evidence,
            data={
                "status": "ok",
                "operator": "read_spill_slice",
                "spill_uri": clean_uri,
                "mode": "raw_slice",
                "char_offset": c_offset,
                "char_limit": c_limit,
                "total_chars": total_chars,
                "has_more": has_more,
                "next_char_offset": next_offset if has_more else None,
                "slice_json": chunk,
                "summary": sanitize_harness_prose(
                    f"已读取归档结果 {clean_uri} 原始分片（字符区间 {c_offset} 至 {next_offset}，共 {total_chars} 字符）。",
                    320,
                ),
            },
        )


def _traverse_dotted_path(payload: Any, field_path: str) -> Any:
    current = payload
    for segment in field_path.split("."):
        part = segment.strip()
        if not part:
            continue
        if isinstance(current, Mapping):
            if part not in current:
                raise ValueError(f"unknown_spill_field_path:{field_path}")
            current = current[part]
        elif isinstance(current, list) and part.isdigit():
            idx = int(part)
            if idx < 0 or idx >= len(current):
                raise ValueError(f"spill_field_index_out_of_range:{field_path}")
            current = current[idx]
        else:
            raise ValueError(f"unknown_spill_field_path:{field_path}")
    return current


def _strip_huge_svg(data: dict[str, Any], *, svg_threshold_bytes: int) -> dict[str, Any]:
    raw_svg = data.get("svg")
    if not isinstance(raw_svg, str):
        return data
    svg_bytes = raw_svg.encode("utf-8")
    if len(svg_bytes) <= svg_threshold_bytes:
        return data
    stripped = {k: v for k, v in data.items() if k != "svg"}
    if "svgSha256" not in stripped:
        stripped["svgSha256"] = hashlib.sha256(svg_bytes).hexdigest()
    stripped["svgOmittedBytes"] = len(svg_bytes)
    return stripped


def _legacy_trim_without_spill(data: dict[str, Any], *, max_inline_bytes: int) -> dict[str, Any]:
    working = _strip_huge_svg(data, svg_threshold_bytes=max(2048, max_inline_bytes // 3))
    if len(_compact_json_str(working).encode("utf-8")) <= max_inline_bytes:
        return working
    trimmed = {k: v for k, v in working.items() if k not in ("columns", "chart", "svg")}
    if "svg" in data and "svgSha256" not in trimmed and isinstance(data["svg"], str):
        trimmed["svgSha256"] = hashlib.sha256(data["svg"].encode("utf-8")).hexdigest()
    if "table" in trimmed and isinstance(trimmed["table"], dict):
        tbl = dict(trimmed["table"])
        rows = tbl.get("rows")
        if isinstance(rows, list) and len(rows) > 16:
            tbl["total_rows"] = len(rows)
            tbl["rows"] = rows[:16]
            tbl["truncated"] = True
        trimmed["table"] = tbl
    trimmed["truncated"] = True
    return trimmed


def _head_tail_split(total_rows: int, budget_rows: int) -> tuple[int, int]:
    if budget_rows <= 0 or total_rows <= 0:
        return 0, 0
    if budget_rows >= total_rows:
        return total_rows, 0
    if budget_rows == 1:
        return 1, 0
    head_n = max(1, int(round(budget_rows * 0.4)))
    head_n = min(head_n, budget_rows - 1)
    tail_n = budget_rows - head_n
    return head_n, tail_n


def spill_or_clip_observation(
    data: dict[str, Any],
    *,
    spill_store: ContentAddressedSpillStore | None = None,
    tool_name: str = "stat_tool",
    max_inline_bytes: int = DEFAULT_MAX_INLINE_BYTES,
) -> dict[str, Any]:
    """Return `data` unchanged if within budget, or archive losslessly in `spill_store` and build a 40/60 preview."""
    if not isinstance(data, dict):
        raise TypeError("observation_data_must_be_dict")
    if max_inline_bytes < 512:
        raise ValueError("max_inline_bytes_too_small")

    svg_threshold = max(2048, max_inline_bytes // 2)
    raw_full_bytes = len(_compact_json_str(data).encode("utf-8"))
    has_huge_svg = isinstance(data.get("svg"), str) and len(data["svg"].encode("utf-8")) > svg_threshold

    if raw_full_bytes <= max_inline_bytes and not has_huge_svg:
        return data

    if spill_store is None:
        return _legacy_trim_without_spill(data, max_inline_bytes=max_inline_bytes)

    if raw_full_bytes <= spill_store.max_spilled_bytes:
        ref = spill_store.put(data, tool_name=tool_name)
    else:
        svg_stripped_for_store = _strip_huge_svg(data, svg_threshold_bytes=1024)
        ref = spill_store.put(svg_stripped_for_store, tool_name=tool_name)

    recovery_hint = (
        f"完整结果已无损归档至 {ref.uri}，如需查阅中间省略行或完整列信息，"
        "请调用 read_spill_slice 分页读取，无需重复执行检验。"
    )

    working = _strip_huge_svg(data, svg_threshold_bytes=1024)
    raw_table = working.get("table") if isinstance(working.get("table"), dict) else None
    all_rows: list[Any] = (
        list(raw_table.get("rows"))
        if raw_table is not None and isinstance(raw_table.get("rows"), list)
        else []
    )
    total_rows = len(all_rows)
    raw_metrics = working.get("metrics")

    core_priority_keys = (
        "status",
        "snapshot_id",
        "operator",
        "summary",
        "diagnostics",
        "n_effective",
        "svgSha256",
        "audit",
    )
    extra_scalar_keys = [
        k
        for k, v in working.items()
        if k not in (*core_priority_keys, "table", "metrics", "columns", "chart", "svg")
        and isinstance(v, (str, int, float, bool))
        and len(str(v)) <= 240
    ]

    def _assemble(
        row_budget: int,
        metric_limit: int,
        include_extras: bool,
        summary_cap: int,
        diag_limit: int,
        include_table: bool = True,
    ) -> tuple[dict[str, Any], int]:
        preview: dict[str, Any] = {}
        for k in core_priority_keys:
            if k not in working:
                continue
            val = working[k]
            if k == "summary" and isinstance(val, str) and len(val) > summary_cap:
                preview[k] = val[: max(16, summary_cap - 1)].rstrip() + "…"
            elif k == "diagnostics" and isinstance(val, list):
                preview[k] = list(val[:diag_limit])
            else:
                preview[k] = deepcopy(val)

        if include_extras:
            for k in extra_scalar_keys:
                preview[k] = deepcopy(working[k])

        if isinstance(raw_metrics, list) and metric_limit > 0:
            preview["metrics"] = deepcopy(raw_metrics[:metric_limit])
        elif isinstance(raw_metrics, dict) and metric_limit > 0:
            items = list(raw_metrics.items())[:metric_limit]
            preview["metrics"] = deepcopy(dict(items))

        if raw_table is not None and include_table:
            tbl_copy = {
                k: deepcopy(v)
                for k, v in raw_table.items()
                if k != "rows"
            }
            if total_rows > 0:
                head_n, tail_n = _head_tail_split(total_rows, row_budget)
                omitted_n = total_rows - head_n - tail_n
                if omitted_n > 0:
                    selected = [
                        *deepcopy(all_rows[:head_n]),
                        *(deepcopy(all_rows[total_rows - tail_n :]) if tail_n > 0 else []),
                    ]
                    tbl_copy["rows"] = selected
                    tbl_copy["truncated"] = True
                    tbl_copy["total_rows"] = total_rows
                    tbl_copy["head_rows"] = head_n
                    tbl_copy["tail_rows"] = tail_n
                    tbl_copy["omitted_middle_rows"] = omitted_n
                else:
                    tbl_copy["rows"] = deepcopy(all_rows)
                    tbl_copy["truncated"] = False
                    tbl_copy["total_rows"] = total_rows
                    tbl_copy["head_rows"] = total_rows
                    tbl_copy["tail_rows"] = 0
                    tbl_copy["omitted_middle_rows"] = 0
            preview["table"] = tbl_copy

        preview["spill_uri"] = ref.uri
        preview["spill_total_bytes"] = ref.byte_length
        preview["spill_omitted_bytes"] = ref.byte_length
        preview["spill_recovery_hint"] = recovery_hint

        provisional_bytes = len(_compact_json_str(preview).encode("utf-8"))
        preview["spill_omitted_bytes"] = max(0, ref.byte_length - provisional_bytes)
        final_bytes = len(_compact_json_str(preview).encode("utf-8"))
        if final_bytes > provisional_bytes:
            preview["spill_omitted_bytes"] = max(0, ref.byte_length - final_bytes)
            final_bytes = len(_compact_json_str(preview).encode("utf-8"))
        return preview, final_bytes

    row_budget = min(total_rows, 20)
    metric_limit = 16
    include_extras = True
    summary_cap = 600
    diag_limit = 24

    candidate, inline_bytes = _assemble(row_budget, metric_limit, include_extras, summary_cap, diag_limit)

    while inline_bytes > max_inline_bytes and row_budget > 0:
        step = max(1, row_budget // 4)
        row_budget = max(0, row_budget - step)
        candidate, inline_bytes = _assemble(row_budget, metric_limit, include_extras, summary_cap, diag_limit)

    if inline_bytes > max_inline_bytes and include_extras:
        include_extras = False
        candidate, inline_bytes = _assemble(row_budget, metric_limit, include_extras, summary_cap, diag_limit)

    while inline_bytes > max_inline_bytes and metric_limit > 0:
        metric_limit = metric_limit // 2 if metric_limit > 2 else 0
        candidate, inline_bytes = _assemble(row_budget, metric_limit, include_extras, summary_cap, diag_limit)

    if inline_bytes > max_inline_bytes:
        summary_cap = 120
        diag_limit = 6
        candidate, inline_bytes = _assemble(row_budget, 0, False, summary_cap, diag_limit)

    if inline_bytes > max_inline_bytes:
        candidate, inline_bytes = _assemble(0, 0, False, 80, 3, include_table=False)

    return candidate
