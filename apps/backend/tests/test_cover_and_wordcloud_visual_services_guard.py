"""Permanent CI guard #36 (CI-BE-36) for cover assembly, word-cloud rendering, page art, and report visuals (Wave 32).

Verifies across `cover_assembly.py`, `word_cloud_render.py`, `page_art.py`, `report_visuals.py`,
and their HTTP endpoints (`/api/reports/cover-assemble`, `/api/reports/wordcloud`, `/api/projects/{id}/report*`):
1. PNG/JPEG/SVG magic bytes, A4 header-level pixel geometry (`1000x1414`), XML well-formedness,
   cubic Bézier glyph curves, and byte-for-byte deterministic output for identical inputs/seeds.
2. Rejection and neutralization of malicious SVG/XXE (`<!DOCTYPE ... <!ENTITY ...>`), `<script>` /
   `<foreignObject>` / external `<image>` SSRF tags, preset path traversal (`../../etc/passwd`),
   SSRF URLs in base64 fields, corrupt archives, and oversized payloads/dimensions (`413` / `422`).
3. Zero CJK square/corner brackets (`[\u3010\u3011\u300c\u300d\u300e\u300f]`) on rendered cover titles,
   team labels, word-cloud top terms, and notes, plus automatic 17th-edition & blind-review sanitization.
4. Full 4-role RBAC (`owner`, `editor`, `viewer`, `outsider`), unauthenticated (`401`), CSRF /
   cross-origin (`403`), and optimistic concurrency CAS (`409`) on V3 visual report persistence.
5. 100% pure Chinese de-technicalized error messages (`0` `Traceback`, `0` `500` status codes).
"""
from __future__ import annotations

import ast
import base64
from copy import deepcopy
from datetime import timedelta
import hashlib
import io
import json
from pathlib import Path
import re
import socket
from uuid import uuid4
from xml.etree import ElementTree as ET

from fastapi.testclient import TestClient
from PIL import Image, ImageDraw
import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.pool import StaticPool

from evix_api.app import create_app
from infrastructure.database.models import (
    Base,
    Member,
    Project,
    Session as DbSessionModel,
    Team,
    User,
    now,
)
from infrastructure.security import keyed
from infrastructure.settings import Settings
from multi_agent.agents.writing_agent.services import (
    cover_assembly,
    page_art,
    report_visuals,
    reports as report_domain,
    word_cloud_render,
)
from multi_agent.agents.writing_agent.tools import latex as latex_tools
from shared.errors import ApiError

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
JPEG_SOI = b"\xff\xd8"

TRUSTED_ORIGIN = "http://127.0.0.1:3180"
TEAM_A_ID = "11111111-3232-4111-8111-111111111111"
TEAM_B_ID = "22222222-3232-4222-8222-222222222222"
PROJECT_A_ID = "33333333-3232-4333-8333-333333333333"

OWNER_ID = "aaaaaaaa-3232-4aaa-8aaa-aaaaaaaaaaaa"
EDITOR_ID = "dddddddd-3232-4ddd-8ddd-dddddddddddd"
VIEWER_ID = "cccccccc-3232-4ccc-8ccc-cccccccccccc"
OUTSIDER_ID = "bbbbbbbb-3232-4bbb-8bbb-bbbbbbbbbbbb"

_CHINESE_CHAR_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKET_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_INTERNAL_JARGON_RE = re.compile(
    r"\b(?:ReAct|DAG|EpistemicGraph|BYOK)\b|\bQ/A\b|Track\s*[12]",
    re.IGNORECASE,
)
_LEAK_TRACE_OR_PATH_RE = re.compile(
    r"Traceback\s*\(most recent call last\)"
    r"|File\s+\"[^\"]+\",\s*line\s+\d+"
    r"|(?:[A-Za-z]:[\\/][^\s\"'<>]+)"
    r"|(?:/(?:Users|home|var|tmp|etc|opt|private|root)/[^\s\"'<>]+)"
)
_EXCEPTION_CLASS_RE = re.compile(
    r"\b(?:ValueError|RuntimeError|TypeError|KeyError|AttributeError|OSError|ParseError"
    r"|SQLAlchemyError|IntegrityError|ValidationError|RequestValidationError|UnidentifiedImageError)\b"
)

SAMPLE_WORD_FREQS: dict[str, int] = {
    "智慧助餐服务": 46,
    "社区养老照护": 39,
    "送餐准时率": 34,
    "营养均衡搭配": 29,
    "适老化改造": 26,
    "价格可负担性": 23,
    "食品安全溯源": 20,
    "邻里互助支持": 18,
    "慢性病低盐餐": 16,
    "补贴精准发放": 14,
    "志愿者配送": 12,
    "服务满意度": 11,
}


def _header_only_png(width: int, height: int) -> bytes:
    return (
        PNG_MAGIC
        + (13).to_bytes(4, "big")
        + b"IHDR"
        + width.to_bytes(4, "big")
        + height.to_bytes(4, "big")
        + b"\x08\x02\x00\x00\x00"
        + b"\x00" * 8
    )


def _header_only_jpeg(width: int, height: int) -> bytes:
    app0 = b"\xff\xe0" + (16).to_bytes(2, "big") + b"JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"
    sof = (
        b"\xff\xc0"
        + (17).to_bytes(2, "big")
        + b"\x08"
        + height.to_bytes(2, "big")
        + width.to_bytes(2, "big")
        + b"\x03\x01\x22\x00\x02\x11\x01\x03\x11\x01"
    )
    return JPEG_SOI + app0 + sof + b"\xff\xd9"


def _real_rgb_png_bytes(width: int = 1000, height: int = 1414, rgb: tuple[int, int, int] = (242, 246, 245)) -> bytes:
    img = Image.new("RGB", (width, height), rgb)
    draw = ImageDraw.Draw(img)
    draw.rectangle((60, 760, width - 60, height - 140), fill=(21, 107, 107))
    draw.ellipse((220, 820, width - 220, height - 260), fill=(197, 155, 87))
    buf = io.BytesIO()
    img.save(buf, format="PNG", compress_level=6)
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


def _make_settings(tmp_path: Path) -> Settings:
    return Settings(
        mode="local_test",
        database_url="postgresql+psycopg://evix_user:visual_guard_pw@127.0.0.1:55432/evix_prod",
        allowed_origins=[TRUSTED_ORIGIN],
        invited_emails=[
            "owner@example.test",
            "editor@example.test",
            "viewer@example.test",
            "outsider@example.test",
        ],
        auth_secret="2b3c4d5e6f708192a3b4c5d6e7f8091a" * 2,
        keyring={"v1": "e1d2c3b4a5968778695a4b3c2d1e0ff0" * 2},
        mail_mode="fixture",
        provider_mode="fixture",
        sav_temp_dir=tmp_path / "sav-visual-guard",
        preflight_temp_dir=tmp_path / "preflight-visual-guard",
    )


def _seed_workspace(engine, settings: Settings, monkeypatch) -> dict[str, tuple[str, str]]:
    ts_naive = now().replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts_naive)

    creds = {
        "owner": ("vis-owner-cookie-1111111111", "vis-owner-csrf"),
        "editor": ("vis-editor-cookie-2222222222", "vis-editor-csrf"),
        "viewer": ("vis-viewer-cookie-3333333333", "vis-viewer-csrf"),
        "outsider": ("vis-outsider-cookie-4444444444", "vis-outsider-csrf"),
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
        for uid, (cookie_val, csrf_val) in (
            (OWNER_ID, creds["owner"]),
            (EDITOR_ID, creds["editor"]),
            (VIEWER_ID, creds["viewer"]),
            (OUTSIDER_ID, creds["outsider"]),
        ):
            conn.execute(
                DbSessionModel.__table__.insert().values(
                    user_id=uid,
                    token_hash=keyed(settings, "session/v1", cookie_val),
                    csrf=csrf_val,
                    expires_at=ts_naive + timedelta(days=30),
                    revoked_at=None,
                )
            )
        conn.execute(
            Team.__table__.insert(),
            [
                {"id": TEAM_A_ID, "name": "报告封面与词云视觉组A"},
                {"id": TEAM_B_ID, "name": "外部租户对照课题组B"},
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
                title="县域社区智慧助餐视觉规范调查",
                revision=1,
                questionnaire_revision=0,
                created_at=ts_naive,
            )
        )
    return creds


def _auth_headers(cookie_val: str, csrf_val: str, *, origin: str = TRUSTED_ORIGIN) -> dict[str, str]:
    return {
        "Origin": origin,
        "Cookie": f"evix_session={cookie_val}",
        "X-CSRF-Token": csrf_val,
    }


def _extract_error(payload: dict) -> tuple[str, str]:
    if isinstance(payload.get("error"), dict):
        err = payload["error"]
        return str(err.get("code") or ""), str(err.get("message") or "")
    return str(payload.get("code") or ""), str(payload.get("message") or payload.get("detail") or "")


def _assert_clean_chinese_error(resp, expected_status: int, expected_code: str | None = None) -> str:
    assert resp.status_code == expected_status, f"Expected {expected_status}, got {resp.status_code}: {resp.text}"
    assert resp.status_code < 500, f"Unexpected 5xx status: {resp.text}"
    assert resp.headers.get("x-content-type-options") == "nosniff"
    assert "no-store" in (resp.headers.get("cache-control") or "")

    raw_text = resp.text
    assert not _FORBIDDEN_BRACKET_RE.search(raw_text), f"Forbidden CJK brackets in error body: {raw_text}"
    assert not _INTERNAL_JARGON_RE.search(raw_text), f"Internal tech jargon leaked in error body: {raw_text}"
    assert not _LEAK_TRACE_OR_PATH_RE.search(raw_text), f"Stack trace or host path leaked: {raw_text}"
    assert not _EXCEPTION_CLASS_RE.search(raw_text), f"Python exception class leaked: {raw_text}"

    code, message = _extract_error(resp.json())
    assert message.strip(), f"Empty error message in {raw_text}"
    assert _CHINESE_CHAR_RE.search(message), f"Error message must be pure Chinese: {message!r}"
    if expected_code is not None:
        assert code == expected_code, f"Expected error code {expected_code!r}, got {code!r} ({raw_text})"
    return message


def _sample_v3_report_draft(*, cover_img: dict | None = None, figure_palette: dict | None = None, illustration_obj: dict | None = None) -> dict:
    res_hash = "b" * 64
    result_entry = {
        "id": "res-1",
        "title": "社区助餐满意度分布",
        "sourceName": "入户调查清洗数据",
        "sourceUrl": "",
        "sourceHash": "a" * 64,
        "resultHash": res_hash,
        "classification": "user_provided",
        "method": "frequency",
        "n": 120,
        "total": 120,
        "headers": ["评价等级", "人数"],
        "rows": [["满意", 84], ["一般", 24], ["有待改进", 12]],
        "metrics": [{"label": "有效样本", "value": 120}],
        "warnings": [],
    }
    bar_fig = {
        "schema": "ReportFigure/v1",
        "id": "fig-bar-1",
        "resultId": "res-1",
        "resultHash": res_hash,
        "kind": "bar",
        "title": "受访老年居民助餐满意度分布",
        "xLabel": "评价等级",
        "yLabel": "人数",
        "note": "数据来源于样本县入户调查有效问卷。",
        "n": 120,
        "labels": ["满意", "一般", "有待改进"],
        "series": [{"name": "受访人数", "values": [84, 24, 12]}],
        "bins": [],
        "boxes": [],
        "table": {"headers": ["评价等级", "人数"], "rows": [["满意", 84], ["一般", 24], ["有待改进", 12]]},
        "style": {"decimals": 0, "showLabels": True, "showGrid": True, "showBorder": False},
    }
    draft: dict = {
        "version": 3,
        "title": "县域社区智慧助餐服务满意度调查报告",
        "subtitle": "基于多阶段分层随机样本的实证分析",
        "accent": "teal",
        "visualStyle": {"schema": "ProjectVisualStyle/v1", "paletteId": "teal", "version": 1},
        "figures": [bar_fig],
        "quality": {"version": 1, "results": [result_entry], "findings": []},
        "report": [
            {
                "id": "sec-1",
                "title": "一、调查结论与图表分析",
                "body": "调查显示受访居民对社区智慧助餐整体评价较高。",
                "source": "",
                "blocks": [
                    {
                        "id": "blk-1",
                        "kind": "chart",
                        "text": "受访老年居民助餐满意度分布",
                        "evidenceId": "res-1",
                        "valueColumn": 1,
                        "figureId": "fig-bar-1",
                    }
                ],
            }
        ],
        "slides": [
            {
                "id": "sld-1",
                "title": "核心实证发现",
                "body": "整体满意度达七成",
                "aside": "",
                "notes": "汇报摘要",
                "layout": "chart",
                "objects": [
                    {
                        "id": "obj-1",
                        "kind": "chart",
                        "figureId": "fig-bar-1",
                        "evidenceId": "res-1",
                        "x": 8,
                        "y": 14,
                        "width": 84,
                        "height": 72,
                        "rotation": 0,
                        "opacity": 1,
                        "locked": False,
                        "groupId": "",
                        "text": "",
                        "fontSize": 16,
                        "color": "#156B6B",
                        "align": "left",
                        "valueColumn": 1,
                        "chartType": "bar",
                        "assetId": "",
                        "shape": "rect",
                    }
                ],
            }
        ],
    }
    if cover_img is not None:
        draft["coverImage"] = deepcopy(cover_img)
    if figure_palette is not None:
        draft["figurePalette"] = deepcopy(figure_palette)
    if illustration_obj is not None:
        ill = deepcopy(illustration_obj)
        ill["id"] = "ill-wc-1"
        ill["resultId"] = "res-1"
        draft["illustrations"] = [ill]
    return draft


@pytest.fixture(scope="module")
def shared_visual_artifacts() -> dict:
    backdrop_png = _real_rgb_png_bytes(1000, 1414, (240, 245, 244))
    backdrop_b64 = base64.b64encode(backdrop_png).decode("ascii")
    assembled = cover_assembly.assemble_cover_request(
        {
            "referenceBase64": f"data:image/png;base64,{backdrop_b64}",
            "backdropBase64": backdrop_b64,
            "title": "银发智守：社区助餐满意度与可持续运营机制调查",
            "subtitle": "基于多阶段分层抽样的实证研究",
            "typographyStyle": "sculpted_orbit",
        }
    )
    wc = word_cloud_render.render_dense_wordcloud(
        {
            "frequencies": SAMPLE_WORD_FREQS,
            "shape": "heart",
            "maxWords": 60,
            "seed": 42,
            "resultId": "res-1",
        }
    )
    return {
        "backdrop_png": backdrop_png,
        "backdrop_b64": backdrop_b64,
        "assembled": assembled,
        "wordcloud": wc,
    }


@pytest.fixture
def visual_http_env(tmp_path: Path, monkeypatch):
    engine = _make_sqlite_engine()
    settings = _make_settings(tmp_path)
    creds = _seed_workspace(engine, settings, monkeypatch)
    app = create_app(settings=settings, engine=engine)
    with TestClient(app, raise_server_exceptions=False) as client:
        yield {"client": client, "creds": creds, "engine": engine, "settings": settings}
    engine.dispose()


# ---------------------------------------------------------------------------
# 1. Cover Assembly SVG XML Validity, PNG Magic, Determinism & Bracket Hygiene (14 cases)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("style", cover_assembly.COVER_TYPOGRAPHY_STYLES)
def test_cover_typography_svg_xml_validity_bezier_paths_and_zero_banned_brackets(style: str):
    typo_prompt = page_art.build_cover_typography_prompt(
        {
            "title": "\u3010核心课题\u3011银发\u300c智守\u300d：\u300e社区助餐\u300f满意度调查",
            "subtitle": "\u3010副标题\u3011基于分层抽样的实证研究",
            "teamName": "\u3010复旦大学\u3011\u300c张伟\u300d测试调研队",
        }
    )
    assert not _FORBIDDEN_BRACKET_RE.search(typo_prompt)
    assert "复旦大学" not in typo_prompt

    svg = cover_assembly.generate_vector_art_typography_svg(
        title="银发“智”守：社区老年人智慧助餐满意度与运营机制调查",
        subtitle="基于多阶段分层抽样的实证研究",
        competition_name="“正大杯”第十七届全国大学生市场调查与分析大赛",
        team_name="\u3010复旦大学\u3011\u300c张伟\u300d测试调研队",
        typography_style=style,
    )
    root = ET.fromstring(svg)
    assert root.tag.endswith("svg")
    assert root.attrib.get("viewBox") == "0 0 1000 1414"
    assert root.attrib.get("fill") == "none"
    assert not _FORBIDDEN_BRACKET_RE.search(svg), f"Rendered SVG leaked banned brackets for style={style}"
    assert "复旦大学" not in svg
    assert "“益普索杯”第十七届全国大学生市场调查与分析大赛" in svg
    assert '<path d="M ' in svg

    for elem in root.iter():
        tag_local = elem.tag.split("}")[-1]
        assert tag_local not in ("script", "foreignObject", "iframe")
        if tag_local == "rect":
            w = float(elem.attrib.get("width", "0"))
            h = float(elem.attrib.get("height", "0"))
            assert not (w >= 950 and h >= 1350), "Typography SVG must remain background-free"


def test_cover_assemble_http_modes_produce_valid_png_magic_headers_and_v3_palette(visual_http_env, shared_visual_artifacts):
    client: TestClient = visual_http_env["client"]
    b64_bg = shared_visual_artifacts["backdrop_b64"]

    for mode in ("layered_assembly", "direct_illustrated"):
        resp = client.post(
            "/api/reports/cover-assemble",
            headers={"Origin": TRUSTED_ORIGIN},
            json={
                "mode": mode,
                "referenceBase64": f"data:image/png;base64,{b64_bg}",
                "backdropBase64": b64_bg if mode == "layered_assembly" else "",
                "title": "数智助餐：“社区老年食堂”可持续供给与价格感知调查",
                "subtitle": "基于三县十二社区样本的实证检验",
                "teamName": "\u3010南京大学\u3011\u300c李明\u300d调研队",
                "note": "\u3010封面说明\u3011出版级艺术封面",
                "typographyStyle": "editorial_serif",
            },
        )
        assert resp.status_code == 200, resp.text
        assert "no-store" in (resp.headers.get("cache-control") or "")
        assert resp.headers.get("x-content-type-options") == "nosniff"
        body = resp.json()
        assert body["ok"] is True
        assert body["mode"] == mode
        assert body["width"] == 1000 and body["height"] == 1414
        assert not _FORBIDDEN_BRACKET_RE.search(json.dumps(body["textSpec"], ensure_ascii=False))
        assert not _FORBIDDEN_BRACKET_RE.search(body["vectorTypographySvg"])
        assert not _FORBIDDEN_BRACKET_RE.search(body["coverImage"]["note"])
        assert "南京大学" not in body["vectorTypographySvg"]

        raw_png = page_art.cover_image_bytes(body["coverImage"])
        assert raw_png.startswith(PNG_MAGIC)
        assert page_art.image_size(raw_png, "image/png") == (1000, 1414)
        assert len(raw_png) == body["byteLength"] <= 1_000_000

        palette = body["figurePalette"]
        assert palette["schema"] == "FigurePalette/v1"
        for color_key in ("primary", "secondary", "opposite"):
            assert re.fullmatch(r"#[0-9A-F]{6}", palette[color_key])


def test_cover_assemble_deterministic_byte_for_byte_output(shared_visual_artifacts):
    bg_bytes = shared_visual_artifacts["backdrop_png"]
    spec = {
        "title": "县域社区智慧助餐服务满意度调查",
        "subtitle": "基于分层随机抽样的实证研究",
        "typographyStyle": "modern_geometric",
    }
    svg_1 = cover_assembly.generate_vector_art_typography_svg(
        title=spec["title"],
        subtitle=spec["subtitle"],
        typography_style=spec["typographyStyle"],
    )
    svg_2 = cover_assembly.generate_vector_art_typography_svg(
        title=spec["title"],
        subtitle=spec["subtitle"],
        typography_style=spec["typographyStyle"],
    )
    assert svg_1 == svg_2

    png_1 = cover_assembly.assemble_cover_from_layers(bg_bytes, svg_1)
    png_2 = cover_assembly.assemble_cover_from_layers(bg_bytes, svg_2)
    assert hashlib.sha256(png_1).hexdigest() == hashlib.sha256(png_2).hexdigest()


@pytest.mark.parametrize(
    ("raw_spec", "expected_check"),
    [
        (
            {"title": '银发"智"守：社区助餐调查', "teamName": "\u3010浙江大学\u3011公共管理学院\u300c实践队\u300d"},
            lambda s: "浙江大学" not in s["teamName"] and "“智”" in s["mainTitle"] and not _FORBIDDEN_BRACKET_RE.search(s["teamLabel"]),
        ),
        (
            {"title": "低空物流配送意愿调查", "teamName": "王晓华"},
            lambda s: s["teamName"] != "王晓华" and s["teamName"].endswith("调研队"),
        ),
        (
            {"title": "社区助餐人工智能大语言模型教学模拟市场调查与统计分析报告"},
            lambda s: "大语言模型" not in s["mainTitle"] and "教学模拟" not in s["mainTitle"] and "市场调查与统计分析报告" not in s["mainTitle"],
        ),
        (
            {"title": "县域消费调查", "competitionName": "“正大杯”第十七届全国大学生市场调查与分析大赛"},
            lambda s: s["competitionName"] == "“益普索杯”第十七届全国大学生市场调查与分析大赛",
        ),
        (
            {"title": "县域消费调查", "competitionName": "“正大杯”第十六届全国大学生市场调查与分析大赛"},
            lambda s: s["competitionName"] == "“正大杯”第十六届全国大学生市场调查与分析大赛",
        ),
        (
            {"title": "茶饮消费偏好调查", "titleLayout": "vertical"},
            lambda s: s["titleLayout"] == "vertical" and s["teamLabel"].startswith("参赛团队："),
        ),
    ],
)
def test_normalize_cover_text_spec_and_blind_safe_team_sanitization(raw_spec: dict, expected_check):
    normalized = page_art.normalize_cover_text_spec(raw_spec)
    serialized = json.dumps(normalized, ensure_ascii=False)
    assert not _FORBIDDEN_BRACKET_RE.search(serialized)
    assert expected_check(normalized), f"Unexpected normalized spec: {normalized}"


# ---------------------------------------------------------------------------
# 2. Malicious SVG / XXE / HTML / Path-Traversal / SSRF & Size Rejections (14 cases)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("attack_id", "payload", "expected_status", "expected_code"),
    [
        ("preset_traversal_unix", {"referencePreset": "../../../etc/passwd"}, 422, "invalid_preset"),
        ("preset_traversal_win", {"backdropPreset": "..\\..\\Windows\\win.ini"}, 422, "invalid_preset"),
        ("preset_ssrf_metadata_url", {"referencePreset": "http://169.254.169.254/latest/meta-data/"}, 422, "invalid_preset"),
        ("backdrop_ssrf_url_in_b64", {"backdropBase64": "https://127.0.0.1:8443/internal.png"}, 422, "invalid_image_data"),
        ("nonexistent_preset_code", {"referencePreset": "z99"}, 422, "preset_not_found"),
        ("invalid_pipeline_mode", {"mode": "shell_exec_mode"}, 422, "invalid_mode"),
        ("invalid_typography_style", {"typographyStyle": "injected_font_style"}, 422, "invalid_typography_style"),
        ("corrupt_base64_string", {"backdropBase64": "@@@not_valid_base64@@@"}, 422, "invalid_image_data"),
        (
            "html_script_masquerading_as_png",
            {"backdropBase64": base64.b64encode(b"<html><script>alert(1)</script></html>" * 4).decode("ascii")},
            422,
            "invalid_backdrop_image",
        ),
        (
            "svg_xxe_external_entity",
            {
                "backdropPreset": "f",
                "vectorTypographySvg": (
                    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1414">'
                    '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>'
                    "<text x=\"100\" y=\"100\">&xxe;</text></svg>"
                ),
            },
            422,
            "invalid_svg",
        ),
        (
            "svg_malformed_unclosed_xml",
            {"backdropPreset": "f", "vectorTypographySvg": '<svg viewBox="0 0 1000 1414"><g><path d="M 0 0"</svg>'},
            422,
            "invalid_svg",
        ),
        ("unexpected_injected_field", {"evilExtraKey": "payload"}, 422, "invalid_input"),
    ],
)
def test_cover_assemble_rejects_malicious_traversal_svg_xxe_ssrf_and_corrupt_inputs(
    visual_http_env,
    attack_id: str,
    payload: dict,
    expected_status: int,
    expected_code: str,
):
    client: TestClient = visual_http_env["client"]
    resp = client.post("/api/reports/cover-assemble", headers={"Origin": TRUSTED_ORIGIN}, json=payload)
    _assert_clean_chinese_error(resp, expected_status, expected_code)


def test_cover_svg_rasterizer_neutralizes_script_foreignobject_and_external_image_tags_offline(monkeypatch):
    def _forbid_socket(*_args, **_kwargs):
        raise AssertionError("Cover SVG rasterizer must never initiate outbound network sockets")

    monkeypatch.setattr(socket, "create_connection", _forbid_socket)

    hostile_svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1414">'
        "<script>fetch('http://169.254.169.254/latest/meta-data/')</script>"
        '<foreignObject width="500" height="500"><iframe src="http://127.0.0.1:9000/pwn"/></foreignObject>'
        '<image href="http://127.0.0.1:9000/ssrf.png" x="0" y="0" width="200" height="200"/>'
        '<rect x="100" y="100" width="80" height="40" fill="#0F766E"/>'
        "</svg>"
    )
    rgba = cover_assembly.rasterize_vector_typography_svg(hostile_svg, scale=1)
    assert rgba.size == (1000, 1414)
    assert rgba.getpixel((10, 10))[3] == 0
    assert rgba.getpixel((120, 120))[3] == 255


def test_cover_assemble_enforces_16mb_envelope_cap_413_media_type_415_and_cross_site_403(visual_http_env):
    client: TestClient = visual_http_env["client"]

    cross_site = client.post(
        "/api/reports/cover-assemble",
        headers={"Sec-Fetch-Site": "cross-site"},
        json={"referencePreset": "f"},
    )
    _assert_clean_chinese_error(cross_site, 403, "origin_forbidden")

    wrong_ct = client.post(
        "/api/reports/cover-assemble",
        headers={"Content-Type": "text/xml"},
        content=b"<cover/>",
    )
    _assert_clean_chinese_error(wrong_ct, 415, "unsupported_media_type")

    oversized_header = client.post(
        "/api/reports/cover-assemble",
        headers={"Content-Type": "application/json", "Content-Length": "16000001"},
        content=b"{}",
    )
    _assert_clean_chinese_error(oversized_header, 413, "payload_too_large")


# ---------------------------------------------------------------------------
# 3. Word-Cloud Determinism, PNG Magic, Dual-Axis Silhouettes & Security (15 cases)
# ---------------------------------------------------------------------------


def test_wordcloud_deterministic_seed_produces_identical_png_and_distinct_seed_varies(visual_http_env):
    client: TestClient = visual_http_env["client"]
    payload = {
        "frequencies": SAMPLE_WORD_FREQS,
        "shape": "shield",
        "palette": "teal",
        "maxWords": 50,
        "seed": 2026,
        "note": "\u3010调查备注\u3011受访老年居民开放题反馈词云",
    }

    r1 = client.post("/api/reports/wordcloud", json=payload)
    r2 = client.post("/api/reports/wordcloud", json=payload)
    assert r1.status_code == 200 and r2.status_code == 200
    b1, b2 = r1.json(), r2.json()
    assert b1["data"] == b2["data"], "Identical seed & frequencies must yield byte-identical PNG output"
    assert b1["topTerms"] == b2["topTerms"]
    assert not _FORBIDDEN_BRACKET_RE.search(b1["note"])

    png_raw = base64.b64decode(b1["data"])
    assert png_raw.startswith(PNG_MAGIC)
    assert page_art.image_size(png_raw, "image/png") == (1280, 720)
    assert b1["byteLength"] == len(png_raw) <= 500_000

    r_diff = client.post("/api/reports/wordcloud", json={**payload, "seed": 77})
    assert r_diff.status_code == 200
    assert r_diff.json()["data"] != b1["data"]


def test_wordcloud_paired_bar_mode_and_jieba_text_segmentation_hygiene():
    raw_text = (
        "社区助餐食堂的送餐准时率很高，营养均衡搭配合理，价格实惠亲民。"
        "希望增加慢性病低盐餐与适老化餐桌改造，提升食品安全溯源透明度。"
        "\u3010教学模拟\u3011\u300c人工智能\u300d大模型随机种子合成数据。"
    ) * 6
    out = word_cloud_render.render_dense_wordcloud(
        {
            "text": raw_text,
            "topic": "社区老年助餐服务调查",
            "pairedBar": True,
            "seed": 11,
            "note": "\u3010AI生成\u3011开放式访谈高频词配对条形图",
        }
    )
    assert out["ok"] is True
    assert out["pairedBar"] is True
    assert out["widthPx"] == 1400 and out["heightPx"] == 680
    raw_png = base64.b64decode(out["data"])
    assert raw_png.startswith(PNG_MAGIC)
    assert page_art.image_size(raw_png, "image/png") == (1400, 680)
    assert not _FORBIDDEN_BRACKET_RE.search(out["note"])
    assert "AI" not in out["note"]
    terms_joined = " ".join(item["term"] for item in out["topTerms"])
    assert not _FORBIDDEN_BRACKET_RE.search(terms_joined)
    for banned in ("教学模拟", "人工智能", "大模型", "随机种子"):
        assert banned not in terms_joined


@pytest.mark.parametrize(
    ("topic_text", "expected_persona_shape", "expected_artifact_shape"),
    [
        ("银发长者智能穿戴健康监测手表调查", "elder_portrait", "smart_watch"),
        ("县域低空经济无人机植保物流配送调查", "city_skyline", "drone_wing"),
        ("城市青年伴侣动物宠物医疗消费调查", "paw_care", "heart"),
        ("非遗历史文化街区博物馆数字化展陈调查", "museum_arch", "book_scroll"),
        ("社区生鲜前置仓即时零售骑手履约调查", "cloud", "delivery_box"),
        ("新式现制茶饮健康配方消费偏好调查", "cloud", "teacup_leaf"),
    ],
)
def test_wordcloud_topic_silhouette_dual_axis_association_matrix(
    topic_text: str,
    expected_persona_shape: str,
    expected_artifact_shape: str,
):
    pairs = word_cloud_render.associate_topic_silhouettes(topic_text)
    assert len(pairs) == 2
    assert pairs[0]["axis"] == "persona" and pairs[0]["shape"] == expected_persona_shape
    assert pairs[1]["axis"] == "artifact" and pairs[1]["shape"] == expected_artifact_shape
    for item in pairs:
        assert not _FORBIDDEN_BRACKET_RE.search(item["label"])
        assert not _FORBIDDEN_BRACKET_RE.search(item["focus"])


@pytest.mark.parametrize(
    ("case_name", "payload", "headers", "expected_status", "expected_code"),
    [
        (
            "only_stopwords_and_meta_terms",
            {"frequencies": {"的": 50, "了": 30, "教学模拟": 99, "人工智能": 88}},
            {},
            422,
            "empty_wordcloud",
        ),
        (
            "too_many_frequency_entries_401",
            {"frequencies": {f"词条{i}": i + 1 for i in range(401)}},
            {},
            422,
            "too_many_terms",
        ),
        (
            "oversized_raw_text_48005_chars",
            {"text": "社区助餐服务调查" * 6001},
            {},
            422,
            "invalid_input",
        ),
        (
            "non_boolean_paired_bar",
            {"frequencies": SAMPLE_WORD_FREQS, "pairedBar": "yes"},
            {},
            422,
            "invalid_paired_bar",
        ),
        (
            "corrupt_mask_html_payload",
            {
                "frequencies": SAMPLE_WORD_FREQS,
                "maskBase64": base64.b64encode(b"<svg><script>alert(1)</script></svg>").decode("ascii"),
            },
            {},
            422,
            None,
        ),
        (
            "oversized_envelope_4mb",
            {},
            {"Content-Type": "application/json", "Content-Length": "4000001"},
            413,
            "payload_too_large",
        ),
        (
            "cross_site_sec_fetch",
            {"frequencies": SAMPLE_WORD_FREQS},
            {"Sec-Fetch-Site": "cross-site"},
            403,
            "origin_forbidden",
        ),
    ],
)
def test_wordcloud_rejects_malicious_masks_empty_terms_oversized_inputs_and_cross_site(
    visual_http_env,
    case_name: str,
    payload: dict,
    headers: dict,
    expected_status: int,
    expected_code: str | None,
):
    assert word_cloud_render._mask_asset_path("../../etc/passwd") is None
    assert word_cloud_render._mask_asset_path("..\\windows\\system32") is None

    client: TestClient = visual_http_env["client"]
    resp = client.post("/api/reports/wordcloud", headers=headers, json=payload)
    _assert_clean_chinese_error(resp, expected_status, expected_code)


# ---------------------------------------------------------------------------
# 4. Page Art Header Geometry, Byte Caps & Crisp Frame Retraction (12 cases)
# ---------------------------------------------------------------------------


def _make_cover_obj(raw: bytes | None = None, mime: str = "image/png", width: int = 1000, height: int = 1414, **overrides) -> dict:
    raw_bytes = _header_only_png(width, height) if raw is None else raw
    obj = {
        "schema": "CoverImage/v1",
        "mime": mime,
        "data": base64.b64encode(raw_bytes).decode("ascii"),
        "widthPx": width,
        "heightPx": height,
        "note": "研究报告A4艺术封面",
    }
    obj.update(overrides)
    return obj


def _make_ill_obj(raw: bytes | None = None, mime: str = "image/png", width: int = 1280, height: int = 720, **overrides) -> dict:
    raw_bytes = _header_only_png(width, height) if raw is None else raw
    obj = {
        "schema": "SectionIllustration/v1",
        "id": "ill-1",
        "resultId": "res-1",
        "mime": mime,
        "data": base64.b64encode(raw_bytes).decode("ascii"),
        "widthPx": width,
        "heightPx": height,
        "note": "章节主题词云配图",
    }
    obj.update(overrides)
    return obj


@pytest.mark.parametrize(
    ("bad_case", "validator_fn", "bad_payload"),
    [
        ("cover_spoofed_declared_width", page_art.cover_image_bytes, _make_cover_obj(widthPx=1200)),
        ("cover_square_non_a4_aspect", page_art.cover_image_bytes, _make_cover_obj(raw=_header_only_png(1000, 1000), width=1000, height=1000)),
        ("cover_below_min_width_700", page_art.cover_image_bytes, _make_cover_obj(raw=_header_only_png(700, 990), width=700, height=990)),
        ("cover_above_max_side_6200", page_art.cover_image_bytes, _make_cover_obj(raw=_header_only_png(4500, 6364), width=4500, height=6364)),
        ("cover_mime_magic_mismatch", page_art.cover_image_bytes, _make_cover_obj(raw=_header_only_jpeg(1000, 1414), mime="image/png")),
        ("cover_exceeds_1mb_cap", page_art.cover_image_bytes, _make_cover_obj(raw=_header_only_png(1000, 1414) + b"\x00" * 1_000_010)),
        (
            "frame_rejects_jpeg_mime",
            page_art.frame_image_bytes,
            {**_make_cover_obj(raw=_header_only_jpeg(1000, 1414), mime="image/jpeg"), "schema": "FrameImage/v1"},
        ),
        (
            "frame_exceeds_600kb_cap",
            page_art.frame_image_bytes,
            {**_make_cover_obj(raw=_header_only_png(1000, 1414) + b"\x00" * 600_010), "schema": "FrameImage/v1"},
        ),
        ("illustration_newline_in_note", page_art.section_illustration_bytes, _make_ill_obj(note="第一行\n第二行注入")),
        ("illustration_exceeds_650kb_cap", page_art.section_illustration_bytes, _make_ill_obj(raw=_header_only_png(1280, 720) + b"\x00" * 650_010)),
    ],
)
def test_page_art_cover_frame_and_illustration_header_and_size_rejections(bad_case: str, validator_fn, bad_payload: dict):
    with pytest.raises(ApiError):
        validator_fn(bad_payload)


def test_page_art_crisp_frame_retraction_clears_text_and_page_number_zones_with_zero_blur():
    w, h = 210, 297
    buf = bytearray(b"\xff\xff\xff\xff" * (w * h))
    for y in range(8, 44):
        for x in range(8, 42):
            idx = (y * w + x) * 4
            buf[idx : idx + 4] = bytes((21, 107, 107, 255))

    retracted = page_art.retract_frame_rgba_crisply(buf, w, h)
    for zone in page_art.FRAME_CLEAR_ZONES_MM:
        for y in range(int(zone["y0"]), int(zone["y1"])):
            for x in range(int(zone["x0"]), int(zone["x1"])):
                assert retracted[(y * w + x) * 4 + 3] == 0
    blur_alphas = [retracted[i + 3] for i in range(0, len(retracted), 4) if 0 < retracted[i + 3] < 255]
    assert blur_alphas == []


def test_page_art_latex_cover_and_frame_preamble_integration():
    cov = _make_cover_obj()
    frm = {**_make_cover_obj(), "schema": "FrameImage/v1", "note": "内页装饰页框"}
    opts = {"part": "main", "includeCover": True, "includeToc": True, "firstLineChars": 2, "numberPages": True}

    tex_src = latex_tools.build_source("助餐调查", "实证研究", r"\section{引言}正文。\par", opts, cover_image=cov, frame_image=frm)
    assert "{cover-image.png}" in tex_src
    assert "{frame-image.png}" in tex_src
    assert tex_src.index(r"\end{titlepage}") < tex_src.index(r"\ReportFrameImagetrue")


# ---------------------------------------------------------------------------
# 5. `report_visuals.py` Figure, Frame & Illustration Tamper Matrix (12 cases)
# ---------------------------------------------------------------------------


def test_validate_report_visuals_accepts_clean_v3_draft_without_mutation(shared_visual_artifacts):
    draft = _sample_v3_report_draft(
        cover_img=shared_visual_artifacts["assembled"]["coverImage"],
        figure_palette=shared_visual_artifacts["assembled"]["figurePalette"],
        illustration_obj=shared_visual_artifacts["wordcloud"]["illustration"],
    )
    snapshot_before = deepcopy(draft)
    validated = report_visuals.validate_report_visuals(draft)
    assert validated is draft
    assert draft == snapshot_before


@pytest.mark.parametrize(
    ("tamper_id", "mutator", "expected_code"),
    [
        ("v2_smuggling_visual_style", lambda d: d.update(version=2), None),
        (
            "simultaneous_report_frame_and_frame_image",
            lambda d: d.update(
                frameImage={**_make_cover_obj(), "schema": "FrameImage/v1"},
                reportFrame=None,
            ),
            None,
        ),
        ("stale_figure_result_hash", lambda d: d["figures"][0].update(resultHash="c" * 64), "figure_result_stale"),
        ("stale_figure_sample_size_n", lambda d: d["figures"][0].update(n=999), "figure_result_stale"),
        ("inline_svg_smuggled_on_figure", lambda d: d["figures"][0].update(svg="<svg><script/></svg>"), None),
        ("raw_respondent_rows_on_figure", lambda d: d["figures"][0].update(rawRows=[["张三", 65]]), None),
        (
            "histogram_discontinuous_bins",
            lambda d: d["figures"][0].update(
                kind="histogram",
                bins=[{"start": 0, "end": 5, "count": 60}, {"start": 6, "end": 10, "count": 60}],
            ),
            None,
        ),
        (
            "boxplot_inverted_quartiles",
            lambda d: d["figures"][0].update(
                kind="boxplot",
                boxes=[{"label": "组1", "low": 1, "q1": 8, "median": 5, "q3": 9, "high": 10}],
            ),
            None,
        ),
        (
            "percent_stacked_zero_column_sum",
            lambda d: d["figures"][0].update(
                kind="percent_stacked",
                series=[{"name": "A", "values": [0, 10, 20]}],
            ),
            None,
        ),
        (
            "figure_palette_lowercase_or_css_injection",
            lambda d: d.update(
                figurePalette={
                    "schema": "FigurePalette/v1",
                    "primary": "#156b6b",
                    "secondary": "#C59B57",
                    "opposite": "#A63A2E",
                    "source": "cover",
                }
            ),
            None,
        ),
        (
            "illustration_dangling_result_id",
            lambda d: d.update(illustrations=[_make_ill_obj(resultId="non-existent-result")]),
            None,
        ),
    ],
)
def test_validate_report_visuals_tamper_rejection_matrix(tamper_id: str, mutator, expected_code: str | None):
    draft = _sample_v3_report_draft()
    mutator(draft)
    with pytest.raises(ApiError) as exc_info:
        report_visuals.validate_report_visuals(draft)
    if expected_code is not None:
        assert exc_info.value.code == expected_code, tamper_id
        assert not _FORBIDDEN_BRACKET_RE.search(exc_info.value.message)


# ---------------------------------------------------------------------------
# 6. Project Report V3 Visual Endpoints 4-Role RBAC, CAS & Source Audit (7 cases)
# ---------------------------------------------------------------------------


def test_report_visual_endpoints_unauthenticated_401_and_csrf_origin_403(visual_http_env):
    client: TestClient = visual_http_env["client"]
    owner_cookie, owner_csrf = visual_http_env["creds"]["owner"]
    draft = _sample_v3_report_draft()
    fake_vid = str(uuid4())

    protected_routes = [
        ("GET", f"/api/projects/{PROJECT_A_ID}/report", None),
        ("GET", f"/api/projects/{PROJECT_A_ID}/report/versions", None),
        ("GET", f"/api/projects/{PROJECT_A_ID}/report/versions/{fake_vid}", None),
        ("GET", f"/api/projects/{PROJECT_A_ID}/report/ai-usage", None),
        (
            "POST",
            f"/api/projects/{PROJECT_A_ID}/report/versions",
            {"content": draft, "expectedRevision": 0, "idempotencyKey": str(uuid4())},
        ),
    ]
    for method, url, payload in protected_routes:
        unauth = client.request(method, url, headers={"Origin": TRUSTED_ORIGIN}, json=payload)
        _assert_clean_chinese_error(unauth, 401, "session_required")

        bad_cookie = client.request(
            method,
            url,
            headers=_auth_headers("forged-unknown-cookie", "forged-csrf"),
            json=payload,
        )
        _assert_clean_chinese_error(bad_cookie, 401, "session_required")

    no_csrf = client.post(
        f"/api/projects/{PROJECT_A_ID}/report/versions",
        headers={"Origin": TRUSTED_ORIGIN, "Cookie": f"evix_session={owner_cookie}"},
        json={"content": draft, "expectedRevision": 0, "idempotencyKey": str(uuid4())},
    )
    _assert_clean_chinese_error(no_csrf, 403, "csrf_required")

    bad_origin = client.post(
        f"/api/projects/{PROJECT_A_ID}/report/versions",
        headers=_auth_headers(owner_cookie, owner_csrf, origin="https://evil.example"),
        json={"content": draft, "expectedRevision": 0, "idempotencyKey": str(uuid4())},
    )
    _assert_clean_chinese_error(bad_origin, 403, "origin_forbidden")


@pytest.mark.parametrize(
    ("role_name", "expected_read_status", "expected_write_status"),
    [
        ("owner", 200, 201),
        ("editor", 200, 201),
        ("viewer", 200, 403),
        ("outsider", 404, 404),
    ],
)
def test_report_v3_with_cover_and_wordcloud_4role_rbac_matrix(
    visual_http_env,
    shared_visual_artifacts,
    role_name: str,
    expected_read_status: int,
    expected_write_status: int,
):
    client: TestClient = visual_http_env["client"]
    owner_headers = _auth_headers(*visual_http_env["creds"]["owner"])
    role_headers = _auth_headers(*visual_http_env["creds"][role_name])

    v3_draft = _sample_v3_report_draft(
        cover_img=shared_visual_artifacts["assembled"]["coverImage"],
        figure_palette=shared_visual_artifacts["assembled"]["figurePalette"],
        illustration_obj=shared_visual_artifacts["wordcloud"]["illustration"],
    )

    # Seed revision 1 as owner so read endpoints have an actual V3 visual version to serve.
    seed_resp = client.post(
        f"/api/projects/{PROJECT_A_ID}/report/versions",
        headers=owner_headers,
        json={"content": v3_draft, "expectedRevision": 0, "idempotencyKey": str(uuid4())},
    )
    assert seed_resp.status_code == 201, seed_resp.text
    seeded_vid = seed_resp.json()["id"]

    for get_url in (
        f"/api/projects/{PROJECT_A_ID}/report",
        f"/api/projects/{PROJECT_A_ID}/report/versions",
        f"/api/projects/{PROJECT_A_ID}/report/versions/{seeded_vid}",
        f"/api/projects/{PROJECT_A_ID}/report/ai-usage",
    ):
        read_resp = client.get(get_url, headers=role_headers)
        if expected_read_status == 200:
            assert read_resp.status_code == 200, read_resp.text
        else:
            _assert_clean_chinese_error(read_resp, expected_read_status, "not_found")

    updated_draft = deepcopy(v3_draft)
    updated_draft["subtitle"] = f"由角色 {role_name} 提交的视觉修订版"
    write_resp = client.post(
        f"/api/projects/{PROJECT_A_ID}/report/versions",
        headers=role_headers,
        json={"content": updated_draft, "expectedRevision": 1, "idempotencyKey": str(uuid4())},
    )
    if expected_write_status == 201:
        assert write_resp.status_code == 201, write_resp.text
        assert write_resp.json()["revision"] == 2
    else:
        _assert_clean_chinese_error(write_resp, expected_write_status)


def test_report_v3_visual_save_optimistic_concurrency_409_and_idempotency_replay(visual_http_env, shared_visual_artifacts):
    client: TestClient = visual_http_env["client"]
    headers = _auth_headers(*visual_http_env["creds"]["owner"])
    v3_draft = _sample_v3_report_draft(
        cover_img=shared_visual_artifacts["assembled"]["coverImage"],
        figure_palette=shared_visual_artifacts["assembled"]["figurePalette"],
        illustration_obj=shared_visual_artifacts["wordcloud"]["illustration"],
    )

    idem_key = str(uuid4())
    payload = {"content": v3_draft, "expectedRevision": 0, "idempotencyKey": idem_key}

    first = client.post(f"/api/projects/{PROJECT_A_ID}/report/versions", headers=headers, json=payload)
    assert first.status_code == 201
    replay = client.post(f"/api/projects/{PROJECT_A_ID}/report/versions", headers=headers, json=payload)
    assert replay.status_code == 201
    assert replay.json()["id"] == first.json()["id"]
    assert replay.json()["revision"] == 1

    tampered_idem = deepcopy(payload)
    tampered_idem["content"]["title"] = "复用幂等键但修改标题"
    idem_conflict = client.post(f"/api/projects/{PROJECT_A_ID}/report/versions", headers=headers, json=tampered_idem)
    _assert_clean_chinese_error(idem_conflict, 409, "idempotency_conflict")

    stale_cas = client.post(
        f"/api/projects/{PROJECT_A_ID}/report/versions",
        headers=headers,
        json={"content": v3_draft, "expectedRevision": 0, "idempotencyKey": str(uuid4())},
    )
    _assert_clean_chinese_error(stale_cas, 409, "revision_conflict")


def test_visual_services_error_messages_100pct_pure_chinese_and_de_technicalized_source_audit():
    service_dir = Path(report_domain.__file__).resolve().parent
    target_files = (
        "cover_assembly.py",
        "word_cloud_render.py",
        "page_art.py",
        "report_visuals.py",
    )
    checked_messages: list[str] = []

    for fname in target_files:
        src = (service_dir / fname).read_text(encoding="utf-8")
        tree = ast.parse(src, filename=fname)
        for node in ast.walk(tree):
            if (
                isinstance(node, ast.Call)
                and isinstance(node.func, ast.Name)
                and node.func.id == "ApiError"
                and len(node.args) >= 3
                and isinstance(node.args[2], ast.Constant)
                and isinstance(node.args[2].value, str)
            ):
                msg = node.args[2].value
                checked_messages.append(msg)
                assert _CHINESE_CHAR_RE.search(msg), f"{fname} ApiError message must be Chinese: {msg!r}"
                assert not _FORBIDDEN_BRACKET_RE.search(msg), f"{fname} ApiError message has banned bracket: {msg!r}"
                assert not _INTERNAL_JARGON_RE.search(msg), f"{fname} ApiError message has tech jargon: {msg!r}"
                assert "Traceback" not in msg

    assert len(checked_messages) >= 12
