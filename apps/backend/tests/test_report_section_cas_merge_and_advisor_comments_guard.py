"""Permanent CI guard #82 (CI-BE-82): Report Section-Level Optimistic 3-Way CAS Merge & Faculty Advisor Section Comments Guard (Wave 46).

Locks down Phase 1B SaaS team collaboration backend contracts across:
- `apps/backend/src/multi_agent/agents/writing_agent/services/reports.py`
- `apps/backend/src/application/services/reports.py`
- `apps/backend/src/evix_api/routes/reports.py`

Verifies:
1. Strict legacy CAS preservation (`POST /api/projects/{id}/report/versions` without `allowSectionMerge=True`
   emits exact 6-key `ProjectReport` receipt and rejects any stale `expectedRevision` with `409 revision_conflict`).
2. Three-way Section-Level CAS Merge (`allowSectionMerge=True` on `/report/versions` and dedicated
   `POST /api/projects/{id}/report/merge-sections` supporting `expectedRevision` / `baseRevision`):
   - Fast-forward commits return `mergedSectionIds: []`;
   - Non-overlapping two-teammate and multi-hop three-teammate chapter edits (`section.id` disjoint,
     no two-sided top-level title/settings conflict) auto-merge cleanly to `latest.revision + 1` with
     deterministic `mergedSectionIds`, preserving slides, references, figures, and quality evidence;
   - Overlapping edits to the same `section.id`, conflicting chapter reorderings, or two-sided top-level
     title/format collisions return `409 revision_conflict` with sanitized pure-Chinese diagnostics.
3. Faculty Advisor & Teammate Chapter Annotations (`SectionComment` RBAC & lifecycle):
   - `GET /api/projects/{id}/report/comments` (`?sectionId=...&includeResolved=true|false`);
   - `POST /api/projects/{id}/report/comments` (`owner`, `editor`, `reviewer`, `advisor` allowed; `viewer` -> `403`);
   - `POST /api/projects/{id}/report/comments/{comment_id}/resolve` (empty body, `{}`, `{idempotencyKey}`,
     and `{resolved: true|false}` reopen support; cross-project IDOR -> `404`; `advisor`/`reviewer` blocked
     from overwriting report drafts via `POST /report/versions` -> `403`).
4. Live cross-stack interoperability with `apps/frontend/lib/agent/cloud-project-claim.ts`
   (`claimGuestDraftIntoCloudProject` executing concurrent chapter CAS merge against FastAPI).
"""
from __future__ import annotations

import ast
from copy import deepcopy
from datetime import timedelta
import json
from pathlib import Path
import re
import shutil
import subprocess
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, event, update
from sqlalchemy.orm import Session as OrmSession
from sqlalchemy.pool import StaticPool

from application.providers import FixtureProvider
from application.services import reports as app_reports_mod
from evix_api.app import create_app
from evix_api.routes import reports as route_reports_mod
from infrastructure.database.models import (
    Base,
    Member,
    Project,
    ReportVersion,
    SectionComment,
    Session as DbSessionModel,
    Team,
    User,
    now,
)
from infrastructure.security import keyed
from infrastructure.settings import Settings
from multi_agent.agents.writing_agent.services import reports as domain_reports_mod
from shared.errors import ApiError

REPO_ROOT = Path(__file__).resolve().parents[3]
TRUSTED_ORIGIN = "http://127.0.0.1:3180"

TEAM_A_ID = "11111111-8282-4111-8111-111111111111"
TEAM_B_ID = "22222222-8282-4222-8222-222222222222"
PROJECT_A1_ID = "33333333-8282-4333-8333-333333333331"
PROJECT_A2_ID = "33333333-8282-4333-8333-333333333332"
PROJECT_B1_ID = "44444444-8282-4444-8444-444444444441"

OWNER_ID = "aaaaaaaa-8282-4aaa-8aaa-aaaaaaaaaaaa"
EDITOR_A_ID = "dddddddd-8282-4ddd-8ddd-ddddddddddd1"
EDITOR_B_ID = "dddddddd-8282-4ddd-8ddd-ddddddddddd2"
ADVISOR_ID = "eeeeeeee-8282-4eee-8eee-eeeeeeeeeeee"
REVIEWER_ID = "ffffffff-8282-4fff-8fff-ffffffffffff"
VIEWER_ID = "cccccccc-8282-4ccc-8ccc-cccccccccccc"
OUTSIDER_ID = "bbbbbbbb-8282-4bbb-8bbb-bbbbbbbbbbbb"

_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKET_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f\[\]\{\}]")
_INTERNAL_JARGON_RE = re.compile(
    r"\b(?:ReAct|DAG|EpistemicGraph|BYOK|RunLease|Last-Event-ID|Bento|Prompt)\b|Track\s*[12]|\bQ/A\b|算子|沙盒|大模型|提示词|兜底",
    re.IGNORECASE,
)
_LEAK_TRACE_OR_PATH_RE = re.compile(
    r"Traceback\s*\(most recent call last\)"
    r"|File\s+\"[^\"]+\",\s*line\s+\d+"
    r"|(?:[A-Za-z]:[\\/][^\s\"'<>]+)"
    r"|(?:/(?:Users|home|var|tmp|etc|opt|private|root)/[^\s\"'<>]+)"
)
_EXCEPTION_CLASS_RE = re.compile(
    r"\b(?:UnsafeBody|ValueError|RuntimeError|TypeError|KeyError|AttributeError|OSError|OverflowError"
    r"|SQLAlchemyError|IntegrityError|OperationalError|ValidationError|RequestValidationError)\b"
)


def _base_report_content(
    *,
    title: str = "社区智慧助餐服务的选址满意度、分值定价与可持续运营调查",
    subtitle: str = "基于多阶段分层抽样与诚实增益策略树的实证研究",
    version: int = 1,
) -> dict[str, Any]:
    return {
        "version": version,
        "title": title,
        "subtitle": subtitle,
        "accent": "teal",
        "report": [
            {
                "id": "abstract",
                "title": "摘要",
                "body": "围绕城市社区老年助餐可持续运营议题，采用三阶段分层抽样回收有效问卷 660 份。",
                "source": "课题组抽样汇总",
            },
            {
                "id": "sec-design",
                "title": "二、抽样设计与四阶数据清洗",
                "body": "依据街道老年人口规模实施成比例分层抽样，完成极速作答剔除与游程检验。",
                "source": "现场调查台账",
            },
            {
                "id": "sec-empirical",
                "title": "四、计量建模与异质性效应分析",
                "body": "构建有序回归与零和效应编码联合分析模型，估计属性相对重要度与边际支付意愿。",
                "source": "统计分析输出",
            },
            {
                "id": "sec-action",
                "title": "六、分群落地行动矩阵与风险预案",
                "body": "针对三类潜在客群制定差异化补贴档位、责任主体与双周复盘指标。",
                "source": "政策建议研讨",
            },
        ],
        "slides": [
            {
                "id": "slide-cover",
                "title": "社区智慧助餐实证核心结论",
                "body": "分层有效样本 660 份，总体满意度均值 4.21 分。",
                "aside": "",
                "notes": "开场概述抽样框与研究主线。",
                "layout": "cover",
            },
            {
                "id": "slide-action",
                "title": "分时段阶梯补贴落地路线",
                "body": "优先覆盖高龄独居刚需群体，严控单餐边际补贴成本。",
                "aside": "30 天社区对照试点",
                "notes": "回应评委关于财政可持续性的提问。",
                "layout": "content",
            },
        ],
        "reportFormat": {
            "edition": "第十七届",
            "group": "本科生组",
            "region": "华东赛区",
            "track": "民生服务",
            "stage": "全国总决赛",
            "profileId": "btbu-17-report-layout-v1",
            "options": {
                "part": "main",
                "includeCover": True,
                "includeToc": True,
                "firstLineChars": 2,
                "numberPages": True,
            },
        },
    }


def _make_reference(ref_id: str, title: str, year: str = "2025") -> dict[str, Any]:
    return {
        "id": ref_id,
        "type": "J",
        "authors": ["陈卫东", "林静"],
        "title": title,
        "source": "统计研究",
        "publisher": "",
        "place": "",
        "year": year,
        "volume": "42",
        "issue": "3",
        "pages": "45-58",
        "edition": "",
        "date": "",
        "accessed": "",
        "url": "",
        "doi": "10.1000/stat.2025.03",
        "number": "",
        "text": "",
        "verification": "verified",
        "locator": "第 48 页表 2",
    }


def _make_result_snapshot(res_id: str, title: str, sha_char: str = "a") -> dict[str, Any]:
    return {
        "id": res_id,
        "title": title,
        "sourceName": "survey_clean_660.csv",
        "sourceUrl": "",
        "sourceHash": sha_char * 64,
        "resultHash": ("b" if sha_char == "a" else "c") * 64,
        "classification": "user_provided",
        "method": "ols-regression",
        "n": 660,
        "total": 660,
        "headers": ["变量", "系数", "标准误"],
        "rows": [["餐品保温评分", 0.342, 0.051]],
        "metrics": [{"label": "调整决定系数", "value": 0.548}],
        "warnings": [],
    }


def _make_finding(finding_id: str, evidence_id: str, result_hash: str, title: str) -> dict[str, Any]:
    return {
        "id": finding_id,
        "title": title,
        "question": "保温体验是否正向关联复购意愿？",
        "evidenceIds": [evidence_id],
        "interpretation": "控制人口学协变量后，保温体验与复购意愿呈显著正向关联。",
        "alternatives": "需结合纵向跟踪排除季节波动。",
        "scope": "样本街道常住老年受访群体。",
        "action": "增配社区保温取餐柜。",
        "status": "confirmed",
        "confirmedHashes": {evidence_id: result_hash},
    }


def _make_sqlite_engine():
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
        "database_url": "postgresql+psycopg://evix_user:cibe82_guard_pw@127.0.0.1:55432/evix_prod",
        "allowed_origins": [TRUSTED_ORIGIN],
        "invited_emails": [
            "owner@example.test",
            "editor.a@example.test",
            "editor.b@example.test",
            "advisor.prof@example.test",
            "reviewer@example.test",
            "viewer@example.test",
            "outsider@example.test",
        ],
        "auth_secret": "4d5e6f708192a3b4c5d6e7f8091a2b3c" * 2,
        "keyring": {"v1": "8b7c6d5e4f30211203f4e5d6c7b8a901" * 2},
        "mail_mode": "fixture",
        "provider_mode": "fixture",
        "latex_compiler": "",
        "sav_temp_dir": tmp_path / "sav-cibe82",
        "preflight_temp_dir": tmp_path / "preflight-cibe82",
    }
    payload.update(overrides)
    return Settings(**payload)


class _NoopSqlEvent:
    @staticmethod
    def listen(*_args: Any, **_kwargs: Any) -> None:
        return None

    @staticmethod
    def remove(*_args: Any, **_kwargs: Any) -> None:
        return None


def _seed_workspace(engine, settings: Settings, monkeypatch) -> dict[str, tuple[str, str]]:
    ts_utc = now()
    ts_naive = ts_utc.replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts_naive)
    monkeypatch.setattr("evix_api.routes.uploads.event", _NoopSqlEvent)
    monkeypatch.setattr("evix_api.routes.uploads.now", lambda: ts_utc)

    creds = {
        "owner": ("cibe82-owner-cookie-0001", "cibe82-owner-csrf"),
        "editor_a": ("cibe82-editora-cookie-0002", "cibe82-editora-csrf"),
        "editor_b": ("cibe82-editorb-cookie-0003", "cibe82-editorb-csrf"),
        "advisor": ("cibe82-advisor-cookie-0004", "cibe82-advisor-csrf"),
        "reviewer": ("cibe82-reviewer-cookie-0005", "cibe82-reviewer-csrf"),
        "viewer": ("cibe82-viewer-cookie-0006", "cibe82-viewer-csrf"),
        "outsider": ("cibe82-outsider-cookie-0007", "cibe82-outsider-csrf"),
    }

    users_seed = [
        (OWNER_ID, "owner@example.test", creds["owner"]),
        (EDITOR_A_ID, "editor.a@example.test", creds["editor_a"]),
        (EDITOR_B_ID, "editor.b@example.test", creds["editor_b"]),
        (ADVISOR_ID, "advisor.prof@example.test", creds["advisor"]),
        (REVIEWER_ID, "reviewer@example.test", creds["reviewer"]),
        (VIEWER_ID, "viewer@example.test", creds["viewer"]),
        (OUTSIDER_ID, "outsider@example.test", creds["outsider"]),
    ]

    with engine.begin() as conn:
        conn.execute(
            User.__table__.insert(),
            [{"id": uid, "email": email, "created_at": ts_naive} for uid, email, _ in users_seed],
        )
        for uid, _email, (ck, csrf) in users_seed:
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
                {"id": TEAM_A_ID, "name": "正大杯社区助餐调研赛队A"},
                {"id": TEAM_B_ID, "name": "外部高校隔离赛队B"},
            ],
        )
        conn.execute(
            Member.__table__.insert(),
            [
                {"team_id": TEAM_A_ID, "user_id": OWNER_ID, "role": "owner"},
                {"team_id": TEAM_A_ID, "user_id": EDITOR_A_ID, "role": "editor"},
                {"team_id": TEAM_A_ID, "user_id": EDITOR_B_ID, "role": "editor"},
                {"team_id": TEAM_A_ID, "user_id": ADVISOR_ID, "role": "advisor"},
                {"team_id": TEAM_A_ID, "user_id": REVIEWER_ID, "role": "reviewer"},
                {"team_id": TEAM_A_ID, "user_id": VIEWER_ID, "role": "viewer"},
                {"team_id": TEAM_B_ID, "user_id": OUTSIDER_ID, "role": "owner"},
            ],
        )
        conn.execute(
            Project.__table__.insert(),
            [
                {
                    "id": PROJECT_A1_ID,
                    "team_id": TEAM_A_ID,
                    "title": "社区智慧助餐主研究项目A1",
                    "revision": 1,
                    "questionnaire_revision": 0,
                    "created_at": ts_naive,
                },
                {
                    "id": PROJECT_A2_ID,
                    "team_id": TEAM_A_ID,
                    "title": "同队平行对照项目A2",
                    "revision": 1,
                    "questionnaire_revision": 0,
                    "created_at": ts_naive,
                },
                {
                    "id": PROJECT_B1_ID,
                    "team_id": TEAM_B_ID,
                    "title": "外部赛队隔离项目B1",
                    "revision": 1,
                    "questionnaire_revision": 0,
                    "created_at": ts_naive,
                },
            ],
        )

    return creds


def _headers(cookie_val: str, csrf_val: str, *, origin: str = TRUSTED_ORIGIN) -> dict[str, str]:
    return {
        "Origin": origin,
        "Cookie": f"evix_session={cookie_val}",
        "X-CSRF-Token": csrf_val,
    }


def _assert_clean_chinese_error(resp, expected_status: int, expected_code: str | None = None) -> str:
    assert resp.status_code == expected_status, f"Expected {expected_status}, got {resp.status_code}: {resp.text}"
    assert resp.status_code < 500
    assert resp.headers.get("x-content-type-options") == "nosniff"
    assert "no-store" in (resp.headers.get("cache-control") or "").lower()

    raw_text = resp.text
    assert not _INTERNAL_JARGON_RE.search(raw_text), f"Forbidden internal jargon in error response: {raw_text}"
    assert not _LEAK_TRACE_OR_PATH_RE.search(raw_text), f"Traceback or host path leaked: {raw_text}"
    assert not _EXCEPTION_CLASS_RE.search(raw_text), f"Exception class leaked: {raw_text}"

    payload = resp.json()
    err = payload["error"] if isinstance(payload.get("error"), dict) else payload
    code = str(err.get("code") or "")
    msg = str(err.get("message") or "")
    assert msg.strip()
    assert _CJK_RE.search(msg), f"Expected Chinese prose in error message: {msg!r}"
    assert not _FORBIDDEN_BRACKET_RE.search(msg), f"Forbidden bracket in error message: {msg!r}"
    if expected_code is not None:
        assert code == expected_code, f"Expected code {expected_code!r}, got {code!r} ({payload})"
    return msg


@pytest.fixture
def collab_env(tmp_path: Path, monkeypatch):
    engine = _make_sqlite_engine()
    settings = _make_settings(tmp_path)
    creds = _seed_workspace(engine, settings, monkeypatch)
    app = create_app(settings=settings, provider=FixtureProvider(), engine=engine)
    with TestClient(app, raise_server_exceptions=False) as client:
        yield {
            "client": client,
            "engine": engine,
            "settings": settings,
            "creds": creds,
        }


# ===========================================================================
# 1. Source Hygiene, Layer Isolation & Message Purity Contracts (2 Cases)
# ===========================================================================


def test_owned_report_modules_preserve_pure_lf_no_bom_and_layer_isolation():
    target_paths = (
        Path(domain_reports_mod.__file__).resolve(),
        Path(app_reports_mod.__file__).resolve(),
        Path(route_reports_mod.__file__).resolve(),
        Path(__file__).resolve(),
    )
    for path in target_paths:
        raw = path.read_bytes()
        assert not raw.startswith(b"\xef\xbb\xbf"), f"Unexpected UTF-8 BOM in {path}"
        assert b"\r\n" not in raw, f"Expected pure LF line endings in {path}"

    domain_tree = ast.parse(Path(domain_reports_mod.__file__).read_text(encoding="utf-8"))
    for node in ast.walk(domain_tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                assert alias.name.split(".")[0] not in {"application", "evix_api", "fastapi", "starlette", "sqlalchemy"}
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            assert node.module.split(".")[0] not in {"application", "evix_api", "fastapi", "starlette", "sqlalchemy"}

    app_tree = ast.parse(Path(app_reports_mod.__file__).read_text(encoding="utf-8"))
    for node in ast.walk(app_tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                assert alias.name.split(".")[0] not in {"evix_api", "fastapi", "starlette"}
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            assert node.module.split(".")[0] not in {"evix_api", "fastapi", "starlette"}

    assert domain_reports_mod.COMMENT_WRITE_ROLES == ("owner", "editor", "reviewer", "advisor")
    assert domain_reports_mod.MAX_COMMENT_BODY == 2000
    assert domain_reports_mod.MAX_PROJECT_COMMENTS == 500


def test_all_static_api_errors_in_report_collab_modules_pass_chinese_purity():
    for mod in (domain_reports_mod, app_reports_mod, route_reports_mod):
        src = Path(mod.__file__).read_text(encoding="utf-8")
        tree = ast.parse(src)
        for node in ast.walk(tree):
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "ApiError":
                if len(node.args) >= 3 and isinstance(node.args[2], ast.Constant) and isinstance(node.args[2].value, str):
                    msg = node.args[2].value
                    assert _CJK_RE.search(msg)
                    assert not _FORBIDDEN_BRACKET_RE.search(msg)
                    assert not _INTERNAL_JARGON_RE.search(msg)
                    assert not _LEAK_TRACE_OR_PATH_RE.search(msg)


# ===========================================================================
# 2. Legacy Strict CAS Compatibility & Merge Envelope Validation (12 Cases)
# ===========================================================================


def test_legacy_save_without_allow_section_merge_preserves_exact_6_key_receipt_and_strict_409(collab_env):
    client: TestClient = collab_env["client"]
    owner_h = _headers(*collab_env["creds"]["owner"])
    editor_a_h = _headers(*collab_env["creds"]["editor_a"])
    base_url = f"/api/projects/{PROJECT_A1_ID}/report"

    c1 = _base_report_content()
    r1 = client.post(
        f"{base_url}/versions",
        headers=owner_h,
        json={"content": c1, "expectedRevision": 0, "idempotencyKey": str(uuid4())},
    )
    assert r1.status_code == 201, r1.text
    v1 = r1.json()
    assert set(v1.keys()) == {"id", "projectId", "revision", "title", "updatedAt", "content"}
    assert "mergedSectionIds" not in v1
    assert v1["revision"] == 1

    c2 = _base_report_content()
    c2["report"][1]["body"] = "队员甲更新抽样设计章节，补充有效回答率测算。"
    r2 = client.post(
        f"{base_url}/versions",
        headers=editor_a_h,
        json={"content": c2, "expectedRevision": 1, "idempotencyKey": str(uuid4()), "allowSectionMerge": False},
    )
    assert r2.status_code == 201
    v2 = r2.json()
    assert set(v2.keys()) == {"id", "projectId", "revision", "title", "updatedAt", "content"}
    assert v2["revision"] == 2

    # Disjoint edit on sec-empirical WITHOUT allowSectionMerge=True MUST still return strict 409!
    c_disjoint_no_flag = _base_report_content()
    c_disjoint_no_flag["report"][2]["body"] = "队长在旧基线修订计量章节，但未开启分章合并。"
    for extra in ({}, {"allowSectionMerge": False}):
        r_conflict = client.post(
            f"{base_url}/versions",
            headers=owner_h,
            json={
                "content": c_disjoint_no_flag,
                "expectedRevision": 1,
                "idempotencyKey": str(uuid4()),
                **extra,
            },
        )
        _assert_clean_chinese_error(r_conflict, 409, "revision_conflict")


@pytest.mark.parametrize(
    ("endpoint_suffix", "payload_builder", "setup_revisions", "expected_status", "expected_code"),
    [
        (
            "/report/versions",
            lambda c: {"content": c, "expectedRevision": 0, "idempotencyKey": str(uuid4()), "allowSectionMerge": "true"},
            0,
            422,
            None,
        ),
        (
            "/report/versions",
            lambda c: {"content": c, "expectedRevision": 0, "idempotencyKey": str(uuid4()), "allowSectionMerge": 1},
            0,
            422,
            None,
        ),
        (
            "/report/versions",
            lambda c: {"content": c, "expectedRevision": 0, "idempotencyKey": str(uuid4()), "allowSectionMerge": None},
            0,
            422,
            None,
        ),
        (
            "/report/merge-sections",
            lambda c: {"content": c, "expectedRevision": 0, "idempotencyKey": str(uuid4()), "allowSectionMerge": False},
            0,
            422,
            None,
        ),
        (
            "/report/merge-sections",
            lambda c: {"content": c, "idempotencyKey": str(uuid4())},
            0,
            422,
            None,
        ),
        (
            "/report/merge-sections",
            lambda c: {"content": c, "expectedRevision": 1, "baseRevision": 2, "idempotencyKey": str(uuid4())},
            0,
            422,
            None,
        ),
        (
            "/report/versions",
            lambda c: {"content": c, "expectedRevision": 0, "idempotencyKey": str(uuid4()), "allowSectionMerge": True},
            1,
            409,
            "revision_conflict",
        ),
        (
            "/report/versions",
            lambda c: {"content": c, "expectedRevision": 5, "idempotencyKey": str(uuid4()), "allowSectionMerge": True},
            1,
            409,
            "revision_conflict",
        ),
        (
            "/report/merge-sections",
            lambda c: {"content": c, "baseRevision": 0, "idempotencyKey": str(uuid4())},
            1,
            409,
            "revision_conflict",
        ),
        (
            "/report/merge-sections",
            lambda c: {"content": c, "baseRevision": 9, "idempotencyKey": str(uuid4())},
            1,
            409,
            "revision_conflict",
        ),
        (
            "/report/versions",
            lambda c: {
                "content": {**c, "title": " "},
                "expectedRevision": 1,
                "idempotencyKey": str(uuid4()),
                "allowSectionMerge": True,
            },
            2,
            422,
            None,
        ),
    ],
)
def test_allow_section_merge_and_merge_endpoint_validation_matrix(
    collab_env,
    endpoint_suffix: str,
    payload_builder,
    setup_revisions: int,
    expected_status: int,
    expected_code: str | None,
):
    client: TestClient = collab_env["client"]
    owner_h = _headers(*collab_env["creds"]["owner"])
    for rev in range(setup_revisions):
        c = _base_report_content()
        c["report"][0]["body"] = f"初始化基线版本第 {rev + 1} 版。"
        res = client.post(
            f"/api/projects/{PROJECT_A1_ID}/report/versions",
            headers=owner_h,
            json={"content": c, "expectedRevision": rev, "idempotencyKey": str(uuid4())},
        )
        assert res.status_code == 201

    resp = client.post(
        f"/api/projects/{PROJECT_A1_ID}{endpoint_suffix}",
        headers=owner_h,
        json=payload_builder(_base_report_content()),
    )
    _assert_clean_chinese_error(resp, expected_status, expected_code)


def test_section_merge_missing_historical_base_or_version_ceiling_returns_clean_409(collab_env):
    client: TestClient = collab_env["client"]
    engine = collab_env["engine"]
    owner_h = _headers(*collab_env["creds"]["owner"])
    base_url = f"/api/projects/{PROJECT_A1_ID}/report"

    # Insert revision=2 directly without revision=1 to simulate missing historical base snapshot
    with OrmSession(engine) as session:
        session.add(
            ReportVersion(
                id=str(uuid4()),
                project_id=PROJECT_A1_ID,
                revision=2,
                content=_base_report_content(),
                content_hash="a" * 64,
                created_by=OWNER_ID,
            )
        )
        session.commit()

    missing_base = client.post(
        f"{base_url}/versions",
        headers=owner_h,
        json={
            "content": _base_report_content(),
            "expectedRevision": 1,
            "idempotencyKey": str(uuid4()),
            "allowSectionMerge": True,
        },
    )
    _assert_clean_chinese_error(missing_base, 409, "revision_conflict")

    # Advance revision to 2_147_483_647 ceiling -> 409 version_limit
    with engine.begin() as conn:
        conn.execute(
            update(ReportVersion).where(ReportVersion.project_id == PROJECT_A1_ID).values(revision=2147483647)
        )
    ceiling_resp = client.post(
        f"{base_url}/merge-sections",
        headers=owner_h,
        json={"content": _base_report_content(), "baseRevision": 1, "idempotencyKey": str(uuid4())},
    )
    _assert_clean_chinese_error(ceiling_resp, 409, "version_limit")


# ===========================================================================
# 3. Section-Level 3-Way CAS Merge Positive Scenarios (14 Cases)
# ===========================================================================


def test_fast_forward_save_with_allow_section_merge_returns_empty_merged_section_ids(collab_env):
    client: TestClient = collab_env["client"]
    owner_h = _headers(*collab_env["creds"]["owner"])
    base_url = f"/api/projects/{PROJECT_A1_ID}/report"

    r1 = client.post(
        f"{base_url}/versions",
        headers=owner_h,
        json={
            "content": _base_report_content(),
            "expectedRevision": 0,
            "idempotencyKey": str(uuid4()),
            "allowSectionMerge": True,
        },
    )
    assert r1.status_code == 201, r1.text
    v1 = r1.json()
    assert v1["revision"] == 1
    assert v1["mergedSectionIds"] == []

    c2 = _base_report_content()
    c2["report"][3]["body"] = "顺次无并发保存：细化街道助餐点阶梯定价试点预算。"
    r2 = client.post(
        f"{base_url}/merge-sections",
        headers=owner_h,
        json={"content": c2, "baseRevision": 1, "idempotencyKey": str(uuid4())},
    )
    assert r2.status_code == 201
    v2 = r2.json()
    assert v2["revision"] == 2
    assert v2["mergedSectionIds"] == []


def test_disjoint_two_teammate_section_edits_auto_merge_and_replay_idempotently(collab_env):
    client: TestClient = collab_env["client"]
    owner_h = _headers(*collab_env["creds"]["owner"])
    editor_a_h = _headers(*collab_env["creds"]["editor_a"])
    base_url = f"/api/projects/{PROJECT_A1_ID}/report"

    # Base revision 1
    base_doc = _base_report_content()
    r1 = client.post(
        f"{base_url}/versions",
        headers=owner_h,
        json={"content": base_doc, "expectedRevision": 0, "idempotencyKey": str(uuid4())},
    )
    assert r1.status_code == 201

    # Editor A updates `sec-design` -> revision 2
    doc_a = deepcopy(base_doc)
    doc_a["report"][1]["body"] = "队员甲修订第二章：补齐设计效应 Deff = 1.24 与分层抽样权重表。"
    r2 = client.post(
        f"{base_url}/versions",
        headers=editor_a_h,
        json={"content": doc_a, "expectedRevision": 1, "idempotencyKey": str(uuid4())},
    )
    assert r2.status_code == 201 and r2.json()["revision"] == 2

    # Owner concurrently updates `sec-empirical` based on stale expectedRevision=1 with allowSectionMerge=True
    doc_b = deepcopy(base_doc)
    doc_b["report"][2]["body"] = "队长修订第四章：新增诚实样本分割增益树 Qini AUUC = 0.086 实证检验。"
    idem_merge = str(uuid4())
    r3 = client.post(
        f"{base_url}/versions",
        headers=owner_h,
        json={
            "content": doc_b,
            "expectedRevision": 1,
            "idempotencyKey": idem_merge,
            "allowSectionMerge": True,
        },
    )
    assert r3.status_code == 201, r3.text
    v3 = r3.json()
    assert v3["revision"] == 3
    assert v3["mergedSectionIds"] == ["sec-design", "sec-empirical"]
    secs_by_id = {s["id"]: s["body"] for s in v3["content"]["report"]}
    assert secs_by_id["sec-design"] == doc_a["report"][1]["body"]
    assert secs_by_id["sec-empirical"] == doc_b["report"][2]["body"]
    assert secs_by_id["abstract"] == base_doc["report"][0]["body"]
    assert secs_by_id["sec-action"] == base_doc["report"][3]["body"]

    # Exact idempotent replay returns identical v3 receipt without creating v4
    r3_replay = client.post(
        f"{base_url}/versions",
        headers=owner_h,
        json={
            "content": doc_b,
            "expectedRevision": 1,
            "idempotencyKey": idem_merge,
            "allowSectionMerge": True,
        },
    )
    assert r3_replay.status_code == 201
    assert r3_replay.json() == v3

    # GET /report returns standard 6-key head at revision 3
    head = client.get(base_url, headers=owner_h).json()["report"]
    assert set(head.keys()) == {"id", "projectId", "revision", "title", "updatedAt", "content"}
    assert head["revision"] == 3
    assert head["content"] == v3["content"]


def test_three_teammate_multi_hop_concurrent_chapter_merge_via_merge_sections_endpoint(collab_env):
    client: TestClient = collab_env["client"]
    owner_h = _headers(*collab_env["creds"]["owner"])
    editor_a_h = _headers(*collab_env["creds"]["editor_a"])
    editor_b_h = _headers(*collab_env["creds"]["editor_b"])
    base_url = f"/api/projects/{PROJECT_A1_ID}/report"

    base_doc = _base_report_content()
    assert client.post(
        f"{base_url}/versions",
        headers=owner_h,
        json={"content": base_doc, "expectedRevision": 0, "idempotencyKey": str(uuid4())},
    ).status_code == 201

    # Editor A edits `sec-design` (v1 -> v2)
    doc_a = deepcopy(base_doc)
    doc_a["report"][1]["body"] = "队员甲完成抽样框核验与样本代表性加权。"
    assert client.post(
        f"{base_url}/versions",
        headers=editor_a_h,
        json={"content": doc_a, "expectedRevision": 1, "idempotencyKey": str(uuid4())},
    ).status_code == 201

    # Editor B also starting from baseRevision=1 edits `sec-empirical` (v2 -> v3)
    doc_b = deepcopy(base_doc)
    doc_b["report"][2]["body"] = "队员乙完成正交联合分析与边际支付意愿测算。"
    r3 = client.post(
        f"{base_url}/merge-sections",
        headers=editor_b_h,
        json={"content": doc_b, "baseRevision": 1, "idempotencyKey": str(uuid4())},
    )
    assert r3.status_code == 201 and r3.json()["revision"] == 3

    # Owner STILL holding baseRevision=1 edits `sec-action` + `slide-action` (v3 -> v4 across 2 intermediate hops!)
    doc_c = deepcopy(base_doc)
    doc_c["report"][3]["body"] = "队长完成第六章双周试点预算与止损阈值设计。"
    doc_c["slides"][1]["body"] = "新增社区试点预算上限与止损复盘路线图。"
    r4 = client.post(
        f"{base_url}/merge-sections",
        headers=owner_h,
        json={"content": doc_c, "expectedRevision": 1, "baseRevision": 1, "idempotencyKey": str(uuid4())},
    )
    assert r4.status_code == 201, r4.text
    v4 = r4.json()
    assert v4["revision"] == 4
    assert v4["mergedSectionIds"] == ["sec-design", "sec-empirical", "sec-action"]
    secs = {s["id"]: s["body"] for s in v4["content"]["report"]}
    assert secs["sec-design"] == doc_a["report"][1]["body"]
    assert secs["sec-empirical"] == doc_b["report"][2]["body"]
    assert secs["sec-action"] == doc_c["report"][3]["body"]
    assert v4["content"]["slides"][1]["body"] == doc_c["slides"][1]["body"]


def test_non_overlapping_section_addition_and_deletion_three_way_merge(collab_env):
    client: TestClient = collab_env["client"]
    owner_h = _headers(*collab_env["creds"]["owner"])
    editor_a_h = _headers(*collab_env["creds"]["editor_a"])
    base_url = f"/api/projects/{PROJECT_A1_ID}/report"

    base_doc = _base_report_content()
    base_doc["report"].append(
        {"id": "sec-scratch", "title": "临时提纲草稿", "body": "待成稿后清理的内部提纲备忘。", "source": ""}
    )
    client.post(
        f"{base_url}/versions",
        headers=owner_h,
        json={"content": base_doc, "expectedRevision": 0, "idempotencyKey": str(uuid4())},
    )

    # Editor A inserts `sec-robustness` right after `sec-empirical` -> v2
    doc_a = deepcopy(base_doc)
    doc_a["report"].insert(
        3,
        {
            "id": "sec-robustness",
            "title": "五、稳健性检验与敏感性分析",
            "body": "替换带宽与剔除极端权重后核心结论保持稳健。",
            "source": "稳健性检验脚本",
        },
    )
    client.post(
        f"{base_url}/versions",
        headers=editor_a_h,
        json={"content": doc_a, "expectedRevision": 1, "idempotencyKey": str(uuid4())},
    )

    # Owner deletes `sec-scratch` and polishes `abstract` based on v1 -> v3
    doc_b = deepcopy(base_doc)
    doc_b["report"] = [s for s in doc_b["report"] if s["id"] != "sec-scratch"]
    doc_b["report"][0]["body"] = "定稿摘要：融合分层抽样、联合分析与稳健性检验的完整闭环。"
    r3 = client.post(
        f"{base_url}/versions",
        headers=owner_h,
        json={"content": doc_b, "expectedRevision": 1, "idempotencyKey": str(uuid4()), "allowSectionMerge": True},
    )
    assert r3.status_code == 201, r3.text
    v3 = r3.json()
    assert [s["id"] for s in v3["content"]["report"]] == [
        "abstract",
        "sec-design",
        "sec-empirical",
        "sec-robustness",
        "sec-action",
    ]
    assert set(v3["mergedSectionIds"]) == {"abstract", "sec-robustness", "sec-scratch"}


def test_v3_report_merges_disjoint_quality_results_findings_and_references_cleanly(collab_env):
    client: TestClient = collab_env["client"]
    owner_h = _headers(*collab_env["creds"]["owner"])
    editor_a_h = _headers(*collab_env["creds"]["editor_a"])
    base_url = f"/api/projects/{PROJECT_A1_ID}/report"

    res1 = _make_result_snapshot("res-design", "抽样代表性加权检验", "a")
    find1 = _make_finding("find-design", "res-design", res1["resultHash"], "分层加权后人口学结构均衡")
    base_v3 = _base_report_content(version=3)
    base_v3["quality"] = {"version": 1, "results": [res1], "findings": [find1]}
    base_v3["references"] = [_make_reference("ref-1", "城市社区养老助餐服务供给机制研究", "2024")]

    assert client.post(
        f"{base_url}/versions",
        headers=owner_h,
        json={"content": base_v3, "expectedRevision": 0, "idempotencyKey": str(uuid4())},
    ).status_code == 201

    # Editor A updates subtitle + binds `find-design` to `sec-design` -> v2
    doc_a = deepcopy(base_v3)
    doc_a["subtitle"] = "基于 660 份分层抽样样本、诚实增益树与联合分析的实证研究"
    doc_a["report"][1]["findingIds"] = ["find-design"]
    doc_a["report"][1]["findingSnapshots"] = {"find-design": "分层加权后样本人口结构均衡。"}
    assert client.post(
        f"{base_url}/versions",
        headers=editor_a_h,
        json={"content": doc_a, "expectedRevision": 1, "idempotencyKey": str(uuid4())},
    ).status_code == 201

    # Owner adds `res-emp` + `find-emp` + `ref-2` and binds chart block in `sec-empirical` based on v1 -> v3
    doc_b = deepcopy(base_v3)
    res2 = _make_result_snapshot("res-emp", "餐品保温与复购回归模型", "d")
    find2 = _make_finding("find-emp", "res-emp", res2["resultHash"], "餐品保温显著正向关联复购意愿")
    doc_b["quality"]["results"].append(res2)
    doc_b["quality"]["findings"].append(find2)
    doc_b["references"].append(_make_reference("ref-2", "老年助餐支付意愿与分值效用测度", "2025"))
    doc_b["report"][2]["findingIds"] = ["find-emp"]
    doc_b["report"][2]["findingSnapshots"] = {"find-emp": "保温评分回归系数显著为正。"}
    doc_b["report"][2]["blocks"] = [
        {"id": "blk-emp-tbl", "kind": "table", "text": "表 4-1 回归结果", "evidenceId": "res-emp", "valueColumn": 1}
    ]

    r3 = client.post(
        f"{base_url}/versions",
        headers=owner_h,
        json={"content": doc_b, "expectedRevision": 1, "idempotencyKey": str(uuid4()), "allowSectionMerge": True},
    )
    assert r3.status_code == 201, r3.text
    merged = r3.json()["content"]
    assert merged["subtitle"] == doc_a["subtitle"]
    assert [r["id"] for r in merged["quality"]["results"]] == ["res-design", "res-emp"]
    assert [f["id"] for f in merged["quality"]["findings"]] == ["find-design", "find-emp"]
    assert [r["id"] for r in merged["references"]] == ["ref-1", "ref-2"]
    assert r3.json()["mergedSectionIds"] == ["sec-design", "sec-empirical"]


@pytest.mark.parametrize(
    ("case_id", "mut_latest", "mut_incoming", "expected_merged_ids"),
    [
        (
            "disjoint_abstract_and_action",
            lambda d: d["report"][0].update(body="甲修订摘要。"),
            lambda d: d["report"][3].update(body="乙修订行动方案。"),
            ["abstract", "sec-action"],
        ),
        (
            "disjoint_source_metadata_vs_body",
            lambda d: d["report"][1].update(source="街道抽样核验表"),
            lambda d: d["report"][2].update(body="乙更新第四章正文。"),
            ["sec-design", "sec-empirical"],
        ),
        (
            "incoming_reorders_chapters_while_latest_edits_one_body",
            lambda d: d["report"][1].update(body="甲仅修改第二章正文内容。"),
            lambda d: d.update(report=[d["report"][0], d["report"][2], d["report"][1], d["report"][3]]),
            ["sec-design"],
        ),
        (
            "latest_reorders_chapters_while_incoming_edits_one_body",
            lambda d: d.update(report=[d["report"][0], d["report"][2], d["report"][1], d["report"][3]]),
            lambda d: d["report"][3].update(body="乙仅修改第六章对策正文。"),
            ["sec-action"],
        ),
        (
            "incoming_prepends_preface_section",
            lambda d: d["report"][2].update(body="甲修订第四章。"),
            lambda d: d["report"].insert(
                0, {"id": "sec-preface", "title": "执行导读", "body": "一页纸核心决策要点。", "source": ""}
            ),
            ["sec-preface", "sec-empirical"],
        ),
        (
            "disjoint_slides_merged_alongside_sections",
            lambda d: d["slides"][0].update(body="甲更新封面副标要点。"),
            lambda d: (
                d["slides"][1].update(body="乙更新行动页要点。"),
                d["report"][3].update(body="乙同步更新第六章。"),
            ),
            ["sec-action"],
        ),
        (
            "identical_top_level_accent_change_on_both_sides_allowed",
            lambda d: (d.update(accent="blue"), d["report"][1].update(body="甲改第二章。")),
            lambda d: (d.update(accent="blue"), d["report"][2].update(body="乙改第四章。")),
            ["sec-design", "sec-empirical"],
        ),
        (
            "one_sided_report_format_option_toggle",
            lambda d: d["reportFormat"]["options"].update(includeToc=False),
            lambda d: d["report"][2].update(body="乙改第四章计量分析。"),
            ["sec-empirical"],
        ),
        (
            "incoming_identical_to_base_fast_preserves_latest",
            lambda d: d["report"][1].update(body="甲更新抽样设计。"),
            lambda _d: None,
            ["sec-design"],
        ),
    ],
)
def test_domain_merge_report_sections_matrix(
    case_id: str,
    mut_latest,
    mut_incoming,
    expected_merged_ids: list[str],
):
    base = _base_report_content()
    latest = deepcopy(base)
    incoming = deepcopy(base)
    mut_latest(latest)
    mut_incoming(incoming)

    merged, merged_ids = domain_reports_mod.merge_report_sections(base, latest, incoming)
    assert merged_ids == expected_merged_ids, f"[{case_id}] unexpected mergedSectionIds: {merged_ids}"
    assert domain_reports_mod.report_content(deepcopy(merged)) == merged


# ===========================================================================
# 4. Section-Level 3-Way CAS Merge Conflict Detection & Hygiene (10 Cases)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mut_latest", "mut_incoming", "expected_keyword"),
    [
        (
            "same_section_body_edited_by_both",
            lambda d: d["report"][2].update(body="甲将第四章改为线性概率模型。"),
            lambda d: d["report"][2].update(body="乙将第四章改为面板固定效应模型。"),
            "计量建模",
        ),
        (
            "section_edited_by_latest_and_deleted_by_incoming",
            lambda d: d["report"][3].update(body="甲扩充第六章预算测算表。"),
            lambda d: d.update(report=d["report"][:3]),
            "分群落地",
        ),
        (
            "duplicate_new_section_id_added_by_both",
            lambda d: d["report"].append({"id": "sec-app", "title": "附录甲", "body": "甲新增附录。", "source": ""}),
            lambda d: d["report"].append({"id": "sec-app", "title": "附录乙", "body": "乙新增同名附录。", "source": ""}),
            "附录",
        ),
        (
            "conflicting_two_sided_chapter_reordering",
            lambda d: d.update(report=[d["report"][1], d["report"][0], d["report"][2], d["report"][3]]),
            lambda d: d.update(report=[d["report"][0], d["report"][3], d["report"][2], d["report"][1]]),
            "顺序",
        ),
        (
            "conflicting_two_sided_top_level_title",
            lambda d: d.update(title="甲拟定的主标题：智慧助餐选址研究"),
            lambda d: d.update(title="乙拟定的主标题：老年助餐定价研究"),
            "标题",
        ),
        (
            "conflicting_two_sided_report_format_part",
            lambda d: d["reportFormat"]["options"].update(part="appendix"),
            lambda d: d["reportFormat"]["options"].update(includeCover=False),
            "设置",
        ),
        (
            "conflicting_same_slide_id_edits",
            lambda d: d["slides"][0].update(body="甲修改路演封面结论。"),
            lambda d: d["slides"][0].update(body="乙修改同一页路演封面结论。"),
            "幻灯片",
        ),
        (
            "conflicting_same_reference_id_edits",
            lambda d: d.update(references=[_make_reference("ref-1", "甲录入文献题名", "2024")]),
            lambda d: d.update(references=[_make_reference("ref-1", "乙录入不同文献题名", "2025")]),
            "文献",
        ),
        (
            "cross_chapter_deleted_result_referenced_by_incoming_block",
            lambda d: d.update(quality={"version": 1, "results": [], "findings": []}),
            lambda d: d["report"][2].update(
                blocks=[{"id": "b1", "kind": "table", "text": "表", "evidenceId": "res-shared", "valueColumn": 1}]
            ),
            "冲突",
        ),
    ],
)
def test_three_way_merge_conflict_matrix_returns_409_revision_conflict(
    collab_env,
    case_id: str,
    mut_latest,
    mut_incoming,
    expected_keyword: str,
):
    client: TestClient = collab_env["client"]
    owner_h = _headers(*collab_env["creds"]["owner"])
    editor_a_h = _headers(*collab_env["creds"]["editor_a"])
    base_url = f"/api/projects/{PROJECT_A1_ID}/report"

    base_doc = _base_report_content(version=3)
    if case_id == "cross_chapter_deleted_result_referenced_by_incoming_block":
        shared_res = _make_result_snapshot("res-shared", "共享基准表", "a")
        base_doc["quality"] = {"version": 1, "results": [shared_res], "findings": []}

    assert client.post(
        f"{base_url}/versions",
        headers=owner_h,
        json={"content": base_doc, "expectedRevision": 0, "idempotencyKey": str(uuid4())},
    ).status_code == 201

    doc_latest = deepcopy(base_doc)
    mut_latest(doc_latest)
    assert client.post(
        f"{base_url}/versions",
        headers=editor_a_h,
        json={"content": doc_latest, "expectedRevision": 1, "idempotencyKey": str(uuid4())},
    ).status_code == 201

    doc_incoming = deepcopy(base_doc)
    mut_incoming(doc_incoming)
    conflict_resp = client.post(
        f"{base_url}/versions",
        headers=owner_h,
        json={
            "content": doc_incoming,
            "expectedRevision": 1,
            "idempotencyKey": str(uuid4()),
            "allowSectionMerge": True,
        },
    )
    msg = _assert_clean_chinese_error(conflict_resp, 409, "revision_conflict")
    assert expected_keyword in msg, f"[{case_id}] expected {expected_keyword!r} in {msg!r}"


def test_conflicting_section_title_with_brackets_or_slashes_is_sanitized_in_409_message():
    base = _base_report_content()
    evil_title = "\u3010机密\u3011\u300c路径\u300d C:\\Users\\admin\\secret.txt [草稿]{测试}"
    base["report"][1]["title"] = evil_title
    latest = deepcopy(base)
    incoming = deepcopy(base)
    latest["report"][1]["body"] = "协作者甲修改正文。"
    incoming["report"][1]["body"] = "协作者乙同时修改同一章节正文。"

    with pytest.raises(ApiError) as exc_info:
        domain_reports_mod.merge_report_sections(base, latest, incoming)
    err = exc_info.value
    assert err.status == 409 and err.code == "revision_conflict"
    assert _CJK_RE.search(err.message)
    assert not _FORBIDDEN_BRACKET_RE.search(err.message)
    assert not _LEAK_TRACE_OR_PATH_RE.search(err.message)


# ===========================================================================
# 5. Five-Role RBAC & Tenant Isolation Matrix Across Merge & Comments (21 Cases)
# ===========================================================================


@pytest.mark.parametrize(
    ("role_key", "method", "target", "expected_status", "expected_code"),
    [
        # Owner & Editor: full access to merge-sections and comments read/create/resolve
        ("owner", "POST", "merge", 201, None),
        ("editor_a", "POST", "merge", 201, None),
        ("owner", "GET", "comments", 200, None),
        ("owner", "POST", "comments", 201, None),
        ("owner", "POST", "resolve", 200, None),
        ("editor_a", "POST", "comments", 201, None),
        ("editor_a", "POST", "resolve", 200, None),
        # Advisor & Reviewer: FORBIDDEN from overwriting report versions/merges (403), ALLOWED on comments!
        ("advisor", "POST", "versions", 403, "permission_denied"),
        ("advisor", "POST", "merge", 403, "permission_denied"),
        ("advisor", "GET", "comments", 200, None),
        ("advisor", "POST", "comments", 201, None),
        ("advisor", "POST", "resolve", 200, None),
        ("reviewer", "POST", "versions", 403, "permission_denied"),
        ("reviewer", "POST", "merge", 403, "permission_denied"),
        ("reviewer", "GET", "comments", 200, None),
        ("reviewer", "POST", "comments", 201, None),
        ("reviewer", "POST", "resolve", 200, None),
        # Viewer: read-only on comments (200), FORBIDDEN from creating/resolving comments or merging (403)
        ("viewer", "GET", "comments", 200, None),
        ("viewer", "POST", "comments", 403, "permission_denied"),
        ("viewer", "POST", "resolve", 403, "permission_denied"),
        # Outsider (different team) & Anonymous: 404 anti-enumeration / 401 session_required
        ("outsider", "GET", "comments", 404, "not_found"),
        ("outsider", "POST", "comments", 404, "not_found"),
        ("outsider", "POST", "resolve", 404, "not_found"),
        ("outsider", "POST", "merge", 404, "not_found"),
        ("anon", "GET", "comments", 401, "session_required"),
        ("anon", "POST", "comments", 401, "session_required"),
        ("anon", "POST", "resolve", 401, "session_required"),
    ],
)
def test_five_role_rbac_and_tenant_isolation_matrix(
    collab_env,
    role_key: str,
    method: str,
    target: str,
    expected_status: int,
    expected_code: str | None,
):
    client: TestClient = collab_env["client"]
    owner_h = _headers(*collab_env["creds"]["owner"])
    advisor_h = _headers(*collab_env["creds"]["advisor"])
    base_url = f"/api/projects/{PROJECT_A1_ID}/report"

    seed_comment = client.post(
        f"{base_url}/comments",
        headers=advisor_h,
        json={"sectionId": "sec-design", "body": "建议补充三阶段抽样框覆盖率说明。"},
    )
    assert seed_comment.status_code == 201
    comment_id = seed_comment.json()["id"]

    req_headers = {"Origin": TRUSTED_ORIGIN} if role_key == "anon" else _headers(*collab_env["creds"][role_key])

    if target == "comments" and method == "GET":
        resp = client.get(f"{base_url}/comments", headers=req_headers)
    elif target == "comments" and method == "POST":
        resp = client.post(
            f"{base_url}/comments",
            headers=req_headers,
            json={"sectionId": "sec-empirical", "body": "请核查联合分析价格斜率负向显著性。", "idempotencyKey": str(uuid4())},
        )
    elif target == "resolve":
        resp = client.post(
            f"{base_url}/comments/{comment_id}/resolve",
            headers=req_headers,
            json={"idempotencyKey": str(uuid4())},
        )
    elif target == "merge":
        resp = client.post(
            f"{base_url}/merge-sections",
            headers=req_headers,
            json={"content": _base_report_content(), "expectedRevision": 0, "idempotencyKey": str(uuid4())},
        )
    else:
        resp = client.post(
            f"{base_url}/versions",
            headers=req_headers,
            json={"content": _base_report_content(), "expectedRevision": 0, "idempotencyKey": str(uuid4()), "allowSectionMerge": True},
        )

    if expected_status in (200, 201):
        assert resp.status_code == expected_status, resp.text
    else:
        _assert_clean_chinese_error(resp, expected_status, expected_code)
    _ = owner_h


# ===========================================================================
# 6. Advisor Section Comments Lifecycle, Filtering, Idempotency & Defenses (12 Cases)
# ===========================================================================


def test_advisor_and_teammate_comments_filter_by_section_and_resolved_state(collab_env):
    client: TestClient = collab_env["client"]
    advisor_h = _headers(*collab_env["creds"]["advisor"])
    editor_a_h = _headers(*collab_env["creds"]["editor_a"])
    viewer_h = _headers(*collab_env["creds"]["viewer"])
    base_url = f"/api/projects/{PROJECT_A1_ID}/report/comments"

    c1 = client.post(
        base_url,
        headers=advisor_h,
        json={"sectionId": "sec-design", "body": "指导教师意见一：请在表 2-1 注明街道人口规模抽样权重。"},
    ).json()
    c2 = client.post(
        base_url,
        headers=advisor_h,
        json={"sectionId": "sec-empirical", "body": "指导教师意见二：横截面回归需严守关联推断措辞边界。"},
    ).json()
    c3 = client.post(
        base_url,
        headers=editor_a_h,
        json={"sectionId": "sec-design", "body": "队员回复：已完成权重列补录并核对有效样本量。"},
    ).json()

    assert c1["role"] == "advisor" and c1["authorRole"] == "advisor"
    assert c1["authorEmail"] == "advisor.prof@example.test"
    assert c1["resolved"] is False
    assert c3["role"] == "editor" and c3["authorRole"] == "editor"

    # Resolve c1 via editor
    res_c1 = client.post(f"{base_url}/{c1['id']}/resolve", headers=editor_a_h, json={})
    assert res_c1.status_code == 200
    assert res_c1.json()["resolved"] is True
    # Preserves original advisor authorship metadata after editor resolves!
    assert res_c1.json()["userId"] == ADVISOR_ID
    assert res_c1.json()["authorEmail"] == "advisor.prof@example.test"
    assert res_c1.json()["role"] == "advisor"

    # Viewer reads full list, section-filtered list, and unresolved-only list
    all_items = client.get(base_url, headers=viewer_h)
    assert all_items.status_code == 200
    assert "no-store" in (all_items.headers.get("cache-control") or "")
    assert [item["id"] for item in all_items.json()["comments"]] == [c1["id"], c2["id"], c3["id"]]

    sec_design_only = client.get(f"{base_url}?sectionId=sec-design", headers=viewer_h).json()["comments"]
    assert [item["id"] for item in sec_design_only] == [c1["id"], c3["id"]]

    unresolved_only = client.get(f"{base_url}?includeResolved=false", headers=viewer_h).json()["comments"]
    assert [item["id"] for item in unresolved_only] == [c2["id"], c3["id"]]

    sec_design_unresolved = client.get(
        f"{base_url}?sectionId=sec-design&includeResolved=0", headers=viewer_h
    ).json()["comments"]
    assert [item["id"] for item in sec_design_unresolved] == [c3["id"]]


def test_comment_create_and_resolve_idempotency_empty_body_and_reopen_toggle(collab_env):
    client: TestClient = collab_env["client"]
    advisor_h = _headers(*collab_env["creds"]["advisor"])
    base_url = f"/api/projects/{PROJECT_A1_ID}/report/comments"

    idem_create = str(uuid4())
    r_create = client.post(
        base_url,
        headers=advisor_h,
        json={"sectionId": "sec-action", "body": "建议补充试点社区止损红线。", "idempotencyKey": idem_create},
    )
    assert r_create.status_code == 201
    created = r_create.json()

    # Exact replay returns identical comment without duplicating
    r_replay = client.post(
        base_url,
        headers=advisor_h,
        json={"sectionId": "sec-action", "body": "建议补充试点社区止损红线。", "idempotencyKey": idem_create},
    )
    assert r_replay.status_code == 201 and r_replay.json() == created
    assert len(client.get(base_url, headers=advisor_h).json()["comments"]) == 1

    # Reusing idempotencyKey with different body triggers 409 idempotency_conflict
    r_idem_err = client.post(
        base_url,
        headers=advisor_h,
        json={"sectionId": "sec-action", "body": "篡改后的不同批注正文。", "idempotencyKey": idem_create},
    )
    _assert_clean_chinese_error(r_idem_err, 409, "idempotency_conflict")

    # Resolve with completely empty body (no Content-Type header) -> 200 resolved=True
    r_empty_resolve = client.post(f"{base_url}/{created['id']}/resolve", headers=advisor_h)
    assert r_empty_resolve.status_code == 200
    assert r_empty_resolve.json()["resolved"] is True

    # Reopen via resolved=False + idempotencyKey, and verify idempotent replay
    idem_reopen = str(uuid4())
    r_reopen = client.post(
        f"{base_url}/{created['id']}/resolve",
        headers=advisor_h,
        json={"resolved": False, "idempotencyKey": idem_reopen},
    )
    assert r_reopen.status_code == 200 and r_reopen.json()["resolved"] is False
    r_reopen_replay = client.post(
        f"{base_url}/{created['id']}/resolve",
        headers=advisor_h,
        json={"resolved": False, "idempotencyKey": idem_reopen},
    )
    assert r_reopen_replay.status_code == 200 and r_reopen_replay.json() == r_reopen.json()


def test_former_advisor_comments_survive_team_member_removal_via_outerjoin(collab_env):
    client: TestClient = collab_env["client"]
    engine = collab_env["engine"]
    owner_h = _headers(*collab_env["creds"]["owner"])
    advisor_h = _headers(*collab_env["creds"]["advisor"])
    base_url = f"/api/projects/{PROJECT_A1_ID}/report/comments"

    created = client.post(
        base_url,
        headers=advisor_h,
        json={"sectionId": "abstract", "body": "摘要字数请控制在单页容量内。"},
    ).json()

    # Remove advisor's membership row from Team A
    with engine.begin() as conn:
        conn.execute(
            Member.__table__.delete().where(
                Member.team_id == TEAM_A_ID,
                Member.user_id == ADVISOR_ID,
            )
        )

    listed = client.get(base_url, headers=owner_h)
    assert listed.status_code == 200
    items = listed.json()["comments"]
    assert len(items) == 1
    assert items[0]["id"] == created["id"]
    assert items[0]["authorEmail"] == "advisor.prof@example.test"
    assert items[0]["role"] == "member"


def test_cross_project_comment_resolve_idor_csrf_and_origin_defenses(collab_env):
    client: TestClient = collab_env["client"]
    advisor_ck, advisor_csrf = collab_env["creds"]["advisor"]
    advisor_h = _headers(advisor_ck, advisor_csrf)

    c_a1 = client.post(
        f"/api/projects/{PROJECT_A1_ID}/report/comments",
        headers=advisor_h,
        json={"sectionId": "sec-design", "body": "主项目批注记录。"},
    ).json()

    # Attempting to resolve Project A1's comment via sibling Project A2 (same team!) or Project B1 -> 404
    for wrong_proj in (PROJECT_A2_ID, PROJECT_B1_ID):
        idor_resp = client.post(
            f"/api/projects/{wrong_proj}/report/comments/{c_a1['id']}/resolve",
            headers=advisor_h,
            json={},
        )
        _assert_clean_chinese_error(idor_resp, 404, "not_found")

    # Non-existent UUID on same project -> 404
    missing_resp = client.post(
        f"/api/projects/{PROJECT_A1_ID}/report/comments/{uuid4()}/resolve",
        headers=advisor_h,
        json={},
    )
    _assert_clean_chinese_error(missing_resp, 404, "not_found")

    # Bad CSRF & untrusted Origin on comment POST -> 403
    for bad_h in (
        _headers(advisor_ck, "wrong-csrf-token"),
        _headers(advisor_ck, advisor_csrf, origin="https://malicious.example.org"),
    ):
        csrf_resp = client.post(
            f"/api/projects/{PROJECT_A1_ID}/report/comments",
            headers=bad_h,
            json={"sectionId": "sec-design", "body": "跨域伪造批注。"},
        )
        _assert_clean_chinese_error(csrf_resp, 403)


@pytest.mark.parametrize(
    ("mode", "payload_or_query", "content_type", "expected_status"),
    [
        ("create", {"sectionId": "   ", "body": "有效批注正文。"}, "application/json", 422),
        ("create", {"sectionId": "sec\nbreak", "body": "有效批注正文。"}, "application/json", 422),
        ("create", {"sectionId": "s" * 81, "body": "有效批注正文。"}, "application/json", 422),
        ("create", {"sectionId": "sec-design", "body": "   "}, "application/json", 422),
        ("create", {"sectionId": "sec-design", "body": "评" * 2001}, "application/json", 422),
        ("create", {"sectionId": "sec-design", "body": "含控制字符\x7f内容"}, "application/json", 422),
        ("list_query", "?includeResolved=maybe", "application/json", 422),
        ("resolve_json", {"resolved": "yes"}, "application/json", 422),
        ("resolve_raw", b"plain-text-body", "text/plain", 415),
    ],
)
def test_invalid_comment_inputs_and_media_types_rejected_cleanly(
    collab_env,
    mode: str,
    payload_or_query: Any,
    content_type: str,
    expected_status: int,
):
    client: TestClient = collab_env["client"]
    advisor_h = _headers(*collab_env["creds"]["advisor"])
    base_url = f"/api/projects/{PROJECT_A1_ID}/report/comments"

    seed = client.post(
        base_url,
        headers=advisor_h,
        json={"sectionId": "sec-design", "body": "基准批注。"},
    ).json()

    if mode == "create":
        resp = client.post(base_url, headers=advisor_h, json=payload_or_query)
    elif mode == "list_query":
        resp = client.get(f"{base_url}{payload_or_query}", headers=advisor_h)
    elif mode == "resolve_json":
        resp = client.post(f"{base_url}/{seed['id']}/resolve", headers=advisor_h, json=payload_or_query)
    else:
        resp = client.post(
            f"{base_url}/{seed['id']}/resolve",
            headers={**advisor_h, "Content-Type": content_type},
            content=payload_or_query,
        )
    _assert_clean_chinese_error(resp, expected_status)


def test_project_comment_ceiling_500_enforced_cleanly(collab_env):
    client: TestClient = collab_env["client"]
    engine = collab_env["engine"]
    advisor_h = _headers(*collab_env["creds"]["advisor"])
    ts = now()

    with engine.begin() as conn:
        conn.execute(
            SectionComment.__table__.insert(),
            [
                {
                    "id": str(uuid4()),
                    "project_id": PROJECT_A1_ID,
                    "user_id": ADVISOR_ID,
                    "section_id": "sec-design",
                    "body": f"批量历史审阅意见第 {idx + 1} 条。",
                    "resolved": False,
                    "created_at": ts,
                }
                for idx in range(domain_reports_mod.MAX_PROJECT_COMMENTS)
            ],
        )

    over_limit = client.post(
        f"/api/projects/{PROJECT_A1_ID}/report/comments",
        headers=advisor_h,
        json={"sectionId": "sec-design", "body": "超出上限的第 501 条审阅意见。"},
    )
    _assert_clean_chinese_error(over_limit, 409, "comment_limit")


# ===========================================================================
# 7. Live Cross-Stack Interop with `cloud-project-claim.ts` (1 Case)
# ===========================================================================


def test_live_cross_stack_cloud_project_claim_executes_section_cas_merge_against_fastapi(collab_env):
    node_bin = shutil.which("node")
    assert node_bin is not None, "Expected node binary in workspace environment"

    client: TestClient = collab_env["client"]
    owner_h = _headers(*collab_env["creds"]["owner"])
    editor_a_h = _headers(*collab_env["creds"]["editor_a"])
    base_url = f"/api/projects/{PROJECT_A1_ID}/report"

    # 1. Seed base revision=1 in FastAPI
    base_doc = _base_report_content()
    assert client.post(
        f"{base_url}/versions",
        headers=owner_h,
        json={"content": base_doc, "expectedRevision": 0, "idempotencyKey": str(uuid4())},
    ).status_code == 201

    # 2. Teammate Editor A concurrently advances cloud project to revision=2 by editing `sec-design`
    cloud_v2 = deepcopy(base_doc)
    cloud_v2["report"][1]["body"] = "云端队友甲在升舱前已先行提交第二章抽样设计终稿。"
    assert client.post(
        f"{base_url}/versions",
        headers=editor_a_h,
        json={"content": cloud_v2, "expectedRevision": 1, "idempotencyKey": str(uuid4())},
    ).status_code == 201

    # 3. Guest draft prepared in browser based on expectedReportRevision=1 edits `sec-action` via cloud-project-claim.ts
    guest_report = deepcopy(base_doc)
    guest_report["report"][3]["body"] = "本地访客草稿升舱提交第六章社区助餐试点落地方案。"

    js_probe = """
import { claimGuestDraftIntoCloudProject } from './apps/frontend/lib/agent/cloud-project-claim.ts';
const input = JSON.parse(await new Promise(resolve => {
  let d = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', c => d += c);
  process.stdin.on('end', () => resolve(d));
}));
const captured = [];
const result = await claimGuestDraftIntoCloudProject({
  projectId: input.projectId,
  expectedReportRevision: 1,
  report: input.guestReport,
  mutate: async (path, body, method) => {
    captured.push({ path, body, method });
    return input.simulatedServerReceipt;
  },
});
process.stdout.write(JSON.stringify({ captured, result }));
"""
    # First ask Node what exact request envelope `claimGuestDraftIntoCloudProject` emits, then execute it on live FastAPI,
    # then feed FastAPI's real HTTP 201 receipt back through `claimGuestDraftIntoCloudProject`!
    probe_first = subprocess.run(
        [node_bin, "--experimental-strip-types", "--input-type=module", "-e", js_probe],
        cwd=str(REPO_ROOT),
        input=json.dumps(
            {
                "projectId": PROJECT_A1_ID,
                "guestReport": guest_report,
                "simulatedServerReceipt": {"revision": 3, "mergedSectionIds": ["sec-design", "sec-action"]},
            }
        ),
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=30,
        check=True,
    )
    emitted = json.loads(probe_first.stdout)["captured"]
    assert len(emitted) == 1
    req_spec = emitted[0]
    assert req_spec["path"] == f"/api/projects/{PROJECT_A1_ID}/report/versions"
    assert req_spec["method"] == "POST"
    assert req_spec["body"]["allowSectionMerge"] is True
    assert req_spec["body"]["expectedRevision"] == 1

    live_resp = client.post(req_spec["path"], headers=owner_h, json=req_spec["body"])
    assert live_resp.status_code == 201, live_resp.text
    live_receipt = live_resp.json()
    assert live_receipt["revision"] == 3
    assert live_receipt["mergedSectionIds"] == ["sec-design", "sec-action"]

    probe_verified = subprocess.run(
        [node_bin, "--experimental-strip-types", "--input-type=module", "-e", js_probe],
        cwd=str(REPO_ROOT),
        input=json.dumps(
            {
                "projectId": PROJECT_A1_ID,
                "guestReport": guest_report,
                "simulatedServerReceipt": live_receipt,
            }
        ),
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=30,
        check=True,
    )
    claim_out = json.loads(probe_verified.stdout)["result"]
    assert claim_out["ok"] is True
    assert claim_out["status"] == "claimed"
    assert claim_out["reportSaved"] is True
    assert claim_out["reportRevision"] == 3
    assert claim_out["mergedSectionIds"] == ["sec-design", "sec-action"]
    assert "无冲突合并 2 节" in claim_out["message"]


def test_comments_preserve_strict_insertion_order_under_frozen_same_millisecond_clock(
    collab_env, monkeypatch: pytest.MonkeyPatch
):
    """Regression guard: frozen clock tick (identical now()) + adversarial UUIDv4 order never flips comment order."""
    from datetime import datetime, timezone
    import application.services.reports as reports_svc_mod

    frozen_tick = datetime(2026, 12, 2, 11, 0, 0, 500000, tzinfo=timezone.utc)
    monkeypatch.setattr(reports_svc_mod, "now", lambda: frozen_tick)
    # Feed descending UUIDs ('ffff...', 'eeee...', ..., 'aaaa...') that would reverse if sorted by id.asc()!
    descending_uuids = iter(
        [
            "ffffffff-1111-4111-8111-111111111111",
            "eeeeeeee-1111-4111-8111-111111111111",
            "dddddddd-1111-4111-8111-111111111111",
            "cccccccc-1111-4111-8111-111111111111",
            "bbbbbbbb-1111-4111-8111-111111111111",
        ]
    )
    monkeypatch.setattr(reports_svc_mod, "new_id", lambda: next(descending_uuids))

    client: TestClient = collab_env["client"]
    advisor_h = _headers(*collab_env["creds"]["advisor"])
    viewer_h = _headers(*collab_env["creds"]["viewer"])
    base_url = f"/api/projects/{PROJECT_A1_ID}/report/comments"

    created_ids: list[str] = []
    for idx in range(5):
        resp = client.post(
            base_url,
            headers=advisor_h,
            json={"sectionId": "sec-design", "body": f"同毫秒时钟批注顺序校验第{idx + 1}条。"},
        )
        assert resp.status_code == 201
        created_ids.append(resp.json()["id"])

    listed = client.get(base_url, headers=viewer_h)
    assert listed.status_code == 200
    assert [c["id"] for c in listed.json()["comments"]] == created_ids
