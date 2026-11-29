"""Permanent CI guard #37 (CI-BE-37) for pre-submission red-team gate, AI-usage ledger, section drafting & citation honesty (Wave 32).

Comprehensively verifies across `pre_submission_gate.py`, `report_ai_usage.py`, `section_draft.py`, `reports.py`,
`POST /api/reports/preflight-audit`, `GET /api/projects/{id}/report/ai-usage`, `POST/GET /api/agent/drafts`,
and `POST/GET /api/projects/{id}/report/versions`:
1. Pre-submission red-team gate (`run_preflight_audit` & `/api/reports/preflight-audit`):
   - Catches cross-sectional causal overreach, SRS-on-convenience-sample misuse without Deff, >65-page breaches,
     blind-review school/person/student-ID/email leaks, simulated/synthetic data without clean removal,
     stale competition titles, logit complete separation SE/OR explosions, micro-sample EFA/SEM, over-threshold SEM spin,
     circular K-Means+GBDT validation, orphan NLP sections, `p=0.000` notation, and bracket residue;
   - Preserves legitimate exemptions (anonymized schools, reference lists, RCT/DID designs, Firth logit) and protocol bounds.
2. AI-usage ledger (`report_ai_usage.py` & `/api/projects/{id}/report/ai-usage`):
   - Enforces 4-role RBAC (`owner`/`editor`/`viewer`/`outsider`) + personal call isolation (peers never see each other's calls),
     service revision/deletion matching, secret-in-model-name redaction, timezone honesty, and zero credential/content leakage.
3. Fact-placeholder section drafting (`section_draft.py` & `/api/agent/drafts`):
   - Drops invented ASCII/full-width digits and unverified `{F99}` placeholders, sanitizes outbound brackets while preserving
     `{F1}`/LaTeX/simulation sentinels, blocks API secret leakage (`422 sensitive_input`), and enforces concurrency & `20/h` caps.
4. Report reference verification honesty (`reports.py` & `/api/projects/{id}/report/versions`):
   - Preserves unverified (`pending`/`metadata_only`/`rejected`) citation states without silent promotion, rejects forged states
     or unregistered evidence links, and enforces 100% pure Chinese de-technicalized error messages (`0` `500`, `0` stack traces).
"""
from __future__ import annotations

import asyncio
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import io
import json
from pathlib import Path
import re
from uuid import uuid4
import zipfile

from fastapi.testclient import TestClient
from pypdf import PdfWriter
import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session as OrmSession
from sqlalchemy.pool import StaticPool

from application.providers import FixtureProvider
from evix_api.app import create_app
from infrastructure.database.models import (
    Base,
    Member,
    Operation,
    Project,
    Proposal,
    RateEvent,
    Service,
    Session as DbSessionModel,
    Team,
    User,
    now,
)
from infrastructure.security import encrypt, keyed
from infrastructure.settings import Settings
from multi_agent.agents.reviewer_agent.tools import submission_preflight as preflight_tool
from multi_agent.agents.writing_agent.services import pre_submission_gate as gate_domain
from multi_agent.agents.writing_agent.services import report_ai_usage as ai_usage_domain
from multi_agent.agents.writing_agent.services import section_draft as draft_domain
from shared.errors import ProviderFailure

TRUSTED_ORIGIN = "http://127.0.0.1:3180"
TEAM_A_ID = "11111111-3737-4111-8111-111111111111"
TEAM_B_ID = "22222222-3737-4222-8222-222222222222"
PROJECT_A_ID = "33333333-3737-4333-8333-333333333333"
PROJECT_B_ID = "99999999-3737-4999-8999-999999999999"
SERVICE_REPORT_ID = "44444444-3737-4444-8444-444444444444"
SERVICE_NO_REPORT_ID = "55555555-3737-4555-8555-555555555555"
SERVICE_STALE_ID = "66666666-3737-4666-8666-666666666666"
SERVICE_DELETED_ID = "77777777-3737-4777-8777-777777777777"
SERVICE_EDITOR_ID = "88888888-3737-4888-8888-888888888888"

OWNER_ID = "aaaaaaaa-3737-4aaa-8aaa-aaaaaaaaaaaa"
EDITOR_ID = "dddddddd-3737-4ddd-8ddd-dddddddddddd"
VIEWER_ID = "cccccccc-3737-4ccc-8ccc-cccccccccccc"
OUTSIDER_ID = "bbbbbbbb-3737-4bbb-8bbb-bbbbbbbbbbbb"
CANARY_API_SECRET = "sk-preflight-ai-guard-canary-3737abcdef123456"

_CHINESE_CHAR_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKET_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_LEAK_TRACE_OR_PATH_RE = re.compile(
    r"Traceback\s*\(most recent call last\)"
    r"|File\s+\"[^\"]+\",\s*line\s+\d+"
    r"|(?<![A-Za-z])[A-Za-z]:(?:\\|/(?!/))[^\s\"'<>]+"
    r"|(?:/(?:Users|home|var|tmp|etc|opt|private|root)/[^\s\"'<>]+)"
)
_EXCEPTION_CLASS_RE = re.compile(
    r"\b(?:UnsafeBody|ValueError|RuntimeError|TypeError|KeyError|AttributeError|OSError|OverflowError"
    r"|SQLAlchemyError|IntegrityError|ValidationError|RequestValidationError)\b"
)
_PRIVATE_JARGON_RE = re.compile(r"\b(?:ReAct|EpistemicGraph|BYOK)\b|Track\s*[12]", re.IGNORECASE)


class ConfigurableGuardProvider(FixtureProvider):
    """Deterministic offline provider supporting controlled fault/echo injection for section_draft."""

    def __init__(self) -> None:
        super().__init__()
        self.draft_override = None

    async def section_draft(self, config, key, message):
        if self.draft_override is not None:
            self.calls += 1
            return await self.draft_override(config, key, message)
        return await super().section_draft(config, key, message)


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
        database_url="postgresql+psycopg://evix_user:guard37_pw@127.0.0.1:55432/evix_p0_test",
        allowed_origins=[TRUSTED_ORIGIN],
        invited_emails=[
            "owner@example.test",
            "editor@example.test",
            "viewer@example.test",
            "outsider@example.test",
        ],
        auth_secret="a1b2c3d4e5f60718293a4b5c6d7e8f90" * 2,
        keyring={"v1": "0f1e2d3c4b5a69788796a5b4c3d2e1f0" * 2},
        mail_mode="fixture",
        provider_mode="fixture",
        sav_temp_dir=tmp_path / "sav-guard-37",
        preflight_temp_dir=tmp_path / "preflight-guard-37",
    )


@pytest.fixture
def guard_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("EVIX_ENABLE_LIVE_SCHOLAR_API", "0")
    monkeypatch.setenv("OPENAI_API_KEY", "")
    monkeypatch.setenv("DEEPSEEK_API_KEY", "")

    engine = _make_sqlite_engine()
    settings = _make_settings(tmp_path)
    ts_utc = now()
    ts_naive = ts_utc.replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts_naive)

    creds = {
        "owner": ("guard37-owner-cookie-1111111111", "guard37-owner-csrf"),
        "editor": ("guard37-editor-cookie-2222222222", "guard37-editor-csrf"),
        "viewer": ("guard37-viewer-cookie-3333333333", "guard37-viewer-csrf"),
        "outsider": ("guard37-outsider-cookie-4444444444", "guard37-outsider-csrf"),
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
                {"id": TEAM_A_ID, "name": "预审红队核验课题组甲"},
                {"id": TEAM_B_ID, "name": "跨租户隔离课题组乙"},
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
                    "title": "县域社区老年助餐服务可持续机制调查",
                    "revision": 1,
                    "questionnaire_revision": 1,
                    "created_at": ts_naive,
                },
                {
                    "id": PROJECT_B_ID,
                    "team_id": TEAM_B_ID,
                    "title": "异租户私有调查项目",
                    "revision": 1,
                    "questionnaire_revision": 0,
                    "created_at": ts_naive,
                },
            ],
        )

    with OrmSession(engine) as orm_session:
        services = [
            Service(
                id=SERVICE_REPORT_ID,
                user_id=OWNER_ID,
                label="报告拟稿主服务",
                provider="openai",
                base_url="https://api.openai.com/v1",
                model="gpt-4o-mini",
                max_output_tokens=1024,
                capabilities=["questionnaire", "research", "report", "defense"],
                revision=1,
                key_id=settings.active_key_id,
                iv=b"\x00" * 12,
                ciphertext=b"",
                deleted=False,
            ),
            Service(
                id=SERVICE_NO_REPORT_ID,
                user_id=OWNER_ID,
                label="仅问卷能力服务",
                provider="deepseek",
                base_url="https://api.deepseek.com/v1",
                model="deepseek-chat",
                max_output_tokens=1024,
                capabilities=["questionnaire"],
                revision=1,
                key_id=settings.active_key_id,
                iv=b"\x00" * 12,
                ciphertext=b"",
                deleted=False,
            ),
            Service(
                id=SERVICE_STALE_ID,
                user_id=OWNER_ID,
                label="已升级版本服务",
                provider="qwen",
                base_url="https://dashscope.aliyuncs.com/compatible-mode/v1",
                model="qwen-plus",
                max_output_tokens=1024,
                capabilities=["questionnaire", "report"],
                revision=3,
                key_id=settings.active_key_id,
                iv=b"\x00" * 12,
                ciphertext=b"",
                deleted=False,
            ),
            Service(
                id=SERVICE_DELETED_ID,
                user_id=OWNER_ID,
                label="已软删除历史服务",
                provider="openai",
                base_url="https://api.openai.com/v1",
                model="gpt-4o",
                max_output_tokens=1024,
                capabilities=["questionnaire", "report"],
                revision=1,
                key_id=settings.active_key_id,
                iv=b"\x00" * 12,
                ciphertext=b"",
                deleted=True,
            ),
            Service(
                id=SERVICE_EDITOR_ID,
                user_id=EDITOR_ID,
                label="编辑成员自有服务",
                provider="deepseek",
                base_url="https://api.deepseek.com/v1",
                model="deepseek-chat",
                max_output_tokens=1024,
                capabilities=["questionnaire", "report"],
                revision=1,
                key_id=settings.active_key_id,
                iv=b"\x00" * 12,
                ciphertext=b"",
                deleted=False,
            ),
        ]
        for svc in services:
            encrypt(settings, svc, CANARY_API_SECRET)
        orm_session.add_all(services)
        orm_session.commit()

    provider = ConfigurableGuardProvider()
    app = create_app(settings, provider=provider, engine=engine)
    with TestClient(app) as client:
        yield {
            "client": client,
            "creds": creds,
            "engine": engine,
            "settings": settings,
            "provider": provider,
        }
    engine.dispose()


def _headers(creds: dict[str, tuple[str, str]], role: str = "owner") -> dict[str, str]:
    ck, csrf = creds[role]
    return {
        "Origin": TRUSTED_ORIGIN,
        "Cookie": f"evix_session={ck}",
        "X-CSRF-Token": csrf,
    }


def _assert_clean_chinese_response(resp, expected_status: int | tuple[int, ...], *, check_brackets: bool = True) -> dict:
    allowed = (expected_status,) if isinstance(expected_status, int) else expected_status
    assert resp.status_code != 500, f"Unexpected 500 Internal Server Error: {resp.text}"
    assert resp.status_code in allowed, f"Expected {allowed}, got {resp.status_code}: {resp.text}"
    raw_text = resp.text
    assert CANARY_API_SECRET not in raw_text, "Encrypted API secret canary leaked in HTTP response"
    if check_brackets:
        assert not _FORBIDDEN_BRACKET_RE.search(raw_text), f"Forbidden brackets in response: {raw_text}"
    assert not _LEAK_TRACE_OR_PATH_RE.search(raw_text), f"Traceback or host path leaked: {raw_text}"
    assert not _EXCEPTION_CLASS_RE.search(raw_text), f"Python exception class leaked: {raw_text}"
    assert not _PRIVATE_JARGON_RE.search(raw_text), f"Private engineering jargon leaked: {raw_text}"
    payload = resp.json()
    if resp.status_code >= 400:
        err = payload.get("error") if isinstance(payload.get("error"), dict) else payload
        msg = err.get("message", "")
        assert isinstance(msg, str) and _CHINESE_CHAR_RE.search(msg), f"Error must be pure Chinese: {payload}"
    return payload


def _clean_preflight_payload(**overrides) -> dict:
    abstract_body = (
        "围绕县域社区老年助餐网点运营瓶颈与长者复购意愿，本研究在某某大学匿名赛队规范下采用三阶段分层概率比例抽样，"
        "结合设计效应 Deff = 1.42 核算目标样本并回收有效问卷 618 份。采用 Mann-Whitney U 检验、Cliff's δ 效应量与稳健标准误回归开展分析，"
        "发现步行可达时间与餐食适老化评分同助餐复购意愿呈显著正向相关关系（p < 0.0001），鉴于横截面调查边界谨慎解释其统计关联。"
        "据此提出面向街道民政部门与助餐运营方的阶梯补贴、移动送餐接驳与数字化透明公示四项改进对策。"
    )
    base = {
        "title": "银发餐桌的温度与半径：县域社区老年助餐可持续机制调查",
        "subtitle": "基于 618 份分层抽样问卷的实证研究",
        "competitionName": gate_domain.DEFAULT_COMPETITION_17,
        "expectedEdition": 17,
        "requireBlindReview": True,
        "estimatedPages": 54,
        "sections": [
            {"id": "s-abs", "title": "摘要", "body": abstract_body},
            {
                "id": "s-sampling",
                "title": "调查方案与抽样设计",
                "body": "采用街道—社区—住户三阶段分层抽样，引入设计效应 Deff = 1.42 修正简单随机抽样基准样本量，共回收有效样本 n=618。\n表 3-1 分层抽样框与分配权重",
            },
            {
                "id": "s-emp",
                "title": "实证分析与假设检验",
                "body": "在横截面调查约束下，送餐准点率与复购意愿呈显著统计相关关系（p < 0.0001）。\n图 4-1 适老化评分与复购意愿分布",
            },
            {
                "id": "s-app",
                "title": "附录与合规说明",
                "body": "赛队院校统一脱敏为某某大学，指导教师：已脱敏。文末附第十七届辅助工具使用说明（人机协同台账），全部原始问卷由人工核验。",
            },
        ],
        "results": [],
    }
    base.update(overrides)
    return base


def _valid_draft_request(**overrides) -> dict:
    body = {
        "schemaVersion": 1,
        "idempotencyKey": str(uuid4()),
        "section": {
            "node": "ch4.empirical",
            "title": "实证结果与稳健性讨论",
            "purpose": "汇报核心回归与组间差异发现并交代横截面推断边界",
            "moves": ["先给出有效样本与核心关联结论", "再结合图表拆解分组异质性"],
            "needs": ["样本规模", "效应量与显著性"],
            "length": [180, 420],
        },
        "project": {
            "title": "县域社区老年助餐可持续机制调查",
            "objective": "识别影响社区长者持续使用助餐点的可达性与定价门槛",
            "population": "县城建成区 60 周岁及以上常住老年人",
            "competitionName": gate_domain.DEFAULT_COMPETITION_17,
        },
        "facts": [
            {"id": "F1", "text": "有效回收问卷 618 份，有效率 91.4%"},
            {"id": "F2", "text": "步行 10 分钟内助餐点覆盖组复购意愿均值高出 0.64 分（p < 0.0001）"},
        ],
        "findings": [
            {
                "title": "步行半径构成助餐复购首要约束",
                "interpretation": "可达性感知与复购意愿呈显著正向关联",
                "scope": "横截面调查结果不作直接因果外推",
                "action": "街道民政办在空白网格增设社区取餐微站点",
            }
        ],
        "existing": "",
        "serviceId": SERVICE_REPORT_ID,
        "serviceRevision": 1,
        "consent": True,
    }
    body.update(overrides)
    return body


def _valid_report_save_content(references: list[dict] | None = None) -> dict:
    res_hash = "a" * 64
    src_hash = "b" * 64
    refs = (
        references
        if references is not None
        else [
            {
                "id": "ref-verified-1",
                "type": "J",
                "authors": ["李明", "王芳"],
                "title": "社区养老助餐服务空间可达性评价",
                "source": "中国老年学杂志",
                "publisher": "",
                "place": "",
                "year": "2025",
                "volume": "45",
                "issue": "3",
                "pages": "52-59",
                "edition": "",
                "date": "",
                "accessed": "2026-10-12",
                "url": "https://example.test/papers/elderly-canteen",
                "doi": "10.1000/test.2025.03",
                "number": "",
                "text": "",
                "verification": "verified",
                "locator": "第 55 页表 2",
            },
            {
                "id": "ref-unverified-pending",
                "type": "EB/OL",
                "authors": ["县民政局"],
                "title": "县域老年助餐试点网点公示名录",
                "source": "政务公开网",
                "publisher": "",
                "place": "",
                "year": "2026",
                "volume": "",
                "issue": "",
                "pages": "",
                "edition": "",
                "date": "2026-06-01",
                "accessed": "2026-10-15",
                "url": "https://example.test/gov/canteen-list",
                "doi": "",
                "number": "",
                "text": "",
                "verification": "pending",
                "locator": "待人工二次核对原文链接",
            },
        ]
    )
    return {
        "version": 3,
        "title": "县域社区老年助餐服务可持续机制调查报告",
        "subtitle": "基于分层抽样的实证研究",
        "accent": "teal",
        "references": refs,
        "quality": {
            "version": 1,
            "results": [
                {
                    "id": "res-1",
                    "title": "步行可达性与复购意愿交叉表",
                    "sourceName": "survey_clean.csv",
                    "sourceUrl": "",
                    "sourceHash": src_hash,
                    "resultHash": res_hash,
                    "classification": "user_provided",
                    "method": "crosstab",
                    "n": 618,
                    "total": 618,
                    "headers": ["分组", "比例"],
                    "rows": [["10分钟内", 0.78], ["10分钟外", 0.44]],
                    "metrics": [{"label": "Cramér V", "value": 0.34}],
                    "warnings": [],
                }
            ],
            "findings": [
                {
                    "id": "find-1",
                    "title": "可达性显著关联复购意愿",
                    "question": "步行时间是否与复购意愿相关？",
                    "evidenceIds": ["res-1"],
                    "interpretation": "近距离组复购率更高",
                    "alternatives": "可能受社区年龄结构混杂影响",
                    "scope": "仅限样本覆盖街道",
                    "action": "优化社区取餐点布局",
                    "status": "confirmed",
                    "confirmedHashes": {"res-1": res_hash},
                }
            ],
        },
        "report": [
            {
                "id": "sec-1",
                "title": "核心实证发现",
                "body": "调查结果显示步行距离与复购意愿呈正向关联。",
                "source": "调研数据整理",
                "findingIds": ["find-1"],
                "findingSnapshots": {"find-1": "近距离组复购率更高（Cramér V = 0.34）"},
                "blocks": [
                    {
                        "id": "blk-1",
                        "kind": "table",
                        "text": "表 4-1 步行距离与复购率分布",
                        "evidenceId": "res-1",
                        "valueColumn": 1,
                    }
                ],
            }
        ],
        "slides": [
            {
                "id": "slide-1",
                "title": "研究结论概览",
                "body": "步行可达性是核心瓶颈",
                "aside": "样本 n = 618",
                "notes": "",
                "layout": "cover",
            }
        ],
    }


# ===========================================================================
# 1. Pre-Submission Red-Team Gate (`pre_submission_gate.py` & HTTP Route)
# ===========================================================================


def test_preflight_audit_clean_17th_edition_report_passes_with_perfect_score(guard_env):
    client = guard_env["client"]
    resp = client.post(
        "/api/reports/preflight-audit",
        headers={"Origin": TRUSTED_ORIGIN},
        json=_clean_preflight_payload(),
    )
    data = _assert_clean_chinese_response(resp, 200)
    assert resp.headers.get("cache-control") == "no-store"
    assert data["ok"] is True
    assert data["passed"] is True
    assert data["score"] == 100
    assert data["summary"] == {"errors": 0, "warnings": 0, "infos": 0}
    assert data["checks"] == []
    assert data["recommendations"] == []


@pytest.mark.parametrize(
    ("case_id", "mutator", "expected_check_id", "expected_severity", "expect_passed"),
    [
        (
            "stale_zhengda_cup_title",
            lambda p: p.update(competitionName="正大杯第十六届全国大学生市场调查与分析大赛"),
            "stale_competition_title",
            "error",
            False,
        ),
        (
            "simulated_sentinel_undisclosed_leak",
            lambda p: p["sections"][2].update(body="\u3010教学模拟数据：仅用于课堂推演\u3011本节样本均值为 4.21。"),
            "simulation_or_ai_leak",
            "error",
            False,
        ),
        (
            "synthetic_seed_or_ai_boilerplate_leak",
            lambda p: p["sections"][2].update(body="以下数据由随机种子 2026 生成的合成数据直接填充。"),
            "simulation_or_ai_leak",
            "error",
            False,
        ),
        (
            "blind_concrete_university_leak",
            lambda p: p["sections"][1].update(body="本团队依托浙江工商大学统计与数学学院开展实地拦访。"),
            "blind_school_leak",
            "error",
            False,
        ),
        (
            "blind_advisor_or_captain_name_leak",
            lambda p: p["sections"][3].update(body="指导教师：周明远；队长：林知夏。人机协同台账已备查。"),
            "blind_person_leak",
            "error",
            False,
        ),
        (
            "blind_student_id_or_phone_leak",
            lambda p: p["sections"][3].update(body="赛队联络学号：2023110988，人机协同台账完整。"),
            "blind_contact_leak",
            "error",
            False,
        ),
        (
            "blind_real_email_leak",
            lambda p: p["sections"][3].update(body="问卷反馈联系邮箱 survey_team@zjgsu.edu.cn，人机协同台账完整。"),
            "blind_contact_leak",
            "error",
            False,
        ),
        (
            "explicit_over_65_pages_breach",
            lambda p: p.update(estimatedPages=68),
            "page_budget_exceeded",
            "error",
            False,
        ),
        (
            "char_estimated_over_65_pages_breach",
            lambda p: (
                p.update(estimatedPages=None),
                p["sections"][2].update(body="稳健统计相关性分析显示社区助餐服务可及性有待优化。" * 1850 + "\n图 4-1 分布"),
            ),
            "page_budget_exceeded",
            "warn",
            True,
        ),
        (
            "abstract_under_150_chars",
            lambda p: p["sections"][0].update(body="本研究调查了社区老年助餐点，回收问卷618份并提出建议。"),
            "abstract_too_short",
            "warn",
            True,
        ),
        (
            "abstract_over_1400_chars",
            lambda p: p["sections"][0].update(body="本研究围绕社区老年助餐服务可达性与复购意愿开展分层调查分析。" * 52),
            "abstract_too_long",
            "warn",
            True,
        ),
        (
            "cross_sectional_causal_overreach",
            lambda p: p["sections"][2].update(body="模型证明网点距离缩短直接导致老年人助餐复购率翻倍。\n图 4-1 助餐复购"),
            "causal_overreach",
            "warn",
            True,
        ),
        (
            "srs_formula_on_convenience_sample_without_deff",
            lambda p: (
                p["sections"][0].update(body=p["sections"][0]["body"].replace("设计效应 Deff = 1.42", "样本核算标准")),
                p["sections"][1].update(
                    body="本研究采用街头方便抽样与配额抽样，直接套用简单随机抽样样本量公式计算得 n=385。\n表 3-1 样本分布"
                ),
            ),
            "srs_on_convenience_sample",
            "warn",
            True,
        ),
        (
            "logit_complete_separation_high_se_or",
            lambda p: p["sections"][2].update(
                body="二元 Logistic 回归显示补贴变量 OR = 412.6，标准误 SE = 38.4，正向预测意愿。\n表 4-2 回归结果"
            ),
            "complete_separation_se",
            "error",
            False,
        ),
        (
            "micro_sample_factor_or_sem_overreach",
            lambda p: (
                p["sections"][0].update(body=p["sections"][0]["body"].replace("618", "64")),
                p["sections"][1].update(body="因天气限制实际回收有效样本 n=64，引入 Deff=1.2。\n表 3-1 样本"),
                p["sections"][2].update(body="在有效样本 n=64 上构建结构方程 SEM 与探索性因子分析 EFA。\n图 4-1 路径"),
            ),
            "micro_sample_factor_model",
            "error",
            False,
        ),
        (
            "poor_sem_fit_claimed_good",
            lambda p: p["sections"][2].update(
                body="结构方程输出 RMSEA=0.118，CFI=0.82，TLI=0.79，表明模型拟合效果良好。\n图 4-1 模型"
            ),
            "sem_fit_overreach",
            "error",
            False,
        ),
        (
            "circular_kmeans_gbdt_and_orphan_nlp_and_zero_p",
            lambda p: (
                p["sections"][2].update(
                    body="将 K-Means 聚类标签作为目标变量训练 XGBoost 分类器，验证分类准确率达 99.6%（p = 0.000），\u300c满意度\u300d极高。\n表 4-1 评估"
                ),
                p["sections"].append(
                    {"id": "s-nlp", "title": "评论词云展示", "body": "对开放题开展分词词频与词云渲染展示高频热词。"}
                ),
            ),
            "circular_cluster_classifier",
            "error",
            False,
        ),
    ],
)
def test_preflight_audit_catches_red_team_flaws(
    guard_env, case_id: str, mutator, expected_check_id: str, expected_severity: str, expect_passed: bool
):
    payload = _clean_preflight_payload()
    mutator(payload)
    resp = guard_env["client"].post(
        "/api/reports/preflight-audit",
        headers={"Origin": TRUSTED_ORIGIN},
        json=payload,
    )
    audited = _assert_clean_chinese_response(resp, 200)
    by_id = {c["id"]: c for c in audited["checks"]}
    assert expected_check_id in by_id, f"[{case_id}] Expected {expected_check_id}, got {list(by_id)}"
    assert by_id[expected_check_id]["severity"] == expected_severity
    assert audited["passed"] is expect_passed
    if case_id == "circular_kmeans_gbdt_and_orphan_nlp_and_zero_p":
        assert "orphan_nlp_section" in by_id
        assert "zero_p_value_notation" in by_id
        assert "bracket_punctuation_residue" in by_id


@pytest.mark.parametrize(
    ("case_id", "mutator", "absent_check_id", "present_check_id"),
    [
        (
            "anonymized_school_terms_allowed",
            lambda p: p["sections"][1].update(
                body="调研覆盖某某大学、某高校、重点高校、公办高校及北京市大学生群体，采用 Deff=1.3 分层抽样。\n表 3-1 样本"
            ),
            "blind_school_leak",
            None,
        ),
        (
            "references_section_university_journal_allowed",
            lambda p: p["sections"].append(
                {
                    "id": "s-ref",
                    "title": "参考文献",
                    "body": "王晓东. 社区养老服务研究. 中南财经政法大学学报, 2025(2): 44-52.",
                }
            ),
            "blind_school_leak",
            None,
        ),
        (
            "blind_review_disabled_flag_honored",
            lambda p: (
                p.update(requireBlindReview=False),
                p["sections"][1].update(body="本研究由武汉理工大学团队完成，采用 Deff=1.3 分层抽样。\n表 3-1 样本"),
            ),
            "blind_school_leak",
            None,
        ),
        (
            "experimental_did_or_rct_allows_causal_claim",
            lambda p: p["sections"][2].update(
                body="基于多期双重差分 DID 准自然实验设计，试点补贴直接导致助餐签约率提升 14.2%。\n表 4-1 效应估计"
            ),
            "causal_overreach",
            None,
        ),
        (
            "firth_penalized_logit_allows_large_or_note",
            lambda p: p["sections"][2].update(
                body="针对稀疏格导致的完全分离（原 SE=28.5），已改用 Firth 惩罚似然回归校准参数。\n表 4-2 校准模型"
            ),
            "complete_separation_se",
            None,
        ),
        (
            "structured_result_table_complete_separation_and_missing_exhibits_caught",
            lambda p: (
                p["sections"][1].update(body="采用分层抽样并引入 Deff=1.42，共回收有效样本 n=618。"),
                p["sections"][2].update(body="实证模型提示距离存在负向关联。"),
                p["sections"][3].update(body="赛队信息均已脱敏处理。"),
                p.update(
                    results=[
                        {
                            "title": "二元 Logit 回归系数表",
                            "method": "logistic_regression",
                            "headers": ["变量", "OR", "标准误"],
                            "rows": [["特殊补贴组", 245.0, 29.8]],
                        }
                    ]
                ),
            ),
            "missing_numbered_exhibits",
            "complete_separation_se",
        ),
    ],
)
def test_preflight_audit_respects_safe_exemptions_and_structured_result_tables(
    guard_env, case_id: str, mutator, absent_check_id: str, present_check_id: str | None
):
    payload = _clean_preflight_payload()
    mutator(payload)
    resp = guard_env["client"].post(
        "/api/reports/preflight-audit",
        headers={"Origin": TRUSTED_ORIGIN},
        json=payload,
    )
    audited = _assert_clean_chinese_response(resp, 200)
    ids = {c["id"] for c in audited["checks"]}
    assert absent_check_id not in ids, f"[{case_id}] False positive {absent_check_id}: {audited['checks']}"
    if present_check_id is not None:
        assert present_check_id in ids
        assert "missing_ai_disclosure" in ids


@pytest.mark.parametrize(
    ("case_id", "headers", "body_factory", "expected_status"),
    [
        (
            "cross_site_sec_fetch_blocked_403",
            {"Origin": TRUSTED_ORIGIN, "Sec-Fetch-Site": "cross-site", "Content-Type": "application/json"},
            lambda: b"{}",
            403,
        ),
        (
            "unknown_field_rejected_422",
            {"Origin": TRUSTED_ORIGIN, "Content-Type": "application/json"},
            lambda: json.dumps({"title": "测试", "unexpectedField": True}).encode("utf-8"),
            422,
        ),
        (
            "duplicate_json_key_rejected_422",
            {"Origin": TRUSTED_ORIGIN, "Content-Type": "application/json"},
            lambda: b'{"title": "A", "title": "B"}',
            422,
        ),
        (
            "oversized_payload_rejected_413",
            {"Origin": TRUSTED_ORIGIN, "Content-Type": "application/json"},
            lambda: b'{"title":"' + (b"a" * 2_550_000) + b'"}',
            413,
        ),
    ],
)
def test_preflight_audit_http_security_and_sanitization(
    guard_env, case_id: str, headers: dict[str, str], body_factory, expected_status: int
):
    resp = guard_env["client"].post("/api/reports/preflight-audit", headers=headers, content=body_factory())
    _assert_clean_chinese_response(resp, expected_status)


# ===========================================================================
# 2. AI-Usage Ledger (`report_ai_usage.py` & `GET /api/projects/{id}/report/ai-usage`)
# ===========================================================================


@pytest.mark.parametrize(
    ("role", "expected_status", "expected_record_count"),
    [
        ("anonymous", 401, 0),
        ("forged_cookie", 401, 0),
        ("owner", 200, 3),
        ("editor", 200, 1),
        ("viewer", 200, 0),
        ("outsider", 404, 0),
    ],
)
def test_ai_usage_ledger_4_role_rbac_and_personal_scope_isolation(
    guard_env, role: str, expected_status: int, expected_record_count: int
):
    engine = guard_env["engine"]
    t0 = datetime(2026, 10, 20, 8, 30, 15, 123000, tzinfo=timezone.utc)
    t1 = t0 + timedelta(seconds=4)

    with OrmSession(engine) as orm_session:
        orm_session.add_all(
            [
                Proposal(
                    id="10000000-3737-4000-8000-000000000001",
                    user_id=OWNER_ID,
                    project_id=PROJECT_A_ID,
                    service_id=SERVICE_REPORT_ID,
                    service_revision=1,
                    input_revision=0,
                    idempotency_key=str(uuid4()),
                    payload_hash="1" * 64,
                    status="ready",
                    design={"secretDraftText": "绝不出现在台账中的私密问卷题干"},
                    created_at=t0,
                    dispatched_at=t0,
                    finished_at=t1,
                ),
                Proposal(
                    id="10000000-3737-4000-8000-000000000002",
                    user_id=OWNER_ID,
                    project_id=PROJECT_A_ID,
                    service_id=SERVICE_STALE_ID,
                    service_revision=1,
                    input_revision=0,
                    idempotency_key=str(uuid4()),
                    payload_hash="2" * 64,
                    status="failed",
                    design=None,
                    error_code="provider_failure",
                    created_at=t0 + timedelta(minutes=1),
                    dispatched_at=t0 + timedelta(minutes=1),
                    finished_at=t1 + timedelta(minutes=1),
                ),
                Proposal(
                    id="10000000-3737-4000-8000-000000000003",
                    user_id=OWNER_ID,
                    project_id=PROJECT_A_ID,
                    service_id=SERVICE_DELETED_ID,
                    service_revision=1,
                    input_revision=0,
                    idempotency_key=str(uuid4()),
                    payload_hash="3" * 64,
                    status="outcome_unknown",
                    design=None,
                    created_at=t0 + timedelta(minutes=2),
                    dispatched_at=t0 + timedelta(minutes=2),
                    finished_at=None,
                ),
                Proposal(
                    id="20000000-3737-4000-8000-000000000001",
                    user_id=EDITOR_ID,
                    project_id=PROJECT_A_ID,
                    service_id=SERVICE_EDITOR_ID,
                    service_revision=1,
                    input_revision=0,
                    idempotency_key=str(uuid4()),
                    payload_hash="4" * 64,
                    status="ready",
                    design={"secretDraftText": "编辑成员私有草稿"},
                    created_at=t0 + timedelta(minutes=3),
                    dispatched_at=t0 + timedelta(minutes=3),
                    finished_at=t1 + timedelta(minutes=3),
                ),
            ]
        )
        orm_session.commit()

    if role == "anonymous":
        hdrs = {"Origin": TRUSTED_ORIGIN}
    elif role == "forged_cookie":
        hdrs = {"Origin": TRUSTED_ORIGIN, "Cookie": "evix_session=invalid-forged-token"}
    else:
        hdrs = _headers(guard_env["creds"], role)

    resp = guard_env["client"].get(f"/api/projects/{PROJECT_A_ID}/report/ai-usage", headers=hdrs)
    payload = _assert_clean_chinese_response(resp, expected_status)
    if expected_status == 200:
        assert resp.headers.get("cache-control") == "no-store"
        assert "Cookie" in (resp.headers.get("vary") or "")
        assert payload["schema"] == "AiUsageLedger/v1"
        assert payload["coverage"] == "partial"
        assert payload["projectId"] == PROJECT_A_ID
        assert payload["scope"] == ai_usage_domain.SCOPE
        assert len(payload["records"]) == expected_record_count
        assert "绝不出现在台账中的私密问卷题干" not in resp.text
        assert "api.openai.com" not in resp.text
        if role == "owner":
            by_id = {r["id"]: r for r in payload["records"]}
            r_active = by_id["10000000-3737-4000-8000-000000000001"]
            assert r_active["status"] == "succeeded"
            assert r_active["provider"] == "openai"
            assert r_active["model"] == "gpt-4o-mini"
            assert r_active["inputHash"] is None and r_active["outputHash"] is None
            # Stale service revision (1 != 3) and soft-deleted service must hide provider/model
            assert by_id["10000000-3737-4000-8000-000000000002"]["provider"] is None
            assert by_id["10000000-3737-4000-8000-000000000002"]["model"] is None
            assert by_id["10000000-3737-4000-8000-000000000003"]["provider"] is None
            assert by_id["10000000-3737-4000-8000-000000000003"]["status"] == "unknown"


@pytest.mark.parametrize(
    ("case_id", "meta_overrides", "expected_status", "expected_provider", "expected_model", "expect_ts"),
    [
        ("status_ready", {"status": "ready"}, "succeeded", "openai", "gpt-4o-mini", True),
        ("status_outcome_unknown", {"status": "outcome_unknown"}, "unknown", "openai", "gpt-4o-mini", True),
        ("status_running", {"status": "running"}, "running", "openai", "gpt-4o-mini", True),
        ("status_queued", {"status": "queued"}, "queued", "openai", "gpt-4o-mini", True),
        ("status_failed", {"status": "failed"}, "failed", "openai", "gpt-4o-mini", True),
        ("status_cancelled", {"status": "cancelled"}, "cancelled", "openai", "gpt-4o-mini", True),
        ("status_unrecognized_maps_unknown", {"status": "mystery_state"}, "unknown", "openai", "gpt-4o-mini", True),
        (
            "revision_mismatch_nullifies_provider_and_model",
            {"service_revision": 1, "current_service_revision": 2},
            "succeeded",
            None,
            None,
            True,
        ),
        (
            "bool_revision_rejected_via_strict_int_check",
            {"service_revision": True, "current_service_revision": True},
            "succeeded",
            None,
            None,
            True,
        ),
        ("unknown_provider_nullified", {"provider": "unlisted_vendor"}, "succeeded", None, "gpt-4o-mini", True),
        (
            "secret_marker_in_model_name_redacted",
            {"model": "custom-sk-live-secret-token"},
            "succeeded",
            "openai",
            None,
            True,
        ),
        (
            "naive_datetime_never_assumed_utc",
            {
                "dispatched_at": datetime(2026, 10, 20, 9, 0, 0),
                "finished_at": datetime(2026, 10, 20, 9, 0, 5),
            },
            "succeeded",
            "openai",
            "gpt-4o-mini",
            False,
        ),
    ],
)
def test_proposal_usage_record_status_revision_secret_and_timezone_contracts(
    case_id: str,
    meta_overrides: dict,
    expected_status: str,
    expected_provider: str | None,
    expected_model: str | None,
    expect_ts: bool,
):
    aware_t0 = datetime(2026, 10, 20, 9, 0, 0, 450000, tzinfo=timezone.utc)
    aware_t1 = datetime(2026, 10, 20, 9, 0, 3, 900000, tzinfo=timezone.utc)
    base_meta = {
        "id": "prop-1",
        "service_revision": 2,
        "current_service_revision": 2,
        "provider": "openai",
        "model": "gpt-4o-mini",
        "status": "ready",
        "dispatched_at": aware_t0,
        "finished_at": aware_t1,
        "ignored_secret": CANARY_API_SECRET,
    }
    base_meta.update(meta_overrides)
    rec = ai_usage_domain.proposal_usage_record(base_meta)
    assert rec["status"] == expected_status, f"[{case_id}] status mismatch"
    assert rec["provider"] == expected_provider, f"[{case_id}] provider mismatch"
    assert rec["model"] == expected_model, f"[{case_id}] model mismatch"
    assert rec["purpose"] == "questionnaire"
    assert CANARY_API_SECRET not in json.dumps(rec)
    if expect_ts:
        assert rec["requestedAt"] == "2026-10-20T09:00:00.450Z"
        assert rec["finishedAt"] == "2026-10-20T09:00:03.900Z"
    else:
        assert rec["requestedAt"] is None and rec["finishedAt"] is None


# ===========================================================================
# 3. Section Drafting (`section_draft.py` & `POST/GET /api/agent/drafts`)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "raw_model_output", "fact_ids", "expect_failure", "expected_kept", "expected_dropped"),
    [
        (
            "valid_placeholders_sorted_and_fenced_json_accepted",
            "```json\n"
            + json.dumps(
                {
                    "paragraphs": [
                        {"text": "本节首先依据{F10}与{F2}归纳可达性差异，并再次对照{F2}说明稳健性。"},
                    ]
                },
                ensure_ascii=False,
            )
            + "\n```",
            {"F2", "F10"},
            False,
            1,
            0,
        ),
        (
            "invented_ascii_digits_dropped",
            json.dumps(
                {
                    "paragraphs": [
                        {"text": "私自编造样本量 618 份的段落必须被丢弃。"},
                        {"text": "严格通过占位符引用已登记事实：{F1}。"},
                    ]
                },
                ensure_ascii=False,
            ),
            {"F1"},
            False,
            1,
            1,
        ),
        (
            "invented_fullwidth_digits_dropped",
            json.dumps(
                {
                    "paragraphs": [
                        {"text": "使用全角数字６１８伪装绕过的段落同样被丢弃。"},
                        {"text": "合规段落仅引用登记事实：{F1}。"},
                    ]
                },
                ensure_ascii=False,
            ),
            {"F1"},
            False,
            1,
            1,
        ),
        (
            "unverified_unknown_fact_placeholder_F99_dropped",
            json.dumps(
                {
                    "paragraphs": [
                        {"text": "引用了未登记事实占位符{F99}的失实段落。"},
                        {"text": "引用已核实登记事实{F1}的合规段落。"},
                    ]
                },
                ensure_ascii=False,
            ),
            {"F1"},
            False,
            1,
            1,
        ),
        (
            "all_paragraphs_invalid_raises_provider_failure",
            json.dumps(
                {
                    "paragraphs": [
                        {"text": "私编百分比 82.5% 无占位符。"},
                        {"text": "引用不存在的{F88}。"},
                    ]
                },
                ensure_ascii=False,
            ),
            {"F1"},
            True,
            0,
            0,
        ),
        (
            "cjk_brackets_and_braces_sanitized_while_preserving_placeholders_math_and_sim_sentinel",
            json.dumps(
                {
                    "paragraphs": [
                        {
                            "text": "\u3010教学模拟数据\u3011在\u300c社区助餐\u300d与\u3010小结\u3011[分组比较]中，{非占位花括号}被剥离而{F1}、[[图:fig-a]]与$\\alpha < \\beta$完好保留。"
                        }
                    ]
                },
                ensure_ascii=False,
            ),
            {"F1"},
            False,
            1,
            0,
        ),
        (
            "excess_paragraphs_capped_at_8_and_counted_in_dropped",
            json.dumps(
                {"paragraphs": [{"text": "合规事实段落引用：{F1}。"} for _ in range(11)]},
                ensure_ascii=False,
            ),
            {"F1"},
            False,
            8,
            3,
        ),
    ],
)
def test_parse_draft_enforces_fact_placeholders_drops_invented_digits_and_sanitizes_punctuation(
    case_id: str,
    raw_model_output: str,
    fact_ids: set[str],
    expect_failure: bool,
    expected_kept: int,
    expected_dropped: int,
):
    if expect_failure:
        with pytest.raises(ProviderFailure) as exc_info:
            draft_domain.parse_draft(raw_model_output, fact_ids)
        assert exc_info.value.code == "invalid_response"
        return

    parsed = draft_domain.parse_draft(raw_model_output, fact_ids)
    assert len(parsed["paragraphs"]) == expected_kept, f"[{case_id}] kept mismatch"
    assert parsed["droppedParagraphs"] == expected_dropped, f"[{case_id}] dropped mismatch"
    if case_id == "valid_placeholders_sorted_and_fenced_json_accepted":
        assert parsed["paragraphs"][0]["facts"] == ["F2", "F10"]
    if case_id == "cjk_brackets_and_braces_sanitized_while_preserving_placeholders_math_and_sim_sentinel":
        txt = parsed["paragraphs"][0]["text"]
        assert txt.startswith("\u3010教学模拟数据\u3011")
        assert "“社区助餐”" in txt
        assert "（分组比较）" in txt
        assert "{F1}" in txt
        assert "[[图:fig-a]]" in txt
        assert "$\\alpha < \\beta$" in txt
        stripped = txt.replace("\u3010教学模拟数据\u3011", "")
        assert not _FORBIDDEN_BRACKET_RE.search(stripped)


@pytest.mark.parametrize(
    ("case_id", "custom_headers", "mutator", "expected_status", "expected_code"),
    [
        ("unauthenticated_post_401", {"Origin": TRUSTED_ORIGIN}, lambda _b: None, 401, "session_required"),
        (
            "cross_origin_csrf_403",
            {"Origin": "https://evil.example.test", "Cookie": "evix_session=guard37-owner-cookie-1111111111", "X-CSRF-Token": "guard37-owner-csrf"},
            lambda _b: None,
            403,
            "origin_forbidden",
        ),
        ("missing_consent_422", None, lambda b: b.update(consent=False), 422, "consent_required"),
        (
            "invalid_fact_id_F0_422",
            None,
            lambda b: b.update(facts=[{"id": "F0", "text": "非法零编号事实"}]),
            422,
            "invalid_input",
        ),
        (
            "duplicate_fact_id_422",
            None,
            lambda b: b.update(facts=[{"id": "F1", "text": "事实一"}, {"id": "F1", "text": "重复事实一"}]),
            422,
            "invalid_input",
        ),
        (
            "inverted_or_boolean_section_length_422",
            None,
            lambda b: b["section"].update(length=[500, 120]),
            422,
            "invalid_input",
        ),
        (
            "ascii_control_char_in_existing_422",
            None,
            lambda b: b.update(existing="已有草稿含控制字符\x07异常"),
            422,
            "invalid_input",
        ),
        (
            "prompt_exceeds_40kb_limit_422",
            None,
            lambda b: b.update(
                outline=[{"title": f"章节{i}", "excerpt": "社区助餐可达性与服务半径综合评估摘录" * 20} for i in range(45)]
            ),
            422,
            "input_too_large",
        ),
        (
            "stale_service_revision_409",
            None,
            lambda b: b.update(serviceId=SERVICE_STALE_ID, serviceRevision=1),
            409,
            "revision_conflict",
        ),
        (
            "missing_report_capability_422",
            None,
            lambda b: b.update(serviceId=SERVICE_NO_REPORT_ID, serviceRevision=1),
            422,
            "capability_unavailable",
        ),
        (
            "canary_secret_in_facts_or_existing_blocked_422",
            None,
            lambda b: b.update(existing=f"误粘贴密钥 {CANARY_API_SECRET} 到草稿正文"),
            422,
            "sensitive_input",
        ),
        (
            "canary_secret_in_outline_blocked_422",
            None,
            lambda b: b.update(outline=[{"title": "摘要", "excerpt": f"包含 {CANARY_API_SECRET} 的摘录"}]),
            422,
            "sensitive_input",
        ),
    ],
)
def test_agent_drafts_http_validation_csrf_and_secret_blocking(
    guard_env,
    case_id: str,
    custom_headers: dict[str, str] | None,
    mutator,
    expected_status: int,
    expected_code: str,
):
    client = guard_env["client"]
    hdrs = custom_headers if custom_headers is not None else _headers(guard_env["creds"], "owner")
    req_body = _valid_draft_request()
    mutator(req_body)
    calls_before = guard_env["provider"].calls
    resp = client.post("/api/agent/drafts", headers=hdrs, json=req_body)
    payload = _assert_clean_chinese_response(resp, expected_status)
    assert payload["error"]["code"] == expected_code, f"[{case_id}] unexpected error code: {payload}"
    assert guard_env["provider"].calls == calls_before


def test_agent_draft_offline_lifecycle_idempotency_and_cross_user_isolation(guard_env):
    client = guard_env["client"]
    owner_hdrs = _headers(guard_env["creds"], "owner")
    outsider_hdrs = _headers(guard_env["creds"], "outsider")

    req_body = _valid_draft_request()
    created = _assert_clean_chinese_response(
        client.post("/api/agent/drafts", headers=owner_hdrs, json=req_body),
        201,
    )
    assert created["status"] == "ready"
    assert created["classification"] == "proposed"
    assert len(created["paragraphs"]) == 2
    assert created["paragraphs"][1]["facts"] == ["F1"]
    assert guard_env["provider"].calls == 1

    # Exact idempotent replay does not invoke provider again
    replayed = _assert_clean_chinese_response(
        client.post("/api/agent/drafts", headers=owner_hdrs, json=req_body),
        201,
    )
    assert replayed["id"] == created["id"]
    assert guard_env["provider"].calls == 1

    # Same idempotencyKey with mutated payload -> 409 idempotency_conflict
    tampered = deepcopy(req_body)
    tampered["existing"] = "篡改后的不同补充正文"
    conflict = _assert_clean_chinese_response(
        client.post("/api/agent/drafts", headers=owner_hdrs, json=tampered),
        409,
    )
    assert conflict["error"]["code"] == "idempotency_conflict"

    # Owner GET receipt succeeds; outsider GET and service theft get 404
    fetched = _assert_clean_chinese_response(
        client.get(f"/api/agent/drafts/{created['id']}", headers=owner_hdrs),
        200,
    )
    assert fetched["id"] == created["id"]
    _assert_clean_chinese_response(
        client.get(f"/api/agent/drafts/{created['id']}", headers=outsider_hdrs),
        404,
    )
    stolen_svc = _assert_clean_chinese_response(
        client.post("/api/agent/drafts", headers=outsider_hdrs, json=_valid_draft_request()),
        404,
    )
    assert stolen_svc["error"]["code"] == "not_found"


def test_agent_draft_provider_secret_echo_and_timeout_fail_closed(guard_env):
    client = guard_env["client"]
    owner_hdrs = _headers(guard_env["creds"], "owner")
    provider = guard_env["provider"]

    async def _echo_secret(_cfg, _key, _msg):
        return json.dumps({"paragraphs": [{"text": f"模型异常回显密钥 {CANARY_API_SECRET} 与 { '{F1}' }"}]}, ensure_ascii=False)

    provider.draft_override = _echo_secret
    echo_resp = _assert_clean_chinese_response(
        client.post("/api/agent/drafts", headers=owner_hdrs, json=_valid_draft_request()),
        201,
    )
    assert echo_resp["status"] == "failed"
    assert echo_resp["errorCode"] == "invalid_response"
    assert echo_resp["paragraphs"] == []

    async def _timeout_call(_cfg, _key, _msg):
        raise TimeoutError("simulated upstream timeout")

    provider.draft_override = _timeout_call
    timeout_req = _valid_draft_request(existing="触发超时保护的独立请求")
    timeout_resp = _assert_clean_chinese_response(
        client.post("/api/agent/drafts", headers=owner_hdrs, json=timeout_req),
        201,
    )
    assert timeout_resp["status"] == "outcome_unknown"
    assert timeout_resp["errorCode"] == "provider_timeout"

    # Re-sending identical inputFingerprint with a new idempotencyKey while outcome_unknown exists -> 409 outcome_unknown
    provider.draft_override = None
    retry_same_fp = deepcopy(timeout_req)
    retry_same_fp["idempotencyKey"] = str(uuid4())
    blocked = _assert_clean_chinese_response(
        client.post("/api/agent/drafts", headers=owner_hdrs, json=retry_same_fp),
        409,
    )
    assert blocked["error"]["code"] == "outcome_unknown"


def test_agent_draft_active_lock_and_hourly_20_rate_limit(guard_env):
    client = guard_env["client"]
    owner_hdrs = _headers(guard_env["creds"], "owner")
    engine = guard_env["engine"]
    settings = guard_env["settings"]

    active_key = str(uuid4())
    with OrmSession(engine) as orm_session:
        orm_session.add(
            Operation(
                user_id=OWNER_ID,
                scope=draft_domain.SCOPE,
                key=active_key,
                payload_hash="f" * 64,
                response={
                    "schemaVersion": 1,
                    "id": active_key,
                    "status": "running",
                    "classification": "proposed",
                    "providerMode": "fixture",
                    "modelCalled": True,
                    "inputFingerprint": "e" * 64,
                    "node": "ch4.empirical",
                    "serviceId": SERVICE_REPORT_ID,
                    "serviceRevision": 1,
                    "createdAt": draft_domain.iso(now()),
                    "finishedAt": None,
                    "paragraphs": [],
                    "droppedParagraphs": 0,
                    "errorCode": None,
                    "usage": None,
                },
            )
        )
        orm_session.commit()

    busy = _assert_clean_chinese_response(
        client.post("/api/agent/drafts", headers=owner_hdrs, json=_valid_draft_request()),
        429,
    )
    assert busy["error"]["code"] == "call_active"

    # Backdate the running operation past 120s so it auto-expires to outcome_unknown, then seed 20 RateEvents
    rate_scope = keyed(settings, "agent-draft-call-rate/v1", OWNER_ID)
    with OrmSession(engine) as orm_session:
        op = orm_session.get(Operation, (OWNER_ID, draft_domain.SCOPE, active_key))
        op.response = {**op.response, "createdAt": draft_domain.iso(now() - timedelta(seconds=300))}
        for _ in range(20):
            orm_session.add(RateEvent(scope=rate_scope))
        orm_session.commit()

    rate_blocked = _assert_clean_chinese_response(
        client.post("/api/agent/drafts", headers=owner_hdrs, json=_valid_draft_request()),
        429,
    )
    assert rate_blocked["error"]["code"] == "call_rate_limit"


# ===========================================================================
# 4. Report Citations Verification Honesty & 4-Role Report RBAC (`reports.py`)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator", "expected_status"),
    [
        ("preserves_pending_metadata_only_verified_rejected_without_auto_upgrading", lambda _c: None, 201),
        (
            "rejects_forged_verification_status_422",
            lambda c: c["references"][1].update(verification="auto_verified"),
            422,
        ),
        (
            "rejects_duplicate_reference_ids_422",
            lambda c: c["references"][1].update(id="ref-verified-1"),
            422,
        ),
        (
            "rejects_confirmed_finding_without_confirmed_hash_422",
            lambda c: c["quality"]["findings"][0].update(confirmedHashes={}),
            422,
        ),
        (
            "rejects_chart_block_referencing_unregistered_evidence_id_422",
            lambda c: c["report"][0]["blocks"][0].update(evidenceId="res-missing-999"),
            422,
        ),
    ],
)
def test_report_references_verification_honesty_and_unverified_citation_preservation(
    guard_env, case_id: str, mutator, expected_status: int
):
    client = guard_env["client"]
    owner_hdrs = _headers(guard_env["creds"], "owner")
    content = _valid_report_save_content()
    content["references"].extend(
        [
            {
                **deepcopy(content["references"][1]),
                "id": "ref-metadata-only",
                "verification": "metadata_only",
            },
            {
                **deepcopy(content["references"][1]),
                "id": "ref-rejected",
                "verification": "rejected",
            },
        ]
    )
    mutator(content)
    resp = client.post(
        f"/api/projects/{PROJECT_A_ID}/report/versions",
        headers=owner_hdrs,
        json={"content": content, "expectedRevision": 0, "idempotencyKey": str(uuid4())},
    )
    saved = _assert_clean_chinese_response(resp, expected_status)
    if expected_status == 201:
        fetched = _assert_clean_chinese_response(
            client.get(f"/api/projects/{PROJECT_A_ID}/report", headers=owner_hdrs),
            200,
        )
        ver_map = {r["id"]: r["verification"] for r in fetched["report"]["content"]["references"]}
        assert ver_map == {
            "ref-verified-1": "verified",
            "ref-unverified-pending": "pending",
            "ref-metadata-only": "metadata_only",
            "ref-rejected": "rejected",
        }, f"[{case_id}] Unverified citations must never be silently promoted to verified"
        assert saved["revision"] == 1


@pytest.mark.parametrize(
    ("role", "method", "expected_status"),
    [
        ("owner", "POST", 201),
        ("editor", "POST", 201),
        ("viewer", "POST", 403),
        ("viewer", "GET", 200),
        ("outsider", "POST", 404),
        ("outsider", "GET", 404),
    ],
)
def test_report_versions_4_role_rbac_and_cas_conflict(
    guard_env, role: str, method: str, expected_status: int
):
    client = guard_env["client"]
    hdrs = _headers(guard_env["creds"], role)
    if method == "GET":
        resp = client.get(f"/api/projects/{PROJECT_A_ID}/report", headers=hdrs)
        _assert_clean_chinese_response(resp, expected_status)
        return

    resp = client.post(
        f"/api/projects/{PROJECT_A_ID}/report/versions",
        headers=hdrs,
        json={
            "content": _valid_report_save_content(),
            "expectedRevision": 0,
            "idempotencyKey": str(uuid4()),
        },
    )
    _assert_clean_chinese_response(resp, expected_status)
    if expected_status == 201:
        # Stale expectedRevision=0 after revision 1 is committed must fail with 409 revision_conflict
        stale_resp = client.post(
            f"/api/projects/{PROJECT_A_ID}/report/versions",
            headers=hdrs,
            json={
                "content": _valid_report_save_content(),
                "expectedRevision": 0,
                "idempotencyKey": str(uuid4()),
            },
        )
        conflict = _assert_clean_chinese_response(stale_resp, 409)
        assert conflict["error"]["code"] == "revision_conflict"


# ===========================================================================
# 5. Wave 33: 17th-Edition <=65p Main-Body / Appendix Split, 8 National-Award
#    Red-Team Detectors & Reviewer Submission Preflight Sync (+36 cases)
# ===========================================================================


def _build_ooxml_package(fmt: str = "docx", *, paragraphs: list[str] | None = None) -> bytes:
    lines = paragraphs or ["盲审匿名合规正文"]
    if fmt == "docx":
        p_nodes = "".join(f"<w:p><w:r><w:t>{ln}</w:t></w:r></w:p>" for ln in lines)
        doc_xml = (
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            f"<w:body>{p_nodes}</w:body></w:document>"
        )
        parts = {
            "word/document.xml": doc_xml,
            "[Content_Types].xml": (
                '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                '<Override PartName="/word/document.xml" '
                'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
                "</Types>"
            ),
            "_rels/.rels": (
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rId1" '
                'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
                'Target="word/document.xml"/></Relationships>'
            ),
        }
    else:
        t_nodes = "".join(f"<a:p><a:r><a:t>{ln}</a:t></a:r></a:p>" for ln in lines)
        parts = {
            "ppt/presentation.xml": (
                '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>'
            ),
            "ppt/slides/slide1.xml": (
                '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
                'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
                f"<p:cSld><p:spTree><p:sp><p:txBody>{t_nodes}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>"
            ),
            "[Content_Types].xml": (
                '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                '<Override PartName="/ppt/presentation.xml" '
                'ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
                "</Types>"
            ),
            "_rels/.rels": (
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rId1" '
                'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
                'Target="ppt/presentation.xml"/></Relationships>'
            ),
        }
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for k, v in parts.items():
            zf.writestr(k, v)
    return buf.getvalue()


def _build_multi_page_pdf(page_count: int) -> bytes:
    writer = PdfWriter()
    for _ in range(page_count):
        writer.add_blank_page(width=240, height=240)
    writer.metadata = None
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


@pytest.mark.parametrize(
    ("case_id", "mutator", "present_ids", "absent_ids", "expect_passed"),
    [
        (
            "explicit_estimated_pages_over_65_remains_hard_error",
            lambda p: p.update(estimatedPages=66),
            {"page_budget_exceeded"},
            {"appendix_split_recommended"},
            False,
        ),
        (
            "large_appendix_alone_does_not_falsely_trigger_main_body_65p_breach",
            lambda p: (
                p.update(estimatedPages=None),
                p["sections"][2].update(body="稳健回归显示步行可达性与复购意愿呈正向相关关系（p < 0.0001）。" * 420 + "\n图 4-1 分布"),
                p["sections"][3].update(
                    title="附录一：完整调查问卷与半结构化访谈逐字稿",
                    body="调查问卷原文与访谈实录整理归档，人机协同台账备查。" * 1350,
                ),
            ),
            {"appendix_split_recommended"},
            {"page_budget_exceeded"},
            True,
        ),
        (
            "main_body_over_65_pages_without_large_appendix_flags_page_budget_exceeded",
            lambda p: (
                p.update(estimatedPages=None),
                p["sections"][2].update(body="多阶段分层调查显示社区助餐网点覆盖半径与复购率呈统计相关。" * 1750 + "\n图 4-1 趋势"),
            ),
            {"page_budget_exceeded"},
            {"appendix_split_recommended"},
            True,
        ),
        (
            "heavy_questionnaire_appendix_mixed_in_54p_draft_recommends_split",
            lambda p: p["sections"][3].update(
                title="附录二：正式调查问卷全文",
                body=(
                    "以下为本次调查问卷原文（附人机协同台账说明）：\n"
                    "Q1. 您的年龄所属区间？\nQ2. 您每周前往社区助餐点的频次？\n"
                    "Q3. 您对餐食低盐低脂搭配的满意度？\nQ4. 您可接受的单餐自付价格上限？\n"
                    + "受访者匿名填答选项与跳答逻辑校核记录。" * 22
                ),
            ),
            {"appendix_split_recommended"},
            {"page_budget_exceeded"},
            True,
        ),
        (
            "inline_full_questionnaire_dumped_in_body_chapter_recommends_split",
            lambda p: p["sections"][1].update(
                body=(
                    "采用三阶段分层抽样（Deff = 1.42，有效样本 n=618），表 3-1 如下，现将完整问卷粘贴于正文：\n"
                    "Q1. 您的常住街道类型？\nQ2. 您步行至最近助餐点耗时？\nQ3. 您对配送保温效果评价？\n"
                    "Q4. 您是否知晓长者助餐补贴？\nQ5. 您未来三个月复购意愿？\nQ6. 您的月均养老金区间？"
                )
            ),
            {"appendix_split_recommended"},
            {"page_budget_exceeded"},
            True,
        ),
        (
            "spec_a_980_char_abstract_with_bold_anchors_and_short_compliance_note_passes_100",
            lambda p: p["sections"][0].update(
                body=(
                    "围绕县域老龄化进程中社区老年助餐网点冷热不均与复购率分化痛点，本研究在某某大学匿名规范下构建"
                    "**三阶段分层概率比例抽样**框架，结合**设计效应 Deff = 1.42** 校准抽样误差，回收**有效样本 618 份**。"
                    "前哨阶段基于社区网格员半结构化深访提炼可达半径、菜品适老化与价格锚点三大构念，经预调查净化后采用"
                    "**探索性因子分析**、**结构方程模型**、**有序 Logit 回归**与**SHAP 边际贡献拆解**开展递进检验。"
                    "实证发现，步行十分钟可达圈覆盖对高频复购具有稳健正向关联（**OR = 2.46**，p < 0.0001），餐食低盐软烂度与"
                    "明厨亮灶信任感知发挥显著链式中介效应，且在独居高龄子群中边际弹性更为突出；聚类识别出**刚需高频依赖型**、"
                    "**价格敏感观望型**与**品质挑剔偶发型**三类客群。鉴于横截面非实验数据特征，全部结论严格界定为统计预测关联。"
                    "据此遵循参数断点绑定原则，建议**街道民政科**在步行盲区布设社区暖心取餐微站，**助餐运营中心**推行分档阶梯定价与"
                    "周度适老食谱公示，**市场监管所**建立食安抽检红黄牌熔断机制，预期在单餐补贴增幅可控前提下实现网格覆盖与复购双升。"
                    + "样本覆盖均衡且量表信效度稳健达标。" * 24
                    + "\n关键词：社区老年助餐；三阶段抽样；有序 Logit 回归；适老化改造；可持续运营"
                )
            ),
            set(),
            {"abstract_orphan_spill_zone", "abstract_too_long", "appendix_split_recommended", "page_budget_exceeded"},
            True,
        ),
    ],
)
def test_wave33_17th_edition_65_page_main_body_and_appendix_split_rules(
    guard_env,
    case_id: str,
    mutator,
    present_ids: set[str],
    absent_ids: set[str],
    expect_passed: bool,
):
    payload = _clean_preflight_payload()
    mutator(payload)
    resp = guard_env["client"].post(
        "/api/reports/preflight-audit",
        headers={"Origin": TRUSTED_ORIGIN},
        json=payload,
    )
    audited = _assert_clean_chinese_response(resp, 200)
    by_id = {c["id"]: c for c in audited["checks"]}
    for req_id in present_ids:
        assert req_id in by_id, f"[{case_id}] missing expected check {req_id}, got {list(by_id)}"
    for forbid_id in absent_ids:
        assert forbid_id not in by_id, f"[{case_id}] unexpected false positive {forbid_id}: {by_id[forbid_id]}"
    assert audited["passed"] is expect_passed
    if case_id == "spec_a_980_char_abstract_with_bold_anchors_and_short_compliance_note_passes_100":
        assert audited["score"] == 100
        assert audited["checks"] == []


@pytest.mark.parametrize(
    ("case_id", "mutator", "expected_check_id", "expected_severity", "expect_passed"),
    [
        (
            "abstract_orphan_spill_zone_1051_to_1450_chars",
            lambda p: p["sections"][0].update(
                body="本研究围绕县域社区老年助餐服务半径、餐食适老化评分与长者复购意愿开展分层概率抽样实证分析。" * 27
            ),
            "abstract_orphan_spill_zone",
            "warn",
            True,
        ),
        (
            "heywood_standardized_path_gt_1_in_prose",
            lambda p: p["sections"][2].update(
                body="结构方程路径估计显示感知品质对复购意愿的标准化路径系数 β = 1.492（p < 0.0001），正向预测意愿。\n图 4-1 路径"
            ),
            "heywood_pathological_loading",
            "error",
            False,
        ),
        (
            "heywood_negative_error_variance_in_prose",
            lambda p: p["sections"][2].update(
                body="验证性因子分析模型中潜变量测量残差方差 = -0.068，统计相关显著。\n表 4-1 估计"
            ),
            "heywood_pathological_loading",
            "error",
            False,
        ),
        (
            "heywood_standardized_loading_gt_1_in_structured_result_table",
            lambda p: p.update(
                results=[
                    {
                        "title": "验证性因子分析标准化载荷表",
                        "method": "cfa",
                        "headers": ["题项", "标准化载荷", "AVE"],
                        "rows": [["Q12 餐食软烂度", 1.184, 0.68]],
                    }
                ]
            ),
            "heywood_pathological_loading",
            "error",
            False,
        ),
        (
            "likert_adjacent_mean_imputation_warn",
            lambda p: p["sections"][1].update(
                body="采用分层抽样（Deff=1.42，有效样本 n=618），针对五级李克特量表题的少量空缺问卷采取附近数据取算术平均值的方式填充。\n表 3-1 清洗"
            ),
            "likert_mean_imputation",
            "warn",
            True,
        ),
        (
            "raw_cluster_token_chinese_default_error",
            lambda p: p["sections"][2].update(
                body="分群画像显示聚类类别_1 占比达 41.2%，与复购意愿呈统计相关。\n图 5-1 客群分布"
            ),
            "raw_software_or_cluster_token",
            "error",
            False,
        ),
        (
            "raw_cluster_token_english_and_spss_var_error",
            lambda p: p["sections"][2].update(
                body="交叉比较显示 Cluster_2 在原始题项 VAR00001 上的中位数显著偏低（p < 0.0001）。\n表 5-2 对比"
            ),
            "raw_software_or_cluster_token",
            "error",
            False,
        ),
        (
            "raw_vosviewer_watermark_and_structured_table_token_error",
            lambda p: (
                p["sections"][2].update(body="文献共现图谱截屏左下角保留 VOSviewer 软件标识。\n图 2-1 共现图谱"),
                p.update(
                    results=[
                        {
                            "title": "分群汇总表",
                            "method": "kmeans",
                            "headers": ["群组", "占比"],
                            "rows": [["Cluster_0", 0.52]],
                        }
                    ]
                ),
            ),
            "raw_software_or_cluster_token",
            "error",
            False,
        ),
        (
            "duplicate_word_typo_lvyou_and_yanjiu_warn",
            lambda p: p["sections"][2].update(
                body="围绕县域康养旅游旅游客源特征开展横截面实证研究研究发现距离相关显著。\n表 4-1 结果"
            ),
            "duplicate_word_typo",
            "warn",
            True,
        ),
        (
            "duplicate_word_typo_diaocha_xiaofei_jianyi_warn",
            lambda p: p["sections"][2].update(
                body="问卷调查调查显示长者助餐消费消费频次稳步上升，据此形成满意满意提升建议建议。\n图 4-2 统计"
            ),
            "duplicate_word_typo",
            "warn",
            True,
        ),
        (
            "cliche_saturation_8_plus_buzzwords_warn",
            lambda p: p["sections"][2].update(
                body=(
                    "综上所述，智慧养老赋能社区助餐成为有力抓手；由此可见，打造全方位服务闭环具有重要意义，"
                    "同时财政补贴也是一把双刃剑，由此可见仍需谨慎评估横截面相关关系。\n图 4-1 机制"
                )
            ),
            "cliche_saturation",
            "warn",
            True,
        ),
        (
            "ai_as_primary_method_deepseek_interactive_interview_error",
            lambda p: p["sections"][1].update(
                body="本研究采用三阶段分层抽样（Deff=1.42，有效样本 n=618），调查方法包括问卷法、DeepSeek 人工交互对话与深度访谈。\n表 3-1 方法"
            ),
            "ai_as_primary_survey_method",
            "error",
            False,
        ),
        (
            "ai_as_primary_method_visual_insight_and_chatgpt_data_error",
            lambda p: p["sections"][1].update(
                body="研究引入 Deff=1.42（有效样本 n=618），通过 DeepSeek 进行 AI 视觉洞察，并向 ChatGPT 提问获取一手样本数据。\n表 3-1 来源"
            ),
            "ai_as_primary_survey_method",
            "error",
            False,
        ),
        (
            "nonsignificant_action_overreach_inline_p_gt_005_warn",
            lambda p: p["sections"].append(
                {
                    "id": "s-act",
                    "title": "六、运营优化对策与建议",
                    "body": "尽管纸质传单发放频次在回归模型中影响不显著（p = 0.633），街道办仍应将其作为核心改进靶点并大力追加印刷预算。",
                }
            ),
            "nonsignificant_action_overreach",
            "warn",
            True,
        ),
        (
            "nonsignificant_action_overreach_cross_section_construct_warn",
            lambda p: (
                p["sections"][2].update(
                    body="横截面稳健回归显示变量“感知行为控制”对复购意愿影响不显著（B = 0.028, p = 0.633）。\n表 4-1 回归"
                ),
                p["sections"].append(
                    {
                        "id": "s-act",
                        "title": "六、发展对策与落地建议",
                        "body": "建议社区运营中心将感知行为控制列为重点改进靶点，大力提升线下宣讲频次。",
                    }
                ),
            ),
            "nonsignificant_action_overreach",
            "warn",
            True,
        ),
        (
            "editor_blocks_hydrated_for_heywood_and_raw_token_detection",
            lambda p: p["sections"][2].update(
                body="",
                blocks=[
                    {
                        "id": "blk-emp-1",
                        "kind": "paragraph",
                        "text": "在横截面约束下，路径模型报告 Std. β = 1.312，分群标签保留 Cluster_1。\n图 4-1 路径",
                    }
                ],
            ),
            "heywood_pathological_loading",
            "error",
            False,
        ),
    ],
)
def test_wave33_eight_national_award_red_team_detectors_via_http(
    guard_env,
    case_id: str,
    mutator,
    expected_check_id: str,
    expected_severity: str,
    expect_passed: bool,
):
    payload = _clean_preflight_payload()
    mutator(payload)
    resp = guard_env["client"].post(
        "/api/reports/preflight-audit",
        headers={"Origin": TRUSTED_ORIGIN},
        json=payload,
    )
    audited = _assert_clean_chinese_response(resp, 200)
    by_id = {c["id"]: c for c in audited["checks"]}
    assert expected_check_id in by_id, f"[{case_id}] expected {expected_check_id}, got {list(by_id)}"
    assert by_id[expected_check_id]["severity"] == expected_severity
    assert audited["passed"] is expect_passed
    if case_id == "editor_blocks_hydrated_for_heywood_and_raw_token_detection":
        assert "raw_software_or_cluster_token" in by_id


@pytest.mark.parametrize(
    ("case_id", "mutator", "absent_check_ids"),
    [
        (
            "spec_a_abstract_1012_chars_with_bold_and_keywords_line_exempt",
            lambda p: p["sections"][0].update(
                body="围绕县域**社区老年助餐**可达性与复购意愿开展分层调查（有效样本 618 份，p < 0.0001）。" * 23
                + "\n关键词：老年助餐；分层抽样；有序回归；适老化"
            ),
            {"abstract_orphan_spill_zone", "abstract_too_long", "abstract_too_short"},
        ),
        (
            "intentional_1620_char_two_page_abstract_does_not_fire_orphan_spill_zone",
            lambda p: p["sections"][0].update(
                body="本研究围绕县域社区老年助餐网点空间布局、餐食适老化评分与长者复购意愿开展多阶段分层调查。" * 38
            ),
            {"abstract_orphan_spill_zone"},
        ),
        (
            "valid_standardized_beta_lt_1_with_high_t_and_chi2_exempt",
            lambda p: p["sections"][2].update(
                body="横截面模型显示标准化回归系数 β = 0.64（t = 5.18, p < 0.0001），因子载荷大于 0.70，χ²/df = 2.15。\n表 4-1 系数"
            ),
            {"heywood_pathological_loading"},
        ),
        (
            "explicit_mice_imputation_rejecting_mean_fill_exempt",
            lambda p: p["sections"][1].update(
                body="采用分层抽样（Deff=1.42，有效样本 n=618），针对五级李克特量表缺失值严格避免算术均值填补，改用多重插补 MICE 核验。\n表 3-1 样本"
            ),
            {"likert_mean_imputation"},
        ),
        (
            "legitimate_compounds_yanjiusheng_and_xiaofeizhe_exempt",
            lambda p: p["sections"][1].update(
                body="本研究研究生调研员面向高消费消费者子群开展预访谈（Deff=1.42，有效样本 n=618），并人工清零“赋能、闭环、综上所述”等模板虚词。\n表 3-1 配额"
            ),
            {"duplicate_word_typo", "cliche_saturation"},
        ),
        (
            "ai_as_research_subject_and_compliant_disclosure_pledge_exempt",
            lambda p: p["sections"][3].update(
                body=(
                    "附录附第十七届辅助工具使用说明（人机协同台账）：本研究以老年智能助餐终端为调查客体，"
                    "全部一手问卷由人工实地采集，严禁将向大模型提问或 AI 视觉洞察作为一手调查方法。"
                )
            ),
            {"ai_as_primary_survey_method"},
        ),
        (
            "null_predictor_with_full_mediation_explanation_and_baseline_maintenance_exempt",
            lambda p: (
                p["sections"][2].update(
                    body="横截面回归显示变量“感知行为控制”直接效应不显著（p = 0.633）。\n表 4-1 回归"
                ),
                p["sections"].append(
                    {
                        "id": "s-act",
                        "title": "六、对策与建议",
                        "body": (
                            "针对感知行为控制直接效应不显著（p = 0.633），经机制失效剖析发现其作用已被步行可达性完全中介吸收，"
                            "故不作为核心改进投入方向，仅维持基础助餐指引基线以避免盲目投入。"
                        ),
                    }
                ),
            ),
            {"nonsignificant_action_overreach"},
        ),
        (
            "runs_test_and_parallel_lines_p_gt_005_diagnostics_exempt",
            lambda p: p["sections"].append(
                {
                    "id": "s-act",
                    "title": "六、结论与改进对策",
                    "body": "在游程检验（Runs Test, p = 0.42 > 0.05）与平行线检验（p = 0.28 > 0.05）均通过的前提下，建议重点改进社区助餐保温配送体系。",
                }
            ),
            {"nonsignificant_action_overreach"},
        ),
    ],
)
def test_wave33_red_team_safe_academic_exemptions_zero_false_positives(
    guard_env,
    case_id: str,
    mutator,
    absent_check_ids: set[str],
):
    payload = _clean_preflight_payload()
    mutator(payload)
    resp = guard_env["client"].post(
        "/api/reports/preflight-audit",
        headers={"Origin": TRUSTED_ORIGIN},
        json=payload,
    )
    audited = _assert_clean_chinese_response(resp, 200)
    ids = {c["id"] for c in audited["checks"]}
    for absent_id in absent_check_ids:
        assert absent_id not in ids, f"[{case_id}] false positive {absent_id}: {audited['checks']}"


@pytest.mark.parametrize(
    ("case_id", "fmt", "filename", "pkg_factory", "expected_status_str", "expected_codes", "absent_codes"),
    [
        (
            "pdf_main_report_over_65_pages_flagged_error",
            "pdf",
            "参赛调查报告正文.pdf",
            lambda: _build_multi_page_pdf(68),
            "issues_found",
            {"page_budget_exceeded"},
            set(),
        ),
        (
            "pdf_independent_appendix_volume_over_65_pages_exempt",
            "pdf",
            "调查报告独立附录.pdf",
            lambda: _build_multi_page_pdf(68),
            "no_issues_in_checked_scope",
            set(),
            {"page_budget_exceeded", "appendix_split_recommended"},
        ),
        (
            "docx_red_team_flaws_and_mixed_appendix_caught_with_zero_private_echo",
            "docx",
            "参赛调查报告终稿.docx",
            lambda: _build_ooxml_package(
                "docx",
                paragraphs=[
                    "摘要",
                    "围绕县域社区老年助餐网点可达性与复购意愿开展分层调查分析。" * 41,
                    "四、实证建模分析",
                    "结构方程输出标准化路径系数 β = 1.412，分群保留 Cluster_1，采取附近数据取算术平均值的方式填充五级李克特量表缺失，旅游旅游客源分析如下，并采用 DeepSeek 人工交互对话采集样本。表 4-1 汇总",
                    "六、对策与建议",
                    "尽管传单频次在回归中不显著（p = 0.58），仍将其作为核心改进靶点大力投入。",
                    "附录一：正式调查问卷原文",
                    "调查问卷原文与半结构化访谈逐字记录归档。" * 52,
                ],
            ),
            "issues_found",
            {
                "abstract_orphan_spill_zone",
                "heywood_pathological_loading",
                "raw_software_or_cluster_token",
                "likert_mean_imputation",
                "duplicate_word_typo",
                "ai_as_primary_survey_method",
                "nonsignificant_action_overreach",
                "appendix_split_recommended",
            },
            set(),
        ),
        (
            "pptx_slide_watermark_and_stale_cup_caught_without_manuscript_page_false_positives",
            "pptx",
            "决赛答辩演示.pptx",
            lambda: _build_ooxml_package(
                "pptx",
                paragraphs=["正大杯答辩汇报", "图谱采用 VOSviewer 默认导出且保留聚类类别_1"],
            ),
            "issues_found",
            {"stale_competition_title", "raw_software_or_cluster_token"},
            {"page_budget_exceeded", "abstract_too_short", "missing_numbered_exhibits"},
        ),
    ],
)
def test_wave33_submission_preflight_syncs_65p_appendix_and_red_team_rules_across_formats(
    tmp_path: Path,
    case_id: str,
    fmt: str,
    filename: str,
    pkg_factory,
    expected_status_str: str,
    expected_codes: set[str],
    absent_codes: set[str],
):
    raw_bytes = pkg_factory()
    target = tmp_path / filename
    target.write_bytes(raw_bytes)
    report = preflight_tool._report(target, filename, fmt, [])
    preflight_tool.validate_report(
        report,
        name=filename,
        format=fmt,
        terms=[],
        source_bytes=len(raw_bytes),
        source_hash=report["sha256"],
        cleaned=False,
    )
    assert report["status"] == expected_status_str, f"[{case_id}] unexpected status: {report}"
    cov_by_id = {c["id"]: c["status"] for c in report["coverage"]}
    assert cov_by_id["red_team_rules"] == "checked"
    codes = {f["code"] for f in report["findings"]}
    assert expected_codes <= codes, f"[{case_id}] missing {expected_codes - codes}, got {codes}"
    assert not (absent_codes & codes), f"[{case_id}] unexpected {absent_codes & codes}"
    serialized = json.dumps(report, ensure_ascii=False)
    assert "Cluster_1" not in serialized and "DeepSeek" not in serialized
    for finding in report["findings"]:
        assert _CHINESE_CHAR_RE.search(finding["message"])
        assert not _FORBIDDEN_BRACKET_RE.search(finding["message"])


@pytest.mark.asyncio
async def test_wave33_submission_preflight_subprocess_and_draft_compliance_bridge(tmp_path: Path):
    flawed_draft = _clean_preflight_payload()
    flawed_draft["sections"][2]["body"] = (
        "模型输出标准化路径系数 Std. β = 1.29，保留 VOSviewer 水印与 VAR00001，"
        "并通过 DeepSeek 进行 AI 视觉洞察。\n图 4-1 结果"
    )
    bridged = preflight_tool.audit_draft_compliance(flawed_draft)
    assert bridged["gate"]["passed"] is False
    bridged_codes = {f["code"] for f in bridged["findings"]}
    assert {
        "heywood_pathological_loading",
        "raw_software_or_cluster_token",
        "ai_as_primary_survey_method",
    } <= bridged_codes
    bridged_json = json.dumps(bridged["findings"], ensure_ascii=False)
    assert "VAR00001" not in bridged_json and "VOSviewer" not in bridged_json

    pdf_68 = _build_multi_page_pdf(68)
    subproc_res = await preflight_tool.audit_bytes(
        pdf_68,
        name="第十七届参赛主报告.pdf",
        format="pdf",
        terms=[],
        temp_root=tmp_path / "pf-w33-subproc",
    )
    assert subproc_res["status"] == "issues_found"
    assert any(f["code"] == "page_budget_exceeded" and f["level"] == "error" for f in subproc_res["findings"])
    assert subproc_res["cleanup"] == {"completed": True, "reason": "temporary-upload"}
    assert list((tmp_path / "pf-w33-subproc").glob("preflight-*")) == []

