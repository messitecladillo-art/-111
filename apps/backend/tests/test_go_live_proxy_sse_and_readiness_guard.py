"""Permanent CI guard #87 (CI-BE-87): Go-Live Trusted Reverse-Proxy Chain, Zero-PII Observability, Adaptive SSE & Readiness Probes Guard (Wave 48).

Locks down production go-live hardening contracts across:
- `apps/backend/src/infrastructure/settings.py`
- `apps/backend/src/evix_api/security.py`
- `apps/backend/src/evix_api/routes/auth.py`
- `apps/backend/src/evix_api/routes/surveys.py`
- `apps/backend/src/evix_api/runtime.py`
- `apps/backend/src/evix_api/routes/system.py`
- `apps/backend/src/evix_api/routes/autonomous_agent.py`
- `apps/backend/src/application/worker_loop.py`
- `deploy/Caddyfile`, `deploy/compose.prod.yaml`, `deploy/api.env.example`
- `scripts/check-go-live-readiness.py`
"""
from __future__ import annotations

import ast
import asyncio
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
from types import SimpleNamespace
from typing import Any
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, event, select, text as sql_text
from sqlalchemy.orm import Session as OrmSession, sessionmaker
from sqlalchemy.pool import StaticPool
import yaml

from application import worker_loop as worker_loop_mod
from application.providers import FixtureProvider
from evix_api import runtime as runtime_mod
from evix_api import security as security_mod
from evix_api.app import create_app
from evix_api.routes import autonomous_agent as autonomous_agent_mod
from evix_api.routes import system as system_route_mod
from infrastructure.database.models import (
    AutonomousRun,
    AutonomousRunEvent,
    Base,
    Member,
    Project,
    RateEvent,
    Session as DbSessionModel,
    SurveyRelease,
    SurveyResponse,
    Team,
    User,
    Version,
    now,
)
from infrastructure.security import keyed, random_token
from infrastructure.settings import DEFAULT_TRUSTED_PROXY_CIDRS, Settings
from shared.errors import ApiError
from sqlalchemy.exc import SQLAlchemyError

REPO_ROOT = Path(__file__).resolve().parents[3]
BACKEND_ROOT = REPO_ROOT / "apps" / "backend"
FRONTEND_ROOT = REPO_ROOT / "apps" / "frontend"
READINESS_SCRIPT = REPO_ROOT / "scripts" / "check-go-live-readiness.py"
CADDYFILE_PATH = REPO_ROOT / "deploy" / "Caddyfile"
COMPOSE_PROD_PATH = REPO_ROOT / "deploy" / "compose.prod.yaml"
API_ENV_EXAMPLE_PATH = REPO_ROOT / "deploy" / "api.env.example"

TRUSTED_ORIGIN = "http://127.0.0.1:3180"
CADDY_BRIDGE_IP = "172.18.0.5"
UNTRUSTED_PUBLIC_IP = "203.0.113.9"

TEAM_ID = "11111111-8787-4111-8111-111111111111"
PROJECT_ID = "33333333-8787-4333-8333-333333333331"
OWNER_ID = "aaaaaaaa-8787-4aaa-8aaa-aaaaaaaaaaaa"
RUN_ID_COMPLETED = "55555555-8787-4555-8555-555555555551"
RUN_ID_RUNNING = "55555555-8787-4555-8555-555555555552"

_LEAK_PATH_OR_TRACE_RE = re.compile(
    r"Traceback\s*\(most recent call last\)"
    r"|File\s+\"[^\"]+\",\s*line\s+\d+"
    r"|(?:[A-Za-z]:[\\/][^\s\"'<>]+)"
    r"|(?:/(?:Users|home|var|tmp|etc|opt|private|root|srv)/[^\s\"'<>]+)"
)
_SERVER_TIMING_RE = re.compile(r"^app;dur=(\d+(?:\.\d+)?)$")
_MINTED_REQ_ID_RE = re.compile(r"^req-[0-9a-f]{24}$")


class _NoopSqlEvent:
    @staticmethod
    def listen(*_args: Any, **_kwargs: Any) -> None:
        return None

    @staticmethod
    def remove(*_args: Any, **_kwargs: Any) -> None:
        return None


def _make_sqlite_engine(db_path: Path | None = None):
    if db_path is not None:
        engine = create_engine(
            f"sqlite:///{db_path.as_posix()}",
            connect_args={"check_same_thread": False},
        )
    else:
        engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )

    def _on_connect(dbapi_conn, _rec):
        dbapi_conn.create_function("set_config", 3, lambda _k, val, _l: val)
        dbapi_conn.create_function("pg_advisory_xact_lock", 1, lambda _lock_id: 1)

    event.listen(engine, "connect", _on_connect)
    Base.metadata.create_all(engine)
    return engine


def _make_settings(tmp_path: Path, **overrides: Any) -> Settings:
    payload: dict[str, Any] = {
        "mode": "local_test",
        "database_url": "postgresql+psycopg://evix_app:cibe87_guard_pw@127.0.0.1:55432/evix_prod",
        "allowed_origins": [TRUSTED_ORIGIN],
        "invited_emails": [
            "owner@example.test",
            "member@example.test",
        ],
        "auth_secret": "4d5e6f708192a3b4c5d6e7f8091a2b3c" * 2,
        "keyring": {"v1": "8b7c6d5e4f30211203f4e5d6c7b8a901" * 2},
        "mail_mode": "fixture",
        "provider_mode": "fixture",
        "mailbox_dir": tmp_path / "mailbox-cibe87",
        "object_store_dir": tmp_path / "object-store-cibe87",
        "sav_temp_dir": tmp_path / "sav-cibe87",
        "preflight_temp_dir": tmp_path / "preflight-cibe87",
        "latex_compiler": "",
    }
    payload.update(overrides)
    return Settings(**payload)


def _make_mock_request(
    peer_host: str | None,
    headers: dict[str, str] | None = None,
    settings: Any = None,
) -> Any:
    raw_headers = [
        (k.lower().encode("latin-1"), v.encode("latin-1"))
        for k, v in (headers or {}).items()
    ]
    scope = {
        "type": "http",
        "method": "GET",
        "path": "/api/session",
        "headers": raw_headers,
        "client": (peer_host, 52400) if peer_host is not None else None,
        "app": SimpleNamespace(state=SimpleNamespace(settings=settings)),
    }
    return Request(scope)


def _build_full_test_app(tmp_path: Path, monkeypatch, **setting_overrides: Any):
    engine = _make_sqlite_engine()
    settings = _make_settings(tmp_path, **setting_overrides)
    ts_utc = now()
    ts_naive = ts_utc.replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts_naive)
    monkeypatch.setattr("evix_api.routes.uploads.event", _NoopSqlEvent)
    monkeypatch.setattr("evix_api.routes.uploads.now", lambda: ts_utc)

    async def _noop_mail(_cid: str, _email: str, _code: str) -> None:
        return None

    cookie_token = "cibe87-owner-session-token-0001"
    csrf_token = "cibe87-owner-csrf-token-0001"

    with OrmSession(engine, expire_on_commit=False) as session:
        owner = User(id=OWNER_ID, email="owner@example.test", created_at=ts_utc)
        team = Team(id=TEAM_ID, name="上线门禁核验团队")
        member = Member(team_id=TEAM_ID, user_id=OWNER_ID, role="owner")
        project = Project(
            id=PROJECT_ID,
            team_id=TEAM_ID,
            title="社区助餐服务上线前全链路核验",
            revision=1,
            questionnaire_revision=1,
            created_at=ts_utc,
        )
        sess_row = DbSessionModel(
            token_hash=keyed(settings, "session/v1", cookie_token),
            user_id=OWNER_ID,
            csrf=csrf_token,
            expires_at=ts_naive + timedelta(days=7),
        )
        q_design = {
            "title": "社区助餐满意度调查问卷",
            "objective": "评估助餐网点供餐品质与补贴知晓度",
            "population": "辖区60周岁及以上常住居民",
            "introduction": "您好，本问卷匿名开展学术统计调查，感谢您的支持。",
            "questions": [
                {
                    "id": "q1",
                    "variable": "Q1",
                    "text": "您近一个月在社区食堂就餐的频次为",
                    "type": "single",
                    "purpose": "behavior",
                    "construct": "就餐频次",
                    "required": True,
                    "reverse": False,
                    "min": None,
                    "max": None,
                    "minLabel": "",
                    "maxLabel": "",
                    "choices": [
                        {"code": "1", "label": "每周3次及以上"},
                        {"code": "2", "label": "每周1至2次"},
                    ],
                    "condition": None,
                    "researchQuestion": "核查实际就餐频率",
                    "decisionUse": "测算窗口备餐规模",
                }
            ],
        }
        q_ver = Version(
            id="77777777-8787-4777-8777-777777777771",
            project_id=PROJECT_ID,
            revision=1,
            created_by=OWNER_ID,
            design=q_design,
            design_hash="a" * 64,
            created_at=ts_utc,
        )
        survey_token = random_token()
        release = SurveyRelease(
            id="88888888-8787-4888-8888-888888888881",
            project_id=PROJECT_ID,
            version_id=q_ver.id,
            questionnaire_revision=1,
            token=survey_token,
            public_design={
                "title": q_design["title"],
                "introduction": q_design["introduction"],
                "questions": [
                    {
                        "id": "q1",
                        "text": q_design["questions"][0]["text"],
                        "type": "single",
                        "required": True,
                        "choices": q_design["questions"][0]["choices"],
                        "min": None,
                        "max": None,
                        "minLabel": "",
                        "maxLabel": "",
                        "condition": None,
                    }
                ],
            },
            classification="synthetic",
            revision=1,
            status="open",
            response_count=0,
            response_bytes=0,
            max_responses=100,
            per_ip_limit=1,
            quota_rules=[],
            created_at=ts_utc,
        )
        run_done = AutonomousRun(
            id=RUN_ID_COMPLETED,
            project_id=PROJECT_ID,
            created_by=OWNER_ID,
            idempotency_key="99999999-8787-4999-8999-999999999991",
            status="completed",
            lease_mode="pi_autonomous",
            dataset_mode="inline",
            goal="检验助餐服务满意度驱动因素",
            geography="杭州市",
            budget_cap=16,
            used_calls=3,
            checkpoint_json={"step": 3},
            epistemic_graph_json={"nodes": [], "edges": []},
            revision=2,
            created_at=ts_utc,
            updated_at=ts_utc,
        )
        run_live = AutonomousRun(
            id=RUN_ID_RUNNING,
            project_id=PROJECT_ID,
            created_by=OWNER_ID,
            idempotency_key="99999999-8787-4999-8999-999999999992",
            status="running",
            lease_mode="pi_autonomous",
            dataset_mode="inline",
            goal="实时跟踪多阶段回归估计事件流",
            geography="杭州市",
            budget_cap=16,
            used_calls=1,
            checkpoint_json={"step": 1},
            epistemic_graph_json={"nodes": [], "edges": []},
            revision=1,
            created_at=ts_utc,
            updated_at=ts_utc,
        )
        session.add_all([owner, team, member, project, sess_row, q_ver, release, run_done, run_live])
        session.flush()
        for seq_idx, (ev_type, summary_txt) in enumerate(
            [
                ("run_started", "已启动自主实证检验流程。"),
                ("thought", "正在核对四阶清洗后有效样本分母。"),
                ("completed", "已完成多元回归与稳健标准误核验。"),
            ],
            start=1,
        ):
            session.add(
                AutonomousRunEvent(
                    id=str(uuid4()),
                    run_id=RUN_ID_COMPLETED,
                    project_id=PROJECT_ID,
                    created_by=OWNER_ID,
                    seq=seq_idx,
                    event_type=ev_type,
                    payload_json={"summary": summary_txt},
                    created_at=ts_utc,
                )
            )
        session.commit()

    app = create_app(
        settings=settings,
        mail=_noop_mail,
        provider=FixtureProvider(),
        engine=engine,
    )
    return {
        "app": app,
        "engine": engine,
        "settings": settings,
        "cookie": cookie_token,
        "csrf": csrf_token,
        "survey_token": survey_token,
        "release_id": "88888888-8787-4888-8888-888888888881",
    }


# ============================================================================
# Section 1: Reverse-Proxy Client IP Trust Chain, Anti-Spoofing & Settings Bounds
# ============================================================================


def test_01_default_trusted_proxy_cidrs_and_max_ip_buckets_constants():
    expected = (
        "127.0.0.1/32",
        "::1/128",
        "10.0.0.0/8",
        "172.16.0.0/12",
        "192.168.0.0/16",
    )
    assert DEFAULT_TRUSTED_PROXY_CIDRS == expected
    assert security_mod.DEFAULT_TRUSTED_PROXY_CIDRS == expected
    assert security_mod.MAX_IP_BUCKETS == 8192


def test_02_caddy_container_peer_resolves_x_real_ip(tmp_path: Path):
    settings = _make_settings(tmp_path)
    req = _make_mock_request(
        CADDY_BRIDGE_IP,
        {"X-Real-IP": "198.51.100.42"},
        settings=settings,
    )
    assert security_mod.resolve_trusted_client_ip(req, settings) == "198.51.100.42"


def test_03_caddy_container_peer_resolves_rightmost_untrusted_xff_defeating_prepended_spoof(tmp_path: Path):
    settings = _make_settings(tmp_path)
    # Attacker prepends 1.2.3.4; campus/cloud edge appends true client 203.0.113.77; internal hop 10.1.2.3 forwards to Caddy
    req = _make_mock_request(
        CADDY_BRIDGE_IP,
        {
            "X-Forwarded-For": "1.2.3.4, 203.0.113.77, 10.1.2.3",
            "X-Real-IP": "10.1.2.3",
        },
        settings=settings,
    )
    assert security_mod.resolve_trusted_client_ip(req, settings) == "203.0.113.77"


def test_04_ipv4_mapped_ipv6_and_public_ipv6_addresses_canonicalized(tmp_path: Path):
    settings = _make_settings(tmp_path)
    req_v4_mapped = _make_mock_request(
        "::ffff:172.18.0.5",
        {"X-Real-IP": "::ffff:198.51.100.88"},
        settings=settings,
    )
    assert security_mod.resolve_trusted_client_ip(req_v4_mapped, settings) == "198.51.100.88"

    req_v6 = _make_mock_request(
        CADDY_BRIDGE_IP,
        {"X-Forwarded-For": "2001:db8:85a3::8a2e:370:7334"},
        settings=settings,
    )
    assert security_mod.resolve_trusted_client_ip(req_v6, settings) == "2001:db8:85a3::8a2e:370:7334"


def test_05_intranet_campus_client_behind_trusted_proxy_preserves_per_client_isolation(tmp_path: Path):
    settings = _make_settings(tmp_path)
    req_a = _make_mock_request(CADDY_BRIDGE_IP, {"X-Forwarded-For": "10.24.8.19, 172.18.0.5"}, settings=settings)
    req_b = _make_mock_request(CADDY_BRIDGE_IP, {"X-Real-IP": "10.24.8.20"}, settings=settings)
    assert security_mod.resolve_trusted_client_ip(req_a, settings) == "10.24.8.19"
    assert security_mod.resolve_trusted_client_ip(req_b, settings) == "10.24.8.20"


def test_06_untrusted_public_peer_spoofing_xff_and_x_real_ip_is_completely_ignored(tmp_path: Path):
    settings = _make_settings(tmp_path)
    req = _make_mock_request(
        UNTRUSTED_PUBLIC_IP,
        {
            "X-Real-IP": "198.51.100.1",
            "X-Forwarded-For": "8.8.8.8, 1.1.1.1, 198.51.100.2",
        },
        settings=settings,
    )
    assert security_mod.resolve_trusted_client_ip(req, settings) == UNTRUSTED_PUBLIC_IP


def test_07_empty_trusted_proxy_cidrs_treats_even_private_peers_as_untrusted(tmp_path: Path):
    settings = _make_settings(tmp_path, trusted_proxy_cidrs=[])
    req = _make_mock_request(
        CADDY_BRIDGE_IP,
        {"X-Real-IP": "198.51.100.55", "X-Forwarded-For": "198.51.100.55"},
        settings=settings,
    )
    assert security_mod.resolve_trusted_client_ip(req, settings) == CADDY_BRIDGE_IP


def test_08_malformed_and_injected_ip_headers_safely_rejected(tmp_path: Path):
    settings = _make_settings(tmp_path)
    req_mixed = _make_mock_request(
        CADDY_BRIDGE_IP,
        {
            "X-Forwarded-For": "1.2.3.4; DROP TABLE users, not-an-ip, 198.51.100.66, " + ("9" * 80),
            "X-Real-IP": "bad-host-token",
        },
        settings=settings,
    )
    assert security_mod.resolve_trusted_client_ip(req_mixed, settings) == "198.51.100.66"

    req_all_garbage = _make_mock_request(
        CADDY_BRIDGE_IP,
        {
            "X-Forwarded-For": "evil_payload, :::invalid:::, 999.999.999.999",
            "X-Real-IP": "sqlmap' OR '1'='1",
        },
        settings=settings,
    )
    assert security_mod.resolve_trusted_client_ip(req_all_garbage, settings) == CADDY_BRIDGE_IP

    req_no_peer = _make_mock_request(None, {"X-Real-IP": "198.51.100.77"}, settings=settings)
    assert security_mod.resolve_trusted_client_ip(req_no_peer, settings) == "unknown"


def test_09_auth_code_behind_shared_caddy_ip_isolates_per_client_ip_rate_limits(tmp_path: Path, monkeypatch):
    ctx = _build_full_test_app(tmp_path, monkeypatch)
    with TestClient(ctx["app"], client=(CADDY_BRIDGE_IP, 51000)) as client:
        # Exhaust the 20/min IP rate limit for attacker IP 198.51.100.200 using distinct emails
        for idx in range(20):
            resp = client.post(
                "/api/auth/code",
                json={"email": f"attacker{idx}@pku.edu.cn"},
                headers={"Origin": TRUSTED_ORIGIN, "X-Real-IP": "198.51.100.200"},
            )
            assert resp.status_code == 202, f"Expected 202 on call {idx}, got {resp.status_code}: {resp.text}"

        blocked = client.post(
            "/api/auth/code",
            json={"email": "attacker20@pku.edu.cn"},
            headers={"Origin": TRUSTED_ORIGIN, "X-Real-IP": "198.51.100.200"},
        )
        assert blocked.status_code == 429
        assert blocked.json()["error"]["code"] == "email_rate_limit"

        # Honest user behind the exact same Caddy container IP 172.18.0.5 is NOT collateral-blocked
        honest = client.post(
            "/api/auth/code",
            json={"email": "honest.student@zju.edu.cn"},
            headers={"Origin": TRUSTED_ORIGIN, "X-Real-IP": "198.51.100.201"},
        )
        assert honest.status_code == 202
        assert "challengeId" in honest.json()


def test_10_auth_code_untrusted_direct_peer_cannot_bypass_ip_limit_via_forged_headers(tmp_path: Path, monkeypatch):
    ctx = _build_full_test_app(tmp_path, monkeypatch)
    with TestClient(ctx["app"], client=(UNTRUSTED_PUBLIC_IP, 51001)) as client:
        for idx in range(20):
            resp = client.post(
                "/api/auth/code",
                json={"email": f"spoof{idx}@fudan.edu.cn"},
                headers={
                    "Origin": TRUSTED_ORIGIN,
                    "X-Real-IP": f"198.51.100.{idx + 1}",
                    "X-Forwarded-For": f"192.0.2.{idx + 1}",
                },
            )
            assert resp.status_code == 202

        # 21st request with yet another forged X-Real-IP/XFF is still bucketed on 203.0.113.9 -> 429
        blocked = client.post(
            "/api/auth/code",
            json={"email": "spoof21@fudan.edu.cn"},
            headers={
                "Origin": TRUSTED_ORIGIN,
                "X-Real-IP": "198.51.100.250",
                "X-Forwarded-For": "192.0.2.250",
            },
        )
        assert blocked.status_code == 429
        assert blocked.json()["error"]["code"] == "email_rate_limit"


def test_11_public_survey_submit_behind_caddy_computes_distinct_ip_hmac_and_enforces_per_ip_limit(
    tmp_path: Path, monkeypatch
):
    ctx = _build_full_test_app(tmp_path, monkeypatch)
    token = ctx["survey_token"]
    release_id = ctx["release_id"]
    settings = ctx["settings"]

    with TestClient(ctx["app"], client=(CADDY_BRIDGE_IP, 51002)) as client:
        r1 = client.post(
            f"/api/surveys/{token}/responses",
            json={"idempotencyKey": str(uuid4()), "answers": {"q1": "1"}, "durationMs": 28000},
            headers={"Origin": TRUSTED_ORIGIN, "X-Real-IP": "198.51.100.11"},
        )
        assert r1.status_code == 201, r1.text

        # Second respondent from different real IP behind same Caddy container succeeds (perIpLimit=1)
        r2 = client.post(
            f"/api/surveys/{token}/responses",
            json={"idempotencyKey": str(uuid4()), "answers": {"q1": "2"}, "durationMs": 31000},
            headers={"Origin": TRUSTED_ORIGIN, "X-Real-IP": "198.51.100.12"},
        )
        assert r2.status_code == 201, r2.text

        # Duplicate submission from 198.51.100.11 hits perIpLimit=1 -> 429 survey_ip_rate_limit
        r1_dup = client.post(
            f"/api/surveys/{token}/responses",
            json={"idempotencyKey": str(uuid4()), "answers": {"q1": "2"}, "durationMs": 25000},
            headers={"Origin": TRUSTED_ORIGIN, "X-Real-IP": "198.51.100.11"},
        )
        assert r1_dup.status_code == 429
        assert r1_dup.json()["error"]["code"] == "survey_ip_rate_limit"

    with OrmSession(ctx["engine"]) as session:
        rows = list(
            session.scalars(
                select(SurveyResponse)
                .where(SurveyResponse.release_id == release_id)
                .order_by(SurveyResponse.created_at.asc(), SurveyResponse.id.asc())
            ).all()
        )
        assert len(rows) == 2
        expected_hmac_1 = keyed(settings, f"survey-ip/v1:{release_id}", "198.51.100.11")
        expected_hmac_2 = keyed(settings, f"survey-ip/v1:{release_id}", "198.51.100.12")
        assert {rows[0].ip_hmac, rows[1].ip_hmac} == {expected_hmac_1, expected_hmac_2}
        assert expected_hmac_1 != expected_hmac_2


def test_12_public_survey_submit_untrusted_peer_cannot_spoof_x_real_ip_to_bypass_per_ip_limit(
    tmp_path: Path, monkeypatch
):
    ctx = _build_full_test_app(tmp_path, monkeypatch)
    token = ctx["survey_token"]

    with TestClient(ctx["app"], client=(UNTRUSTED_PUBLIC_IP, 51003)) as client:
        first = client.post(
            f"/api/surveys/{token}/responses",
            json={"idempotencyKey": str(uuid4()), "answers": {"q1": "1"}, "durationMs": 26000},
            headers={"Origin": TRUSTED_ORIGIN, "X-Real-IP": "198.51.100.91"},
        )
        assert first.status_code == 201

        second = client.post(
            f"/api/surveys/{token}/responses",
            json={"idempotencyKey": str(uuid4()), "answers": {"q1": "2"}, "durationMs": 27000},
            headers={"Origin": TRUSTED_ORIGIN, "X-Real-IP": "198.51.100.92"},
        )
        assert second.status_code == 429
        assert second.json()["error"]["code"] == "survey_ip_rate_limit"


def test_13_security_middleware_429_emits_retry_after_and_ratelimit_headers():
    mini_app = FastAPI()
    prod_like_settings = SimpleNamespace(
        mode="production",
        trusted_proxy_cidrs=list(DEFAULT_TRUSTED_PROXY_CIDRS),
    )
    runtime_mod.install_boundary_guard(mini_app)
    security_mod.install_security_middleware(mini_app, prod_like_settings)

    @mini_app.get("/api/ping")
    def _ping():
        return {"ok": True}

    @mini_app.get("/api/health")
    def _health():
        return {"status": "ok"}

    @mini_app.get("/api/health/ready")
    def _ready():
        return {"status": "ready"}

    with TestClient(mini_app, client=(CADDY_BRIDGE_IP, 51010)) as client:
        first = client.get("/api/ping", headers={"X-Real-IP": "198.51.100.180"})
        assert first.status_code == 200
        assert first.headers["X-RateLimit-Limit"] == "240"
        assert first.headers["X-RateLimit-Remaining"] == "239"

        for _ in range(239):
            r = client.get("/api/ping", headers={"X-Real-IP": "198.51.100.180"})
            assert r.status_code == 200
        assert r.headers["X-RateLimit-Remaining"] == "0"

        throttled = client.get("/api/ping", headers={"X-Real-IP": "198.51.100.180"})
        assert throttled.status_code == 429
        assert throttled.json()["error"]["code"] == "rate_limited"
        retry_after = int(throttled.headers["Retry-After"])
        assert 1 <= retry_after <= 60
        assert throttled.headers["X-RateLimit-Limit"] == "240"
        assert throttled.headers["X-RateLimit-Remaining"] == "0"
        assert throttled.headers["X-Content-Type-Options"] == "nosniff"
        assert throttled.headers["X-Robots-Tag"] == "noindex, nofollow, noarchive"

        # Different client IP behind same Caddy bridge remains unaffected
        other_ip = client.get("/api/ping", headers={"X-Real-IP": "198.51.100.181"})
        assert other_ip.status_code == 200
        assert other_ip.headers["X-RateLimit-Remaining"] == "239"


def test_14_health_and_health_ready_exempt_from_ip_rate_limiter_even_when_throttled(tmp_path: Path, monkeypatch):
    ctx = _build_full_test_app(tmp_path, monkeypatch)
    with TestClient(ctx["app"], client=(CADDY_BRIDGE_IP, 51011)) as client:
        # local_test rate limit is 600 req / 60s
        for _ in range(600):
            res = client.get("/api/session", headers={"X-Real-IP": "198.51.100.240"})
            assert res.status_code == 200

        blocked = client.get("/api/session", headers={"X-Real-IP": "198.51.100.240"})
        assert blocked.status_code == 429

        # Both liveness and deep readiness probes remain 100% exempt for the throttled IP
        h1 = client.get("/api/health", headers={"X-Real-IP": "198.51.100.240"})
        h2 = client.get("/api/health/ready", headers={"X-Real-IP": "198.51.100.240"})
        assert h1.status_code == 200
        assert h2.status_code == 200
        assert "X-RateLimit-Limit" not in h1.headers
        assert "X-RateLimit-Limit" not in h2.headers


def test_15_security_middleware_lru_bucket_cap_8192_prevents_memory_exhaustion():
    mini_app = FastAPI()
    settings = SimpleNamespace(
        mode="production",
        trusted_proxy_cidrs=list(DEFAULT_TRUSTED_PROXY_CIDRS),
    )
    security_mod.install_security_middleware(mini_app, settings)

    # Locate the closure OrderedDict `ip_buckets` inside the installed middleware function
    captured_buckets = None
    for mw in mini_app.user_middleware:
        dispatch_fn = mw.kwargs.get("dispatch")
        for cell in getattr(dispatch_fn, "__closure__", None) or ():
            val = cell.cell_contents
            if isinstance(val, dict):
                captured_buckets = val
                break
    assert captured_buckets is not None, "Expected ip_buckets OrderedDict in security middleware closure"

    @mini_app.get("/api/light")
    def _light():
        return {"ok": True}

    with TestClient(mini_app, client=(CADDY_BRIDGE_IP, 51012)) as client:
        # Touch 198.18.0.1 first, then flood 8,250 unique IPs -> 198.18.0.1 is evicted while size stays <= 8192
        for idx in range(8250):
            octet_2 = (idx >> 8) & 0xFF
            octet_3 = (idx & 0xFF)
            ip_str = f"198.18.{octet_2}.{octet_3}"
            resp = client.get("/api/light", headers={"X-Real-IP": ip_str})
            assert resp.status_code == 200

        assert len(captured_buckets) == security_mod.MAX_IP_BUCKETS
        assert "198.18.0.0" not in captured_buckets
        assert "198.18.32.57" in captured_buckets


def test_16_settings_trusted_proxy_cidrs_normalization_dedup_and_validation(tmp_path: Path):
    s = _make_settings(
        tmp_path,
        trusted_proxy_cidrs=["172.18.0.5/12", "10.0.0.1/8", "172.16.0.0/12", " ::1/128 "],
    )
    assert s.trusted_proxy_cidrs == ["172.16.0.0/12", "10.0.0.0/8", "::1/128"]

    with pytest.raises(ValueError, match="Invalid trusted proxy CIDR"):
        _make_settings(tmp_path, trusted_proxy_cidrs=["not-a-cidr"])

    with pytest.raises(ValueError, match="Invalid trusted proxy CIDR"):
        _make_settings(tmp_path, trusted_proxy_cidrs=["   "])

    with pytest.raises(ValueError, match="at most 32"):
        _make_settings(tmp_path, trusted_proxy_cidrs=[f"10.{i}.0.0/16" for i in range(33)])


def test_17_settings_db_pool_bounds_and_strict_boolean_rejection(tmp_path: Path):
    defaults = _make_settings(tmp_path)
    assert defaults.db_pool_size == 10
    assert defaults.db_max_overflow == 10
    assert defaults.db_pool_recycle_seconds == 1800
    assert defaults.db_pool_timeout_seconds == 5

    extremes = _make_settings(
        tmp_path,
        db_pool_size=100,
        db_max_overflow=0,
        db_pool_recycle_seconds=60,
        db_pool_timeout_seconds=60,
    )
    assert extremes.db_pool_size == 100
    assert extremes.db_max_overflow == 0

    for bad_kwargs in (
        {"db_pool_size": 0},
        {"db_pool_size": 101},
        {"db_max_overflow": -1},
        {"db_max_overflow": 101},
        {"db_pool_recycle_seconds": 59},
        {"db_pool_recycle_seconds": 86401},
        {"db_pool_timeout_seconds": 0},
        {"db_pool_timeout_seconds": 61},
        {"db_pool_size": True},
        {"db_max_overflow": False},
        {"db_pool_recycle_seconds": True},
        {"db_pool_timeout_seconds": False},
    ):
        with pytest.raises(ValueError, match="Invalid database connection pool bounds"):
            _make_settings(tmp_path, **bad_kwargs)


def test_18_managed_postgres_engine_wires_pool_bounds_and_connect_timeout(tmp_path: Path, monkeypatch):
    captured: dict[str, Any] = {}

    def _fake_create_engine(url: str, **kwargs: Any):
        captured["url"] = url
        captured["kwargs"] = kwargs
        return "sentinel-pg-engine"

    monkeypatch.setattr(runtime_mod, "create_engine", _fake_create_engine)
    settings = _make_settings(
        tmp_path,
        db_pool_size=16,
        db_max_overflow=24,
        db_pool_recycle_seconds=900,
        db_pool_timeout_seconds=7,
    )
    built = runtime_mod._build_managed_engine(settings)
    assert built == "sentinel-pg-engine"
    assert captured["kwargs"]["pool_pre_ping"] is True
    assert captured["kwargs"]["pool_size"] == 16
    assert captured["kwargs"]["max_overflow"] == 24
    assert captured["kwargs"]["pool_recycle"] == 900
    assert captured["kwargs"]["pool_timeout"] == 7
    assert captured["kwargs"]["connect_args"] == {"connect_timeout": 7}
    assert captured["kwargs"]["hide_parameters"] is True


# ============================================================================
# Section 2: Zero-PII Observability Headers, Deep `/api/health/ready` & Worker Heartbeat
# ============================================================================


def test_19_resolve_safe_request_id_echoes_valid_and_recasts_unsafe_values():
    valid_id = "trace-20261202_AB.node-09"
    assert runtime_mod.resolve_safe_request_id(valid_id) == valid_id

    for unsafe in (
        None,
        "",
        "short7",
        "x" * 65,
        "student@zju.edu.cn",
        "bad\r\nSet-Cookie: evil=1",
        "spaces not allowed 1234",
        "<script>alert(1)</script>",
        "中文请求号12345678",
    ):
        minted = runtime_mod.resolve_safe_request_id(unsafe)
        assert _MINTED_REQ_ID_RE.fullmatch(minted), f"Expected safe minted req-* ID for {unsafe!r}, got {minted!r}"


def test_20_x_request_id_and_server_timing_emitted_on_2xx_4xx_403_and_5xx(tmp_path: Path, monkeypatch):
    ctx = _build_full_test_app(tmp_path, monkeypatch)
    app = ctx["app"]

    @app.get("/api/_cibe87_500_api_error")
    def _api_err_500():
        raise ApiError(500, "internal_error", "C:\\Users\\secret\\pgpass internal failure details")

    @app.get("/api/_cibe87_503_db_error")
    def _db_err_503():
        raise SQLAlchemyError("C:\\Users\\secret\\pgpass database connection dropped")

    @app.get("/api/_cibe87_unhandled_crash")
    def _unhandled_crash():
        raise RuntimeError("C:\\Users\\secret\\pgpass raw crash")

    with TestClient(app, raise_server_exceptions=False) as client:
        # 200 OK with valid inbound X-Request-Id
        r_200 = client.get("/api/health", headers={"X-Request-Id": "req-valid-client-0001"})
        assert r_200.status_code == 200
        assert r_200.headers["X-Request-Id"] == "req-valid-client-0001"
        assert _SERVER_TIMING_RE.fullmatch(r_200.headers["Server-Timing"])

        # 401 JSON error (buffered & scrubbed path in BoundaryErrorHygieneMiddleware) with injected X-Request-Id
        r_401 = client.get("/api/invites", headers={"X-Request-Id": "inject\r\nHeader:1"})
        assert r_401.status_code == 401
        assert _MINTED_REQ_ID_RE.fullmatch(r_401.headers["X-Request-Id"])
        assert _SERVER_TIMING_RE.fullmatch(r_401.headers["Server-Timing"])

        # 403 anti-scraper block
        r_403 = client.get("/api/session", headers={"User-Agent": "sqlmap/1.8"})
        assert r_403.status_code == 403
        assert _MINTED_REQ_ID_RE.fullmatch(r_403.headers["X-Request-Id"])
        assert _SERVER_TIMING_RE.fullmatch(r_403.headers["Server-Timing"])

        # 500 & 503 ASGI-handled 5xx errors -> echo X-Request-Id + Server-Timing + zero path leak
        r_500 = client.get("/api/_cibe87_500_api_error", headers={"X-Request-Id": "req-500-probe-abcd1234"})
        assert r_500.status_code == 500
        assert r_500.headers["X-Request-Id"] == "req-500-probe-abcd1234"
        assert _SERVER_TIMING_RE.fullmatch(r_500.headers["Server-Timing"])
        assert r_500.headers["Cache-Control"] == "no-store"
        assert not _LEAK_PATH_OR_TRACE_RE.search(r_500.text)
        assert "pgpass" not in r_500.text

        r_503 = client.get("/api/_cibe87_503_db_error", headers={"X-Request-Id": "req-503-probe-abcd1234"})
        assert r_503.status_code == 503
        assert r_503.headers["X-Request-Id"] == "req-503-probe-abcd1234"
        assert _SERVER_TIMING_RE.fullmatch(r_503.headers["Server-Timing"])
        assert "pgpass" not in r_503.text

        # Unhandled exception hitting outermost ServerErrorMiddleware -> hardened security headers & zero leak
        r_crash = client.get("/api/_cibe87_unhandled_crash")
        assert r_crash.status_code == 500
        assert r_crash.headers["Cache-Control"] == "no-store"
        assert r_crash.headers["X-Content-Type-Options"] == "nosniff"
        assert r_crash.headers["X-Frame-Options"] == "DENY"
        assert r_crash.headers["X-Robots-Tag"] == "noindex, nofollow, noarchive"
        assert not _LEAK_PATH_OR_TRACE_RE.search(r_crash.text)
        assert "pgpass" not in r_crash.text


def test_21_health_ready_returns_200_ready_without_auth_and_cleans_probe_files(tmp_path: Path, monkeypatch):
    ctx = _build_full_test_app(tmp_path, monkeypatch)
    store_dir = Path(ctx["settings"].object_store_dir)

    with TestClient(ctx["app"]) as client:
        resp = client.get("/api/health/ready")
        assert resp.status_code == 200
        assert resp.headers["Cache-Control"] == "no-store"
        body = resp.json()
        assert body["status"] == "ready"
        assert body["database"] == "ok"
        assert isinstance(body["databaseLatencyMs"], (int, float)) and body["databaseLatencyMs"] >= 0
        assert body["schema"] == "skipped"
        assert body["objectStore"] == "ok"
        assert body["mode"] == "local_test"
        assert not _LEAK_PATH_OR_TRACE_RE.search(resp.text)
        assert str(store_dir) not in resp.text

    leftover_probes = list(store_dir.glob(".ready-probe-*"))
    assert leftover_probes == [], f"Expected zero leftover readiness probe files, found {leftover_probes}"


def test_22_health_ready_returns_503_degraded_when_database_fails_with_zero_path_leak(tmp_path: Path, monkeypatch):
    ctx = _build_full_test_app(tmp_path, monkeypatch)

    def _broken_connect(*_args: Any, **_kwargs: Any):
        raise RuntimeError("/var/lib/postgresql/data/pg_hba.conf connection refused")

    monkeypatch.setattr(ctx["engine"], "connect", _broken_connect)

    with TestClient(ctx["app"]) as client:
        resp = client.get("/api/health/ready")
        assert resp.status_code == 503
        assert resp.headers["Cache-Control"] == "no-store"
        body = resp.json()
        assert body["status"] == "degraded"
        assert body["database"] == "unavailable"
        assert body["objectStore"] == "ok"
        assert not _LEAK_PATH_OR_TRACE_RE.search(resp.text)
        assert "pg_hba" not in resp.text


def test_23_health_ready_returns_503_degraded_when_object_store_unwritable(tmp_path: Path, monkeypatch):
    blocking_file = tmp_path / "blocked-store-file"
    blocking_file.write_text("not-a-directory", encoding="utf-8")
    ctx = _build_full_test_app(tmp_path, monkeypatch, object_store_dir=blocking_file / "nested")

    with TestClient(ctx["app"]) as client:
        resp = client.get("/api/health/ready")
        assert resp.status_code == 503
        body = resp.json()
        assert body["status"] == "degraded"
        assert body["database"] == "ok"
        assert body["objectStore"] == "unavailable"
        assert not _LEAK_PATH_OR_TRACE_RE.search(resp.text)
        assert "blocked-store-file" not in resp.text


def test_24_health_ready_production_mode_verifies_alembic_schema_alignment(tmp_path: Path):
    engine = _make_sqlite_engine()
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)

    def _db():
        with SessionLocal() as s:
            yield s

    prod_settings = SimpleNamespace(
        mode="production",
        provider_mode="live",
        net_exam_bank_path=None,
        object_store_dir=tmp_path / "prod-obj-store",
    )
    mini_app = FastAPI()
    system_route_mod.register_routes(
        mini_app,
        settings=prod_settings,
        db=_db,
        auth=lambda: None,
        session_user=lambda _req, _sess, required=True: (None, None),
    )

    with engine.begin() as conn:
        conn.execute(sql_text("CREATE TABLE alembic_version (version_num VARCHAR(64) NOT NULL)"))
        conn.execute(sql_text("INSERT INTO alembic_version (version_num) VALUES (:v)"), {"v": "0013_stale_head"})

    with TestClient(mini_app) as client:
        mismatch = client.get("/api/health/ready")
        assert mismatch.status_code == 503
        assert mismatch.json()["status"] == "degraded"
        assert mismatch.json()["schema"] == "mismatch"

        with engine.begin() as conn:
            conn.execute(
                sql_text("UPDATE alembic_version SET version_num = :v"),
                {"v": runtime_mod.SCHEMA_REVISION},
            )

        aligned = client.get("/api/health/ready")
        assert aligned.status_code == 200
        assert aligned.json()["status"] == "ready"
        assert aligned.json()["schema"] == "aligned"


def test_25_worker_heartbeat_atomic_write_and_sweep_integration(tmp_path: Path):
    hb_path = tmp_path / "hb" / ".worker-heartbeat.json"
    ref_ts = datetime(2026, 12, 2, 12, 0, 0, tzinfo=timezone.utc)
    summary = worker_loop_mod.WorkerSweepSummary(
        worker_id="evix-worker-test-01",
        reclaimed_task_executions=1,
        blocked_tasks=1,
        reclaimed_orphan_runs=0,
        claimed_autonomous_runs=2,
        completed_autonomous_runs=2,
        failed_autonomous_runs=0,
        requeued_autonomous_runs=0,
        gc_report=None,
    )
    ok = worker_loop_mod.write_worker_heartbeat(
        worker_id="evix-worker-test-01",
        sweep_count=5,
        summary=summary,
        heartbeat_path=hb_path,
        now_ts=ref_ts,
    )
    assert ok is True
    assert hb_path.is_file()
    assert list(hb_path.parent.glob("*.tmp")) == []

    parsed = json.loads(hb_path.read_text(encoding="utf-8"))
    assert parsed["schema"] == worker_loop_mod.WORKER_HEARTBEAT_SCHEMA
    assert parsed["status"] == "alive"
    assert parsed["workerId"] == "evix-worker-test-01"
    assert parsed["sweepCount"] == 5
    assert parsed["updatedAt"] == "2026-12-02T12:00:00Z"
    assert parsed["lastSweep"]["completedAutonomousRuns"] == 2

    # Running DurableWorkerLoop.run_once_sync refreshes heartbeat automatically
    engine = _make_sqlite_engine()
    hb_loop_path = tmp_path / "hb" / "loop-hb.json"
    loop = worker_loop_mod.DurableWorkerLoop(engine, worker_id="worker-loop-02", heartbeat_path=hb_loop_path)
    loop.run_once_sync()
    loop_hb = json.loads(hb_loop_path.read_text(encoding="utf-8"))
    assert loop_hb["workerId"] == "worker-loop-02"
    assert loop_hb["sweepCount"] == 1


def test_26_check_worker_health_handles_fresh_missing_stale_corrupted_and_broken_db(tmp_path: Path, monkeypatch):
    engine = _make_sqlite_engine()
    hb_path = tmp_path / "worker-hb.json"
    base_ts = datetime(2026, 12, 2, 12, 0, 0, tzinfo=timezone.utc)

    # 1. Missing heartbeat file
    ok_missing, rep_missing = worker_loop_mod.check_worker_health(engine, heartbeat_path=hb_path, now_ts=base_ts)
    assert ok_missing is False
    assert rep_missing["code"] == "heartbeat_missing"

    # 2. Fresh heartbeat + healthy DB
    worker_loop_mod.write_worker_heartbeat(
        worker_id="w-fresh",
        sweep_count=3,
        heartbeat_path=hb_path,
        now_ts=base_ts - timedelta(seconds=20),
    )
    ok_fresh, rep_fresh = worker_loop_mod.check_worker_health(
        engine, heartbeat_path=hb_path, max_age_seconds=180.0, now_ts=base_ts
    )
    assert ok_fresh is True
    assert rep_fresh["status"] == "healthy"
    assert rep_fresh["database"] == "ok"
    assert rep_fresh["ageSeconds"] == 20.0

    # 3. Stale heartbeat (age > max_age_seconds)
    ok_stale, rep_stale = worker_loop_mod.check_worker_health(
        engine,
        heartbeat_path=hb_path,
        max_age_seconds=60.0,
        now_ts=base_ts + timedelta(seconds=120),
    )
    assert ok_stale is False
    assert rep_stale["code"] == "heartbeat_stale"

    # 4. Invalid max_age_seconds bound
    ok_age, rep_age = worker_loop_mod.check_worker_health(
        engine, heartbeat_path=hb_path, max_age_seconds=0, now_ts=base_ts
    )
    assert ok_age is False
    assert rep_age["code"] == "invalid_max_age"

    # 5. Corrupted JSON heartbeat
    hb_path.write_text("{corrupted-json", encoding="utf-8")
    ok_bad, rep_bad = worker_loop_mod.check_worker_health(engine, heartbeat_path=hb_path, now_ts=base_ts)
    assert ok_bad is False
    assert rep_bad["code"] == "heartbeat_corrupted"

    # 6. Fresh heartbeat but DB unavailable
    worker_loop_mod.write_worker_heartbeat(
        worker_id="w-db-down", sweep_count=4, heartbeat_path=hb_path, now_ts=base_ts
    )
    monkeypatch.setattr(engine, "connect", lambda *_a, **_kw: (_ for _ in ()).throw(RuntimeError("db down")))
    ok_db, rep_db = worker_loop_mod.check_worker_health(engine, heartbeat_path=hb_path, now_ts=base_ts)
    assert ok_db is False
    assert rep_db["code"] == "database_unavailable"


def test_27_worker_loop_cli_healthcheck_subprocess_exit_codes(tmp_path: Path):
    sqlite_file = tmp_path / "worker_cli.sqlite3"
    engine = _make_sqlite_engine(sqlite_file)
    engine.dispose()
    db_url = f"sqlite:///{sqlite_file.as_posix()}"
    hb_path = tmp_path / "cli-heartbeat.json"

    env = {
        **os.environ,
        "PYTHONPATH": str(BACKEND_ROOT / "src"),
        "EVIX_DATABASE_URL": db_url,
    }

    # Missing heartbeat -> exit code 1
    missing_proc = subprocess.run(
        [sys.executable, "-m", "application.worker_loop", "--healthcheck", "--heartbeat-path", str(hb_path)],
        cwd=str(BACKEND_ROOT),
        env=env,
        capture_output=True,
        text=True,
        timeout=20,
    )
    assert missing_proc.returncode == 1
    assert json.loads(missing_proc.stdout.strip())["code"] == "heartbeat_missing"

    # Fresh heartbeat -> exit code 0
    worker_loop_mod.write_worker_heartbeat(worker_id="cli-worker", sweep_count=2, heartbeat_path=hb_path)
    fresh_proc = subprocess.run(
        [sys.executable, "-m", "application.worker_loop", "--healthcheck", "--heartbeat-path", str(hb_path)],
        cwd=str(BACKEND_ROOT),
        env=env,
        capture_output=True,
        text=True,
        timeout=20,
    )
    assert fresh_proc.returncode == 0, fresh_proc.stderr
    assert json.loads(fresh_proc.stdout.strip())["status"] == "healthy"

    # Stale heartbeat -> exit code 1
    old_ts = datetime.now(timezone.utc) - timedelta(seconds=600)
    worker_loop_mod.write_worker_heartbeat(
        worker_id="cli-worker", sweep_count=2, heartbeat_path=hb_path, now_ts=old_ts
    )
    stale_proc = subprocess.run(
        [
            sys.executable,
            "-m",
            "application.worker_loop",
            "--healthcheck",
            "--heartbeat-path",
            str(hb_path),
            "--max-age-seconds",
            "60",
        ],
        cwd=str(BACKEND_ROOT),
        env=env,
        capture_output=True,
        text=True,
        timeout=20,
    )
    assert stale_proc.returncode == 1
    assert json.loads(stale_proc.stdout.strip())["code"] == "heartbeat_stale"


def test_28_worker_loop_strict_architectural_purity_zero_web_framework_imports():
    worker_src = (BACKEND_ROOT / "src" / "application" / "worker_loop.py").read_text(encoding="utf-8")
    tree = ast.parse(worker_src)
    forbidden_roots = {"evix_api", "fastapi", "starlette"}
    imported_roots: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                imported_roots.add(alias.name.split(".")[0])
        elif isinstance(node, ast.ImportFrom) and node.module:
            imported_roots.add(node.module.split(".")[0])
    assert imported_roots.isdisjoint(forbidden_roots), f"Forbidden web imports in worker_loop.py: {imported_roots & forbidden_roots}"


# ============================================================================
# Section 3: Adaptive Low-Load SSE Long-Connection Stream (`autonomous_agent.py`)
# ============================================================================


def test_29_sse_constants_lock_retry_keepalive_backoff_and_240s_window():
    assert autonomous_agent_mod.SSE_RETRY_MS == 1500
    assert autonomous_agent_mod.SSE_RETRY_FRAME == "retry: 1500\n\n"
    assert autonomous_agent_mod.SSE_KEEPALIVE_FRAME == ": keepalive\n\n"
    assert autonomous_agent_mod.SSE_KEEPALIVE_INTERVAL_SECONDS == 15.0
    assert autonomous_agent_mod.SSE_STREAM_MAX_SECONDS == 240.0
    assert autonomous_agent_mod.SSE_POLL_BACKOFF_SCHEDULE == (0.15, 0.35, 0.75)


def test_30_compute_sse_poll_delay_follows_exact_three_tier_backoff_curve():
    assert autonomous_agent_mod.compute_sse_poll_delay(-1) == 0.15
    assert autonomous_agent_mod.compute_sse_poll_delay(0) == 0.15
    assert autonomous_agent_mod.compute_sse_poll_delay(1) == 0.35
    assert autonomous_agent_mod.compute_sse_poll_delay(2) == 0.35
    assert autonomous_agent_mod.compute_sse_poll_delay(3) == 0.75
    assert autonomous_agent_mod.compute_sse_poll_delay(25) == 0.75


def test_31_sse_stream_accept_event_stream_emits_initial_retry_frame_and_anti_buffering_headers(
    tmp_path: Path, monkeypatch
):
    ctx = _build_full_test_app(tmp_path, monkeypatch)
    with TestClient(ctx["app"]) as client:
        client.cookies.set(ctx["settings"].cookie_name, ctx["cookie"])
        resp = client.get(
            f"/api/projects/{PROJECT_ID}/autonomous-runs/{RUN_ID_COMPLETED}/stream",
            headers={"Accept": "text/event-stream"},
        )
        assert resp.status_code == 200
        assert resp.headers["content-type"].startswith("text/event-stream")
        assert resp.headers["X-Accel-Buffering"] == "no"
        assert "no-transform" in resp.headers["Cache-Control"]
        assert resp.text.startswith("retry: 1500\n\nid: 1\nevent: run_started\n")
        assert "id: 2\nevent: thought\n" in resp.text
        assert "id: 3\nevent: completed\n" in resp.text


def test_32_sse_stream_last_event_id_resumes_incrementally_and_takes_max_with_after_seq(
    tmp_path: Path, monkeypatch
):
    ctx = _build_full_test_app(tmp_path, monkeypatch)
    with TestClient(ctx["app"]) as client:
        client.cookies.set(ctx["settings"].cookie_name, ctx["cookie"])

        # Resume from Last-Event-ID: 2 -> only seq 3 is delivered after retry: 1500
        r_resume = client.get(
            f"/api/projects/{PROJECT_ID}/autonomous-runs/{RUN_ID_COMPLETED}/stream",
            headers={"Accept": "text/event-stream", "Last-Event-ID": "2"},
        )
        assert r_resume.status_code == 200
        assert "id: 1\n" not in r_resume.text
        assert "id: 2\n" not in r_resume.text
        assert "id: 3\nevent: completed\n" in r_resume.text

        # When afterSeq=2 and Last-Event-ID=1, cursor = max(2, 1) = 2 -> only seq 3 delivered
        r_max = client.get(
            f"/api/projects/{PROJECT_ID}/autonomous-runs/{RUN_ID_COMPLETED}/stream?afterSeq=2",
            headers={"Accept": "text/event-stream", "Last-Event-ID": "1"},
        )
        assert r_max.status_code == 200
        assert "id: 1\n" not in r_max.text
        assert "id: 2\n" not in r_max.text
        assert "id: 3\nevent: completed\n" in r_max.text


def test_33_sse_stream_rejects_malformed_negative_or_oversized_last_event_id_with_422(
    tmp_path: Path, monkeypatch
):
    ctx = _build_full_test_app(tmp_path, monkeypatch)
    with TestClient(ctx["app"]) as client:
        client.cookies.set(ctx["settings"].cookie_name, ctx["cookie"])
        for bad_id in ("abc", "-1", "12.5", "9" * 13, "1;DROP"):
            resp = client.get(
                f"/api/projects/{PROJECT_ID}/autonomous-runs/{RUN_ID_COMPLETED}/stream",
                headers={"Accept": "text/event-stream", "Last-Event-ID": bad_id},
            )
            assert resp.status_code == 422, f"Expected 422 for Last-Event-ID={bad_id!r}, got {resp.status_code}"
            assert resp.json()["error"]["code"] == "invalid_input"


def test_34_sse_stream_emits_keepalive_after_15s_idle_and_applies_backoff_delays(
    tmp_path: Path, monkeypatch
):
    ctx = _build_full_test_app(tmp_path, monkeypatch)
    sleep_delays: list[float] = []
    fake_clock = [100.0]

    def _fake_monotonic() -> float:
        return fake_clock[0]

    async def _fake_sleep(delay: float) -> None:
        sleep_delays.append(delay)
        # Advance simulated clock by 8.0s per sleep so two empty polls cross the 15.0s keepalive threshold
        fake_clock[0] += 8.0
        if len(sleep_delays) >= 3:
            with OrmSession(ctx["engine"]) as s:
                row = s.get(AutonomousRun, RUN_ID_RUNNING)
                assert row is not None
                row.status = "completed"
                s.commit()

    # Swap module-level bindings only so global asyncio/anyio event loop & lifespan maintenance tasks stay untouched
    monkeypatch.setattr(autonomous_agent_mod, "time", SimpleNamespace(monotonic=_fake_monotonic))
    monkeypatch.setattr(autonomous_agent_mod, "asyncio", SimpleNamespace(sleep=_fake_sleep))

    with TestClient(ctx["app"]) as client:
        client.cookies.set(ctx["settings"].cookie_name, ctx["cookie"])
        resp = client.get(
            f"/api/projects/{PROJECT_ID}/autonomous-runs/{RUN_ID_RUNNING}/stream",
            headers={"Accept": "text/event-stream"},
        )
        assert resp.status_code == 200
        assert resp.text.startswith("retry: 1500\n\n")
        assert ": keepalive\n\n" in resp.text
        # Empty polls 1, 2 -> 0.35s; empty poll 3 -> 0.75s
        assert sleep_delays == [0.35, 0.35, 0.75]


def test_35_sse_stream_closes_cleanly_at_240s_stream_window_for_graceful_reconnect(
    tmp_path: Path, monkeypatch
):
    ctx = _build_full_test_app(tmp_path, monkeypatch)
    fake_clock = [1000.0]

    def _fake_monotonic() -> float:
        return fake_clock[0]

    async def _fake_sleep(_delay: float) -> None:
        fake_clock[0] += 245.0

    monkeypatch.setattr(autonomous_agent_mod, "time", SimpleNamespace(monotonic=_fake_monotonic))
    monkeypatch.setattr(autonomous_agent_mod, "asyncio", SimpleNamespace(sleep=_fake_sleep))

    with TestClient(ctx["app"]) as client:
        client.cookies.set(ctx["settings"].cookie_name, ctx["cookie"])
        resp = client.get(
            f"/api/projects/{PROJECT_ID}/autonomous-runs/{RUN_ID_RUNNING}/stream",
            headers={"Accept": "text/event-stream"},
        )
        assert resp.status_code == 200
        assert resp.text.startswith("retry: 1500\n\n")
        assert "event: error" not in resp.text


# ============================================================================
# Section 4: Edge Caddyfile, Production Compose & `check-go-live-readiness.py`
# ============================================================================


def test_36_check_go_live_readiness_self_test_passes_100_percent():
    proc = subprocess.run(
        [sys.executable, "-X", "utf8", str(READINESS_SCRIPT), "--self-test"],
        cwd=str(REPO_ROOT),
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert proc.returncode == 0, f"self-test failed: {proc.stdout}\n{proc.stderr}"
    assert "PASS" in proc.stdout


def test_37_check_go_live_readiness_json_passes_all_six_domains_with_zero_errors():
    proc = subprocess.run(
        [sys.executable, "-X", "utf8", str(READINESS_SCRIPT), "--json"],
        cwd=str(REPO_ROOT),
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert proc.returncode == 0, f"--json failed: {proc.stdout}\n{proc.stderr}"
    report = json.loads(proc.stdout)
    assert report["schema"] == "evix-go-live-readiness/v1"
    assert report["status"] == "pass"
    assert report["summary"]["error_count"] == 0
    assert report["summary"]["passed_checks"] >= 6
    by_id = {c["id"]: c["status"] for c in report["checks"]}
    for expected_domain in (
        "env_template",
        "schema_revision_parity",
        "caddyfile_and_route_parity",
        "dockerfiles_hardening",
        "compose_prod_self_healing",
        "seo_and_crawler_privacy",
    ):
        assert by_id.get(expected_domain) == "pass", f"Domain {expected_domain} not pass: {report}"


def test_38_check_go_live_readiness_accepts_hardened_production_env_file(tmp_path: Path):
    strong_auth = "0123456789abcdef1032547698badcfe21436587a9cbed0f32547698badcfe10"
    strong_vault = "fedcba9876543210efcdab8967452301dcba9876543210feab8967452301efcd"
    env_file = tmp_path / "prod-valid.env"
    env_file.write_text(
        "\n".join(
            [
                "EVIX_MODE=production",
                "EVIX_DATABASE_URL=postgresql+psycopg://evix_app:StrongDbPass_2026!@postgres:5432/evix",
                'EVIX_ALLOWED_ORIGINS=["https://evix.ac.cn"]',
                'EVIX_INVITED_EMAILS=["chair@zju.edu.cn"]',
                f"EVIX_AUTH_SECRET={strong_auth}",
                f'EVIX_KEYRING={{"v1":"{strong_vault}"}}',
                "EVIX_ACTIVE_KEY_ID=v1",
                "EVIX_COOKIE_NAME=__Host-evix_session",
                "EVIX_MAIL_MODE=resend",
                "EVIX_MAIL_API_KEY=re_live_example_token_123456",
                "EVIX_MAIL_FROM=noreply@evix.ac.cn",
                "EVIX_PROVIDER_MODE=live",
                'EVIX_TRUSTED_PROXY_CIDRS=["127.0.0.1/32","::1/128","172.16.0.0/12"]',
                "EVIX_DB_POOL_SIZE=12",
                "EVIX_DB_MAX_OVERFLOW=16",
                "EVIX_DB_POOL_RECYCLE_SECONDS=1800",
                "EVIX_DB_POOL_TIMEOUT_SECONDS=5",
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    proc = subprocess.run(
        [sys.executable, "-X", "utf8", str(READINESS_SCRIPT), "--env-file", str(env_file), "--json"],
        cwd=str(REPO_ROOT),
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr
    report = json.loads(proc.stdout)
    assert report["status"] == "pass"
    assert report["summary"]["error_count"] == 0
    assert any(c["id"] == "production_env_file" and c["status"] == "pass" for c in report["checks"])
    # Zero secret echoing even on passing report
    assert strong_auth not in proc.stdout
    assert strong_vault not in proc.stdout


def test_39_check_go_live_readiness_rejects_wildcard_proxy_owner_db_and_reused_keys_without_echoing_secrets(
    tmp_path: Path,
):
    reused_secret = "0123456789abcdef1032547698badcfe21436587a9cbed0f32547698badcfe10"
    bad_env = tmp_path / "prod-unsafe.env"
    bad_env.write_text(
        "\n".join(
            [
                "EVIX_MODE=production",
                "EVIX_DATABASE_URL=postgresql+psycopg://evix_owner:pw@postgres:5432/evix",
                'EVIX_ALLOWED_ORIGINS=["http://evix.ac.cn"]',
                'EVIX_INVITED_EMAILS=["chair@zju.edu.cn"]',
                f"EVIX_AUTH_SECRET={reused_secret}",
                f'EVIX_KEYRING={{"v1":"{reused_secret}"}}',
                "EVIX_ACTIVE_KEY_ID=v1",
                "EVIX_COOKIE_NAME=evix_session",
                "EVIX_MAIL_MODE=resend",
                "EVIX_MAIL_API_KEY=re_live_example_token_123456",
                "EVIX_MAIL_FROM=noreply@evix.ac.cn",
                "EVIX_PROVIDER_MODE=live",
                'EVIX_TRUSTED_PROXY_CIDRS=["0.0.0.0/0"]',
                "EVIX_DB_POOL_SIZE=999",
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    proc = subprocess.run(
        [sys.executable, "-X", "utf8", str(READINESS_SCRIPT), "--env-file", str(bad_env), "--json"],
        cwd=str(REPO_ROOT),
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert proc.returncode != 0
    report = json.loads(proc.stdout)
    assert report["status"] == "fail"
    assert report["summary"]["error_count"] >= 4
    # Must NEVER print or echo the raw 64-hex secret value in findings
    assert reused_secret not in proc.stdout
    assert reused_secret not in proc.stderr


def test_40_caddyfile_immutable_static_cache_and_split_security_headers():
    raw = CADDYFILE_PATH.read_text(encoding="utf-8")
    assert 'path /_next/static/*' in raw
    assert 'Cache-Control "public, max-age=31536000, immutable"' in raw
    assert 'Permissions-Policy "camera=(), microphone=(), geolocation=()"' in raw
    assert 'Strict-Transport-Security "max-age=63072000; includeSubDomains; preload"' in raw
    assert 'X-Content-Type-Options "nosniff"' in raw
    assert 'header @api_frame_deny X-Frame-Options "DENY"' in raw
    assert 'header @web_pages_frame_sameorigin X-Frame-Options "SAMEORIGIN"' in raw


def test_41_caddyfile_all_reverse_proxies_enforce_anti_spoofing_headers_and_unbuffered_sse():
    raw = CADDYFILE_PATH.read_text(encoding="utf-8")
    proxy_blocks = re.findall(r"reverse_proxy\s+[^\n\{]+\{(.*?)\n\s*\}", raw, flags=re.DOTALL)
    assert len(proxy_blocks) == 3, f"Expected 3 reverse_proxy blocks in Caddyfile, found {len(proxy_blocks)}"
    for block in proxy_blocks:
        assert "flush_interval -1" in block
        assert "header_up X-Real-IP {remote_host}" in block
        assert "header_up X-Forwarded-Proto {scheme}" in block
        assert "header_up X-Forwarded-Host {host}" in block


def test_42_caddyfile_web_local_api_bijection_with_nextjs_app_api_routes():
    raw = CADDYFILE_PATH.read_text(encoding="utf-8")
    m = re.search(r"@web_local_api\s*\{\s*path\s+([^\n\}]+)", raw)
    assert m is not None, "Missing @web_local_api matcher in Caddyfile"
    caddy_tokens = set(m.group(1).strip().split())

    app_api_dir = FRONTEND_ROOT / "app" / "api"
    route_files = sorted(app_api_dir.rglob("route.ts"))
    assert len(route_files) == 9, f"Expected 9 Next.js local API routes, found {len(route_files)}"

    expected_roots: set[str] = set()
    for rf in route_files:
        rel_parts = PurePosixPath(rf.relative_to(app_api_dir).as_posix()).parts[:-1]
        clean_parts = [p for p in rel_parts if not (p.startswith("[") and p.endswith("]"))]
        if clean_parts[0] == "agent" and len(clean_parts) >= 2:
            expected_roots.add(f"/api/agent/{clean_parts[1]}")
        else:
            expected_roots.add(f"/api/{clean_parts[0]}")

    for root_prefix in expected_roots:
        assert root_prefix in caddy_tokens, f"Missing {root_prefix} in Caddyfile @web_local_api"
        assert f"{root_prefix}/*" in caddy_tokens, f"Missing {root_prefix}/* in Caddyfile @web_local_api"

    for fastapi_prefix in (
        "/api/agent/tools",
        "/api/agent/turns",
        "/api/agent/drafts",
        "/api/agent/report-sections",
        "/api/agent/report-runs",
    ):
        assert fastapi_prefix not in caddy_tokens
        assert "/api/agent/*" not in caddy_tokens


def test_43_compose_prod_yaml_worker_healthcheck_and_self_healing_limits():
    doc = yaml.safe_load(COMPOSE_PROD_PATH.read_text(encoding="utf-8"))
    services = doc["services"]
    assert set(services.keys()) == {
        "postgres",
        "evix-migrate",
        "evix-api",
        "evix-worker",
        "evix-gc",
        "evix-web",
        "caddy",
    }
    worker = services["evix-worker"]
    assert worker["healthcheck"]["test"] == ["CMD", "python", "-m", "application.worker_loop", "--healthcheck"]
    assert worker["pids_limit"] == 512
    assert worker["stop_grace_period"] == "60s"


def test_44_compose_prod_yaml_evix_api_forwarded_ips_pool_env_and_network_isolation():
    doc = yaml.safe_load(COMPOSE_PROD_PATH.read_text(encoding="utf-8"))
    api = doc["services"]["evix-api"]
    cmd = list(api["command"])
    assert "--proxy-headers" in cmd
    assert "--forwarded-allow-ips=*" in cmd
    assert "ports" not in api, "evix-api must never expose raw host ports outside Caddy edge network"
    assert api["pids_limit"] == 512
    assert api["stop_grace_period"] == "30s"
    env_map = api["environment"]
    for pool_key in (
        "EVIX_DB_POOL_SIZE",
        "EVIX_DB_MAX_OVERFLOW",
        "EVIX_DB_POOL_RECYCLE_SECONDS",
        "EVIX_DB_POOL_TIMEOUT_SECONDS",
    ):
        assert pool_key in env_map


def test_45_compose_prod_yaml_evix_web_limits_and_no_new_privileges_across_all_services():
    doc = yaml.safe_load(COMPOSE_PROD_PATH.read_text(encoding="utf-8"))
    services = doc["services"]
    web = services["evix-web"]
    assert web["pids_limit"] == 512
    assert web["stop_grace_period"] == "20s"
    assert "NEXT_PUBLIC_SITE_URL" in web["environment"]

    for svc_name, svc_cfg in services.items():
        sec_opts = svc_cfg.get("security_opt") or []
        assert "no-new-privileges:true" in sec_opts, f"{svc_name} missing no-new-privileges:true"


def test_46_api_env_example_documents_trusted_proxy_cidrs_and_pool_bounds_without_live_secrets():
    raw = API_ENV_EXAMPLE_PATH.read_text(encoding="utf-8")
    assert "EVIX_TRUSTED_PROXY_CIDRS=" in raw
    assert "0.0.0.0/0" not in [
        line.split("=", 1)[1]
        for line in raw.splitlines()
        if line.strip().startswith("EVIX_TRUSTED_PROXY_CIDRS=")
    ][0]
    for key in (
        "EVIX_DB_POOL_SIZE=",
        "EVIX_DB_MAX_OVERFLOW=",
        "EVIX_DB_POOL_RECYCLE_SECONDS=",
        "EVIX_DB_POOL_TIMEOUT_SECONDS=",
    ):
        assert key in raw


def test_47_public_robots_txt_and_sitemap_privacy_alignment():
    robots_txt = (FRONTEND_ROOT / "public" / "robots.txt").read_text(encoding="utf-8")
    assert not (FRONTEND_ROOT / "app" / "robots.ts").exists(), "Must avoid Next.js public/robots.txt vs app/robots.ts conflict"
    assert "Sitemap:" in robots_txt
    for private_prefix in ("/api/", "/agent/", "/workspace/", "/projects/", "/s/"):
        assert f"Disallow: {private_prefix}" in robots_txt

    sitemap_src = (FRONTEND_ROOT / "app" / "sitemap.ts").read_text(encoding="utf-8")
    for leaked in ("/workspace", "/projects", "/services", "/invites", "/preflight"):
        assert f'"{leaked}' not in sitemap_src and f"'{leaked}" not in sitemap_src


def test_48_wave48_files_and_guard_self_utf8_no_bom_pure_lf_hygiene():
    targets = [
        Path(__file__).resolve(),
        BACKEND_ROOT / "src" / "infrastructure" / "settings.py",
        BACKEND_ROOT / "src" / "evix_api" / "security.py",
        BACKEND_ROOT / "src" / "evix_api" / "runtime.py",
        BACKEND_ROOT / "src" / "evix_api" / "routes" / "system.py",
        BACKEND_ROOT / "src" / "evix_api" / "routes" / "auth.py",
        BACKEND_ROOT / "src" / "evix_api" / "routes" / "surveys.py",
        BACKEND_ROOT / "src" / "evix_api" / "routes" / "autonomous_agent.py",
        BACKEND_ROOT / "src" / "application" / "worker_loop.py",
        CADDYFILE_PATH,
        COMPOSE_PROD_PATH,
        API_ENV_EXAMPLE_PATH,
        READINESS_SCRIPT,
    ]
    for path in targets:
        raw_bytes = path.read_bytes()
        assert not raw_bytes.startswith(b"\xef\xbb\xbf"), f"UTF-8 BOM forbidden in {path}"
        assert b"\r\n" not in raw_bytes, f"CRLF forbidden in {path}"
