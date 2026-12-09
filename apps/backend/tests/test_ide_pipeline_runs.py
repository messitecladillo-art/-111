"""Tests for the backend IDE multi-step pipeline planner (`POST /api/projects/{project_id}/ide/plan`)."""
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
import sqlalchemy as sa
from sqlalchemy import create_engine, event
from sqlalchemy.dialects.sqlite.base import DATETIME as SqDateTime
from sqlalchemy.pool import StaticPool

from application.providers import FixtureProvider
from evix_api.app import create_app
from infrastructure.database.models import Base
from infrastructure.settings import Settings

ORIGIN = "http://localhost:3180"
_FORBIDDEN_BRACKETS_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_BANNED_JARGON_RE = re.compile(
    r"\b(?:ReAct|EpistemicGraph|RunLease|BYOK|Bento|Atypica|DAG)\b|\u6c99\u76d2|\u7b97\u5b50|\u8ba4\u77e5\u56fe\u8c31",
    re.IGNORECASE,
)


class _AwareSqDateTime(SqDateTime):
    def result_processor(self, dialect: Any, coltype: Any):
        base = super().result_processor(dialect, coltype)

        def _process(value: Any) -> Any:
            parsed = base(value) if base else value
            if parsed is not None and getattr(parsed, "tzinfo", None) is None:
                return parsed.replace(tzinfo=timezone.utc)
            return parsed

        return _process


class _PgCompatCursor(sqlite3.Cursor):
    def execute(self, sql: str, parameters: Any = ()):
        if isinstance(sql, str) and sql.lstrip().upper().startswith("SET LOCAL "):
            return super().execute("SELECT 1")
        return super().execute(sql, parameters)


class _PgCompatConnection(sqlite3.Connection):
    def cursor(self, factory: Any = _PgCompatCursor):
        return super().cursor(factory)


def _build_sqlite_engine():
    engine = create_engine(
        "sqlite://",
        creator=lambda: sqlite3.connect(":memory:", check_same_thread=False, factory=_PgCompatConnection),
        poolclass=StaticPool,
    )
    engine.dialect.colspecs = {**engine.dialect.colspecs, sa.DateTime: _AwareSqDateTime}

    @event.listens_for(engine, "connect")
    def _on_connect(dbapi_conn: Any, _record: Any) -> None:
        dbapi_conn.create_function("set_config", 3, lambda _k, val, _local: val)
        dbapi_conn.create_function("pg_advisory_xact_lock", 1, lambda _key: 1)

    Base.metadata.create_all(engine)
    return engine


def _make_settings(tmp_path: Path) -> Settings:
    return Settings(
        mode="local_test",
        database_url="postgresql+psycopg://unused:synthetic@127.0.0.1:55432/evix_p0_test",
        allowed_origins=[ORIGIN],
        invited_emails=["owner@example.test", "outsider@example.test"],
        auth_secret=secrets.token_hex(32),
        keyring={"v1": secrets.token_hex(32)},
        mail_mode="fixture",
        provider_mode="fixture",
        mailbox_dir=tmp_path / "mailbox",
        sav_temp_dir=tmp_path / "sav",
        preflight_temp_dir=tmp_path / "preflight",
        object_store_dir=tmp_path / "object-store",
    )


def _login_and_create_project(tmp_path: Path):
    settings = _make_settings(tmp_path)
    engine = _build_sqlite_engine()
    deliveries: dict[str, tuple[str, str]] = {}

    async def mail(cid: str, email: str, code: str) -> None:
        deliveries[cid] = (email, code)

    app = create_app(settings, mail=mail, provider=FixtureProvider(), engine=engine)

    def _login(email: str) -> TestClient:
        client = TestClient(app)
        r1 = client.post("/api/auth/code", headers={"origin": ORIGIN}, json={"email": email})
        assert r1.status_code == 202
        cid = r1.json()["challengeId"]
        r2 = client.post("/api/auth/verify", headers={"origin": ORIGIN}, json={"challengeId": cid, "code": deliveries[cid][1]})
        assert r2.status_code == 200
        client.headers.update({"origin": ORIGIN, "x-csrf-token": r2.json()["csrfToken"]})
        return client

    owner = _login("owner@example.test")
    outsider = _login("outsider@example.test")
    team_id = owner.get("/api/teams").json()["teams"][0]["id"]
    p_resp = owner.post("/api/projects", json={"title": "社区助餐满意度专题调查", "teamId": team_id, "idempotencyKey": str(uuid4())})
    assert p_resp.status_code in (200, 201), p_resp.text
    project_id = p_resp.json()["id"]
    return app, engine, owner, outsider, project_id


def test_ide_plan_authorization_401_403_404(tmp_path: Path):
    app, engine, owner, outsider, project_id = _login_and_create_project(tmp_path)
    try:
        with TestClient(app) as anon:
            r401 = anon.post(
                f"/api/projects/{project_id}/ide/plan",
                headers={"origin": ORIGIN},
                json={"prompt": "@全流程成稿"},
            )
            assert r401.status_code == 401
            assert r401.json()["error"]["code"] == "session_required"

        # Outsider gets 404 on another user's project
        r404_outsider = outsider.post(f"/api/projects/{project_id}/ide/plan", json={"prompt": "@全流程成稿"})
        assert r404_outsider.status_code == 404
        assert r404_outsider.json()["error"]["code"] == "not_found"

        # Non-existent project UUID -> 404
        r404_missing = owner.post(f"/api/projects/{uuid4()}/ide/plan", json={"prompt": "@全流程成稿"})
        assert r404_missing.status_code == 404

        # Missing CSRF -> 403
        r403 = owner.post(
            f"/api/projects/{project_id}/ide/plan",
            headers={"origin": ORIGIN, "x-csrf-token": ""},
            json={"prompt": "@全流程成稿"},
        )
        assert r403.status_code == 403
        assert r403.json()["error"]["code"] == "csrf_required"
    finally:
        owner.close()
        outsider.close()
        engine.dispose()


def test_ide_plan_full_pipeline_mentions_csv_qc_and_prose_hygiene(tmp_path: Path):
    _, engine, owner, outsider, project_id = _login_and_create_project(tmp_path)
    try:
        # 1. @全流程成稿 deterministic plan
        resp = owner.post(
            f"/api/projects/{project_id}/ide/plan",
            json={
                "prompt": "请按 @全流程成稿 规划本次社区助餐满意度国赛报告，包含数据清洗、稳健回归和答辩手卡",
                "mentions": [{"tag": "@全流程成稿"}],
                "hasDataset": True,
                "hasQuestionnaire": True,
                "sectionCount": 4,
            },
        )
        assert resp.status_code == 200, resp.text
        assert resp.headers.get("cache-control") == "no-store"
        data = resp.json()
        assert data["intent"] == "full_pipeline"
        assert data["planId"].startswith("plan-")
        assert data["estimatedCredits"] > 0
        assert "03_数据与模型/clean_dataset.csv" in data["targetFiles"]
        assert "04_报告与排版/report.doc" in data["targetFiles"]
        assert "04_报告与排版/main.tex" in data["targetFiles"]
        assert "05_路演与交付/defense_rebuttal_cards.md" in data["targetFiles"]
        assert len(data["steps"]) >= 10
        for step in data["steps"]:
            assert {"id", "label", "detail", "targetPath", "estimatedSeconds"} <= set(step.keys())
            assert isinstance(step["estimatedSeconds"], int) and step["estimatedSeconds"] > 0

        # Deterministic repeat produces identical planId
        resp_repeat = owner.post(
            f"/api/projects/{project_id}/ide/plan",
            json={
                "prompt": "请按 @全流程成稿 规划本次社区助餐满意度国赛报告，包含数据清洗、稳健回归和答辩手卡",
                "mentions": [{"tag": "@全流程成稿"}],
                "hasDataset": True,
                "hasQuestionnaire": True,
                "sectionCount": 4,
            },
        )
        assert resp_repeat.json()["planId"] == data["planId"]

        # 2. Inline CSV 4-stage QC preview receipt + adversarial jargon/bracket scrubbing
        csv_preview = "\n".join(
            [
                "id,duration_seconds,q1,q2,q3,q4,attention_check",
                "1,40,4,3,5,4,4",
                "2,150,3,3,3,3,4",
                "3,180,4,5,3,4,1",
                "4,140,5,4,5,4,4",
                "5,160,2,3,2,3,4",
                "6,170,4,5,4,5,4",
                "7,155,2,2,3,2,4",
                "8,190,5,4,4,5,4",
                "9,145,2,3,2,2,4",
            ]
        )
        qc_resp = owner.post(
            f"/api/projects/{project_id}/ide/plan",
            json={
                "prompt": "@四阶数据清洗 请先核查 ReAct \u7b97\u5b50 \u6c99\u76d2 \u3010\u6837\u672c\u3011\u300c\u8d28\u63a7\u300d",
                "mentions": [{"tag": "@四阶数据清洗"}, {"tag": "@统计与因果建模"}],
                "hasDataset": True,
                "csvPreview": csv_preview,
            },
        )
        assert qc_resp.status_code == 200, qc_resp.text
        qc_body = qc_resp.json()
        assert qc_body["intent"] == "composite_pipeline"
        assert "qcPreview" in qc_body
        qc = qc_body["qcPreview"]
        assert qc["rawRows"] == 9
        assert qc["droppedCount"] == 3
        assert qc["validRows"] == 6
        assert qc["validRate"] == round(6 / 9, 4)
        assert len(qc["stages"]) == 4

        # Zero forbidden brackets or banned internal jargon in outbound payload
        dumped = json.dumps(qc_body, ensure_ascii=False)
        assert not _FORBIDDEN_BRACKETS_RE.search(dumped), f"Leaked forbidden bracket: {dumped}"
        assert not _BANNED_JARGON_RE.search(dumped), f"Leaked banned jargon: {dumped}"

        # 3. Validation boundary checks (bool rejected for sectionCount)
        bad_bool = owner.post(
            f"/api/projects/{project_id}/ide/plan",
            json={"prompt": "@编译PDF", "sectionCount": True},
        )
        assert bad_bool.status_code == 422
    finally:
        owner.close()
        outsider.close()
        engine.dispose()
