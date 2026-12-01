"""CI-BE-84: Permanent guardrail for Wave 46 WeChat Fieldwork Anti-Spam, Quotas, Telemetry & WPS 65-Page Verifier.

Covers Wave 46 (`#1018` §9 & §10 — 84th backend permanent CI guard):
1. Publish-Time Anti-Spam & Stratified Quota Validation + Strict `survey-collection.ts` Whitelist Invariance:
   - Verifies `POST /api/projects/{project_id}/surveys` accepts optional `maxResponses`, `perIpLimit`, and
     `quotaRules` (`[{"questionId", "choiceCode", "maxCount"}]`, defaults `5000`, `10`, `[]`), keeps frozen
     `release_view`, `receipt`, `get_public`, and `dataset_view` schemas 100% unchanged for `survey-collection.ts`,
     and rejects malformed limits/quotas with pure-Chinese `422` errors without consuming publish state.
2. Anonymous `/api/surveys/{token}/responses` IP-HMAC Throttling, Capacity, Stratified Quotas & Zero Raw-IP Leak:
   - Verifies `ip_hmac = keyed(settings, f"survey-ip/v1:{release.id}", client_host)` is persisted without
     ever storing or echoing plaintext client IPs, enforces `perIpLimit` (`429 survey_ip_rate_limit`),
     `maxResponses` (`409 survey_capacity`), and single/multi-choice `quotaRules` (`409 survey_quota_full`),
     prevents direct-socket `X-Forwarded-For` spoofing while honoring trusted reverse-proxy headers, and
     preserves idempotent receipt replay.
3. Fieldwork Quality Telemetry (`GET /api/projects/{project_id}/surveys/{release_id}/telemetry`) & Cross-Stack QR Parity:
   - Verifies `uniqueIpCount`, `medianDurationSeconds`, `< 15s` `speederCount`, `attentionFailedCount`,
     and `quotaProgress` accuracy, RBAC isolation, and Live Node parity with `apps/frontend/lib/survey-qr-poster.ts`.
4. LibreOffice/WPS Physical `<= 65`-Page Verifier (`multi_agent.layout_page_verifier`) & Bundle Manifest Gate:
   - Verifies Tier-1 OOXML (`<w:updateFields/>`, A4 portrait geometry, Songti/Heiti/Times New Roman fallback,
     `<w:tblHeader/>` repeat headers, XXE/corrupt archive defense), Tier-2 isolated headless PDF page counting
     (`<= 65` pass vs `> 65` `MAIN_REPORT_EXCEEDS_65_PAGES` block + graceful fallback), `submission_bundle_rules`
     `wpsLayoutCheck` integration, and Live Node `editor-export.ts` real `.docx` verification.
"""

from __future__ import annotations

import base64
from datetime import timezone
import io
import json
from pathlib import Path
import re
import secrets
import sqlite3
import subprocess
import sys
from typing import Any
from uuid import uuid4
import zipfile

from fastapi.testclient import TestClient
import pytest
import sqlalchemy as sa
from sqlalchemy import create_engine, event, select
from sqlalchemy.dialects.sqlite.base import DATETIME as SqDateTime

from application.providers import FixtureProvider
from evix_api.app import create_app
from infrastructure.database.models import Base, SurveyRelease, SurveyResponse
from infrastructure.security import keyed
from infrastructure.settings import Settings
from multi_agent.layout_page_verifier import (
    DEFAULT_MAX_MAIN_PAGES,
    ERROR_INVALID_DOCX_ARCHIVE,
    ERROR_MAIN_EXCEEDS_65_PAGES,
    ERROR_MISSING_CJK_FONT_FALLBACK,
    ERROR_MISSING_WPS_UPDATE_FIELDS,
    ERROR_NON_A4_PORTRAIT_GEOMETRY,
    LAYOUT_VERIFIER_SCHEMA,
    WARN_LIBREOFFICE_FALLBACK,
    WARN_MULTIROW_TABLE_NO_HEADER,
    WARN_PAGE_SAFETY_MARGIN_TIGHT,
    count_pdf_pages_from_bytes,
    verify_docx_page_budget_and_wps_compat,
)
from multi_agent.submission_bundle_rules import (
    audit_dual_volume_submission_manifest,
    build_dual_volume_submission_manifest,
)

REPO_ROOT = Path(__file__).resolve().parents[3]
FRONTEND_ROOT = REPO_ROOT / "apps" / "frontend"
ORIGIN = "http://localhost:3180"

FORBIDDEN_BRACKETS_RE = re.compile(r"[【】「」『』{}]")
BANNED_TECH_RE = re.compile(
    r"(?:\bReAct\b|\bDAG\b|\bBento\b|\bBYOK\b|\bPrompt\b|Track\s*[12]|算子|沙盒|大模型|提示词|兜底)",
    re.IGNORECASE,
)
HEX_COLOR_RE = re.compile(r"#[0-9A-Fa-f]{6}\b")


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
        if sql.lstrip().upper().startswith("SET LOCAL "):
            return super().execute("SELECT 1")
        return super().execute(sql, parameters)


class _PgCompatConnection(sqlite3.Connection):
    def cursor(self, *args: Any, **kwargs: Any):
        kwargs.setdefault("factory", _PgCompatCursor)
        return super().cursor(*args, **kwargs)


def _build_sqlite_engine(db_file: Path):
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
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()
        dbapi_conn.create_function("set_config", 3, lambda _k, val, _local: val)
        dbapi_conn.create_function("pg_advisory_xact_lock", 1, lambda _key: 1)

    Base.metadata.create_all(engine)
    return engine


def _idem() -> str:
    return str(uuid4())


def _run_node_frontend(js_body: str, payload: dict[str, Any]) -> Any:
    script = (
        "import fs from 'node:fs';\n"
        "const payload = JSON.parse(fs.readFileSync(0, 'utf8'));\n"
        f"{js_body}\n"
    )
    proc = subprocess.run(
        ["node", "--experimental-strip-types", "--input-type=module", "-e", script],
        cwd=str(FRONTEND_ROOT),
        input=json.dumps(payload, ensure_ascii=False),
        text=True,
        encoding="utf-8",
        capture_output=True,
        timeout=40,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"Node bridge failed ({proc.returncode}): {proc.stderr}")
    return json.loads(proc.stdout)


def _fieldwork_design(*, with_attention: bool = True, bracket_choice_label: bool = False) -> dict[str, Any]:
    fresh_lbl = "【大一新生】" if bracket_choice_label else "大一新生"
    questions: list[dict[str, Any]] = [
        {
            "id": "q_grade",
            "variable": "grade_group",
            "text": "您目前所在的年级分组",
            "type": "single",
            "required": True,
            "purpose": "research",
            "researchQuestion": "年级分层抽样控制",
            "construct": "人口学特征",
            "analysis": "description",
            "decisionUse": "配额核验",
            "source": "调研方案",
            "choices": [
                {"code": "freshman", "label": fresh_lbl},
                {"code": "upper", "label": "高年级本科生"},
                {"code": "grad", "label": "研究生"},
            ],
            "min": None,
            "max": None,
            "minLabel": "",
            "maxLabel": "",
            "reverse": False,
            "condition": None,
        },
        {
            "id": "q_channels",
            "variable": "dining_channels",
            "text": "您常使用的校园餐饮渠道",
            "type": "multi",
            "required": False,
            "purpose": "research",
            "researchQuestion": "多渠道触达分布",
            "construct": "消费行为",
            "analysis": "description",
            "decisionUse": "渠道配额",
            "source": "调研方案",
            "choices": [
                {"code": "canteen", "label": "学生食堂窗口"},
                {"code": "takeout", "label": "校内集中配送"},
                {"code": "cook", "label": "宿舍轻食自制"},
            ],
            "min": None,
            "max": None,
            "minLabel": "",
            "maxLabel": "",
            "reverse": False,
            "condition": None,
        },
        {
            "id": "q_sub_branch",
            "variable": "freshman_subsidy_pref",
            "text": "新生专属餐饮补贴形式偏好",
            "type": "single",
            "required": True,
            "purpose": "research",
            "researchQuestion": "条件跳题分支配额测试",
            "construct": "补贴偏好",
            "analysis": "description",
            "decisionUse": "定向补贴",
            "source": "调研方案",
            "choices": [
                {"code": "voucher", "label": "满减消费券"},
                {"code": "mealcard", "label": "餐卡定额返还"},
            ],
            "min": None,
            "max": None,
            "minLabel": "",
            "maxLabel": "",
            "reverse": False,
            "condition": {"questionId": "q_grade", "codes": ["freshman"]},
        },
        {
            "id": "q_sat",
            "variable": "overall_sat",
            "text": "您对校园餐饮性价比的总体评价",
            "type": "likert",
            "required": True,
            "purpose": "research",
            "researchQuestion": "总体满意度测量",
            "construct": "服务感知",
            "analysis": "association",
            "decisionUse": "品质改进",
            "source": "经典量表改编",
            "choices": [],
            "min": 1,
            "max": 5,
            "minLabel": "非常不满意",
            "maxLabel": "非常满意",
            "reverse": False,
            "condition": None,
        },
        {
            "id": "q_note",
            "variable": "open_suggestion",
            "text": "其他改进建议",
            "type": "text",
            "required": False,
            "purpose": "research",
            "researchQuestion": "定性补充",
            "construct": "开放反馈",
            "analysis": "coding",
            "decisionUse": "服务细节",
            "source": "自编",
            "choices": [],
            "min": None,
            "max": None,
            "minLabel": "",
            "maxLabel": "",
            "reverse": False,
            "condition": None,
        },
    ]
    if with_attention:
        questions.append({
            "id": "q_attn",
            "variable": "attn_trap",
            "text": "为保障问卷数据质量，本题请直接选择“确认认真作答”选项",
            "type": "single",
            "required": True,
            "purpose": "screening",
            "researchQuestion": "注意力筛查",
            "construct": "作答质量",
            "analysis": "routing",
            "decisionUse": "四阶清洗",
            "source": "质控规范",
            "choices": [
                {"code": "pass_ok", "label": "确认认真作答"},
                {"code": "fail_opt", "label": "随意浏览跳过"},
            ],
            "min": None,
            "max": None,
            "minLabel": "",
            "maxLabel": "",
            "reverse": False,
            "condition": None,
        })
    return {
        "schema": "questionnaire-design/v1",
        "classification": "proposed",
        "title": "高校校园餐饮消费体验与补贴机制田野调查",
        "objective": "评估不同年级学生餐饮消费频次与补贴响应弹性",
        "population": "全日制在校大学生",
        "geography": "华东高校园区",
        "period": "2026年秋季学期",
        "recruitment": "校园微信群与食堂桌贴扫码抽样",
        "introduction": "您好！本调查仅用于高校学术统计建模竞赛研究，全程匿名作答，感谢支持。",
        "pilotNotes": "已完成 30 人预调查信效度检验",
        "questions": questions,
    }


@pytest.fixture
def fieldwork_env(tmp_path: Path):
    db_path = tmp_path / "w46_fieldwork.sqlite"
    engine = _build_sqlite_engine(db_path)
    invited_pool = [f"researcher{i}@example.test" for i in range(1, 10)]
    settings = Settings(
        mode="local_test",
        database_url="postgresql+psycopg://unused:synthetic@127.0.0.1:55432/evix_w46_fieldwork",
        allowed_origins=[ORIGIN],
        invited_emails=invited_pool,
        auth_secret=secrets.token_hex(32),
        keyring={"v1": secrets.token_hex(32)},
        mail_mode="fixture",
        provider_mode="fixture",
        mailbox_dir=tmp_path / "mailbox",
        sav_temp_dir=tmp_path / "sav",
        preflight_temp_dir=tmp_path / "preflight",
    )
    deliveries: dict[str, tuple[str, str]] = {}

    async def _mail(cid: str, email: str, code: str) -> None:
        deliveries[cid] = (email, code)

    app = create_app(settings, mail=_mail, provider=FixtureProvider(), engine=engine)
    clients: list[TestClient] = []
    login_seq = 0

    def _login(email: str | None = None) -> tuple[TestClient, str]:
        nonlocal login_seq
        chosen_email = email or invited_pool[login_seq % len(invited_pool)]
        login_seq += 1
        c = TestClient(app, raise_server_exceptions=False)
        r1 = c.post("/api/auth/code", headers={"origin": ORIGIN}, json={"email": chosen_email})
        assert r1.status_code == 202, r1.text
        cid = r1.json()["challengeId"]
        r2 = c.post(
            "/api/auth/verify",
            headers={"origin": ORIGIN},
            json={"challengeId": cid, "code": deliveries[cid][1]},
        )
        assert r2.status_code == 200, r2.text
        c.headers.update({"origin": ORIGIN, "x-csrf-token": r2.json()["csrfToken"]})
        clients.append(c)
        return c, chosen_email

    def _anon(ip: str | None = None, *, client_addr: tuple[str, int] = ("127.0.0.1", 51000)) -> TestClient:
        hdrs = {"origin": ORIGIN}
        if ip:
            hdrs["x-forwarded-for"] = ip
        c = TestClient(app, client=client_addr, headers=hdrs, raise_server_exceptions=False)
        clients.append(c)
        return c

    def _create_project_and_save_q(
        owner: TestClient,
        q_design: dict[str, Any] | None = None,
    ) -> tuple[dict[str, Any], str]:
        team_id = owner.get("/api/teams").json()["teams"][0]["id"]
        proj = owner.post(
            "/api/projects",
            json={"title": "校园餐饮田野调查项目", "teamId": team_id, "idempotencyKey": _idem()},
        )
        assert proj.status_code == 201, proj.text
        p_obj = proj.json()
        qv = owner.post(
            f"/api/projects/{p_obj['id']}/questionnaire/versions",
            json={"design": q_design or _fieldwork_design(), "expectedRevision": 0, "idempotencyKey": _idem()},
        )
        assert qv.status_code == 201, qv.text
        return p_obj, team_id

    yield {
        "app": app,
        "engine": engine,
        "db_path": db_path,
        "settings": settings,
        "login": _login,
        "anon": _anon,
        "setup_project": _create_project_and_save_q,
    }
    for c in clients:
        c.close()
    engine.dispose()


def _assert_clean_error(resp: Any, expected_status: int, expected_code: str) -> dict[str, Any]:
    assert resp.status_code == expected_status, f"Expected {expected_status}, got {resp.status_code}: {resp.text}"
    body_json = resp.json()
    err = body_json.get("error") or {}
    assert err.get("code") == expected_code, f"Expected {expected_code}, got {err}"
    msg = str(err.get("message") or "")
    assert len(msg.strip()) >= 4
    assert FORBIDDEN_BRACKETS_RE.search(msg) is None, f"Forbidden bracket in error: {msg}"
    assert BANNED_TECH_RE.search(msg) is None, f"Banned jargon in error: {msg}"
    return err


# ============================================================================
# Section A (14 cases): Publish Limits/Quotas & Strict `survey-collection.ts` Contract
# ============================================================================


def test_default_publish_preserves_exact_frozen_survey_collection_ts_whitelists(fieldwork_env) -> None:
    owner, _ = fieldwork_env["login"]()
    proj, _ = fieldwork_env["setup_project"](owner)
    pub = owner.post(
        f"/api/projects/{proj['id']}/surveys",
        json={"expectedQuestionnaireRevision": 1, "idempotencyKey": _idem()},
    )
    assert pub.status_code == 201, pub.text
    rel = pub.json()
    assert set(rel) == {
        "id",
        "projectId",
        "versionId",
        "questionnaireRevision",
        "revision",
        "status",
        "token",
        "title",
        "classification",
        "responseCount",
        "responseBytes",
        "limits",
        "createdAt",
        "closedAt",
    }
    assert rel["limits"] == {"responses": 5000, "answerBytes": 2097152}

    pub_client = fieldwork_env["anon"]("203.0.113.10")
    pub_view = pub_client.get(f"/api/surveys/{rel['token']}").json()
    assert set(pub_view) == {"id", "status", "title", "introduction", "classification", "questions"}

    sub = pub_client.post(
        f"/api/surveys/{rel['token']}/responses",
        json={
            "idempotencyKey": _idem(),
            "durationMs": 42_500,
            "answers": {
                "q_grade": "upper",
                "q_channels": ["canteen", "takeout"],
                "q_sat": 4,
                "q_attn": "pass_ok",
            },
        },
    )
    assert sub.status_code == 201, sub.text
    rcpt = sub.json()
    assert set(rcpt) == {"id", "releaseId", "submittedAt", "classification"}

    ds = owner.get(f"/api/projects/{proj['id']}/surveys/{rel['id']}/dataset").json()
    assert set(ds) == {
        "schema",
        "release",
        "design",
        "rowCount",
        "sha256",
        "generatedAt",
        "columns",
        "csv",
        "downloadCsv",
    }

    # Verify strict frontend parsers in frozen `survey-collection.ts` accept every payload!
    parsed_ok = _run_node_frontend(
        """
import {
  parseSurveyRelease,
  parsePublicSurvey,
  parseSurveyReceipt,
  parseSurveyDataset,
  collectionAnalysisCsv,
} from './lib/survey-collection.ts';
const r = parseSurveyRelease(payload.rel);
const p = parsePublicSurvey(payload.pubView);
const c = parseSurveyReceipt(payload.rcpt, r.id);
const d = parseSurveyDataset(payload.ds, payload.projectId, r.id);
const analysisCsv = collectionAnalysisCsv(d);
process.stdout.write(JSON.stringify({ ok: true, rows: d.rowCount, csvLen: analysisCsv.length, rId: c.id }));
""",
        {
            "rel": rel,
            "pubView": pub_view,
            "rcpt": rcpt,
            "ds": ds,
            "projectId": proj["id"],
        },
    )
    assert parsed_ok["ok"] is True and parsed_ok["rows"] == 1


def test_publish_persists_custom_max_responses_per_ip_limit_and_quota_rules(fieldwork_env) -> None:
    owner, _ = fieldwork_env["login"]()
    proj, _ = fieldwork_env["setup_project"](owner)
    quota_rules = [
        {"questionId": "q_grade", "choiceCode": "freshman", "maxCount": 25},
        {"questionId": "q_channels", "choiceCode": "takeout", "maxCount": 40},
    ]
    pub = owner.post(
        f"/api/projects/{proj['id']}/surveys",
        json={
            "expectedQuestionnaireRevision": 1,
            "idempotencyKey": _idem(),
            "maxResponses": 120,
            "perIpLimit": 3,
            "quotaRules": quota_rules,
        },
    )
    assert pub.status_code == 201, pub.text
    rel = pub.json()
    # Frozen release_view still exposes strict 5000/2MiB protocol limits while telemetry exposes custom caps!
    assert rel["limits"] == {"responses": 5000, "answerBytes": 2097152}

    tel = owner.get(f"/api/projects/{proj['id']}/surveys/{rel['id']}/telemetry")
    assert tel.status_code == 200, tel.text
    tdata = tel.json()
    assert tdata["maxResponses"] == 120
    assert tdata["perIpLimit"] == 3
    assert len(tdata["quotaProgress"]) == 2
    assert tdata["quotaProgress"][0]["maxCount"] == 25
    assert tdata["quotaProgress"][1]["maxCount"] == 40


@pytest.mark.parametrize(
    "bad_fields,expected_code",
    [
        ({"maxResponses": 0}, "invalid_survey_limits"),
        ({"maxResponses": 5001}, "invalid_survey_limits"),
        ({"maxResponses": True}, "invalid_survey_limits"),
        ({"maxResponses": "100"}, "invalid_survey_limits"),
        ({"perIpLimit": 0}, "invalid_survey_limits"),
        ({"perIpLimit": -2}, "invalid_survey_limits"),
        ({"perIpLimit": 5001}, "invalid_survey_limits"),
        ({"quotaRules": "not-a-list"}, "invalid_quota_rules"),
        (
            {"quotaRules": [{"questionId": "q_unknown", "choiceCode": "freshman", "maxCount": 5}]},
            "invalid_quota_rules",
        ),
        (
            {"quotaRules": [{"questionId": "q_sat", "choiceCode": "1", "maxCount": 5}]},
            "invalid_quota_rules",
        ),
        (
            {"quotaRules": [{"questionId": "q_grade", "choiceCode": "nonexistent", "maxCount": 5}]},
            "invalid_quota_rules",
        ),
        (
            {
                "quotaRules": [
                    {"questionId": "q_grade", "choiceCode": "freshman", "maxCount": 5},
                    {"questionId": "q_grade", "choiceCode": "freshman", "maxCount": 8},
                ]
            },
            "invalid_quota_rules",
        ),
    ],
)
def test_publish_rejects_invalid_limits_or_quota_rules_and_rolls_back_cleanly(
    fieldwork_env,
    bad_fields: dict[str, Any],
    expected_code: str,
) -> None:
    owner, _ = fieldwork_env["login"]()
    proj, _ = fieldwork_env["setup_project"](owner)
    bad_resp = owner.post(
        f"/api/projects/{proj['id']}/surveys",
        json={"expectedQuestionnaireRevision": 1, "idempotencyKey": _idem(), **bad_fields},
    )
    _assert_clean_error(bad_resp, 422, expected_code)
    # Subsequent valid publish on revision 1 must succeed cleanly!
    ok_resp = owner.post(
        f"/api/projects/{proj['id']}/surveys",
        json={"expectedQuestionnaireRevision": 1, "idempotencyKey": _idem(), "maxResponses": 50},
    )
    assert ok_resp.status_code == 201, ok_resp.text


# ============================================================================
# Section B (19 cases): IP-HMAC Anti-Spam, Capacity, Quotas & Zero Raw-IP Leak
# ============================================================================


def test_submit_persists_keyed_ip_hmac_and_never_stores_plaintext_client_ip(fieldwork_env) -> None:
    owner, _ = fieldwork_env["login"]()
    proj, _ = fieldwork_env["setup_project"](owner)
    rel = owner.post(
        f"/api/projects/{proj['id']}/surveys",
        json={"expectedQuestionnaireRevision": 1, "idempotencyKey": _idem(), "perIpLimit": 3},
    ).json()

    canary_ip = "203.0.113.219"
    resp = fieldwork_env["anon"](canary_ip).post(
        f"/api/surveys/{rel['token']}/responses",
        json={
            "idempotencyKey": _idem(),
            "durationMs": 31_200,
            "answers": {"q_grade": "grad", "q_sat": 5, "q_attn": "pass_ok"},
        },
    )
    assert resp.status_code == 201, resp.text

    expected_hmac = keyed(fieldwork_env["settings"], f"survey-ip/v1:{rel['id']}", canary_ip)
    with sa.orm.Session(fieldwork_env["engine"]) as session:
        row = session.scalar(select(SurveyResponse).where(SurveyResponse.release_id == rel["id"]))
        assert row is not None
        assert row.ip_hmac == expected_hmac
        assert len(row.ip_hmac) == 64
        assert row.duration_ms == 31_200
        assert row.attention_passed is True

    raw_sqlite_bytes = fieldwork_env["db_path"].read_bytes()
    assert canary_ip.encode("utf-8") not in raw_sqlite_bytes
    tel_text = owner.get(f"/api/projects/{proj['id']}/surveys/{rel['id']}/telemetry").text
    ds_text = owner.get(f"/api/projects/{proj['id']}/surveys/{rel['id']}/dataset").text
    assert canary_ip not in tel_text and canary_ip not in ds_text


def test_ip_hmac_is_release_scoped_and_unlinkable_across_releases(fieldwork_env) -> None:
    owner, _ = fieldwork_env["login"]()
    proj, _ = fieldwork_env["setup_project"](owner)
    rel1 = owner.post(
        f"/api/projects/{proj['id']}/surveys",
        json={"expectedQuestionnaireRevision": 1, "idempotencyKey": _idem()},
    ).json()

    owner.post(
        f"/api/projects/{proj['id']}/questionnaire/versions",
        json={"design": _fieldwork_design(), "expectedRevision": 1, "idempotencyKey": _idem()},
    )
    rel2 = owner.post(
        f"/api/projects/{proj['id']}/surveys",
        json={"expectedQuestionnaireRevision": 2, "idempotencyKey": _idem()},
    ).json()

    same_ip = "198.51.100.44"
    ans = {"q_grade": "upper", "q_sat": 4, "q_attn": "pass_ok"}
    assert fieldwork_env["anon"](same_ip).post(
        f"/api/surveys/{rel1['token']}/responses",
        json={"idempotencyKey": _idem(), "answers": ans},
    ).status_code == 201
    assert fieldwork_env["anon"](same_ip).post(
        f"/api/surveys/{rel2['token']}/responses",
        json={"idempotencyKey": _idem(), "answers": ans},
    ).status_code == 201

    with sa.orm.Session(fieldwork_env["engine"]) as session:
        h1 = session.scalar(select(SurveyResponse.ip_hmac).where(SurveyResponse.release_id == rel1["id"]))
        h2 = session.scalar(select(SurveyResponse.ip_hmac).where(SurveyResponse.release_id == rel2["id"]))
        assert h1 and h2 and h1 != h2


def test_per_ip_rate_limit_blocks_excess_submissions_while_allowing_distinct_ips_and_idempotent_retry(
    fieldwork_env,
) -> None:
    owner, _ = fieldwork_env["login"]()
    proj, _ = fieldwork_env["setup_project"](owner)
    rel = owner.post(
        f"/api/projects/{proj['id']}/surveys",
        json={"expectedQuestionnaireRevision": 1, "idempotencyKey": _idem(), "perIpLimit": 2},
    ).json()

    target = f"/api/surveys/{rel['token']}/responses"
    ans = {"q_grade": "upper", "q_sat": 4, "q_attn": "pass_ok"}
    ip_a = fieldwork_env["anon"]("203.0.113.50")

    first_payload = {"idempotencyKey": _idem(), "durationMs": 25_000, "answers": ans}
    r1 = ip_a.post(target, json=first_payload)
    r2 = ip_a.post(target, json={"idempotencyKey": _idem(), "durationMs": 28_000, "answers": ans})
    assert r1.status_code == 201 and r2.status_code == 201

    # 3rd new submission from IP A is throttled with 429 survey_ip_rate_limit
    r3_blocked = ip_a.post(target, json={"idempotencyKey": _idem(), "durationMs": 30_000, "answers": ans})
    _assert_clean_error(r3_blocked, 429, "survey_ip_rate_limit")

    # Retrying IP A's 1st accepted submission with identical payload still returns original 201 receipt!
    r1_retry = ip_a.post(target, json=first_payload)
    assert r1_retry.status_code == 201 and r1_retry.json() == r1.json()

    # Mutating durationMs on an existing idempotencyKey raises 409 idempotency_conflict
    r1_tamper = ip_a.post(target, json={**first_payload, "durationMs": 26_000})
    _assert_clean_error(r1_tamper, 409, "idempotency_conflict")

    # Different respondent IP B immediately succeeds!
    ip_b = fieldwork_env["anon"]("198.51.100.99")
    r_b = ip_b.post(target, json={"idempotencyKey": _idem(), "durationMs": 33_000, "answers": ans})
    assert r_b.status_code == 201


def test_direct_untrusted_socket_cannot_spoof_x_forwarded_for_to_bypass_per_ip_limit(
    fieldwork_env,
) -> None:
    owner, _ = fieldwork_env["login"]()
    proj, _ = fieldwork_env["setup_project"](owner)
    rel = owner.post(
        f"/api/projects/{proj['id']}/surveys",
        json={"expectedQuestionnaireRevision": 1, "idempotencyKey": _idem(), "perIpLimit": 1},
    ).json()

    target = f"/api/surveys/{rel['token']}/responses"
    ans = {"q_grade": "grad", "q_sat": 3, "q_attn": "pass_ok"}
    # Direct untrusted socket IP 198.51.100.77 forging rotating X-Forwarded-For headers
    spoof_1 = fieldwork_env["anon"]("10.0.0.1", client_addr=("198.51.100.77", 40001))
    spoof_2 = fieldwork_env["anon"]("10.0.0.2", client_addr=("198.51.100.77", 40002))
    assert spoof_1.post(target, json={"idempotencyKey": _idem(), "answers": ans}).status_code == 201
    blocked = spoof_2.post(target, json={"idempotencyKey": _idem(), "answers": ans})
    _assert_clean_error(blocked, 429, "survey_ip_rate_limit")


def test_custom_max_responses_cap_blocks_excess_submissions_with_survey_capacity(fieldwork_env) -> None:
    owner, _ = fieldwork_env["login"]()
    proj, _ = fieldwork_env["setup_project"](owner)
    rel = owner.post(
        f"/api/projects/{proj['id']}/surveys",
        json={"expectedQuestionnaireRevision": 1, "idempotencyKey": _idem(), "maxResponses": 2, "perIpLimit": 5},
    ).json()
    target = f"/api/surveys/{rel['token']}/responses"
    ans = {"q_grade": "upper", "q_sat": 5, "q_attn": "pass_ok"}

    assert fieldwork_env["anon"]("203.0.113.1").post(target, json={"idempotencyKey": _idem(), "answers": ans}).status_code == 201
    assert fieldwork_env["anon"]("203.0.113.2").post(target, json={"idempotencyKey": _idem(), "answers": ans}).status_code == 201
    cap_resp = fieldwork_env["anon"]("203.0.113.3").post(target, json={"idempotencyKey": _idem(), "answers": ans})
    _assert_clean_error(cap_resp, 409, "survey_capacity")


def test_stratified_single_and_multi_choice_quota_rules_cutoff_and_bracket_sanitization(
    fieldwork_env,
) -> None:
    owner, _ = fieldwork_env["login"]()
    proj, _ = fieldwork_env["setup_project"](
        owner, _fieldwork_design(with_attention=False, bracket_choice_label=True)
    )
    rel = owner.post(
        f"/api/projects/{proj['id']}/surveys",
        json={
            "expectedQuestionnaireRevision": 1,
            "idempotencyKey": _idem(),
            "perIpLimit": 10,
            "quotaRules": [
                {"questionId": "q_grade", "choiceCode": "freshman", "maxCount": 2},
                {"questionId": "q_channels", "choiceCode": "takeout", "maxCount": 1},
            ],
        },
    ).json()
    target = f"/api/surveys/{rel['token']}/responses"

    # Freshman #1 (also selects takeout -> fills takeout quota 1/1)
    r1 = fieldwork_env["anon"]("203.0.113.11").post(
        target,
        json={
            "idempotencyKey": _idem(),
            "answers": {
                "q_grade": "freshman",
                "q_sub_branch": "voucher",
                "q_channels": ["canteen", "takeout"],
                "q_sat": 4,
            },
        },
    )
    assert r1.status_code == 201

    # Upper-year selecting takeout -> blocked because multi-choice takeout quota (1/1) is full!
    r_takeout_full = fieldwork_env["anon"]("203.0.113.12").post(
        target,
        json={
            "idempotencyKey": _idem(),
            "answers": {"q_grade": "upper", "q_channels": ["takeout"], "q_sat": 4},
        },
    )
    _assert_clean_error(r_takeout_full, 409, "survey_quota_full")

    # Freshman #2 (selecting canteen only) -> succeeds (fills freshman quota 2/2)
    r2 = fieldwork_env["anon"]("203.0.113.13").post(
        target,
        json={
            "idempotencyKey": _idem(),
            "answers": {
                "q_grade": "freshman",
                "q_sub_branch": "mealcard",
                "q_channels": ["canteen"],
                "q_sat": 5,
            },
        },
    )
    assert r2.status_code == 201

    # Freshman #3 -> blocked by single-choice freshman quota (2/2), and lenticular brackets in choice label are scrubbed!
    r3_fresh_full = fieldwork_env["anon"]("203.0.113.14").post(
        target,
        json={
            "idempotencyKey": _idem(),
            "answers": {"q_grade": "freshman", "q_sub_branch": "voucher", "q_sat": 3},
        },
    )
    err_obj = _assert_clean_error(r3_fresh_full, 409, "survey_quota_full")
    assert "大一新生" in err_obj["message"]

    # Upper-year selecting canteen -> still succeeds cleanly!
    r4_upper_ok = fieldwork_env["anon"]("203.0.113.15").post(
        target,
        json={
            "idempotencyKey": _idem(),
            "answers": {"q_grade": "upper", "q_channels": ["canteen"], "q_sat": 4},
        },
    )
    assert r4_upper_ok.status_code == 201


@pytest.mark.parametrize(
    "bad_duration",
    [-1, -500, 86_400_001, "30000", True, 12.5],
)
def test_submit_rejects_invalid_duration_ms_without_consuming_ip_or_quota_slots(
    fieldwork_env,
    bad_duration: Any,
) -> None:
    owner, _ = fieldwork_env["login"]()
    proj, _ = fieldwork_env["setup_project"](owner)
    rel = owner.post(
        f"/api/projects/{proj['id']}/surveys",
        json={
            "expectedQuestionnaireRevision": 1,
            "idempotencyKey": _idem(),
            "perIpLimit": 1,
            "maxResponses": 1,
            "quotaRules": [{"questionId": "q_grade", "choiceCode": "upper", "maxCount": 1}],
        },
    ).json()
    client = fieldwork_env["anon"]("203.0.113.66")
    target = f"/api/surveys/{rel['token']}/responses"
    ans = {"q_grade": "upper", "q_sat": 4, "q_attn": "pass_ok"}

    bad = client.post(
        target,
        json={"idempotencyKey": _idem(), "durationMs": bad_duration, "answers": ans},
    )
    _assert_clean_error(bad, 422, "invalid_duration")

    # Slot is still 100% available for the same IP and stratum!
    good = client.post(
        target,
        json={"idempotencyKey": _idem(), "durationMs": 18_500, "answers": ans},
    )
    assert good.status_code == 201


def test_submit_without_duration_ms_remains_100pct_backward_compatible(fieldwork_env) -> None:
    owner, _ = fieldwork_env["login"]()
    proj, _ = fieldwork_env["setup_project"](owner)
    rel = owner.post(
        f"/api/projects/{proj['id']}/surveys",
        json={"expectedQuestionnaireRevision": 1, "idempotencyKey": _idem()},
    ).json()
    res = fieldwork_env["anon"]("203.0.113.71").post(
        f"/api/surveys/{rel['token']}/responses",
        json={"idempotencyKey": _idem(), "answers": {"q_grade": "grad", "q_sat": 4, "q_attn": "pass_ok"}},
    )
    assert res.status_code == 201


# ============================================================================
# Section C (15 cases): Fieldwork Telemetry, Hidden Branch Quotas, RBAC & QR Parity
# ============================================================================


def test_telemetry_empty_release_baseline_and_pure_chinese_quota_labels(fieldwork_env) -> None:
    owner, _ = fieldwork_env["login"]()
    proj, _ = fieldwork_env["setup_project"](
        owner, _fieldwork_design(with_attention=True, bracket_choice_label=True)
    )
    rel = owner.post(
        f"/api/projects/{proj['id']}/surveys",
        json={
            "expectedQuestionnaireRevision": 1,
            "idempotencyKey": _idem(),
            "maxResponses": 300,
            "perIpLimit": 6,
            "quotaRules": [
                {"questionId": "q_grade", "choiceCode": "freshman", "maxCount": 40},
                {"questionId": "q_channels", "choiceCode": "takeout", "maxCount": 60},
            ],
        },
    ).json()

    tel = owner.get(f"/api/projects/{proj['id']}/surveys/{rel['id']}/telemetry")
    assert tel.status_code == 200, tel.text
    data = tel.json()
    assert data["schema"] == "SurveyFieldworkTelemetry/v1"
    assert data["releaseId"] == rel["id"]
    assert data["responseCount"] == 0
    assert data["maxResponses"] == 300
    assert data["perIpLimit"] == 6
    assert data["uniqueIpCount"] == 0
    assert data["medianDurationSeconds"] is None
    assert data["speederCount"] == 0
    assert data["speederRatePct"] == 0.0
    assert data["attentionFailedCount"] == 0
    assert data["anyQuotaFull"] is False
    assert len(data["quotaProgress"]) == 2
    for qp in data["quotaProgress"]:
        assert qp["currentCount"] == 0
        assert qp["remainingCount"] == qp["maxCount"]
        assert qp["fillRatio"] == 0.0
        assert qp["full"] is False
        assert FORBIDDEN_BRACKETS_RE.search(qp["label"]) is None
        assert BANNED_TECH_RE.search(qp["label"]) is None


def test_telemetry_odd_and_even_median_duration_speeder_boundary_and_unique_ip_count(
    fieldwork_env,
) -> None:
    owner, _ = fieldwork_env["login"]()
    proj, _ = fieldwork_env["setup_project"](owner)
    rel = owner.post(
        f"/api/projects/{proj['id']}/surveys",
        json={"expectedQuestionnaireRevision": 1, "idempotencyKey": _idem(), "perIpLimit": 5},
    ).json()
    target = f"/api/surveys/{rel['token']}/responses"
    ans = {"q_grade": "upper", "q_sat": 4, "q_attn": "pass_ok"}

    # Submit 3 responses: 8000ms (<15s speeder), 14999ms (<15s speeder), 15000ms (exact threshold -> NOT speeder)
    assert fieldwork_env["anon"]("203.0.113.81").post(
        target, json={"idempotencyKey": _idem(), "durationMs": 8_000, "answers": ans}
    ).status_code == 201
    assert fieldwork_env["anon"]("203.0.113.81").post(
        target, json={"idempotencyKey": _idem(), "durationMs": 14_999, "answers": ans}
    ).status_code == 201
    assert fieldwork_env["anon"]("203.0.113.82").post(
        target, json={"idempotencyKey": _idem(), "durationMs": 15_000, "answers": ans}
    ).status_code == 201

    tel_odd = owner.get(f"/api/projects/{proj['id']}/surveys/{rel['id']}/telemetry").json()
    assert tel_odd["responseCount"] == 3
    assert tel_odd["uniqueIpCount"] == 2
    assert tel_odd["medianDurationSeconds"] == 15.0  # round(14999 / 1000, 1) == 15.0
    assert tel_odd["speederCount"] == 2
    assert tel_odd["speederRatePct"] == 66.7

    # 4th response (even count): 35000ms from 3rd IP -> sorted [8000, 14999, 15000, 35000]
    assert fieldwork_env["anon"]("203.0.113.83").post(
        target, json={"idempotencyKey": _idem(), "durationMs": 35_000, "answers": ans}
    ).status_code == 201
    tel_even = owner.get(f"/api/projects/{proj['id']}/surveys/{rel['id']}/telemetry").json()
    assert tel_even["responseCount"] == 4
    assert tel_even["uniqueIpCount"] == 3
    assert tel_even["medianDurationSeconds"] == 15.0
    assert tel_even["speederCount"] == 2
    assert tel_even["speederRatePct"] == 50.0

    # 5th response without durationMs (legacy client) -> responseCount=5, speederRatePct = 2/5 = 40.0%
    assert fieldwork_env["anon"]("203.0.113.83").post(
        target, json={"idempotencyKey": _idem(), "answers": ans}
    ).status_code == 201
    tel_mixed = owner.get(f"/api/projects/{proj['id']}/surveys/{rel['id']}/telemetry").json()
    assert tel_mixed["responseCount"] == 5
    assert tel_mixed["uniqueIpCount"] == 3
    assert tel_mixed["speederCount"] == 2
    assert tel_mixed["speederRatePct"] == 40.0


@pytest.mark.parametrize("with_attention", [True, False])
def test_telemetry_attention_check_failure_tracking_and_no_trap_questionnaire_zero_failures(
    fieldwork_env,
    with_attention: bool,
) -> None:
    owner, _ = fieldwork_env["login"]()
    proj, _ = fieldwork_env["setup_project"](owner, _fieldwork_design(with_attention=with_attention))
    rel = owner.post(
        f"/api/projects/{proj['id']}/surveys",
        json={"expectedQuestionnaireRevision": 1, "idempotencyKey": _idem(), "perIpLimit": 10},
    ).json()
    target = f"/api/surveys/{rel['token']}/responses"

    for idx, attn_choice in enumerate(("pass_ok", "fail_opt", "fail_opt")):
        ans: dict[str, Any] = {"q_grade": "grad", "q_sat": 4}
        if with_attention:
            ans["q_attn"] = attn_choice
        r = fieldwork_env["anon"](f"203.0.113.{100 + idx}").post(
            target,
            json={"idempotencyKey": _idem(), "durationMs": 22_000, "answers": ans},
        )
        assert r.status_code == 201, r.text

    tel = owner.get(f"/api/projects/{proj['id']}/surveys/{rel['id']}/telemetry").json()
    assert tel["responseCount"] == 3
    assert tel["attentionFailedCount"] == (2 if with_attention else 0)


def test_conditional_hidden_branch_never_triggers_or_increments_branch_quota(fieldwork_env) -> None:
    owner, _ = fieldwork_env["login"]()
    proj, _ = fieldwork_env["setup_project"](owner, _fieldwork_design(with_attention=False))
    rel = owner.post(
        f"/api/projects/{proj['id']}/surveys",
        json={
            "expectedQuestionnaireRevision": 1,
            "idempotencyKey": _idem(),
            "perIpLimit": 10,
            "quotaRules": [{"questionId": "q_sub_branch", "choiceCode": "voucher", "maxCount": 1}],
        },
    ).json()
    target = f"/api/surveys/{rel['token']}/responses"

    # Freshman answers visible branch q_sub_branch="voucher" -> fills 1/1
    assert fieldwork_env["anon"]("203.0.113.121").post(
        target,
        json={"idempotencyKey": _idem(), "answers": {"q_grade": "freshman", "q_sub_branch": "voucher", "q_sat": 5}},
    ).status_code == 201

    tel_1 = owner.get(f"/api/projects/{proj['id']}/surveys/{rel['id']}/telemetry").json()
    assert tel_1["anyQuotaFull"] is True
    assert tel_1["quotaProgress"][0]["currentCount"] == 1
    assert tel_1["quotaProgress"][0]["full"] is True

    # Upper-year respondent (q_sub_branch is hidden) still submits cleanly without touching voucher quota
    assert fieldwork_env["anon"]("203.0.113.122").post(
        target,
        json={"idempotencyKey": _idem(), "answers": {"q_grade": "upper", "q_sat": 4}},
    ).status_code == 201

    # Freshman selecting mealcard (different choice in visible branch) also submits cleanly
    assert fieldwork_env["anon"]("203.0.113.123").post(
        target,
        json={"idempotencyKey": _idem(), "answers": {"q_grade": "freshman", "q_sub_branch": "mealcard", "q_sat": 4}},
    ).status_code == 201

    # Second freshman selecting voucher is rejected with 409 survey_quota_full
    blocked = fieldwork_env["anon"]("203.0.113.124").post(
        target,
        json={"idempotencyKey": _idem(), "answers": {"q_grade": "freshman", "q_sub_branch": "voucher", "q_sat": 3}},
    )
    _assert_clean_error(blocked, 409, "survey_quota_full")


@pytest.mark.parametrize(
    "actor_kind,expected_status",
    [
        ("unauthenticated", 401),
        ("outsider", 404),
        ("missing_release", 404),
        ("team_viewer", 200),
        ("team_advisor", 200),
    ],
)
def test_telemetry_rbac_blocks_unauthenticated_outsiders_and_missing_release_while_allowing_team_viewer(
    fieldwork_env,
    actor_kind: str,
    expected_status: int,
) -> None:
    owner, owner_email = fieldwork_env["login"]()
    del owner_email
    proj, team_id = fieldwork_env["setup_project"](owner)
    rel = owner.post(
        f"/api/projects/{proj['id']}/surveys",
        json={"expectedQuestionnaireRevision": 1, "idempotencyKey": _idem()},
    ).json()

    if actor_kind == "unauthenticated":
        res = fieldwork_env["anon"]("203.0.113.140").get(
            f"/api/projects/{proj['id']}/surveys/{rel['id']}/telemetry"
        )
        assert res.status_code == expected_status
    elif actor_kind == "outsider":
        outsider, _ = fieldwork_env["login"]()
        res = outsider.get(f"/api/projects/{proj['id']}/surveys/{rel['id']}/telemetry")
        assert res.status_code == expected_status
    elif actor_kind == "missing_release":
        res = owner.get(f"/api/projects/{proj['id']}/surveys/{uuid4()}/telemetry")
        assert res.status_code == expected_status
    else:
        role_name = "advisor" if actor_kind == "team_advisor" else "viewer"
        member_client, member_email = fieldwork_env["login"]()
        add_member = owner.post(
            f"/api/teams/{team_id}/members",
            json={"email": member_email, "role": role_name},
        )
        assert add_member.status_code in (200, 201), add_member.text
        res = member_client.get(f"/api/projects/{proj['id']}/surveys/{rel['id']}/telemetry")
        assert res.status_code == expected_status, res.text
        assert res.json()["schema"] == "SurveyFieldworkTelemetry/v1"


def test_live_node_survey_qr_poster_parses_backend_telemetry_and_renders_compliant_svg(
    fieldwork_env,
) -> None:
    owner, _ = fieldwork_env["login"]()
    proj, _ = fieldwork_env["setup_project"](owner)
    rel = owner.post(
        f"/api/projects/{proj['id']}/surveys",
        json={
            "expectedQuestionnaireRevision": 1,
            "idempotencyKey": _idem(),
            "maxResponses": 200,
            "perIpLimit": 4,
            "quotaRules": [{"questionId": "q_grade", "choiceCode": "freshman", "maxCount": 2}],
        },
    ).json()
    target = f"/api/surveys/{rel['token']}/responses"
    assert fieldwork_env["anon"]("203.0.113.151").post(
        target,
        json={
            "idempotencyKey": _idem(),
            "durationMs": 24_600,
            "answers": {"q_grade": "freshman", "q_sub_branch": "voucher", "q_sat": 5, "q_attn": "pass_ok"},
        },
    ).status_code == 201
    assert fieldwork_env["anon"]("203.0.113.152").post(
        target,
        json={
            "idempotencyKey": _idem(),
            "durationMs": 11_200,
            "answers": {"q_grade": "upper", "q_sat": 4, "q_attn": "fail_opt"},
        },
    ).status_code == 201

    tel_json = owner.get(f"/api/projects/{proj['id']}/surveys/{rel['id']}/telemetry").json()
    node_out = _run_node_frontend(
        """
        const mod = await import('./lib/survey-qr-poster.ts');
        const parsed = mod.parseFieldworkTelemetry(payload.telemetry, payload.release.id);
        const poster = mod.buildWechatFieldworkPoster({
          releaseId: payload.release.id,
          token: payload.release.token,
          shareUrl: `https://evix.edu.cn${payload.release.sharePath}`,
          title: '校园智慧餐饮微信扫码实地调查问卷',
          questionnaireRevision: payload.release.questionnaireRevision,
          classification: payload.release.classification,
          maxResponses: parsed.maxResponses,
        });
        const posterAgain = mod.buildWechatFieldworkPoster({
          releaseId: payload.release.id,
          token: payload.release.token,
          shareUrl: `https://evix.edu.cn${payload.release.sharePath}`,
          title: '校园智慧餐饮微信扫码实地调查问卷',
          questionnaireRevision: payload.release.questionnaireRevision,
          classification: payload.release.classification,
          maxResponses: parsed.maxResponses,
        });
        process.stdout.write(JSON.stringify({ parsed, poster, sameCode: poster.verificationCode === posterAgain.verificationCode }));
        """,
        {"release": rel, "telemetry": tel_json},
    )
    assert node_out["parsed"]["responseCount"] == 2
    assert node_out["parsed"]["uniqueIpCount"] == 2
    assert node_out["parsed"]["speederCount"] == 1
    assert node_out["parsed"]["attentionFailedCount"] == 1
    assert node_out["parsed"]["quotaProgress"][0]["currentCount"] == 1
    assert node_out["parsed"]["quotaProgress"][0]["remainingCount"] == 1
    assert node_out["sameCode"] is True

    svg = node_out["poster"]["svg"]
    assert svg.startswith("<svg") and svg.strip().endswith("</svg>")
    assert "rgb(" in svg
    assert HEX_COLOR_RE.search(svg) is None
    assert FORBIDDEN_BRACKETS_RE.search(svg) is None
    assert "<script" not in svg.lower()


@pytest.mark.parametrize(
    "qr_text,bad_telemetry",
    [
        ("https://evix.edu.cn/s/ab12cd34", {"schema": "WrongSchema/v1"}),
        ("https://evix.edu.cn/s/ef56gh78?src=poster", {"schema": "SurveyFieldworkTelemetry/v1", "releaseId": "wrong-id"}),
        ("https://evix.edu.cn/s/campus-2026-fieldwork-long-token-0001", {"schema": "SurveyFieldworkTelemetry/v1", "responseCount": -1}),
        ("https://evix.edu.cn/s/wechat-group-share-token-version-check-99999", None),
        ("https://evix.edu.cn/s/扫码直达测试短链_v17", "not-an-object"),
    ],
)
def test_live_node_qr_encoder_versions_and_corrupt_telemetry_rejection(
    qr_text: str,
    bad_telemetry: Any,
) -> None:
    res = _run_node_frontend(
        """
        const mod = await import('./lib/survey-qr-poster.ts');
        const qr = mod.encodeQrMatrix(payload.qrText);
        const safeNull = mod.tryParseFieldworkTelemetry(payload.badTelemetry, 'expected-release-id');
        // Top-left 7x7 finder pattern outer corners must all be dark modules (true)
        const finderOk = Boolean(
          qr.modules[0][0] && qr.modules[0][6] && qr.modules[6][0] && qr.modules[6][6] && qr.modules[3][3]
        );
        process.stdout.write(JSON.stringify({
          version: qr.version,
          size: qr.size,
          expectedSize: 17 + qr.version * 4,
          finderOk,
          safeNull,
        }));
        """,
        {"qrText": qr_text, "badTelemetry": bad_telemetry},
    )
    assert 1 <= res["version"] <= 10
    assert res["size"] == res["expectedSize"]
    assert res["finderOk"] is True
    assert res["safeNull"] is None


# ============================================================================
# Section D (22 cases): LibreOffice/WPS <= 65-Page Verifier & Dual-Volume Gate
# ============================================================================


def _build_synthetic_docx(
    *,
    settings_update_fields: str = "true",
    page_w: int = 11906,
    page_h: int = 16838,
    orient: str = "portrait",
    margin_top: int = 1440,
    margin_left: int = 1800,
    include_songti: bool = True,
    include_heiti: bool = True,
    include_times: bool = True,
    explicit_page_breaks: int = 4,
    include_toc: bool = True,
    multirow_table_rows: int = 5,
    table_repeat_header: bool = True,
) -> bytes:
    w_ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"

    if settings_update_fields == "true":
        update_xml = '<w:updateFields w:val="true"/>'
    elif settings_update_fields == "bare":
        update_xml = "<w:updateFields/>"
    elif settings_update_fields == "false":
        update_xml = '<w:updateFields w:val="false"/>'
    else:
        update_xml = ""

    settings_xml = (
        f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<w:settings xmlns:w="{w_ns}">'
        f'{update_xml}'
        f'<w:themeFontLang w:val="en-US" w:eastAsia="zh-CN"/>'
        f"</w:settings>"
    )

    font_entries: list[str] = []
    if include_songti:
        font_entries.append('<w:font w:name="宋体"><w:altName w:val="Noto Serif CJK SC"/></w:font>')
    if include_heiti:
        font_entries.append('<w:font w:name="黑体"><w:altName w:val="Noto Sans CJK SC"/></w:font>')
    if include_times:
        font_entries.append('<w:font w:name="Times New Roman"><w:altName w:val="Liberation Serif"/></w:font>')
    if not font_entries:
        font_entries.append('<w:font w:name="Courier New"/>')

    font_table_xml = (
        f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<w:fonts xmlns:w="{w_ns}">{"".join(font_entries)}</w:fonts>'
    )

    east_body = "宋体" if include_songti else "Arial"
    east_head = "黑体" if include_heiti else east_body
    ascii_font = "Times New Roman" if include_times else "Courier New"

    styles_xml = (
        f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<w:styles xmlns:w="{w_ns}">'
        f'<w:style w:type="paragraph" w:default="1" w:styleId="Normal">'
        f'<w:name w:val="Normal"/>'
        f'<w:rPr><w:rFonts w:ascii="{ascii_font}" w:hAnsi="{ascii_font}" w:eastAsia="{east_body}"/>'
        f'<w:sz w:val="24"/></w:rPr>'
        f"</w:style>"
        f'<w:style w:type="paragraph" w:styleId="Heading1">'
        f'<w:name w:val="heading 1"/>'
        f'<w:pPr><w:outlineLvl w:val="0"/></w:pPr>'
        f'<w:rPr><w:rFonts w:ascii="{ascii_font}" w:hAnsi="{ascii_font}" w:eastAsia="{east_head}"/>'
        f'<w:sz w:val="30"/></w:rPr>'
        f"</w:style>"
        f"</w:styles>"
    )

    body_parts: list[str] = []
    if include_toc:
        body_parts.append(
            '<w:p><w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r>'
            '<w:r><w:instrText xml:space="preserve"> TOC \\o "1-3" \\h \\z \\u </w:instrText></w:r>'
            '<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>'
        )

    chapter_names = (
        "第一章 导论与调研设计",
        "第二章 抽样方案与数据清洗",
        "第三章 潜变量测量与异质性机制模型",
        "第四章 政策建议与结论",
    )
    for idx in range(max(1, explicit_page_breaks)):
        ch_title = chapter_names[idx % len(chapter_names)]
        if idx < len(chapter_names):
            body_parts.append(
                f'<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>{ch_title}</w:t></w:r></w:p>'
            )
        body_parts.append(
            "<w:p><w:r><w:t>本研究基于分层多阶段抽样与匿名田野扫码回收数据开展稳健性实证检验。</w:t></w:r></w:p>"
        )
        if idx < explicit_page_breaks - 1:
            body_parts.append('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')

    if multirow_table_rows > 0:
        rows_xml: list[str] = []
        for r_idx in range(multirow_table_rows):
            tr_pr = "<w:trPr><w:tblHeader/></w:trPr>" if (r_idx == 0 and table_repeat_header) else ""
            rows_xml.append(
                f"<w:tr>{tr_pr}"
                f"<w:tc><w:p><w:r><w:t>指标项 {r_idx + 1}</w:t></w:r></w:p></w:tc>"
                f"<w:tc><w:p><w:r><w:t>{100 + r_idx}</w:t></w:r></w:p></w:tc>"
                f"</w:tr>"
            )
        body_parts.append(f"<w:tbl>{''.join(rows_xml)}</w:tbl>")

    orient_attr = f' w:orient="{orient}"' if orient != "portrait" else ""
    sect_pr = (
        f"<w:sectPr>"
        f'<w:pgSz w:w="{page_w}" w:h="{page_h}"{orient_attr}/>'
        f'<w:pgMar w:top="{margin_top}" w:bottom="1440" w:left="{margin_left}" w:right="1800" w:header="720" w:footer="720"/>'
        f"</w:sectPr>"
    )
    document_xml = (
        f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<w:document xmlns:w="{w_ns}"><w:body>{"".join(body_parts)}{sect_pr}</w:body></w:document>'
    )
    content_types_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="xml" ContentType="application/xml"/>'
        "</Types>"
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types_xml)
        zf.writestr("word/document.xml", document_xml)
        zf.writestr("word/settings.xml", settings_xml)
        zf.writestr("word/styles.xml", styles_xml)
        zf.writestr("word/fontTable.xml", font_table_xml)
    return buf.getvalue()


def _build_minimal_pdf_bytes(page_count: int) -> bytes:
    kids = " ".join(f"{3 + i} 0 R" for i in range(page_count))
    leaf_objs = b"".join(
        f"{3 + i} 0 obj << /Type /Page /Parent 2 0 R >> endobj\n".encode("ascii")
        for i in range(page_count)
    )
    return (
        b"%PDF-1.4\n"
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n"
        + f"2 0 obj << /Type /Pages /Kids [{kids}] /Count {page_count} >> endobj\n".encode("ascii")
        + leaf_objs
        + b"%%EOF\n"
    )


def test_docx_verifier_passes_compliant_a4_wps_songti_heiti_toc_and_repeat_header_docx() -> None:
    docx_bytes = _build_synthetic_docx(explicit_page_breaks=12)
    res = verify_docx_page_budget_and_wps_compat(docx_bytes)
    assert res["schema"] == LAYOUT_VERIFIER_SCHEMA
    assert res["passed"] is True
    assert res["withinPageLimit"] is True
    assert res["maxMainPages"] == DEFAULT_MAX_MAIN_PAGES == 65
    assert 12 <= res["effectivePageCount"] <= 20
    assert res["excessPages"] == 0
    assert res["rendererUsed"] == "ooxml_estimator"
    assert res["wpsCompat"]["passed"] is True
    assert res["wpsCompat"]["updateFieldsEnabled"] is True
    assert res["wpsCompat"]["explicitUpdateFieldsTrue"] is True
    assert res["wpsCompat"]["a4PortraitCompliant"] is True
    assert res["wpsCompat"]["marginsCompliant"] is True
    assert res["wpsCompat"]["cjkFontFallbackComplete"] is True
    assert res["wpsCompat"]["hasSongti"] is True
    assert res["wpsCompat"]["hasHeiti"] is True
    assert res["wpsCompat"]["hasTimesNewRoman"] is True
    assert res["wpsCompat"]["tocFieldPresent"] is True
    assert res["wpsCompat"]["tablesWithRepeatHeader"] == 1
    assert res["errorCodes"] == []
    assert FORBIDDEN_BRACKETS_RE.search(res["summaryText"]) is None


def test_docx_verifier_blocks_over_65_page_main_volume_with_chapter_trim_suggestions() -> None:
    over_docx = _build_synthetic_docx(explicit_page_breaks=69, include_toc=False, multirow_table_rows=0)
    res = verify_docx_page_budget_and_wps_compat(over_docx)
    assert res["passed"] is False
    assert res["withinPageLimit"] is False
    assert res["effectivePageCount"] >= 69
    assert res["excessPages"] >= 4
    assert ERROR_MAIN_EXCEEDS_65_PAGES in res["errorCodes"]
    assert len(res["trimSuggestions"]) >= 1
    for tip in res["trimSuggestions"]:
        assert FORBIDDEN_BRACKETS_RE.search(tip) is None
        assert BANNED_TECH_RE.search(tip) is None


def test_docx_verifier_flags_tight_page_safety_margin_warning_at_64_pages() -> None:
    tight_docx = _build_synthetic_docx(explicit_page_breaks=64, include_toc=False, multirow_table_rows=0)
    res = verify_docx_page_budget_and_wps_compat(tight_docx)
    assert res["passed"] is True
    assert res["withinPageLimit"] is True
    assert res["effectivePageCount"] == 64
    assert res["safetyMarginPages"] == 1
    assert WARN_PAGE_SAFETY_MARGIN_TIGHT in res["warningCodes"]


@pytest.mark.parametrize("update_mode", ["missing", "false"])
def test_docx_verifier_rejects_missing_or_disabled_wps_update_fields(update_mode: str) -> None:
    bad_docx = _build_synthetic_docx(settings_update_fields=update_mode, explicit_page_breaks=5)
    res = verify_docx_page_budget_and_wps_compat(bad_docx)
    assert res["passed"] is False
    assert res["wpsCompat"]["updateFieldsEnabled"] is False
    assert ERROR_MISSING_WPS_UPDATE_FIELDS in res["errorCodes"]


@pytest.mark.parametrize(
    "geom_kwargs",
    [
        {"page_w": 16838, "page_h": 11906, "orient": "landscape"},
        {"page_w": 11906, "page_h": 16838, "margin_top": 360},
    ],
)
def test_docx_verifier_rejects_non_a4_or_invalid_margin_geometry(geom_kwargs: dict[str, Any]) -> None:
    bad_docx = _build_synthetic_docx(explicit_page_breaks=5, **geom_kwargs)
    res = verify_docx_page_budget_and_wps_compat(bad_docx)
    assert res["passed"] is False
    assert ERROR_NON_A4_PORTRAIT_GEOMETRY in res["errorCodes"]


@pytest.mark.parametrize(
    "font_kwargs",
    [
        {"include_songti": False},
        {"include_heiti": False, "include_times": False},
    ],
)
def test_docx_verifier_rejects_missing_cjk_or_latin_serif_font_declarations(
    font_kwargs: dict[str, Any],
) -> None:
    bad_docx = _build_synthetic_docx(explicit_page_breaks=5, **font_kwargs)
    res = verify_docx_page_budget_and_wps_compat(bad_docx)
    assert res["passed"] is False
    assert res["wpsCompat"]["cjkFontFallbackComplete"] is False
    assert ERROR_MISSING_CJK_FONT_FALLBACK in res["errorCodes"]


def test_docx_verifier_warns_when_multirow_table_lacks_repeat_tbl_header() -> None:
    docx_no_hdr = _build_synthetic_docx(
        explicit_page_breaks=5,
        multirow_table_rows=10,
        table_repeat_header=False,
    )
    res = verify_docx_page_budget_and_wps_compat(docx_no_hdr)
    assert res["passed"] is True
    assert WARN_MULTIROW_TABLE_NO_HEADER in res["warningCodes"]
    assert res["wpsCompat"]["tablesWithRepeatHeader"] == 0


def _build_xxe_docx_bytes() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(
            "word/document.xml",
            '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><w:document/>',
        )
    return buf.getvalue()


@pytest.mark.parametrize(
    "bad_archive",
    [
        b"",
        b"PK-corrupt-not-a-valid-zip-stream",
        _build_xxe_docx_bytes(),
    ],
)
def test_docx_verifier_rejects_corrupt_empty_or_xxe_archives_cleanly(bad_archive: bytes) -> None:
    res = verify_docx_page_budget_and_wps_compat(bad_archive)
    assert res["passed"] is False
    assert res["errorCodes"] == [ERROR_INVALID_DOCX_ARCHIVE]
    assert FORBIDDEN_BRACKETS_RE.search(res["summaryText"]) is None


@pytest.mark.parametrize("expected_pages", [1, 38, 65, 69])
def test_count_pdf_pages_from_bytes_parses_page_trees_accurately(expected_pages: int) -> None:
    pdf_bytes = _build_minimal_pdf_bytes(expected_pages)
    assert count_pdf_pages_from_bytes(pdf_bytes) == expected_pages


@pytest.mark.parametrize(
    "shim_mode,sim_pdf_pages,expect_pass,expect_renderer,expect_code",
    [
        ("ok", 52, True, "libreoffice_pdf", ""),
        ("ok", 68, False, "libreoffice_pdf", ERROR_MAIN_EXCEEDS_65_PAGES),
        ("missing_bin", 0, True, "ooxml_estimator", WARN_LIBREOFFICE_FALLBACK),
    ],
)
def test_tier2_libreoffice_binary_shim_enforces_pdf_page_count_and_graceful_fallback(
    tmp_path: Path,
    shim_mode: str,
    sim_pdf_pages: int,
    expect_pass: bool,
    expect_renderer: str,
    expect_code: str,
) -> None:
    docx_bytes = _build_synthetic_docx(explicit_page_breaks=10, include_toc=False)
    if shim_mode == "missing_bin":
        lo_bin = str(tmp_path / "nonexistent-soffice-binary")
    else:
        helper_py = tmp_path / "fake_soffice_helper.py"
        helper_py.write_text(
            "import pathlib, sys\n"
            "args = sys.argv[1:]\n"
            "out_idx = args.index('--outdir')\n"
            "out_dir = pathlib.Path(args[out_idx + 1])\n"
            f"pages = {sim_pdf_pages}\n"
            "kids = ' '.join(f'{3 + i} 0 R' for i in range(pages))\n"
            "leaves = ''.join(f'{3 + i} 0 obj << /Type /Page /Parent 2 0 R >> endobj\\n' for i in range(pages))\n"
            "pdf = (\n"
            "    '%PDF-1.4\\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\\n'\n"
            "    f'2 0 obj << /Type /Pages /Kids [{kids}] /Count {pages} >> endobj\\n'\n"
            "    + leaves + '%%EOF\\n'\n"
            ").encode('ascii')\n"
            "(out_dir / 'main_volume.pdf').write_bytes(pdf)\n",
            encoding="utf-8",
        )
        if sys.platform.startswith("win"):
            shim = tmp_path / "soffice_shim.cmd"
            shim.write_text(
                f'@echo off\r\n"{sys.executable}" "{helper_py}" %*\r\n',
                encoding="utf-8",
            )
        else:
            shim = tmp_path / "soffice_shim.sh"
            shim.write_text(
                f'#!/bin/sh\nexec "{sys.executable}" "{helper_py}" "$@"\n',
                encoding="utf-8",
            )
            shim.chmod(0o755)
        lo_bin = str(shim)

    res = verify_docx_page_budget_and_wps_compat(
        docx_bytes,
        libreoffice_binary=lo_bin,
        timeout_seconds=15.0,
    )
    assert res["passed"] is expect_pass
    assert res["rendererUsed"] == expect_renderer
    if shim_mode == "ok":
        assert res["libreofficeInvoked"] is True
        assert res["pdfPageCount"] == sim_pdf_pages
        assert res["effectivePageCount"] == sim_pdf_pages
        if expect_code:
            assert expect_code in res["errorCodes"]
    else:
        assert expect_code in res["warningCodes"]


def test_submission_bundle_manifest_wps_layout_check_blocks_over_65_docx_and_passes_compliant_docx() -> None:
    ok_main_docx = _build_synthetic_docx(explicit_page_breaks=18)
    app_docx = _build_synthetic_docx(explicit_page_breaks=6)
    pptx_stub = b"PK\x03\x04valid-roadshow-deck-bytes"
    md_stub = "评委追问防守手卡与合规自检清单正文".encode("utf-8")

    ok_manifest = build_dual_volume_submission_manifest(
        title="数字消费券青年履约体验实证调查报告",
        artifacts={
            "main_report_docx": ok_main_docx,
            "appendix_volume_docx": app_docx,
            "roadshow_deck_pptx": pptx_stub,
            "defense_checklist_md": md_stub,
        },
        main_volume_pages=20,
        appendix_volume_pages=6,
        include_wps_layout_check=True,
    )
    assert ok_manifest["wpsLayoutCheck"]["passed"] is True
    ok_audit = audit_dual_volume_submission_manifest(ok_manifest)
    assert ok_audit["passed"] is True
    assert ok_audit["wpsLayoutCheck"]["passed"] is True

    # Even if declared main_volume_pages claims 40, physical 68-page .docx is caught and blocked!
    over_main_docx = _build_synthetic_docx(explicit_page_breaks=68, include_toc=False)
    over_manifest = build_dual_volume_submission_manifest(
        title="数字消费券青年履约体验实证调查报告",
        artifacts={
            "main_report_docx": over_main_docx,
            "appendix_volume_docx": app_docx,
            "roadshow_deck_pptx": pptx_stub,
            "defense_checklist_md": md_stub,
        },
        main_volume_pages=40,
        appendix_volume_pages=6,
        include_wps_layout_check=True,
    )
    assert over_manifest["wpsLayoutCheck"]["passed"] is False
    over_audit = audit_dual_volume_submission_manifest(over_manifest)
    assert over_audit["passed"] is False
    assert "main_volume_page_budget_exceeded" in over_audit["errorCodes"]


def test_live_node_editor_export_real_docx_passes_python_wps_65_page_verifier() -> None:
    node_docx = _run_node_frontend(
        """
        const { snapshotRecipe } = await import('./lib/research-quality.ts');
        const { createEditorContent, parseEditorContent } = await import('./lib/editor-model.ts');
        const { buildDualVolumeDocx } = await import('./lib/editor-export.ts');

        const snap = await snapshotRecipe(
          {
            method: 'frequency',
            n: 150,
            total: 150,
            excluded: 0,
            missingRows: 0,
            invalidRows: 0,
            metrics: [{ label: '有效样本量', value: 150 }],
            headers: ['受访分组', '样本数', '占比(%)', '累计占比(%)'],
            rows: [
              ['大一新生', '48', '32.0', '32.0'],
              ['高年级本科生', '62', '41.3', '73.3'],
              ['硕博研究生', '40', '26.7', '100.0'],
            ],
            warnings: [],
            interpretation: '三个学段受访样本分布均衡。',
          },
          {
            title: '受访样本学段构成三线表',
            sourceName: '田野调查锁定数据.csv',
            sourceUrl: '',
            sourceHash: 'b'.repeat(64),
            classification: 'user_provided',
          },
        );

        const base = createEditorContent();
        const content = parseEditorContent({
          ...base,
          version: 2,
          title: '高校智慧食堂减盐营养餐推广实证调查报告',
          subtitle: '基于分层配额扫码调查与异质性评估',
          quality: { version: 1, results: [snap], findings: [] },
          report: [
            {
              id: 'sec-abs',
              title: '摘要',
              body: '本研究面向高校师生开展分层配额扫码问卷调查，评估减盐营养餐定价与履约满意度。',
              source: '实证摘要',
            },
            {
              id: 'sec-ch1',
              title: '一、抽样设计与样本分布特征',
              body: '课题组依托微信扫码防伪海报与单设备频控回收高质量有效问卷。',
              source: '田野调查',
              blocks: [
                {
                  id: 'blk-p1',
                  kind: 'paragraph',
                  text: '课题组依托微信扫码防伪海报与单设备频控回收高质量有效问卷。',
                  evidenceId: '',
                  valueColumn: 1,
                },
                {
                  id: 'blk-t1',
                  kind: 'table',
                  text: '受访样本学段构成三线表',
                  evidenceId: snap.id,
                  valueColumn: 1,
                },
              ],
            },
            {
              id: 'sec-app',
              title: '附录一 调查问卷与编码说明',
              body: '附录列示完整调查问卷题项与编码簿。',
              source: '独立附录',
            },
          ],
        });

        const dual = await buildDualVolumeDocx(content, content);
        const mainB64 = Buffer.from(await dual.mainDocx.arrayBuffer()).toString('base64');
        const appB64 = Buffer.from(await dual.appendixDocx.arrayBuffer()).toString('base64');
        process.stdout.write(JSON.stringify({ mainB64, appB64 }));
        """,
        {},
    )
    main_bytes = base64.b64decode(node_docx["mainB64"])
    app_bytes = base64.b64decode(node_docx["appB64"])

    main_verdict = verify_docx_page_budget_and_wps_compat(main_bytes)
    assert main_verdict["passed"] is True, main_verdict
    assert main_verdict["withinPageLimit"] is True
    assert 1 <= main_verdict["effectivePageCount"] <= 15
    assert main_verdict["wpsCompat"]["passed"] is True
    assert main_verdict["wpsCompat"]["updateFieldsEnabled"] is True
    assert main_verdict["wpsCompat"]["explicitUpdateFieldsTrue"] is True
    assert main_verdict["wpsCompat"]["a4PortraitCompliant"] is True
    assert main_verdict["wpsCompat"]["cjkFontFallbackComplete"] is True
    assert main_verdict["wpsCompat"]["tocFieldPresent"] is True
    assert main_verdict["wpsCompat"]["tablesWithRepeatHeader"] >= 1

    app_verdict = verify_docx_page_budget_and_wps_compat(app_bytes)
    assert app_verdict["passed"] is True, app_verdict
    assert app_verdict["wpsCompat"]["explicitUpdateFieldsTrue"] is True
