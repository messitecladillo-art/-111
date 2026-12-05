"""Unit tests for Wave 55 platform-managed compute provisioning, credit metering, and operator vouchers."""
from __future__ import annotations

from datetime import datetime, timezone
from types import SimpleNamespace
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session as DBSession

from application.services.managed_compute import (
    CREDIT_SCHEDULE,
    MANAGED_FLAGSHIP_MODEL,
    MANAGED_SENTINEL_KEY,
    MANAGED_STANDARD_MODEL,
    action_credit_cost,
    create_credit_voucher,
    is_managed_service_row,
    list_credit_vouchers,
    provision_user_managed_services,
    reserve_managed_credits,
    resolve_service_execution_target,
    revoke_credit_voucher,
)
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
from infrastructure.security import decrypt, encrypt
from shared.errors import ApiError


def _make_settings(*, provider_mode: str = "fixture", fallback_key: str = "") -> SimpleNamespace:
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


def test_action_based_hybrid_routing_splits_chat_and_specialized_loras():
    from application.services.managed_compute import build_managed_neural_critic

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
