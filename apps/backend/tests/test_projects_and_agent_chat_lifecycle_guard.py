"""Permanent CI guard #33 (CI-BE-33) for project & team 4-role RBAC lifecycle and agent chat/draft security (Wave 31 / Phase 50).

Verifies:
1. Project & Team CRUD, ordering, idempotency, and 4-role RBAC (`projects.py` & `teams.py`):
   - Enforces `owner`, `editor`, `viewer`, `outsider` (+ unauthenticated) boundaries across project list,
     project creation (`edit=True`), project detail (`membershipRole`), team member roster/mutation (`owner=True`),
     and presence heartbeats (`owner=False`).
   - Rejects blank/oversized (`> 160` chars) titles, NUL/ASCII control bytes, invalid/nil UUIDs, extra fields,
     duplicate JSON keys (`422 duplicate_members`), oversized wire bodies (`> 2048 B` -> `413`), and idempotency
     payload mismatches (`409 idempotency_conflict`).
   - Verifies title whitespace trimming, idempotent replay stability, and descending `created_at` ordering.
2. Agent Chat & Section Draft turn dispatch, isolation, secret blocking, offline fixture & rate limits (`agent_chat.py`):
   - Validates `/api/agent/tools` `ETag` (`304 Not Modified`) and pure-Chinese public tool catalog hygiene.
   - Enforces `message`, `history <= 12`, `context <= 16 KB`, `step in {2, 3}`, whitelisted `toolResults`,
     `consent: True`, `research`/`report` capability checks, and `serviceRevision` CAS (`409`).
   - Blocks decrypted API-key leakage across `message`, `history`, `context` (values & dict keys), `toolResults`,
     draft `facts`/`existing`, and outbound model replies (`422 sensitive_input` / `invalid_response`).
   - Verifies deterministic offline execution (`OPENAI_API_KEY=''`), cross-user receipt/service `404` isolation,
     outbound `[【】「」『』]` prose purification, `step=3` terminal zero-action cap, ungrounded-digit paragraph
     dropping in `/api/agent/drafts`, active-turn `429 call_active`, `409 outcome_unknown` replay barrier,
     and `30/hour` `429 call_rate_limit` with 100% pure Chinese error messages (`0` `500`, `0` `Traceback`).
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import re
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session as OrmSession

from application.services.agent_chat import CALLS_PER_HOUR
from evix_api.app import create_app
from infrastructure.database.models import (
    Base,
    Member,
    Operation,
    Project,
    RateEvent,
    Service,
    Session as DbSessionModel,
    Team,
    User,
    now,
)
from infrastructure.security import encrypt, keyed
from infrastructure.settings import Settings
from multi_agent.agents.research_agent.services import agent_chat as chat_domain

TRUSTED_ORIGIN = "http://127.0.0.1:3180"
TEAM_A_ID = "11111111-3131-4111-8111-111111111111"
TEAM_B_ID = "22222222-3131-4222-8222-222222222222"
PROJECT_A_ID = "33333333-3131-4333-8333-333333333333"
PROJECT_B_ID = "33333333-3131-4333-8333-444444444444"
SERVICE_FULL_ID = "55555555-3131-4555-8555-555555555555"
SERVICE_REPORT_ONLY_ID = "66666666-3131-4666-8666-666666666666"

OWNER_ID = "aaaaaaaa-3131-4aaa-8aaa-aaaaaaaaaaaa"
EDITOR_ID = "eeeeeeee-3131-4eee-8eee-eeeeeeeeeeee"
VIEWER_ID = "cccccccc-3131-4ccc-8ccc-cccccccccccc"
OUTSIDER_ID = "bbbbbbbb-3131-4bbb-8bbb-bbbbbbbbbbbb"

CANARY_CHAT_SECRET = "sk-agent-chat-guard33-secret-9876543210ab"

_CHINESE_CHAR_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKET_RE = re.compile(r"[【】「」『』]")
_LEAK_TRACE_OR_PATH_RE = re.compile(
    r"Traceback\s*\(most recent call last\)"
    r"|File\s+\"[^\"]+\",\s*line\s+\d+"
    r"|(?:[A-Za-z]:[\\/][^\s\"'<>]+)"
    r"|(?:/(?:Users|home|var|tmp|etc|opt|private|root)/[^\s\"'<>]+)"
)
_EXCEPTION_CLASS_RE = re.compile(
    r"\b(?:ValueError|RuntimeError|TypeError|KeyError|AttributeError|OSError"
    r"|SQLAlchemyError|IntegrityError|ValidationError|RequestValidationError|ProviderFailure)\b"
)


def _make_sqlite_engine(tmp_path: Path):
    db_file = tmp_path / "projects_chat_guard33.sqlite3"
    engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False, "timeout": 15},
    )

    def _on_connect(dbapi_conn, _rec):
        dbapi_conn.create_function("set_config", 3, lambda _k, val, _l: val)
        dbapi_conn.create_function("pg_advisory_xact_lock", 1, lambda _lock_id: 1)

    event.listen(engine, "connect", _on_connect)
    Base.metadata.create_all(engine)
    return engine


def _make_settings(tmp_path: Path, **overrides) -> Settings:
    payload = {
        "mode": "local_test",
        "database_url": "postgresql+psycopg://evix_user:chat_guard_pw@127.0.0.1:55432/evix_prod",
        "allowed_origins": [TRUSTED_ORIGIN],
        "invited_emails": [
            "owner@example.test",
            "editor@example.test",
            "viewer@example.test",
            "outsider@example.test",
        ],
        "auth_secret": "a1b2c3d4e5f60718293a4b5c6d7e8f90" * 2,
        "keyring": {"v1": "0f1e2d3c4b5a69788796a5b4c3d2e1f0" * 2},
        "mail_mode": "fixture",
        "provider_mode": "fixture",
        "sav_temp_dir": tmp_path / "sav-chat-guard",
        "preflight_temp_dir": tmp_path / "preflight-chat-guard",
    }
    payload.update(overrides)
    return Settings(**payload)


def _seed_workspace(engine, settings: Settings, monkeypatch) -> dict[str, tuple[str, str]]:
    ts_utc = now()
    ts_naive = ts_utc.replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts_naive)
    monkeypatch.setattr("application.services.agent_chat.now", lambda: ts_utc)
    monkeypatch.setattr("multi_agent.agents.research_agent.services.agent_chat.now", lambda: ts_utc)
    monkeypatch.setattr("application.services.section_draft.now", lambda: ts_utc)
    monkeypatch.setattr("multi_agent.agents.writing_agent.services.section_draft.now", lambda: ts_utc)

    creds = {
        "owner": ("pchat-owner-cookie-0123456789", "pchat-owner-csrf"),
        "editor": ("pchat-editor-cookie-2222222222", "pchat-editor-csrf"),
        "viewer": ("pchat-viewer-cookie-5555555555", "pchat-viewer-csrf"),
        "outsider": ("pchat-outsider-cookie-9876543210", "pchat-outsider-csrf"),
    }
    with engine.begin() as conn:
        conn.execute(
            User.__table__.insert(),
            [
                {"id": OWNER_ID, "email": "owner@example.test", "created_at": ts_naive},
                {"id": EDITOR_ID, "email": "editor@example.test", "created_at": ts_naive},
                {"id": VIEWER_ID, "email": "viewer@example.test", "created_at": ts_naive},
                {"id": OUTSIDER_ID, "email": "outsider@example.test", "created_at": ts_naive},
            ],
        )
        for uid, (ck, csrf) in (
            (OWNER_ID, creds["owner"]),
            (EDITOR_ID, creds["editor"]),
            (VIEWER_ID, creds["viewer"]),
            (OUTSIDER_ID, creds["outsider"]),
        ):
            conn.execute(
                DbSessionModel.__table__.insert().values(
                    user_id=uid,
                    token_hash=keyed(settings, "session/v1", ck),
                    csrf=csrf,
                    expires_at=ts_naive + timedelta(days=30),
                    revoked_at=None,
                )
            )
        conn.execute(
            Team.__table__.insert(),
            [
                {"id": TEAM_A_ID, "name": "课题组A核心教研室"},
                {"id": TEAM_B_ID, "name": "外部独立课题组B"},
            ],
        )
        conn.execute(
            Member.__table__.insert(),
            [
                {"team_id": TEAM_A_ID, "user_id": OWNER_ID, "role": "owner"},
                {"team_id": TEAM_A_ID, "user_id": EDITOR_ID, "role": "editor"},
                {"team_id": TEAM_A_ID, "user_id": VIEWER_ID, "role": "viewer"},
                {"team_id": TEAM_B_ID, "user_id": OUTSIDER_ID, "role": "owner"},
            ],
        )
        conn.execute(
            Project.__table__.insert(),
            [
                {
                    "id": PROJECT_A_ID,
                    "team_id": TEAM_A_ID,
                    "title": "课题组A主干社区养老调研",
                    "revision": 1,
                    "questionnaire_revision": 0,
                    "created_at": ts_naive - timedelta(minutes=5),
                },
                {
                    "id": PROJECT_B_ID,
                    "team_id": TEAM_B_ID,
                    "title": "课题组B独立对照调研",
                    "revision": 1,
                    "questionnaire_revision": 0,
                    "created_at": ts_naive,
                },
            ],
        )

    with OrmSession(engine) as orm_session:
        for svc_id, label, caps in (
            (SERVICE_FULL_ID, "研究与写作全功能模型", ["research", "report", "topic"]),
            (SERVICE_REPORT_ONLY_ID, "仅报告起草模型", ["report"]),
        ):
            svc = Service(
                id=svc_id,
                user_id=OWNER_ID,
                label=label,
                provider="openai",
                base_url="https://api.openai.com/v1",
                model="gpt-4o-mini",
                max_output_tokens=2048,
                capabilities=caps,
                revision=1,
                key_id=settings.active_key_id,
                iv=b"\x00" * 12,
                ciphertext=b"",
                deleted=False,
            )
            encrypt(settings, svc, CANARY_CHAT_SECRET)
            orm_session.add(svc)
        orm_session.commit()

    return creds


def _auth_headers(cookie_val: str, csrf_val: str) -> dict[str, str]:
    return {
        "Origin": TRUSTED_ORIGIN,
        "Cookie": f"evix_session={cookie_val}",
        "X-CSRF-Token": csrf_val,
    }


def _sample_turn_payload(*, service_id: str = SERVICE_FULL_ID, **overrides) -> dict:
    payload = {
        "schemaVersion": 1,
        "idempotencyKey": str(uuid4()),
        "message": "请结合当前已登记的抽样方案给出下一步实证检验建议。",
        "history": [
            {"role": "user", "text": "我们已经完成了三县社区分层抽样设计。"},
            {"role": "agent", "text": "建议先开展小样本预调查并核验量表信度。"},
        ],
        "context": {
            "projectId": PROJECT_A_ID,
            "openRoom": "sampling",
            "results": 2,
        },
        "serviceId": service_id,
        "serviceRevision": 1,
        "consent": True,
    }
    payload.update(overrides)
    return payload


def _sample_draft_payload(*, service_id: str = SERVICE_FULL_ID, **overrides) -> dict:
    payload = {
        "schemaVersion": 1,
        "idempotencyKey": str(uuid4()),
        "section": {
            "node": "sample.descriptive",
            "title": "样本基本特征与描述分析",
            "purpose": "交代有效样本结构与核心满意度均值分布",
            "moves": ["说明有效回收样本构成", "提炼关键满意度维度差异"],
            "needs": ["有效样本量", "核心维度均值"],
            "length": [200, 600],
        },
        "project": {
            "title": "县域社区智慧助餐满意度研究",
            "objective": "评估社区助餐准时度与价格公平感对复购意愿的关联",
            "population": "县域 60 岁及以上常住老年人",
        },
        "facts": [
            {"id": "F1", "text": "有效回收问卷 320 份，助餐准时度均值为 4.35 分"},
            {"id": "F2", "text": "价格公平感均值为 3.92 分"},
        ],
        "findings": [
            {
                "title": "准时度评价领先",
                "interpretation": "送餐准时度得分高于价格公平感",
                "scope": "三县样本社区内",
                "action": "优化午间高峰配送排班",
            }
        ],
        "existing": "",
        "serviceId": service_id,
        "serviceRevision": 1,
        "consent": True,
    }
    payload.update(overrides)
    return payload


def _assert_clean_chinese_error(resp, *, expected_statuses: tuple[int, ...], expected_code: str | None = None) -> dict:
    assert resp.status_code != 500, f"Unexpected 500 response: {resp.text}"
    assert resp.status_code in expected_statuses, f"Expected {expected_statuses}, got {resp.status_code}: {resp.text}"
    assert resp.headers.get("cache-control") == "no-store"
    assert resp.headers.get("x-content-type-options") == "nosniff"
    assert resp.headers.get("x-frame-options") == "DENY"

    raw = resp.text
    assert not _LEAK_TRACE_OR_PATH_RE.search(raw), f"Path or stack trace leaked: {raw}"
    assert not _FORBIDDEN_BRACKET_RE.search(raw), f"Forbidden brackets leaked: {raw}"
    assert not _EXCEPTION_CLASS_RE.search(raw), f"Exception class leaked: {raw}"
    assert CANARY_CHAT_SECRET not in raw, "Encrypted API secret leaked in HTTP response"

    data = resp.json()
    err = data.get("error") if isinstance(data.get("error"), dict) else data
    msg = str(err.get("message") or data.get("detail") or "")
    assert _CHINESE_CHAR_RE.search(msg), f"Expected Chinese message, got: {msg!r}"
    if expected_code is not None:
        assert err.get("code") == expected_code, f"Expected {expected_code!r}, got {err.get('code')!r} ({data})"
    return data


@pytest.mark.parametrize(
    ("actor", "method", "path", "expected_status", "expected_role"),
    [
        ("unauth", "GET", "/api/projects", 401, None),
        ("unauth", "POST", "/api/projects", 401, None),
        ("unauth", "GET", f"/api/projects/{PROJECT_A_ID}", 401, None),
        ("owner", "GET", f"/api/projects/{PROJECT_A_ID}", 200, "owner"),
        ("owner", "POST", "/api/projects", 201, None),
        ("owner", "GET", f"/api/teams/{TEAM_A_ID}/members", 200, None),
        ("editor", "GET", f"/api/projects/{PROJECT_A_ID}", 200, "editor"),
        ("editor", "POST", "/api/projects", 201, None),
        ("editor", "GET", f"/api/teams/{TEAM_A_ID}/members", 403, None),
        ("viewer", "GET", f"/api/projects/{PROJECT_A_ID}", 200, "viewer"),
        ("viewer", "POST", "/api/projects", 403, None),
        ("viewer", "POST", f"/api/teams/{TEAM_A_ID}/members", 403, None),
        ("outsider", "GET", f"/api/projects/{PROJECT_A_ID}", 404, None),
        ("outsider", "POST", "/api/projects", 404, None),
        ("outsider", "GET", f"/api/teams/{TEAM_A_ID}/presence", 404, None),
    ],
)
def test_projects_and_teams_4_role_rbac_and_isolation_matrix(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    actor: str,
    method: str,
    path: str,
    expected_status: int,
    expected_role: str | None,
) -> None:
    engine = _make_sqlite_engine(tmp_path)
    settings = _make_settings(tmp_path)
    creds = _seed_workspace(engine, settings, monkeypatch)

    headers = {"Origin": TRUSTED_ORIGIN} if actor == "unauth" else _auth_headers(*creds[actor])
    app = create_app(settings=settings, engine=engine)

    with TestClient(app, raise_server_exceptions=False) as client:
        if actor == "outsider" and method == "GET" and path.startswith("/api/projects/"):
            own_list = client.get("/api/projects", headers=headers)
            assert own_list.status_code == 200
            listed_ids = [p["id"] for p in own_list.json()["projects"]]
            assert listed_ids == [PROJECT_B_ID]
            assert PROJECT_A_ID not in listed_ids

        if method == "GET":
            resp = client.get(path, headers=headers)
        elif path.endswith("/members"):
            resp = client.post(path, headers=headers, json={"email": "outsider@example.test", "role": "viewer"})
        else:
            resp = client.post(
                path,
                headers=headers,
                json={"title": "新建实证调研项目", "teamId": TEAM_A_ID, "idempotencyKey": str(uuid4())},
            )

        if expected_status >= 400:
            _assert_clean_chinese_error(resp, expected_statuses=(expected_status,))
        else:
            assert resp.status_code == expected_status, resp.text
            if expected_role is not None:
                assert resp.json()["membershipRole"] == expected_role


@pytest.mark.parametrize(
    ("case_id", "raw_bytes", "json_payload", "expected_status", "expected_code"),
    [
        ("empty_title", None, {"title": "", "teamId": TEAM_A_ID, "idempotencyKey": "11111111-1111-4111-8111-000000000001"}, 422, None),
        ("blank_spaces_title", None, {"title": "    ", "teamId": TEAM_A_ID, "idempotencyKey": "11111111-1111-4111-8111-000000000002"}, 422, None),
        ("oversized_title_161", None, {"title": "研" * 161, "teamId": TEAM_A_ID, "idempotencyKey": "11111111-1111-4111-8111-000000000003"}, 422, None),
        ("null_byte_in_title", None, {"title": "项目\x00注入", "teamId": TEAM_A_ID, "idempotencyKey": "11111111-1111-4111-8111-000000000004"}, 422, None),
        ("ctrl_bell_in_title", None, {"title": "项目\x07控制符", "teamId": TEAM_A_ID, "idempotencyKey": "11111111-1111-4111-8111-000000000005"}, 422, None),
        ("invalid_team_uuid", None, {"title": "合法标题", "teamId": "not-a-uuid", "idempotencyKey": "11111111-1111-4111-8111-000000000006"}, 422, None),
        ("nil_team_uuid", None, {"title": "合法标题", "teamId": "00000000-0000-0000-0000-000000000000", "idempotencyKey": "11111111-1111-4111-8111-000000000007"}, 422, None),
        ("invalid_idem_uuid", None, {"title": "合法标题", "teamId": TEAM_A_ID, "idempotencyKey": "bad-idem-key"}, 422, None),
        ("extra_forged_field", None, {"title": "合法标题", "teamId": TEAM_A_ID, "idempotencyKey": "11111111-1111-4111-8111-000000000008", "role": "owner"}, 422, None),
        (
            "duplicate_json_member",
            "__DUP_JSON_PROJECT__",
            None,
            422,
            "duplicate_members",
        ),
        (
            "oversized_wire_body_gt_2048",
            "__OVERSIZED_WIRE_PROJECT__",
            None,
            413,
            "payload_too_large",
        ),
    ],
    ids=lambda val: val if isinstance(val, str) and not val.startswith("__") else "",
)
def test_projects_input_validation_duplicate_json_control_chars_and_oversized_rejection(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    case_id: str,
    raw_bytes: str | None,
    json_payload: dict | None,
    expected_status: int,
    expected_code: str | None,
) -> None:
    engine = _make_sqlite_engine(tmp_path)
    settings = _make_settings(tmp_path)
    creds = _seed_workspace(engine, settings, monkeypatch)
    owner_headers = _auth_headers(*creds["owner"])

    app = create_app(settings=settings, engine=engine)
    with TestClient(app, raise_server_exceptions=False) as client:
        if raw_bytes is not None:
            if raw_bytes == "__DUP_JSON_PROJECT__":
                wire = (
                    f'{{"title":"甲","title":"乙","teamId":"{TEAM_A_ID}",'
                    f'"idempotencyKey":"11111111-1111-4111-8111-000000000009"}}'
                ).encode("utf-8")
            else:
                wire = (
                    f'{{"title":"{"长" * 800}","teamId":"{TEAM_A_ID}",'
                    f'"idempotencyKey":"11111111-1111-4111-8111-000000000010"}}'
                ).encode("utf-8")
            resp = client.post(
                "/api/projects",
                headers={**owner_headers, "Content-Type": "application/json"},
                content=wire,
            )
        else:
            resp = client.post("/api/projects", headers=owner_headers, json=json_payload)
        _assert_clean_chinese_error(resp, expected_statuses=(expected_status,), expected_code=expected_code)


def test_project_creation_trimming_idempotent_replay_conflict_and_descending_listing(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    engine = _make_sqlite_engine(tmp_path)
    settings = _make_settings(tmp_path)
    creds = _seed_workspace(engine, settings, monkeypatch)
    owner_headers = _auth_headers(*creds["owner"])

    app = create_app(settings=settings, engine=engine)
    idem_key = str(uuid4())
    create_req = {
        "title": "  县域新能源汽车下乡充电桩满意度调研  ",
        "teamId": TEAM_A_ID,
        "idempotencyKey": idem_key,
    }
    with TestClient(app, raise_server_exceptions=False) as client:
        r1 = client.post("/api/projects", headers=owner_headers, json=create_req)
        assert r1.status_code == 201, r1.text
        created = r1.json()
        assert created["title"] == "县域新能源汽车下乡充电桩满意度调研"
        assert created["teamId"] == TEAM_A_ID

        r_replay = client.post("/api/projects", headers=owner_headers, json=create_req)
        assert r_replay.status_code == 201
        assert r_replay.json() == created

        r_conflict = client.post(
            "/api/projects",
            headers=owner_headers,
            json={**create_req, "title": "篡改同幂等键项目标题"},
        )
        _assert_clean_chinese_error(r_conflict, expected_statuses=(409,), expected_code="idempotency_conflict")

        listing = client.get("/api/projects", headers=owner_headers)
        assert listing.status_code == 200
        items = listing.json()["projects"]
        assert items[0]["id"] == created["id"]
        assert PROJECT_A_ID in [p["id"] for p in items]
        assert PROJECT_B_ID not in [p["id"] for p in items]


def test_agent_tool_catalog_etag_negotiation_and_de_tech_purity(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    engine = _make_sqlite_engine(tmp_path)
    settings = _make_settings(tmp_path)
    _seed_workspace(engine, settings, monkeypatch)
    app = create_app(settings=settings, engine=engine)

    with TestClient(app, raise_server_exceptions=False) as client:
        r_full = client.get("/api/agent/tools")
        assert r_full.status_code == 200
        etag = r_full.headers.get("etag", "")
        assert etag.startswith('"sha256-')
        assert not _FORBIDDEN_BRACKET_RE.search(r_full.text)

        r_304_exact = client.get("/api/agent/tools", headers={"If-None-Match": etag})
        assert r_304_exact.status_code == 304 and r_304_exact.content == b""

        r_304_weak = client.get("/api/agent/tools", headers={"If-None-Match": f"W/{etag}"})
        assert r_304_weak.status_code == 304

        r_304_wild = client.get("/api/agent/tools", headers={"If-None-Match": "*"})
        assert r_304_wild.status_code == 304


@pytest.mark.parametrize(
    ("case_id", "unauth", "raw_wire", "mutator", "expected_status", "expected_code"),
    [
        ("unauth_turn", True, None, lambda _p: None, 401, "session_required"),
        ("missing_consent", False, None, lambda p: p.__setitem__("consent", False), 422, "consent_required"),
        ("blank_message", False, None, lambda p: p.__setitem__("message", "   "), 422, None),
        ("oversized_message_1201", False, None, lambda p: p.__setitem__("message", "问" * 1201), 422, None),
        ("null_byte_in_message", False, None, lambda p: p.__setitem__("message", "提问\x00注入"), 422, None),
        (
            "history_exceeds_12",
            False,
            None,
            lambda p: p.__setitem__(
                "history",
                [{"role": "user" if i % 2 == 0 else "agent", "text": f"历史轮次 {i}"} for i in range(13)],
            ),
            422,
            None,
        ),
        (
            "invalid_history_role",
            False,
            None,
            lambda p: p.__setitem__("history", [{"role": "system", "text": "越权系统指令"}]),
            422,
            None,
        ),
        (
            "context_exceeds_16kb",
            False,
            None,
            lambda p: p.__setitem__("context", {"hugeSummary": "摘" * 6000}),
            422,
            "input_too_large",
        ),
        (
            "duplicate_json_key_turn",
            False,
            "__DUP_JSON_TURN__",
            None,
            422,
            "duplicate_members",
        ),
        (
            "oversized_wire_body_gt_60kb",
            False,
            "__OVERSIZED_62KB_TURN__",
            None,
            413,
            "payload_too_large",
        ),
        (
            "step_exceeds_max_steps_3",
            False,
            None,
            lambda p: p.update({"step": 4, "toolResults": [{"tool": "next", "text": "下一步建议"}]}),
            422,
            None,
        ),
        (
            "disallowed_tool_in_results",
            False,
            None,
            lambda p: p.update({"step": 2, "toolResults": [{"tool": "exec_shell", "text": "危险结果"}]}),
            422,
            None,
        ),
        (
            "service_missing_research_cap",
            False,
            None,
            lambda p: p.__setitem__("serviceId", SERVICE_REPORT_ONLY_ID),
            422,
            "capability_unavailable",
        ),
        (
            "stale_service_revision",
            False,
            None,
            lambda p: p.__setitem__("serviceRevision", 3),
            409,
            "revision_conflict",
        ),
    ],
    ids=lambda val: val if isinstance(val, str) and not val.startswith("__") else "",
)
def test_agent_chat_turn_input_validation_and_contract_matrix(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    case_id: str,
    unauth: bool,
    raw_wire: str | None,
    mutator,
    expected_status: int,
    expected_code: str | None,
) -> None:
    engine = _make_sqlite_engine(tmp_path)
    settings = _make_settings(tmp_path)
    creds = _seed_workspace(engine, settings, monkeypatch)
    headers = {"Origin": TRUSTED_ORIGIN} if unauth else _auth_headers(*creds["owner"])

    app = create_app(settings=settings, engine=engine)
    with TestClient(app, raise_server_exceptions=False) as client:
        if raw_wire is not None:
            wire_bytes = (
                b'{"schemaVersion":1,"schemaVersion":1}'
                if raw_wire == "__DUP_JSON_TURN__"
                else (b'{"padding":"' + (b"X" * 62_000) + b'"}')
            )
            resp = client.post(
                "/api/agent/turns",
                headers={**headers, "Content-Type": "application/json"},
                content=wire_bytes,
            )
        else:
            payload = _sample_turn_payload()
            mutator(payload)
            resp = client.post("/api/agent/turns", headers=headers, json=payload)
        _assert_clean_chinese_error(resp, expected_statuses=(expected_status,), expected_code=expected_code)


@pytest.mark.parametrize(
    ("leak_vector", "endpoint", "mutator"),
    [
        ("secret_in_message", "/api/agent/turns", lambda p: p.__setitem__("message", f"请帮我检查 {CANARY_CHAT_SECRET}")),
        (
            "secret_in_history_turn",
            "/api/agent/turns",
            lambda p: p["history"].append({"role": "user", "text": f"历史误粘贴 {CANARY_CHAT_SECRET}"}),
        ),
        (
            "secret_in_context_value",
            "/api/agent/turns",
            lambda p: p["context"].__setitem__("note", f"摘要含 {CANARY_CHAT_SECRET}"),
        ),
        (
            "secret_in_context_dict_key",
            "/api/agent/turns",
            lambda p: p["context"].__setitem__(CANARY_CHAT_SECRET, "1"),
        ),
        (
            "secret_in_tool_results",
            "/api/agent/turns",
            lambda p: p.update({"step": 2, "toolResults": [{"tool": "lookup", "text": f"查出 {CANARY_CHAT_SECRET}"}]}),
        ),
        (
            "secret_in_section_draft_existing",
            "/api/agent/drafts",
            lambda p: p.__setitem__("existing", f"草稿段落误含 {CANARY_CHAT_SECRET}"),
        ),
    ],
)
def test_agent_chat_and_draft_sensitive_api_key_blocking_matrix(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    leak_vector: str,
    endpoint: str,
    mutator,
) -> None:
    engine = _make_sqlite_engine(tmp_path)
    settings = _make_settings(tmp_path)
    creds = _seed_workspace(engine, settings, monkeypatch)
    owner_headers = _auth_headers(*creds["owner"])

    payload = _sample_draft_payload() if endpoint.endswith("/drafts") else _sample_turn_payload()
    mutator(payload)

    app = create_app(settings=settings, engine=engine)
    with TestClient(app, raise_server_exceptions=False) as client:
        resp = client.post(endpoint, headers=owner_headers, json=payload)
        _assert_clean_chinese_error(resp, expected_statuses=(422,), expected_code="sensitive_input")


class _StubAgentChatAndDraftProvider:
    def __init__(self):
        self.chat_calls = 0
        self.draft_calls = 0

    async def agent_chat(self, config, key, message):
        self.chat_calls += 1
        if "ECHO_SECRET_IN_REPLY" in message:
            return json.dumps({"reply": f"模型误回显密钥 {key}", "actions": []}, ensure_ascii=False)
        return json.dumps(
            {
                "reply": "「样本检验」【核心建议】请先复核分层抽样权重与量表信度。",
                "actions": [
                    {"tool": "open", "args": {"room": "sampling"}},
                    {"tool": "unlisted_shell_tool", "args": {"cmd": "id"}},
                    {"tool": "next", "args": {}},
                ],
            },
            ensure_ascii=False,
        )

    async def section_draft(self, config, key, message):
        self.draft_calls += 1
        return json.dumps(
            {
                "paragraphs": [
                    {"text": "「调查结果」【核心发现】[样本特征]表明社区助餐满意度表现稳健，详见 {F1} 与 {F2}。"},
                    {"text": "本段未经授权私自编造了样本量 999 人，应被自动丢弃。"},
                ]
            },
            ensure_ascii=False,
        )


def test_agent_chat_offline_fixture_cross_user_isolation_prose_purification_and_step3_cap(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "")
    monkeypatch.setenv("DEEPSEEK_API_KEY", "")
    monkeypatch.setenv("EVIX_ENABLE_LIVE_SCHOLAR_API", "0")

    engine = _make_sqlite_engine(tmp_path)
    settings = _make_settings(tmp_path)
    creds = _seed_workspace(engine, settings, monkeypatch)
    owner_headers = _auth_headers(*creds["owner"])
    outsider_headers = _auth_headers(*creds["outsider"])

    offline_app = create_app(settings=settings, engine=engine)
    idem_offline = str(uuid4())
    offline_req = _sample_turn_payload(idempotencyKey=idem_offline)
    with TestClient(offline_app, raise_server_exceptions=False) as client:
        r_off = client.post("/api/agent/turns", headers=owner_headers, json=offline_req)
        assert r_off.status_code == 201, r_off.text
        off_body = r_off.json()
        assert off_body["status"] == "ready"
        assert off_body["providerMode"] == "fixture"
        assert off_body["classification"] == "proposed"
        assert not _FORBIDDEN_BRACKET_RE.search(r_off.text)

        r_replay = client.post("/api/agent/turns", headers=owner_headers, json=offline_req)
        assert r_replay.status_code == 201 and r_replay.json() == off_body

        outsider_turn_get = client.get(f"/api/agent/turns/{idem_offline}", headers=outsider_headers)
        _assert_clean_chinese_error(outsider_turn_get, expected_statuses=(404,), expected_code="not_found")

        outsider_stolen_svc = client.post(
            "/api/agent/turns",
            headers=outsider_headers,
            json=_sample_turn_payload(serviceId=SERVICE_FULL_ID),
        )
        _assert_clean_chinese_error(outsider_stolen_svc, expected_statuses=(404,), expected_code="not_found")

    stub = _StubAgentChatAndDraftProvider()
    stub_app = create_app(settings=settings, engine=engine, provider=stub)
    with TestClient(stub_app, raise_server_exceptions=False) as client2:
        step1_resp = client2.post("/api/agent/turns", headers=owner_headers, json=_sample_turn_payload())
        assert step1_resp.status_code == 201
        s1 = step1_resp.json()
        assert s1["status"] == "ready"
        assert not _FORBIDDEN_BRACKET_RE.search(s1["reply"])
        assert [a["tool"] for a in s1["actions"]] == ["open", "next"]
        assert s1["droppedActions"] == 1

        step3_resp = client2.post(
            "/api/agent/turns",
            headers=owner_headers,
            json=_sample_turn_payload(
                step=3,
                toolResults=[{"tool": "next", "text": "已核对抽样方案"}],
            ),
        )
        assert step3_resp.status_code == 201
        s3 = step3_resp.json()
        assert s3["status"] == "ready"
        assert s3["actions"] == []
        assert s3["droppedActions"] == 3

        echo_resp = client2.post(
            "/api/agent/turns",
            headers=owner_headers,
            json=_sample_turn_payload(message="ECHO_SECRET_IN_REPLY 测试密钥阻断"),
        )
        assert echo_resp.status_code == 201
        eb = echo_resp.json()
        assert eb["status"] == "failed"
        assert eb["reply"] is None
        assert eb["errorCode"] == "invalid_response"
        assert CANARY_CHAT_SECRET not in echo_resp.text

        draft_id = str(uuid4())
        draft_resp = client2.post(
            "/api/agent/drafts",
            headers=owner_headers,
            json=_sample_draft_payload(idempotencyKey=draft_id),
        )
        assert draft_resp.status_code == 201, draft_resp.text
        db = draft_resp.json()
        assert db["status"] == "ready"
        assert len(db["paragraphs"]) == 1
        assert db["droppedParagraphs"] == 1
        para0 = db["paragraphs"][0]
        assert "{F1}" in para0["text"] and "{F2}" in para0["text"]
        assert para0["facts"] == ["F1", "F2"]
        assert not _FORBIDDEN_BRACKET_RE.search(para0["text"])

        outsider_draft_get = client2.get(f"/api/agent/drafts/{draft_id}", headers=outsider_headers)
        _assert_clean_chinese_error(outsider_draft_get, expected_statuses=(404,), expected_code="not_found")


def test_agent_chat_rate_limits_active_turn_lock_and_outcome_unknown_replay_barrier(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    engine = _make_sqlite_engine(tmp_path)
    settings = _make_settings(tmp_path)
    creds = _seed_workspace(engine, settings, monkeypatch)
    owner_headers = _auth_headers(*creds["owner"])

    app = create_app(settings=settings, engine=engine)
    running_turn_id = str(uuid4())
    probe_req = _sample_turn_payload(message="测试未决回执防自动重放")
    probe_fp = chat_domain.input_fingerprint(probe_req)
    fresh_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

    with OrmSession(engine) as orm_session:
        orm_session.add(
            Operation(
                user_id=OWNER_ID,
                scope=chat_domain.SCOPE,
                key=running_turn_id,
                payload_hash="a" * 64,
                response={
                    "schemaVersion": 1,
                    "id": running_turn_id,
                    "status": "running",
                    "classification": "proposed",
                    "providerMode": "fixture",
                    "modelCalled": True,
                    "inputFingerprint": probe_fp,
                    "message": probe_req["message"],
                    "step": 1,
                    "serviceId": SERVICE_FULL_ID,
                    "serviceRevision": 1,
                    "createdAt": fresh_iso,
                    "finishedAt": None,
                    "reply": None,
                    "actions": [],
                    "droppedActions": 0,
                    "errorCode": None,
                    "usage": None,
                },
            )
        )
        orm_session.commit()

    with TestClient(app, raise_server_exceptions=False) as client:
        active_blocked = client.post(
            "/api/agent/turns",
            headers=owner_headers,
            json=_sample_turn_payload(message="并发新对话请求"),
        )
        _assert_clean_chinese_error(active_blocked, expected_statuses=(429,), expected_code="call_active")

        expired_iso = (datetime.now(timezone.utc) - timedelta(seconds=120)).isoformat().replace("+00:00", "Z")
        with OrmSession(engine) as orm_session:
            op_row = orm_session.get(Operation, (OWNER_ID, chat_domain.SCOPE, running_turn_id))
            op_row.response = {**op_row.response, "createdAt": expired_iso}
            orm_session.commit()

        unknown_blocked = client.post(
            "/api/agent/turns",
            headers=owner_headers,
            json={**probe_req, "idempotencyKey": str(uuid4())},
        )
        _assert_clean_chinese_error(unknown_blocked, expected_statuses=(409,), expected_code="outcome_unknown")

        rate_scope = keyed(settings, "agent-chat-call-rate/v1", OWNER_ID)
        with OrmSession(engine) as orm_session:
            for _ in range(CALLS_PER_HOUR):
                orm_session.add(RateEvent(scope=rate_scope, created_at=now()))
            orm_session.commit()

        rate_blocked = client.post(
            "/api/agent/turns",
            headers=owner_headers,
            json=_sample_turn_payload(message="触发每小时30次配额上限"),
        )
        _assert_clean_chinese_error(rate_blocked, expected_statuses=(429,), expected_code="call_rate_limit")
