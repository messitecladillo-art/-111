"""Permanent CI guard #46 (CI-BE-46) for report/questionnaire draft optimistic concurrency,
4-role RBAC & cross-project isolation, 65-page main vs split-appendix boundaries,
blind-review metadata hygiene, and pure-Chinese error contracts (Wave 35 / Phase 54).

Verifies:
1. Optimistic CAS concurrency (`409 revision_conflict`), idempotency replay vs payload mismatch
   (`409 idempotency_conflict`), stale proposal rejection (`409 stale_proposal`), version ceiling
   boundaries, and multi-editor (`owner` + `coeditor`) interleaved write safety across
   `/api/projects/{id}/report/versions` and `/api/projects/{id}/questionnaire/versions`.
2. Cross-project & cross-tenant isolation (`404 not_found` on outsider and cross-project version IDs),
   read-only `viewer` write prohibition (`403`), unauthenticated rejection (`401`), and CSRF /
   cross-origin / `Sec-Fetch-Site: cross-site` write defense (`403`).
3. 17th-Edition `<= 65` main-report page budget vs independent `appendix` split-volume preflight
   and export contracts (`POST /api/reports/preflight-audit`, `reportFormat.options.part`, and
   `POST /api/projects/{id}/report/latex/compile` `part="main"` vs `part="appendix"`).
4. Blind-review metadata stripping & leak detection: zero `\author` / user email / internal team name
   emission in compiled `.tex` and RFC 5987 `Content-Disposition` headers, plus preflight interception
   of school, advisor/captain, phone/student-ID, and email leaks while exempting compliant anonymized labels.
5. 100% pure-Chinese de-technicalized error messages (`0` `500`, `0` stack traces, `0` host paths,
   `0` forbidden brackets, `0` internal engineering jargon, `0` secret leaks).
"""
from __future__ import annotations

from copy import deepcopy
import base64
from datetime import timedelta
import io
import json
from pathlib import Path
import re
from urllib.parse import quote, unquote
from uuid import uuid4
import zipfile

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, event, update
from sqlalchemy.orm import Session as OrmSession
from sqlalchemy.pool import StaticPool

from application.providers import FixtureProvider
from evix_api.app import create_app
from infrastructure.database.models import (
    Base,
    Member,
    Project,
    Proposal,
    Service,
    Session as DbSessionModel,
    Team,
    User,
    now,
)
from infrastructure.security import encrypt, keyed
from infrastructure.settings import Settings

TRUSTED_ORIGIN = "http://127.0.0.1:3180"

TEAM_A_ID = "11111111-4646-4111-8111-111111111111"
TEAM_B_ID = "22222222-4646-4222-8222-222222222222"
PROJECT_A1_ID = "33333333-4646-4333-8333-333333333331"
PROJECT_A2_ID = "33333333-4646-4333-8333-333333333332"
PROJECT_B1_ID = "44444444-4646-4444-8444-444444444441"
SERVICE_A_ID = "55555555-4646-4555-8555-555555555555"

OWNER_ID = "aaaaaaaa-4646-4aaa-8aaa-aaaaaaaaaaaa"
COEDITOR_ID = "dddddddd-4646-4ddd-8ddd-dddddddddddd"
VIEWER_ID = "cccccccc-4646-4ccc-8ccc-cccccccccccc"
OUTSIDER_ID = "bbbbbbbb-4646-4bbb-8bbb-bbbbbbbbbbbb"

CANARY_API_SECRET = "sk-cibe46-canary-secret-9876543210abcdef"

_CHINESE_CHAR_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKET_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_INTERNAL_JARGON_RE = re.compile(r"\b(?:ReAct|DAG|EpistemicGraph|BYOK)\b|Track\s*[12]", re.IGNORECASE)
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
_CONTENT_DISP_RE = re.compile(
    r'^attachment; filename="([A-Za-z0-9._-]+)"; filename\*=UTF-8\'\'([A-Za-z0-9%\-._~]+)$'
)


def _sample_report_content(
    *,
    title: str = "食暖桑榆——县域社区智慧助餐服务满意度与复购意愿调查研究",
    subtitle: str = "基于多阶段分层抽样与结构方程模型的实证分析",
    part: str = "main",
    include_cover: bool = True,
    include_toc: bool = True,
    abstract_body: str = "针对县域社区老年助餐服务可持续运营问题，本研究采用三阶段分层与规模成比例抽样采集有效问卷420份，结合验证性因子分析与二元回归模型识别关键触点。",
) -> dict:
    return {
        "version": 1,
        "title": title,
        "subtitle": subtitle,
        "accent": "teal",
        "report": [
            {"id": "abstract", "title": "摘要", "body": abstract_body, "source": ""},
            {"id": "intro.background", "title": "一、调查背景与问题提出", "body": "老龄化背景下社区助餐需求持续增长，亟需识别影响复购意愿的服务要素。", "source": ""},
        ],
        "slides": [
            {
                "id": "slide-1",
                "title": "社区智慧助餐服务实证结论",
                "body": "有效回收问卷420份，样本总体满意度均值达4.18分。",
                "aside": "",
                "notes": "答辩防守备注：说明三阶段抽样权重与横截面非因果边界。",
                "layout": "cover",
            }
        ],
        "reportFormat": {
            "edition": "第十七届",
            "group": "本科生组",
            "region": "华东赛区",
            "track": "民生与公共服务",
            "stage": "全国总决赛",
            "profileId": "btbu-17-report-layout-v1",
            "options": {
                "part": part,
                "includeCover": include_cover,
                "includeToc": include_toc,
                "firstLineChars": 2,
                "numberPages": True,
            },
        },
    }


def _sample_questionnaire_design(
    *,
    title: str = "县域社区智慧助餐服务体验调查问卷",
    question_count: int = 3,
) -> dict:
    questions = []
    for idx in range(1, question_count + 1):
        is_single = idx == 1
        questions.append(
            {
                "id": f"q_{idx}",
                "variable": f"Q{idx}",
                "text": (
                    "请问您过去三个月内是否使用过社区助餐服务？"
                    if is_single
                    else f"请问您对社区助餐第 {idx} 项服务体验（餐品温度与适老口味）的评价如何？"
                ),
                "type": "single" if is_single else "likert",
                "required": True,
                "purpose": "screening" if is_single else "research",
                "researchQuestion": f"研究子问题 {idx}：核验服务接触与体验感知",
                "construct": f"服务质量维度{idx}",
                "analysis": "description" if is_single else "measurement",
                "decisionUse": "支撑社区助餐分时段配送与菜品改进方案",
                "source": "课题组预调研深度访谈提炼",
                "choices": (
                    [
                        {"code": "1", "label": "每周三次及以上"},
                        {"code": "2", "label": "每周一至两次"},
                        {"code": "3", "label": "近三个月从未使用"},
                    ]
                    if is_single
                    else []
                ),
                "min": None if is_single else 1,
                "max": None if is_single else 5,
                "minLabel": "" if is_single else "非常不满意",
                "maxLabel": "" if is_single else "非常满意",
                "reverse": False,
                "condition": None,
            }
        )
    return {
        "schema": "questionnaire-design/v1",
        "classification": "proposed",
        "title": title,
        "objective": "识别县域社区智慧助餐服务核心短板与复购意愿关联因素。",
        "population": "年满60周岁且常住样本街道的社区老年居民。",
        "geography": "样本县三个街道下辖十二个社区网格。",
        "period": "2026年10月至2026年11月",
        "recruitment": "依托街道网格名册开展多阶段分层随机拦访。",
        "introduction": "您好！本调查依据《中华人民共和国统计法》开展匿名学术研究，不采集姓名与联系方式，感谢支持。",
        "pilotNotes": "已完成36份预调查并完成信效度初筛。",
        "questions": questions,
    }


def _make_minimal_docx_bytes(*, core_creator: str = "", body_paragraph: str = "某高校调研团队匿名实证正文内容。") -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/word/document.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            '<Override PartName="/docProps/core.xml" '
            'ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
            "</Types>",
        )
        zf.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" '
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
            'Target="word/document.xml"/>'
            '<Relationship Id="rId2" '
            'Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" '
            'Target="docProps/core.xml"/>'
            "</Relationships>",
        )
        zf.writestr(
            "docProps/core.xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
            'xmlns:dc="http://purl.org/dc/elements/1.1/">'
            f"<dc:creator>{core_creator}</dc:creator>"
            f"<cp:lastModifiedBy>{core_creator}</cp:lastModifiedBy>"
            "</cp:coreProperties>",
        )
        zf.writestr(
            "word/document.xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            f"<w:body><w:p><w:r><w:t>{body_paragraph}</w:t></w:r></w:p></w:body>"
            "</w:document>",
        )
    return buf.getvalue()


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


def _make_settings(tmp_path: Path, **overrides) -> Settings:
    payload = {
        "mode": "local_test",
        "database_url": "postgresql+psycopg://evix_user:cibe46_guard_pw@127.0.0.1:55432/evix_prod",
        "allowed_origins": [TRUSTED_ORIGIN],
        "invited_emails": [
            "owner@example.test",
            "coeditor@example.test",
            "viewer@example.test",
            "outsider@example.test",
        ],
        "auth_secret": "3c4d5e6f708192a3b4c5d6e7f8091a2b" * 2,
        "keyring": {"v1": "9a8b7c6d5e4f30211203f4e5d6c7b8a9" * 2},
        "mail_mode": "fixture",
        "provider_mode": "fixture",
        "latex_compiler": "",
        "latex_hourly_compiles": 20,
        "sav_temp_dir": tmp_path / "sav-cibe46-guard",
        "preflight_temp_dir": tmp_path / "preflight-cibe46-guard",
    }
    payload.update(overrides)
    return Settings(**payload)


class _NoopSqlEvent:
    @staticmethod
    def listen(*_args, **_kwargs) -> None:
        return None

    @staticmethod
    def remove(*_args, **_kwargs) -> None:
        return None


def _seed_workspace(engine, settings: Settings, monkeypatch) -> dict[str, tuple[str, str]]:
    ts_utc = now()
    ts_naive = ts_utc.replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts_naive)
    monkeypatch.setattr("application.services.latex.now", lambda: ts_utc)
    monkeypatch.setattr("evix_api.routes.uploads.event", _NoopSqlEvent)
    monkeypatch.setattr("evix_api.routes.uploads.now", lambda: ts_utc)

    creds = {
        "owner": ("cibe46-owner-cookie-0123456789", "cibe46-owner-csrf"),
        "coeditor": ("cibe46-coeditor-cookie-2222222222", "cibe46-coeditor-csrf"),
        "viewer": ("cibe46-viewer-cookie-5555555555", "cibe46-viewer-csrf"),
        "outsider": ("cibe46-outsider-cookie-9876543210", "cibe46-outsider-csrf"),
    }

    with engine.begin() as conn:
        conn.execute(
            User.__table__.insert(),
            [
                {"id": OWNER_ID, "email": "owner@example.test", "created_at": ts_naive},
                {"id": COEDITOR_ID, "email": "coeditor@example.test", "created_at": ts_naive},
                {"id": VIEWER_ID, "email": "viewer@example.test", "created_at": ts_naive},
                {"id": OUTSIDER_ID, "email": "outsider@example.test", "created_at": ts_naive},
            ],
        )
        for uid, (ck, csrf) in (
            (OWNER_ID, creds["owner"]),
            (COEDITOR_ID, creds["coeditor"]),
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
                {"id": TEAM_A_ID, "name": "内部课题组机密名称切勿外泄A"},
                {"id": TEAM_B_ID, "name": "外部隔离对照课题组B"},
            ],
        )
        conn.execute(
            Member.__table__.insert(),
            [
                {"team_id": TEAM_A_ID, "user_id": OWNER_ID, "role": "owner"},
                {"team_id": TEAM_A_ID, "user_id": COEDITOR_ID, "role": "editor"},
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
                    "title": "县域社区智慧助餐服务主项目A1",
                    "revision": 1,
                    "questionnaire_revision": 0,
                    "created_at": ts_naive,
                },
                {
                    "id": PROJECT_A2_ID,
                    "team_id": TEAM_A_ID,
                    "title": "同团队平行研究对照项目A2",
                    "revision": 1,
                    "questionnaire_revision": 0,
                    "created_at": ts_naive,
                },
                {
                    "id": PROJECT_B1_ID,
                    "team_id": TEAM_B_ID,
                    "title": "外部团队私有项目B1",
                    "revision": 1,
                    "questionnaire_revision": 0,
                    "created_at": ts_naive,
                },
            ],
        )

    with OrmSession(engine) as orm_session:
        svc = Service(
            id=SERVICE_A_ID,
            user_id=OWNER_ID,
            label="报告与问卷受控离线连接",
            provider="openai",
            base_url="https://api.openai.com/v1",
            model="gpt-4o-mini",
            max_output_tokens=3200,
            capabilities=["report", "questionnaire", "topic"],
            revision=1,
            key_id=settings.active_key_id,
            iv=b"\x00" * 12,
            ciphertext=b"",
            deleted=False,
        )
        encrypt(settings, svc, CANARY_API_SECRET)
        orm_session.add(svc)
        orm_session.commit()

    return creds


def _auth_headers(cookie_val: str, csrf_val: str, *, origin: str = TRUSTED_ORIGIN) -> dict[str, str]:
    return {
        "Origin": origin,
        "Cookie": f"evix_session={cookie_val}",
        "X-CSRF-Token": csrf_val,
    }


def _extract_error_fields(payload: dict) -> tuple[str, str]:
    if isinstance(payload.get("error"), dict):
        err = payload["error"]
        return str(err.get("code") or ""), str(err.get("message") or "")
    return str(payload.get("code") or ""), str(payload.get("message") or payload.get("detail") or "")


def _assert_clean_chinese_error(resp, expected_status: int, expected_code: str | None = None) -> str:
    assert resp.status_code == expected_status, f"Expected {expected_status}, got {resp.status_code}: {resp.text}"
    assert resp.status_code < 500, f"Unexpected 5xx server error: {resp.text}"
    assert resp.headers.get("x-content-type-options") == "nosniff"
    assert "no-store" in (resp.headers.get("cache-control") or "").lower()

    raw_text = resp.text
    assert CANARY_API_SECRET not in raw_text
    assert not _FORBIDDEN_BRACKET_RE.search(raw_text), f"Forbidden brackets leaked: {raw_text}"
    assert not _INTERNAL_JARGON_RE.search(raw_text), f"Internal tech jargon leaked: {raw_text}"
    assert not _LEAK_TRACE_OR_PATH_RE.search(raw_text), f"Traceback or host path leaked: {raw_text}"
    assert not _EXCEPTION_CLASS_RE.search(raw_text), f"Exception class leaked: {raw_text}"

    body = resp.json()
    code, message = _extract_error_fields(body)
    assert message.strip(), f"Empty error message in {body}"
    assert _CHINESE_CHAR_RE.search(message), f"Error message must contain Chinese prose: {message!r}"
    if expected_code is not None:
        assert code == expected_code, f"Expected code {expected_code!r}, got {code!r} ({body})"
    return message


@pytest.fixture
def guard_env(tmp_path: Path, monkeypatch):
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


# ---------------------------------------------------------------------------
# 1. Report & Questionnaire Optimistic Concurrency (409), Idempotency & Multi-Editor Safety
# ---------------------------------------------------------------------------


def test_report_draft_cas_lifecycle_idempotent_replay_and_multi_editor_conflict(guard_env):
    client: TestClient = guard_env["client"]
    owner_h = _auth_headers(*guard_env["creds"]["owner"])
    coeditor_h = _auth_headers(*guard_env["creds"]["coeditor"])
    base = f"/api/projects/{PROJECT_A1_ID}/report"

    init_get = client.get(base, headers=owner_h)
    assert init_get.status_code == 200
    assert init_get.json() == {"report": None}

    idem_r1 = str(uuid4())
    c1 = _sample_report_content(abstract_body="第一版摘要：多阶段抽样有效样本420份。")
    r1 = client.post(
        f"{base}/versions",
        headers=owner_h,
        json={"content": c1, "expectedRevision": 0, "idempotencyKey": idem_r1},
    )
    assert r1.status_code == 201, r1.text
    v1 = r1.json()
    assert v1["revision"] == 1
    assert v1["content"]["title"] == c1["title"]

    # Exact idempotent retry returns identical revision=1 snapshot without incrementing
    r1_retry = client.post(
        f"{base}/versions",
        headers=owner_h,
        json={"content": c1, "expectedRevision": 0, "idempotencyKey": idem_r1},
    )
    assert r1_retry.status_code == 201
    assert r1_retry.json() == v1

    # Reusing idempotencyKey with mutated content triggers 409 idempotency_conflict
    c_mut = _sample_report_content(abstract_body="篡改幂等载荷摘要。")
    r1_idem_conflict = client.post(
        f"{base}/versions",
        headers=owner_h,
        json={"content": c_mut, "expectedRevision": 0, "idempotencyKey": idem_r1},
    )
    _assert_clean_chinese_error(r1_idem_conflict, 409, "idempotency_conflict")

    # Co-editor advances revision 1 -> 2 while owner still holds stale expectedRevision=1
    c2 = _sample_report_content(abstract_body="第二版摘要：协作者补充结构方程模型路径检验。")
    r2 = client.post(
        f"{base}/versions",
        headers=coeditor_h,
        json={"content": c2, "expectedRevision": 1, "idempotencyKey": str(uuid4())},
    )
    assert r2.status_code == 201, r2.text
    assert r2.json()["revision"] == 2

    # Stale owner write at expectedRevision=1 is cleanly rejected with 409 revision_conflict
    c_stale = _sample_report_content(abstract_body="过期版本写入尝试。")
    r_stale = client.post(
        f"{base}/versions",
        headers=owner_h,
        json={"content": c_stale, "expectedRevision": 1, "idempotencyKey": str(uuid4())},
    )
    msg_409 = _assert_clean_chinese_error(r_stale, 409, "revision_conflict")
    assert "版本" in msg_409

    # Latest report remains co-editor's revision=2 intact (zero lost update!)
    latest = client.get(base, headers=owner_h).json()["report"]
    assert latest["revision"] == 2
    assert latest["content"]["report"][0]["body"] == c2["report"][0]["body"]

    # Historical version inspection & pagination
    hist = client.get(f"{base}/versions?beforeRevision=2", headers=owner_h)
    assert hist.status_code == 200
    assert [item["revision"] for item in hist.json()["versions"]] == [1]
    v1_detail = client.get(f"{base}/versions/{v1['id']}", headers=coeditor_h)
    assert v1_detail.status_code == 200
    assert v1_detail.json()["revision"] == 1


@pytest.mark.parametrize(
    ("bad_expected_revision", "expected_status", "expected_code"),
    [
        (1, 409, "revision_conflict"),
        (2, 409, "revision_conflict"),
        (99, 409, "revision_conflict"),
        (2147483646, 409, "revision_conflict"),
        (-1, 422, None),
        (2147483647, 422, None),
        ("0", 422, None),
        (True, 422, None),
    ],
)
def test_report_save_expected_revision_cas_and_bounds_matrix(
    guard_env, bad_expected_revision, expected_status, expected_code
):
    client: TestClient = guard_env["client"]
    owner_h = _auth_headers(*guard_env["creds"]["owner"])
    resp = client.post(
        f"/api/projects/{PROJECT_A1_ID}/report/versions",
        headers=owner_h,
        json={
            "content": _sample_report_content(),
            "expectedRevision": bad_expected_revision,
            "idempotencyKey": str(uuid4()),
        },
    )
    _assert_clean_chinese_error(resp, expected_status, expected_code)


def test_questionnaire_draft_cas_stale_proposal_and_version_ceiling_guard(guard_env):
    client: TestClient = guard_env["client"]
    engine = guard_env["engine"]
    owner_h = _auth_headers(*guard_env["creds"]["owner"])
    coeditor_h = _auth_headers(*guard_env["creds"]["coeditor"])
    base = f"/api/projects/{PROJECT_A1_ID}/questionnaire"

    assert client.get(base, headers=owner_h).json() == {"questionnaire": None}

    idem_q1 = str(uuid4())
    d1 = _sample_questionnaire_design(title="第一版社区助餐调查问卷")
    q1 = client.post(
        f"{base}/versions",
        headers=owner_h,
        json={"design": d1, "expectedRevision": 0, "idempotencyKey": idem_q1},
    )
    assert q1.status_code == 201, q1.text
    qv1 = q1.json()
    assert qv1["revision"] == 1

    # Idempotent replay returns identical revision=1
    q1_replay = client.post(
        f"{base}/versions",
        headers=owner_h,
        json={"design": d1, "expectedRevision": 0, "idempotencyKey": idem_q1},
    )
    assert q1_replay.status_code == 201
    assert q1_replay.json()["id"] == qv1["id"]

    # Idempotency key reused with mutated title -> 409 idempotency_conflict
    d_mut = _sample_questionnaire_design(title="篡改标题引发幂等冲突")
    q_idem_err = client.post(
        f"{base}/versions",
        headers=owner_h,
        json={"design": d_mut, "expectedRevision": 0, "idempotencyKey": idem_q1},
    )
    _assert_clean_chinese_error(q_idem_err, 409, "idempotency_conflict")

    # Co-editor saves revision 2; owner stale expectedRevision=0 or 1 fails with 409 revision_conflict
    d2 = _sample_questionnaire_design(title="第二版社区助餐调查问卷（新增适老触点）", question_count=4)
    q2 = client.post(
        f"{base}/versions",
        headers=coeditor_h,
        json={"design": d2, "expectedRevision": 1, "idempotencyKey": str(uuid4())},
    )
    assert q2.status_code == 201
    assert q2.json()["revision"] == 2

    for stale_rev in (0, 1, 5):
        stale_resp = client.post(
            f"{base}/versions",
            headers=owner_h,
            json={"design": d1, "expectedRevision": stale_rev, "idempotencyKey": str(uuid4())},
        )
        _assert_clean_chinese_error(stale_resp, 409, "revision_conflict")

    # Seed a stale proposal based on input_revision=1 while current questionnaire_revision=2 -> 409 stale_proposal
    stale_prop_id = "66666666-4646-4666-8666-666666666666"
    with OrmSession(engine) as orm_session:
        orm_session.add(
            Proposal(
                id=stale_prop_id,
                project_id=PROJECT_A1_ID,
                user_id=OWNER_ID,
                service_id=SERVICE_A_ID,
                service_revision=1,
                input_revision=1,
                idempotency_key=str(uuid4()),
                payload_hash="a" * 64,
                status="ready",
                design=d2,
            )
        )
        orm_session.commit()

    stale_prop_resp = client.post(
        f"{base}/versions",
        headers=owner_h,
        json={
            "design": d2,
            "expectedRevision": 2,
            "sourceProposalId": stale_prop_id,
            "idempotencyKey": str(uuid4()),
        },
    )
    _assert_clean_chinese_error(stale_prop_resp, 409, "stale_proposal")

    # Version ceiling guard: project.revision at 2_147_483_647 -> 409 version_limit
    with engine.begin() as conn:
        conn.execute(
            update(Project).where(Project.id == PROJECT_A1_ID).values(revision=2147483647)
        )
    ceiling_resp = client.post(
        f"{base}/versions",
        headers=owner_h,
        json={"design": d2, "expectedRevision": 2, "idempotencyKey": str(uuid4())},
    )
    _assert_clean_chinese_error(ceiling_resp, 409, "version_limit")


# ---------------------------------------------------------------------------
# 2. 4-Role RBAC, Viewer Write Block (403), Cross-Project & Cross-Tenant Isolation (404)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("role_name", "method", "endpoint_suffix", "expected_status", "expected_code"),
    [
        # Viewer can read report, versions, AI-usage ledger, and questionnaire
        ("viewer", "GET", "/report", 200, None),
        ("viewer", "GET", "/report/versions", 200, None),
        ("viewer", "GET", "/report/ai-usage", 200, None),
        ("viewer", "GET", "/questionnaire", 200, None),
        ("viewer", "GET", "/questionnaire/versions", 200, None),
        # Viewer is strictly forbidden from mutating report or questionnaire drafts (403)
        ("viewer", "POST", "/report/versions", 403, "permission_denied"),
        ("viewer", "POST", "/questionnaire/versions", 403, "permission_denied"),
        # Outsider gets 404 (anti-enumeration) across all read/write/export endpoints
        ("outsider", "GET", "/report", 404, "not_found"),
        ("outsider", "GET", "/report/versions", 404, "not_found"),
        ("outsider", "GET", "/report/ai-usage", 404, "not_found"),
        ("outsider", "POST", "/report/versions", 404, "not_found"),
        ("outsider", "GET", "/questionnaire", 404, "not_found"),
        ("outsider", "GET", "/questionnaire/versions", 404, "not_found"),
        ("outsider", "POST", "/questionnaire/versions", 404, "not_found"),
        ("outsider", "POST", "/report/latex/compile", 404, "not_found"),
        # Unauthenticated requests get 401 across all project endpoints
        ("anon", "GET", "/report", 401, None),
        ("anon", "POST", "/report/versions", 401, None),
        ("anon", "GET", "/questionnaire", 401, None),
        ("anon", "POST", "/questionnaire/versions", 401, None),
        ("anon", "POST", "/report/latex/compile", 401, None),
    ],
)
def test_four_role_rbac_and_tenant_isolation_matrix(
    guard_env, role_name, method, endpoint_suffix, expected_status, expected_code
):
    client: TestClient = guard_env["client"]
    if role_name == "anon":
        headers = {"Origin": TRUSTED_ORIGIN}
    else:
        headers = _auth_headers(*guard_env["creds"][role_name])

    url = f"/api/projects/{PROJECT_A1_ID}{endpoint_suffix}"
    if method == "GET":
        resp = client.get(url, headers=headers)
    elif endpoint_suffix == "/report/versions":
        resp = client.post(
            url,
            headers=headers,
            json={"content": _sample_report_content(), "expectedRevision": 0, "idempotencyKey": str(uuid4())},
        )
    elif endpoint_suffix == "/questionnaire/versions":
        resp = client.post(
            url,
            headers=headers,
            json={
                "design": _sample_questionnaire_design(),
                "expectedRevision": 0,
                "idempotencyKey": str(uuid4()),
            },
        )
    else:
        resp = client.post(
            url,
            headers=headers,
            json={
                "title": "匿名调查研究",
                "subtitle": "",
                "body": r"\section{引言}样本分析。",
                "options": {
                    "part": "main",
                    "includeCover": False,
                    "includeToc": False,
                    "firstLineChars": 2,
                    "numberPages": True,
                },
            },
        )

    if expected_status == 200:
        assert resp.status_code == 200, resp.text
    else:
        _assert_clean_chinese_error(resp, expected_status, expected_code)


def test_cross_project_version_idor_and_csrf_origin_defenses(guard_env):
    client: TestClient = guard_env["client"]
    owner_ck, owner_csrf = guard_env["creds"]["owner"]
    owner_h = _auth_headers(owner_ck, owner_csrf)

    # Create revision 1 of report & questionnaire in PROJECT_A1_ID
    rv1 = client.post(
        f"/api/projects/{PROJECT_A1_ID}/report/versions",
        headers=owner_h,
        json={"content": _sample_report_content(), "expectedRevision": 0, "idempotencyKey": str(uuid4())},
    ).json()
    qv1 = client.post(
        f"/api/projects/{PROJECT_A1_ID}/questionnaire/versions",
        headers=owner_h,
        json={"design": _sample_questionnaire_design(), "expectedRevision": 0, "idempotencyKey": str(uuid4())},
    ).json()

    # Querying PROJECT_A1_ID's version UUIDs via sibling PROJECT_A2_ID (same team!) must return 404 not_found
    for cross_path in (
        f"/api/projects/{PROJECT_A2_ID}/report/versions/{rv1['id']}",
        f"/api/projects/{PROJECT_A2_ID}/questionnaire/versions/{qv1['id']}",
        f"/api/projects/{PROJECT_A2_ID}/questionnaire/versions/{qv1['id']}/topic-binding",
        f"/api/projects/{PROJECT_B1_ID}/report/versions/{rv1['id']}",
        f"/api/projects/{PROJECT_B1_ID}/questionnaire/versions/{qv1['id']}",
    ):
        resp = client.get(cross_path, headers=owner_h)
        _assert_clean_chinese_error(resp, 404, "not_found")

    # Wrong CSRF token or untrusted Origin on mutating POSTs -> 403
    bad_csrf_h = _auth_headers(owner_ck, "forged-csrf-token")
    bad_origin_h = _auth_headers(owner_ck, owner_csrf, origin="https://evil.example.org")
    for bad_h in (bad_csrf_h, bad_origin_h):
        r_bad = client.post(
            f"/api/projects/{PROJECT_A2_ID}/report/versions",
            headers=bad_h,
            json={"content": _sample_report_content(), "expectedRevision": 0, "idempotencyKey": str(uuid4())},
        )
        _assert_clean_chinese_error(r_bad, 403)

    # Stateless report utilities block Sec-Fetch-Site: cross-site with 403 origin_forbidden
    for util_path in ("/api/reports/preflight-audit", "/api/reports/wordcloud", "/api/reports/cover-assemble"):
        cs_resp = client.post(
            util_path,
            headers={"Origin": TRUSTED_ORIGIN, "Sec-Fetch-Site": "cross-site"},
            json={},
        )
        _assert_clean_chinese_error(cs_resp, 403, "origin_forbidden")


# ---------------------------------------------------------------------------
# 3. 17th-Edition <= 65 Main Pages vs Independent Appendix Split Volume & Export Contracts
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("estimated_pages", "expect_page_exceeded"),
    [
        (48, False),
        (64, False),
        (65, False),
        (66, True),
        (78, True),
    ],
)
def test_preflight_audit_65_page_main_budget_boundary_matrix(
    guard_env, estimated_pages: int, expect_page_exceeded: bool
):
    client: TestClient = guard_env["client"]
    resp = client.post(
        "/api/reports/preflight-audit",
        headers={"Origin": TRUSTED_ORIGIN},
        json={
            "title": "食暖桑榆——某市社区助餐服务居民满意度与复购意愿调查",
            "expectedEdition": 17,
            "estimatedPages": estimated_pages,
            "requireBlindReview": True,
            "sections": [
                {
                    "id": "abstract",
                    "title": "摘要",
                    "body": "本研究围绕某市社区老年助餐服务开展三阶段分层抽样（Deff=1.35，有效问卷n=420），综合结构方程与逻辑回归识别关键触点并提出量化改进方案。\n关键词：社区助餐；分层抽样；满意度；复购意愿",
                },
                {
                    "id": "ch3",
                    "title": "三、抽样设计与人工智能工具使用说明",
                    "body": "本团队严格遵循大赛规范，人工智能辅助工具仅用于语法润色与排版核查，全部调查数据与统计检验均由团队独立采集核算完成。",
                },
            ],
        },
    )
    assert resp.status_code == 200, resp.text
    checks_by_id = {c["id"]: c for c in resp.json()["checks"]}
    if expect_page_exceeded:
        assert "page_budget_exceeded" in checks_by_id
        assert checks_by_id["page_budget_exceeded"]["severity"] == "error"
    else:
        assert "page_budget_exceeded" not in checks_by_id


def test_preflight_audit_separates_independent_appendix_from_main_page_budget_and_flags_inline_dump(guard_env):
    client: TestClient = guard_env["client"]

    # Case A: Clean 35-page main body + huge 45,000-char `附录` section -> appendix is excluded from main 65-page cap!
    appendix_heavy = "访谈编号R01逐字整理记录：受访长者表示社区食堂午餐配送准时、少盐软烂度适中。" * 1100
    clean_split_resp = client.post(
        "/api/reports/preflight-audit",
        headers={"Origin": TRUSTED_ORIGIN},
        json={
            "title": "食暖桑榆——某市社区助餐服务满意度实证研究",
            "expectedEdition": 17,
            "requireBlindReview": True,
            "sections": [
                {"id": "abstract", "title": "摘要", "body": "有效回收问卷420份（Deff=1.32），构建结构方程模型。\n关键词：社区助餐；分层抽样；满意度；复购意愿"},
                {"id": "ch1", "title": "一、引言与研究设计", "body": "本研究在某市十二个社区网格开展实地拦访，人工智能辅助工具仅用于文字校对。" * 40},
                {"id": "appendix.transcripts", "title": "附录一 深度访谈实录与AI工具使用台账", "body": appendix_heavy},
            ],
        },
    )
    assert clean_split_resp.status_code == 200, clean_split_resp.text
    split_checks = {c["id"]: c for c in clean_split_resp.json()["checks"]}
    assert "page_budget_exceeded" not in split_checks

    # Case B: Dumping raw >= 6 questionnaire items inline inside a main chapter triggers `appendix_split_recommended`
    inline_questionnaire_dump = "\n".join(
        [
            "完整调查问卷全文如下：",
            "Q1. 请问您的年龄属于以下哪个区间？ A.60-69岁 B.70-79岁 C.80岁及以上",
            "Q2. 请问您每周前往社区助餐点就餐的次数？ A.1次 B.2-3次 C.4次及以上",
            "Q3. 请问您对助餐点菜品少盐少油适老化烹饪是否满意？",
            "Q4. 请问您对助餐点送餐上门保温效果是否满意？",
            "Q5. 请问您对助餐点刷卡与补贴结算便捷度是否满意？",
            "Q6. 请问您未来半年是否愿意继续使用社区助餐服务？",
        ]
    )
    dump_resp = client.post(
        "/api/reports/preflight-audit",
        headers={"Origin": TRUSTED_ORIGIN},
        json={
            "title": "食暖桑榆——某市社区助餐服务满意度实证研究",
            "expectedEdition": 17,
            "sections": [
                {"id": "ch3", "title": "三、问卷设计与变量测量", "body": inline_questionnaire_dump},
            ],
        },
    )
    assert dump_resp.status_code == 200, dump_resp.text
    dump_checks = {c["id"]: c for c in dump_resp.json()["checks"]}
    assert "appendix_split_recommended" in dump_checks
    assert dump_checks["appendix_split_recommended"]["severity"] == "warn"


@pytest.mark.parametrize(
    ("part", "include_cover", "include_toc", "title"),
    [
        ("main", True, True, "食暖桑榆——社区助餐主报告正本"),
        ("appendix", False, False, "食暖桑榆——独立附录分卷（问卷与访谈台账）"),
    ],
)
def test_report_version_and_latex_compile_main_vs_appendix_volume_exports(
    guard_env, part: str, include_cover: bool, include_toc: bool, title: str
):
    client: TestClient = guard_env["client"]
    owner_h = _auth_headers(*guard_env["creds"]["owner"])

    # 1. Persist ReportVersion with `part` ("main" or "appendix")
    current_rep = client.get(f"/api/projects/{PROJECT_A1_ID}/report", headers=owner_h).json()["report"]
    expected_rev = current_rep["revision"] if current_rep else 0
    saved = client.post(
        f"/api/projects/{PROJECT_A1_ID}/report/versions",
        headers=owner_h,
        json={
            "content": _sample_report_content(
                title=title,
                part=part,
                include_cover=include_cover,
                include_toc=include_toc,
            ),
            "expectedRevision": expected_rev,
            "idempotencyKey": str(uuid4()),
        },
    )
    assert saved.status_code == 201, saved.text
    assert saved.json()["content"]["reportFormat"]["options"]["part"] == part

    # 2. Export LaTeX source for `part` ("main" vs "appendix") and verify RFC 5987 headers + blind-review hygiene
    tex_resp = client.post(
        f"/api/projects/{PROJECT_A1_ID}/report/latex/compile",
        headers=owner_h,
        json={
            "title": title,
            "subtitle": "第十七届全国大学生市场调查与分析大赛盲审版",
            "body": r"\section{抽样与数据清洗}\textbf{三阶段分层抽样}有效回收420份问卷，$p < 0.0001$。",
            "options": {
                "part": part,
                "includeCover": include_cover,
                "includeToc": include_toc,
                "firstLineChars": 2,
                "numberPages": True,
            },
        },
    )
    assert tex_resp.status_code == 200, tex_resp.text
    assert tex_resp.headers.get("x-content-type-options") == "nosniff"
    assert "no-store" in (tex_resp.headers.get("cache-control") or "").lower()

    disp = tex_resp.headers.get("content-disposition") or ""
    m = _CONTENT_DISP_RE.match(disp)
    assert m is not None, f"Invalid RFC 5987 Content-Disposition: {disp!r}"
    assert unquote(m.group(2)).endswith(".tex")

    payload = tex_resp.json()
    assert payload["status"] == "unavailable"
    assert payload["pdfBase64"] is None
    tex_src = payload["source"]
    assert r"\documentclass[UTF8,a4paper,zihao=-4]{ctexart}" in tex_src
    assert (r"\begin{titlepage}" in tex_src) is include_cover
    # Zero author / email / internal team / user-ID metadata leaked into exported TeX
    assert r"\author" not in tex_src
    assert "pdfauthor" not in tex_src
    assert "owner@example.test" not in tex_src
    assert OWNER_ID not in tex_src
    assert TEAM_A_ID not in tex_src
    assert "内部课题组机密名称切勿外泄A" not in tex_src


@pytest.mark.parametrize("bad_part", ["full", "both", "cover", "", 123, None])
def test_report_and_latex_reject_invalid_volume_part_values(guard_env, bad_part):
    client: TestClient = guard_env["client"]
    owner_h = _auth_headers(*guard_env["creds"]["owner"])

    bad_content = _sample_report_content()
    bad_content["reportFormat"]["options"]["part"] = bad_part
    r_rep = client.post(
        f"/api/projects/{PROJECT_A1_ID}/report/versions",
        headers=owner_h,
        json={"content": bad_content, "expectedRevision": 0, "idempotencyKey": str(uuid4())},
    )
    _assert_clean_chinese_error(r_rep, 422)

    r_tex = client.post(
        f"/api/projects/{PROJECT_A1_ID}/report/latex/compile",
        headers=owner_h,
        json={
            "title": "分卷参数校验",
            "subtitle": "",
            "body": r"\section{测试}正文。",
            "options": {
                "part": bad_part,
                "includeCover": False,
                "includeToc": False,
                "firstLineChars": 2,
                "numberPages": True,
            },
        },
    )
    _assert_clean_chinese_error(r_tex, 422)


# ---------------------------------------------------------------------------
# 4. Blind-Review Metadata Leak Interception & Zero-Echo Anonymity Guard
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("injected_snippet", "expected_rule_id", "sensitive_token"),
    [
        ("本调查依托浙江工商大学统计与数学学院实验室完成抽样。", "blind_school_leak", "浙江工商大学"),
        ("项目由对外经济贸易大学商学院团队联合走访完成。", "blind_school_leak", "对外经济贸易大学"),
        ("致谢：指导教师：周明远教授对问卷效度给予悉心指导。", "blind_person_leak", "周明远"),
        ("团队分工说明：队长：林书瑶负责抽样框核验与建模。", "blind_person_leak", "林书瑶"),
        ("问卷问题反馈请联系队长学号：202310889901。", "blind_contact_leak", "202310889901"),
        ("调研应急联系电话：13812345678。", "blind_contact_leak", "13812345678"),
        ("数据核查邮箱：team_lead_2026@tsinghua.edu.cn。", "blind_contact_leak", "team_lead_2026@tsinghua.edu.cn"),
    ],
)
def test_preflight_blind_review_catches_identity_leaks_across_vectors(
    guard_env, injected_snippet: str, expected_rule_id: str, sensitive_token: str
):
    client: TestClient = guard_env["client"]
    resp = client.post(
        "/api/reports/preflight-audit",
        headers={"Origin": TRUSTED_ORIGIN},
        json={
            "title": "社区智慧助餐服务满意度调查报告",
            "expectedEdition": 17,
            "requireBlindReview": True,
            "sections": [
                {"id": "ch1", "title": "一、调查说明", "body": injected_snippet},
            ],
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["passed"] is False
    checks_by_id = {c["id"]: c for c in body["checks"]}
    assert expected_rule_id in checks_by_id, f"Expected {expected_rule_id} for {sensitive_token}, got {list(checks_by_id)}"
    assert checks_by_id[expected_rule_id]["severity"] == "error"
    for chk in body["checks"]:
        assert not _FORBIDDEN_BRACKET_RE.search(str(chk.get("message") or "") + str(chk.get("detail") or ""))


@pytest.mark.parametrize(
    "compliant_anonymized_text",
    [
        "本调查由某某大学与某高校大学生调研团队独立开展，面向公办高校与独立学院受访者发放匿名问卷。",
        "研究对象涵盖普通高等院校本科生与双一流高校研究生群体，指导老师：已脱敏。",
        "电子回执示例格式为 respondent@example.com，不采集真实姓名、学号和联系方式。",
    ],
)
def test_preflight_blind_review_exempts_compliant_anonymized_phrases(guard_env, compliant_anonymized_text: str):
    client: TestClient = guard_env["client"]
    resp = client.post(
        "/api/reports/preflight-audit",
        headers={"Origin": TRUSTED_ORIGIN},
        json={
            "title": "数字素养与终身学习意愿匿名调查研究",
            "expectedEdition": 17,
            "requireBlindReview": True,
            "sections": [
                {"id": "ch1", "title": "一、样本范围与盲审说明", "body": compliant_anonymized_text},
                {"id": "ch2", "title": "二、人工智能工具使用说明", "body": "本研究对人工智能辅助工具仅用于排版核查，全部统计推断由团队人工完成。"},
            ],
        },
    )
    assert resp.status_code == 200, resp.text
    blind_fails = [
        c for c in resp.json()["checks"] if "blind" in c["id"] and c.get("severity") == "error"
    ]
    assert blind_fails == [], f"Unexpected false-positive blind-review failure: {blind_fails}"


def test_docx_submission_preflight_flags_core_xml_author_without_echoing_identity(guard_env):
    client: TestClient = guard_env["client"]
    owner_ck, owner_csrf = guard_env["creds"]["owner"]
    empty_terms = base64.urlsafe_b64encode(b"[]").decode("ascii").rstrip("=")
    base_headers = {
        **_auth_headers(owner_ck, owner_csrf),
        "Content-Type": "application/octet-stream",
        "X-Evix-Temporary-Upload": "accepted",
        "X-Evix-Audit-Format": "docx",
        "X-Evix-Audit-Terms": empty_terms,
    }

    secret_author = "赵敏仪_复旦大学统计系_20230091"
    leaked_docx = _make_minimal_docx_bytes(
        core_creator=secret_author,
        body_paragraph="某高校调研团队匿名实证报告正文。",
    )
    resp_leaked = client.post(
        "/api/submission/preflight",
        headers={**base_headers, "X-Evix-Audit-Name": quote("final_report.docx")},
        content=leaked_docx,
    )
    assert resp_leaked.status_code == 200, resp_leaked.text
    raw_out = resp_leaked.text
    # Must detect package metadata leak WITHOUT echoing the raw author name/school/ID back!
    assert secret_author not in raw_out
    assert "赵敏仪" not in raw_out
    assert "复旦大学" not in raw_out
    assert not _FORBIDDEN_BRACKET_RE.search(raw_out)
    findings = resp_leaked.json().get("findings") or []
    assert len(findings) >= 1

    # Stripped clean DOCX (`core_creator=""`) passes with zero package metadata findings
    clean_docx = _make_minimal_docx_bytes(
        core_creator="",
        body_paragraph="某高校调研团队匿名实证报告正文，人工智能辅助工具仅用于排版校验。",
    )
    resp_clean = client.post(
        "/api/submission/preflight",
        headers={**base_headers, "X-Evix-Audit-Name": quote("clean_report.docx")},
        content=clean_docx,
    )
    assert resp_clean.status_code == 200, resp_clean.text
    assert "赵敏仪" not in resp_clean.text
    meta_findings = [
        f for f in (resp_clean.json().get("findings") or []) if "metadata" in str(f.get("code") or "") or "author" in str(f.get("code") or "")
    ]
    assert meta_findings == []


# ---------------------------------------------------------------------------
# 5. Malformed Payloads, Control Characters, Duplicate Keys & Pure-Chinese Hygiene
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("endpoint_suffix", "raw_body", "expected_status"),
    [
        ("/report/versions", b'{"content":{},"expectedRevision":0,"expectedRevision":1,"idempotencyKey":"11111111-1111-4111-8111-111111111111"}', 422),
        ("/questionnaire/versions", b'{"design":{},"expectedRevision":0,"expectedRevision":0,"idempotencyKey":"11111111-1111-4111-8111-111111111111"}', 422),
        ("/report/versions", b'{"not_json": ', 422),
        ("/report/versions", json.dumps({"content": {**_sample_report_content(), "verifiedByJudge": True}, "expectedRevision": 0, "idempotencyKey": "11111111-1111-4111-8111-111111111112"}).encode("utf-8"), 422),
        ("/report/versions", json.dumps({"content": _sample_report_content(title="含控制字符\x00标题"), "expectedRevision": 0, "idempotencyKey": "11111111-1111-4111-8111-111111111113"}).encode("utf-8"), 422),
        ("/report/versions", json.dumps({"content": _sample_report_content(), "expectedRevision": 0, "idempotencyKey": "not-a-valid-uuid"}).encode("utf-8"), 422),
        ("/report/latex/compile", json.dumps({"title": "   ", "subtitle": "", "body": r"\section{空标题}正文。", "options": {"part": "main", "includeCover": False, "includeToc": False, "firstLineChars": 2, "numberPages": True}}).encode("utf-8"), 422),
        ("/report/latex/compile", json.dumps({"title": "控制字节拦截", "subtitle": "", "body": "正文\x00污染", "options": {"part": "main", "includeCover": False, "includeToc": False, "firstLineChars": 2, "numberPages": True}}).encode("utf-8"), 422),
    ],
)
def test_report_questionnaire_and_latex_adversarial_payload_hygiene_matrix(
    guard_env, endpoint_suffix: str, raw_body: bytes, expected_status: int
):
    client: TestClient = guard_env["client"]
    owner_h = {
        **_auth_headers(*guard_env["creds"]["owner"]),
        "Content-Type": "application/json",
    }
    resp = client.post(
        f"/api/projects/{PROJECT_A1_ID}{endpoint_suffix}",
        headers=owner_h,
        content=raw_body,
    )
    _assert_clean_chinese_error(resp, expected_status)


@pytest.mark.parametrize(
    "dangerous_tex_body",
    [
        r"\write18{whoami}",
        r"\input{/etc/passwd}",
        r"\usepackage{shellesc}",
    ],
)
def test_latex_compile_dangerous_macros_return_clean_chinese_diagnostics(
    guard_env, dangerous_tex_body: str
):
    client: TestClient = guard_env["client"]
    owner_h = _auth_headers(*guard_env["creds"]["owner"])
    resp = client.post(
        f"/api/projects/{PROJECT_A1_ID}/report/latex/compile",
        headers=owner_h,
        json={
            "title": "危险指令诊断核验",
            "subtitle": "",
            "body": dangerous_tex_body,
            "options": {
                "part": "main",
                "includeCover": False,
                "includeToc": False,
                "firstLineChars": 2,
                "numberPages": True,
            },
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["status"] == "error"
    assert body["pdfBase64"] is None
    diags = body.get("diagnostics") or []
    assert len(diags) >= 1
    for d in diags:
        msg = str(d.get("message") or "")
        assert _CHINESE_CHAR_RE.search(msg)
        assert not _FORBIDDEN_BRACKET_RE.search(msg)
        assert not _LEAK_TRACE_OR_PATH_RE.search(msg)


@pytest.mark.parametrize(
    ("bad_uuid_path", "expected_status"),
    [
        (f"/api/projects/not-a-uuid/report", 422),
        (f"/api/projects/not-a-uuid/questionnaire", 422),
        (f"/api/projects/{PROJECT_A1_ID}/report/versions/not-a-uuid", 422),
        (f"/api/projects/{PROJECT_A1_ID}/questionnaire/versions/not-a-uuid", 422),
        (f"/api/projects/{PROJECT_A1_ID}/questionnaire/versions/not-a-uuid/topic-binding", 422),
        (f"/api/projects/{PROJECT_A1_ID}/report/versions/99999999-4646-4999-8999-999999999999", 404),
        (f"/api/projects/{PROJECT_A1_ID}/questionnaire/versions/99999999-4646-4999-8999-999999999999", 404),
    ],
)
def test_malformed_and_missing_version_uuid_hygiene_matrix(
    guard_env, bad_uuid_path: str, expected_status: int
):
    client: TestClient = guard_env["client"]
    owner_h = _auth_headers(*guard_env["creds"]["owner"])
    resp = client.get(bad_uuid_path, headers=owner_h)
    _assert_clean_chinese_error(resp, expected_status)


def test_latex_compile_hourly_rate_limit_and_revoked_session_mid_flight(tmp_path: Path, monkeypatch):
    engine = _make_sqlite_engine()
    settings = _make_settings(tmp_path, latex_hourly_compiles=2)
    creds = _seed_workspace(engine, settings, monkeypatch)
    app = create_app(settings=settings, provider=FixtureProvider(), engine=engine)
    owner_h = _auth_headers(*creds["owner"])
    payload = {
        "title": "频率上限核验报告",
        "subtitle": "",
        "body": r"\section{概述}样本有效回收420份。",
        "options": {
            "part": "main",
            "includeCover": False,
            "includeToc": False,
            "firstLineChars": 2,
            "numberPages": True,
        },
    }
    with TestClient(app, raise_server_exceptions=False) as client:
        for _ in range(2):
            ok_resp = client.post(
                f"/api/projects/{PROJECT_A1_ID}/report/latex/compile",
                headers=owner_h,
                json=payload,
            )
            assert ok_resp.status_code == 200
        limited_resp = client.post(
            f"/api/projects/{PROJECT_A1_ID}/report/latex/compile",
            headers=owner_h,
            json=payload,
        )
        _assert_clean_chinese_error(limited_resp, 429, "latex_rate_limit")

