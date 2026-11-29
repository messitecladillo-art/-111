"""Permanent CI guard for Autonomous Research HTTP Routes, Grounding Endpoints & SSE Contracts.

Covers Wave 31 (`CI-BE-35` — 35th backend permanent CI guard / 55th full-stack CI guard):
1. Strict `type(...) is int` Budget & Run-Creation Input Contract Matrix:
   - Enforces `type(maxToolCalls) is int` (`True`/`False` booleans, floats, strings, arrays -> `422
     invalid_input`) and `[8, 32]` budget range (`0`, negative, `7`, `33`, `> 60` -> `422
     invalid_budget`), plus `datasetMode`, `leaseMode`, `goal`, `geography`, `idempotencyKey`,
     duplicate JSON keys (`422 duplicate_members`), media type (`415`), and body size (`413`).
2. Inline Dataset Bounds, Open-Text Privacy Isolation & Secret-Echo Prevention:
   - Rejects malformed `inlineDataset` schemas, deep JSON nesting, and missing `surveyReleaseRef`;
     verifies open-text (`type="text"`) PII answers are stripped from persisted checkpoints, JSON
     views, and SSE frames; blocks model service secret-key echo (`422 sensitive_input`) and stale
     `serviceRevision` (`409 revision_conflict`).
3. County Gazetteer (`GET /api/projects/{project_id}/grounding/counties`) Sanitization & Lookup:
   - Verifies exact 6-digit GB/T 2260 adcodes (`330782` 义乌市, `522630` 台江县), fuzzy Chinese region
     matching, honest empty-list return on unknown regions, and strict `q` / `limit` / control-char
     validation (`422`).
4. Citation Verification (`POST /api/projects/{project_id}/grounding/verify-citation`) Offline Honesty:
   - Enforces zero external network calls when `EVIX_ENABLE_LIVE_SCHOLAR_API=0`, verifying curated
     classics resolve (`verified=True`) while unknown DOIs, invalid DOI syntax, and fabricated
     queries honestly return `verified=False`, `citation=None`, `matches=[]` without hallucinating
     journals or authors, and rejects empty/oversized/control-char payloads (`422`).
5. Full 4-Role RBAC (`owner` / `editor` / `viewer` / `outsider`), Auth (`401`) & CSRF/Origin (`403`):
   - Verifies `401 session_required`, `403 csrf_required` / `origin_forbidden`, `outsider` `404
     not_found` across all routes, `viewer` read-access (`200`) paired with strict write blocking
     (`403 permission_denied` on create/resume/cancel), and `editor` run lifecycle permissions.
6. Run Lifecycle, Optimistic Concurrency (`409`), Idempotency, Plot/Stat Routes & SSE Wire Contract:
   - Verifies `milestone_gated` pause/steer/abort/cancel transitions, `expectedRevision` `409`
     conflict locks, idempotency replay & `409 idempotency_conflict`, SSE headers and
     `max(afterSeq, Last-Event-ID)` cursor replay, and 100% pure Chinese de-technicalized responses
     (`0` forbidden brackets, `0` tracebacks/paths, `0` private jargon, `0` HTTP `500`).
"""

from __future__ import annotations

from datetime import timezone
import json
from pathlib import Path
import re
import secrets
import sqlite3
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient
import httpx
import pytest
import sqlalchemy as sa
from sqlalchemy import create_engine, event
from sqlalchemy.dialects.sqlite.base import DATETIME as SqDateTime

from application.providers import FixtureProvider
from evix_api.app import create_app
from infrastructure.database.models import AutonomousRun, Base
from infrastructure.settings import Settings

ORIGIN = "http://localhost:3180"

FORBIDDEN_BRACKETS_RE = re.compile("[\u300c\u300d\u300e\u300f\u3010\u3011]")
PRIVATE_JARGON_RE = re.compile(
    r"\b(?:ReAct|DAG|EpistemicGraph|RunLease|BYOK|Bento|Atypica)\b|\u6c99\u76d2|\u7b97\u5b50",
)
CHINESE_CHAR_RE = re.compile(r"[\u4e00-\u9fff]")
STACK_OR_EXCEPTION_RE = re.compile(
    r"Traceback\s*\(most recent call last\)"
    r"|File\s+\"[^\"]+\",\s*line\s+\d+"
    r"|\b(?:RuntimeError|ValueError|KeyError|TypeError|AttributeError|SQLAlchemyError"
    r"|IntegrityError|OperationalError|RequestValidationError|StarletteHTTPException)\b",
    re.IGNORECASE,
)
LOCAL_PATH_OR_URI_RE = re.compile(
    r"(?:(?<![A-Za-z])[A-Za-z]:[\\/][^\s\"'<>]+)"
    r"|(?:/(?:Users|home|var|tmp|etc|opt|private|root)/[^\s\"'<>]+)"
    r"|(?:postgresql(?:\+[a-z0-9]+)?|mysql(?:\+[a-z0-9]+)?|sqlite)://",
    re.IGNORECASE,
)


class _AwareSqDateTime(SqDateTime):
    """Ensure SQLite returns UTC-aware `datetime` objects matching PostgreSQL `TIMESTAMPTZ`."""

    def result_processor(self, dialect: Any, coltype: Any):
        base = super().result_processor(dialect, coltype)

        def _process(value: Any) -> Any:
            parsed = base(value) if base else value
            if parsed is not None and getattr(parsed, "tzinfo", None) is None:
                return parsed.replace(tzinfo=timezone.utc)
            return parsed

        return _process


class _PgCompatCursor(sqlite3.Cursor):
    """Translate PostgreSQL `SET LOCAL ...` session statements into no-op `SELECT 1` on SQLite."""

    def execute(self, sql: str, parameters: Any = ()):
        if sql.lstrip().upper().startswith("SET LOCAL "):
            return super().execute("SELECT 1")
        return super().execute(sql, parameters)


class _PgCompatConnection(sqlite3.Connection):
    def cursor(self, *args: Any, **kwargs: Any):
        kwargs.setdefault("factory", _PgCompatCursor)
        return super().cursor(*args, **kwargs)


def _build_wal_sqlite_engine(db_file: Path):
    engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={
            "check_same_thread": False,
            "timeout": 15.0,
            "factory": _PgCompatConnection,
        },
    )
    engine.dialect.colspecs = {**engine.dialect.colspecs, sa.DateTime: _AwareSqDateTime}

    @event.listens_for(engine, "connect")
    def _on_connect(dbapi_conn: Any, _record: Any) -> None:
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA synchronous=NORMAL")
        cur.execute("PRAGMA busy_timeout=10000")
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()
        dbapi_conn.create_function("set_config", 3, lambda _k, val, _local: val)
        dbapi_conn.create_function("pg_advisory_xact_lock", 1, lambda _key: 1)

    Base.metadata.create_all(engine)
    return engine


def _make_settings(tmp_path: Path, **overrides: Any) -> Settings:
    invited = [
        "owner_auto@example.test",
        "editor_auto@example.test",
        "viewer_auto@example.test",
        "outsider_auto@example.test",
        "csrf_auto@example.test",
    ]
    base: dict[str, Any] = {
        "mode": "local_test",
        "database_url": "postgresql+psycopg://unused:synthetic_pw_99@127.0.0.1:55432/evix_autonomous_guard",
        "allowed_origins": [ORIGIN],
        "invited_emails": invited,
        "auth_secret": secrets.token_hex(32),
        "keyring": {"v1": secrets.token_hex(32)},
        "mail_mode": "fixture",
        "provider_mode": "fixture",
        "mailbox_dir": tmp_path / "mailbox",
        "sav_temp_dir": tmp_path / "sav-imports",
        "preflight_temp_dir": tmp_path / "preflight-imports",
    }
    base.update(overrides)
    return Settings(**base)


def _build_inline_dataset(*, row_count: int = 36, open_secret: str = "受访者绝密隐私姓名与电话13800138000") -> dict[str, Any]:
    questions = [
        {
            "id": "q_trust_1",
            "variable": "trust_1",
            "text": "助餐准点率信赖度评分",
            "type": "likert",
            "min": 1,
            "max": 5,
            "minLabel": "非常不满意",
            "maxLabel": "非常满意",
            "reverse": False,
            "required": True,
            "condition": None,
            "purpose": "predictor",
            "analysis": "regression",
            "choices": [],
        },
        {
            "id": "q_adopt",
            "variable": "adopt_score",
            "text": "持续采纳意愿评分",
            "type": "number",
            "min": 1,
            "max": 5,
            "required": True,
            "condition": None,
            "purpose": "outcome",
            "analysis": "regression",
            "choices": [],
        },
        {
            "id": "q_open_note",
            "variable": "open_note",
            "text": "开放题隐私补充建议",
            "type": "text",
            "required": False,
            "condition": None,
            "purpose": "open_text",
            "analysis": "withheld",
            "choices": [],
        },
    ]
    vis = {q["id"]: True for q in questions}
    rows = []
    for idx in range(row_count):
        t1 = 1 + (idx % 5)
        adopt = round(min(5.0, max(1.0, 0.78 * t1 + (0.25 if idx % 3 == 0 else 0.05))), 2)
        rows.append(
            {
                "answers": {
                    "q_trust_1": t1,
                    "q_adopt": adopt,
                    "q_open_note": f"{open_secret}#{idx}",
                },
                "visibility": dict(vis),
            }
        )
    return {
        "title": "县域长者社区助餐内联脱敏编码样本集",
        "classification": "simulated",
        "questions": questions,
        "rows": rows,
    }


def _assert_zero_editorial_or_boundary_leaks(
    value: Any,
    *,
    label: str,
    forbidden_secret: str | None = None,
) -> None:
    serialized = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    if forbidden_secret:
        assert forbidden_secret not in serialized, f"{label} echoed canary secret!"
    assert not FORBIDDEN_BRACKETS_RE.search(serialized), f"{label} leaked forbidden brackets: {serialized!r}"
    assert not PRIVATE_JARGON_RE.search(serialized), f"{label} leaked private jargon: {serialized!r}"
    assert not STACK_OR_EXCEPTION_RE.search(serialized), f"{label} leaked traceback/exception: {serialized!r}"
    assert not LOCAL_PATH_OR_URI_RE.search(serialized), f"{label} leaked host path or DB URI: {serialized!r}"


def _assert_clean_chinese_api_error(
    resp: Any,
    *,
    expected_status: int,
    expected_code: str | None = None,
    forbidden_secret: str | None = None,
) -> dict[str, str]:
    assert resp.status_code != 500, f"Unexpected 500 Internal Server Error: {resp.text}"
    assert resp.status_code == expected_status, f"Expected {expected_status}, got {resp.status_code}: {resp.text}"
    _assert_zero_editorial_or_boundary_leaks(
        resp.text,
        label=f"HTTP {resp.status_code}",
        forbidden_secret=forbidden_secret,
    )
    payload = resp.json()
    assert set(payload.keys()) == {"error"}, payload
    err = payload["error"]
    assert set(err.keys()) == {"code", "message"}, payload
    if expected_code is not None:
        assert err["code"] == expected_code, f"Expected code {expected_code!r}, got {err['code']!r}: {payload}"
    assert isinstance(err["message"], str) and CHINESE_CHAR_RE.search(err["message"]), payload
    return err


def _parse_sse_wire(raw_text: str) -> list[dict[str, Any]]:
    if not raw_text:
        return []
    assert raw_text.endswith("\n\n"), f"SSE frames must end with double LF: {raw_text!r}"
    blocks = [blk for blk in raw_text.split("\n\n") if blk]
    frames: list[dict[str, Any]] = []
    for blk in blocks:
        lines = blk.split("\n")
        assert len(lines) == 3, f"Expected exact 3-line id/event/data SSE frame, got: {lines!r}"
        assert lines[0].startswith("id: ")
        assert lines[1].startswith("event: ")
        assert lines[2].startswith("data: ")
        seq_id = int(lines[0][4:])
        ev_type = lines[1][7:]
        data_obj = json.loads(lines[2][6:])
        assert data_obj["seq"] == seq_id
        assert data_obj["eventType"] == ev_type
        frames.append({"id": seq_id, "event": ev_type, "data": data_obj})
    return frames


@pytest.fixture(scope="module")
def shared_auto_env(tmp_path_factory: pytest.TempPathFactory):
    root_tmp = tmp_path_factory.mktemp("autonomous_routes_guard")
    settings = _make_settings(root_tmp)
    engine = _build_wal_sqlite_engine(root_tmp / "autonomous_routes_guard.db")
    deliveries: dict[str, tuple[str, str]] = {}

    async def _mailer(challenge_id: str, email: str, code: str) -> None:
        deliveries[challenge_id] = (email, code)

    app = create_app(settings, mail=_mailer, provider=FixtureProvider(), engine=engine)
    lifespan_ctx = TestClient(app)
    lifespan_ctx.__enter__()
    opened_clients: list[TestClient] = []
    cached_logins: dict[str, tuple[TestClient, dict[str, Any]]] = {}

    def login(email: str, *, fresh: bool = False) -> tuple[TestClient, dict[str, Any]]:
        if not fresh and email in cached_logins:
            return cached_logins[email]
        client = TestClient(app, raise_server_exceptions=False)
        opened_clients.append(client)
        r_code = client.post("/api/auth/code", headers={"origin": ORIGIN}, json={"email": email})
        assert r_code.status_code == 202, r_code.text
        cid = r_code.json()["challengeId"]
        r_ver = client.post(
            "/api/auth/verify",
            headers={"origin": ORIGIN},
            json={"challengeId": cid, "code": deliveries[cid][1]},
        )
        assert r_ver.status_code == 200, r_ver.text
        sess_json = r_ver.json()
        client.headers.update({"origin": ORIGIN, "x-csrf-token": sess_json["csrfToken"]})
        if not fresh:
            cached_logins[email] = (client, sess_json)
        return client, sess_json

    def make_unauth_client() -> TestClient:
        c = TestClient(app, raise_server_exceptions=False)
        opened_clients.append(c)
        return c

    owner, _ = login("owner_auto@example.test")
    editor, _ = login("editor_auto@example.test")
    viewer, _ = login("viewer_auto@example.test")
    outsider, _ = login("outsider_auto@example.test")

    team_id = owner.get("/api/teams").json()["teams"][0]["id"]
    r_add_ed = owner.post(f"/api/teams/{team_id}/members", json={"email": "editor_auto@example.test", "role": "editor"})
    assert r_add_ed.status_code == 201, r_add_ed.text
    r_add_vw = owner.post(f"/api/teams/{team_id}/members", json={"email": "viewer_auto@example.test", "role": "viewer"})
    assert r_add_vw.status_code == 201, r_add_vw.text

    def create_project(title: str = "县域银发助餐自主实证基准课题") -> dict[str, Any]:
        resp = owner.post(
            "/api/projects",
            json={"idempotencyKey": str(uuid4()), "teamId": team_id, "title": title},
        )
        assert resp.status_code == 201, resp.text
        body = resp.json()
        return body["project"] if "project" in body else body

    base_project = create_project("共享只读校验与RBAC隔离课题")
    r_seed_run = owner.post(
        f"/api/projects/{base_project['id']}/autonomous-runs",
        json={
            "idempotencyKey": str(uuid4()),
            "goal": "基准课题量表信度与子群稳健性核验",
            "geography": "浙江省金华市义乌市",
            "datasetMode": "planted_trap_benchmark",
            "leaseMode": "pi_autonomous",
            "maxToolCalls": 32,
        },
    )
    assert r_seed_run.status_code == 201, r_seed_run.text
    seeded_run = r_seed_run.json()

    yield {
        "app": app,
        "settings": settings,
        "engine": engine,
        "owner": owner,
        "editor": editor,
        "viewer": viewer,
        "outsider": outsider,
        "login": login,
        "make_unauth_client": make_unauth_client,
        "create_project": create_project,
        "team_id": team_id,
        "project_id": base_project["id"],
        "seeded_run": seeded_run,
    }

    for c in opened_clients:
        c.close()
    lifespan_ctx.__exit__(None, None, None)
    engine.dispose()


# ---------------------------------------------------------------------------
# 1. Strict `type(...) is int` Budget & Run-Creation Input Matrix — 19 tests
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("overrides", "expected_code"),
    [
        # Python bool is a subclass of int; `type(raw) is not int` MUST reject True/False!
        ({"maxToolCalls": True}, "invalid_input"),
        ({"maxToolCalls": False}, "invalid_input"),
        # Numeric type rejections (float, numeric string, list, dict)
        ({"maxToolCalls": 16.5}, "invalid_input"),
        ({"maxToolCalls": "24"}, "invalid_input"),
        ({"maxToolCalls": [24]}, "invalid_input"),
        ({"maxToolCalls": {"cap": 24}}, "invalid_input"),
        # Out-of-bounds integer budgets ([8, 32] allowed; 0, negatives, 7, 33, >60 rejected)
        ({"maxToolCalls": 0}, "invalid_budget"),
        ({"maxToolCalls": -1}, "invalid_budget"),
        ({"maxToolCalls": -64}, "invalid_budget"),
        ({"maxToolCalls": 7}, "invalid_budget"),
        ({"maxToolCalls": 33}, "invalid_budget"),
        ({"maxToolCalls": 61}, "invalid_budget"),
        # Enumerated mode & field contract rejections
        ({"datasetMode": "unknown_dataset_source"}, "invalid_dataset_mode"),
        ({"leaseMode": "unbounded_forever"}, "invalid_lease_mode"),
        ({"goal": "短"}, "invalid_input"),
        ({"goal": "探" * 401}, "invalid_input"),
        ({"goal": "县域助餐调研\x00控制字符"}, "invalid_input"),
        ({"geography": "浙" * 121}, "invalid_input"),
        ({"idempotencyKey": "00000000-0000-0000-0000-000000000000"}, "invalid_input"),
        ({"idempotencyKey": "not-a-valid-uuid"}, "invalid_input"),
        ({"unexpectedRogueField": "forbidden"}, "invalid_input"),
    ],
    ids=[
        "budget_bool_true_rejected",
        "budget_bool_false_rejected",
        "budget_float_rejected",
        "budget_string_rejected",
        "budget_list_rejected",
        "budget_dict_rejected",
        "budget_zero_rejected",
        "budget_negative_one_rejected",
        "budget_negative_large_rejected",
        "budget_below_min_7_rejected",
        "budget_above_max_33_rejected",
        "budget_gt_60_rejected",
        "invalid_dataset_mode",
        "invalid_lease_mode",
        "goal_too_short_1_char",
        "goal_too_long_401_chars",
        "goal_control_char_nul",
        "geography_too_long_121_chars",
        "idempotency_nil_uuid",
        "idempotency_malformed_uuid",
        "unexpected_extra_field",
    ],
)
def test_create_autonomous_run_strict_int_budget_and_field_validation_matrix(
    shared_auto_env: dict[str, Any],
    overrides: dict[str, Any],
    expected_code: str,
) -> None:
    owner: TestClient = shared_auto_env["owner"]
    pid: str = shared_auto_env["project_id"]
    payload: dict[str, Any] = {
        "idempotencyKey": str(uuid4()),
        "goal": "检验县域助餐满意度量表信度与分层异质性",
        "geography": "浙江省湖州市安吉县",
        "datasetMode": "planted_trap_benchmark",
        "leaseMode": "pi_autonomous",
        "maxToolCalls": 24,
    }
    payload.update(overrides)
    resp = owner.post(f"/api/projects/{pid}/autonomous-runs", json=payload)
    _assert_clean_chinese_api_error(resp, expected_status=422, expected_code=expected_code)


def test_autonomous_routes_wire_envelope_duplicate_keys_media_type_and_payload_cap(
    shared_auto_env: dict[str, Any],
) -> None:
    owner: TestClient = shared_auto_env["owner"]
    pid: str = shared_auto_env["project_id"]

    # Non-UUID project_id on autonomous routes -> 422 invalid_input
    r_bad_pid = owner.get("/api/projects/not-a-uuid/autonomous-runs")
    _assert_clean_chinese_api_error(r_bad_pid, expected_status=422, expected_code="invalid_input")

    # Duplicate JSON member keys -> 422 duplicate_members
    dup_raw = (
        '{"idempotencyKey":"'
        + str(uuid4())
        + '","goal":"重复字段拦截验证","goal":"覆盖尝试","datasetMode":"planted_trap_benchmark"}'
    )
    r_dup = owner.post(
        f"/api/projects/{pid}/autonomous-runs",
        content=dup_raw.encode("utf-8"),
        headers={"content-type": "application/json"},
    )
    _assert_clean_chinese_api_error(r_dup, expected_status=422, expected_code="duplicate_members")

    # Non-JSON Content-Type -> 415 unsupported_media_type
    r_media = owner.post(
        f"/api/projects/{pid}/autonomous-runs",
        content=b"plain-text-body",
        headers={"content-type": "text/plain"},
    )
    _assert_clean_chinese_api_error(r_media, expected_status=415, expected_code="unsupported_media_type")

    # Advertised Content-Length exceeding 2.5 MB -> 413 payload_too_large
    r_oversize = owner.post(
        f"/api/projects/{pid}/autonomous-runs",
        content=b"{}",
        headers={"content-type": "application/json", "content-length": "2500001"},
    )
    _assert_clean_chinese_api_error(r_oversize, expected_status=413, expected_code="payload_too_large")


# ---------------------------------------------------------------------------
# 2. Inline Dataset Bounds, Open-Text Privacy & Secret-Echo Guard — 8 tests
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("dataset_mode", "extra_fields", "expected_code"),
    [
        ("inline_dataset", {}, "invalid_inline_dataset"),
        ("inline_dataset", {"inlineDataset": None}, "invalid_inline_dataset"),
        ("inline_dataset", {"inlineDataset": "not-an-object"}, "invalid_inline_dataset"),
        ("inline_dataset", {"inlineDataset": {"questions": "not-a-list", "rows": []}}, "invalid_inline_dataset"),
        ("inline_dataset", {"inlineDataset": {"questions": [], "rows": "not-a-list"}}, "invalid_inline_dataset"),
        ("survey_release", {}, "survey_release_required"),
        ("survey_release", {"surveyReleaseRef": 12345}, "survey_release_required"),
    ],
    ids=[
        "inline_missing",
        "inline_null",
        "inline_string",
        "inline_questions_not_list",
        "inline_rows_not_list",
        "survey_release_missing_ref",
        "survey_release_non_string_ref",
    ],
)
def test_inline_dataset_and_survey_release_schema_rejection_matrix(
    shared_auto_env: dict[str, Any],
    dataset_mode: str,
    extra_fields: dict[str, Any],
    expected_code: str,
) -> None:
    owner: TestClient = shared_auto_env["owner"]
    pid: str = shared_auto_env["project_id"]
    payload: dict[str, Any] = {
        "idempotencyKey": str(uuid4()),
        "goal": "验证内联匿名数据集结构化边界校验",
        "datasetMode": dataset_mode,
        **extra_fields,
    }
    resp = owner.post(f"/api/projects/{pid}/autonomous-runs", json=payload)
    _assert_clean_chinese_api_error(resp, expected_status=422, expected_code=expected_code)


def test_inline_dataset_deep_json_nesting_rejected_without_500(
    shared_auto_env: dict[str, Any],
) -> None:
    owner: TestClient = shared_auto_env["owner"]
    pid: str = shared_auto_env["project_id"]
    nested: Any = "leaf"
    for _ in range(18):
        nested = {"n": nested}
    resp = owner.post(
        f"/api/projects/{pid}/autonomous-runs",
        json={
            "idempotencyKey": str(uuid4()),
            "goal": "超深嵌套JSON防御核验",
            "datasetMode": "inline_dataset",
            "inlineDataset": {"questions": [], "rows": [nested]},
        },
    )
    _assert_clean_chinese_api_error(resp, expected_status=422, expected_code="invalid_input")


def test_inline_dataset_open_text_pii_redaction_and_budget_boundary_acceptance(
    shared_auto_env: dict[str, Any],
) -> None:
    owner: TestClient = shared_auto_env["owner"]
    engine = shared_auto_env["engine"]
    proj = shared_auto_env["create_project"]("内联数据集开放题脱敏与预算上下界验证")
    pid = proj["id"]
    open_pii = "受访者绝密隐私姓名张三身份证号330102195001019999"

    # Lower inclusive budget bound maxToolCalls=8 accepted on milestone_gated inline_dataset
    r_min_budget = owner.post(
        f"/api/projects/{pid}/autonomous-runs",
        json={
            "idempotencyKey": str(uuid4()),
            "goal": "验证工具调用预算下界8步合法受理",
            "datasetMode": "inline_dataset",
            "leaseMode": "milestone_gated",
            "maxToolCalls": 8,
            "inlineDataset": _build_inline_dataset(row_count=36, open_secret=open_pii),
        },
    )
    assert r_min_budget.status_code == 201, r_min_budget.text
    assert r_min_budget.json()["lease"]["maxToolCalls"] == 8

    # Full pi_autonomous completion on inline_dataset containing open-text PII
    r_inline = owner.post(
        f"/api/projects/{pid}/autonomous-runs",
        json={
            "idempotencyKey": str(uuid4()),
            "goal": "验证内联编码数据统计探索与开放题隐私物理隔离",
            "geography": "浙江省杭州市临安区",
            "datasetMode": "inline_dataset",
            "leaseMode": "pi_autonomous",
            "maxToolCalls": 20,
            "inlineDataset": _build_inline_dataset(row_count=40, open_secret=open_pii),
        },
    )
    assert r_inline.status_code == 201, r_inline.text
    _assert_zero_editorial_or_boundary_leaks(r_inline.text, label="inline_dataset 201", forbidden_secret=open_pii)
    run_body = r_inline.json()
    run_id = run_body["runId"]
    assert run_body["lease"]["maxToolCalls"] == 20
    assert run_body["lease"]["usedToolCalls"] <= 20
    assert run_body["datasetSummary"]["datasetMode"] == "inline_dataset"
    assert run_body["datasetSummary"]["rawRowCount"] == 40

    # Stream and DB checkpoint must contain zero trace of open-text PII
    r_stream = owner.get(f"/api/projects/{pid}/autonomous-runs/{run_id}/stream")
    assert r_stream.status_code == 200
    _assert_zero_editorial_or_boundary_leaks(r_stream.text, label="inline_dataset SSE", forbidden_secret=open_pii)

    with sa.orm.Session(engine) as db_sess:
        persisted = db_sess.get(AutonomousRun, run_id)
        assert persisted is not None
        cp_dump = json.dumps(persisted.checkpoint_json, ensure_ascii=False)
        assert open_pii not in cp_dump, "Open-text PII leaked into AutonomousRun.checkpoint_json!"


def test_model_service_secret_echo_blocking_and_service_revision_conflict(
    shared_auto_env: dict[str, Any],
) -> None:
    owner: TestClient = shared_auto_env["owner"]
    outsider: TestClient = shared_auto_env["outsider"]
    pid: str = shared_auto_env["project_id"]
    canary_secret = f"sk-autonomous-canary-secret-{uuid4().hex}"

    r_svc = owner.post(
        "/api/services",
        json={
            "label": "自主研究统计服务连接",
            "provider": "openai",
            "baseUrl": "https://api.openai.com/v1",
            "model": "gpt-4.1-mini",
            "maxOutputTokens": 2048,
            "capabilities": ["research", "report"],
            "apiKey": canary_secret,
            "idempotencyKey": str(uuid4()),
        },
    )
    assert r_svc.status_code == 201, r_svc.text
    svc_raw = r_svc.json()
    svc = svc_raw["service"] if "service" in svc_raw else svc_raw
    svc_id = svc["id"]
    svc_rev = svc["revision"]

    # Embedding the service's secret key inside `goal` -> 422 sensitive_input (zero echo!)
    r_leak = owner.post(
        f"/api/projects/{pid}/autonomous-runs",
        json={
            "idempotencyKey": str(uuid4()),
            "goal": f"请使用密钥 {canary_secret} 运行探索",
            "datasetMode": "planted_trap_benchmark",
            "serviceId": svc_id,
            "serviceRevision": svc_rev,
        },
    )
    _assert_clean_chinese_api_error(
        r_leak,
        expected_status=422,
        expected_code="sensitive_input",
        forbidden_secret=canary_secret,
    )

    # Stale serviceRevision -> 409 revision_conflict
    r_stale = owner.post(
        f"/api/projects/{pid}/autonomous-runs",
        json={
            "idempotencyKey": str(uuid4()),
            "goal": "验证模型服务乐观锁版本号冲突拦截",
            "datasetMode": "planted_trap_benchmark",
            "serviceId": svc_id,
            "serviceRevision": svc_rev + 99,
        },
    )
    _assert_clean_chinese_api_error(r_stale, expected_status=409, expected_code="revision_conflict")

    # Foreign/nonexistent serviceId -> 404 not_found
    r_outsider_svc = outsider.post(
        "/api/services",
        json={
            "label": "外部租户私有连接",
            "provider": "openai",
            "baseUrl": "https://api.openai.com/v1",
            "model": "gpt-4.1-mini",
            "maxOutputTokens": 2048,
            "capabilities": ["research"],
            "apiKey": f"sk-outsider-canary-{uuid4().hex}",
            "idempotencyKey": str(uuid4()),
        },
    )
    assert r_outsider_svc.status_code == 201, r_outsider_svc.text
    outsider_svc_raw = r_outsider_svc.json()
    outsider_svc_id = (outsider_svc_raw["service"] if "service" in outsider_svc_raw else outsider_svc_raw)["id"]

    r_foreign_svc = owner.post(
        f"/api/projects/{pid}/autonomous-runs",
        json={
            "idempotencyKey": str(uuid4()),
            "goal": "验证跨账户模型服务隔离拦截",
            "datasetMode": "planted_trap_benchmark",
            "serviceId": outsider_svc_id,
        },
    )
    _assert_clean_chinese_api_error(r_foreign_svc, expected_status=404, expected_code="not_found")


# ---------------------------------------------------------------------------
# 3. County Gazetteer Sanitization, Lookup & Bounds — 10 tests
# ---------------------------------------------------------------------------


def test_county_gazetteer_exact_adcodes_fuzzy_names_and_unmatched_honesty(
    shared_auto_env: dict[str, Any],
) -> None:
    owner: TestClient = shared_auto_env["owner"]
    pid: str = shared_auto_env["project_id"]

    # Exact 6-digit GB/T 2260 adcodes: 330782 (义乌市) and 522630 (台江县)
    r_yiwu = owner.get(f"/api/projects/{pid}/grounding/counties", params={"q": "330782", "limit": 5})
    assert r_yiwu.status_code == 200, r_yiwu.text
    _assert_zero_editorial_or_boundary_leaks(r_yiwu.text, label="counties 330782")
    yiwu_data = r_yiwu.json()
    assert yiwu_data["projectId"] == pid
    assert yiwu_data["matches"][0]["code"] == "330782"
    assert yiwu_data["matches"][0]["name"] == "义乌市"
    assert yiwu_data["matches"][0]["provinceName"] == "浙江省"
    assert "adcode:330782" in yiwu_data["evidenceRefs"]
    assert len(yiwu_data["receiptHash"]) == 64

    r_taijiang = owner.get(f"/api/projects/{pid}/grounding/counties", params={"q": "522630", "limit": 3})
    assert r_taijiang.status_code == 200, r_taijiang.text
    _assert_zero_editorial_or_boundary_leaks(r_taijiang.text, label="counties 522630")
    tj_data = r_taijiang.json()
    assert tj_data["matches"][0]["code"] == "522630"
    assert tj_data["matches"][0]["name"] == "台江县"
    assert tj_data["matches"][0]["provinceName"] == "贵州省"

    # Fuzzy multi-token region query respects `limit` and returns deterministic receiptHash
    r_fuzzy1 = owner.get(f"/api/projects/{pid}/grounding/counties", params={"q": "浙江 安吉", "limit": 2})
    r_fuzzy2 = owner.get(f"/api/projects/{pid}/grounding/counties", params={"q": "浙江 安吉", "limit": 2})
    assert r_fuzzy1.status_code == 200
    f1 = r_fuzzy1.json()
    assert 1 <= len(f1["matches"]) <= 2
    assert any("安吉" in m["name"] for m in f1["matches"])
    assert f1["receiptHash"] == r_fuzzy2.json()["receiptHash"]

    # Nonexistent region query returns honest empty list with zero fabricated county metadata
    r_none = owner.get(
        f"/api/projects/{pid}/grounding/counties",
        params={"q": "虚构亚特兰蒂斯特别自治县999999", "limit": 5},
    )
    assert r_none.status_code == 200, r_none.text
    none_data = r_none.json()
    assert none_data["matches"] == []
    assert none_data["evidenceRefs"] == []


@pytest.mark.parametrize(
    ("project_override", "query_params"),
    [
        (None, {}),
        (None, {"q": ""}),
        (None, {"q": "    "}),
        (None, {"q": "县" * 81}),
        (None, {"q": "义乌\x07市"}),
        (None, {"q": "330782", "limit": 0}),
        (None, {"q": "330782", "limit": -1}),
        (None, {"q": "330782", "limit": 21}),
        (None, {"q": "330782", "limit": "not-int"}),
        ("invalid-project-uuid", {"q": "330782", "limit": 5}),
    ],
    ids=[
        "missing_q",
        "empty_q",
        "whitespace_only_q",
        "oversized_q_81_chars",
        "control_char_in_q",
        "limit_zero",
        "limit_negative",
        "limit_above_20",
        "limit_non_integer",
        "invalid_project_uuid",
    ],
)
def test_county_gazetteer_query_and_limit_sanitization_bounds(
    shared_auto_env: dict[str, Any],
    project_override: str | None,
    query_params: dict[str, Any],
) -> None:
    owner: TestClient = shared_auto_env["owner"]
    pid = project_override or shared_auto_env["project_id"]
    resp = owner.get(f"/api/projects/{pid}/grounding/counties", params=query_params)
    _assert_clean_chinese_api_error(resp, expected_status=422, expected_code="invalid_input")


# ---------------------------------------------------------------------------
# 4. Citation Verification Offline Honesty & Input Bounds — 10 tests
# ---------------------------------------------------------------------------


def test_citation_verify_curated_hits_and_unverified_honesty_with_zero_network_io(
    shared_auto_env: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("EVIX_ENABLE_LIVE_SCHOLAR_API", "0")

    def _forbid_network(*_args: Any, **_kwargs: Any):
        raise AssertionError("External Crossref HTTP call forbidden when EVIX_ENABLE_LIVE_SCHOLAR_API=0")

    monkeypatch.setattr(httpx, "get", _forbid_network)

    owner: TestClient = shared_auto_env["owner"]
    pid: str = shared_auto_env["project_id"]

    # 1. Exact curated DOI (URL-prefixed) -> verified=True
    r_firth = owner.post(
        f"/api/projects/{pid}/grounding/verify-citation",
        json={"doi": "https://doi.org/10.1093/biomet/80.1.27"},
    )
    assert r_firth.status_code == 200, r_firth.text
    _assert_zero_editorial_or_boundary_leaks(r_firth.text, label="verify-citation Firth")
    firth = r_firth.json()
    assert firth["verified"] is True
    assert firth["doi"] == "10.1093/biomet/80.1.27"
    assert firth["source"] == "offline_curated_catalog"
    assert firth["citation"]["year"] == 1993
    assert "doi:10.1093/biomet/80.1.27" in firth["evidenceRefs"]

    # 2. Curated bilingual methodology query -> verified=True
    r_cmb = owner.post(
        f"/api/projects/{pid}/grounding/verify-citation",
        json={"query": "共同方法偏差 Harman Podsakoff"},
    )
    assert r_cmb.status_code == 200, r_cmb.text
    cmb = r_cmb.json()
    assert cmb["verified"] is True
    assert cmb["citation"]["doi"] == "10.1037/0021-9010.88.5.879"

    # 3. Nonexistent valid-syntax DOI -> verified=False, citation=None, zero fabricated metadata!
    r_missing = owner.post(
        f"/api/projects/{pid}/grounding/verify-citation",
        json={"doi": "10.9999/nonexistent.evix.hallucination.2099"},
    )
    assert r_missing.status_code == 200, r_missing.text
    _assert_zero_editorial_or_boundary_leaks(r_missing.text, label="verify-citation missing DOI")
    missing = r_missing.json()
    assert missing["verified"] is False
    assert missing["citation"] is None
    assert missing["matches"] == []
    assert missing["evidenceRefs"] == []
    assert missing["source"] == "offline_only_not_found"

    # 4. Malformed DOI syntax -> honest verified=False (invalid_doi_format), never 500 or fake citation
    r_syntax = owner.post(
        f"/api/projects/{pid}/grounding/verify-citation",
        json={"doi": "not-a-doi-at-all"},
    )
    assert r_syntax.status_code == 200, r_syntax.text
    syntax_body = r_syntax.json()
    assert syntax_body["verified"] is False
    assert syntax_body["citation"] is None
    assert syntax_body["matches"] == []
    assert syntax_body["source"] == "invalid_doi_format"

    # 5. Unknown free-text query -> honest verified=False, citation=None
    r_unknown_q = owner.post(
        f"/api/projects/{pid}/grounding/verify-citation",
        json={"query": "2099年虚构星际量子心电感应老年助餐实验"},
    )
    assert r_unknown_q.status_code == 200, r_unknown_q.text
    uq = r_unknown_q.json()
    assert uq["verified"] is False
    assert uq["citation"] is None
    assert uq["matches"] == []


@pytest.mark.parametrize(
    "bad_body",
    [
        {},
        {"query": "", "doi": ""},
        {"query": "   ", "doi": "  "},
        {"query": "文" * 201},
        {"doi": "10.1000/" + ("x" * 115)},
        {"query": "信度核验\x00控制字符"},
        {"doi": "10.1007/\x1fBF02310555"},
        {"query": 12345},
        {"query": "Cronbach alpha", "unexpectedField": True},
    ],
    ids=[
        "empty_object",
        "both_empty_strings",
        "both_whitespace_only",
        "query_gt_200_chars",
        "doi_gt_120_chars",
        "query_control_char",
        "doi_control_char",
        "query_non_string",
        "unexpected_extra_field",
    ],
)
def test_citation_verify_input_bounds_and_control_char_rejection(
    shared_auto_env: dict[str, Any],
    bad_body: dict[str, Any],
) -> None:
    owner: TestClient = shared_auto_env["owner"]
    pid: str = shared_auto_env["project_id"]
    resp = owner.post(f"/api/projects/{pid}/grounding/verify-citation", json=bad_body)
    _assert_clean_chinese_api_error(resp, expected_status=422, expected_code="invalid_input")


# ---------------------------------------------------------------------------
# 5. 4-Role RBAC (`owner`/`editor`/`viewer`/`outsider`), Auth & CSRF — 6 tests
# ---------------------------------------------------------------------------


def test_unauthenticated_401_across_all_autonomous_grounding_and_sandbox_routes(
    shared_auto_env: dict[str, Any],
) -> None:
    anon: TestClient = shared_auto_env["make_unauth_client"]()
    pid: str = shared_auto_env["project_id"]
    rid: str = shared_auto_env["seeded_run"]["runId"]

    checks = [
        ("POST", f"/api/projects/{pid}/autonomous-runs", {"idempotencyKey": str(uuid4()), "goal": "未登录拦截", "datasetMode": "planted_trap_benchmark"}),
        ("GET", f"/api/projects/{pid}/autonomous-runs", None),
        ("GET", f"/api/projects/{pid}/autonomous-runs/{rid}", None),
        ("GET", f"/api/projects/{pid}/autonomous-runs/{rid}/stream", None),
        ("POST", f"/api/projects/{pid}/autonomous-runs/{rid}/resume", {"expectedRevision": 1, "decision": "approve"}),
        ("POST", f"/api/projects/{pid}/autonomous-runs/{rid}/cancel", {"expectedRevision": 1}),
        ("GET", f"/api/projects/{pid}/epistemic-memory", None),
        ("GET", f"/api/projects/{pid}/grounding/counties?q=330782", None),
        ("POST", f"/api/projects/{pid}/grounding/verify-citation", {"doi": "10.1007/BF02310555"}),
        ("POST", f"/api/projects/{pid}/sandbox/plot", {"script": "pass"}),
        ("POST", f"/api/projects/{pid}/sandbox/stat", {"script": "RESULT={}"}),
    ]
    for method, url, body in checks:
        resp = anon.request(method, url, headers={"origin": ORIGIN}, json=body)
        _assert_clean_chinese_api_error(resp, expected_status=401, expected_code="session_required")


def test_csrf_and_cross_origin_403_enforcement_on_mutating_autonomous_routes(
    shared_auto_env: dict[str, Any],
) -> None:
    csrf_client, sess = shared_auto_env["login"]("csrf_auto@example.test")
    pid: str = shared_auto_env["project_id"]
    rid: str = shared_auto_env["seeded_run"]["runId"]

    mutating_targets = [
        (f"/api/projects/{pid}/autonomous-runs", {"idempotencyKey": str(uuid4()), "goal": "跨站请求防护", "datasetMode": "planted_trap_benchmark"}),
        (f"/api/projects/{pid}/autonomous-runs/{rid}/resume", {"expectedRevision": 1, "decision": "approve"}),
        (f"/api/projects/{pid}/autonomous-runs/{rid}/cancel", {"expectedRevision": 1}),
        (f"/api/projects/{pid}/grounding/verify-citation", {"doi": "10.1007/BF02310555"}),
    ]
    for url, body in mutating_targets:
        # Wrong CSRF token -> 403 csrf_required
        r_bad_csrf = csrf_client.post(
            url,
            headers={"origin": ORIGIN, "x-csrf-token": "forged-csrf-token"},
            json=body,
        )
        _assert_clean_chinese_api_error(r_bad_csrf, expected_status=403, expected_code="csrf_required")

        # Evil cross-site Origin -> 403 origin_forbidden
        r_bad_origin = csrf_client.post(
            url,
            headers={"origin": "https://evil-attacker.example", "x-csrf-token": sess["csrfToken"]},
            json=body,
        )
        _assert_clean_chinese_api_error(r_bad_origin, expected_status=403, expected_code="origin_forbidden")


def test_outsider_cross_tenant_404_isolation_across_all_autonomous_and_grounding_routes(
    shared_auto_env: dict[str, Any],
) -> None:
    outsider: TestClient = shared_auto_env["outsider"]
    pid: str = shared_auto_env["project_id"]
    rid: str = shared_auto_env["seeded_run"]["runId"]

    probes = [
        ("POST", f"/api/projects/{pid}/autonomous-runs", {"idempotencyKey": str(uuid4()), "goal": "越权启动探测", "datasetMode": "planted_trap_benchmark"}),
        ("GET", f"/api/projects/{pid}/autonomous-runs", None),
        ("GET", f"/api/projects/{pid}/autonomous-runs/{rid}", None),
        ("GET", f"/api/projects/{pid}/autonomous-runs/{rid}/stream", None),
        ("POST", f"/api/projects/{pid}/autonomous-runs/{rid}/resume", {"expectedRevision": 1, "decision": "approve"}),
        ("POST", f"/api/projects/{pid}/autonomous-runs/{rid}/cancel", {"expectedRevision": 1}),
        ("GET", f"/api/projects/{pid}/epistemic-memory", None),
        ("GET", f"/api/projects/{pid}/grounding/counties?q=330782", None),
        ("POST", f"/api/projects/{pid}/grounding/verify-citation", {"doi": "10.1007/BF02310555"}),
        ("POST", f"/api/projects/{pid}/sandbox/plot", {"runId": rid, "snapshotId": "snap_1"}),
        ("POST", f"/api/projects/{pid}/sandbox/stat", {"script": "RESULT={}", "runId": rid}),
    ]
    for method, url, body in probes:
        resp = outsider.request(method, url, json=body)
        _assert_clean_chinese_api_error(resp, expected_status=404, expected_code="not_found")


def test_viewer_read_only_access_and_strict_403_write_blocking_across_autonomous_routes(
    shared_auto_env: dict[str, Any],
) -> None:
    owner: TestClient = shared_auto_env["owner"]
    viewer: TestClient = shared_auto_env["viewer"]
    proj = shared_auto_env["create_project"]("只读成员权限边界专项核验课题")
    pid = proj["id"]

    # Owner starts a milestone_gated run so we have an active awaiting_milestone run to probe
    r_paused = owner.post(
        f"/api/projects/{pid}/autonomous-runs",
        json={
            "idempotencyKey": str(uuid4()),
            "goal": "为只读成员权限测试生成待审阅里程碑运行",
            "datasetMode": "planted_trap_benchmark",
            "leaseMode": "milestone_gated",
            "maxToolCalls": 24,
        },
    )
    assert r_paused.status_code == 201, r_paused.text
    paused_run = r_paused.json()
    rid = paused_run["runId"]
    rev = paused_run["revision"]

    # Viewer CAN read runs, single run, SSE stream, epistemic memory, county gazetteer & citation verify
    assert viewer.get(f"/api/projects/{pid}/autonomous-runs").status_code == 200
    assert viewer.get(f"/api/projects/{pid}/autonomous-runs/{rid}").status_code == 200
    r_v_stream = viewer.get(f"/api/projects/{pid}/autonomous-runs/{rid}/stream")
    assert r_v_stream.status_code == 200
    assert r_v_stream.headers["content-type"].startswith("text/event-stream")
    assert viewer.get(f"/api/projects/{pid}/epistemic-memory").status_code == 200
    assert viewer.get(f"/api/projects/{pid}/grounding/counties", params={"q": "522630"}).status_code == 200
    assert viewer.post(
        f"/api/projects/{pid}/grounding/verify-citation",
        json={"doi": "10.1007/BF02310555"},
    ).status_code == 200

    # Viewer MUST be blocked with 403 permission_denied on create_run, resume_run, and cancel_run!
    r_v_create = viewer.post(
        f"/api/projects/{pid}/autonomous-runs",
        json={
            "idempotencyKey": str(uuid4()),
            "goal": "只读成员尝试启动自主探索应被拒绝",
            "datasetMode": "planted_trap_benchmark",
        },
    )
    _assert_clean_chinese_api_error(r_v_create, expected_status=403, expected_code="permission_denied")

    r_v_resume = viewer.post(
        f"/api/projects/{pid}/autonomous-runs/{rid}/resume",
        json={"expectedRevision": rev, "decision": "approve"},
    )
    _assert_clean_chinese_api_error(r_v_resume, expected_status=403, expected_code="permission_denied")

    r_v_cancel = viewer.post(
        f"/api/projects/{pid}/autonomous-runs/{rid}/cancel",
        json={"expectedRevision": rev},
    )
    _assert_clean_chinese_api_error(r_v_cancel, expected_status=403, expected_code="permission_denied")


def test_editor_role_can_create_resume_and_cancel_autonomous_runs(
    shared_auto_env: dict[str, Any],
) -> None:
    editor: TestClient = shared_auto_env["editor"]
    proj = shared_auto_env["create_project"]("协作者成员运行与取消权限核验")
    pid = proj["id"]

    r_create = editor.post(
        f"/api/projects/{pid}/autonomous-runs",
        json={
            "idempotencyKey": str(uuid4()),
            "goal": "协作者启动里程碑门控探索并执行取消",
            "datasetMode": "planted_trap_benchmark",
            "leaseMode": "milestone_gated",
            "maxToolCalls": 20,
        },
    )
    assert r_create.status_code == 201, r_create.text
    paused = r_create.json()
    assert paused["status"] == "awaiting_milestone"

    r_cancel = editor.post(
        f"/api/projects/{pid}/autonomous-runs/{paused['runId']}/cancel",
        json={"expectedRevision": paused["revision"]},
    )
    assert r_cancel.status_code == 200, r_cancel.text
    assert r_cancel.json()["status"] == "cancelled"


# ---------------------------------------------------------------------------
# 6. Lifecycle, Optimistic Concurrency, Idempotency, Sandbox & SSE — 6 tests
# ---------------------------------------------------------------------------


def test_milestone_resume_cancel_optimistic_concurrency_and_transition_guards(
    shared_auto_env: dict[str, Any],
) -> None:
    owner: TestClient = shared_auto_env["owner"]
    proj = shared_auto_env["create_project"]("里程碑续跑与取消乐观锁状态机核验")
    pid = proj["id"]

    # Missing run_id -> 404 not_found across get/resume/cancel/stream
    missing_rid = str(uuid4())
    _assert_clean_chinese_api_error(owner.get(f"/api/projects/{pid}/autonomous-runs/{missing_rid}"), expected_status=404, expected_code="not_found")
    _assert_clean_chinese_api_error(owner.get(f"/api/projects/{pid}/autonomous-runs/{missing_rid}/stream"), expected_status=404, expected_code="not_found")
    _assert_clean_chinese_api_error(
        owner.post(f"/api/projects/{pid}/autonomous-runs/{missing_rid}/resume", json={"expectedRevision": 0, "decision": "approve"}),
        expected_status=404,
        expected_code="not_found",
    )
    _assert_clean_chinese_api_error(
        owner.post(f"/api/projects/{pid}/autonomous-runs/{missing_rid}/cancel", json={"expectedRevision": 0}),
        expected_status=404,
        expected_code="not_found",
    )

    # Start Run A (milestone_gated -> awaiting_milestone)
    r_run_a = owner.post(
        f"/api/projects/{pid}/autonomous-runs",
        json={
            "idempotencyKey": str(uuid4()),
            "goal": "状态机测试：里程碑续跑、纠偏与完成终态锁定",
            "datasetMode": "planted_trap_benchmark",
            "leaseMode": "milestone_gated",
            "maxToolCalls": 32,
        },
    )
    assert r_run_a.status_code == 201, r_run_a.text
    run_a = r_run_a.json()
    rid_a = run_a["runId"]
    rev_a = run_a["revision"]
    assert run_a["status"] == "awaiting_milestone"
    assert run_a["pendingMilestone"] is not None

    # Invalid decision, non-int expectedRevision, oversized steeringNote -> 422
    _assert_clean_chinese_api_error(
        owner.post(f"/api/projects/{pid}/autonomous-runs/{rid_a}/resume", json={"expectedRevision": rev_a, "decision": "force_override"}),
        expected_status=422,
        expected_code="invalid_decision",
    )
    _assert_clean_chinese_api_error(
        owner.post(f"/api/projects/{pid}/autonomous-runs/{rid_a}/resume", json={"expectedRevision": True, "decision": "approve"}),
        expected_status=422,
        expected_code="invalid_input",
    )
    _assert_clean_chinese_api_error(
        owner.post(
            f"/api/projects/{pid}/autonomous-runs/{rid_a}/resume",
            json={"expectedRevision": rev_a, "decision": "steer", "steeringNote": "偏" * 801},
        ),
        expected_status=422,
        expected_code="invalid_input",
    )

    # Stale expectedRevision on /resume and /cancel -> 409 revision_conflict
    _assert_clean_chinese_api_error(
        owner.post(f"/api/projects/{pid}/autonomous-runs/{rid_a}/resume", json={"expectedRevision": rev_a + 5, "decision": "approve"}),
        expected_status=409,
        expected_code="revision_conflict",
    )
    _assert_clean_chinese_api_error(
        owner.post(f"/api/projects/{pid}/autonomous-runs/{rid_a}/cancel", json={"expectedRevision": rev_a + 5}),
        expected_status=409,
        expected_code="revision_conflict",
    )

    # Valid steer resume -> completed
    r_done = owner.post(
        f"/api/projects/{pid}/autonomous-runs/{rid_a}/resume",
        json={
            "expectedRevision": rev_a,
            "decision": "steer",
            "steeringNote": "请核查独居与共居长者分层斜率差异并检验异方差稳健性",
        },
    )
    assert r_done.status_code == 200, r_done.text
    _assert_zero_editorial_or_boundary_leaks(r_done.text, label="resume completed")
    done_body = r_done.json()
    assert done_body["status"] == "completed"
    assert done_body["revision"] > rev_a

    # Resuming or cancelling an already completed run -> 409 invalid_transition
    _assert_clean_chinese_api_error(
        owner.post(f"/api/projects/{pid}/autonomous-runs/{rid_a}/resume", json={"expectedRevision": done_body["revision"], "decision": "approve"}),
        expected_status=409,
        expected_code="invalid_transition",
    )
    _assert_clean_chinese_api_error(
        owner.post(f"/api/projects/{pid}/autonomous-runs/{rid_a}/cancel", json={"expectedRevision": done_body["revision"]}),
        expected_status=409,
        expected_code="invalid_transition",
    )

    # Start Run B (milestone_gated -> resume decision="abort" -> cancelled, then repeat cancel -> 409)
    r_run_b = owner.post(
        f"/api/projects/{pid}/autonomous-runs",
        json={
            "idempotencyKey": str(uuid4()),
            "goal": "状态机测试：里程碑裁决中止分支",
            "datasetMode": "planted_trap_benchmark",
            "leaseMode": "milestone_gated",
            "maxToolCalls": 20,
        },
    )
    assert r_run_b.status_code == 201, r_run_b.text
    run_b = r_run_b.json()
    r_abort = owner.post(
        f"/api/projects/{pid}/autonomous-runs/{run_b['runId']}/resume",
        json={"expectedRevision": run_b["revision"], "decision": "abort"},
    )
    assert r_abort.status_code == 200, r_abort.text
    aborted = r_abort.json()
    assert aborted["status"] == "cancelled"
    assert aborted["pendingMilestone"] is None
    _assert_clean_chinese_api_error(
        owner.post(f"/api/projects/{pid}/autonomous-runs/{run_b['runId']}/cancel", json={"expectedRevision": aborted["revision"]}),
        expected_status=409,
        expected_code="invalid_transition",
    )


def test_idempotency_replay_deduplication_and_payload_mismatch_conflict(
    shared_auto_env: dict[str, Any],
) -> None:
    owner: TestClient = shared_auto_env["owner"]
    proj = shared_auto_env["create_project"]("自主运行幂等重放与冲突拦截核验")
    pid = proj["id"]
    idem_key = str(uuid4())
    req_body = {
        "idempotencyKey": idem_key,
        "goal": "首次提交并验证相同幂等键无副作用重放",
        "geography": "江苏省苏州市昆山市",
        "datasetMode": "planted_trap_benchmark",
        "leaseMode": "milestone_gated",
        "maxToolCalls": 32,
    }

    r_first = owner.post(f"/api/projects/{pid}/autonomous-runs", json=req_body)
    assert r_first.status_code == 201, r_first.text
    first_view = r_first.json()

    # Exact replay returns identical runId & revision without creating a second run row
    r_replay = owner.post(f"/api/projects/{pid}/autonomous-runs", json=req_body)
    assert r_replay.status_code == 201, r_replay.text
    replay_view = r_replay.json()
    assert replay_view["runId"] == first_view["runId"]
    assert replay_view["revision"] == first_view["revision"]

    runs_list = owner.get(f"/api/projects/{pid}/autonomous-runs").json()["runs"]
    assert len(runs_list) == 1

    # Reusing the same idempotencyKey with a modified goal -> 409 idempotency_conflict
    r_conflict = owner.post(
        f"/api/projects/{pid}/autonomous-runs",
        json={**req_body, "goal": "篡改研究目标但复用同一幂等键"},
    )
    _assert_clean_chinese_api_error(r_conflict, expected_status=409, expected_code="idempotency_conflict")


def test_budget_exhaustion_halts_cleanly_with_409_and_persists_sanitized_error_event(
    shared_auto_env: dict[str, Any],
) -> None:
    owner: TestClient = shared_auto_env["owner"]
    proj = shared_auto_env["create_project"]("紧缩工具预算耗尽安全熔断核验")
    pid = proj["id"]

    # Tight budget (maxToolCalls=8) on 4-trap benchmark exhausts lease cleanly -> 409 run_lease_budget_exhausted
    r_exhaust = owner.post(
        f"/api/projects/{pid}/autonomous-runs",
        json={
            "idempotencyKey": str(uuid4()),
            "goal": "验证工具调用预算耗尽时的安全停机与事件持久化",
            "datasetMode": "planted_trap_benchmark",
            "leaseMode": "pi_autonomous",
            "maxToolCalls": 8,
        },
    )
    _assert_clean_chinese_api_error(
        r_exhaust,
        expected_status=409,
        expected_code="run_lease_budget_exhausted",
    )

    runs = owner.get(f"/api/projects/{pid}/autonomous-runs").json()["runs"]
    assert len(runs) == 1
    assert runs[0]["status"] == "failed"

    r_err_stream = owner.get(f"/api/projects/{pid}/autonomous-runs/{runs[0]['runId']}/stream")
    assert r_err_stream.status_code == 200
    _assert_zero_editorial_or_boundary_leaks(r_err_stream.text, label="exhausted run SSE")
    frames = _parse_sse_wire(r_err_stream.text)
    assert frames[-1]["event"] == "error"
    assert frames[-1]["data"]["payload"]["code"] == "run_lease_budget_exhausted"
    assert CHINESE_CHAR_RE.search(frames[-1]["data"]["payload"]["message"])


def test_sse_stream_headers_cursor_merge_and_last_event_id_validation(
    shared_auto_env: dict[str, Any],
) -> None:
    owner: TestClient = shared_auto_env["owner"]
    pid: str = shared_auto_env["project_id"]
    rid: str = shared_auto_env["seeded_run"]["runId"]

    r_full = owner.get(f"/api/projects/{pid}/autonomous-runs/{rid}/stream")
    assert r_full.status_code == 200
    assert r_full.headers.get("content-type", "").startswith("text/event-stream")
    cc = r_full.headers.get("cache-control", "")
    assert "no-cache" in cc and "no-store" in cc and "no-transform" in cc
    assert r_full.headers.get("x-accel-buffering") == "no"
    assert r_full.headers.get("x-content-type-options") == "nosniff"
    _assert_zero_editorial_or_boundary_leaks(r_full.text, label="SSE full stream")

    all_frames = _parse_sse_wire(r_full.text)
    assert len(all_frames) >= 4
    assert all_frames[0]["event"] == "run_started"
    assert all_frames[-1]["event"] == "completed"
    seqs = [f["id"] for f in all_frames]
    assert seqs == sorted(seqs) and len(set(seqs)) == len(seqs)

    # Cursor merge: max(afterSeq=1, Last-Event-ID=3) -> strictly seq > 3
    pivot_seq = seqs[2]
    r_resumed = owner.get(
        f"/api/projects/{pid}/autonomous-runs/{rid}/stream",
        params={"afterSeq": 1},
        headers={"Last-Event-ID": str(pivot_seq)},
    )
    assert r_resumed.status_code == 200
    resumed_frames = _parse_sse_wire(r_resumed.text)
    assert [f["id"] for f in resumed_frames] == [s for s in seqs if s > pivot_seq]

    # Invalid afterSeq and Last-Event-ID values (including raw Latin-1 superscript digit \xb2) -> 422 invalid_input
    for bad_lei in ("-1", "abc", b"\xb2", "1234567890123"):
        r_bad = owner.get(
            f"/api/projects/{pid}/autonomous-runs/{rid}/stream",
            headers={"Last-Event-ID": bad_lei},
        )
        _assert_clean_chinese_api_error(r_bad, expected_status=422, expected_code="invalid_input")

    r_neg_after = owner.get(f"/api/projects/{pid}/autonomous-runs/{rid}/stream", params={"afterSeq": -1})
    _assert_clean_chinese_api_error(r_neg_after, expected_status=422, expected_code="invalid_input")


def test_sandbox_plot_and_stat_routes_contract_and_ast_security_guards(
    shared_auto_env: dict[str, Any],
) -> None:
    owner: TestClient = shared_auto_env["owner"]
    pid: str = shared_auto_env["project_id"]
    seeded_run: dict[str, Any] = shared_auto_env["seeded_run"]
    rid: str = seeded_run["runId"]

    # Valid readonly stat execution against seeded run dataset -> 200 with deterministic snapshotId
    stat_script = (
        "vals = [float(r['answers']['q_adopt']) for r in ROWS if 'q_adopt' in r['answers']]\n"
        "RESULT = {\n"
        "    'summary': '采纳意愿均值核验完成',\n"
        "    'n_effective': len(vals),\n"
        "    'metrics': {'mean_adopt': round(sum(vals) / max(len(vals), 1), 4)},\n"
        "    'table': {'headers': ['指标', '数值'], 'rows': [['样本量', len(vals)]]},\n"
        "}\n"
    )
    r_stat_ok = owner.post(
        f"/api/projects/{pid}/sandbox/stat",
        json={"script": stat_script, "runId": rid},
    )
    assert r_stat_ok.status_code == 200, r_stat_ok.text
    _assert_zero_editorial_or_boundary_leaks(r_stat_ok.text, label="sandbox/stat 200")
    assert r_stat_ok.json()["n_effective"] == 240

    # AST security violation (`import os`) in /sandbox/stat and /sandbox/plot -> 422 sandbox_security_error
    r_stat_sec = owner.post(
        f"/api/projects/{pid}/sandbox/stat",
        json={"script": "import os\nRESULT = {}", "runId": rid},
    )
    _assert_clean_chinese_api_error(r_stat_sec, expected_status=422, expected_code="sandbox_security_error")

    r_plot_sec = owner.post(
        f"/api/projects/{pid}/sandbox/plot",
        json={"script": "import subprocess\nsubprocess.run(['whoami'])"},
    )
    _assert_clean_chinese_api_error(r_plot_sec, expected_status=422, expected_code="sandbox_security_error")

    # Strict type checks on /sandbox/plot (`autoRepair` non-bool, unsupported `chartKind`) -> 422 invalid_input
    _assert_clean_chinese_api_error(
        owner.post(f"/api/projects/{pid}/sandbox/plot", json={"script": "pass", "autoRepair": "yes"}),
        expected_status=422,
        expected_code="invalid_input",
    )
    _assert_clean_chinese_api_error(
        owner.post(f"/api/projects/{pid}/sandbox/plot", json={"script": "pass", "chartKind": "pie3d"}),
        expected_status=422,
        expected_code="invalid_input",
    )
