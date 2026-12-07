"""Unit tests for Wave 55 platform-managed compute provisioning, credit metering, and operator vouchers."""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import json
from types import SimpleNamespace
import httpx
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session as DBSession

import application.services.managed_compute as mc
from application.services.managed_compute import (
    CREDIT_SCHEDULE,
    MANAGED_FLAGSHIP_MODEL,
    MANAGED_SENTINEL_KEY,
    MANAGED_STANDARD_MODEL,
    action_credit_cost,
    build_managed_neural_critic,
    create_credit_voucher,
    is_managed_service_row,
    is_vllm_circuit_open,
    list_credit_vouchers,
    needs_vllm_probe,
    provision_user_managed_services,
    record_managed_execution_failure,
    refresh_vllm_gateway_health,
    reserve_managed_credits,
    reset_vllm_circuit_state,
    resolve_service_execution_target,
    revoke_credit_voucher,
)
from application.services.model_services import ModelConfigurationService
from application.services.quotas import TeamQuotaService
from application.access import AccessControl
from infrastructure.database.models import (
    Base,
    CreditLedgerEntry,
    Member,
    Project,
    Service,
    Team,
    TeamCreditWallet,
    User,
    new_id,
)
from infrastructure.llm import (
    MAX_MODEL_LIST_BYTES,
    fetch_compatible_model_ids_async,
    fetch_compatible_model_ids_sync,
)
from infrastructure.security import decrypt, encrypt
from infrastructure.settings import Settings
from shared.errors import ApiError, ProviderFailure


def _make_settings(
    *,
    provider_mode: str = "fixture",
    fallback_key: str = "",
    managed_vllm_probe_enabled: bool = False,
) -> SimpleNamespace:
    return SimpleNamespace(
        mode="local_test",
        provider_mode=provider_mode,
        auth_secret="11" * 32,
        active_key_id="k1",
        keyring={"k1": "22" * 32},
        invited_emails=("admin@evix.edu.cn",),
        default_team_trial_credits=200,
        managed_vllm_base_url="",
        managed_vllm_api_key="",
        managed_vllm_probe_enabled=managed_vllm_probe_enabled,
        managed_fallback_provider="deepseek" if fallback_key else "",
        managed_fallback_api_key=fallback_key,
        managed_fallback_base_url="",
        managed_fallback_model="",
    )


def _setup_db():
    engine = create_engine("sqlite:///:memory:", future=True)
    Base.metadata.create_all(engine)
    return engine


def _seed_user_team(session: DBSession, *, email: str = "captain@pku.edu.cn"):
    user = User(id=new_id(), email=email)
    team = Team(id=new_id(), name="华东冲奖一队")
    member = Member(team_id=team.id, user_id=user.id, role="owner")
    project = Project(id=new_id(), team_id=team.id, title="校园消费调研")
    session.add_all([user, team, member, project])
    session.commit()
    return user, team, project


def test_provision_managed_services_is_idempotent_and_never_stores_operator_key():
    engine = _setup_db()
    settings = _make_settings(provider_mode="live", fallback_key="sk-real-operator-secret-9999999999")
    access = AccessControl()

    with DBSession(engine, expire_on_commit=False) as session:
        user, team, _ = _seed_user_team(session)
        first = provision_user_managed_services(session, settings, user, lock_user=access.lock_user)
        assert first["provisioned"] is True
        assert first["createdCount"] == 2
        assert first["managedPoolReady"] is True
        assert len(first["services"]) == 2
        assert first["wallet"]["balanceCredits"] == 200

        second = provision_user_managed_services(session, settings, user, lock_user=access.lock_user)
        assert second["createdCount"] == 0
        assert len(second["services"]) == 2

        rows = session.execute(select(Service).where(Service.user_id == user.id)).scalars().all()
        assert len(rows) == 2
        for row in rows:
            assert is_managed_service_row(row) is True
            assert decrypt(settings, row) == MANAGED_SENTINEL_KEY
            assert b"sk-real-operator-secret" not in row.ciphertext

        std = next(r for r in rows if r.model == MANAGED_STANDARD_MODEL)
        flagship = next(r for r in rows if r.model == MANAGED_FLAGSHIP_MODEL)
        cfg_std, key_std, is_m_std = resolve_service_execution_target(settings, std)
        cfg_flg, key_flg, is_m_flg = resolve_service_execution_target(settings, flagship)
        assert is_m_std is True and is_m_flg is True
        assert key_std == "sk-real-operator-secret-9999999999"
        assert cfg_std["model"] == "deepseek-chat"
        assert cfg_flg["model"] == "deepseek-reasoner"


def test_byok_service_bypasses_managed_credit_billing():
    engine = _setup_db()
    settings = _make_settings(provider_mode="live", fallback_key="sk-operator-pool")
    with DBSession(engine, expire_on_commit=False) as session:
        user, _, project = _seed_user_team(session)
        custom = Service(
            id=new_id(),
            user_id=user.id,
            label="自定义服务",
            provider="openai",
            base_url="https://api.openai.com/v1",
            model="gpt-4o-mini",
            max_output_tokens=1024,
            capabilities=["research"],
            revision=1,
        )
        encrypt(settings, custom, "sk-user-own-key-12345678")
        session.add(custom)
        session.commit()

        cfg, key, is_managed = resolve_service_execution_target(settings, custom)
        assert is_managed is False
        assert key == "sk-user-own-key-12345678"
        assert cfg["model"] == "gpt-4o-mini"

        res = reserve_managed_credits(
            session,
            settings,
            user,
            service=custom,
            action="agent_chat",
            operation_key="op-byok-1",
            project_id=project.id,
        )
        assert res is None


def test_managed_credit_reserve_settle_refund_and_insufficient_guard():
    engine = _setup_db()
    settings = _make_settings(provider_mode="fixture")
    access = AccessControl()
    quotas = TeamQuotaService(settings=settings, membership=access.membership)

    with DBSession(engine, expire_on_commit=False) as session:
        user, team, project = _seed_user_team(session)
        provision_user_managed_services(session, settings, user, lock_user=access.lock_user)
        std = session.execute(
            select(Service).where(Service.user_id == user.id, Service.model == MANAGED_STANDARD_MODEL)
        ).scalar_one()

        # 1. Successful questionnaire proposal: reserves 5, settles 5 -> balance 195, reserved 0
        res1 = reserve_managed_credits(
            session,
            settings,
            user,
            service=std,
            action="questionnaire_proposal",
            operation_key="prop-1",
            project_id=project.id,
            detail_note="外卖消费问卷",
        )
        assert res1 is not None and res1.amount == 5
        w_mid = quotas.get_credits(team_id=team.id, user=user, session=session)["wallet"]
        assert w_mid["balanceCredits"] == 195
        assert w_mid["reservedCredits"] == 5

        res1.settle(session, usage={"inputTokens": 420, "outputTokens": 680})
        w_after = quotas.get_credits(team_id=team.id, user=user, session=session)["wallet"]
        assert w_after["balanceCredits"] == 195
        assert w_after["reservedCredits"] == 0

        # 2. Failed section draft: reserves 8, refunds 8 -> balance stays 195
        res2 = reserve_managed_credits(
            session,
            settings,
            user,
            service=std,
            action="section_draft",
            operation_key="draft-fail-1",
            project_id=project.id,
            detail_note="摘要",
        )
        assert res2 is not None and res2.amount == 8
        res2.refund(session, reason="provider_timeout")
        w_refund = quotas.get_credits(team_id=team.id, user=user, session=session)["wallet"]
        assert w_refund["balanceCredits"] == 195
        assert w_refund["reservedCredits"] == 0

        # 3. Drain balance to 2 credits and verify silicon_run (15 credits) fails with insufficient_credits
        wallet = session.get(TeamCreditWallet, team.id)
        wallet.balance_credits = 2
        session.commit()

        with pytest.raises(ApiError) as exc:
            reserve_managed_credits(
                session,
                settings,
                user,
                service=std,
                action="silicon_run",
                operation_key="sil-poor-1",
                project_id=project.id,
            )
        assert exc.value.code == "insufficient_credits"
        assert "15 积分" in exc.value.message


def test_operator_voucher_mint_list_redeem_and_revoke():
    engine = _setup_db()
    settings = _make_settings(provider_mode="fixture")
    access = AccessControl()
    quotas = TeamQuotaService(settings=settings, membership=access.membership)

    with DBSession(engine, expire_on_commit=False) as session:
        admin, _, _ = _seed_user_team(session, email="admin@evix.edu.cn")
        student, student_team, _ = _seed_user_team(session, email="member@zju.edu.cn")

        # Non-operator cannot mint vouchers
        with pytest.raises(ApiError) as non_op:
            create_credit_voucher(
                session,
                settings,
                student,
                {"label": "非法发码", "creditsAmount": 500},
            )
        assert non_op.value.code == "operator_only"

        # Operator mints 12-char voucher
        minted = create_credit_voucher(
            session,
            settings,
            admin,
            {"label": "国赛冲金季卡", "creditsAmount": 1200, "planTier": "season_pass", "maxUses": 3, "days": 60},
        )
        assert len(minted["code"].replace("-", "")) == 12
        assert minted["creditsAmount"] == 1200

        listed = list_credit_vouchers(session, settings, admin)["vouchers"]
        assert len(listed) == 1
        assert listed[0]["status"] == "active"

        # Student redeems minted voucher -> +1200 credits + upgraded to season_pass
        redeemed = quotas.redeem_code(
            team_id=student_team.id,
            user=student,
            session=session,
            data={"code": minted["code"], "idempotencyKey": "redeem-op-1"},
        )
        assert redeemed["wallet"]["balanceCredits"] == 1400
        assert redeemed["wallet"]["planTier"] == "season_pass"

        # Operator revokes voucher
        revoked = revoke_credit_voucher(session, settings, admin, minted["id"])
        assert revoked["status"] == "revoked"
        assert len(CREDIT_SCHEDULE) >= 7
        assert action_credit_cost("agent_chat", flagship=False)[0] == 1
        assert action_credit_cost("agent_chat", flagship=True)[0] == 2
        assert action_credit_cost("neural_audit", flagship=False)[0] == 5


def test_action_based_hybrid_routing_splits_chat_and_specialized_loras(monkeypatch):
    from application.services.managed_compute import build_managed_neural_critic

    for env_key in ("DEEPSEEK_API_KEY", "OPENAI_API_KEY", "DASHSCOPE_API_KEY", "QWEN_API_KEY"):
        monkeypatch.delenv(env_key, raising=False)

    engine = _setup_db()
    hybrid_settings = _make_settings(provider_mode="live", fallback_key="sk-cloud-deepseek-key")
    hybrid_settings.managed_vllm_base_url = "https://vllm-lora.evix.edu.cn/v1"
    hybrid_settings.managed_vllm_api_key = "sk-vllm-internal-key"
    hybrid_settings.compatible_bases = ["https://vllm-lora.evix.edu.cn/v1"]

    with DBSession(engine, expire_on_commit=False) as session:
        user, _, _ = _seed_user_team(session)
        access = AccessControl()
        provision_user_managed_services(session, hybrid_settings, user, lock_user=access.lock_user)
        rows = session.execute(select(Service).where(Service.user_id == user.id)).scalars().all()
        std = next(r for r in rows if r.model == MANAGED_STANDARD_MODEL)
        flg = next(r for r in rows if r.model == MANAGED_FLAGSHIP_MODEL)

        # Open-ended tool-calling chat prefers cloud frontier API when both are configured
        chat_std, key_chat, _ = resolve_service_execution_target(hybrid_settings, std, action="agent_chat")
        chat_flg, _, _ = resolve_service_execution_target(hybrid_settings, flg, action="agent_chat")
        assert chat_std["model"] == "deepseek-chat"
        assert chat_flg["model"] == "deepseek-reasoner"
        assert key_chat == "sk-cloud-deepseek-key"

        # Specialized actions automatically dispatch to dedicated Colab Multi-LoRA adapters
        sil_cfg, key_sil, _ = resolve_service_execution_target(hybrid_settings, std, action="silicon_run")
        assert sil_cfg["model"] == "evix-silicon-14b"
        assert key_sil == "sk-vllm-internal-key"

        sec_std, _, _ = resolve_service_execution_target(hybrid_settings, std, action="section_draft")
        sec_flg, _, _ = resolve_service_execution_target(hybrid_settings, flg, action="section_draft")
        assert sec_std["model"] == "evix-writer-v3-14b"
        assert sec_flg["model"] == "evix-humanizer-14b"

        full_std, _, _ = resolve_service_execution_target(hybrid_settings, std, action="full_report_section")
        full_flg, _, _ = resolve_service_execution_target(hybrid_settings, flg, action="full_report_section")
        assert full_std["model"] == "evix-core-14b"
        assert full_flg["model"] == "evix-writer-v3-14b"

        prop_cfg, _, _ = resolve_service_execution_target(hybrid_settings, std, action="questionnaire_proposal")
        assert prop_cfg["model"] == "evix-core-14b"

        audit_cfg, _, _ = resolve_service_execution_target(hybrid_settings, std, action="neural_audit")
        assert audit_cfg["model"] == "evix-critic-v2-14b"

        # Stateless preflight-audit neural critic builder activates cleanly on live vLLM
        critic_fn = build_managed_neural_critic(hybrid_settings)
        assert callable(critic_fn)

        # vLLM-only deployment seamlessly routes agent_chat to evix-core-14b
        vllm_only = _make_settings(provider_mode="live", fallback_key="")
        vllm_only.managed_vllm_base_url = "https://vllm-lora.evix.edu.cn/v1"
        vllm_only.managed_vllm_api_key = "sk-vllm-only"
        vllm_chat, _, _ = resolve_service_execution_target(vllm_only, std, action="agent_chat")
        assert vllm_chat["model"] == "evix-core-14b"


def test_settings_loads_managed_vllm_probe_enabled_from_env(monkeypatch):
    auth_secret = "".join(f"{(i * 7 + 13) % 256:02x}" for i in range(32))
    vault_key = "".join(f"{(i * 11 + 29) % 256:02x}" for i in range(32))
    monkeypatch.setenv("EVIX_MODE", "local_test")
    monkeypatch.setenv("EVIX_DATABASE_URL", "postgresql+psycopg://evix_app:synthetic@127.0.0.1:5432/evix")
    monkeypatch.setenv("EVIX_ALLOWED_ORIGINS", '["http://localhost:3180"]')
    monkeypatch.setenv("EVIX_INVITED_EMAILS", '["admin@example.test"]')
    monkeypatch.setenv("EVIX_AUTH_SECRET", auth_secret)
    monkeypatch.setenv("EVIX_KEYRING", json.dumps({"v1": vault_key}))
    monkeypatch.setenv("EVIX_ACTIVE_KEY_ID", "v1")
    monkeypatch.setenv("EVIX_MAIL_MODE", "fixture")
    monkeypatch.setenv("EVIX_PROVIDER_MODE", "fixture")
    monkeypatch.delenv("EVIX_MANAGED_VLLM_PROBE_ENABLED", raising=False)

    default_settings = Settings()
    assert default_settings.managed_vllm_probe_enabled is True

    monkeypatch.setenv("EVIX_MANAGED_VLLM_PROBE_ENABLED", "false")
    disabled_settings = Settings()
    assert disabled_settings.managed_vllm_probe_enabled is False


def test_fetch_compatible_model_ids_enforces_transport_policy_and_rejects_html_and_oversize(monkeypatch):
    base_url = "https://vllm-probe.evix.edu.cn/v1"
    api_key = "sk-vllm-probe-secret"
    sync_client_kwargs: list[dict] = []
    async_client_kwargs: list[dict] = []
    scenario: dict[str, object] = {
        "status_code": 200,
        "headers": {"content-type": "application/json; charset=utf-8"},
        "chunks": [b'{"object":"list","data":[{"id":"evix-core-14b"},{"id":"evix-critic-v2-14b"}]}'],
    }

    class _FakeSyncStreamResponse:
        def __init__(self):
            self.status_code = scenario["status_code"]
            self.headers = scenario["headers"]

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def iter_bytes(self):
            for chunk in scenario["chunks"]:
                yield chunk

    class _FakeSyncClient:
        def __init__(self, **kwargs):
            sync_client_kwargs.append(kwargs)

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def stream(self, method: str, url: str, headers=None):
            assert method == "GET"
            assert url == f"{base_url}/models"
            assert headers == {"Authorization": f"Bearer {api_key}"}
            return _FakeSyncStreamResponse()

    class _FakeAsyncStreamResponse:
        def __init__(self):
            self.status_code = scenario["status_code"]
            self.headers = scenario["headers"]

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def aiter_bytes(self):
            for chunk in scenario["chunks"]:
                yield chunk

    class _FakeAsyncClient:
        def __init__(self, **kwargs):
            async_client_kwargs.append(kwargs)

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        def stream(self, method: str, url: str, headers=None):
            assert method == "GET"
            assert url == f"{base_url}/models"
            assert headers == {"Authorization": f"Bearer {api_key}"}
            return _FakeAsyncStreamResponse()

    monkeypatch.setattr(httpx, "Client", _FakeSyncClient)
    monkeypatch.setattr(httpx, "AsyncClient", _FakeAsyncClient)

    # 1. Valid JSON catalog succeeds in both sync & async and passes trust_env=False, follow_redirects=False
    ids_sync = fetch_compatible_model_ids_sync(base_url, api_key, timeout=1.2)
    ids_async = asyncio.run(fetch_compatible_model_ids_async(base_url, api_key, timeout=1.2))
    assert ids_sync == frozenset({"evix-core-14b", "evix-critic-v2-14b"})
    assert ids_async == frozenset({"evix-core-14b", "evix-critic-v2-14b"})
    assert sync_client_kwargs[-1]["trust_env"] is False
    assert sync_client_kwargs[-1]["follow_redirects"] is False
    assert async_client_kwargs[-1]["trust_env"] is False
    assert async_client_kwargs[-1]["follow_redirects"] is False

    # 2. 200 OK HTML gateway page is strictly rejected in both sync & async
    scenario["status_code"] = 200
    scenario["headers"] = {"content-type": "text/html; charset=utf-8"}
    scenario["chunks"] = [b"<html><body>Gateway Maintenance</body></html>"]
    with pytest.raises(ProviderFailure) as sync_html_err:
        fetch_compatible_model_ids_sync(base_url, api_key)
    assert sync_html_err.value.code == "invalid_response"

    with pytest.raises(ProviderFailure) as async_html_err:
        asyncio.run(fetch_compatible_model_ids_async(base_url, api_key))
    assert async_html_err.value.code == "invalid_response"

    # 3. Oversized JSON response (> MAX_MODEL_LIST_BYTES) raises response_too_large
    scenario["status_code"] = 200
    scenario["headers"] = {"content-type": "application/json"}
    scenario["chunks"] = [b"a" * (MAX_MODEL_LIST_BYTES + 16)]
    with pytest.raises(ProviderFailure) as sync_big_err:
        fetch_compatible_model_ids_sync(base_url, api_key)
    assert sync_big_err.value.code == "response_too_large"

    with pytest.raises(ProviderFailure) as async_big_err:
        asyncio.run(fetch_compatible_model_ids_async(base_url, api_key))
    assert async_big_err.value.code == "response_too_large"

    # 4. Empty catalog data list raises invalid_response
    scenario["chunks"] = [b'{"object":"list","data":[]}']
    with pytest.raises(ProviderFailure) as empty_err:
        asyncio.run(fetch_compatible_model_ids_async(base_url, api_key))
    assert empty_err.value.code == "invalid_response"


def test_tidal_vllm_circuit_breaker_falls_back_to_cloud_for_60s_and_recovers(monkeypatch):
    for env_key in ("DEEPSEEK_API_KEY", "OPENAI_API_KEY", "DASHSCOPE_API_KEY", "QWEN_API_KEY"):
        monkeypatch.delenv(env_key, raising=False)

    vllm_url = "https://vllm-tidal.evix.edu.cn/v1"
    reset_vllm_circuit_state()
    try:
        fake_now = [1000.0]
        monkeypatch.setattr(mc, "_monotonic", lambda: fake_now[0])

        engine = _setup_db()
        settings = _make_settings(
            provider_mode="live",
            fallback_key="sk-cloud-deepseek-key",
            managed_vllm_probe_enabled=True,
        )
        settings.managed_vllm_base_url = vllm_url
        settings.managed_vllm_api_key = "sk-vllm-tidal"
        settings.compatible_bases = [vllm_url]

        probe_calls: list[dict[str, object]] = []
        gateway_state: dict[str, object] = {"mode": "down", "models": []}

        class _FakeAsyncStreamResponse:
            def __init__(self, models: list[str]):
                self.status_code = 200
                self.headers = {"content-type": "application/json"}
                self._payload = json.dumps({"object": "list", "data": [{"id": m} for m in models]}).encode("utf-8")

            async def __aenter__(self):
                return self

            async def __aexit__(self, exc_type, exc, tb):
                return False

            async def aiter_bytes(self):
                yield self._payload

        class _FakeAsyncClient:
            def __init__(self, **kwargs):
                self._kwargs = kwargs

            async def __aenter__(self):
                return self

            async def __aexit__(self, exc_type, exc, tb):
                return False

            def stream(self, method: str, url: str, headers=None):
                probe_calls.append({"method": method, "url": url, "headers": headers, **self._kwargs})
                if gateway_state["mode"] == "down":
                    raise httpx.ConnectError("connection refused")
                return _FakeAsyncStreamResponse(list(gateway_state["models"]))

        monkeypatch.setattr(httpx, "AsyncClient", _FakeAsyncClient)

        with DBSession(engine, expire_on_commit=False) as session:
            user, team, _ = _seed_user_team(session)
            admin, _, _ = _seed_user_team(session, email="admin@evix.edu.cn")
            access = AccessControl()
            quotas = TeamQuotaService(settings=settings, membership=access.membership)
            provision_user_managed_services(session, settings, user, lock_user=access.lock_user)
            rows = session.execute(select(Service).where(Service.user_id == user.id)).scalars().all()
            std = next(r for r in rows if r.model == MANAGED_STANDARD_MODEL)
            flg = next(r for r in rows if r.model == MANAGED_FLAGSHIP_MODEL)

            svc = ModelConfigurationService(
                settings=settings,
                lock_user=access.lock_user,
                operation=None,
                settings_input=None,
                owned_service=None,
            )

            # Cold cache inside DB transaction never performs blocking sync I/O
            cold_cfg, cold_key, _ = resolve_service_execution_target(settings, std, action="silicon_run")
            assert cold_cfg["model"] == "deepseek-chat"
            assert cold_key == "sk-cloud-deepseek-key"
            assert build_managed_neural_critic(settings) is None
            assert len(probe_calls) == 0

            # t = 1000.0: GPU node powered off -> async refresh probes once, circuit opens for 60s
            assert asyncio.run(refresh_vllm_gateway_health(settings)) is False
            assert is_vllm_circuit_open(vllm_url) is True
            assert len(probe_calls) == 1
            assert probe_calls[0]["url"] == f"{vllm_url}/models"
            assert probe_calls[0]["trust_env"] is False
            assert probe_calls[0]["follow_redirects"] is False

            sil_cfg, sil_key, _ = resolve_service_execution_target(settings, std, action="silicon_run")
            assert sil_cfg["model"] == "deepseek-chat"
            assert sil_key == "sk-cloud-deepseek-key"

            sec_flg_cfg, sec_flg_key, _ = resolve_service_execution_target(settings, flg, action="section_draft")
            assert sec_flg_cfg["model"] == "deepseek-reasoner"
            assert sec_flg_key == "sk-cloud-deepseek-key"

            assert build_managed_neural_critic(settings) is None

            student_status = svc.managed_status(user=user)
            admin_status = svc.managed_status(user=admin)
            assert student_status["managedVllmBaseUrl"] == ""
            assert admin_status["managedVllmBaseUrl"] == vllm_url
            assert student_status["vllmCircuitOpen"] is True
            assert admin_status["vllmCircuitOpen"] is True
            assert student_status["dualActiveReady"] is False
            assert student_status["activeMode"] == "cloud_fallback"
            assert student_status["modeLabel"] == "专精算力节点休眠熔断中，已自动切换云端通道"

            # Verify vLLM-only deployment reports degraded_vllm_cooldown while circuit is open
            vllm_only_settings = _make_settings(
                provider_mode="live",
                fallback_key="",
                managed_vllm_probe_enabled=True,
            )
            vllm_only_settings.managed_vllm_base_url = vllm_url
            vllm_only_settings.managed_vllm_api_key = "sk-vllm-tidal"
            vllm_only_settings.compatible_bases = [vllm_url]
            degraded_svc = ModelConfigurationService(
                settings=vllm_only_settings,
                lock_user=access.lock_user,
                operation=None,
                settings_input=None,
                owned_service=None,
            )
            degraded_status = degraded_svc.managed_status(user=user)
            assert degraded_status["vllmCircuitOpen"] is True
            assert degraded_status["dualActiveReady"] is False
            assert degraded_status["activeMode"] == "degraded_vllm_cooldown"
            assert needs_vllm_probe(settings, action="agent_chat") is False
            assert needs_vllm_probe(settings, action="section_draft") is True
            assert needs_vllm_probe(vllm_only_settings, action="agent_chat") is True

            # vLLM-only deployment with open circuit raises 503 BEFORE reserving credits
            with pytest.raises(ApiError) as open_vllm_err:
                resolve_service_execution_target(vllm_only_settings, std, action="silicon_run")
            assert open_vllm_err.value.status == 503
            assert open_vllm_err.value.code == "managed_compute_unconfigured"
            with pytest.raises(ApiError) as open_chat_err:
                resolve_service_execution_target(vllm_only_settings, std, action="agent_chat")
            assert open_chat_err.value.status == 503
            assert open_chat_err.value.code == "managed_compute_unconfigured"
            wallet_before_partial = quotas.get_credits(team_id=team.id, user=user, session=session)["wallet"]
            assert wallet_before_partial["balanceCredits"] == 200
            assert wallet_before_partial["reservedCredits"] == 0

            # t = 1059.9 (just before 60s expiry): 0 additional probes, remains on cloud
            fake_now[0] = 1059.9
            assert asyncio.run(refresh_vllm_gateway_health(settings)) is False
            sil_still_down, _, _ = resolve_service_execution_target(settings, std, action="silicon_run")
            sec_still_down, _, _ = resolve_service_execution_target(settings, std, action="section_draft")
            assert sil_still_down["model"] == "deepseek-chat"
            assert sec_still_down["model"] == "deepseek-chat"
            assert build_managed_neural_critic(settings) is None
            assert is_vllm_circuit_open(vllm_url) is True
            assert len(probe_calls) == 1

            # t = 1060.1 (after 60s cooldown expiry, WITHOUT reset_vllm_circuit_state):
            # gateway returns partial catalog {"data": [{"id": "evix-core-14b"}]}
            fake_now[0] = 1060.1
            gateway_state["mode"] = "up"
            gateway_state["models"] = ["evix-core-14b"]
            assert asyncio.run(refresh_vllm_gateway_health(settings)) is True
            assert len(probe_calls) == 2
            assert is_vllm_circuit_open(vllm_url) is False

            prop_cfg, prop_key, _ = resolve_service_execution_target(settings, std, action="questionnaire_proposal")
            assert prop_cfg["model"] == "evix-core-14b"
            assert prop_key == "sk-vllm-tidal"

            sec_partial_cfg, sec_partial_key, _ = resolve_service_execution_target(settings, std, action="section_draft")
            assert sec_partial_cfg["model"] == "deepseek-chat"
            assert sec_partial_key == "sk-cloud-deepseek-key"

            # vLLM-only deployment with partial catalog raises 503 on missing adapter BEFORE reserving credits
            vllm_prop_cfg, _, _ = resolve_service_execution_target(
                vllm_only_settings, std, action="questionnaire_proposal"
            )
            assert vllm_prop_cfg["model"] == "evix-core-14b"
            with pytest.raises(ApiError) as missing_adapter_err:
                resolve_service_execution_target(vllm_only_settings, std, action="section_draft")
            assert missing_adapter_err.value.status == 503
            assert missing_adapter_err.value.code == "managed_compute_unconfigured"
            wallet_after_partial = quotas.get_credits(team_id=team.id, user=user, session=session)["wallet"]
            assert wallet_after_partial["balanceCredits"] == 200
            assert wallet_after_partial["reservedCredits"] == 0

            assert build_managed_neural_critic(settings) is None
            # Within 15s healthy cache TTL: refresh makes 0 additional probes
            assert asyncio.run(refresh_vllm_gateway_health(settings)) is True
            assert len(probe_calls) == 2

            # t = 1076.0 (after 15s healthy TTL): probes again and receives full 5-adapter catalog
            fake_now[0] = 1076.0
            gateway_state["models"] = [
                "evix-core-14b",
                "evix-silicon-14b",
                "evix-writer-v3-14b",
                "evix-humanizer-14b",
                "evix-critic-v2-14b",
            ]
            assert asyncio.run(refresh_vllm_gateway_health(settings)) is True
            assert len(probe_calls) == 3

            sil_up_cfg, sil_up_key, _ = resolve_service_execution_target(settings, std, action="silicon_run")
            assert sil_up_cfg["model"] == "evix-silicon-14b"
            assert sil_up_key == "sk-vllm-tidal"

            sec_std_cfg, sec_std_key, _ = resolve_service_execution_target(settings, std, action="section_draft")
            assert sec_std_cfg["model"] == "evix-writer-v3-14b"
            assert sec_std_key == "sk-vllm-tidal"

            critic_fn = build_managed_neural_critic(settings)
            assert callable(critic_fn)
            assert is_vllm_circuit_open(vllm_url) is False
            assert len(probe_calls) == 3

            recovered_status = svc.managed_status(user=user)
            assert recovered_status["activeMode"] == "dual_active"
            assert recovered_status["dualActiveReady"] is True
            assert recovered_status["vllmCircuitOpen"] is False
    finally:
        reset_vllm_circuit_state()


def test_single_flight_coalescing_generation_guard_and_execution_failure_breaker(monkeypatch):
    for env_key in ("DEEPSEEK_API_KEY", "OPENAI_API_KEY", "DASHSCOPE_API_KEY", "QWEN_API_KEY"):
        monkeypatch.delenv(env_key, raising=False)

    vllm_url = "https://vllm-coalesce.evix.edu.cn/v1"
    reset_vllm_circuit_state()
    try:
        fake_now = [2000.0]
        monkeypatch.setattr(mc, "_monotonic", lambda: fake_now[0])

        engine = _setup_db()
        dual_settings = _make_settings(
            provider_mode="live",
            fallback_key="sk-cloud-deepseek-key",
            managed_vllm_probe_enabled=True,
        )
        dual_settings.managed_vllm_base_url = vllm_url
        dual_settings.managed_vllm_api_key = "sk-vllm-coalesce"
        dual_settings.compatible_bases = [vllm_url]

        probe_calls: list[str] = []
        probe_state: dict[str, object] = {
            "delay": 0.05,
            "started_event": None,
            "release_event": None,
            "models": [
                "evix-core-14b",
                "evix-silicon-14b",
                "evix-writer-v3-14b",
                "evix-humanizer-14b",
                "evix-critic-v2-14b",
            ],
        }

        class _SlowModelsResponse:
            def __init__(self, models: list[str]):
                self.status_code = 200
                self.headers = {"content-type": "application/json"}
                self._payload = json.dumps({"object": "list", "data": [{"id": m} for m in models]}).encode("utf-8")

            async def __aenter__(self):
                return self

            async def __aexit__(self, exc_type, exc, tb):
                return False

            async def aiter_bytes(self):
                started_ev = probe_state["started_event"]
                release_ev = probe_state["release_event"]
                if started_ev is not None:
                    started_ev.set()
                if release_ev is not None:
                    await release_ev.wait()
                elif probe_state["delay"]:
                    await asyncio.sleep(float(probe_state["delay"]))
                yield self._payload

        class _FakeAsyncClient:
            def __init__(self, **kwargs):
                self._kwargs = kwargs

            async def __aenter__(self):
                return self

            async def __aexit__(self, exc_type, exc, tb):
                return False

            def stream(self, method: str, url: str, headers=None):
                assert method == "GET"
                probe_calls.append(url)
                return _SlowModelsResponse(list(probe_state["models"]))

        monkeypatch.setattr(httpx, "AsyncClient", _FakeAsyncClient)

        with DBSession(engine, expire_on_commit=False) as session:
            user, _, _ = _seed_user_team(session)
            access = AccessControl()
            provision_user_managed_services(session, dual_settings, user, lock_user=access.lock_user)
            std = session.execute(
                select(Service).where(Service.user_id == user.id, Service.model == MANAGED_STANDARD_MODEL)
            ).scalar_one()
            byok = Service(
                id=new_id(),
                user_id=user.id,
                label="自配兼容模型",
                provider="compatible",
                base_url=vllm_url,
                model="custom-model",
                max_output_tokens=1024,
                capabilities=["report"],
                revision=1,
            )
            encrypt(dual_settings, byok, "sk-byok-secret-123456")
            session.add(byok)
            session.commit()

            # 1. Cloud-primary agent_chat & BYOK services skip /models probe completely
            assert needs_vllm_probe(dual_settings, action="agent_chat") is False
            assert needs_vllm_probe(dual_settings, action="section_draft", service=byok) is False
            assert needs_vllm_probe(dual_settings, action="section_draft", service=std) is True
            assert asyncio.run(refresh_vllm_gateway_health(dual_settings, action="agent_chat")) is True
            assert len(probe_calls) == 0

            # 2. 3 concurrent refreshes coalesce into strictly 1 /models HTTP call
            async def _gather_three():
                return await asyncio.gather(
                    refresh_vllm_gateway_health(dual_settings, action="full_report_section"),
                    refresh_vllm_gateway_health(dual_settings, action="full_report_section"),
                    refresh_vllm_gateway_health(dual_settings, action="full_report_section"),
                )

            results = asyncio.run(_gather_three())
            assert results == [True, True, True]
            assert len(probe_calls) == 1

            sec_cfg, sec_key, is_managed = resolve_service_execution_target(
                dual_settings, std, action="section_draft"
            )
            assert is_managed is True
            assert sec_cfg["model"] == "evix-writer-v3-14b"
            assert sec_key == "sk-vllm-coalesce"

            # 3. BYOK or cloud failures never trip the managed vLLM circuit; managed vLLM failure trips immediately
            record_managed_execution_failure(sec_cfg, False, "provider_failure")
            assert is_vllm_circuit_open(vllm_url) is False
            record_managed_execution_failure(
                {"provider": "deepseek", "baseUrl": vllm_url}, True, "provider_failure"
            )
            assert is_vllm_circuit_open(vllm_url) is False

            record_managed_execution_failure(sec_cfg, True, "provider_failure")
            assert is_vllm_circuit_open(vllm_url) is True
            fallback_cfg, fallback_key, _ = resolve_service_execution_target(
                dual_settings, std, action="section_draft"
            )
            assert fallback_cfg["model"] == "deepseek-chat"
            assert fallback_key == "sk-cloud-deepseek-key"

            # 4. Generation guard: stale in-flight probe returning 200 OK cannot overwrite a newer failure/cooldown
            fake_now[0] = 2065.0

            async def _run_generation_race():
                started_ev = asyncio.Event()
                release_ev = asyncio.Event()
                probe_state["started_event"] = started_ev
                probe_state["release_event"] = release_ev
                probe_task = asyncio.create_task(
                    refresh_vllm_gateway_health(dual_settings, action="section_draft")
                )
                await started_ev.wait()
                # Newer execution failure bumps generation & opens 60s circuit while probe is mid-flight
                record_managed_execution_failure(sec_cfg, True, "provider_timeout")
                assert is_vllm_circuit_open(vllm_url) is True
                release_ev.set()
                return await probe_task

            race_result = asyncio.run(_run_generation_race())
            assert race_result is False
            assert len(probe_calls) == 2
            assert is_vllm_circuit_open(vllm_url) is True
            still_cloud_cfg, _, _ = resolve_service_execution_target(
                dual_settings, std, action="section_draft"
            )
            assert still_cloud_cfg["model"] == "deepseek-chat"
    finally:
        reset_vllm_circuit_state()


def test_managed_compute_and_quotas_rebind_postgres_rls_after_commit(monkeypatch):
    """After every session.commit() inside quotas/managed_compute, evix.user_id must be rebound before returning."""
    import application.services.managed_compute as mc_mod
    import application.services.quotas as quotas_mod

    engine = _setup_db()
    settings = _make_settings(provider_mode="fixture")
    events: list[tuple[str, str]] = []

    def _record_rls_quotas(session, user_id):
        events.append(("rls_quotas", str(user_id)))

    def _record_rls_mc(session, user_id):
        events.append(("rls_mc", str(user_id)))

    monkeypatch.setattr(quotas_mod, "_bind_rls_user_if_postgres", _record_rls_quotas)
    monkeypatch.setattr(mc_mod, "_bind_rls_if_postgres", _record_rls_mc)

    with DBSession(engine, expire_on_commit=False) as session:
        user, team, project = _seed_user_team(session)
        orig_commit = session.commit

        def _tracked_commit():
            orig_commit()
            events.append(("commit", user.id))

        monkeypatch.setattr(session, "commit", _tracked_commit)

        access = AccessControl()
        events.clear()
        provision_user_managed_services(session, settings, user, lock_user=access.lock_user)
        assert events[-1][0] in ("rls_mc", "rls_quotas") and events[-1][1] == user.id

        svc = session.execute(
            select(Service).where(Service.user_id == user.id, Service.model == MANAGED_FLAGSHIP_MODEL)
        ).scalar_one()

        events.clear()
        res = reserve_managed_credits(
            session,
            settings,
            user,
            service=svc,
            action="questionnaire_proposal",
            operation_key="rls-rebind-op-1",
            project_id=project.id,
        )
        assert res is not None
        commit_positions = [i for i, ev in enumerate(events) if ev[0] == "commit"]
        assert commit_positions, "expected reserve_managed_credits to commit"
        assert any(ev[0] in ("rls_quotas", "rls_mc") and ev[1] == user.id for ev in events[commit_positions[-1] + 1 :])

        events.clear()
        res.settle(session, usage={"inputTokens": 120, "outputTokens": 240})
        commit_positions = [i for i, ev in enumerate(events) if ev[0] == "commit"]
        assert commit_positions
        assert any(ev[0] in ("rls_quotas", "rls_mc") and ev[1] == user.id for ev in events[commit_positions[-1] + 1 :])

        events.clear()
        res2 = reserve_managed_credits(
            session,
            settings,
            user,
            service=svc,
            action="questionnaire_proposal",
            operation_key="rls-rebind-op-2",
            project_id=project.id,
        )
        assert res2 is not None
        events.clear()
        res2.refund(session, reason="upstream_timeout")
        commit_positions = [i for i, ev in enumerate(events) if ev[0] == "commit"]
        assert commit_positions
        assert any(ev[0] in ("rls_quotas", "rls_mc") and ev[1] == user.id for ev in events[commit_positions[-1] + 1 :])

