"""Local-gateway stdio bridge invoking the authoritative Python Autonomous Research loop."""

from __future__ import annotations

import asyncio
from copy import deepcopy
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from typing import Any

from application.providers import AuthoredProvider, LiveProvider
from application.services.autonomous_research import (
    build_planted_trap_benchmark,
    execute_autonomous_research_core,
)
from application.workflow_data_tools import build_inline_sandbox
from multi_agent.epistemic_graph import EpistemicGraph


_SHORT_CATEGORY_FORBIDDEN_RE = re.compile(r"[\r\n\t。！？!?；;：:，,]")
_SANDBOX_CONTEXT_RE = re.compile(r"(<sandbox-context>\s*)(.*?)(\s*</sandbox-context>)", re.S)
_SAFE_LIVE_VARIABLE_KEYS = ("id", "variable", "text", "type", "purpose", "construct", "min", "max")


def _is_short_clean_category(value: str) -> bool:
    return 1 <= len(value) <= 16 and _SHORT_CATEGORY_FORBIDDEN_RE.search(value) is None


def _is_live_provider(provider: Any, service_config: dict[str, Any] | None) -> bool:
    if isinstance(provider, AuthoredProvider):
        return False
    return isinstance(provider, LiveProvider) or service_config is not None


def _coerce_finite_number(value: Any) -> float | int | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        return value if value == value and value not in (float("inf"), float("-inf")) else None
    if isinstance(value, str):
        s = value.strip()
        if not s:
            return None
        try:
            num = float(s)
        except ValueError:
            return None
        if num != num or num in (float("inf"), float("-inf")):
            return None
        return int(num) if num.is_integer() and "." not in s else num
    return None


def _sanitize_inline_dataset_for_live(
    questions: list[Any],
    rows: list[Any],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Defense-in-depth live-model privacy filter: never leak raw respondent values into choices or rows."""
    clean_rows_in = [r for r in (rows or [])[:2000] if isinstance(r, dict)]
    sanitized_questions: list[dict[str, Any]] = []
    # Per-question action: ("strip", keys) | ("numeric", keys) | ("validated", keys, valid_codes, is_multi) | ("remap", keys, value_map, is_multi)
    col_plans: list[tuple[str, str, tuple[str, ...], Any]] = []

    for raw_q in questions or []:
        if not isinstance(raw_q, dict) or not raw_q.get("id") or not raw_q.get("variable"):
            continue
        q = deepcopy(raw_q)
        qid = str(q["id"])
        qvar = str(q["variable"])
        keys = (qid, qvar) if qvar != qid else (qid,)
        qtype = str(q.get("type") or "text")
        is_validated_dict = q.get("choiceSource") == "questionnaire"

        if qtype == "text":
            q["choices"] = []
            sanitized_questions.append(q)
            col_plans.append(("strip", qid, keys, None))
            continue

        if qtype in ("likert", "number"):
            if not is_validated_dict:
                q["choices"] = []
            sanitized_questions.append(q)
            col_plans.append(("numeric", qid, keys, None))
            continue

        if is_validated_dict:
            raw_choices = q.get("choices") if isinstance(q.get("choices"), list) else []
            validated_choices: list[dict[str, str]] = []
            valid_codes: set[str] = set()
            for ch in raw_choices:
                if isinstance(ch, dict) and ch.get("code") is not None:
                    code = str(ch["code"]).strip()
                    label = str(ch.get("label") if ch.get("label") is not None else code).strip()
                    if code:
                        validated_choices.append({"code": code, "label": label or code})
                        valid_codes.add(code)
            q["choices"] = validated_choices
            sanitized_questions.append(q)
            col_plans.append(("validated", qid, keys, (valid_codes, qtype == "multi")))
            continue

        # Unmatched / inferred categorical column: collect ALL distinct non-empty cell strings first.
        distinct_vals: list[str] = []
        seen_vals: set[str] = set()
        for row in clean_rows_in:
            ans = row.get("answers")
            if not isinstance(ans, dict):
                continue
            cell = ans.get(qid)
            if cell is None and qvar in ans:
                cell = ans.get(qvar)
            if cell is None:
                continue
            items = cell if isinstance(cell, list) else [cell]
            for item in items:
                if item is None or isinstance(item, (dict, list)):
                    continue
                s = str(item).strip()
                if s and s not in seen_vals:
                    seen_vals.add(s)
                    distinct_vals.append(s)

        if not distinct_vals and isinstance(q.get("choices"), list):
            for ch in q["choices"]:
                if isinstance(ch, dict):
                    s = str(ch.get("code") or ch.get("label") or "").strip()
                    if s and s not in seen_vals:
                        seen_vals.add(s)
                        distinct_vals.append(s)

        is_safe_categorical = (
            2 <= len(distinct_vals) <= 10
            and all(_is_short_clean_category(v) for v in distinct_vals)
        )
        if not is_safe_categorical:
            q["type"] = "text"
            q["choices"] = []
            q["choiceSource"] = "inferred"
            sanitized_questions.append(q)
            col_plans.append(("strip", qid, keys, None))
            continue

        value_map = {raw_val: f"cat_{idx + 1}" for idx, raw_val in enumerate(distinct_vals)}
        q["choices"] = [
            {"code": f"cat_{idx + 1}", "label": f"类别{idx + 1}"}
            for idx in range(len(distinct_vals))
        ]
        q["choiceSource"] = "inferred"
        sanitized_questions.append(q)
        col_plans.append(("remap", qid, keys, (value_map, qtype == "multi")))

    sanitized_rows: list[dict[str, Any]] = []
    for row in clean_rows_in:
        raw_ans = row.get("answers") if isinstance(row.get("answers"), dict) else {}
        raw_vis = row.get("visibility") if isinstance(row.get("visibility"), dict) else {}
        next_ans: dict[str, Any] = {}
        next_vis: dict[str, bool] = {str(k): bool(v) for k, v in raw_vis.items()}
        for action_kind, qid, keys, meta in col_plans:
            if action_kind == "strip":
                next_vis[qid] = False
                continue
            val = None
            for k in keys:
                if k in raw_ans and raw_ans[k] is not None:
                    val = raw_ans[k]
                    break
            if action_kind == "numeric":
                next_ans[qid] = _coerce_finite_number(val)
            elif action_kind == "validated":
                valid_codes, is_multi = meta
                if val is None:
                    next_ans[qid] = None
                elif is_multi:
                    seq = val if isinstance(val, list) else [val]
                    cleaned = [str(v).strip() for v in seq if str(v).strip() in valid_codes] if valid_codes else []
                    next_ans[qid] = cleaned
                else:
                    s = str(val).strip()
                    next_ans[qid] = s if (not valid_codes or s in valid_codes) else None
            elif action_kind == "remap":
                value_map, is_multi = meta
                if val is None:
                    next_ans[qid] = None
                elif is_multi:
                    seq = val if isinstance(val, list) else [val]
                    next_ans[qid] = [value_map[str(v).strip()] for v in seq if str(v).strip() in value_map]
                else:
                    s = str(val).strip()
                    next_ans[qid] = value_map.get(s)
        sanitized_rows.append({"answers": next_ans, "visibility": next_vis})

    return sanitized_questions, sanitized_rows


def _redact_sandbox_context_for_live(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Strip unvalidated choice dictionaries from <sandbox-context> before sending to an external live model."""
    redacted: list[dict[str, Any]] = []
    for msg in messages:
        if not isinstance(msg, dict) or not isinstance(msg.get("content"), str):
            redacted.append(msg)
            continue
        content = msg["content"]
        if "<sandbox-context>" not in content:
            redacted.append(msg)
            continue

        def _scrub_block(match: re.Match[str]) -> str:
            prefix, raw_body, suffix = match.group(1), match.group(2), match.group(3)
            try:
                ctx = json.loads(raw_body)
            except Exception:
                return match.group(0)
            if not isinstance(ctx, dict) or not isinstance(ctx.get("variables"), list):
                return match.group(0)
            safe_vars: list[dict[str, Any]] = []
            for var in ctx["variables"]:
                if not isinstance(var, dict):
                    continue
                item = {k: var[k] for k in _SAFE_LIVE_VARIABLE_KEYS if k in var and var[k] is not None}
                raw_choices = var.get("choices") if isinstance(var.get("choices"), list) else []
                if var.get("choiceSource") == "questionnaire" and var.get("type") != "text":
                    item["choices"] = raw_choices
                    item["choiceSource"] = "questionnaire"
                elif raw_choices:
                    item["choiceCount"] = len(raw_choices)
                safe_vars.append(item)
            ctx["variables"] = safe_vars
            return prefix + json.dumps(ctx, ensure_ascii=False, separators=(",", ":")) + suffix

        new_content = _SANDBOX_CONTEXT_RE.sub(_scrub_block, content)
        redacted.append({**msg, "content": new_content})
    return redacted


class _LivePrivacyGuardProvider:
    """Thin proxy ensuring live-model calls never receive unvalidated choice labels in prompt context."""

    def __init__(self, inner: Any):
        self._inner = inner
        if callable(getattr(inner, "agent_step", None)):
            self.agent_step = self._agent_step  # type: ignore[method-assign]
        if callable(getattr(inner, "workflow_step", None)):
            self.workflow_step = self._workflow_step  # type: ignore[method-assign]

    async def _agent_step(
        self,
        config: Any,
        key: str,
        messages: list[dict[str, Any]],
        **kwargs: Any,
    ) -> Any:
        safe_messages = _redact_sandbox_context_for_live(messages)
        return await self._inner.agent_step(config, key, safe_messages, **kwargs)

    async def _workflow_step(
        self,
        config: Any,
        key: str,
        messages: list[dict[str, Any]],
        limit: int = 196608,
    ) -> Any:
        safe_messages = _redact_sandbox_context_for_live(messages)
        return await self._inner.workflow_step(config, key, safe_messages, limit)


def _build_sandbox(
    payload: dict[str, Any],
    checkpoint: dict[str, Any] | None,
    goal: str,
    *,
    redact_for_live: bool = False,
):
    mode = payload.get("datasetMode") or "planted_trap_benchmark"
    inline = payload.get("inlineDataset")
    if mode == "inline_dataset" and isinstance(inline, dict):
        ds_title = str(inline.get("title") or goal)[:150]
        ds_cls = "simulated" if inline.get("classification") == "simulated" else "actual"
        questions = inline.get("questions") or []
        rows = inline.get("rows") or []
        if redact_for_live:
            questions, rows = _sanitize_inline_dataset_for_live(questions, rows)
        sandbox = build_inline_sandbox(
            title=ds_title,
            questions=questions,
            rows=rows,
            classification=ds_cls,
        )
        return mode, ds_title, sandbox

    if mode == "inline_dataset" and isinstance(checkpoint, dict) and isinstance(checkpoint.get("inlineQuestions"), list):
        ds_title = str(checkpoint.get("datasetTitle") or goal)[:150]
        ds_cls = "simulated" if checkpoint.get("datasetClassification") == "simulated" else "actual"
        questions = checkpoint.get("inlineQuestions") or []
        rows = checkpoint.get("inlineRows") or []
        if redact_for_live:
            questions, rows = _sanitize_inline_dataset_for_live(questions, rows)
        sandbox = build_inline_sandbox(
            title=ds_title,
            questions=questions,
            rows=rows,
            classification=ds_cls,
            ref=str(checkpoint.get("datasetRef") or "") or None,
        )
        return mode, ds_title, sandbox

    ds_title, questions, rows = build_planted_trap_benchmark()
    sandbox = build_inline_sandbox(
        title=ds_title,
        questions=questions,
        rows=rows,
        classification="simulated",
        ref="benchmark:planted-4-traps",
    )
    return "planted_trap_benchmark", ds_title, sandbox


_LOCAL_PATH_RE = re.compile(r"(?:[A-Za-z]:[\\/][^\s\"']+)|(?:/(?:Users|home|var|tmp)/[^\s\"']+)")
_CLI_BRACKET_MAP: dict[int, str | None] = {
    0x300C: "“",
    0x300E: "“",
    0x300D: "”",
    0x300F: "”",
    0x3010: None,
    0x3011: None,
}


def _sanitize_cli_error(exc: BaseException) -> str:
    msg = _LOCAL_PATH_RE.sub("本地路径", str(exc or "").strip()).translate(_CLI_BRACKET_MAP)
    msg = re.sub(r"\s{2,}", " ", msg).strip()
    return msg[:240] or "自主探索执行未完成。"


def _live_provider_opted_in() -> bool:
    flag = os.environ.get("EVIX_AUTONOMOUS_LIVE", "").strip().lower()
    if flag in ("1", "true", "yes", "on"):
        return True
    return os.environ.get("EVIX_PROVIDER_MODE", "").strip().lower() == "live"


def _resolve_live_provider_config() -> tuple[dict[str, Any], str] | None:
    model_override = os.environ.get("EVIX_AUTONOMOUS_MODEL", "").strip()
    deepseek_key = os.environ.get("DEEPSEEK_API_KEY", "").strip()
    if deepseek_key:
        base_url = os.environ.get("DEEPSEEK_BASE_URL", "https://api.deepseek.com/v1").strip() or "https://api.deepseek.com/v1"
        model = model_override or os.environ.get("DEEPSEEK_MODEL", "").strip() or "deepseek-chat"
        return ({"provider": "deepseek", "baseUrl": base_url, "model": model, "maxOutputTokens": 4096}, deepseek_key)
    openai_key = os.environ.get("OPENAI_API_KEY", "").strip()
    if openai_key:
        base_url = os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1").strip() or "https://api.openai.com/v1"
        provider_name = "openai" if base_url.rstrip("/") == "https://api.openai.com/v1" else "compatible"
        model = model_override or os.environ.get("OPENAI_MODEL", "").strip() or "gpt-4o-mini"
        return ({"provider": provider_name, "baseUrl": base_url, "model": model, "maxOutputTokens": 4096}, openai_key)
    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if gemini_key:
        model = model_override or os.environ.get("GEMINI_MODEL", "").strip() or "gemini-2.5-flash"
        return ({"provider": "gemini", "baseUrl": "https://generativelanguage.googleapis.com/v1beta", "model": model, "maxOutputTokens": 4096}, gemini_key)
    anthropic_key = os.environ.get("ANTHROPIC_API_KEY", "").strip()
    if anthropic_key:
        model = model_override or os.environ.get("ANTHROPIC_MODEL", "").strip() or "claude-3-5-sonnet-latest"
        return ({"provider": "anthropic", "baseUrl": "https://api.anthropic.com/v1", "model": model, "maxOutputTokens": 4096}, anthropic_key)
    return None


async def _run(payload: dict) -> dict:
    authored_env = os.environ.get("EVIXLOCAL_AUTHORED_DIR", "").strip()
    temp_authored: tempfile.TemporaryDirectory[str] | None = None
    if authored_env:
        authored_root = str(Path(authored_env))
    else:
        temp_authored = tempfile.TemporaryDirectory(prefix="evix_cli_authored_")
        authored_root = temp_authored.name
    # Zero sleep inside stdio interactive bridge unless caller specifies otherwise
    os.environ.setdefault("EVIXLOCAL_AUTHORED_SLEEP", "0")

    service_config: dict[str, Any] | None = None
    decrypted_key = ""
    live_pair = _resolve_live_provider_config() if _live_provider_opted_in() else None
    if live_pair is not None:
        service_config, decrypted_key = live_pair
        provider: AuthoredProvider | LiveProvider = LiveProvider()
    else:
        provider = AuthoredProvider(authored_root)

    try:
        return await _run_with_provider(
            payload,
            provider,
            service_config=service_config,
            decrypted_key=decrypted_key,
        )
    finally:
        if temp_authored is not None:
            temp_authored.cleanup()


async def _run_with_provider(
    payload: dict,
    provider: AuthoredProvider | LiveProvider,
    *,
    service_config: dict[str, Any] | None = None,
    decrypted_key: str = "",
) -> dict:
    stream = payload.get("stream") is True
    action = str(payload.get("action") or "start").strip()
    mode_hint = str(payload.get("datasetMode") or "planted_trap_benchmark").strip()
    default_goal = (
        "县域老年人智慧助餐与防跌倒守护服务采纳机制调研"
        if mode_hint == "planted_trap_benchmark"
        else "调研核心构念与异质性机制自主探索"
    )
    default_geo = "县域" if mode_hint == "planted_trap_benchmark" else "目标调研区域"
    goal = str(payload.get("goal") or default_goal).strip()
    geography = str(payload.get("geography") or default_geo).strip()
    lease_mode = str(payload.get("leaseMode") or "pi_autonomous")
    max_calls = int(payload.get("maxToolCalls") or 24)
    project_id = str(payload.get("projectId") or "local-studio").strip() or "local-studio"

    seq_counter = [0]

    def _emit_ndjson(event_type: str, evt_payload: dict[str, Any]) -> None:
        if not stream:
            return
        seq_counter[0] += 1
        line = json.dumps(
            {"type": "event", "seq": seq_counter[0], "eventType": event_type, "payload": evt_payload},
            ensure_ascii=False,
        )
        sys.stdout.write(line + "\n")
        sys.stdout.flush()

    is_live = _is_live_provider(provider, service_config)

    if action == "resume":
        raw_cp = payload.get("checkpoint")
        checkpoint = deepcopy(raw_cp) if isinstance(raw_cp, dict) else {}
        if isinstance(payload.get("epistemicGraph"), dict):
            graph_in = dict(payload["epistemicGraph"])
            graph_in.pop("completeness", None)
            checkpoint["epistemicGraph"] = graph_in
        if payload.get("usedToolCalls") is not None:
            checkpoint["usedCalls"] = int(payload["usedToolCalls"])

        decision = str(payload.get("decision") or "approve").strip()
        steering_note = str(payload.get("steeringNote") or "").strip()
        mode, ds_title, sandbox = _build_sandbox(payload, checkpoint, goal, redact_for_live=is_live)
        effective_provider: Any = (
            _LivePrivacyGuardProvider(provider) if (is_live and mode == "inline_dataset") else provider
        )

        if decision == "abort":
            _emit_ndjson("cancelled", {"reason": "aborted_at_milestone_gate"})
            graph_dict = checkpoint.get("epistemicGraph") or {"project_id": project_id, "nodes": [], "edges": [], "pivot_log": []}
            comp = EpistemicGraph.from_dict(graph_dict).audit_completeness()
            view = {
                "schemaVersion": 1,
                "runId": str(checkpoint.get("runId") or "local-aborted"),
                "projectId": project_id,
                "status": "cancelled",
                "pendingMilestone": None,
                "reworkRounds": 0,
                "reworkHistory": [],
                "lease": {
                    "leaseId": "local-aborted",
                    "mode": lease_mode,
                    "maxToolCalls": int(checkpoint.get("budgetCap") or max_calls),
                    "usedToolCalls": int(checkpoint.get("usedCalls") or 0),
                    "datasetSha256": sandbox.dataset_sha256,
                    "privacyGuarantee": "aggregate_isa_only_zero_raw_rows_sent_to_llm",
                    "expiresAt": "",
                },
                "datasetSummary": {
                    "title": ds_title,
                    "datasetRef": sandbox.dataset_ref,
                    "datasetMode": mode,
                    "classification": "user_provided" if sandbox.classification == "actual" else "simulated",
                    "rawRowCount": len(sandbox.raw_responses),
                    "cleanedRowCount": len(sandbox.active_rows),
                    "variables": len(sandbox.questions),
                    "sha256": sandbox.dataset_sha256,
                },
                "reasoningTrace": deepcopy(list(checkpoint.get("trace") or [])),
                "epistemicGraph": {**graph_dict, "completeness": comp},
                "motherInsight": {
                    "headline": "本次自主探索已人工终止",
                    "mechanism": "研究主持人在阶段性确认节点选择终止本次探索。",
                    "paradoxDetail": "",
                    "scopeBoundary": "未形成终稿结论。",
                    "supportingSnapshots": [],
                },
                "falsificationReport": {
                    "decision": "cancelled",
                    "summary": "已在阶段性确认节点终止本次运行。",
                    "findings": [],
                    "consistencyChecks": [],
                    "ethicsAndPrivacy": ["分析全程仅输出聚合统计指标，未读取逐行答卷与开放题原文。"],
                },
                "deliverable": sandbox.build_deliverable(),
                "registeredResults": sandbox.export_registered_results(),
            }
            if stream:
                sys.stdout.write(json.dumps({"type": "done", "ok": True, "run": view}, ensure_ascii=False) + "\n")
                sys.stdout.flush()
            return view

        view = await execute_autonomous_research_core(
            project_id=project_id,
            goal=goal,
            geography=geography,
            dataset_mode=mode,
            lease_mode=lease_mode,
            max_tool_calls=max_calls,
            sandbox=sandbox,
            dataset_title=ds_title,
            provider=effective_provider,
            service_config=service_config,
            decrypted_key=decrypted_key,
            run_id=str(checkpoint.get("runId") or "") or None,
            emit_event=_emit_ndjson if stream else None,
            resume_state=checkpoint,
            steering_note=steering_note if decision == "steer" or steering_note else "",
        )
        if stream:
            sys.stdout.write(json.dumps({"type": "done", "ok": True, "run": view}, ensure_ascii=False) + "\n")
            sys.stdout.flush()
        return view

    mode, ds_title, sandbox = _build_sandbox(payload, None, goal, redact_for_live=is_live)
    effective_provider = (
        _LivePrivacyGuardProvider(provider) if (is_live and mode == "inline_dataset") else provider
    )
    view = await execute_autonomous_research_core(
        project_id=project_id,
        goal=goal,
        geography=geography,
        dataset_mode=mode,
        lease_mode=lease_mode,
        max_tool_calls=max_calls,
        sandbox=sandbox,
        dataset_title=ds_title,
        provider=effective_provider,
        service_config=service_config,
        decrypted_key=decrypted_key,
        emit_event=_emit_ndjson if stream else None,
    )
    if stream:
        sys.stdout.write(json.dumps({"type": "done", "ok": True, "run": view}, ensure_ascii=False) + "\n")
        sys.stdout.flush()
    return view


def main() -> int:
    if not _live_provider_opted_in():
        for env_key in ("OPENAI_API_KEY", "DEEPSEEK_API_KEY", "GEMINI_API_KEY", "ANTHROPIC_API_KEY"):
            os.environ.pop(env_key, None)
        os.environ["EVIX_ENABLE_LIVE_SCHOLAR_API"] = "0"

    raw = sys.stdin.read().lstrip("\ufeff")
    payload = json.loads(raw) if raw.strip() else {}
    if payload.get("stream") is True:
        try:
            asyncio.run(_run(payload))
            return 0
        except Exception as exc:
            sys.stdout.write(
                json.dumps({"type": "done", "ok": False, "error": _sanitize_cli_error(exc)}, ensure_ascii=False) + "\n"
            )
            sys.stdout.flush()
            return 1
    try:
        result = asyncio.run(_run(payload))
    except Exception as exc:
        sys.stderr.write(_sanitize_cli_error(exc) + "\n")
        return 1
    sys.stdout.write(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
