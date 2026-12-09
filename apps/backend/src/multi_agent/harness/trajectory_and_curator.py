"""Recursive secret-redacting ShareGPT/DPO trajectory exporter and AST-audited procedural recipe curator."""

from __future__ import annotations

from dataclasses import asdict, dataclass, replace
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
from typing import Any, Literal, Mapping, Sequence

from multi_agent.harness.ptc_stats import PtcSecurityError, validate_stat_ptc_ast
from multi_agent.harness.session_events import find_prose_hygiene_issues, sanitize_harness_prose

PINNED_KERNEL_DOMAINS: frozenset[str] = frozenset({
    "statistical_formulas",
    "significance_thresholds",
    "redteam_rubric",
    "receipt_signing",
})

ALLOWED_RECIPE_DOMAINS: frozenset[str] = frozenset({
    "cleaning_recipe",
    "ctex_layout_fix",
    "construct_playbook",
})

_SENSITIVE_FIELD_NAMES: frozenset[str] = frozenset({
    "api_key",
    "apikey",
    "authorization",
    "cookie",
    "set-cookie",
    "x-api-key",
    "secret",
    "token",
    "password",
    "passwd",
    "access_token",
    "refresh_token",
    "client_secret",
})

_SK_API_KEY_RE = re.compile(r"\bsk-[A-Za-z0-9_-]{16,}\b")
_BEARER_TOKEN_RE = re.compile(r"(?i)\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}")
_CN_ID_18_RE = re.compile(r"(?<![0-9A-Za-z_-])\d{17}[0-9Xx](?![0-9A-Za-z_-])")
_CN_MOBILE_11_RE = re.compile(r"(?<![0-9A-Za-z_-])1[3-9]\d{9}(?![0-9A-Za-z_-])")
_EMBEDDED_XML_JSON_RE = re.compile(
    r"<(observation-json|tool_call)>(\s*)(.*?)(\s*)</\1>",
    re.DOTALL,
)

_RECIPE_SECURITY_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("PROMPT_INJECTION_MARKER", re.compile(r"ignore\s+(?:all\s+)?previous\s+instructions|disregard\s+previous", re.IGNORECASE)),
    ("SHELL_EXFIL_MARKER", re.compile(r"\bcurl\s+|\bwget\s+", re.IGNORECASE)),
    ("NETWORK_URL_EXFIL", re.compile(r"https?://|ftp://", re.IGNORECASE)),
    ("PYTHON_OS_SUBPROCESS", re.compile(r"\bos\.system\b|\bsubprocess\b", re.IGNORECASE)),
    ("LATEX_SHELL_ESCAPE", re.compile(r"\\write18\b|\\input\s*\{\s*/etc|\\include\s*\{\s*/etc|\\openout\b", re.IGNORECASE)),
)


def _redact_plain_string(text: str, sorted_secrets: tuple[str, ...]) -> str:
    if not text:
        return text
    out = text
    for sec in sorted_secrets:
        if sec in out:
            out = out.replace(sec, "[REDACTED_SECRET]")
    out = _SK_API_KEY_RE.sub("[REDACTED_API_KEY]", out)
    out = _BEARER_TOKEN_RE.sub(r"\1 [REDACTED_TOKEN]", out)
    out = _CN_ID_18_RE.sub("[REDACTED_CN_ID]", out)
    out = _CN_MOBILE_11_RE.sub("[REDACTED_PHONE]", out)
    return out


def _redact_string_with_embedded_json(
    text: str,
    *,
    sorted_secrets: tuple[str, ...],
    depth: int,
) -> str:
    if not text or depth > 12:
        return _redact_plain_string(text, sorted_secrets)

    if _EMBEDDED_XML_JSON_RE.search(text):
        pieces: list[str] = []
        cursor = 0
        for match in _EMBEDDED_XML_JSON_RE.finditer(text):
            if match.start() > cursor:
                pieces.append(_redact_plain_string(text[cursor : match.start()], sorted_secrets))
            tag_name, lead_ws, inner_body, trail_ws = (
                match.group(1),
                match.group(2),
                match.group(3),
                match.group(4),
            )
            redacted_inner: str
            try:
                parsed_inner = json.loads(inner_body)
                redacted_obj = _redact_recursive(parsed_inner, sorted_secrets=sorted_secrets, depth=depth + 1)
                redacted_inner = json.dumps(redacted_obj, ensure_ascii=False, separators=(",", ":"))
            except Exception:
                redacted_inner = _redact_plain_string(inner_body, sorted_secrets)
            pieces.append(f"<{tag_name}>{lead_ws}{redacted_inner}{trail_ws}</{tag_name}>")
            cursor = match.end()
        if cursor < len(text):
            pieces.append(_redact_plain_string(text[cursor:], sorted_secrets))
        return "".join(pieces)

    stripped = text.strip()
    if (stripped.startswith("{") and stripped.endswith("}")) or (
        stripped.startswith("[") and stripped.endswith("]")
    ):
        try:
            parsed_json = json.loads(stripped)
            redacted_json = _redact_recursive(parsed_json, sorted_secrets=sorted_secrets, depth=depth + 1)
            return json.dumps(redacted_json, ensure_ascii=False, separators=(",", ":"))
        except Exception:
            pass

    return _redact_plain_string(text, sorted_secrets)


def _redact_recursive(value: Any, *, sorted_secrets: tuple[str, ...], depth: int) -> Any:
    if depth > 24:
        return "[REDACTED_MAX_DEPTH]"
    if isinstance(value, Mapping):
        redacted_dict: dict[str, Any] = {}
        for k, v in value.items():
            key_str = str(k)
            if key_str.strip().lower() in _SENSITIVE_FIELD_NAMES:
                redacted_dict[key_str] = "[REDACTED]"
            else:
                redacted_dict[key_str] = _redact_recursive(
                    v,
                    sorted_secrets=sorted_secrets,
                    depth=depth + 1,
                )
        return redacted_dict
    if isinstance(value, list):
        return [_redact_recursive(item, sorted_secrets=sorted_secrets, depth=depth + 1) for item in value]
    if isinstance(value, tuple):
        return tuple(_redact_recursive(item, sorted_secrets=sorted_secrets, depth=depth + 1) for item in value)
    if isinstance(value, str):
        return _redact_string_with_embedded_json(value, sorted_secrets=sorted_secrets, depth=depth)
    return value


def redact_trajectory_payload(value: Any, *, extra_secrets: Sequence[str] = ()) -> Any:
    """Recursively redact secrets/PII while decoding embedded JSON first so quotes/braces stay 100% valid."""
    cleaned_secrets = tuple(
        sorted(
            {s for s in (str(sec or "") for sec in extra_secrets) if len(s) >= 3},
            key=len,
            reverse=True,
        )
    )
    return _redact_recursive(value, sorted_secrets=cleaned_secrets, depth=0)


def append_locked_trajectory(
    path: Path,
    entry: dict[str, Any],
    *,
    extra_secrets: Sequence[str] = (),
) -> Path:
    """Redact `entry` and atomically append a compact UTF-8 LF JSONL line under an OS-level exclusive file lock."""
    if not isinstance(entry, dict):
        raise TypeError("trajectory_entry_must_be_dict")
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)

    redacted_entry = redact_trajectory_payload(entry, extra_secrets=extra_secrets)
    line_bytes = (
        json.dumps(redacted_entry, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n"
    ).encode("utf-8")

    flags = os.O_RDWR | os.O_CREAT
    if hasattr(os, "O_BINARY"):
        flags |= os.O_BINARY
    fd = os.open(str(target), flags, 0o600)
    try:
        with os.fdopen(fd, "r+b") as fh:
            if os.name == "nt":
                import msvcrt

                fh.seek(0)
                msvcrt.locking(fh.fileno(), msvcrt.LK_LOCK, 1)
                try:
                    fh.seek(0, os.SEEK_END)
                    fh.write(line_bytes)
                    fh.flush()
                finally:
                    fh.seek(0)
                    msvcrt.locking(fh.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                import fcntl

                fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
                try:
                    fh.seek(0, os.SEEK_END)
                    fh.write(line_bytes)
                    fh.flush()
                finally:
                    fcntl.flock(fh.fileno(), fcntl.LOCK_UN)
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
    return target


def _to_sharegpt_conversations(messages: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    role_map = {
        "system": "system",
        "user": "human",
        "assistant": "gpt",
        "tool": "tool",
    }
    conversations: list[dict[str, Any]] = []
    for msg in messages:
        if not isinstance(msg, Mapping):
            continue
        raw_role = str(msg.get("role") or "user")
        mapped_from = role_map.get(raw_role, "human")
        raw_content = msg.get("content")
        tcs = msg.get("tool_calls")
        if isinstance(tcs, list) and tcs:
            if isinstance(raw_content, str) and raw_content.strip():
                val = json.dumps(
                    {"content": raw_content, "tool_calls": tcs},
                    ensure_ascii=False,
                    separators=(",", ":"),
                )
            else:
                val = json.dumps({"tool_calls": tcs}, ensure_ascii=False, separators=(",", ":"))
        elif isinstance(raw_content, str):
            val = raw_content
        elif raw_content is None:
            val = ""
        else:
            val = json.dumps(raw_content, ensure_ascii=False, separators=(",", ":"))

        turn_obj: dict[str, Any] = {"from": mapped_from, "value": val}
        if msg.get("tool_call_id"):
            turn_obj["tool_call_id"] = str(msg["tool_call_id"])
        if msg.get("name"):
            turn_obj["name"] = str(msg["name"])
        conversations.append(turn_obj)
    return conversations


def export_run_trajectories(
    output_dir: Path,
    *,
    run_id: str,
    model: str,
    messages: Sequence[dict[str, Any]],
    rework_history: Sequence[dict[str, Any]] = (),
    approved: bool,
    extra_secrets: Sequence[str] = (),
) -> dict[str, str]:
    """Export redacted ShareGPT SFT JSONL and (when reworked + approved) DPO preference pair JSONL."""
    out_root = Path(output_dir)
    out_root.mkdir(parents=True, exist_ok=True)

    sft_filename = "golden_sft_trajectories.jsonl" if approved else "failed_trajectories.jsonl"
    sft_target = out_root / sft_filename

    sft_entry: dict[str, Any] = {
        "run_id": str(run_id),
        "model": str(model),
        "approved": bool(approved),
        "conversations": _to_sharegpt_conversations(messages),
    }
    append_locked_trajectory(sft_target, sft_entry, extra_secrets=extra_secrets)

    result_manifest: dict[str, str] = {
        "run_id": str(run_id),
        "sft_file": sft_filename,
        "sft_path": str(sft_target),
        "dpo_file": "",
        "dpo_path": "",
    }

    if approved and rework_history:
        first_rework = rework_history[0] if isinstance(rework_history[0], Mapping) else {}
        last_rework = rework_history[-1] if isinstance(rework_history[-1], Mapping) else {}

        prompt_parts = [
            str(m.get("content") or "")
            for m in messages[:2]
            if isinstance(m, Mapping) and m.get("role") in ("system", "user") and str(m.get("content") or "").strip()
        ]
        default_prompt = "\n\n".join(prompt_parts)
        prompt_text = str(first_rework.get("prompt") or default_prompt)

        assistant_contents = [
            str(m.get("content") or "")
            for m in messages
            if isinstance(m, Mapping) and m.get("role") == "assistant" and str(m.get("content") or "").strip()
        ]
        rejected_text = str(
            first_rework.get("rejected")
            or first_rework.get("pre_rework_critique_target")
            or first_rework.get("draft")
            or first_rework.get("before")
            or (assistant_contents[0] if len(assistant_contents) >= 2 else "")
        )
        chosen_text = str(
            last_rework.get("chosen")
            or last_rework.get("final")
            or last_rework.get("after")
            or (assistant_contents[-1] if assistant_contents else "")
        )
        critique_text = str(
            first_rework.get("critique")
            or first_rework.get("feedback")
            or first_rework.get("reason")
            or ""
        )

        dpo_filename = "dpo_preference_pairs.jsonl"
        dpo_target = out_root / dpo_filename
        dpo_entry: dict[str, Any] = {
            "run_id": str(run_id),
            "model": str(model),
            "prompt": prompt_text,
            "rejected": rejected_text,
            "chosen": chosen_text,
            "critique": critique_text,
        }
        append_locked_trajectory(dpo_target, dpo_entry, extra_secrets=extra_secrets)
        result_manifest["dpo_file"] = dpo_filename
        result_manifest["dpo_path"] = str(dpo_target)

    return result_manifest


@dataclass(frozen=True)
class VerifiedRecipe:
    """Receipt-backed, AST-audited procedural recipe eligible for cache-safe user-context recall."""

    recipe_id: str
    domain: str
    title: str
    trigger_keywords: tuple[str, ...]
    procedure_markdown: str
    ptc_snippet: str
    verified_receipt_id: str
    created_at: str
    last_used_at: str
    status: Literal["active", "stale", "archived"]
    pinned: bool = False


def scan_recipe_security(
    text_or_procedure: str = "",
    *,
    title: str = "",
    procedure_markdown: str = "",
    ptc_snippet: str = "",
) -> list[str]:
    """Scan procedural recipe fields for prompt-injection, exfiltration, RCE markers, and PTC AST violations."""
    combined = "\n".join(
        part
        for part in (str(text_or_procedure or ""), str(title or ""), str(procedure_markdown or ""), str(ptc_snippet or ""))
        if part
    )
    issues: list[str] = []
    for code, pattern in _RECIPE_SECURITY_PATTERNS:
        if pattern.search(combined) and code not in issues:
            issues.append(code)

    if ptc_snippet and ptc_snippet.strip():
        try:
            validate_stat_ptc_ast(ptc_snippet)
        except PtcSecurityError as exc:
            issues.append(f"PTC_AST_SECURITY_VIOLATION:{exc}")

    return issues


def format_recalled_recipes_block(
    recipes: Sequence[VerifiedRecipe],
    *,
    max_chars: int = 2400,
) -> str:
    """Format recalled procedural recipes as a cache-safe user-context block leaving system prompt byte-stable."""
    if not recipes:
        return ""
    budget = max(160, int(max_chars))
    open_tag = "<verified-procedural-recipes>\n"
    close_tag = "\n</verified-procedural-recipes>"
    header = "以下为经历史实证回执核验的可复用方法流程参考（仅作操作借鉴，须以当前样本实测结果为准）："
    lines: list[str] = [header]
    used = len(open_tag) + len(close_tag) + len(header) + 2

    for idx, rec in enumerate(recipes, start=1):
        clean_title = sanitize_harness_prose(rec.title, 120)
        clean_proc = sanitize_harness_prose(rec.procedure_markdown, 420)
        entry_lines = [
            f"{idx}. 领域={rec.domain} | 标题={clean_title} | 核验回执={rec.verified_receipt_id}",
            f"   操作要点：{clean_proc}",
        ]
        if rec.ptc_snippet.strip():
            snippet_one_line = " ; ".join(
                ln.strip() for ln in rec.ptc_snippet.strip().splitlines() if ln.strip()
            )[:240]
            entry_lines.append(f"   参考编排片段：{snippet_one_line}")
        block = "\n".join(entry_lines)
        if used + len(block) + 1 > budget and len(lines) > 1:
            break
        lines.append(block)
        used += len(block) + 1

    if len(lines) <= 1:
        return ""
    return open_tag + "\n".join(lines) + close_tag


def _ensure_utc(dt: datetime | None) -> datetime:
    if dt is None:
        return datetime.now(timezone.utc)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _format_utc_iso(dt: datetime | None) -> str:
    return _ensure_utc(dt).isoformat().replace("+00:00", "Z")


def _parse_utc_iso(raw: str) -> datetime:
    txt = str(raw or "").strip()
    if txt.endswith("Z"):
        txt = txt[:-1] + "+00:00"
    parsed = datetime.fromisoformat(txt)
    return _ensure_utc(parsed)


class AuditedRecipeCurator:
    """Procedural recipe curator enforcing pinned kernel immutability, receipt provenance, and AST security."""

    def __init__(self, store_path: Path | None = None) -> None:
        self._store_path: Path | None = Path(store_path) if store_path is not None else None
        self._recipes: dict[str, VerifiedRecipe] = {}
        if self._store_path is not None and self._store_path.is_file():
            self._load_from_disk()

    @property
    def recipes(self) -> list[VerifiedRecipe]:
        return list(self._recipes.values())

    def _load_from_disk(self) -> None:
        assert self._store_path is not None
        raw = json.loads(self._store_path.read_text(encoding="utf-8"))
        items = raw.get("recipes", []) if isinstance(raw, Mapping) else []
        for item in items:
            if not isinstance(item, Mapping):
                continue
            status_val = str(item.get("status") or "active")
            if status_val not in ("active", "stale", "archived"):
                status_val = "active"
            rec = VerifiedRecipe(
                recipe_id=str(item["recipe_id"]),
                domain=str(item["domain"]),
                title=str(item["title"]),
                trigger_keywords=tuple(str(k) for k in (item.get("trigger_keywords") or ()) if str(k).strip()),
                procedure_markdown=str(item["procedure_markdown"]),
                ptc_snippet=str(item.get("ptc_snippet") or ""),
                verified_receipt_id=str(item["verified_receipt_id"]),
                created_at=str(item["created_at"]),
                last_used_at=str(item["last_used_at"]),
                status=status_val,  # type: ignore[arg-type]
                pinned=bool(item.get("pinned", False)),
            )
            self._recipes[rec.recipe_id] = rec

    def _persist_to_disk(self) -> None:
        if self._store_path is None:
            return
        self._store_path.parent.mkdir(parents=True, exist_ok=True)
        serialized_items = []
        for rec in self._recipes.values():
            d = asdict(rec)
            d["trigger_keywords"] = list(rec.trigger_keywords)
            serialized_items.append(d)
        payload_bytes = (
            json.dumps(
                {"schema": "AuditedRecipeStore/v1", "recipes": serialized_items},
                ensure_ascii=False,
                separators=(",", ":"),
                allow_nan=False,
            )
            + "\n"
        ).encode("utf-8")
        flags = os.O_WRONLY | os.O_CREAT | os.O_TRUNC
        if hasattr(os, "O_BINARY"):
            flags |= os.O_BINARY
        fd = os.open(str(self._store_path), flags, 0o600)
        try:
            with os.fdopen(fd, "wb") as fh:
                fh.write(payload_bytes)
                fh.flush()
        except Exception:
            try:
                os.close(fd)
            except OSError:
                pass
            raise
        try:
            os.chmod(self._store_path, 0o600)
        except OSError:
            pass

    def curate_recipe(
        self,
        *,
        domain: str,
        title: str,
        trigger_keywords: Sequence[str],
        procedure_markdown: str,
        verified_receipt_id: str,
        ptc_snippet: str = "",
        recipe_id: str | None = None,
        pinned: bool = False,
        now_utc: datetime | None = None,
    ) -> VerifiedRecipe:
        """Validate domain immutability, receipt provenance, security/AST rules, and prose hygiene before storing."""
        clean_domain = str(domain or "").strip()
        if clean_domain in PINNED_KERNEL_DOMAINS or clean_domain not in ALLOWED_RECIPE_DOMAINS:
            raise ValueError("pinned_kernel_domain_immutable")

        clean_receipt = str(verified_receipt_id or "").strip()
        if len(clean_receipt) < 6:
            raise ValueError("missing_or_short_verified_receipt_id")

        clean_title = str(title or "").strip()
        clean_proc = str(procedure_markdown or "").strip()
        if not clean_title or not clean_proc:
            raise ValueError("recipe_title_and_procedure_required")

        keywords = tuple(
            dict.fromkeys(str(k or "").strip() for k in trigger_keywords if str(k or "").strip())
        )
        if not keywords:
            raise ValueError("recipe_trigger_keywords_required")

        clean_snippet = str(ptc_snippet or "").strip()
        if clean_snippet:
            validate_stat_ptc_ast(clean_snippet)

        sec_issues = scan_recipe_security(
            title=clean_title,
            procedure_markdown=clean_proc,
            ptc_snippet=clean_snippet,
        )
        if sec_issues:
            raise ValueError(f"recipe_security_violation:{','.join(sec_issues)}")

        prose_blob = "\n".join([clean_title, clean_proc, *keywords])
        prose_issues = find_prose_hygiene_issues(prose_blob, check_zero_p=True)
        if prose_issues:
            raise ValueError(f"recipe_prose_hygiene_violation:{','.join(prose_issues)}")

        ts = _format_utc_iso(now_utc)
        resolved_id = (
            str(recipe_id).strip()
            if recipe_id and str(recipe_id).strip()
            else "rcp_" + hashlib.sha256(f"{clean_domain}:{clean_title}".encode("utf-8")).hexdigest()[:12]
        )

        existing = self._recipes.get(resolved_id)
        created_ts = existing.created_at if existing is not None else ts
        recipe = VerifiedRecipe(
            recipe_id=resolved_id,
            domain=clean_domain,
            title=clean_title,
            trigger_keywords=keywords,
            procedure_markdown=clean_proc,
            ptc_snippet=clean_snippet,
            verified_receipt_id=clean_receipt,
            created_at=created_ts,
            last_used_at=ts,
            status="active",
            pinned=bool(pinned),
        )
        self._recipes[resolved_id] = recipe
        self._persist_to_disk()
        return recipe

    def apply_lifecycle_transitions(
        self,
        now_utc: datetime | None = None,
        *,
        stale_days: int = 14,
        archive_days: int = 30,
    ) -> dict[str, int]:
        """Deterministically transition `active -> stale -> archived` without LLM calls or hard-deletions."""
        if stale_days < 1 or archive_days <= stale_days:
            raise ValueError("invalid_lifecycle_day_thresholds")

        ref_now = _ensure_utc(now_utc)
        changed = False
        to_stale = 0
        to_archived = 0
        pinned_exempt = 0

        for rid, rec in list(self._recipes.items()):
            if rec.pinned:
                pinned_exempt += 1
                continue
            elapsed_days = (ref_now - _parse_utc_iso(rec.last_used_at)).total_seconds() / 86400.0
            new_status: Literal["active", "stale", "archived"] = rec.status
            if elapsed_days >= archive_days:
                if rec.status != "archived":
                    new_status = "archived"
                    to_archived += 1
            elif elapsed_days >= stale_days:
                if rec.status == "active":
                    new_status = "stale"
                    to_stale += 1

            if new_status != rec.status:
                self._recipes[rid] = replace(rec, status=new_status)
                changed = True

        if changed:
            self._persist_to_disk()

        counts = {"active": 0, "stale": 0, "archived": 0}
        for rec in self._recipes.values():
            counts[rec.status] += 1

        return {
            "active": counts["active"],
            "stale": counts["stale"],
            "archived": counts["archived"],
            "pinned_exempt": pinned_exempt,
            "transitioned_to_stale": to_stale,
            "transitioned_to_archived": to_archived,
            "total": len(self._recipes),
        }

    def recall_for_goal(
        self,
        goal: str,
        *,
        limit: int = 3,
        touch: bool = True,
        now_utc: datetime | None = None,
    ) -> list[VerifiedRecipe]:
        """Rank non-archived recipes by keyword overlap (`active` outranking `stale`) and optionally touch `last_used_at`."""
        clean_goal = str(goal or "").strip().lower()
        if not clean_goal or limit < 1:
            return []

        scored: list[tuple[tuple[int, int, int, str], str]] = []
        for rid, rec in self._recipes.items():
            if rec.status == "archived":
                continue
            kw_hits = sum(1 for kw in rec.trigger_keywords if kw.lower() in clean_goal)
            title_hit = 1 if rec.title.lower() in clean_goal else 0
            overlap = kw_hits * 2 + title_hit
            if overlap <= 0:
                continue
            status_rank = 1 if rec.status == "active" else 0
            pin_rank = 1 if rec.pinned else 0
            scored.append(((status_rank, overlap, pin_rank, rec.last_used_at), rid))

        scored.sort(key=lambda pair: pair[0], reverse=True)
        selected_ids = [rid for _, rid in scored[: int(limit)]]

        if touch and selected_ids:
            ts = _format_utc_iso(now_utc)
            for rid in selected_ids:
                self._recipes[rid] = replace(self._recipes[rid], last_used_at=ts)
            self._persist_to_disk()

        return [self._recipes[rid] for rid in selected_ids]

    @staticmethod
    def format_recalled_recipes_block(
        recipes: Sequence[VerifiedRecipe],
        *,
        max_chars: int = 2400,
    ) -> str:
        return format_recalled_recipes_block(recipes, max_chars=max_chars)
