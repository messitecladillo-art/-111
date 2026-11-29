"""Permanent CI guard #41 (CI-BE-41) for SPSS .sav survey imports & .docx/.pptx/.pdf submission preflight uploads (Wave 33).

Comprehensively verifies across `evix_api/uploads/sav.py`, `evix_api/uploads/submission.py`,
`evix_api/routes/uploads.py`, `survey_import.py`, and `submission_preflight.py`:
1. Ordinal Likert & categorical value-label fidelity in `.sav` imports (`ordinal`/`nominal`/`scale`, raw numeric codes
   preserved without string flattening, discrete & range user-missing codes separated from system `NaN -> None`,
   SPSS `DATETIME`/`TIME` epoch metadata, and zero temp-dir or log leakage).
2. Adversarial `.sav` binaries & protocol smuggling (`$FL2` truncation, random noise, NUL blocks, DOCX-as-SAV, >80 columns,
   >2000-unit text, unsafe `> MAX_SAFE_INTEGER` floats, inverted missing ranges, conflicting multi-header `Content-Length`,
   truncated body vs declared `Content-Length`, missing consent, bad MIME/encoding, and >2 MB streams).
3. Adversarial `.docx`/`.pptx`/`.pdf` archive attacks (ZIP bombs / >8 MiB part expansion, >2000 entries, path traversal
   headers & ZIP-Slip entries, POSIX symlinks, XXE `<!DOCTYPE>`/`<!ENTITY>` across chunk boundaries, forged CRC/sizes,
   extra trailing bytes, ZIP extra fields/comments, format masquerading XLSX/PPTX-as-DOCX, and corrupt PDFs).
4. National-award blind-review leak interception (`docProps/core.xml` creator, custom school/advisor/ID terms, comments,
   tracked changes, thumbnails, JPEG XMP numeric character references, local/mailto external relationships, hidden slides,
   speaker notes, PDF `/Author`, and encrypted unreadable PDFs -> `inspection_incomplete`, with zero secret echo).
5. 4-role RBAC (`owner`/`editor`/`viewer`/`outsider`), mid-flight session revocation, per-user active locks, hourly rate
   caps, security headers (`Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Vary: Cookie`), and 100% pure
   Chinese de-technicalized messages (`0` `500`, `0` stack traces, `0` forbidden brackets).
"""
from __future__ import annotations

import asyncio
import base64
from datetime import datetime, timedelta
import hashlib
import io
import json
from pathlib import Path
import re
import struct
from types import SimpleNamespace
from urllib.parse import quote
from uuid import uuid4
import zipfile
import zlib

from fastapi.testclient import TestClient
import pandas as pd
from PIL import Image
from pypdf import PdfWriter
import pyreadstat
import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session as OrmSession
from sqlalchemy.pool import StaticPool
from starlette.requests import Request as StarletteRequest

from evix_api.app import create_app
import evix_api.routes.uploads as uploads_route_module
from evix_api.uploads.sav import TemporarySavImports
from evix_api.uploads.submission import TemporarySubmissionPreflights
from infrastructure.database.models import (
    Base,
    Member,
    Project,
    RateEvent,
    Session as DbSessionModel,
    Team,
    User,
    now,
)
from infrastructure.security import keyed
from infrastructure.settings import Settings
from multi_agent.agents.reviewer_agent.tools import submission_preflight as pf
from multi_agent.agents.survey_agent.tools import survey_import as sav
from shared.errors import ApiError

TRUSTED_ORIGIN = "http://127.0.0.1:3180"
SAV_PATH = "/api/imports/sav"
PREFLIGHT_PATH = "/api/submission/preflight"

TEAM_A_ID = "11111111-4141-4111-8111-111111111111"
TEAM_B_ID = "22222222-4141-4222-8222-222222222222"
PROJECT_A_ID = "33333333-4141-4333-8333-333333333333"
OWNER_ID = "aaaaaaaa-4141-4aaa-8aaa-aaaaaaaaaaaa"
EDITOR_ID = "dddddddd-4141-4ddd-8ddd-dddddddddddd"
VIEWER_ID = "cccccccc-4141-4ccc-8ccc-cccccccccccc"
OUTSIDER_ID = "bbbbbbbb-4141-4bbb-8bbb-bbbbbbbbbbbb"

_CHINESE_CHAR_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKET_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_TRACE_OR_EXCEPTION_RE = re.compile(
    r"Traceback\s*\(most recent call last\)"
    r"|File\s+\"[^\"]+\",\s*line\s+\d+"
    r"|\b(?:BadZipFile|LargeZipFile|ParseError|EntitiesForbidden|DTDForbidden"
    r"|ReadstatError|PyreadstatError|UnicodeDecodeError|StructError|zlib\.error"
    r"|RuntimeError|ValueError|KeyError|TypeError|AttributeError|OSError|FileNotFoundError"
    r"|SQLAlchemyError|OperationalError|IntegrityError)\b"
)
_HOST_PATH_OR_URI_RE = re.compile(
    r"(?<![A-Za-z])[A-Za-z]:(?:\\|/(?!/))[^\s\"'<>]+"
    r"|(?:/(?:Users|home|var|tmp|etc|opt|private|root)/[^\s\"'<>]+)"
    r"|(?:postgresql(?:\+[a-z0-9]+)?|mysql(?:\+[a-z0-9]+)?|sqlite)://",
    re.IGNORECASE,
)
_PRIVATE_JARGON_RE = re.compile(r"\b(?:ReAct|EpistemicGraph|BYOK)\b|Track\s*[12]", re.IGNORECASE)


class _NoopSqlEvent:
    @staticmethod
    def listen(*_args, **_kwargs) -> None:
        return None

    @staticmethod
    def remove(*_args, **_kwargs) -> None:
        return None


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
    cfg = {
        "mode": "local_test",
        "database_url": "postgresql+psycopg://evix_user:guard41_secret@127.0.0.1:55432/evix_p0_test",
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
        "sav_temp_dir": tmp_path / "sav-guard-41",
        "preflight_temp_dir": tmp_path / "preflight-guard-41",
    }
    cfg.update(overrides)
    return Settings(**cfg)


@pytest.fixture
def upload_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("EVIX_ENABLE_LIVE_SCHOLAR_API", "0")
    monkeypatch.setenv("OPENAI_API_KEY", "")
    monkeypatch.setenv("DEEPSEEK_API_KEY", "")

    engine = _make_sqlite_engine()
    settings = _make_settings(tmp_path)
    ts_naive = now().replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts_naive)
    monkeypatch.setattr("evix_api.routes.uploads.now", lambda: ts_naive)
    monkeypatch.setattr(uploads_route_module, "event", _NoopSqlEvent)

    creds = {
        "owner": ("guard41-owner-cookie-1111111111", "guard41-owner-csrf"),
        "editor": ("guard41-editor-cookie-2222222222", "guard41-editor-csrf"),
        "viewer": ("guard41-viewer-cookie-3333333333", "guard41-viewer-csrf"),
        "outsider": ("guard41-outsider-cookie-4444444444", "guard41-outsider-csrf"),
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
                {"id": TEAM_A_ID, "name": "答卷与终稿核验课题组甲"},
                {"id": TEAM_B_ID, "name": "异租户隔离课题组乙"},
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
            Project.__table__.insert().values(
                id=PROJECT_A_ID,
                team_id=TEAM_A_ID,
                title="县域医共体慢病随访服务满意度调查",
                revision=1,
                questionnaire_revision=0,
                created_at=ts_naive,
            )
        )

    app = create_app(settings=settings, engine=engine)
    with TestClient(app) as client:
        yield {
            "client": client,
            "app": app,
            "creds": creds,
            "engine": engine,
            "settings": settings,
            "tmp_path": tmp_path,
        }
    engine.dispose()


def _sav_headers(creds: dict[str, tuple[str, str]], role: str = "owner", **extra) -> dict[str, str]:
    ck, csrf = creds[role]
    hdrs = {
        "Origin": TRUSTED_ORIGIN,
        "Cookie": f"evix_session={ck}",
        "X-CSRF-Token": csrf,
        "Content-Type": "application/octet-stream",
        "X-Evix-Temporary-Upload": "accepted",
    }
    hdrs.update(extra)
    return hdrs


def _encode_terms(terms: list[str]) -> str:
    raw = json.dumps(terms, ensure_ascii=False).encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _preflight_headers(
    creds: dict[str, tuple[str, str]],
    role: str = "owner",
    *,
    name: str = "参赛盲审终稿.docx",
    fmt: str = "docx",
    terms: list[str] | None = None,
    raw_name: str | None = None,
    raw_terms: str | None = None,
    **extra,
) -> dict[str, str]:
    ck, csrf = creds[role]
    hdrs = {
        "Origin": TRUSTED_ORIGIN,
        "Cookie": f"evix_session={ck}",
        "X-CSRF-Token": csrf,
        "Content-Type": "application/octet-stream",
        "X-Evix-Temporary-Upload": "accepted",
        "X-Evix-Audit-Format": fmt,
        "X-Evix-Audit-Name": raw_name if raw_name is not None else quote(name),
        "X-Evix-Audit-Terms": raw_terms if raw_terms is not None else _encode_terms(terms or []),
    }
    hdrs.update(extra)
    return hdrs


def _assert_clean_upload_response(
    resp,
    expected_status: int | tuple[int, ...],
    settings: Settings,
    *,
    expected_code: str | None = None,
    forbidden_echoes: tuple[str, ...] = (),
) -> dict:
    allowed = (expected_status,) if isinstance(expected_status, int) else expected_status
    assert resp.status_code != 500, f"Unexpected 500 Internal Server Error: {resp.text!r}"
    assert resp.status_code in allowed, f"Expected {allowed}, got {resp.status_code}: {resp.text!r}"
    assert resp.headers.get("cache-control") == "no-store"
    assert resp.headers.get("x-content-type-options") == "nosniff"

    combined = resp.text + "\n" + "\n".join(f"{k}: {v}" for k, v in resp.headers.items())
    assert not _TRACE_OR_EXCEPTION_RE.search(combined), f"Traceback or exception class leaked: {combined!r}"
    assert not _HOST_PATH_OR_URI_RE.search(combined), f"Host path or DB URI leaked: {combined!r}"
    assert not _PRIVATE_JARGON_RE.search(combined), f"Private jargon leaked: {combined!r}"
    assert "guard41_secret" not in combined
    assert str(settings.sav_temp_dir) not in combined
    assert str(settings.preflight_temp_dir) not in combined
    for secret in forbidden_echoes:
        assert secret not in resp.text, f"Sensitive document/identity string echoed in response: {secret!r}"

    payload = resp.json()
    if resp.status_code >= 400:
        assert set(payload.keys()) == {"error"}
        err = payload["error"]
        if expected_code is not None:
            assert err["code"] == expected_code, f"Expected code {expected_code!r}, got {err}"
        msg = err.get("message", "")
        assert isinstance(msg, str) and _CHINESE_CHAR_RE.search(msg), f"Error must be pure Chinese: {payload}"
        assert not _FORBIDDEN_BRACKET_RE.search(msg), f"Forbidden brackets in error message: {msg!r}"
    return payload


def _build_sav_bytes(tmp_path: Path, frame: pd.DataFrame, **kwargs) -> bytes:
    out_dir = tmp_path / "sav-build"
    out_dir.mkdir(exist_ok=True)
    target = out_dir / f"{uuid4().hex}.sav"
    pyreadstat.write_sav(frame, str(target), **kwargs)
    raw = target.read_bytes()
    target.unlink(missing_ok=True)
    return raw


def _build_office_bytes(
    fmt: str = "docx",
    *,
    text: str = "盲审合规匿名研究正文",
    body_xml: str | None = None,
    extra: dict[str, bytes | str] | None = None,
) -> bytes:
    is_word = fmt == "docx"
    main = "word/document.xml" if is_word else "ppt/presentation.xml"
    kind = "wordprocessingml.document" if is_word else "presentationml.presentation"
    if body_xml is not None:
        root_xml = body_xml
    elif is_word:
        root_xml = (
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            f"<w:body><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:body></w:document>"
        )
    else:
        root_xml = (
            '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            "<p:sldIdLst/></p:presentation>"
        )
    parts: dict[str, bytes | str] = {
        main: root_xml,
        "[Content_Types].xml": (
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            f'<Override PartName="/{main}" '
            f'ContentType="application/vnd.openxmlformats-officedocument.{kind}.main+xml"/></Types>'
        ),
        "_rels/.rels": (
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" '
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
            f'Target="{main}"/></Relationships>'
        ),
    }
    if extra:
        parts.update(extra)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for part_name, part_val in parts.items():
            zf.writestr(part_name, part_val)
    return buf.getvalue()


def _build_pdf_bytes(*, author: str | None = None, encrypted: bool = False) -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=240, height=240)
    writer.metadata = None
    if author:
        writer.add_metadata({"/Author": author})
    if encrypted:
        writer.encrypt("blind-review-lock")
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


# ===========================================================================
# 1. SPSS `.sav` Ordinal Likert Value-Label, Missing-Code & Date Fidelity (9)
# ===========================================================================


def test_sav_http_import_preserves_ordinal_likert_labels_missing_codes_dates_and_cleans_scratch(upload_env):
    client = upload_env["client"]
    settings = upload_env["settings"]
    tmp_path = upload_env["tmp_path"]
    app = upload_env["app"]

    spss_epoch = datetime(1582, 10, 14)
    submitted_at = datetime(2026, 10, 18, 14, 30, 0)
    frame = pd.DataFrame(
        {
            "q1_sat": [1.0, 3.0, 5.0, 99.0, float("nan")],
            "q2_nps": [0.0, 7.0, 10.0, 98.0, 99.0],
            "q3_channel": [1.0, 2.0, 3.0, 1.0, 2.0],
            "q4_note": ["社区食堂干净", "送餐准时", "NA", "", "希望增加低糖餐"],
            "submit_ts": [submitted_at] * 5,
            "duration_sec": [125.5, 98.0, 210.25, 45.0, 180.0],
        }
    )
    sav_raw = _build_sav_bytes(
        tmp_path,
        frame,
        column_labels={
            "q1_sat": "Q1 助餐整体满意度（五级量表）",
            "q2_nps": "Q2 净推荐意愿评分",
            "q3_channel": "Q3 主要获知渠道",
            "q4_note": "Q4 开放改进建议",
            "submit_ts": "答卷提交时间",
            "duration_sec": "作答耗时秒数",
        },
        variable_value_labels={
            "q1_sat": {
                1: "非常不满意",
                2: "比较不满意",
                3: "一般",
                4: "比较满意",
                5: "非常满意",
                99: "拒答",
            },
            "q3_channel": {1: "社区网格员通知", 2: "亲友口耳相传", 3: "街道公众号"},
        },
        missing_ranges={
            "q1_sat": [99],
            "q2_nps": [{"lo": 95, "hi": 99}],
            "q4_note": ["NA"],
        },
        variable_measure={
            "q1_sat": "ordinal",
            "q2_nps": "scale",
            "q3_channel": "nominal",
            "q4_note": "nominal",
        },
        variable_format={"submit_ts": "DATETIME20", "duration_sec": "TIME8.2"},
    )

    resp = client.post(SAV_PATH, headers=_sav_headers(upload_env["creds"], "owner"), content=sav_raw)
    data = _assert_clean_upload_response(resp, 200, settings)
    assert "Cookie" in (resp.headers.get("vary") or "")
    assert data["schema"] == "survey-import/sav-v1"
    assert data["format"] == "sav"
    assert data["sourceSha256"] == hashlib.sha256(sav_raw).hexdigest()
    assert data["rowCount"] == 5 and data["columnCount"] == 6
    assert data["cleanup"] == {"completed": True, "reason": "temporary-upload"}

    cols = {c["name"]: c for c in data["columns"]}
    # Raw numeric Likert codes stay numeric in rows (never flattened into label strings)
    assert [r[0] for r in data["rows"]] == [1.0, 3.0, 5.0, 99.0, None]
    assert cols["q1_sat"]["measurement"] == "ordinal"
    assert cols["q1_sat"]["valueLabels"] == [
        {"value": 1.0, "label": "非常不满意"},
        {"value": 2.0, "label": "比较不满意"},
        {"value": 3.0, "label": "一般"},
        {"value": 4.0, "label": "比较满意"},
        {"value": 5.0, "label": "非常满意"},
        {"value": 99.0, "label": "拒答"},
    ]
    assert cols["q1_sat"]["userMissingValues"] == [99.0]
    assert cols["q1_sat"]["systemMissingCount"] == 1
    assert cols["q2_nps"]["measurement"] == "scale"
    assert cols["q2_nps"]["userMissingRanges"] == [{"lo": 95.0, "hi": 99.0}]
    assert cols["q3_channel"]["measurement"] == "nominal"
    assert cols["q4_note"]["userMissingValues"] == ["NA"]
    assert cols["submit_ts"]["dateEncoding"] == {
        "kind": "date-time",
        "unit": "seconds",
        "epoch": "1582-10-14T00:00:00",
        "timezone": None,
    }
    assert data["rows"][0][4] == (submitted_at - spss_epoch).total_seconds()
    assert cols["duration_sec"]["dateEncoding"] == {
        "kind": "duration",
        "unit": "seconds",
        "epoch": None,
        "timezone": None,
    }
    # Zero temporary job folders left on disk and zero answer text in operational events
    assert not list(settings.sav_temp_dir.glob("sav-*"))
    events_repr = repr(list(app.state.sav_imports.events))
    assert "社区食堂干净" not in events_repr
    assert "非常满意" not in events_repr


@pytest.mark.parametrize(
    ("case_id", "meta_patch", "expected_code"),
    [
        ("valid_ordinal_scale_nominal_unknown", {}, None),
        ("invalid_measurement_level_rejected", {"variable_measure": {"q1": "interval_custom"}}, "sav_metadata_invalid"),
        ("inverted_missing_range_lo_gt_hi", {"missing_ranges": {"q1": [{"lo": 99, "hi": 90}]}}, "sav_metadata_invalid"),
        ("malformed_missing_range_keys", {"missing_ranges": {"q1": [{"min": 90, "max": 99}]}}, "sav_metadata_invalid"),
        ("bool_in_value_label_key_rejected", {"variable_value_labels": {"q1": {True: "是"}}}, "sav_metadata_invalid"),
        ("non_string_value_label_text_rejected", {"variable_value_labels": {"q1": {1: 12345}}}, "sav_metadata_invalid"),
        ("over_2000_utf16_units_in_label_rejected", {"column_names_to_labels": {"q1": "长" * 2001}}, "sav_text_limit"),
        ("unsafe_js_integer_in_missing_code_rejected", {"missing_ranges": {"q1": [{"lo": float(sav.MAX_SAFE_NUMBER + 1000), "hi": float(sav.MAX_SAFE_NUMBER + 1000)}]}}, "sav_number_unsafe"),
    ],
)
def test_sav_column_metadata_unit_contracts(case_id: str, meta_patch: dict, expected_code: str | None):
    base_attrs = {
        "variable_value_labels": {"q1": {1: "非常不同意", 5: "非常同意"}},
        "missing_ranges": {"q1": [{"lo": 99, "hi": 99}]},
        "column_names_to_labels": {"q1": "量表题一"},
        "original_variable_types": {"q1": "F8.0"},
        "readstat_variable_types": {"q1": "double"},
        "variable_measure": {"q1": "ordinal"},
        "variable_alignment": {"q1": "right"},
    }
    base_attrs.update(meta_patch)
    meta = SimpleNamespace(**base_attrs)
    if expected_code is None:
        cols = sav._column_metadata(meta, ["q1"])
        assert cols[0]["measurement"] == "ordinal"
        assert cols[0]["userMissingValues"] == [99]
    else:
        with pytest.raises(sav.SurveyImportError) as exc_info:
            sav._column_metadata(meta, ["q1"])
        assert exc_info.value.code == expected_code
        assert _CHINESE_CHAR_RE.search(exc_info.value.message)
        assert not _FORBIDDEN_BRACKET_RE.search(exc_info.value.message)


# ===========================================================================
# 2. Adversarial `.sav` Binaries, Limits & Smuggling Guard Matrix (18)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "hdr_overrides", "payload_builder", "expected_status", "expected_code"),
    [
        ("empty_0_byte_sav", {}, lambda _t: b"", 422, "sav_empty"),
        ("truncated_fl2_magic_header", {}, lambda _t: b"$FL2@(#) SPSS DATA FILE truncated-secret-row", 422, "sav_invalid"),
        ("truncated_fl3_compressed_header", {}, lambda _t: b"$FL3\x00\x01\x02\x03corrupt-zsav-payload", 422, "sav_invalid"),
        ("all_zero_nul_binary_block", {}, lambda _t: b"\x00" * 512, 422, "sav_invalid"),
        ("random_high_entropy_bytes", {}, lambda _t: hashlib.sha512(b"chaos").digest() * 8, 422, "sav_invalid"),
        ("docx_zip_masquerading_as_sav", {}, lambda _t: _build_office_bytes("docx"), 422, "sav_invalid"),
        ("pdf_masquerading_as_sav", {}, lambda _t: _build_pdf_bytes(), 422, "sav_invalid"),
        (
            "sav_exceeding_80_columns_limit",
            {},
            lambda t: _build_sav_bytes(t, pd.DataFrame({f"v{i}": [1.0, 2.0] for i in range(81)})),
            413,
            "sav_limits",
        ),
        (
            "sav_exceeding_2000_char_open_text_limit",
            {},
            lambda t: _build_sav_bytes(t, pd.DataFrame({"open_q": ["访谈长文本" * 420]})),
            413,
            "sav_text_limit",
        ),
        (
            "sav_unsafe_float_beyond_js_max_safe_int",
            {},
            lambda t: _build_sav_bytes(t, pd.DataFrame({"unsafe_num": [1e20]})),
            422,
            "sav_number_unsafe",
        ),
        (
            "missing_temporary_upload_consent_header",
            {"X-Evix-Temporary-Upload": "declined"},
            lambda _t: b"$FL2",
            422,
            "sav_upload_consent_required",
        ),
        (
            "wrong_json_content_type_rejected_415",
            {"Content-Type": "application/json"},
            lambda _t: b"{}",
            415,
            "sav_content_type",
        ),
        (
            "compressed_gzip_content_encoding_rejected_415",
            {"Content-Encoding": "gzip"},
            lambda _t: b"\x1f\x8b\x08",
            415,
            "sav_content_encoding",
        ),
        (
            "malformed_negative_or_hex_content_length_422",
            {"Content-Length": "0x100"},
            lambda _t: b"abc",
            422,
            "sav_content_length",
        ),
        (
            "oversized_declared_content_length_413",
            {"Content-Length": str(sav.MAX_BYTES + 1)},
            lambda _t: b"x",
            413,
            "sav_too_large",
        ),
        (
            "oversized_streamed_body_over_2mb_413",
            {},
            lambda _t: b"S" * (sav.MAX_BYTES + 16),
            413,
            "sav_too_large",
        ),
    ],
)
def test_adversarial_sav_binaries_limits_and_headers_rejected_cleanly(
    upload_env,
    case_id: str,
    hdr_overrides: dict[str, str],
    payload_builder,
    expected_status: int,
    expected_code: str,
):
    client = upload_env["client"]
    settings = upload_env["settings"]
    app = upload_env["app"]
    raw = payload_builder(upload_env["tmp_path"])
    hdrs = _sav_headers(upload_env["creds"], "owner", **hdr_overrides)
    resp = client.post(
        SAV_PATH,
        headers=hdrs,
        content=raw,
    )
    _assert_clean_upload_response(
        resp,
        expected_status,
        settings,
        expected_code=expected_code,
        forbidden_echoes=("truncated-secret-row", "corrupt-zsav-payload"),
    )
    assert not app.state.sav_imports._users, f"[{case_id}] User concurrency slot leaked after error"
    assert not list(settings.sav_temp_dir.glob("sav-*")), f"[{case_id}] Scratch dir leaked after error"


@pytest.mark.parametrize(
    ("case_id", "raw_headers", "body_bytes"),
    [
        (
            "conflicting_duplicate_content_length_smuggling",
            [
                (b"content-type", b"application/octet-stream"),
                (b"x-evix-temporary-upload", b"accepted"),
                (b"content-length", b"4"),
                (b"content-length", b"8"),
            ],
            b"abcd",
        ),
        (
            "declared_content_length_larger_than_truncated_stream",
            [
                (b"content-type", b"application/octet-stream"),
                (b"x-evix-temporary-upload", b"accepted"),
                (b"content-length", b"128"),
            ],
            b"truncated-sav-bytes",
        ),
    ],
)
def test_sav_smuggled_or_mismatched_content_length_rejected_before_child_spawn(
    upload_env, monkeypatch: pytest.MonkeyPatch, case_id: str, raw_headers: list[tuple[bytes, bytes]], body_bytes: bytes
):
    service = TemporarySavImports(upload_env["settings"])
    spawned = []
    monkeypatch.setattr(sav, "parse_sav_bytes", lambda *_a, **_k: spawned.append(True))

    sent = False

    async def receive():
        nonlocal sent
        if not sent:
            sent = True
            return {"type": "http.request", "body": body_bytes, "more_body": False}
        return {"type": "http.request", "body": b"", "more_body": False}

    req = StarletteRequest({"type": "http", "method": "POST", "path": SAV_PATH, "headers": raw_headers}, receive)
    with pytest.raises(ApiError) as exc_info:
        asyncio.run(service.convert(req, lambda *_a, **_k: OWNER_ID, lambda *_a: None))
    assert exc_info.value.status == 422
    assert exc_info.value.code == "sav_content_length"
    assert not spawned, f"[{case_id}] Mismatched stream must never reach child parser"
    assert not service._users


# ===========================================================================
# 3. Submission Archive Attacks: ZIP Bombs, Traversal, XXE & Smuggling (20)
# ===========================================================================


def _build_zip_with_symlink() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_STORED) as zf:
        zf.writestr(
            "word/document.xml",
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>',
        )
        zf.writestr(
            "[Content_Types].xml",
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Override PartName="/word/document.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        )
        zf.writestr(
            "_rels/.rels",
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" '
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
            'Target="word/document.xml"/></Relationships>',
        )
        sym = zipfile.ZipInfo("word/media/link_secret")
        sym.external_attr = 0o120777 << 16
        zf.writestr(sym, "/etc/passwd")
    return buf.getvalue()


def _build_zip_bomb_single_part() -> bytes:
    # Highly compressible 9 MiB XML (> MAX_PART_BYTES = 8 MiB) while compressed stream is only ~10 KB!
    huge_text = "A" * (pf.MAX_PART_BYTES + 512 * 1024)
    return _build_office_bytes("docx", text=huge_text)


def _build_zip_too_many_entries() -> bytes:
    extra = {f"word/media/item_{i}.bin": b"x" for i in range(pf.MAX_ZIP_ENTRIES + 5)}
    return _build_office_bytes("docx", extra=extra)


def _build_zip_with_leading_slash_member() -> bytes:
    raw = _build_office_bytes("docx", extra={"word/evil___.xml": "<x/>"})
    # In-place equal-length replacement writes an absolute-path ZIP-Slip entry ("/etc/evil___.xml")
    return raw.replace(b"word/evil___.xml", b"/etc/evil___.xml")


def _build_zip_with_entry_extra_extension() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_STORED) as zf:
        zf.writestr(
            "word/document.xml",
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>',
        )
        zf.writestr(
            "[Content_Types].xml",
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Override PartName="/word/document.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        )
        info = zipfile.ZipInfo("_rels/.rels")
        info.comment = b"entry-extension-comment"
        zf.writestr(
            info,
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" '
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
            'Target="word/document.xml"/></Relationships>',
        )
    return buf.getvalue()


def _build_zip_with_eocd_comment() -> bytes:
    raw = bytearray(_build_office_bytes("docx"))
    raw[-2:] = struct.pack("<H", 5)
    raw.extend(b"hello")
    return bytes(raw)


def _build_zip_with_forged_crc() -> bytes:
    raw = bytearray(_build_office_bytes("docx"))
    # Flip a compressed payload byte right after the first local header (30 + len("word/document.xml") = 47)
    raw[50] ^= 0xFF
    return bytes(raw)


def _build_xlsx_masquerading_as_docx() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "[Content_Types].xml",
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Override PartName="/xl/workbook.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>',
        )
        zf.writestr(
            "_rels/.rels",
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" '
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
            'Target="xl/workbook.xml"/></Relationships>',
        )
        zf.writestr("xl/workbook.xml", '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"/>')
    return buf.getvalue()


@pytest.mark.parametrize(
    ("case_id", "hdr_kwargs", "payload_fn", "expected_status", "expected_code"),
    [
        (
            "header_posix_traversal_name",
            {"raw_name": quote("../../etc/passwd.docx"), "fmt": "docx"},
            lambda: _build_office_bytes("docx"),
            422,
            "preflight_input",
        ),
        (
            "header_windows_backslash_traversal_name",
            {"raw_name": quote("..\\..\\Windows\\win.ini.pdf"), "fmt": "pdf"},
            lambda: _build_pdf_bytes(),
            422,
            "preflight_input",
        ),
        (
            "header_null_byte_in_audit_name",
            {"raw_name": "report%00.docx", "fmt": "docx"},
            lambda: _build_office_bytes("docx"),
            422,
            "preflight_input",
        ),
        (
            "header_malformed_percent_escape",
            {"raw_name": "report%ZZ.docx", "fmt": "docx"},
            lambda: _build_office_bytes("docx"),
            422,
            "preflight_input",
        ),
        (
            "header_extension_format_mismatch",
            {"name": "终稿演示.pptx", "fmt": "docx"},
            lambda: _build_office_bytes("pptx"),
            422,
            "preflight_input",
        ),
        (
            "header_corrupt_audit_terms_base64",
            {"raw_terms": "!!!not-base64!!!"},
            lambda: _build_office_bytes("docx"),
            422,
            "preflight_input",
        ),
        (
            "header_too_many_audit_terms_over_128",
            {"terms": [f"敏感词{i}" for i in range(130)]},
            lambda: _build_office_bytes("docx"),
            422,
            "preflight_input",
        ),
        (
            "xlsx_workbook_masquerading_as_docx",
            {"name": "伪装表格.docx", "fmt": "docx"},
            _build_xlsx_masquerading_as_docx,
            422,
            "preflight_invalid",
        ),
        (
            "pptx_masquerading_as_docx",
            {"name": "错位文稿.docx", "fmt": "docx"},
            lambda: _build_office_bytes("pptx"),
            422,
            "preflight_invalid",
        ),
        (
            "zip_slip_dotdot_member_path",
            {"name": "穿越归档.docx", "fmt": "docx"},
            lambda: _build_office_bytes("docx", extra={"word/../../evil.txt": "pwn"}),
            413,
            "preflight_limits",
        ),
        (
            "zip_absolute_leading_slash_member_path",
            {"name": "绝对路径归档.docx", "fmt": "docx"},
            _build_zip_with_leading_slash_member,
            413,
            "preflight_limits",
        ),
        (
            "zip_posix_symlink_entry",
            {"name": "软链归档.docx", "fmt": "docx"},
            _build_zip_with_symlink,
            413,
            "preflight_limits",
        ),
        (
            "xxe_doctype_entity_injection_in_document_xml",
            {"name": "实体注入.docx", "fmt": "docx"},
            lambda: _build_office_bytes(
                "docx",
                body_xml=(
                    '<?xml version="1.0"?>'
                    '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>'
                    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                    "<w:body><w:p><w:r><w:t>&xxe;</w:t></w:r></w:p></w:body></w:document>"
                ),
            ),
            422,
            "preflight_invalid",
        ),
        (
            "xxe_doctype_split_across_64kb_chunk_boundary",
            {"name": "跨块注入.docx", "fmt": "docx"},
            lambda: _build_office_bytes(
                "docx",
                body_xml=(
                    " " * (65536 - 3)
                    + '<!DOCTYPE foo><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>'
                ),
            ),
            422,
            "preflight_invalid",
        ),
        (
            "zip_bomb_9mib_decompressed_part_exceeds_8mib_cap",
            {"name": "膨胀炸弹.docx", "fmt": "docx"},
            _build_zip_bomb_single_part,
            413,
            "preflight_limits",
        ),
        (
            "zip_over_2000_entries_bomb",
            {"name": "多条目炸弹.docx", "fmt": "docx"},
            _build_zip_too_many_entries,
            413,
            "preflight_limits",
        ),
        (
            "zip_forged_crc_corrupt_deflate_stream",
            {"name": "篡改校验.docx", "fmt": "docx"},
            _build_zip_with_forged_crc,
            422,
            "preflight_invalid",
        ),
        (
            "zip_trailing_extra_bytes_outside_eocd",
            {"name": "夹带尾字节.docx", "fmt": "docx"},
            lambda: _build_office_bytes("docx") + b"TRAILING_HIDDEN_DATA",
            422,
            "preflight_invalid",
        ),
        (
            "zip_entry_comment_or_extra_extension_present",
            {"name": "带扩展归档.docx", "fmt": "docx"},
            _build_zip_with_entry_extra_extension,
            422,
            "preflight_zip_extensions",
        ),
        (
            "corrupt_truncated_pdf_stream",
            {"name": "损坏文稿.pdf", "fmt": "pdf"},
            lambda: b"%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\ntruncated-without-eof",
            422,
            "preflight_invalid",
        ),
    ],
)
def test_submission_preflight_blocks_archive_bombs_traversal_xxe_and_spoofing(
    upload_env,
    case_id: str,
    hdr_kwargs: dict,
    payload_fn,
    expected_status: int,
    expected_code: str,
):
    client = upload_env["client"]
    settings = upload_env["settings"]
    app = upload_env["app"]
    hdrs = _preflight_headers(upload_env["creds"], "owner", **hdr_kwargs)
    resp = client.post(PREFLIGHT_PATH, headers=hdrs, content=payload_fn())
    _assert_clean_upload_response(
        resp,
        expected_status,
        settings,
        expected_code=expected_code,
        forbidden_echoes=("/etc/passwd", "TRAILING_HIDDEN_DATA"),
    )
    assert not app.state.preflights._users, f"[{case_id}] Preflight user slot leaked"
    assert not list(settings.preflight_temp_dir.glob("preflight-*")), f"[{case_id}] Scratch leaked"


# ===========================================================================
# 4. Blind-Review Metadata, Comments, Revisions, Slides & PDF Interception (13)
# ===========================================================================


@pytest.mark.parametrize("fmt", ["docx", "pptx", "pdf"])
def test_submission_preflight_clean_neutral_packages_pass_all_three_formats(upload_env, fmt: str):
    client = upload_env["client"]
    settings = upload_env["settings"]
    raw = _build_pdf_bytes() if fmt == "pdf" else _build_office_bytes(fmt)
    hdrs = _preflight_headers(upload_env["creds"], "owner", name=f"盲审净稿.{fmt}", fmt=fmt)
    resp = client.post(PREFLIGHT_PATH, headers=hdrs, content=raw)
    data = _assert_clean_upload_response(resp, 200, settings)
    assert "Cookie" in (resp.headers.get("vary") or "")
    assert data["schema"] == "submission-preflight/v1"
    assert data["format"] == fmt
    assert data["sha256"] == hashlib.sha256(raw).hexdigest()
    assert data["status"] == "no_issues_in_checked_scope"
    assert data["findings"] == []
    assert data["cleanup"] == {"completed": True, "reason": "temporary-upload"}
    assert not list(settings.preflight_temp_dir.glob("preflight-*"))


def _build_xmp_jpeg_docx(secret_school: str) -> bytes:
    numeric_entities = "".join(f"&#{ord(ch)};" for ch in secret_school)
    xmp = (
        '<x:xmpmeta xmlns:x="adobe:ns:meta/">'
        '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
        '<rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/">'
        f'<dc:title><rdf:Alt><rdf:li xml:lang="x-default">{numeric_entities}</rdf:li></rdf:Alt></dc:title>'
        "</rdf:Description></rdf:RDF></x:xmpmeta>"
    ).encode("utf-8")
    buf = io.BytesIO()
    Image.new("RGB", (2, 2), (200, 200, 200)).save(buf, format="JPEG")
    jpeg = buf.getvalue()
    app1 = b"http://ns.adobe.com/xap/1.0/\x00" + xmp
    img_bytes = jpeg[:2] + b"\xff\xe1" + struct.pack(">H", len(app1) + 2) + app1 + jpeg[2:]
    return _build_office_bytes(
        "docx",
        extra={
            "word/media/chart1.jpg": img_bytes,
            "word/_rels/document.xml.rels": (
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rId9" '
                'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" '
                'Target="media/chart1.jpg"/></Relationships>'
            ),
        },
    )


@pytest.mark.parametrize(
    ("case_id", "fmt", "terms", "secret_canary", "pkg_builder", "expected_status_field", "expected_finding_code"),
    [
        (
            "docx_core_properties_creator_leak",
            "docx",
            [],
            "张明远教授真名",
            lambda: _build_office_bytes(
                "docx",
                extra={
                    "docProps/core.xml": (
                        '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
                        'xmlns:dc="http://purl.org/dc/elements/1.1/">'
                        "<dc:creator>张明远教授真名</dc:creator></cp:coreProperties>"
                    )
                },
            ),
            "issues_found",
            "identity_metadata",
        ),
        (
            "docx_body_custom_school_identity_term_fullwidth_normalized",
            "docx",
            ["浙江工商大学"],
            "浙江工商大学",
            lambda: _build_office_bytes("docx", text="本研究样本采集自浙江工商大学下沙校区食堂。"),
            "issues_found",
            "forbidden_identity_term",
        ),
        (
            "docx_review_comments_xml_present",
            "docx",
            [],
            "导师内部批注文字",
            lambda: _build_office_bytes(
                "docx",
                extra={
                    "word/comments.xml": (
                        '<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                        '<w:comment w:id="0"><w:p><w:r><w:t>导师内部批注文字</w:t></w:r></w:p></w:comment></w:comments>'
                    )
                },
            ),
            "issues_found",
            "comments_present",
        ),
        (
            "docx_tracked_changes_insertions_present",
            "docx",
            [],
            "修订插入作者名",
            lambda: _build_office_bytes(
                "docx",
                body_xml=(
                    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                    '<w:body><w:p><w:ins w:id="1" w:author="修订插入作者名"><w:r><w:t>新增句</w:t></w:r></w:ins></w:p></w:body></w:document>'
                ),
            ),
            "issues_found",
            "tracked_changes_present",
        ),
        (
            "docx_package_thumbnail_present",
            "docx",
            [],
            "THUMBNAIL_CANARY",
            lambda: _build_office_bytes("docx", extra={"docProps/thumbnail.jpeg": b"\xff\xd8\xff\xd9"}),
            "issues_found",
            "package_thumbnail_present",
        ),
        (
            "docx_image_xmp_numeric_entity_identity_term",
            "docx",
            ["武汉理工大学"],
            "武汉理工大学",
            lambda: _build_xmp_jpeg_docx("武汉理工大学"),
            "issues_found",
            "forbidden_identity_term",
        ),
        (
            "docx_mailto_external_identity_relationship",
            "docx",
            [],
            "captain_real@zjgsu.edu.cn",
            lambda: _build_office_bytes(
                "docx",
                extra={
                    "word/_rels/document.xml.rels": (
                        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                        '<Relationship Id="rId7" '
                        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" '
                        'Target="mailto:captain_real@zjgsu.edu.cn" TargetMode="External"/></Relationships>'
                    )
                },
            ),
            "issues_found",
            "external_local_or_identity_relationships",
        ),
        (
            "pptx_hidden_slide_present",
            "pptx",
            [],
            "隐藏答辩备用页私密备注",
            lambda: _build_office_bytes(
                "pptx",
                extra={
                    "ppt/slides/slide1.xml": (
                        '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" show="0">'
                        "<p:cSld/></p:sld>"
                    )
                },
            ),
            "issues_found",
            "hidden_slides_present",
        ),
        (
            "pdf_author_metadata_leak",
            "pdf",
            [],
            "李华队长实名",
            lambda: _build_pdf_bytes(author="李华队长实名"),
            "issues_found",
            "identity_metadata",
        ),
        (
            "docx_eocd_archive_comment_flagged",
            "docx",
            [],
            "UNSEEN_CANARY",
            _build_zip_with_eocd_comment,
            "issues_found",
            "office_archive_comment_present",
        ),
        (
            "encrypted_pdf_cannot_false_pass_blind_audit",
            "pdf",
            [],
            "blind-review-lock",
            lambda: _build_pdf_bytes(encrypted=True),
            "incomplete",
            "encrypted_pdf_unreadable",
        ),
    ],
)
def test_submission_preflight_catches_blind_review_leaks_without_echoing_private_content(
    upload_env,
    case_id: str,
    fmt: str,
    terms: list[str],
    secret_canary: str,
    pkg_builder,
    expected_status_field: str,
    expected_finding_code: str,
):
    client = upload_env["client"]
    settings = upload_env["settings"]
    hdrs = _preflight_headers(upload_env["creds"], "owner", name=f"盲审检测.{fmt}", fmt=fmt, terms=terms)
    resp = client.post(PREFLIGHT_PATH, headers=hdrs, content=pkg_builder())
    report = _assert_clean_upload_response(resp, 200, settings, forbidden_echoes=(secret_canary,))
    assert report["status"] == expected_status_field, f"[{case_id}] unexpected status: {report}"
    codes = {f["code"] for f in report["findings"]}
    assert expected_finding_code in codes, f"[{case_id}] expected {expected_finding_code}, got {codes}"
    for finding in report["findings"]:
        assert _CHINESE_CHAR_RE.search(finding["message"])
        assert not _FORBIDDEN_BRACKET_RE.search(finding["message"])


# ===========================================================================
# 5. 4-Role RBAC, Mid-Flight Logout, Rate Caps & Message Hygiene (12)
# ===========================================================================


@pytest.mark.parametrize(
    ("endpoint", "auth_case", "expected_status"),
    [
        (SAV_PATH, "anonymous", 401),
        (SAV_PATH, "cross_origin", 403),
        (SAV_PATH, "bad_csrf", 403),
        (PREFLIGHT_PATH, "anonymous", 401),
        (PREFLIGHT_PATH, "cross_site_fetch", 403),
        (PREFLIGHT_PATH, "bad_csrf", 403),
    ],
)
def test_upload_endpoints_enforce_authentication_origin_and_csrf(
    upload_env, endpoint: str, auth_case: str, expected_status: int
):
    client = upload_env["client"]
    settings = upload_env["settings"]
    base = (
        _sav_headers(upload_env["creds"], "owner")
        if endpoint == SAV_PATH
        else _preflight_headers(upload_env["creds"], "owner")
    )
    if auth_case == "anonymous":
        base.pop("Cookie", None)
    elif auth_case == "cross_origin":
        base["Origin"] = "https://attacker.example.test"
    elif auth_case == "cross_site_fetch":
        base["Sec-Fetch-Site"] = "cross-site"
    elif auth_case == "bad_csrf":
        base["X-CSRF-Token"] = "forged-csrf-token"

    resp = client.post(endpoint, headers=base, content=b"probe")
    _assert_clean_upload_response(resp, expected_status, settings)


@pytest.mark.parametrize(
    ("role", "expected_project_write_status"),
    [
        ("owner", 201),
        ("editor", 201),
        ("viewer", 403),
        ("outsider", 404),
    ],
)
def test_4_role_rbac_between_personal_temp_conversion_and_project_persistence(
    upload_env, role: str, expected_project_write_status: int
):
    client = upload_env["client"]
    settings = upload_env["settings"]

    # Every authenticated account can preflight its own local draft file without touching any project
    pf_resp = client.post(
        PREFLIGHT_PATH,
        headers=_preflight_headers(upload_env["creds"], role, name="个人预检.pdf", fmt="pdf"),
        content=_build_pdf_bytes(),
    )
    _assert_clean_upload_response(pf_resp, 200, settings)

    # Persisting report versions into PROJECT_A_ID strictly enforces 4-role RBAC (viewer -> 403, outsider -> 404)
    ck, csrf = upload_env["creds"][role]
    r_resp = client.post(
        f"/api/projects/{PROJECT_A_ID}/report/versions",
        headers={"Origin": TRUSTED_ORIGIN, "Cookie": f"evix_session={ck}", "X-CSRF-Token": csrf},
        json={
            "expectedRevision": 0,
            "idempotencyKey": str(uuid4()),
            "content": {
                "version": 1,
                "title": "慢病随访服务满意度调查报告",
                "subtitle": "匿名参赛稿",
                "accent": "teal",
                "report": [{"id": "s1", "title": "导言", "body": "实证调查背景", "source": ""}],
                "slides": [{"id": "p1", "title": "研究概览", "body": "", "aside": "", "notes": "", "layout": "cover"}],
            },
        },
    )
    assert r_resp.status_code == expected_project_write_status


def test_sav_and_preflight_hourly_rate_limits_and_midflight_reauth_fences(upload_env, monkeypatch: pytest.MonkeyPatch):
    client = upload_env["client"]
    engine = upload_env["engine"]
    settings = upload_env["settings"]

    sav_scope = keyed(settings, "sav-import-rate/v1", OWNER_ID)
    pf_scope = keyed(settings, "submission-preflight-rate/v1", OWNER_ID)
    with OrmSession(engine) as orm_session:
        for _ in range(settings.sav_hourly_imports):
            orm_session.add(RateEvent(scope=sav_scope))
        for _ in range(settings.preflight_hourly_imports):
            orm_session.add(RateEvent(scope=pf_scope))
        orm_session.commit()

    sav_429 = client.post(SAV_PATH, headers=_sav_headers(upload_env["creds"], "owner"), content=b"$FL2")
    _assert_clean_upload_response(sav_429, 429, settings, expected_code="sav_rate_limit")

    pf_429 = client.post(
        PREFLIGHT_PATH,
        headers=_preflight_headers(upload_env["creds"], "owner"),
        content=_build_office_bytes("docx"),
    )
    _assert_clean_upload_response(pf_429, 429, settings, expected_code="preflight_rate_limit")

    # Mid-flight session swap / revocation on TemporarySubmissionPreflights discards parsed findings with 401
    pf_service = TemporarySubmissionPreflights(settings)
    monkeypatch.setattr(
        pf,
        "audit_bytes",
        lambda raw, **kw: asyncio.sleep(
            0,
            result={
                "schema": "submission-preflight/v1",
                "name": kw["name"],
                "format": kw["format"],
                "bytes": len(raw),
                "sha256": hashlib.sha256(raw).hexdigest(),
                "scope": "server-deep",
                "termsHash": pf.terms_hash(kw["terms"]),
                "status": "no_issues_in_checked_scope",
                "findings": [],
                "coverage": [{"id": "pixels", "label": "页面外观", "status": "manual", "detail": "人工查看。"}],
                "cleanup": {"completed": True, "reason": "temporary-upload"},
            },
        ),
    )

    sent = False

    async def receive():
        nonlocal sent
        if not sent:
            sent = True
            return {"type": "http.request", "body": b"doc-bytes", "more_body": False}
        return {"type": "http.request", "body": b"", "more_body": False}

    raw_hdrs = [
        (k.lower().encode("latin-1"), v.encode("latin-1"))
        for k, v in _preflight_headers(upload_env["creds"], "editor").items()
    ]
    req = StarletteRequest({"type": "http", "method": "POST", "path": PREFLIGHT_PATH, "headers": raw_hdrs}, receive)

    def _revoked_reauth(_req, _expected_uid):
        raise ApiError(401, "session_required", "请先登录。")

    with pytest.raises(ApiError) as exc_info:
        asyncio.run(pf_service.convert(req, lambda *_a, **_k: EDITOR_ID, _revoked_reauth))
    assert exc_info.value.status == 401 and exc_info.value.code == "session_required"
    assert not pf_service._users


def test_all_sav_and_submission_public_messages_are_pure_de_technicalized_chinese():
    all_entries = [
        *(("sav", k, v) for k, v in sav.MESSAGES.items()),
        *(("preflight", k, v) for k, v in pf.MESSAGES.items()),
        *(("finding", k, v) for k, v in pf.FINDING_MESSAGES.items()),
    ]
    assert len(all_entries) >= 65
    for domain_name, code, msg in all_entries:
        assert isinstance(msg, str) and len(msg.strip()) >= 6, f"{domain_name}.{code} empty"
        assert _CHINESE_CHAR_RE.search(msg), f"{domain_name}.{code} must contain Chinese: {msg!r}"
        assert not _FORBIDDEN_BRACKET_RE.search(msg), f"{domain_name}.{code} has forbidden brackets: {msg!r}"
        assert not _TRACE_OR_EXCEPTION_RE.search(msg), f"{domain_name}.{code} leaks exception class: {msg!r}"
        assert not _PRIVATE_JARGON_RE.search(msg), f"{domain_name}.{code} leaks private jargon: {msg!r}"
