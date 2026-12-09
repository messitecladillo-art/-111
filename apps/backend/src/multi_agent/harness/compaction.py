"""Prefix-cache-sacred two-stage context compaction enforcing the Epistemic Stance Rule."""

from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
import json
import re
from typing import Any, Callable, Iterable, Literal, Mapping, Sequence

from multi_agent.harness.session_events import sanitize_harness_prose

PRUNE_MARKER = "\n...[历史长输出已就地精简，关键统计快照与溢出索引已保留]...\n"

EPISTEMIC_STANCE_RULE_ZH = (
    "严禁将未经统计检验核实的猜想、初步怀疑或待验证假说改写为既定实证结论；"
    "所有尚未绑定有效统计快照的主张必须单独列入“待检验工作假说（UNVERIFIED）”栏。"
)

CHECKPOINT_HEADER_TAG = "[上下文阶段检查点]"
CHECKPOINT_BRIDGE_ASSISTANT_TEXT = "已完成前序探索阶段证据归档，现对齐阶段认知检查点并继续推进。"

_OBS_JSON_RE = re.compile(r"^(.*?)<observation-json>\s*(.*?)\s*</observation-json>(.*)$", re.DOTALL)
_WS_RE = re.compile(r"\s+")


@dataclass(frozen=True)
class PrunedToolEntry:
    """Shadow-price ledger record for an in-place pruned historical tool output."""

    message_index: int
    tool_call_id: str
    chars_before: int
    chars_after: int
    shadowed_tokens: int


@dataclass(frozen=True)
class CacheSafeCompactionResult:
    """Outcome of prefix-cache-sacred two-stage working-memory compaction."""

    messages: list[dict[str, Any]]
    pruned_entries: tuple[PrunedToolEntry, ...]
    dropped_middle_count: int
    verified_snapshots: tuple[str, ...]
    verified_claims: tuple[str, ...]
    refuted_or_pivoted: tuple[str, ...]
    unverified_hypotheses: tuple[str, ...]
    active_diagnostics: tuple[str, ...]
    prefix_preserved: bool
    stage_applied: Literal["none", "prune_only", "prune_and_checkpoint"]


def estimate_messages_tokens(messages: Sequence[Mapping[str, Any]]) -> int:
    """Deterministic conservative token estimate (~3 UTF-8 characters per token across CJK/JSON)."""
    total = 0
    for msg in messages:
        serialized = json.dumps(msg, ensure_ascii=False, separators=(",", ":"))
        total += max(1, len(serialized) // 3)
    return total


def _dedupe_ordered(items: Iterable[str]) -> tuple[str, ...]:
    seen: set[str] = set()
    out: list[str] = []
    for raw in items:
        val = _WS_RE.sub(" ", str(raw or "")).strip()
        if val and val not in seen:
            seen.add(val)
            out.append(val)
    return tuple(out)


def _compact_obs_object(obs: Mapping[str, Any]) -> dict[str, Any]:
    keep_keys = (
        "status",
        "operator",
        "snapshot_id",
        "snapshot_ids",
        "verifiedSnapshots",
        "summary",
        "diagnostics",
        "n_effective",
        "spill_uri",
        "spill_total_bytes",
        "spill_recovery_hint",
        "error",
        "action",
        "partial_error",
    )
    compact: dict[str, Any] = {}
    for k in keep_keys:
        if k in obs and obs[k] is not None:
            val = obs[k]
            if k == "summary" and isinstance(val, str) and len(val) > 360:
                compact[k] = val[:359].rstrip() + "…"
            elif k == "diagnostics" and isinstance(val, list):
                compact[k] = list(val[:12])
            else:
                compact[k] = deepcopy(val)
    metrics = obs.get("metrics")
    if isinstance(metrics, list) and metrics:
        compact["metrics_preview"] = deepcopy(metrics[:4])
    elif isinstance(metrics, dict) and metrics:
        compact["metrics_preview"] = deepcopy(dict(list(metrics.items())[:4]))
    compact["pruned"] = True
    compact["prune_note"] = PRUNE_MARKER.strip()
    return compact


def _prune_text_codepoints_impl(
    text: str,
    *,
    threshold_chars: int = 2400,
    head_chars: int = 900,
    tail_chars: int = 700,
) -> str | None:
    if not isinstance(text, str) or threshold_chars < 64:
        return None
    if len(text) <= threshold_chars:
        return None

    obs_match = _OBS_JSON_RE.match(text)
    if obs_match:
        prefix, inner_json, suffix = obs_match.group(1), obs_match.group(2), obs_match.group(3)
        try:
            parsed_pack = json.loads(inner_json)
            if isinstance(parsed_pack, dict) and isinstance(parsed_pack.get("observations"), list):
                slim_obs: list[dict[str, Any]] = []
                for item in parsed_pack["observations"]:
                    if not isinstance(item, Mapping):
                        continue
                    entry: dict[str, Any] = {
                        "tool": item.get("tool"),
                        "status": item.get("status"),
                        "snapshot_id": item.get("snapshot_id"),
                    }
                    if isinstance(item.get("result"), Mapping):
                        entry["result"] = _compact_obs_object(item["result"])
                    elif "error" in item:
                        entry["error"] = item["error"]
                    slim_obs.append(entry)
                rebuilt_inner = json.dumps(
                    {
                        "iteration": parsed_pack.get("iteration"),
                        "observations": slim_obs,
                        "pruned": True,
                    },
                    ensure_ascii=False,
                    separators=(",", ":"),
                )
                candidate = f"{prefix}<observation-json>\n{rebuilt_inner}\n</observation-json>{suffix}"
                if len(candidate) < len(text) and len(candidate) <= threshold_chars:
                    return candidate
        except Exception:
            pass

    stripped = text.lstrip()
    if stripped.startswith("{") and text.rstrip().endswith("}"):
        try:
            parsed_json = json.loads(text)
            if isinstance(parsed_json, dict):
                compact_obj = _compact_obs_object(parsed_json)
                candidate_json = json.dumps(compact_obj, ensure_ascii=False, separators=(",", ":"))
                if len(candidate_json) < len(text) and len(candidate_json) <= threshold_chars:
                    return candidate_json
        except Exception:
            pass

    marker_len = len(PRUNE_MARKER)
    avail = threshold_chars - marker_len
    if avail <= 4:
        fallback = text[: max(1, min(threshold_chars, len(text) - 1))]
        assert len(fallback) < len(text) and len(fallback) <= threshold_chars
        return fallback

    req_head = max(0, int(head_chars))
    req_tail = max(0, int(tail_chars))
    if req_head + req_tail > avail:
        denom = max(1, req_head + req_tail)
        eff_head = max(1, (avail * max(1, req_head)) // denom)
        eff_head = min(eff_head, avail)
        eff_tail = max(0, avail - eff_head)
    else:
        eff_head = req_head
        eff_tail = req_tail

    head_part = text[:eff_head]
    tail_part = text[len(text) - eff_tail :] if eff_tail > 0 else ""
    pruned = head_part + PRUNE_MARKER + tail_part
    if len(pruned) >= len(text):
        return None
    assert len(pruned) < len(text) and len(pruned) <= threshold_chars
    return pruned


def _prune_messages_impl(
    messages: list[dict[str, Any]],
    *,
    protect_head: int = 2,
    protect_tail: int = 8,
    threshold_chars: int = 2400,
    head_chars: int = 900,
    tail_chars: int = 700,
) -> tuple[list[dict[str, Any]], list[PrunedToolEntry]]:
    total = len(messages)
    p_head = max(0, int(protect_head))
    p_tail = max(0, int(protect_tail))
    prune_end = max(p_head, total - p_tail)

    out_messages: list[dict[str, Any]] = []
    pruned_entries: list[PrunedToolEntry] = []

    for idx, msg in enumerate(messages):
        copied = deepcopy(msg)
        if idx < p_head or idx >= prune_end or not isinstance(copied, dict):
            out_messages.append(copied)
            continue

        role = copied.get("role")
        raw_content = copied.get("content")
        is_prunable_tool = role == "tool" and isinstance(raw_content, str)
        is_prunable_obs_user = (
            role == "user"
            and isinstance(raw_content, str)
            and "<observation-json>" in raw_content
        )

        if is_prunable_tool or is_prunable_obs_user:
            assert isinstance(raw_content, str)
            pruned_text = _prune_text_codepoints_impl(
                raw_content,
                threshold_chars=threshold_chars,
                head_chars=head_chars,
                tail_chars=tail_chars,
            )
            if pruned_text is not None:
                c_before = len(raw_content)
                c_after = len(pruned_text)
                shadowed = max(1, (c_before - c_after) // 3)
                tc_id = str(copied.get("tool_call_id") or copied.get("name") or f"msg_{idx}")
                pruned_entries.append(
                    PrunedToolEntry(
                        message_index=idx,
                        tool_call_id=tc_id,
                        chars_before=c_before,
                        chars_after=c_after,
                        shadowed_tokens=shadowed,
                    )
                )
                copied["content"] = pruned_text

        out_messages.append(copied)

    return out_messages, pruned_entries


class _DualPruneTextDescriptor:
    def __get__(self, instance: ToolResultPruner | None, owner: type[ToolResultPruner]) -> Callable[..., str | None]:
        if instance is None:
            return _prune_text_codepoints_impl

        def _bound(
            text: str,
            *,
            threshold_chars: int = instance.threshold_chars,
            head_chars: int = instance.head_chars,
            tail_chars: int = instance.tail_chars,
        ) -> str | None:
            return _prune_text_codepoints_impl(
                text,
                threshold_chars=threshold_chars,
                head_chars=head_chars,
                tail_chars=tail_chars,
            )

        return _bound


class _DualPruneMessagesDescriptor:
    def __get__(
        self,
        instance: ToolResultPruner | None,
        owner: type[ToolResultPruner],
    ) -> Callable[..., tuple[list[dict[str, Any]], list[PrunedToolEntry]]]:
        if instance is None:
            return _prune_messages_impl

        def _bound(
            messages: list[dict[str, Any]],
            *,
            protect_head: int = instance.protect_head,
            protect_tail: int = instance.protect_tail,
            threshold_chars: int = instance.threshold_chars,
            head_chars: int = instance.head_chars,
            tail_chars: int = instance.tail_chars,
        ) -> tuple[list[dict[str, Any]], list[PrunedToolEntry]]:
            return _prune_messages_impl(
                messages,
                protect_head=protect_head,
                protect_tail=protect_tail,
                threshold_chars=threshold_chars,
                head_chars=head_chars,
                tail_chars=tail_chars,
            )

        return _bound


class ToolResultPruner:
    """In-place Unicode-codepoint-safe tool output pruner keeping system+initial-user prefix untouched."""

    def __init__(
        self,
        *,
        threshold_chars: int = 2400,
        head_chars: int = 900,
        tail_chars: int = 700,
        protect_head: int = 2,
        protect_tail: int = 8,
    ) -> None:
        self.threshold_chars = int(threshold_chars)
        self.head_chars = int(head_chars)
        self.tail_chars = int(tail_chars)
        self.protect_head = int(protect_head)
        self.protect_tail = int(protect_tail)

    prune_text_codepoints = _DualPruneTextDescriptor()
    prune_messages = _DualPruneMessagesDescriptor()


def _is_bridge_assistant_message(msg: Mapping[str, Any]) -> bool:
    return (
        msg.get("role") == "assistant"
        and not msg.get("tool_calls")
        and str(msg.get("content") or "").strip() == CHECKPOINT_BRIDGE_ASSISTANT_TEXT
    )


def _is_checkpoint_user_message(msg: Mapping[str, Any]) -> bool:
    return (
        msg.get("role") == "user"
        and str(msg.get("content") or "").lstrip().startswith(CHECKPOINT_HEADER_TAG)
    )


def _parse_prior_checkpoint(
    content: str,
    *,
    verified_snapshots: list[str],
    verified_claims: list[str],
    refuted_or_pivoted: list[str],
    unverified_hypotheses: list[str],
    active_diagnostics: list[str],
) -> int:
    prior_dropped = 0
    current_section = ""
    for raw_line in content.splitlines():
        line = raw_line.strip()
        if not line or line == CHECKPOINT_HEADER_TAG or line.startswith("认识论纪律声明:"):
            continue
        if line.startswith("历史累计归档消息数:"):
            current_section = ""
            num_txt = line.split(":", 1)[1].strip()
            if num_txt.isdigit():
                prior_dropped = int(num_txt)
        elif line.startswith("已核实统计快照:"):
            current_section = ""
            val = line.split(":", 1)[1].strip()
            if val and val != "无":
                verified_snapshots.extend(part.strip() for part in val.split(",") if part.strip())
        elif line.startswith("已实证支持结论:"):
            current_section = "claims"
        elif line.startswith("已证伪或转向记录:"):
            current_section = "pivots"
        elif line.startswith("待检验工作假说（UNVERIFIED）:"):
            current_section = "unverified"
        elif line.startswith("活跃诊断与引导信号:"):
            current_section = "diags"
            val = line.split(":", 1)[1].strip()
            if val and val != "无":
                active_diagnostics.extend(part.strip() for part in val.split(",") if part.strip())
        elif line.startswith("- "):
            item = line[2:].strip()
            if not item or item == "无":
                continue
            if current_section == "claims":
                verified_claims.append(item)
            elif current_section == "pivots":
                refuted_or_pivoted.append(item)
            elif current_section == "unverified":
                unverified_hypotheses.append(item if item.startswith("UNVERIFIED:") else f"UNVERIFIED: {item}")
            elif current_section == "diags":
                active_diagnostics.append(item)
    return prior_dropped


def _extract_obs_epistemic_facts(
    obs: Mapping[str, Any],
    *,
    fallback_tool_name: str,
    verified_snapshots: list[str],
    verified_claims: list[str],
    refuted_or_pivoted: list[str],
    active_diagnostics: list[str],
) -> None:
    status = str(obs.get("status") or "").strip().lower()
    if status in ("error", "blocked_repeat") or ("error" in obs and not obs.get("snapshot_id") and not obs.get("snapshot_ids")):
        for diag in obs.get("diagnostics") or ():
            clean_d = sanitize_harness_prose(diag, 120)
            if clean_d:
                active_diagnostics.append(clean_d)
        return

    found_snaps: list[str] = []
    primary_snap = str(obs.get("snapshot_id") or "").strip()
    if primary_snap:
        found_snaps.append(primary_snap)
    for key in ("snapshot_ids", "verifiedSnapshots"):
        raw_list = obs.get(key)
        if isinstance(raw_list, list):
            for s in raw_list:
                cs = str(s or "").strip()
                if cs and cs not in found_snaps:
                    found_snaps.append(cs)

    verified_snapshots.extend(found_snaps)

    for diag in obs.get("diagnostics") or ():
        clean_d = sanitize_harness_prose(diag, 120)
        if clean_d:
            active_diagnostics.append(clean_d)

    action = str(obs.get("action") or "").strip().lower()
    pivot_note = sanitize_harness_prose(obs.get("pivotTaken") or obs.get("pivot") or "", 220)
    if pivot_note:
        refuted_or_pivoted.append(pivot_note)
    elif action in ("record_pivot", "refute_old", "refute_claim", "refute_node") or status == "refuted":
        summary_p = sanitize_harness_prose(obs.get("summary") or obs.get("label") or "", 220)
        if summary_p:
            refuted_or_pivoted.append(summary_p)
        return

    if found_snaps:
        op_name = str(obs.get("operator") or fallback_tool_name or "统计检验").strip()
        raw_summary = sanitize_harness_prose(obs.get("summary") or f"已完成 {op_name}", 240)
        snap_badge = ", ".join(found_snaps[:4])
        if snap_badge not in raw_summary:
            verified_claims.append(f"{raw_summary}（快照: {snap_badge}）")
        else:
            verified_claims.append(raw_summary)


def _format_checkpoint_message(
    *,
    dropped_count: int,
    verified_snapshots: tuple[str, ...],
    verified_claims: tuple[str, ...],
    refuted_or_pivoted: tuple[str, ...],
    unverified_hypotheses: tuple[str, ...],
    active_diagnostics: tuple[str, ...],
) -> str:
    lines: list[str] = [
        CHECKPOINT_HEADER_TAG,
        f"认识论纪律声明: {EPISTEMIC_STANCE_RULE_ZH}",
        f"历史累计归档消息数: {dropped_count}",
        "已核实统计快照: " + (", ".join(verified_snapshots) if verified_snapshots else "无"),
        "已实证支持结论:",
    ]
    if verified_claims:
        for claim in verified_claims[:16]:
            lines.append(f"- {claim}")
    else:
        lines.append("- 无")

    lines.append("已证伪或转向记录:")
    if refuted_or_pivoted:
        for piv in refuted_or_pivoted[:12]:
            lines.append(f"- {piv}")
    else:
        lines.append("- 无")

    lines.append("待检验工作假说（UNVERIFIED）:")
    if unverified_hypotheses:
        for hyp in unverified_hypotheses[:12]:
            clean_hyp = hyp if hyp.startswith("UNVERIFIED:") else f"UNVERIFIED: {hyp}"
            lines.append(f"- {clean_hyp}")
    else:
        lines.append("- 无")

    lines.append("活跃诊断与引导信号: " + (", ".join(active_diagnostics[:16]) if active_diagnostics else "无"))
    return "\n".join(lines)


def _select_atomic_assistant_tail_start(
    messages: Sequence[Mapping[str, Any]],
    *,
    max_messages: int,
    keep_recent_messages: int,
    max_estimated_tokens: int,
) -> int | None:
    total = len(messages)
    assistant_indices = [
        idx
        for idx in range(3, total)
        if isinstance(messages[idx], Mapping)
        and messages[idx].get("role") == "assistant"
        and not _is_bridge_assistant_message(messages[idx])
    ]
    if not assistant_indices:
        return None

    raw_start = max(3, total - max(1, int(keep_recent_messages)))
    fitting_back = [
        idx
        for idx in assistant_indices
        if idx <= raw_start and (4 + total - idx) <= max_messages
    ]
    if fitting_back:
        chosen = fitting_back[-1]
    else:
        fitting_fwd = [
            idx
            for idx in assistant_indices
            if idx >= raw_start and (4 + total - idx) <= max_messages
        ]
        if fitting_fwd:
            chosen = fitting_fwd[0]
        else:
            chosen = assistant_indices[-1]

    pos = assistant_indices.index(chosen)
    while pos < len(assistant_indices) - 1:
        tail_candidate = messages[assistant_indices[pos] :]
        projected_tokens = estimate_messages_tokens([messages[0], messages[1], *tail_candidate]) + 600
        if (4 + len(tail_candidate)) <= max_messages and projected_tokens <= max_estimated_tokens:
            break
        pos += 1
        chosen = assistant_indices[pos]

    return chosen


def compact_messages_cache_safe(
    messages: list[dict[str, Any]],
    *,
    max_messages: int = 24,
    max_estimated_tokens: int = 28_000,
    keep_recent_messages: int = 8,
    prune_threshold_chars: int = 2400,
) -> CacheSafeCompactionResult:
    """Two-stage prefix-cache-sacred compaction keeping `messages[0]` and `messages[1]` 100% byte-identical."""
    if len(messages) < 3:
        copied = [deepcopy(m) for m in messages]
        prefix_ok = all(copied[i] == messages[i] for i in range(min(2, len(messages))))
        return CacheSafeCompactionResult(
            messages=copied,
            pruned_entries=(),
            dropped_middle_count=0,
            verified_snapshots=(),
            verified_claims=(),
            refuted_or_pivoted=(),
            unverified_hypotheses=(),
            active_diagnostics=(),
            prefix_preserved=prefix_ok,
            stage_applied="none",
        )

    pruned_msgs, pruned_entries = ToolResultPruner.prune_messages(
        messages,
        protect_head=2,
        protect_tail=keep_recent_messages,
        threshold_chars=prune_threshold_chars,
    )

    if len(pruned_msgs) <= max_messages and estimate_messages_tokens(pruned_msgs) <= max_estimated_tokens:
        prefix_ok = pruned_msgs[0] == messages[0] and pruned_msgs[1] == messages[1]
        return CacheSafeCompactionResult(
            messages=pruned_msgs,
            pruned_entries=tuple(pruned_entries),
            dropped_middle_count=0,
            verified_snapshots=(),
            verified_claims=(),
            refuted_or_pivoted=(),
            unverified_hypotheses=(),
            active_diagnostics=(),
            prefix_preserved=prefix_ok,
            stage_applied="prune_only" if pruned_entries else "none",
        )

    tail_start = _select_atomic_assistant_tail_start(
        pruned_msgs,
        max_messages=max_messages,
        keep_recent_messages=keep_recent_messages,
        max_estimated_tokens=max_estimated_tokens,
    )
    if tail_start is None or tail_start < 3:
        prefix_ok = pruned_msgs[0] == messages[0] and pruned_msgs[1] == messages[1]
        return CacheSafeCompactionResult(
            messages=pruned_msgs,
            pruned_entries=tuple(pruned_entries),
            dropped_middle_count=0,
            verified_snapshots=(),
            verified_claims=(),
            refuted_or_pivoted=(),
            unverified_hypotheses=(),
            active_diagnostics=(),
            prefix_preserved=prefix_ok,
            stage_applied="prune_only" if pruned_entries else "none",
        )

    dropped_raw = messages[2:tail_start]
    tail_msgs = [deepcopy(m) for m in pruned_msgs[tail_start:]]

    verified_snapshots_list: list[str] = []
    verified_claims_list: list[str] = []
    refuted_list: list[str] = []
    unverified_list: list[str] = []
    diagnostics_list: list[str] = []
    prior_dropped_total = 0
    new_dropped_count = 0

    # Pass 1: collect prior checkpoints and verified tool/observation receipts first
    for msg in dropped_raw:
        if not isinstance(msg, Mapping):
            continue
        if _is_bridge_assistant_message(msg):
            continue
        if _is_checkpoint_user_message(msg):
            prior_dropped_total += _parse_prior_checkpoint(
                str(msg.get("content") or ""),
                verified_snapshots=verified_snapshots_list,
                verified_claims=verified_claims_list,
                refuted_or_pivoted=refuted_list,
                unverified_hypotheses=unverified_list,
                active_diagnostics=diagnostics_list,
            )
            continue

        new_dropped_count += 1
        role = msg.get("role")
        if role == "tool":
            tname = str(msg.get("name") or "")
            raw_c = msg.get("content")
            if isinstance(raw_c, str):
                try:
                    parsed_obs = json.loads(raw_c)
                    if isinstance(parsed_obs, Mapping):
                        _extract_obs_epistemic_facts(
                            parsed_obs,
                            fallback_tool_name=tname,
                            verified_snapshots=verified_snapshots_list,
                            verified_claims=verified_claims_list,
                            refuted_or_pivoted=refuted_list,
                            active_diagnostics=diagnostics_list,
                        )
                except Exception:
                    pass
        elif role == "user":
            content = str(msg.get("content") or "")
            obs_match = _OBS_JSON_RE.match(content)
            if obs_match:
                try:
                    obs_pack = json.loads(obs_match.group(2))
                    if isinstance(obs_pack, Mapping):
                        for item in obs_pack.get("observations") or ():
                            if not isinstance(item, Mapping):
                                continue
                            t_nm = str(item.get("tool") or "")
                            if item.get("status") == "ok" and isinstance(item.get("result"), Mapping):
                                _extract_obs_epistemic_facts(
                                    item["result"],
                                    fallback_tool_name=t_nm,
                                    verified_snapshots=verified_snapshots_list,
                                    verified_claims=verified_claims_list,
                                    refuted_or_pivoted=refuted_list,
                                    active_diagnostics=diagnostics_list,
                                )
                except Exception:
                    pass

    known_valid_snaps = set(verified_snapshots_list)

    # Pass 2: classify assistant claims/tool_calls & user steering under EPISTEMIC_STANCE_RULE_ZH
    for msg in dropped_raw:
        if not isinstance(msg, Mapping) or _is_bridge_assistant_message(msg) or _is_checkpoint_user_message(msg):
            continue
        role = msg.get("role")
        if role == "assistant":
            tcs: list[Mapping[str, Any]] = [
                tc for tc in (msg.get("tool_calls") or ()) if isinstance(tc, Mapping)
            ]
            raw_c = msg.get("content")
            thought_texts: list[str] = []
            if isinstance(msg.get("reasoning"), str) and msg["reasoning"].strip():
                thought_texts.append(msg["reasoning"].strip())

            if isinstance(raw_c, str) and raw_c.strip():
                stripped_c = raw_c.strip()
                if stripped_c.startswith("{") and stripped_c.endswith("}"):
                    try:
                        parsed_a = json.loads(stripped_c)
                        if isinstance(parsed_a, Mapping):
                            if isinstance(parsed_a.get("thought"), str) and parsed_a["thought"].strip():
                                thought_texts.append(parsed_a["thought"].strip())
                            for tc in parsed_a.get("tool_calls") or ():
                                if isinstance(tc, Mapping):
                                    tcs.append(tc)
                        else:
                            thought_texts.append(stripped_c)
                    except Exception:
                        thought_texts.append(stripped_c)
                else:
                    thought_texts.append(stripped_c)

            for tc in tcs:
                tc_name = str(tc.get("name") or "").strip()
                raw_args = tc.get("arguments") if "arguments" in tc else tc.get("args")
                if isinstance(raw_args, str):
                    try:
                        raw_args = json.loads(raw_args)
                    except Exception:
                        raw_args = {}
                args = raw_args if isinstance(raw_args, Mapping) else {}
                action = str(args.get("action") or "").strip().lower()

                if tc_name in ("record_pivot", "refute_old") or action in (
                    "record_pivot",
                    "refute_old",
                    "refute_claim",
                    "refute_node",
                ) or args.get("refute_old"):
                    piv_label = sanitize_harness_prose(
                        args.get("label")
                        or args.get("pivot_note")
                        or args.get("reason")
                        or args.get("summary")
                        or args.get("node_id")
                        or "",
                        200,
                    )
                    if piv_label:
                        refuted_list.append(f"研究转向: {piv_label}")
                elif tc_name in ("mutate_epistemic_graph", "upsert_node") or action in (
                    "upsert_node",
                    "add_hypothesis",
                    "propose_hypothesis",
                ):
                    ev_snap = str(
                        args.get("evidence_snapshot_id") or args.get("snapshot_id") or ""
                    ).strip()
                    node_label = sanitize_harness_prose(
                        args.get("label")
                        or args.get("claim")
                        or args.get("hypothesis")
                        or args.get("summary")
                        or args.get("node_id")
                        or "",
                        200,
                    )
                    if ev_snap and ev_snap in known_valid_snaps:
                        if node_label:
                            verified_claims_list.append(f"{node_label}（快照: {ev_snap}）")
                    elif node_label:
                        unverified_list.append(
                            node_label if node_label.startswith("UNVERIFIED:") else f"UNVERIFIED: {node_label}"
                        )

            for t_txt in thought_texts:
                clean_thought = sanitize_harness_prose(t_txt, 200)
                if not clean_thought:
                    continue
                cited_known = [sid for sid in known_valid_snaps if sid in t_txt]
                if cited_known:
                    verified_claims_list.append(f"{clean_thought}（快照: {', '.join(cited_known[:3])}）")
                else:
                    unverified_list.append(
                        clean_thought
                        if clean_thought.startswith("UNVERIFIED:")
                        else f"UNVERIFIED: {clean_thought}"
                    )
        elif role == "user":
            content = str(msg.get("content") or "")
            if _OBS_JSON_RE.match(content):
                continue
            clean_u = sanitize_harness_prose(content, 200)
            if not clean_u:
                continue
            if any(tok in content for tok in ("转向", "证伪", "纠偏", "复核", "revise")):
                refuted_list.append(f"审阅转向指令: {clean_u}")
            else:
                diagnostics_list.append(f"USER_STEERING:{clean_u}")

    total_dropped = prior_dropped_total + new_dropped_count
    dedup_snaps = _dedupe_ordered(verified_snapshots_list)
    dedup_claims = _dedupe_ordered(verified_claims_list)
    dedup_refuted = _dedupe_ordered(refuted_list)
    dedup_unverified = _dedupe_ordered(unverified_list)
    dedup_diags = _dedupe_ordered(diagnostics_list)

    checkpoint_text = _format_checkpoint_message(
        dropped_count=total_dropped,
        verified_snapshots=dedup_snaps,
        verified_claims=dedup_claims,
        refuted_or_pivoted=dedup_refuted,
        unverified_hypotheses=dedup_unverified,
        active_diagnostics=dedup_diags,
    )

    bridge_assistant: dict[str, Any] = {
        "role": "assistant",
        "content": CHECKPOINT_BRIDGE_ASSISTANT_TEXT,
    }
    bridge_user: dict[str, Any] = {
        "role": "user",
        "content": checkpoint_text,
    }

    compacted_messages = [
        deepcopy(messages[0]),
        deepcopy(messages[1]),
        bridge_assistant,
        bridge_user,
        *tail_msgs,
    ]
    prefix_ok = compacted_messages[0] == messages[0] and compacted_messages[1] == messages[1]
    assert prefix_ok, "sacred_prefix_cache_invariant_violated"
    assert compacted_messages[4].get("role") == "assistant", "tail_must_start_at_assistant_boundary"

    return CacheSafeCompactionResult(
        messages=compacted_messages,
        pruned_entries=tuple(pruned_entries),
        dropped_middle_count=total_dropped,
        verified_snapshots=dedup_snaps,
        verified_claims=dedup_claims,
        refuted_or_pivoted=dedup_refuted,
        unverified_hypotheses=dedup_unverified,
        active_diagnostics=dedup_diags,
        prefix_preserved=prefix_ok,
        stage_applied="prune_and_checkpoint",
    )
