"""Waterfall tool pipeline, repeat-call anti-oscillation guard, and monotonic receipt verifier."""

from __future__ import annotations

from copy import deepcopy
import json
import math
from typing import Any, Callable, Iterable, Mapping, Sequence

from multi_agent.agents.contracts import ToolResult
from multi_agent.harness.session_events import (
    HarnessSessionLog,
    find_prose_hygiene_issues,
    sanitize_harness_prose,
)
from multi_agent.harness.spill_store import (
    ContentAddressedSpillStore,
    DEFAULT_MAX_INLINE_BYTES,
    spill_or_clip_observation,
)


def _normalize_for_canonical(value: Any, *, depth: int = 0) -> Any:
    if depth > 16:
        return str(value)
    if value is None or isinstance(value, (bool, int, str)):
        return value
    if isinstance(value, float):
        if not math.isfinite(value):
            return str(value)
        return 0.0 if value == 0.0 else value
    if isinstance(value, Mapping):
        return {
            str(k): _normalize_for_canonical(value[k], depth=depth + 1)
            for k in sorted(value.keys(), key=lambda key_item: str(key_item))
        }
    if isinstance(value, (list, tuple)):
        return [_normalize_for_canonical(item, depth=depth + 1) for item in value]
    if isinstance(value, (set, frozenset)):
        normalized_items = [_normalize_for_canonical(item, depth=depth + 1) for item in value]
        return sorted(
            normalized_items,
            key=lambda item: json.dumps(item, ensure_ascii=False, sort_keys=True, separators=(",", ":")),
        )
    return str(value)


def canonicalize_tool_args(args: Any) -> str:
    """Produce a deterministic deep-key-sorted compact UTF-8 JSON signature for tool arguments."""
    normalized = _normalize_for_canonical(args if args is not None else {})
    return json.dumps(normalized, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


class RepeatToolCallGuard:
    """Two-threshold consecutive identical-call detector preventing agent tool-call oscillation."""

    def __init__(
        self,
        thresholds: tuple[int, int] = (2, 3),
        restart_after: Iterable[str] = frozenset({"read_spill_slice"}),
        preview_chars: int = 320,
    ) -> None:
        if (
            not isinstance(thresholds, tuple)
            or len(thresholds) != 2
            or type(thresholds[0]) is not int
            or type(thresholds[1]) is not int
            or not (1 < thresholds[0] < thresholds[1])
        ):
            raise ValueError(
                f"invalid_repeat_guard_thresholds:{thresholds!r} (expected tuple[int, int] with 1 < warn < block)"
            )
        if type(preview_chars) is not int or preview_chars < 32:
            raise ValueError("invalid_repeat_guard_preview_chars")

        self.thresholds: tuple[int, int] = thresholds
        self.restart_after: frozenset[str] = frozenset(str(name) for name in restart_after)
        self.preview_chars: int = preview_chars

        self._last_key: tuple[str, str] | None = None
        self._streak: int = 0
        self._last_preview: str = ""
        self._pending_checked_key: tuple[str, str] | None = None

    @property
    def current_streak(self) -> int:
        return self._streak

    def reset(self) -> None:
        self._last_key = None
        self._streak = 0
        self._last_preview = ""
        self._pending_checked_key = None

    def check_before_execute(self, tool_name: str, args: Mapping[str, Any] | None = None) -> dict[str, Any] | None:
        """Short-circuit before tool execution if consecutive identical calls reach `thresholds[1]`."""
        clean_tool = str(tool_name or "").strip()
        sig = canonicalize_tool_args(args or {})
        call_key = (clean_tool, sig)

        if call_key == self._last_key:
            self._streak += 1
        else:
            self._last_key = call_key
            self._streak = 1

        self._pending_checked_key = call_key

        if self._streak >= self.thresholds[1]:
            self._pending_checked_key = None
            summary_msg = (
                f"已短路拦截对 {clean_tool} 的第 {self._streak} 次完全相同参数重复调用；"
                "请直接复用既有检验快照或调整变量设定后再执行。"
            )
            payload: dict[str, Any] = {
                "status": "blocked_repeat",
                "operator": clean_tool,
                "repeat_count": self._streak,
                "diagnostics": ["REPEAT_TOOL_CALL_SHORT_CIRCUITED"],
                "summary": sanitize_harness_prose(summary_msg, 360),
            }
            if self._last_preview:
                payload["previous_observation_preview"] = self._last_preview
            return payload

        return None

    def enrich_after_execute(
        self,
        tool_name: str,
        args: Mapping[str, Any] | None,
        obs: dict[str, Any],
        *,
        ok: bool,
    ) -> dict[str, Any]:
        """Inject advisory warning at `thresholds[0]` and reset chain after successful `restart_after` tools."""
        clean_tool = str(tool_name or "").strip()
        sig = canonicalize_tool_args(args or {})
        call_key = (clean_tool, sig)

        if self._pending_checked_key == call_key:
            self._pending_checked_key = None
        else:
            if call_key == self._last_key:
                self._streak += 1
            else:
                self._last_key = call_key
                self._streak = 1

        enriched = deepcopy(obs)
        raw_summary = enriched.get("summary") or json.dumps(enriched, ensure_ascii=False, separators=(",", ":"))
        self._last_preview = sanitize_harness_prose(raw_summary, self.preview_chars)

        if self.thresholds[0] <= self._streak < self.thresholds[1]:
            existing_diags = [str(d) for d in (enriched.get("diagnostics") or ()) if str(d).strip()]
            if "ADVISORY_REPEAT_TOOL_CALL" not in existing_diags:
                existing_diags.append("ADVISORY_REPEAT_TOOL_CALL")
            enriched["diagnostics"] = existing_diags
            enriched["repeat_warning"] = sanitize_harness_prose(
                f"检测到对 {clean_tool} 连续 {self._streak} 次传入完全相同参数；"
                "若再次原样调用将被自动短路拦截，请直接引用当前统计快照或修改参数。",
                320,
            )

        if ok and clean_tool in self.restart_after:
            self.reset()

        return enriched


def verify_turn_claim_receipts(
    *,
    claimed_snapshot_ids: Sequence[str],
    active_receipts: Sequence[Mapping[str, Any]],
    summary_text: str = "",
) -> dict[str, Any]:
    """Turn-stopping monotonic verifier checking claimed snapshot IDs and prose/p-value hygiene."""
    known_ids: set[str] = set()
    for receipt in active_receipts:
        if not isinstance(receipt, Mapping):
            continue
        if receipt.get("ok") is False or receipt.get("status") in ("error", "blocked_repeat"):
            continue
        for single_key in ("snapshot_id", "id", "receipt_id"):
            val = str(receipt.get(single_key) or "").strip()
            if val:
                known_ids.add(val)
        for multi_key in ("snapshot_ids", "verifiedSnapshots", "evidence_refs"):
            seq_val = receipt.get(multi_key)
            if isinstance(seq_val, (list, tuple, set, frozenset)):
                for item in seq_val:
                    s_item = str(item or "").strip()
                    if s_item:
                        known_ids.add(s_item)

    verified_snapshots: list[str] = []
    missing_snapshots: list[str] = []
    for raw_sid in claimed_snapshot_ids:
        sid = str(raw_sid or "").strip()
        if not sid:
            continue
        if sid in known_ids:
            if sid not in verified_snapshots:
                verified_snapshots.append(sid)
        else:
            if sid not in missing_snapshots:
                missing_snapshots.append(sid)

    issues: list[str] = []
    if missing_snapshots:
        issues.append(f"MISSING_OR_STALE_SNAPSHOT_RECEIPTS:{','.join(missing_snapshots)}")

    if summary_text:
        for hygiene_issue in find_prose_hygiene_issues(summary_text, check_zero_p=True):
            if hygiene_issue not in issues:
                issues.append(hygiene_issue)

    passed = len(missing_snapshots) == 0 and len(issues) == 0
    return {
        "passed": passed,
        "verified_snapshots": verified_snapshots,
        "missing_snapshots": missing_snapshots,
        "issues": issues,
    }


class HarnessToolPipeline:
    """Unified waterfall tool execution pipeline: log call -> repeat pre-guard -> run -> spill -> post-guard -> log result."""

    def __init__(
        self,
        *,
        bindings: Mapping[str, Callable[..., ToolResult]] | None = None,
        call_tool_fn: Callable[..., ToolResult] | None = None,
        repeat_guard: RepeatToolCallGuard | None = None,
        spill_store: ContentAddressedSpillStore | None = None,
        session_log: HarnessSessionLog | None = None,
        max_inline_bytes: int = DEFAULT_MAX_INLINE_BYTES,
    ) -> None:
        if bindings is None and call_tool_fn is None and spill_store is None:
            raise ValueError("pipeline_requires_bindings_or_call_tool_fn")
        self._bindings: dict[str, Callable[..., ToolResult]] = dict(bindings or {})
        self._call_tool_fn: Callable[..., ToolResult] | None = call_tool_fn
        self.repeat_guard: RepeatToolCallGuard = repeat_guard or RepeatToolCallGuard()
        self.spill_store: ContentAddressedSpillStore | None = spill_store
        self.session_log: HarnessSessionLog | None = session_log
        self.max_inline_bytes: int = int(max_inline_bytes)
        self._call_seq: int = 0
        self._active_receipts: list[dict[str, Any]] = []

    @property
    def active_receipts(self) -> list[dict[str, Any]]:
        return deepcopy(self._active_receipts)

    def _resolve_and_invoke(self, tool_name: str, kwargs: dict[str, Any]) -> ToolResult:
        if tool_name in self._bindings:
            return self._bindings[tool_name](**kwargs)
        if tool_name == "read_spill_slice" and self.spill_store is not None:
            return self.spill_store.read_slice(**kwargs)
        if self._call_tool_fn is not None:
            return self._call_tool_fn(tool_name, **kwargs)
        raise ValueError(f"未注册的工具名称：{tool_name}")

    def execute(
        self,
        tool_name: str,
        arguments: Mapping[str, Any] | None = None,
        *,
        tool_call_id: str = "",
    ) -> ToolResult:
        """Run a single tool call through the full pre-guard, execution, spill, enrichment, and session-log waterfall."""
        clean_tool = str(tool_name or "").strip()
        if not clean_tool:
            raise ValueError("empty_tool_name")
        args_dict = deepcopy(dict(arguments or {}))
        self._call_seq += 1
        tc_id = str(tool_call_id or f"tc_{self._call_seq}")

        if self.session_log is not None:
            self.session_log.record_tool_call(
                tool_name=clean_tool,
                arguments=args_dict,
                tool_call_id=tc_id,
            )

        blocked_payload = self.repeat_guard.check_before_execute(clean_tool, args_dict)
        if blocked_payload is not None:
            if self.session_log is not None:
                self.session_log.record_tool_result(
                    tool_name=clean_tool,
                    content=blocked_payload,
                    tool_call_id=tc_id,
                    ok=False,
                    snapshot_id=None,
                )
            return ToolResult(classification="proposed", data=blocked_payload)

        try:
            raw_res = self._resolve_and_invoke(clean_tool, args_dict)
            if not isinstance(raw_res, ToolResult):
                raise TypeError("工具返回值不符合 ToolResult 契约")
            spilled_data = spill_or_clip_observation(
                deepcopy(raw_res.data),
                spill_store=self.spill_store,
                tool_name=clean_tool,
                max_inline_bytes=self.max_inline_bytes,
            )
            ok = spilled_data.get("status") not in ("error", "blocked_repeat")
            enriched_data = self.repeat_guard.enrich_after_execute(
                clean_tool,
                args_dict,
                spilled_data,
                ok=ok,
            )
            if "summary" in enriched_data and isinstance(enriched_data["summary"], str):
                enriched_data["summary"] = sanitize_harness_prose(enriched_data["summary"], 400)

            final_result = ToolResult(
                data=enriched_data,
                artifact_refs=list(raw_res.artifact_refs),
                evidence_refs=list(raw_res.evidence_refs),
                classification=raw_res.classification,
            )
        except Exception as exc:
            clean_err = sanitize_harness_prose(str(exc) or "工具执行异常", 240)
            err_obs: dict[str, Any] = {
                "status": "error",
                "operator": clean_tool,
                "error": clean_err,
                "diagnostics": [f"TOOL_ERROR:{clean_err}"],
                "summary": sanitize_harness_prose(f"步骤 {clean_tool} 未能完成（{clean_err}）", 360),
            }
            enriched_err = self.repeat_guard.enrich_after_execute(
                clean_tool,
                args_dict,
                err_obs,
                ok=False,
            )
            final_result = ToolResult(classification="proposed", data=enriched_err)
            ok = False

        snap_id = str(final_result.data.get("snapshot_id") or "").strip() or None
        snap_ids = list(final_result.data.get("snapshot_ids") or ())
        if ok and (snap_id or snap_ids or final_result.evidence_refs):
            self._active_receipts.append({
                "tool": clean_tool,
                "tool_call_id": tc_id,
                "ok": True,
                "snapshot_id": snap_id or "",
                "snapshot_ids": [str(s) for s in snap_ids if str(s).strip()],
                "evidence_refs": list(final_result.evidence_refs),
            })

        if self.session_log is not None:
            self.session_log.record_tool_result(
                tool_name=clean_tool,
                content=final_result.data,
                tool_call_id=tc_id,
                ok=ok,
                snapshot_id=snap_id,
            )

        return final_result

    def dispatch(
        self,
        tool_name: str,
        arguments: Mapping[str, Any] | None = None,
        *,
        tool_call_id: str = "",
    ) -> ToolResult:
        """Alias for `execute(...)`."""
        return self.execute(tool_name, arguments, tool_call_id=tool_call_id)

    def verify_claims(
        self,
        *,
        claimed_snapshot_ids: Sequence[str],
        summary_text: str = "",
    ) -> dict[str, Any]:
        """Verify claimed snapshot IDs against receipts accumulated in this pipeline run."""
        return verify_turn_claim_receipts(
            claimed_snapshot_ids=claimed_snapshot_ids,
            active_receipts=self._active_receipts,
            summary_text=summary_text,
        )
