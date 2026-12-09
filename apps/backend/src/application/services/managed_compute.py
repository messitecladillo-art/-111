"""Platform-managed compute pool, sentinel-backed service provisioning, and atomic credit metering.

Design invariants:
- Real operator API keys NEVER enter PostgreSQL (`services.ciphertext` holds only an encrypted sentinel).
- Existing BYOK `Service` rows continue to work identically via `decrypt(settings, service)`.
- Managed service executions atomically `reserve -> settle` against the team's `TeamCreditWallet`
  and automatically `refund` on any upstream provider error or timeout so failed calls cost 0 credits.
"""
from __future__ import annotations

import asyncio
import hashlib
import os
import threading
import time
from typing import Any

from sqlalchemy import func, select, text as sql_text

from application.access import AccessControl
from application.services.quotas import (
    PLAN_TIER_LABELS,
    TeamQuotaService,
    issue_redeem_code,
)
from infrastructure.database.models import (
    CreditRedeemCode,
    Member,
    Project,
    Service,
    new_id,
    now,
)
from infrastructure.llm import (
    fetch_compatible_model_ids_async,
    fetch_compatible_model_ids_sync,
)
from infrastructure.security import config_view, decrypt, encrypt
from infrastructure.settings import BASES, validate_base
from shared.contracts import integer, text, uuid_string
from shared.errors import ApiError

MANAGED_SENTINEL_KEY: str = "__EVIX_PLATFORM_MANAGED_POOL_V1__"
MANAGED_BASE_URL: str = "https://managed.evix.edu.cn/v1"
MANAGED_STANDARD_MODEL: str = "evix-managed-standard"
MANAGED_FLAGSHIP_MODEL: str = "evix-managed-flagship"
MANAGED_MODELS: frozenset[str] = frozenset({MANAGED_STANDARD_MODEL, MANAGED_FLAGSHIP_MODEL})

MANAGED_SERVICE_PROFILES: tuple[dict[str, Any], ...] = (
    {
        "label": "证见标准算力 · 日常极速",
        "provider": "compatible",
        "base_url": MANAGED_BASE_URL,
        "model": MANAGED_STANDARD_MODEL,
        "max_output_tokens": 2048,
        "capabilities": ["research", "questionnaire", "report", "defense"],
    },
    {
        "label": "证见旗舰算力 · 国赛精修",
        "provider": "compatible",
        "base_url": MANAGED_BASE_URL,
        "model": MANAGED_FLAGSHIP_MODEL,
        "max_output_tokens": 4096,
        "capabilities": ["research", "questionnaire", "report", "defense"],
    },
)

CREDIT_SCHEDULE: tuple[dict[str, Any], ...] = (
    {
        "action": "local_compute",
        "label": "本地统计检验、图表绘制与快捷指令",
        "standardCredits": 0,
        "flagshipCredits": 0,
        "unit": "次",
    },
    {
        "action": "agent_chat",
        "label": "智能研究对话与方法追问",
        "standardCredits": 1,
        "flagshipCredits": 2,
        "unit": "轮",
    },
    {
        "action": "questionnaire_proposal",
        "label": "智能起草结构化调查问卷",
        "standardCredits": 5,
        "flagshipCredits": 8,
        "unit": "次",
    },
    {
        "action": "section_draft",
        "label": "单章学术精修与摘要重铸",
        "standardCredits": 8,
        "flagshipCredits": 12,
        "unit": "节",
    },
    {
        "action": "silicon_run",
        "label": "硅基受访者预测试模拟",
        "standardCredits": 15,
        "flagshipCredits": 20,
        "unit": "轮",
    },
    {
        "action": "full_report_section",
        "label": "国赛整稿章节并发锻造（全稿约 80 积分）",
        "standardCredits": 3,
        "flagshipCredits": 4,
        "unit": "节",
    },
    {
        "action": "neural_audit",
        "label": "评委视角深度审稿与表文矛盾核查",
        "standardCredits": 5,
        "flagshipCredits": 5,
        "unit": "次",
    },
    {
        "action": "ide_harness_ptc",
        "label": "程序化多步统计编排与四阶质控诊断",
        "standardCredits": 4,
        "flagshipCredits": 6,
        "unit": "轮",
    },
    {
        "action": "award_skeleton_rewrite",
        "label": "国奖语料骨架织造与去模板节奏重铸",
        "standardCredits": 6,
        "flagshipCredits": 10,
        "unit": "节",
    },
)

ACTION_TO_LORA_MODEL: dict[str, tuple[str, str]] = {
    "silicon_run": ("evix-silicon-14b", "evix-silicon-14b"),
    "section_draft": ("evix-writer-v3-14b", "evix-humanizer-14b"),
    "full_report_section": ("evix-core-14b", "evix-writer-v3-14b"),
    "questionnaire_proposal": ("evix-core-14b", "evix-core-14b"),
    "neural_audit": ("evix-critic-v2-14b", "evix-critic-v2-14b"),
    "ide_harness_ptc": ("evix-stat-ptc-14b", "evix-core-14b"),
    "award_skeleton_rewrite": ("evix-writer-v3-14b", "evix-humanizer-14b"),
}

HARNESS_SPECIALIST_LORA_ROUTES: dict[str, dict[str, str]] = {
    "topicFraming": {
        "loraRole": "lora_topic_framing",
        "action": "questionnaire_proposal",
        "standardAdapter": "evix-core-14b",
        "flagshipAdapter": "evix-silicon-14b",
        "label": "选题破题与问卷构念规划",
    },
    "dataCleaningQc": {
        "loraRole": "lora_data_cleaning_qc",
        "action": "ide_harness_ptc",
        "standardAdapter": "evix-stat-ptc-14b",
        "flagshipAdapter": "evix-stat-ptc-14b",
        "label": "四阶数据质控与信度纯化",
    },
    "statPtcModeling": {
        "loraRole": "lora_stat_ptc_modeling",
        "action": "ide_harness_ptc",
        "standardAdapter": "evix-stat-ptc-14b",
        "flagshipAdapter": "evix-core-14b",
        "label": "程序化多步统计建模",
    },
    "academicWriting": {
        "loraRole": "lora_academic_writing",
        "action": "award_skeleton_rewrite",
        "standardAdapter": "evix-writer-v3-14b",
        "flagshipAdapter": "evix-humanizer-14b",
        "label": "国奖骨架织造与去模板润色",
    },
    "redTeamReviewer": {
        "loraRole": "lora_redteam_reviewer",
        "action": "neural_audit",
        "standardAdapter": "evix-critic-v2-14b",
        "flagshipAdapter": "evix-critic-v2-14b",
        "label": "零误报大海捞针红队审稿",
    },
}


def describe_multi_lora_routing_table(settings: Any = None) -> dict[str, dict[str, Any]]:
    """Describe the 5 Harness phase-to-adapter bindings and live vLLM gateway readiness."""
    vllm_url = _norm_vllm_url(str(getattr(settings, "managed_vllm_base_url", "") or "")) if settings is not None else ""
    circuit_open = is_vllm_circuit_open(vllm_url) if vllm_url else False
    with _VLLM_CIRCUIT_LOCK:
        advertised = _VLLM_ADVERTISED_MODELS.get(vllm_url, frozenset()) if vllm_url else frozenset()

    table: dict[str, dict[str, Any]] = {}
    for phase_key, meta in HARNESS_SPECIALIST_LORA_ROUTES.items():
        std_model = meta["standardAdapter"]
        flg_model = meta["flagshipAdapter"]
        gateway_active = bool(vllm_url and not circuit_open and (not advertised or std_model in advertised))
        table[phase_key] = {
            **meta,
            "vllmGatewayConfigured": bool(vllm_url),
            "vllmAdapterActive": gateway_active,
        }
    return table

_CREDIT_BY_ACTION: dict[str, dict[str, Any]] = {item["action"]: item for item in CREDIT_SCHEDULE}

VLLM_PROBE_TIMEOUT_SECONDS: float = 1.2
VLLM_COOLDOWN_SECONDS: float = 60.0
VLLM_HEALTHY_CACHE_SECONDS: float = 15.0

_monotonic = time.monotonic

_VLLM_CIRCUIT_LOCK = threading.Lock()
_VLLM_CIRCUIT_OPEN_UNTIL: dict[str, float] = {}
_VLLM_HEALTHY_UNTIL: dict[str, float] = {}
_VLLM_ADVERTISED_MODELS: dict[str, frozenset[str]] = {}
_VLLM_INFLIGHT_EVENTS: dict[str, threading.Event] = {}
_VLLM_GENERATION: dict[str, int] = {}

_VLLM_TRIP_FAILURE_CODES: frozenset[str] = frozenset(
    {"provider_timeout", "provider_failure", "provider_unavailable", "provider_rejected"}
)


def _norm_vllm_url(url: str) -> str:
    return str(url or "").strip().rstrip("/")


def reset_vllm_circuit_state() -> None:
    """Clear tidal vLLM circuit-breaker open/healthy TTL, inflight, generation, and catalog caches."""
    with _VLLM_CIRCUIT_LOCK:
        _VLLM_CIRCUIT_OPEN_UNTIL.clear()
        _VLLM_HEALTHY_UNTIL.clear()
        _VLLM_ADVERTISED_MODELS.clear()
        for ev in _VLLM_INFLIGHT_EVENTS.values():
            ev.set()
        _VLLM_INFLIGHT_EVENTS.clear()
        _VLLM_GENERATION.clear()


def record_vllm_failure(vllm_url: str, *, cooldown_seconds: float = VLLM_COOLDOWN_SECONDS) -> None:
    """Open the circuit for `vllm_url` for `cooldown_seconds`, bump generation, and evict healthy caches."""
    norm = _norm_vllm_url(vllm_url)
    if not norm:
        return
    with _VLLM_CIRCUIT_LOCK:
        _VLLM_GENERATION[norm] = _VLLM_GENERATION.get(norm, 0) + 1
        _VLLM_CIRCUIT_OPEN_UNTIL[norm] = _monotonic() + cooldown_seconds
        _VLLM_HEALTHY_UNTIL.pop(norm, None)
        _VLLM_ADVERTISED_MODELS.pop(norm, None)


def is_vllm_circuit_open(vllm_url: str) -> bool:
    """Return True while `vllm_url` is within its open-circuit cooldown window."""
    norm = _norm_vllm_url(vllm_url)
    if not norm:
        return False
    with _VLLM_CIRCUIT_LOCK:
        return bool(norm and _monotonic() < _VLLM_CIRCUIT_OPEN_UNTIL.get(norm, 0.0))


def _should_probe_vllm(settings: Any) -> tuple[str, str] | None:
    if getattr(settings, "provider_mode", "live") != "live":
        return None
    if getattr(settings, "managed_vllm_probe_enabled", True) is not True:
        return None
    norm = _norm_vllm_url(str(getattr(settings, "managed_vllm_base_url", "") or ""))
    vllm_key = str(getattr(settings, "managed_vllm_api_key", "") or "").strip()
    if not norm or not vllm_key:
        return None
    return (norm, vllm_key)


def needs_vllm_probe(
    settings: Any,
    *,
    action: str = "full_report_section",
    service: Any | None = None,
) -> bool:
    """Return True only when this request could actually route to a probed managed vLLM gateway."""
    if _should_probe_vllm(settings) is None:
        return False
    if service is not None and not is_managed_service_row(service):
        return False
    if action not in ACTION_TO_LORA_MODEL and _resolve_cloud_credentials(settings, flagship=False) is not None:
        return False
    return True


def record_managed_execution_failure(
    config: dict[str, Any], is_managed: bool, failure_code: str | None
) -> None:
    """Trip the tidal vLLM circuit immediately when a managed compatible vLLM inference call fails."""
    if (
        is_managed
        and isinstance(config, dict)
        and str(config.get("provider") or "") == "compatible"
        and failure_code in _VLLM_TRIP_FAILURE_CODES
    ):
        record_vllm_failure(str(config.get("baseUrl") or ""))


def _probe_vllm_sync_for_target(settings: Any, norm: str, vllm_key: str) -> bool:
    existing_ev: threading.Event | None = None
    my_ev: threading.Event | None = None
    my_gen = 0
    with _VLLM_CIRCUIT_LOCK:
        now_mono = _monotonic()
        if now_mono < _VLLM_CIRCUIT_OPEN_UNTIL.get(norm, 0.0):
            return False
        if now_mono < _VLLM_HEALTHY_UNTIL.get(norm, 0.0):
            return True
        existing_ev = _VLLM_INFLIGHT_EVENTS.get(norm)
        if existing_ev is None:
            my_ev = threading.Event()
            _VLLM_INFLIGHT_EVENTS[norm] = my_ev
            my_gen = _VLLM_GENERATION.get(norm, 0) + 1
            _VLLM_GENERATION[norm] = my_gen

    if existing_ev is not None:
        existing_ev.wait(timeout=VLLM_PROBE_TIMEOUT_SECONDS + 0.5)
        with _VLLM_CIRCUIT_LOCK:
            now_mono = _monotonic()
            return (
                now_mono < _VLLM_HEALTHY_UNTIL.get(norm, 0.0)
                and now_mono >= _VLLM_CIRCUIT_OPEN_UNTIL.get(norm, 0.0)
            )

    assert my_ev is not None
    try:
        allowed_bases = tuple(getattr(settings, "compatible_bases", ()) or ())
        try:
            validate_base("compatible", norm, {"compatible": allowed_bases})
            model_ids = fetch_compatible_model_ids_sync(
                norm,
                vllm_key,
                timeout=VLLM_PROBE_TIMEOUT_SECONDS,
            )
        except Exception:
            with _VLLM_CIRCUIT_LOCK:
                if _VLLM_GENERATION.get(norm) == my_gen:
                    _VLLM_CIRCUIT_OPEN_UNTIL[norm] = _monotonic() + VLLM_COOLDOWN_SECONDS
                    _VLLM_HEALTHY_UNTIL.pop(norm, None)
                    _VLLM_ADVERTISED_MODELS.pop(norm, None)
            return False

        with _VLLM_CIRCUIT_LOCK:
            if _VLLM_GENERATION.get(norm) == my_gen:
                _VLLM_ADVERTISED_MODELS[norm] = model_ids
                _VLLM_HEALTHY_UNTIL[norm] = _monotonic() + VLLM_HEALTHY_CACHE_SECONDS
                _VLLM_CIRCUIT_OPEN_UNTIL.pop(norm, None)
                return True
            now_mono = _monotonic()
            return (
                now_mono < _VLLM_HEALTHY_UNTIL.get(norm, 0.0)
                and now_mono >= _VLLM_CIRCUIT_OPEN_UNTIL.get(norm, 0.0)
            )
    finally:
        with _VLLM_CIRCUIT_LOCK:
            if _VLLM_INFLIGHT_EVENTS.get(norm) is my_ev:
                _VLLM_INFLIGHT_EVENTS.pop(norm, None)
        my_ev.set()


def refresh_vllm_gateway_health_sync(
    settings: Any, *, action: str = "full_report_section"
) -> bool:
    """Synchronously refresh tidal vLLM gateway health and `/models` catalog outside DB locks."""
    if not needs_vllm_probe(settings, action=action):
        return True
    target = _should_probe_vllm(settings)
    if target is None:
        return True
    norm, vllm_key = target
    return _probe_vllm_sync_for_target(settings, norm, vllm_key)


async def refresh_vllm_gateway_health(
    settings: Any, *, action: str = "full_report_section"
) -> bool:
    """Asynchronously refresh tidal vLLM gateway health and `/models` catalog off DB locks."""
    if not needs_vllm_probe(settings, action=action):
        return True
    target = _should_probe_vllm(settings)
    if target is None:
        return True
    norm, vllm_key = target

    existing_ev: threading.Event | None = None
    my_ev: threading.Event | None = None
    my_gen = 0
    with _VLLM_CIRCUIT_LOCK:
        now_mono = _monotonic()
        if now_mono < _VLLM_CIRCUIT_OPEN_UNTIL.get(norm, 0.0):
            return False
        if now_mono < _VLLM_HEALTHY_UNTIL.get(norm, 0.0):
            return True
        existing_ev = _VLLM_INFLIGHT_EVENTS.get(norm)
        if existing_ev is None:
            my_ev = threading.Event()
            _VLLM_INFLIGHT_EVENTS[norm] = my_ev
            my_gen = _VLLM_GENERATION.get(norm, 0) + 1
            _VLLM_GENERATION[norm] = my_gen

    if existing_ev is not None:
        await asyncio.to_thread(existing_ev.wait, VLLM_PROBE_TIMEOUT_SECONDS + 0.5)
        with _VLLM_CIRCUIT_LOCK:
            now_mono = _monotonic()
            return (
                now_mono < _VLLM_HEALTHY_UNTIL.get(norm, 0.0)
                and now_mono >= _VLLM_CIRCUIT_OPEN_UNTIL.get(norm, 0.0)
            )

    assert my_ev is not None
    try:
        allowed_bases = tuple(getattr(settings, "compatible_bases", ()) or ())
        try:
            validate_base("compatible", norm, {"compatible": allowed_bases})
            model_ids = await fetch_compatible_model_ids_async(
                norm,
                vllm_key,
                timeout=VLLM_PROBE_TIMEOUT_SECONDS,
            )
        except Exception:
            with _VLLM_CIRCUIT_LOCK:
                if _VLLM_GENERATION.get(norm) == my_gen:
                    _VLLM_CIRCUIT_OPEN_UNTIL[norm] = _monotonic() + VLLM_COOLDOWN_SECONDS
                    _VLLM_HEALTHY_UNTIL.pop(norm, None)
                    _VLLM_ADVERTISED_MODELS.pop(norm, None)
            return False

        with _VLLM_CIRCUIT_LOCK:
            if _VLLM_GENERATION.get(norm) == my_gen:
                _VLLM_ADVERTISED_MODELS[norm] = model_ids
                _VLLM_HEALTHY_UNTIL[norm] = _monotonic() + VLLM_HEALTHY_CACHE_SECONDS
                _VLLM_CIRCUIT_OPEN_UNTIL.pop(norm, None)
                return True
            now_mono = _monotonic()
            return (
                now_mono < _VLLM_HEALTHY_UNTIL.get(norm, 0.0)
                and now_mono >= _VLLM_CIRCUIT_OPEN_UNTIL.get(norm, 0.0)
            )
    finally:
        with _VLLM_CIRCUIT_LOCK:
            if _VLLM_INFLIGHT_EVENTS.get(norm) is my_ev:
                _VLLM_INFLIGHT_EVENTS.pop(norm, None)
        my_ev.set()


def probe_vllm_gateway(
    settings: Any,
    vllm_url: str,
    vllm_key: str,
    *,
    required_model: str | None = None,
) -> bool:
    """Fast-fail health probe wrapper backed by `refresh_vllm_gateway_health_sync` and catalog cache."""
    norm = _norm_vllm_url(vllm_url)
    if not norm:
        return False
    target = _should_probe_vllm(settings)
    if target is None:
        return not is_vllm_circuit_open(norm)
    healthy = (
        refresh_vllm_gateway_health_sync(settings)
        if target[0] == norm
        else _probe_vllm_sync_for_target(settings, norm, vllm_key)
    )
    if not healthy:
        return False
    if required_model is None:
        return True
    with _VLLM_CIRCUIT_LOCK:
        advertised = _VLLM_ADVERTISED_MODELS.get(norm)
        return advertised is not None and required_model in advertised


def _is_vllm_model_available(
    settings: Any,
    vllm_url: str,
    vllm_key: str,
    model_id: str,
    *,
    allow_sync_probe: bool = False,
) -> bool:
    """Check cached gateway health and advertised model membership without blocking DB transactions."""
    norm = _norm_vllm_url(vllm_url)
    if not norm:
        return False
    with _VLLM_CIRCUIT_LOCK:
        if _monotonic() < _VLLM_CIRCUIT_OPEN_UNTIL.get(norm, 0.0):
            return False
    if _should_probe_vllm(settings) is None:
        return True
    with _VLLM_CIRCUIT_LOCK:
        if _monotonic() < _VLLM_HEALTHY_UNTIL.get(norm, 0.0):
            advertised = _VLLM_ADVERTISED_MODELS.get(norm)
            return advertised is not None and model_id in advertised
    if allow_sync_probe:
        if not refresh_vllm_gateway_health_sync(settings):
            return False
        with _VLLM_CIRCUIT_LOCK:
            return model_id in _VLLM_ADVERTISED_MODELS.get(norm, frozenset())
    return False


def _bind_rls_if_postgres(session: Any, user_id: str) -> None:
    bind = session.get_bind()
    if bind is not None and getattr(bind.dialect, "name", "") == "postgresql":
        session.execute(
            sql_text("SELECT set_config('evix.user_id', :user_id, true)"),
            {"user_id": user_id},
        )


def is_managed_service_row(service: Any) -> bool:
    model = str(getattr(service, "model", "") or "")
    base_url = str(getattr(service, "base_url", "") or "")
    return model in MANAGED_MODELS or base_url == MANAGED_BASE_URL


def is_flagship_managed_service(service: Any) -> bool:
    return str(getattr(service, "model", "") or "") == MANAGED_FLAGSHIP_MODEL


def action_credit_cost(action: str, *, flagship: bool = False) -> tuple[int, str]:
    spec = _CREDIT_BY_ACTION.get(action)
    if spec is None:
        return (1, "平台算力调用")
    cost = int(spec["flagshipCredits"] if flagship else spec["standardCredits"])
    return (cost, str(spec["label"]))


def _resolve_vllm_credentials(
    settings: Any, *, flagship: bool, action: str
) -> tuple[str, str, str, str] | None:
    vllm_url = str(getattr(settings, "managed_vllm_base_url", "") or "").strip()
    vllm_key = str(getattr(settings, "managed_vllm_api_key", "") or "").strip()
    if vllm_url and (vllm_key or getattr(settings, "provider_mode", "live") == "fixture"):
        lora_pair = ACTION_TO_LORA_MODEL.get(action, ("evix-core-14b", "evix-core-14b"))
        served = lora_pair[1] if flagship else lora_pair[0]
        return ("compatible", vllm_url, served, vllm_key or "fixture-managed-vllm-key")
    return None


def _resolve_cloud_credentials(settings: Any, *, flagship: bool) -> tuple[str, str, str, str] | None:
    fb_provider = str(getattr(settings, "managed_fallback_provider", "") or "").strip()
    fb_key = str(getattr(settings, "managed_fallback_api_key", "") or "").strip()
    fb_url = str(getattr(settings, "managed_fallback_base_url", "") or "").strip()
    fb_model = str(getattr(settings, "managed_fallback_model", "") or "").strip()
    if fb_provider and (fb_key or getattr(settings, "provider_mode", "live") == "fixture"):
        default_base = (BASES.get(fb_provider) or ("https://api.deepseek.com/v1",))[0]
        resolved_base = fb_url or default_base
        default_models = {
            "deepseek": ("deepseek-reasoner" if flagship else "deepseek-chat"),
            "openai": ("gpt-4o" if flagship else "gpt-4o-mini"),
            "qwen": ("qwen-max" if flagship else "qwen-plus"),
        }
        resolved_model = fb_model or default_models.get(fb_provider, "deepseek-chat")
        return (fb_provider, resolved_base, resolved_model, fb_key or "fixture-managed-fb-key")

    env_candidates = (
        ("DEEPSEEK_API_KEY", "deepseek", "https://api.deepseek.com/v1", "deepseek-reasoner" if flagship else "deepseek-chat"),
        ("OPENAI_API_KEY", "openai", "https://api.openai.com/v1", "gpt-4o" if flagship else "gpt-4o-mini"),
        ("DASHSCOPE_API_KEY", "qwen", "https://dashscope.aliyuncs.com/compatible-mode/v1", "qwen-max" if flagship else "qwen-plus"),
        ("QWEN_API_KEY", "qwen", "https://dashscope.aliyuncs.com/compatible-mode/v1", "qwen-max" if flagship else "qwen-plus"),
    )
    for env_name, provider, base_url, default_model in env_candidates:
        env_key = os.environ.get(env_name, "").strip()
        if env_key:
            override_model = os.environ.get("EVIX_BRAIN_MODEL", "").strip()
            return (provider, base_url, override_model or default_model, env_key)
    return None


def _resolve_upstream_credentials(
    settings: Any,
    *,
    flagship: bool,
    action: str = "agent_chat",
    allow_sync_probe: bool = False,
) -> tuple[str, str, str, str] | None:
    """Resolve real operator upstream `(provider, base_url, model, api_key)` without storing keys in DB.

    Specialized competition actions (`silicon_run`, `section_draft`, `full_report_section`,
    `questionnaire_proposal`, `neural_audit`) prefer self-hosted Multi-LoRA adapters when
    `managed_vllm_base_url` is configured and fall back to cloud APIs seamlessly.
    Open-ended `agent_chat` prefers cloud general models for 19-tool orchestration when available,
    falling back to `evix-core-14b` on vLLM-only deployments.
    """
    if action in ACTION_TO_LORA_MODEL:
        vllm_target = _resolve_vllm_credentials(settings, flagship=flagship, action=action)
        cloud_target = _resolve_cloud_credentials(settings, flagship=flagship)
        if vllm_target is not None:
            if _is_vllm_model_available(
                settings,
                vllm_target[1],
                vllm_target[3],
                vllm_target[2],
                allow_sync_probe=allow_sync_probe,
            ):
                return vllm_target
        if cloud_target is not None:
            return cloud_target
    else:
        cloud_target = _resolve_cloud_credentials(settings, flagship=flagship)
        if cloud_target is not None:
            return cloud_target
        vllm_target = _resolve_vllm_credentials(settings, flagship=flagship, action=action)
        if vllm_target is not None:
            if _is_vllm_model_available(
                settings,
                vllm_target[1],
                vllm_target[3],
                vllm_target[2],
                allow_sync_probe=allow_sync_probe,
            ):
                return vllm_target

    if getattr(settings, "provider_mode", "live") == "fixture":
        return (
            "deepseek",
            "https://api.deepseek.com/v1",
            "deepseek-reasoner" if flagship else "deepseek-chat",
            "fixture-managed-pool-key",
        )
    return None


def managed_pool_ready(settings: Any) -> bool:
    if _resolve_cloud_credentials(settings, flagship=False) is not None:
        return True
    vllm_target = _resolve_vllm_credentials(settings, flagship=False, action="agent_chat")
    if vllm_target is not None:
        return not is_vllm_circuit_open(vllm_target[1])
    return getattr(settings, "provider_mode", "live") == "fixture"


def configured_cloud_ready(settings: Any) -> bool:
    """Return True when real cloud fallback or live env API keys are configured (ignores synthetic fixture pool)."""
    if getattr(settings, "provider_mode", "live") == "fixture":
        fb_provider = str(getattr(settings, "managed_fallback_provider", "") or "").strip()
        return bool(fb_provider)
    return _resolve_cloud_credentials(settings, flagship=False) is not None


def build_managed_neural_critic(
    settings: Any, *, allow_sync_probe: bool = False
) -> Any | None:
    """Construct a zero-config `evix-critic-v2-14b` callback when a live vLLM Multi-LoRA gateway is configured."""
    if getattr(settings, "provider_mode", "live") != "live":
        return None
    vllm_url = str(getattr(settings, "managed_vllm_base_url", "") or "").strip()
    vllm_key = str(getattr(settings, "managed_vllm_api_key", "") or "").strip()
    if not vllm_url or not vllm_key:
        return None
    if not _is_vllm_model_available(
        settings,
        vllm_url,
        vllm_key,
        "evix-critic-v2-14b",
        allow_sync_probe=allow_sync_probe,
    ):
        return None
    from application.providers import compatible_neural_critic

    try:
        return compatible_neural_critic(
            settings,
            base_url=vllm_url,
            api_key=vllm_key,
            model="evix-critic-v2-14b",
        )
    except ValueError:
        return None


def resolve_service_execution_target(
    settings: Any,
    service: Any,
    *,
    action: str = "agent_chat",
    allow_sync_probe: bool = False,
) -> tuple[dict[str, Any], str, bool]:
    """Return `(config_dict, api_key, is_managed)` for a `Service` row."""
    if not is_managed_service_row(service):
        return (config_view(service), decrypt(settings, service), False)

    stored_token = decrypt(settings, service)
    if stored_token != MANAGED_SENTINEL_KEY:
        raise ApiError(403, "invalid_managed_service", "托管算力配置校验失败，请重新启用平台托管算力。")

    flagship = is_flagship_managed_service(service)
    resolved = _resolve_upstream_credentials(
        settings,
        flagship=flagship,
        action=action,
        allow_sync_probe=allow_sync_probe,
    )
    if resolved is None:
        raise ApiError(503, "managed_compute_unconfigured", "平台统一算力池暂未配置上游连接，请联系管理员开启。")
    provider, base_url, upstream_model, api_key = resolved
    cfg = {
        **config_view(service),
        "provider": provider,
        "baseUrl": base_url,
        "model": upstream_model,
    }
    return (cfg, api_key, True)


def resolve_billing_team_id(session: Any, user: Any, project_id: str | None = None) -> str:
    """Find the editable team wallet to bill for a user's managed compute action."""
    if project_id:
        project = session.execute(select(Project).where(Project.id == project_id)).scalar_one_or_none()
        if project is not None:
            return str(project.team_id)

    members = (
        session.execute(select(Member).where(Member.user_id == user.id))
        .scalars()
        .all()
    )
    if not members:
        raise ApiError(403, "no_team_wallet", "当前账号尚未加入研究团队，暂无法扣减算力积分。")

    rank = {"owner": 0, "editor": 1, "reviewer": 2, "advisor": 3, "viewer": 4}
    members_sorted = sorted(members, key=lambda m: (rank.get(m.role, 9), m.team_id))
    for member in members_sorted:
        if member.role in ("owner", "editor"):
            return str(member.team_id)
    raise ApiError(403, "permission_denied", "当前团队角色为只读或审阅，暂不能扣减团队算力积分。")


def _short_meter_key(prefix: str, scope: str, operation_key: str) -> str:
    digest = hashlib.sha256(f"{scope}:{operation_key}".encode("utf-8")).hexdigest()[:32]
    return f"{prefix}-{digest}"


def _quota_service(settings: Any) -> TeamQuotaService:
    access = AccessControl()
    return TeamQuotaService(settings=settings, membership=access.membership)


class ManagedCreditReservation:
    """Tracks an active managed-compute credit reservation for deterministic settle/refund."""

    def __init__(
        self,
        *,
        settings: Any,
        team_id: str,
        user: Any,
        reservation_key: str,
        amount: int,
        model_id: str,
        note: str,
    ) -> None:
        self.settings = settings
        self.team_id = team_id
        self.user = user
        self.reservation_key = reservation_key
        self.amount = amount
        self.model_id = model_id
        self.note = note
        self._closed = False

    def settle(self, session: Any, *, usage: dict[str, Any] | None = None) -> None:
        if self._closed or self.amount <= 0:
            return
        self._closed = True
        _bind_rls_if_postgres(session, self.user.id)
        prompt_tokens = 0
        completion_tokens = 0
        if isinstance(usage, dict):
            prompt_tokens = max(0, int(usage.get("inputTokens") or usage.get("prompt_tokens") or 0))
            completion_tokens = max(0, int(usage.get("outputTokens") or usage.get("completion_tokens") or 0))
        settle_key = f"stl-{self.reservation_key[4:]}"
        try:
            _quota_service(self.settings).record_ledger_operation(
                team_id=self.team_id,
                user=self.user,
                session=session,
                data={
                    "kind": "settle",
                    "amount": self.amount,
                    "idempotencyKey": settle_key,
                    "reservationKey": self.reservation_key,
                    "promptTokens": prompt_tokens,
                    "completionTokens": completion_tokens,
                    "modelId": self.model_id[:80],
                    "note": self.note[:160],
                },
            )
        except ApiError as err:
            if err.code not in ("reservation_already_closed", "reservation_not_found"):
                raise
        finally:
            _bind_rls_if_postgres(session, self.user.id)

    def refund(self, session: Any, *, reason: str = "") -> None:
        if self._closed or self.amount <= 0:
            return
        self._closed = True
        _bind_rls_if_postgres(session, self.user.id)
        refund_key = f"rfd-{self.reservation_key[4:]}"
        note = f"{self.note}未完成自动退回" if not reason else f"{self.note}失败退回（{reason[:40]}）"
        try:
            _quota_service(self.settings).record_ledger_operation(
                team_id=self.team_id,
                user=self.user,
                session=session,
                data={
                    "kind": "refund",
                    "amount": self.amount,
                    "idempotencyKey": refund_key,
                    "reservationKey": self.reservation_key,
                    "modelId": self.model_id[:80],
                    "note": note[:160],
                },
            )
        except ApiError as err:
            if err.code not in ("reservation_already_closed", "reservation_not_found"):
                raise
        finally:
            _bind_rls_if_postgres(session, self.user.id)


def reserve_managed_credits(
    session: Any,
    settings: Any,
    user: Any,
    *,
    service: Any,
    action: str,
    operation_key: str,
    project_id: str | None = None,
    detail_note: str = "",
) -> ManagedCreditReservation | None:
    """Atomically reserve flat action credits before calling upstream LLM for managed services."""
    if not is_managed_service_row(service):
        return None
    flagship = is_flagship_managed_service(service)
    cost, default_label = action_credit_cost(action, flagship=flagship)
    if cost <= 0:
        return None

    team_id = resolve_billing_team_id(session, user, project_id=project_id)
    res_key = _short_meter_key("res", action, operation_key)
    note = f"{default_label}{f' · {detail_note}' if detail_note else ''}"[:160]
    try:
        _quota_service(settings).record_ledger_operation(
            team_id=team_id,
            user=user,
            session=session,
            data={
                "kind": "reserve",
                "amount": cost,
                "idempotencyKey": res_key,
                "modelId": str(getattr(service, "model", "") or "")[:80],
                "note": note,
            },
        )
    except ApiError as err:
        if err.code == "insufficient_credits":
            raise ApiError(
                409,
                "insufficient_credits",
                f"赛队可用算力积分不足（本次“{default_label}”需 {cost} 积分），请使用充值激活码补充积分或联系管理员发放额度。",
            ) from None
        raise

    _bind_rls_if_postgres(session, user.id)
    return ManagedCreditReservation(
        settings=settings,
        team_id=team_id,
        user=user,
        reservation_key=res_key,
        amount=cost,
        model_id=str(getattr(service, "model", "") or ""),
        note=note,
    )


def provision_user_managed_services(session: Any, settings: Any, user: Any, *, lock_user: Any) -> dict[str, Any]:
    """Idempotently provision platform-managed compute services and initialize primary team wallet."""
    _bind_rls_if_postgres(session, user.id)
    lock_user(session, user)
    existing = (
        session.execute(
            select(Service).where(Service.user_id == user.id, Service.deleted.is_(False))
        )
        .scalars()
        .all()
    )
    existing_models = {row.model for row in existing}
    current_count = len(existing)
    created: list[Service] = []

    for profile in MANAGED_SERVICE_PROFILES:
        if profile["model"] in existing_models:
            continue
        if current_count >= 8:
            break
        row = Service(
            id=new_id(),
            user_id=user.id,
            revision=1,
            label=profile["label"],
            provider=profile["provider"],
            base_url=profile["base_url"],
            model=profile["model"],
            max_output_tokens=profile["max_output_tokens"],
            capabilities=list(profile["capabilities"]),
        )
        encrypt(settings, row, MANAGED_SENTINEL_KEY)
        session.add(row)
        created.append(row)
        current_count += 1

    session.commit()
    _bind_rls_if_postgres(session, user.id)

    # Best-effort initialize primary team credit wallet so trial credits appear immediately.
    wallet_view: dict[str, Any] | None = None
    try:
        team_id = resolve_billing_team_id(session, user, project_id=None)
        wallet_view = _quota_service(settings).get_credits(team_id=team_id, user=user, session=session)
    except ApiError:
        wallet_view = None
    _bind_rls_if_postgres(session, user.id)

    all_rows = (
        session.execute(
            select(Service).where(Service.user_id == user.id, Service.deleted.is_(False))
        )
        .scalars()
        .all()
    )
    return {
        "provisioned": True,
        "createdCount": len(created),
        "managedPoolReady": managed_pool_ready(settings),
        "services": [config_view(s) for s in all_rows],
        "wallet": wallet_view.get("wallet") if isinstance(wallet_view, dict) else None,
    }


def _require_operator(settings: Any, user: Any) -> None:
    if user.email not in settings.invited_emails:
        raise ApiError(403, "operator_only", "仅平台管理员可管理算力充值码。")


def _voucher_status(row: CreditRedeemCode, current_ts: Any) -> str:
    if row.revoked_at is not None:
        return "revoked"
    if row.uses >= row.max_uses:
        return "used_up"
    expires_at = row.expires_at
    if expires_at.tzinfo is None and current_ts.tzinfo is not None:
        current_cmp = current_ts.replace(tzinfo=None)
    else:
        current_cmp = current_ts
    if expires_at <= current_cmp:
        return "expired"
    return "active"


def list_credit_vouchers(session: Any, settings: Any, user: Any) -> dict[str, Any]:
    _require_operator(settings, user)
    ts = now()
    rows = (
        session.execute(
            select(CreditRedeemCode)
            .order_by(CreditRedeemCode.created_at.desc(), CreditRedeemCode.id.desc())
            .limit(50)
        )
        .scalars()
        .all()
    )
    return {
        "vouchers": [
            {
                "id": row.id,
                "label": row.label,
                "planTier": row.plan_tier,
                "planLabel": PLAN_TIER_LABELS.get(row.plan_tier, "赛队冲奖季卡"),
                "creditsAmount": int(row.credits_amount),
                "maxUses": int(row.max_uses),
                "uses": int(row.uses),
                "status": _voucher_status(row, ts),
                "createdAt": row.created_at.isoformat(),
                "expiresAt": row.expires_at.isoformat(),
                "revokedAt": row.revoked_at.isoformat() if row.revoked_at else None,
            }
            for row in rows
        ]
    }


def create_credit_voucher(session: Any, settings: Any, user: Any, data: dict[str, Any]) -> dict[str, Any]:
    _require_operator(settings, user)
    label = text(data.get("label", "赛季算力充值码"), 80, 1).strip()
    credits_amount = integer(data.get("creditsAmount"), 1, 1_000_000)
    plan_tier = str(data.get("planTier") or "season_pass")
    max_uses = integer(data.get("maxUses", 1), 1, 1000)
    days = integer(data.get("days", 90), 1, 365)
    issued = issue_redeem_code(
        session,
        settings,
        label=label,
        credits_amount=credits_amount,
        plan_tier=plan_tier,
        max_uses=max_uses,
        days=days,
        created_by=user.id,
        commit=True,
    )
    return {
        **issued,
        "planLabel": PLAN_TIER_LABELS.get(plan_tier, "赛队冲奖季卡"),
        "status": "active",
    }


def revoke_credit_voucher(session: Any, settings: Any, user: Any, voucher_id: str) -> dict[str, Any]:
    _require_operator(settings, user)
    uuid_string(voucher_id)
    row = session.execute(select(CreditRedeemCode).where(CreditRedeemCode.id == voucher_id)).scalar_one_or_none()
    if row is None:
        raise ApiError(404, "not_found", "算力充值码不存在。")
    if row.revoked_at is None:
        row.revoked_at = now()
        session.commit()
    return {"id": row.id, "status": "revoked", "revokedAt": row.revoked_at.isoformat()}
