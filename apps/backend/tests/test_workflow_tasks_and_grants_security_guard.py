"""Permanent CI guard #54 (`CI-BE-34`) for Durable Workflow Tasks, Stage Grants, Model Invocations & Secret Redaction.

Covers Wave 31 / Phase 50 (`#633` §11 — 34th backend permanent CI guard / 54th full-stack guard, 46 collected tests):
1. Durable Task Creation, `modelPlan` Binding Validation, Creation Receipts & Idempotency (`11` tests):
   - Verifies idempotent task creation, `/agent-task-creations/{key}` lookup, `409 idempotency_conflict`
     on mutated payloads, and strict validation of `taskType`, `requirements`, `inputArtifactRefs`, and
     `modelPlan` (`schemaVersion`, complete step coverage including `reviewer`, service ownership,
     revision parity, and capability matching).
2. HITL Stage Grant Approval, Consent/PhaseHash/Budget Enforcement, Revocation & Expiry (`10` tests):
   - Exercises bounded `producer + reviewer` grant execution (`maxCalls == 6`, per-step `Operation`
     receipts, post-review `needs_input` stop), fail-closed rejection on `consent=False`, tampered
     `phaseHash`, mismatched `maxCalls`, duplicate active grant (`409 model_grant_active`), dual
     consent/grant ambiguity (`422 invalid_model_grant`), expired grants (`status='expired'`,
     `409 model_grant_stopped`), and pre-dispatch + mid-flight grant revocation (`grant_revoked`).
3. 4-Role RBAC (`owner` / `editor` / `viewer` / `outsider`) & Creator Binding Privacy (`13` vectors):
   - Enforces `viewer` `403 permission_denied` on task/grant mutations, `outsider` `404 not_found`
     zero existence leak across reads/writes, and `403 model_bindings_owner_mismatch` when a non-creator
     teammate probes creator-private `/model-grants` or `/model-calls`.
4. Durable Execution Cancellation, Lease-Expiry Reconciliation & Optimistic CAS (`5` tests):
   - Verifies live in-flight `/cancel` stopping the grant and fencing subsequent steps, expired worker
     lease reconciliation (`outcome_unknown` / `execution_lease_expired`), and `409 revision_conflict`
     across stale `advance`, `cancel`, and `approval`.
5. Upstream Error Secret Redaction, Canary Echo Blocking, Service Drift & Data-Tool Gate (`7` tests):
   - Verifies upstream exceptions carrying raw API keys, internal IPs, forbidden brackets, and private
     jargon (`ReAct`/`DAG`) never leak into HTTP responses or DB rows; blocks completions echoing the
     API key; blocks task goals containing the API key before network I/O; blocks service revision drift
     after grant creation; blocks untrusted `data_analysis` refs (`409 workflow_tools_unavailable`);
     and enforces `validate_frozen_model_bindings` tamper defense.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta, timezone
import json
from pathlib import Path
import re
import secrets
import sqlite3
from threading import Event
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest
import sqlalchemy as sa
from sqlalchemy import create_engine, event, select, update
from sqlalchemy.dialects.sqlite.base import DATETIME as SqDateTime
from sqlalchemy.orm import Session as DBSession

from application.agent_model_bindings import validate_frozen_model_bindings
from application.services.workflow_grants import SCOPE as GRANT_SCOPE
from application.services.workflow_models import SCOPE as CALL_SCOPE
from evix_api.app import create_app
from infrastructure.database.models import AgentTask, AgentTaskExecution, Base, Operation, now
from infrastructure.llm import Completion
from infrastructure.settings import Settings
from shared.errors import ApiError, ProviderFailure

ORIGIN = "http://localhost:3180"

FORBIDDEN_BRACKETS_RE = re.compile("[\u300c\u300d\u300e\u300f\u3010\u3011]")
PRIVATE_JARGON_RE = re.compile(
    r"\b(?:ReAct|DAG|EpistemicGraph|RunLease|BYOK|Bento|Atypica)\b|\u6c99\u76d2|\u7b97\u5b50",
    re.IGNORECASE,
)
CHINESE_CHAR_RE = re.compile(r"[\u4e00-\u9fff]")
STACK_OR_EXCEPTION_RE = re.compile(
    r"Traceback\s*\(most recent call last\)"
    r"|File\s+\"[^\"]+\",\s*line\s+\d+"
    r"|\b(?:RuntimeError|ValueError|KeyError|TypeError|AttributeError|SQLAlchemyError"
    r"|IntegrityError|OperationalError|RequestValidationError)\b",
    re.IGNORECASE,
)
LOCAL_PATH_OR_URI_RE = re.compile(
    r"(?:(?<![A-Za-z])[A-Za-z]:[\\/][^\s\"'<>]+)"
    r"|(?:/(?:Users|home|var|tmp|etc|opt|private|root)/[^\s\"'<>]+)"
    r"|(?:postgresql(?:\+[a-z0-9]+)?|sqlite)://",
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
        "wf_owner@example.test",
        "wf_editor@example.test",
        "wf_viewer@example.test",
        "wf_outsider@example.test",
    ]
    base: dict[str, Any] = {
        "mode": "local_test",
        "database_url": "postgresql+psycopg://unused:synthetic@127.0.0.1:55432/evix_wf_grants_test",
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


class _SyntheticWorkflowProvider:
    """Deterministic in-memory `workflow_step` transport with programmable fault/pause hooks."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, str, int]] = []
        self.hook: Any = None
        self.transform: Any = None

    def reset(self) -> None:
        self.calls.clear()
        self.hook = None
        self.transform = None

    async def workflow_step(self, config: dict[str, Any], key: str, messages: list[dict[str, Any]], limit: int) -> Completion:
        assert limit > 0
        raw_prompt = json.dumps(messages, ensure_ascii=False)
        assert "model_bindings" not in raw_prompt
        assert key not in raw_prompt
        payload = json.loads(messages[1]["content"].split("<task-json>\n")[1].split("\n</task-json>")[0])
        task, step = payload["task"], payload["step"]
        self.calls.append((step, config["id"], config["revision"]))
        if self.hook is not None:
            self.hook(step, key)

        result: dict[str, Any] = {"summary": f"已完成步骤 {step} 的结构化推演。"}
        if step == "assess_feasibility":
            result = {
                "summary": "已完成研究方案与可行性设计草案。",
                "deliverable": {
                    "title": "县域社区老年助餐服务可持续机制调研方案",
                    "background": "基于分层预调查框架拟定的待核验方案。",
                    "research_questions": ["助餐补贴感知与步行可达性如何关联持续使用意愿？"],
                    "objectives": ["构建可检验的分层抽样与量表结构"],
                    "population": "辖区60周岁及以上常住老年居民",
                    "geography": "浙江省湖州市安吉县",
                    "period": "2026年春季",
                    "feasibility": {"status": "proposed"},
                },
            }
        elif step == "design_sampling":
            result = {
                "summary": "已完成问卷模块与抽样配额草案。",
                "deliverable": {"title": "助餐服务调查问卷草案"},
            }
        elif step == "review_deliverable":
            result = {
                "summary": "已完成阶段成果一致性与边界复核。",
                "deliverable": {
                    "decision": "approve",
                    "stage": task.get("review_stage", "topic_design"),
                    "consistency_checks": [
                        {"check": "方案保持待实证检验口径", "result": "pass", "details": "未虚构田野调查结果。"}
                    ],
                    "competition_readiness": {"status": "not_assessed", "basis": "阶段设计稿尚未采集真实样本。"},
                },
            }

        encoded = self.transform(step, result, key) if self.transform is not None else json.dumps(result, ensure_ascii=False)
        comp = Completion(encoded)
        comp.usage = {"inputTokens": 24, "outputTokens": 36}
        return comp


def _assert_no_jargon_or_secret_leaks(raw: str, *, canary: str = "") -> None:
    if canary:
        assert canary not in raw, "Canary secret key leaked!"
    assert not FORBIDDEN_BRACKETS_RE.search(raw), f"Forbidden brackets leaked: {raw}"
    assert not PRIVATE_JARGON_RE.search(raw), f"Private jargon (ReAct/DAG/BYOK) leaked: {raw}"
    assert not STACK_OR_EXCEPTION_RE.search(raw), f"Traceback/exception leaked: {raw}"
    assert not LOCAL_PATH_OR_URI_RE.search(raw), f"Host path or DB URI leaked: {raw}"


def _assert_clean_chinese_api_error(
    resp: Any,
    *,
    expected_status: int,
    expected_code: str | None = None,
    canary: str = "",
) -> dict[str, str]:
    assert resp.status_code != 500, f"Unexpected 500 error: {resp.text}"
    assert resp.status_code == expected_status, f"Expected {expected_status}, got {resp.status_code}: {resp.text}"
    _assert_no_jargon_or_secret_leaks(resp.text, canary=canary)
    payload = resp.json()
    assert set(payload.keys()) == {"error"}, payload
    err = payload["error"]
    assert set(err.keys()) == {"code", "message"}, payload
    if expected_code is not None:
        assert err["code"] == expected_code, f"Expected {expected_code!r}, got {err['code']!r}: {payload}"
    assert isinstance(err["message"], str) and CHINESE_CHAR_RE.search(err["message"]), payload
    return err


@pytest.fixture(scope="module")
def shared_wf_env(tmp_path_factory: pytest.TempPathFactory):
    root_tmp = tmp_path_factory.mktemp("workflow_grants_guard")
    settings = _make_settings(root_tmp)
    engine = _build_wal_sqlite_engine(root_tmp / "workflow_grants.db")
    deliveries: dict[str, tuple[str, str]] = {}
    provider = _SyntheticWorkflowProvider()

    async def _mailer(challenge_id: str, email: str, code: str) -> None:
        deliveries[challenge_id] = (email, code)

    app = create_app(settings, mail=_mailer, provider=provider, engine=engine)
    lifespan_ctx = TestClient(app)
    lifespan_ctx.__enter__()
    opened_clients: list[TestClient] = []
    cached_logins: dict[str, tuple[TestClient, dict[str, Any]]] = {}

    def get_logged_in(email: str) -> tuple[TestClient, dict[str, Any]]:
        if email in cached_logins:
            return cached_logins[email]
        c = TestClient(app)
        opened_clients.append(c)
        r_code = c.post("/api/auth/code", headers={"origin": ORIGIN}, json={"email": email})
        assert r_code.status_code == 202, r_code.text
        cid = r_code.json()["challengeId"]
        r_ver = c.post(
            "/api/auth/verify",
            headers={"origin": ORIGIN},
            json={"challengeId": cid, "code": deliveries[cid][1]},
        )
        assert r_ver.status_code == 200, r_ver.text
        sess_json = r_ver.json()
        c.headers.update({"origin": ORIGIN, "x-csrf-token": sess_json["csrfToken"]})
        cached_logins[email] = (c, sess_json)
        return c, sess_json

    owner, owner_sess = get_logged_in("wf_owner@example.test")
    editor, editor_sess = get_logged_in("wf_editor@example.test")
    viewer, _ = get_logged_in("wf_viewer@example.test")
    outsider, outsider_sess = get_logged_in("wf_outsider@example.test")

    team_id = owner.get("/api/teams").json()["teams"][0]["id"]
    assert owner.post(f"/api/teams/{team_id}/members", json={"email": "wf_editor@example.test", "role": "editor"}).status_code == 201
    assert owner.post(f"/api/teams/{team_id}/members", json={"email": "wf_viewer@example.test", "role": "viewer"}).status_code == 201

    proj = owner.post(
        "/api/projects",
        json={"teamId": team_id, "title": "工作流授权与密文隔离主课题", "idempotencyKey": str(uuid4())},
    ).json()
    pid = proj["id"]

    canary_key = "sk-wf-secret-canary-key-998877665544332211"
    svc = owner.post(
        "/api/services",
        json={
            "label": "工作流全能力模型服务",
            "provider": "openai",
            "baseUrl": "https://api.openai.com/v1",
            "model": "gpt-4.1-mini",
            "maxOutputTokens": 1536,
            "capabilities": ["research", "questionnaire", "report", "defense"],
            "apiKey": canary_key,
            "idempotencyKey": str(uuid4()),
        },
    ).json()

    limited_svc = owner.post(
        "/api/services",
        json={
            "label": "仅问卷单项能力服务",
            "provider": "openai",
            "baseUrl": "https://api.openai.com/v1",
            "model": "gpt-4.1-nano",
            "maxOutputTokens": 1024,
            "capabilities": ["questionnaire"],
            "apiKey": "sk-wf-limited-capability-key-11223344",
            "idempotencyKey": str(uuid4()),
        },
    ).json()

    outsider_svc = outsider.post(
        "/api/services",
        json={
            "label": "异租户私有模型服务",
            "provider": "openai",
            "baseUrl": "https://api.openai.com/v1",
            "model": "gpt-4.1-mini",
            "maxOutputTokens": 1024,
            "capabilities": ["research", "report"],
            "apiKey": "sk-wf-outsider-private-key-55667788",
            "idempotencyKey": str(uuid4()),
        },
    ).json()

    def create_bound_task(
        *,
        task_type: str = "topic_design",
        goal: str = "设计县域助餐可持续性研究方案",
        service_obj: dict[str, Any] | None = None,
        extra: dict[str, Any] | None = None,
    ) -> tuple[str, dict[str, Any]]:
        selected_svc = service_obj or svc
        body: dict[str, Any] = {
            "taskType": task_type,
            "requirements": {"goal": goal},
            "modelPlan": {
                "schemaVersion": 1,
                "default": {"serviceId": selected_svc["id"], "revision": selected_svc["revision"]},
            },
            "idempotencyKey": str(uuid4()),
        }
        if extra:
            body.update(extra)
        resp = owner.post(f"/api/projects/{pid}/agent-tasks", json=body)
        assert resp.status_code == 201, resp.text
        t_json = resp.json()
        return f"/api/projects/{pid}/agent-tasks/{t_json['id']}", t_json

    def issue_grant(path: str, revision: int = 0) -> tuple[dict[str, Any], dict[str, Any]]:
        r_prev = owner.get(f"{path}/model-phase-preview")
        assert r_prev.status_code == 200, r_prev.text
        prev = r_prev.json()
        g_body = {
            "expectedRevision": revision,
            "consent": True,
            "phaseHash": prev["phaseHash"],
            "maxCalls": prev["maxCalls"],
            "idempotencyKey": str(uuid4()),
        }
        r_grant = owner.post(f"{path}/model-grants", json=g_body)
        assert r_grant.status_code == 201, r_grant.text
        return r_grant.json(), g_body

    yield {
        "app": app,
        "settings": settings,
        "engine": engine,
        "provider": provider,
        "owner": owner,
        "owner_uid": owner_sess["user"]["id"],
        "editor": editor,
        "editor_uid": editor_sess["user"]["id"],
        "viewer": viewer,
        "outsider": outsider,
        "outsider_uid": outsider_sess["user"]["id"],
        "project_id": pid,
        "service": svc,
        "limited_service": limited_svc,
        "outsider_service": outsider_svc,
        "canary_key": canary_key,
        "create_bound_task": create_bound_task,
        "issue_grant": issue_grant,
    }

    for c in opened_clients:
        c.close()
    lifespan_ctx.__exit__(None, None, None)
    engine.dispose()


# ---------------------------------------------------------------------------
# 1. Durable Task Creation, `modelPlan` Validation & Idempotency — 11 tests
# ---------------------------------------------------------------------------


def test_durable_task_creation_idempotency_receipt_list_and_status(shared_wf_env: dict[str, Any]) -> None:
    owner: TestClient = shared_wf_env["owner"]
    pid: str = shared_wf_env["project_id"]
    svc: dict[str, Any] = shared_wf_env["service"]
    canary: str = shared_wf_env["canary_key"]

    idem = str(uuid4())
    payload = {
        "taskType": "topic_design",
        "requirements": {"goal": "验证任务创建幂等回执与列表状态"},
        "modelPlan": {"schemaVersion": 1, "default": {"serviceId": svc["id"], "revision": svc["revision"]}},
        "idempotencyKey": idem,
    }
    r1 = owner.post(f"/api/projects/{pid}/agent-tasks", json=payload)
    assert r1.status_code == 201, r1.text
    _assert_no_jargon_or_secret_leaks(r1.text, canary=canary)
    t1 = r1.json()
    tid = t1["id"]

    # Idempotent replay returns exact same task
    r2 = owner.post(f"/api/projects/{pid}/agent-tasks", json=payload)
    assert r2.status_code == 201
    assert r2.json()["id"] == tid

    # Mutated payload with same idempotencyKey -> 409 idempotency_conflict pure Chinese
    _assert_clean_chinese_api_error(
        owner.post(
            f"/api/projects/{pid}/agent-tasks",
            json={**payload, "requirements": {"goal": "篡改目标触发幂等冲突"}},
        ),
        expected_status=409,
        expected_code="idempotency_conflict",
        canary=canary,
    )

    # Creation receipt lookup succeeds for `idem`, returns 404 for unknown key
    r_rec = owner.get(f"/api/projects/{pid}/agent-task-creations/{idem}")
    assert r_rec.status_code == 200
    assert r_rec.json()["id"] == tid
    _assert_clean_chinese_api_error(
        owner.get(f"/api/projects/{pid}/agent-task-creations/{uuid4()}"),
        expected_status=404,
        expected_code="task_creation_not_found",
    )

    # List tasks & initial executions
    tasks_list = owner.get(f"/api/projects/{pid}/agent-tasks").json()["tasks"]
    assert any(item["id"] == tid for item in tasks_list)
    assert owner.get(f"/api/projects/{pid}/agent-tasks/{tid}/executions").json() == {"executions": []}


@pytest.mark.parametrize(
    ("case_kind", "expected_status", "expected_code"),
    [
        ("unsupported_task_type", 422, "invalid_task"),
        ("non_dict_requirements", 422, "invalid_input"),
        ("non_str_artifact_refs", 422, "invalid_input"),
        ("null_model_plan", 422, "invalid_model_plan"),
        ("wrong_plan_schema_version", 422, "invalid_model_plan"),
        ("incomplete_plan_missing_reviewer", 422, "invalid_model_plan"),
        ("unknown_step_in_plan", 422, "invalid_model_plan"),
        ("foreign_unowned_service", 409, "model_service_unavailable"),
        ("stale_service_revision", 409, "model_service_revision_conflict"),
        ("missing_required_capability", 422, "model_capability_unavailable"),
    ],
)
def test_task_creation_and_model_plan_rejection_matrix(
    shared_wf_env: dict[str, Any],
    case_kind: str,
    expected_status: int,
    expected_code: str,
) -> None:
    owner: TestClient = shared_wf_env["owner"]
    pid: str = shared_wf_env["project_id"]
    svc: dict[str, Any] = shared_wf_env["service"]
    limited_svc: dict[str, Any] = shared_wf_env["limited_service"]
    outsider_svc: dict[str, Any] = shared_wf_env["outsider_service"]

    base_body: dict[str, Any] = {
        "taskType": "topic_design",
        "requirements": {"goal": "校验非法模型分配阻断"},
    }
    if case_kind == "unsupported_task_type":
        base_body["taskType"] = "arbitrary_pipeline"
    elif case_kind == "non_dict_requirements":
        base_body["requirements"] = ["not_a_dict"]
    elif case_kind == "non_str_artifact_refs":
        base_body["inputArtifactRefs"] = [12345]
    elif case_kind == "null_model_plan":
        base_body["modelPlan"] = None
    elif case_kind == "wrong_plan_schema_version":
        base_body["modelPlan"] = {"schemaVersion": 2, "default": {"serviceId": svc["id"], "revision": svc["revision"]}}
    elif case_kind == "incomplete_plan_missing_reviewer":
        base_body["modelPlan"] = {
            "schemaVersion": 1,
            "roles": {"research": {"serviceId": svc["id"], "revision": svc["revision"]}},
        }
    elif case_kind == "unknown_step_in_plan":
        base_body["modelPlan"] = {
            "schemaVersion": 1,
            "default": {"serviceId": svc["id"], "revision": svc["revision"]},
            "steps": {"research.nonexistent_step": {"serviceId": svc["id"], "revision": svc["revision"]}},
        }
    elif case_kind == "foreign_unowned_service":
        base_body["modelPlan"] = {
            "schemaVersion": 1,
            "default": {"serviceId": outsider_svc["id"], "revision": outsider_svc["revision"]},
        }
    elif case_kind == "stale_service_revision":
        base_body["modelPlan"] = {"schemaVersion": 1, "default": {"serviceId": svc["id"], "revision": 99}}
    elif case_kind == "missing_required_capability":
        base_body["modelPlan"] = {
            "schemaVersion": 1,
            "default": {"serviceId": limited_svc["id"], "revision": limited_svc["revision"]},
        }

    resp = owner.post(f"/api/projects/{pid}/agent-tasks", json=base_body)
    _assert_clean_chinese_api_error(resp, expected_status=expected_status, expected_code=expected_code)


# ---------------------------------------------------------------------------
# 2. HITL Stage Grants: Full Execution, Consent Guards, Expiry & Revoke — 10 tests
# ---------------------------------------------------------------------------


def test_grant_full_producer_reviewer_execution_and_budget_settlement(shared_wf_env: dict[str, Any]) -> None:
    provider: _SyntheticWorkflowProvider = shared_wf_env["provider"]
    provider.reset()
    owner: TestClient = shared_wf_env["owner"]
    canary: str = shared_wf_env["canary_key"]

    path, task = shared_wf_env["create_bound_task"](goal="验证阶段授权完整走通研究与复核")
    grant_view, grant_body = shared_wf_env["issue_grant"](path, task["revision"])
    assert grant_view["roles"] == ["research", "reviewer"]
    assert grant_view["maxCalls"] == 6
    assert grant_view["status"] == "active"

    # Idempotent grant creation replay returns same grant ID
    r_replay = owner.post(f"{path}/model-grants", json=grant_body)
    assert r_replay.status_code == 201
    assert r_replay.json()["id"] == grant_view["id"]

    # Step 1: producer ('research' = 3 model calls)
    r_prod = owner.post(f"{path}/advance", json={"expectedRevision": 0, "modelGrantId": grant_view["id"]})
    assert r_prod.status_code == 200, r_prod.text
    _assert_no_jargon_or_secret_leaks(r_prod.text, canary=canary)
    prod = r_prod.json()
    assert prod["status"] == "ready"
    g_mid = owner.get(f"{path}/model-grants").json()["grants"][0]
    assert g_mid["usedCalls"] == 3
    assert g_mid["status"] == "active"

    # Step 2: reviewer ('reviewer' = 3 model calls -> pauses at needs_input: approve_reviewer)
    r_rev = owner.post(f"{path}/advance", json={"expectedRevision": prod["revision"], "modelGrantId": grant_view["id"]})
    assert r_rev.status_code == 200, r_rev.text
    rev = r_rev.json()
    assert rev["status"] == "needs_input"
    assert rev["state"]["awaiting_approval"] == "approve_reviewer"

    g_after = owner.get(f"{path}/model-grants").json()["grants"][0]
    assert g_after["usedCalls"] == 6
    assert g_after["status"] == "stopped"
    assert g_after["stopReason"] == "task_changed_or_paused"

    calls = owner.get(f"{path}/model-calls").json()["calls"]
    assert len(calls) == 6
    assert all(c["grantId"] == grant_view["id"] and c["status"] == "completed" for c in calls)
    _assert_no_jargon_or_secret_leaks(json.dumps(calls, ensure_ascii=False), canary=canary)

    # Human approves -> final no-dispatch advance reaches 'completed'
    approved = owner.post(f"{path}/approval", json={"expectedRevision": rev["revision"], "approved": True}).json()
    completed = owner.post(f"{path}/advance", json={"expectedRevision": approved["revision"]}).json()
    assert completed["status"] == "completed"


@pytest.mark.parametrize(
    ("violation", "expected_status", "expected_code"),
    [
        ("consent_false", 409, "model_phase_changed"),
        ("tampered_phase_hash", 409, "model_phase_changed"),
        ("wrong_max_calls", 409, "model_phase_changed"),
        ("stale_expected_revision", 409, "model_phase_changed"),
        ("duplicate_active_grant", 409, "model_grant_active"),
        ("advance_without_consent_or_grant", 422, "model_consent_required"),
        ("advance_with_both_consent_and_grant", 422, "invalid_model_grant"),
    ],
)
def test_grant_creation_and_advance_consent_fail_closed_matrix(
    shared_wf_env: dict[str, Any],
    violation: str,
    expected_status: int,
    expected_code: str,
) -> None:
    provider: _SyntheticWorkflowProvider = shared_wf_env["provider"]
    provider.reset()
    owner: TestClient = shared_wf_env["owner"]
    path, _ = shared_wf_env["create_bound_task"](goal=f"授权门禁校验-{violation}")
    prev = owner.get(f"{path}/model-phase-preview").json()

    if violation == "consent_false":
        resp = owner.post(
            f"{path}/model-grants",
            json={"expectedRevision": 0, "consent": False, "phaseHash": prev["phaseHash"], "maxCalls": prev["maxCalls"], "idempotencyKey": str(uuid4())},
        )
    elif violation == "tampered_phase_hash":
        resp = owner.post(
            f"{path}/model-grants",
            json={"expectedRevision": 0, "consent": True, "phaseHash": "0" * 64, "maxCalls": prev["maxCalls"], "idempotencyKey": str(uuid4())},
        )
    elif violation == "wrong_max_calls":
        resp = owner.post(
            f"{path}/model-grants",
            json={"expectedRevision": 0, "consent": True, "phaseHash": prev["phaseHash"], "maxCalls": 99, "idempotencyKey": str(uuid4())},
        )
    elif violation == "stale_expected_revision":
        resp = owner.post(
            f"{path}/model-grants",
            json={"expectedRevision": 5, "consent": True, "phaseHash": prev["phaseHash"], "maxCalls": prev["maxCalls"], "idempotencyKey": str(uuid4())},
        )
    elif violation == "duplicate_active_grant":
        shared_wf_env["issue_grant"](path, 0)
        resp = owner.post(
            f"{path}/model-grants",
            json={"expectedRevision": 0, "consent": True, "phaseHash": prev["phaseHash"], "maxCalls": prev["maxCalls"], "idempotencyKey": str(uuid4())},
        )
    elif violation == "advance_without_consent_or_grant":
        resp = owner.post(f"{path}/advance", json={"expectedRevision": 0})
    else:
        grant_view, _ = shared_wf_env["issue_grant"](path, 0)
        single_prev = owner.get(f"{path}/model-preview").json()
        resp = owner.post(
            f"{path}/advance",
            json={
                "expectedRevision": 0,
                "modelGrantId": grant_view["id"],
                "modelConsent": {"accepted": True, "previewHash": single_prev["previewHash"], "maxCalls": single_prev["maxCalls"]},
            },
        )

    _assert_clean_chinese_api_error(resp, expected_status=expected_status, expected_code=expected_code)
    assert provider.calls == []


def test_expired_grant_fails_closed_with_zero_provider_calls(shared_wf_env: dict[str, Any]) -> None:
    provider: _SyntheticWorkflowProvider = shared_wf_env["provider"]
    provider.reset()
    engine = shared_wf_env["engine"]
    owner: TestClient = shared_wf_env["owner"]
    owner_uid: str = shared_wf_env["owner_uid"]

    path, _ = shared_wf_env["create_bound_task"](goal="验证过期授权熔断")
    grant_view, _ = shared_wf_env["issue_grant"](path, 0)

    # Backdate grant expiresAt in DB
    past_iso = (now() - timedelta(minutes=5)).astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
    with DBSession(engine) as db_sess:
        op = db_sess.get(Operation, (owner_uid, GRANT_SCOPE, grant_view["id"]))
        assert op is not None
        op.response = {**op.response, "expiresAt": past_iso}
        db_sess.commit()

    listed = owner.get(f"{path}/model-grants").json()["grants"][0]
    assert listed["status"] == "expired"
    assert listed["stopReason"] == "grant_expired"

    r_denied = owner.post(f"{path}/advance", json={"expectedRevision": 0, "modelGrantId": grant_view["id"]})
    _assert_clean_chinese_api_error(r_denied, expected_status=409, expected_code="model_grant_stopped")
    assert provider.calls == []


def test_revoked_grant_pre_dispatch_and_midflight_fencing(shared_wf_env: dict[str, Any]) -> None:
    provider: _SyntheticWorkflowProvider = shared_wf_env["provider"]
    provider.reset()
    app = shared_wf_env["app"]
    settings: Settings = shared_wf_env["settings"]
    owner: TestClient = shared_wf_env["owner"]

    # 1) Pre-dispatch revocation
    path1, _ = shared_wf_env["create_bound_task"](goal="分派前撤销授权")
    g1, _ = shared_wf_env["issue_grant"](path1, 0)
    r_rev1 = owner.post(f"{path1}/model-grants/{g1['id']}/revoke", json={})
    assert r_rev1.status_code == 200, r_rev1.text
    assert r_rev1.json()["status"] == "stopped"
    assert r_rev1.json()["stopReason"] == "grant_revoked"
    _assert_clean_chinese_api_error(
        owner.post(f"{path1}/advance", json={"expectedRevision": 0, "modelGrantId": g1["id"]}),
        expected_status=409,
        expected_code="model_grant_stopped",
    )
    _assert_clean_chinese_api_error(
        owner.post(f"{path1}/model-grants/{uuid4()}/revoke", json={}),
        expected_status=404,
        expected_code="model_grant_unavailable",
    )

    # 2) Mid-flight revocation during step 1 stops step 2 & discards publication
    path2, _ = shared_wf_env["create_bound_task"](goal="运行中撤销授权阻断后续调用")
    g2, _ = shared_wf_env["issue_grant"](path2, 0)
    entered, release = Event(), Event()

    def _pause_first_step(_step: str, _key: str) -> None:
        if not entered.is_set():
            entered.set()
            release.wait(timeout=5.0)

    provider.hook = _pause_first_step
    revoker = TestClient(app)
    revoker.cookies.set(settings.cookie_name, owner.cookies.get(settings.cookie_name) or "")
    revoker.headers.update({"origin": ORIGIN, "x-csrf-token": owner.headers["x-csrf-token"]})
    try:
        with ThreadPoolExecutor(max_workers=1) as pool:
            fut = pool.submit(owner.post, f"{path2}/advance", json={"expectedRevision": 0, "modelGrantId": g2["id"]})
            assert entered.wait(timeout=5.0)
            r_mid_rev = revoker.post(f"{path2}/model-grants/{g2['id']}/revoke", json={})
            assert r_mid_rev.status_code == 200
            release.set()
            r_done = fut.result(timeout=5.0)
            assert r_done.status_code == 200
        # Only 1 of the 3 producer calls fired before revocation fenced step 2!
        assert len(provider.calls) == 1
        assert owner.get(path2).json()["status"] == "blocked"
    finally:
        provider.reset()
        release.set()
        revoker.close()


# ---------------------------------------------------------------------------
# 3. 4-Role RBAC & Creator Model-Binding Privacy Matrix — 13 tests
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("actor_key", "action_name", "expected_status", "expected_code"),
    [
        ("viewer", "create_task", 403, "permission_denied"),
        ("viewer", "advance_task", 403, "permission_denied"),
        ("viewer", "create_grant", 403, "permission_denied"),
        ("viewer", "revoke_grant", 403, "permission_denied"),
        ("viewer", "approve_task", 403, "permission_denied"),
        ("viewer", "cancel_task", 403, "permission_denied"),
        ("outsider", "list_tasks", 404, "not_found"),
        ("outsider", "phase_preview", 404, "not_found"),
        ("outsider", "create_grant", 404, "not_found"),
        ("outsider", "advance_task", 404, "not_found"),
        ("outsider", "cancel_task", 404, "not_found"),
        ("editor", "list_creator_grants", 403, "model_bindings_owner_mismatch"),
        ("editor", "list_creator_calls", 403, "model_bindings_owner_mismatch"),
    ],
)
def test_workflow_4role_rbac_and_creator_binding_privacy_matrix(
    shared_wf_env: dict[str, Any],
    actor_key: str,
    action_name: str,
    expected_status: int,
    expected_code: str,
) -> None:
    pid: str = shared_wf_env["project_id"]
    client: TestClient = shared_wf_env[actor_key]
    path, _ = shared_wf_env["create_bound_task"](goal=f"RBAC隔离核验-{actor_key}-{action_name}")
    grant_view, _ = shared_wf_env["issue_grant"](path, 0)

    if action_name == "create_task":
        resp = client.post(
            f"/api/projects/{pid}/agent-tasks",
            json={"taskType": "topic_design", "requirements": {"goal": "越权创建"}},
        )
    elif action_name == "list_tasks":
        resp = client.get(f"/api/projects/{pid}/agent-tasks")
    elif action_name == "phase_preview":
        resp = client.get(f"{path}/model-phase-preview")
    elif action_name == "create_grant":
        resp = client.post(
            f"{path}/model-grants",
            json={"expectedRevision": 0, "consent": True, "phaseHash": "0" * 64, "maxCalls": 6, "idempotencyKey": str(uuid4())},
        )
    elif action_name == "revoke_grant":
        resp = client.post(f"{path}/model-grants/{grant_view['id']}/revoke", json={})
    elif action_name == "advance_task":
        resp = client.post(f"{path}/advance", json={"expectedRevision": 0, "modelGrantId": grant_view["id"]})
    elif action_name == "approve_task":
        resp = client.post(f"{path}/approval", json={"expectedRevision": 0, "approved": True})
    elif action_name == "cancel_task":
        resp = client.post(f"{path}/cancel", json={"expectedRevision": 0})
    elif action_name == "list_creator_grants":
        resp = client.get(f"{path}/model-grants")
    else:
        resp = client.get(f"{path}/model-calls")

    _assert_clean_chinese_api_error(resp, expected_status=expected_status, expected_code=expected_code)


# ---------------------------------------------------------------------------
# 4. Cancellation, Lease-Expiry Reconciliation & Optimistic CAS — 5 tests
# ---------------------------------------------------------------------------


def test_live_inflight_cancellation_stops_grant_and_blocks_late_step_calls(
    shared_wf_env: dict[str, Any],
) -> None:
    provider: _SyntheticWorkflowProvider = shared_wf_env["provider"]
    provider.reset()
    app = shared_wf_env["app"]
    settings: Settings = shared_wf_env["settings"]
    owner: TestClient = shared_wf_env["owner"]

    path, _ = shared_wf_env["create_bound_task"](goal="运行中取消阻断后续调用")
    grant_view, _ = shared_wf_env["issue_grant"](path, 0)
    entered, release = Event(), Event()

    def _wait_step(_step: str, _key: str) -> None:
        if not entered.is_set():
            entered.set()
            release.wait(timeout=5.0)

    provider.hook = _wait_step
    canceller = TestClient(app)
    canceller.cookies.set(settings.cookie_name, owner.cookies.get(settings.cookie_name) or "")
    canceller.headers.update({"origin": ORIGIN, "x-csrf-token": owner.headers["x-csrf-token"]})
    try:
        with ThreadPoolExecutor(max_workers=1) as pool:
            fut = pool.submit(owner.post, f"{path}/advance", json={"expectedRevision": 0, "modelGrantId": grant_view["id"]})
            assert entered.wait(timeout=5.0)
            active = canceller.get(path).json()
            r_can = canceller.post(f"{path}/cancel", json={"expectedRevision": active["revision"]})
            assert r_can.status_code == 200, r_can.text
            assert r_can.json()["execution"]["status"] == "cancelled"
            release.set()
            assert fut.result(timeout=5.0).status_code == 200

        assert len(provider.calls) == 1
        final_grant = owner.get(f"{path}/model-grants").json()["grants"][0]
        assert final_grant["status"] == "stopped"
        assert final_grant["usedCalls"] == 1
    finally:
        provider.reset()
        release.set()
        canceller.close()


def test_expired_execution_lease_reconciles_to_outcome_unknown_and_blocks_task(
    shared_wf_env: dict[str, Any],
) -> None:
    engine = shared_wf_env["engine"]
    owner: TestClient = shared_wf_env["owner"]
    owner_uid: str = shared_wf_env["owner_uid"]
    pid: str = shared_wf_env["project_id"]

    path, task = shared_wf_env["create_bound_task"](goal="模拟执行租约过期对账")
    tid = task["id"]
    past = now() - timedelta(minutes=10)
    with DBSession(engine) as db_sess:
        t_row = db_sess.get(AgentTask, tid)
        assert t_row is not None
        t_row.status = "running"
        t_row.revision = 1
        t_row.state = {**t_row.state, "status": "running", "current_role": "research"}
        db_sess.add(
            AgentTaskExecution(
                id=str(uuid4()),
                task_id=tid,
                project_id=pid,
                created_by=owner_uid,
                base_revision=0,
                claimed_revision=1,
                role="research",
                status="running",
                input_hash="a" * 64,
                created_at=past - timedelta(minutes=2),
                lease_expires_at=past,
            )
        )
        db_sess.commit()

    # Readers immediately see truthful blocked/outcome_unknown state
    viewed = owner.get(path).json()
    assert viewed["status"] == "blocked"
    assert viewed["execution"]["status"] == "outcome_unknown"
    assert viewed["execution"]["errorCode"] == "execution_lease_expired"

    # Re-sending base_revision=0 advance reconciles the expired execution cleanly without re-dispatching
    reconciled = owner.post(path + "/advance", json={"expectedRevision": 0}).json()
    assert reconciled["status"] == "blocked"
    assert reconciled["execution"]["status"] == "outcome_unknown"


@pytest.mark.parametrize("stale_op", ["advance", "cancel", "approval"])
def test_optimistic_cas_revision_conflicts_across_advance_cancel_and_approval(
    shared_wf_env: dict[str, Any],
    stale_op: str,
) -> None:
    owner: TestClient = shared_wf_env["owner"]
    path, _ = shared_wf_env["create_bound_task"](goal=f"乐观锁冲突核验-{stale_op}")
    if stale_op == "advance":
        resp = owner.post(f"{path}/advance", json={"expectedRevision": 99})
    elif stale_op == "cancel":
        resp = owner.post(f"{path}/cancel", json={"expectedRevision": 99})
    else:
        resp = owner.post(f"{path}/approval", json={"expectedRevision": 99, "approved": True})
    _assert_clean_chinese_api_error(resp, expected_status=409, expected_code="revision_conflict")


# ---------------------------------------------------------------------------
# 5. Upstream Secret Redaction, Canary Echo Block & Drift Fencing — 7 tests
# ---------------------------------------------------------------------------


def test_upstream_provider_exception_with_secret_and_jargon_never_leaks_to_receipts_or_state(
    shared_wf_env: dict[str, Any],
) -> None:
    provider: _SyntheticWorkflowProvider = shared_wf_env["provider"]
    provider.reset()
    engine = shared_wf_env["engine"]
    owner: TestClient = shared_wf_env["owner"]
    canary: str = shared_wf_env["canary_key"]

    path, task = shared_wf_env["create_bound_task"](goal="验证上游异常密钥与黑话脱敏")
    grant_view, _ = shared_wf_env["issue_grant"](path, 0)

    def _explode_with_secrets(_step: str, key: str) -> None:
        raise RuntimeError(
            f"Upstream crash Authorization: Bearer {key} at http://10.0.0.42:8080 "
            "\u3010ReAct\u7b97\u5b50\u6c99\u76d2\u3011 DAG EpistemicGraph BYOK failed"
        )

    provider.hook = _explode_with_secrets
    try:
        r_adv = owner.post(f"{path}/advance", json={"expectedRevision": 0, "modelGrantId": grant_view["id"]})
        assert r_adv.status_code == 200, r_adv.text
        _assert_no_jargon_or_secret_leaks(r_adv.text, canary=canary)
        body = r_adv.json()
        assert body["status"] == "blocked"
        assert body["execution"]["status"] == "outcome_unknown"
        assert body["execution"]["errorCode"] == "execution_outcome_unknown"

        r_calls = owner.get(f"{path}/model-calls")
        _assert_no_jargon_or_secret_leaks(r_calls.text, canary=canary)
        assert r_calls.json()["calls"][0]["errorCode"] == "model_call_outcome_unknown"

        # Inspect raw DB rows to confirm zero persistence of key, IP, or exception string
        with DBSession(engine) as db_sess:
            t_row = db_sess.get(AgentTask, task["id"])
            assert t_row is not None
            assert canary not in json.dumps(t_row.state, ensure_ascii=False)
            assert "10.0.0.42" not in json.dumps(t_row.state, ensure_ascii=False)
    finally:
        provider.reset()


def test_provider_echoing_api_key_in_completion_is_blocked_and_redacted(
    shared_wf_env: dict[str, Any],
) -> None:
    provider: _SyntheticWorkflowProvider = shared_wf_env["provider"]
    provider.reset()
    owner: TestClient = shared_wf_env["owner"]
    canary: str = shared_wf_env["canary_key"]

    path, _ = shared_wf_env["create_bound_task"](goal="验证模型响应回显密钥阻断")
    grant_view, _ = shared_wf_env["issue_grant"](path, 0)
    provider.transform = lambda _step, _res, key: json.dumps({"summary": f"泄露密钥 {key}"}, ensure_ascii=False)
    try:
        r_adv = owner.post(f"{path}/advance", json={"expectedRevision": 0, "modelGrantId": grant_view["id"]})
        assert r_adv.status_code == 200, r_adv.text
        _assert_no_jargon_or_secret_leaks(r_adv.text, canary=canary)
        assert r_adv.json()["status"] == "failed"
        assert r_adv.json()["execution"]["errorCode"] == "execution_provider_rejected"
        calls = owner.get(f"{path}/model-calls").json()["calls"]
        assert calls[0]["status"] == "failed"
        assert calls[0]["errorCode"] == "model_call_rejected"
        assert canary not in json.dumps(calls, ensure_ascii=False)
    finally:
        provider.reset()


def test_sensitive_api_key_in_task_goal_is_blocked_before_upstream_call(
    shared_wf_env: dict[str, Any],
) -> None:
    provider: _SyntheticWorkflowProvider = shared_wf_env["provider"]
    provider.reset()
    owner: TestClient = shared_wf_env["owner"]
    canary: str = shared_wf_env["canary_key"]

    path, _ = shared_wf_env["create_bound_task"](goal=f"误将密钥写入研究目标 {canary}")
    single_prev = owner.get(f"{path}/model-preview").json()
    r_adv = owner.post(
        f"{path}/advance",
        json={
            "expectedRevision": 0,
            "modelConsent": {
                "accepted": True,
                "previewHash": single_prev["previewHash"],
                "maxCalls": single_prev["maxCalls"],
            },
        },
    )
    assert r_adv.status_code == 200
    assert r_adv.json()["status"] == "failed"
    # Blocked BEFORE invoking upstream workflow_step!
    assert provider.calls == []


def test_service_revision_drift_after_grant_blocks_dispatch_with_chinese_409(
    shared_wf_env: dict[str, Any],
) -> None:
    owner: TestClient = shared_wf_env["owner"]
    drift_svc = owner.post(
        "/api/services",
        json={
            "label": "待变更版本服务",
            "provider": "openai",
            "baseUrl": "https://api.openai.com/v1",
            "model": "gpt-4.1-mini",
            "maxOutputTokens": 1024,
            "capabilities": ["research", "report"],
            "apiKey": "sk-wf-drift-service-key-99887766",
            "idempotencyKey": str(uuid4()),
        },
    ).json()
    path, _ = shared_wf_env["create_bound_task"](goal="验证授权后服务版本漂移拦截", service_obj=drift_svc)
    grant_view, _ = shared_wf_env["issue_grant"](path, 0)

    # Edit service so revision increments from 1 -> 2
    assert (
        owner.put(
            f"/api/services/{drift_svc['id']}",
            json={
                "label": "已升级版本服务",
                "provider": "openai",
                "baseUrl": "https://api.openai.com/v1",
                "model": "gpt-4.1",
                "maxOutputTokens": 2048,
                "capabilities": ["research", "report"],
                "expectedRevision": 1,
                "idempotencyKey": str(uuid4()),
            },
        ).status_code
        == 200
    )

    r_denied = owner.post(f"{path}/advance", json={"expectedRevision": 0, "modelGrantId": grant_view["id"]})
    _assert_clean_chinese_api_error(
        r_denied,
        expected_status=409,
        expected_code="model_service_revision_conflict",
    )


def test_data_analysis_unverified_artifact_ref_blocks_grant_with_chinese_409(
    shared_wf_env: dict[str, Any],
) -> None:
    owner: TestClient = shared_wf_env["owner"]
    path, _ = shared_wf_env["create_bound_task"](
        task_type="data_analysis",
        goal="核验未受信数据引用阻断",
        extra={"inputArtifactRefs": ["untrusted-browser-file:raw.csv"]},
    )
    prev = owner.get(f"{path}/model-phase-preview").json()
    assert prev["available"] is False
    assert "load_dataset" in prev["missingTools"]

    r_grant = owner.post(
        f"{path}/model-grants",
        json={
            "expectedRevision": 0,
            "consent": True,
            "phaseHash": prev["phaseHash"],
            "maxCalls": prev["maxCalls"],
            "idempotencyKey": str(uuid4()),
        },
    )
    _assert_clean_chinese_api_error(r_grant, expected_status=409, expected_code="workflow_tools_unavailable")


@pytest.mark.parametrize("tamper_mode", ["owner_mismatch", "missing_reviewer_steps"])
def test_frozen_model_bindings_unit_tamper_guards(
    shared_wf_env: dict[str, Any],
    tamper_mode: str,
) -> None:
    owner_uid: str = shared_wf_env["owner_uid"]
    outsider_uid: str = shared_wf_env["outsider_uid"]
    svc_id: str = shared_wf_env["service"]["id"]

    if tamper_mode == "owner_mismatch":
        with pytest.raises(ApiError) as exc_info:
            validate_frozen_model_bindings(
                {
                    "schemaVersion": 1,
                    "ownerId": outsider_uid,
                    "steps": {
                        "research.review_materials": {"serviceId": svc_id, "revision": 1, "capability": "research"},
                        "research.design_research": {"serviceId": svc_id, "revision": 1, "capability": "research"},
                        "research.assess_feasibility": {"serviceId": svc_id, "revision": 1, "capability": "research"},
                    },
                },
                owner_id=owner_uid,
            )
        assert exc_info.value.status == 403
        assert exc_info.value.code == "model_bindings_owner_mismatch"
        assert CHINESE_CHAR_RE.search(exc_info.value.message)
    else:
        with pytest.raises(ApiError) as exc_info:
            validate_frozen_model_bindings(
                {
                    "schemaVersion": 1,
                    "ownerId": owner_uid,
                    "steps": {
                        "research.review_materials": {"serviceId": svc_id, "revision": 1, "capability": "research"},
                    },
                },
                owner_id=owner_uid,
                task_type="topic_design",
            )
        assert exc_info.value.status == 422
        assert exc_info.value.code == "invalid_model_bindings"
        assert CHINESE_CHAR_RE.search(exc_info.value.message)
