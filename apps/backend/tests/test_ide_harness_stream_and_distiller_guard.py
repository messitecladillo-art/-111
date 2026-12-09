"""Permanent CI guard for IDE Harness v2 SSE streaming, tenant-isolated spill pagination, and 24-topic Multi-LoRA distillation."""
from __future__ import annotations

import ast
from datetime import timedelta
import hashlib
import json
from pathlib import Path
import random
import re
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.pool import StaticPool

from application.services.managed_compute import (
    ACTION_TO_LORA_MODEL,
    describe_multi_lora_routing_table,
)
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
from multi_agent.harness import (
    COMPETITION_DISTILLATION_TOPICS,
    CORPUS_STRUCTURAL_ARCHETYPES,
    FATAL_CORPUS_PITFALLS,
    LORA_ADAPTER_ROLES,
    SERVED_VLLM_LORA_MODULES,
    build_distillation_scenario_sandbox,
    distill_batch_trajectories,
    find_prose_hygiene_issues,
    load_corpus_skill_digest,
    score_national_award_prose,
)

TRUSTED_ORIGIN = "http://127.0.0.1:3180"
TEAM_A_ID = "11111111-1111-4111-8111-111111111111"
PROJECT_A_ID = "22222222-2222-4222-8222-222222222222"
USER_A_ID = "33333333-3333-4333-8333-333333333333"

TEAM_B_ID = "44444444-4444-4444-8444-444444444444"
PROJECT_B_ID = "55555555-5555-4555-8555-555555555555"
USER_B_ID = "66666666-6666-4666-8666-666666666666"

_FORBIDDEN_BRACKETS_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_BANNED_JARGON_RE = re.compile(
    r"\b(?:ReAct|EpistemicGraph|RunLease|BYOK|Bento|Atypica|DAG)\b"
    r"|沙盒|算子|认知图谱|有向无环图|有向图|大语言模型|大模型",
    re.IGNORECASE,
)
_RAW_HOST_PATH_RE = re.compile(
    r"(?<![A-Za-z0-9_])[A-Za-z]:(?:\\|/(?!/))[^\s\"'<>，。；：！？（）()]+"
    r"|(?<![A-Za-z0-9_/.])/(?:tmp|Users|home|var|private|etc|opt|root)/[^\s\"'<>，。；：！？（）()]*",
    re.IGNORECASE,
)
_PII_OR_SECRET_LEAK_RE = re.compile(
    r"\bsk-[A-Za-z0-9_-]{16,}\b"
    r"|(?<![0-9A-Za-z_-])1[3-9]\d{9}(?![0-9A-Za-z_-])"
    r"|(?<![0-9A-Za-z_-])\d{17}[0-9Xx](?![0-9A-Za-z_-])"
)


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
        database_url="postgresql+psycopg://evix_user:test_pw@127.0.0.1:55432/evix_test",
        allowed_origins=[TRUSTED_ORIGIN],
        invited_emails=["tenant_a@example.test", "tenant_b@example.test"],
        auth_secret="a1b2c3d4e5f60718293a4b5c6d7e8f90" * 2,
        keyring={"v1": "0f1e2d3c4b5a69788796a5b4c3d2e1f0" * 2},
        mail_mode="fixture",
        provider_mode="fixture",
        sav_temp_dir=tmp_path / "sav-ide-harness",
        preflight_temp_dir=tmp_path / "preflight-ide-harness",
    )


def _seed_two_tenants(engine, settings: Settings, monkeypatch) -> dict[str, tuple[str, str]]:
    ts = now().replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts)

    cookie_a = "ide-harness-tenant-a-session-012345"
    csrf_a = "ide-harness-csrf-tenant-a"
    cookie_b = "ide-harness-tenant-b-session-678901"
    csrf_b = "ide-harness-csrf-tenant-b"

    with engine.begin() as conn:
        conn.execute(
            User.__table__.insert(),
            [
                {"id": USER_A_ID, "email": "tenant_a@example.test", "created_at": ts},
                {"id": USER_B_ID, "email": "tenant_b@example.test", "created_at": ts},
            ],
        )
        conn.execute(
            DbSessionModel.__table__.insert(),
            [
                {
                    "user_id": USER_A_ID,
                    "token_hash": keyed(settings, "session/v1", cookie_a),
                    "csrf": csrf_a,
                    "expires_at": ts + timedelta(days=30),
                    "revoked_at": None,
                },
                {
                    "user_id": USER_B_ID,
                    "token_hash": keyed(settings, "session/v1", cookie_b),
                    "csrf": csrf_b,
                    "expires_at": ts + timedelta(days=30),
                    "revoked_at": None,
                },
            ],
        )
        conn.execute(
            Team.__table__.insert(),
            [
                {"id": TEAM_A_ID, "name": "租户甲调研组"},
                {"id": TEAM_B_ID, "name": "租户乙调研组"},
            ],
        )
        conn.execute(
            Member.__table__.insert(),
            [
                {"team_id": TEAM_A_ID, "user_id": USER_A_ID, "role": "owner"},
                {"team_id": TEAM_B_ID, "user_id": USER_B_ID, "role": "owner"},
            ],
        )
        conn.execute(
            Project.__table__.insert(),
            [
                {
                    "id": PROJECT_A_ID,
                    "team_id": TEAM_A_ID,
                    "title": "社区智慧助餐实证项目",
                    "revision": 1,
                    "questionnaire_revision": 0,
                    "created_at": ts,
                },
                {
                    "id": PROJECT_B_ID,
                    "team_id": TEAM_B_ID,
                    "title": "异租户隔离验证项目",
                    "revision": 1,
                    "questionnaire_revision": 0,
                    "created_at": ts,
                },
            ],
        )

    return {"a": (cookie_a, csrf_a), "b": (cookie_b, csrf_b)}


def _parse_sse_stream(raw_text: str) -> list[tuple[str, dict[str, Any]]]:
    events: list[tuple[str, dict[str, Any]]] = []
    for block in raw_text.strip().split("\n\n"):
        if not block.strip():
            continue
        ev_type = "message"
        data_lines: list[str] = []
        for line in block.splitlines():
            if line.startswith("event:"):
                ev_type = line[len("event:") :].strip()
            elif line.startswith("data:"):
                data_lines.append(line[len("data:") :].strip())
        if data_lines:
            events.append((ev_type, json.loads("\n".join(data_lines))))
    return events


def _assert_zero_prose_leaks(raw_wire: str, *, label: str) -> None:
    assert _FORBIDDEN_BRACKETS_RE.search(raw_wire) is None, f"{label} leaked forbidden brackets: {raw_wire[:400]}"
    assert _BANNED_JARGON_RE.search(raw_wire) is None, f"{label} leaked banned jargon: {raw_wire[:400]}"
    assert _RAW_HOST_PATH_RE.search(raw_wire) is None, f"{label} leaked raw host path: {raw_wire[:400]}"


def _build_planted_csv_text() -> str:
    rng = random.Random(20261215)
    lines = ["respondent_id,duration_sec,attention_trap,group_tier,trust_1,trust_2,trust_3,trust_rev,ease_main,ease_twin,adopt_score"]
    # 2 speeders + 2 straightliners
    lines.append("R001,25,4,城区,4,4,5,2,4,3.95,4.1")
    lines.append("R002,32,4,乡镇,3,4,4,2,3,3.05,3.4")
    lines.append("R003,180,4,城区,3,3,3,3,3,3.00,3.0")
    lines.append("R004,195,4,乡镇,4,4,4,4,4,4.00,4.0")

    for i in range(1, 76):
        grp = "城区" if i % 2 == 0 else "乡镇"
        base = 1.4 + (i % 8) * 0.44
        t1 = max(1, min(5, int(round(base + rng.gauss(0.0, 0.3)))))
        t2 = max(1, min(5, int(round(base + rng.gauss(0.0, 0.3)))))
        t3 = max(1, min(5, int(round(base + rng.gauss(0.0, 0.3)))))
        t_rev = max(1, min(5, int(round(6.0 - ((t1 + t2 + t3) / 3.0) + rng.gauss(0.0, 0.25)))))
        ease = max(1, min(5, int(round(1.6 + 0.65 * ((t1 + t2 + t3) / 3.0 - 1.3) + rng.gauss(0.0, 0.4)))))
        if len({t1, t2, t3, t_rev, ease}) <= 1:
            t3 = 4 if t3 == 3 else 3
        twin = round(max(1.0, min(5.0, ease * 0.98 + rng.gauss(0.0, 0.05))), 2)
        latent = (t1 + t2 + t3) / 3.0
        adopt = round(max(1.0, min(5.0, 1.1 + 0.58 * latent + 0.28 * ease + (0.35 if grp == "城区" else 0.0) + rng.gauss(0.0, 0.22))), 2)
        lines.append(f"R{i + 10:03d},{150 + i},4,{grp},{t1},{t2},{t3},{t_rev},{ease},{twin},{adopt}")
    return "\n".join(lines) + "\n"


def test_ide_harness_stream_auth_csrf_csv_ptc_and_tenant_isolated_spills(tmp_path: Path, monkeypatch) -> None:
    engine = _make_sqlite_engine()
    settings = _make_settings(tmp_path)
    creds = _seed_two_tenants(engine, settings, monkeypatch)
    cookie_a, csrf_a = creds["a"]
    cookie_b, csrf_b = creds["b"]

    app = create_app(settings=settings, engine=engine)
    try:
        # 1. Unauthenticated requests -> 401
        with TestClient(app, raise_server_exceptions=False) as anon:
            r_unauth_stream = anon.post(
                "/api/ide/harness-stream",
                headers={"Origin": TRUSTED_ORIGIN},
                json={"prompt": "@统计与因果建模 执行信度与稳健回归检验"},
            )
            assert r_unauth_stream.status_code == 401
            assert r_unauth_stream.json()["error"]["code"] == "session_required"

            r_unauth_spill = anon.get("/api/ide/spills", params={"spill_uri": "spill://sha256-0123456789abcdef"})
            assert r_unauth_spill.status_code == 401
            assert r_unauth_spill.json()["error"]["code"] == "session_required"

        # 2. Authenticated Tenant A: CSRF guard, Content-Type/JSON pre-stream validation, project ownership guard
        with TestClient(app, raise_server_exceptions=False) as client_a:
            client_a.cookies.set(settings.cookie_name, cookie_a)

            r_no_csrf = client_a.post(
                "/api/ide/harness-stream",
                headers={"Origin": TRUSTED_ORIGIN},
                json={"prompt": "@统计与因果建模"},
            )
            assert r_no_csrf.status_code == 403
            assert r_no_csrf.json()["error"]["code"] == "csrf_required"

            auth_headers_a = {"Origin": TRUSTED_ORIGIN, "X-CSRF-Token": csrf_a}

            r_bad_ct = client_a.post(
                "/api/ide/harness-stream",
                headers={**auth_headers_a, "Content-Type": "text/plain"},
                content=b'{"prompt":"test"}',
            )
            assert r_bad_ct.status_code == 415
            assert r_bad_ct.json()["error"]["code"] == "unsupported_media_type"

            r_foreign_proj = client_a.post(
                "/api/ide/harness-stream",
                headers=auth_headers_a,
                json={"prompt": "@统计与因果建模", "projectId": PROJECT_B_ID},
            )
            assert r_foreign_proj.status_code == 404
            assert r_foreign_proj.json()["error"]["code"] == "not_found"

            # 3. Full live SSE stream with planted CSV
            csv_payload = _build_planted_csv_text()
            r_stream = client_a.post(
                "/api/ide/harness-stream",
                headers=auth_headers_a,
                json={
                    "prompt": "@统计与因果建模 请执行四阶数据清洗、量表信度纯化与共线性稳健回归建模",
                    "projectId": PROJECT_A_ID,
                    "projectTitle": "社区智慧助餐实证项目",
                    "csvText": csv_payload,
                },
            )
            assert r_stream.status_code == 200, r_stream.text
            assert r_stream.headers["content-type"].startswith("text/event-stream")
            assert r_stream.headers.get("cache-control") == "no-store"
            assert r_stream.headers.get("x-content-type-options") == "nosniff"

            _assert_zero_prose_leaks(r_stream.text, label="POST /api/ide/harness-stream SSE wire")
            events = _parse_sse_stream(r_stream.text)
            event_types = [etype for etype, _ in events]

            assert event_types[0] == "plan_ready"
            assert "step_progress" in event_types
            assert "ptc_subcall" in event_types
            assert "spill_archived" in event_types
            assert event_types[-1] == "completed"

            subcalls = [payload for etype, payload in events if etype == "ptc_subcall"]
            subcall_tools = [s["tool"] for s in subcalls]
            assert subcall_tools[0] == "inspect_distribution"
            # Automatic CITC branch + automatic HIGH_VIF -> Ridge branch inside PTC
            assert subcall_tools.count("purify_scale_reliability") == 2
            assert subcall_tools.count("fit_linear_regression") == 2

            spills = [payload for etype, payload in events if etype == "spill_archived"]
            assert len(spills) >= 2
            dist_spill = next(s for s in spills if s["toolName"] == "inspect_distribution")
            assert dist_spill["uri"].startswith("spill://sha256-")
            assert dist_spill["totalRows"] >= 20

            completed = events[-1][1]
            assert completed["status"] == "completed"
            assert completed["harnessVersion"] == "2.0"
            assert completed["engine"] == "backend-harness-v2"
            assert completed["prefixCachePreserved"] is True
            assert completed["receiptAuditPassed"] is True
            assert completed["ptcSubCallCount"] == len(subcalls)
            assert len(completed["snapshotIds"]) >= 4
            assert len(completed["spillRefs"]) == len(spills)
            assert len(completed["registeredResults"]) >= 4

            lora_routes = completed["specialistLoraRoutes"]
            assert set(lora_routes.keys()) == {
                "topicFraming",
                "dataCleaningQc",
                "statPtcModeling",
                "academicWriting",
                "redTeamReviewer",
            }
            assert lora_routes["topicFraming"]["standardAdapter"] == "evix-core-14b"
            assert lora_routes["dataCleaningQc"]["standardAdapter"] == "evix-stat-ptc-14b"
            assert lora_routes["statPtcModeling"]["standardAdapter"] == "evix-stat-ptc-14b"
            assert lora_routes["academicWriting"]["standardAdapter"] == "evix-writer-v3-14b"
            assert lora_routes["academicWriting"]["flagshipAdapter"] == "evix-humanizer-14b"
            assert lora_routes["redTeamReviewer"]["standardAdapter"] == "evix-critic-v2-14b"

            assert ACTION_TO_LORA_MODEL["ide_harness_ptc"] == ("evix-stat-ptc-14b", "evix-core-14b")
            assert ACTION_TO_LORA_MODEL["award_skeleton_rewrite"] == ("evix-writer-v3-14b", "evix-humanizer-14b")
            routing_table = describe_multi_lora_routing_table(settings)
            assert set(routing_table.keys()) == set(lora_routes.keys())

            # 4. Paginate rows 0..10 and 10..20 via GET /api/ide/spills
            r_invalid_uri = client_a.get("/api/ide/spills", params={"spill_uri": "file:///etc/passwd"})
            assert r_invalid_uri.status_code == 422
            assert r_invalid_uri.json()["error"]["code"] == "invalid_spill_uri"

            r_page1 = client_a.get(
                "/api/ide/spills",
                params={"spill_uri": dist_spill["uri"], "row_offset": 0, "row_limit": 10},
            )
            assert r_page1.status_code == 200, r_page1.text
            assert r_page1.headers.get("cache-control") == "no-store"
            assert r_page1.headers.get("x-content-type-options") == "nosniff"
            _assert_zero_prose_leaks(r_page1.text, label="GET /api/ide/spills page 1")
            p1 = r_page1.json()
            assert p1["spillUri"] == dist_spill["uri"]
            assert p1["mode"] == "table_page"
            assert p1["rowOffset"] == 0
            assert p1["rowLimit"] == 10
            assert len(p1["rows"]) == 10
            assert p1["totalRows"] >= 20
            assert p1["hasMore"] is True
            assert p1["nextRowOffset"] == 10
            assert p1["snapshotId"] == dist_spill["snapshotId"]

            r_page2 = client_a.get(
                "/api/ide/spills",
                params={"spill_uri": dist_spill["uri"], "row_offset": 10, "row_limit": 10},
            )
            assert r_page2.status_code == 200, r_page2.text
            _assert_zero_prose_leaks(r_page2.text, label="GET /api/ide/spills page 2")
            p2 = r_page2.json()
            assert p2["rowOffset"] == 10
            assert len(p2["rows"]) == 10
            assert p1["rows"] != p2["rows"]

            # Field path slice inspection also works cleanly
            r_field = client_a.get(
                "/api/ide/spills",
                params={"spill_uri": dist_spill["uri"], "field_path": "metrics"},
            )
            assert r_field.status_code == 200
            assert r_field.json()["mode"] == "field_slice"
            assert r_field.json()["fieldPath"] == "metrics"

            # 5. Empty-state benchmark fallback (no CSV uploaded)
            r_empty_csv = client_a.post(
                "/api/ide/harness-stream",
                headers=auth_headers_a,
                json={"prompt": "@全流程成稿 启动多步条件统计核验"},
            )
            assert r_empty_csv.status_code == 200
            _assert_zero_prose_leaks(r_empty_csv.text, label="Empty-state benchmark SSE stream")
            bench_events = _parse_sse_stream(r_empty_csv.text)
            assert bench_events[-1][0] == "completed"
            assert bench_events[-1][1]["receiptAuditPassed"] is True
            assert len(bench_events[-1][1]["spillRefs"]) >= 2

        # 6. Strict cross-tenant isolation: Tenant B MUST get 404 on Tenant A's spill_uri
        with TestClient(app, raise_server_exceptions=False) as client_b:
            client_b.cookies.set(settings.cookie_name, cookie_b)
            r_cross_tenant = client_b.get(
                "/api/ide/spills",
                params={"spill_uri": dist_spill["uri"], "row_offset": 0, "row_limit": 10},
            )
            assert r_cross_tenant.status_code == 404
            assert r_cross_tenant.json()["error"]["code"] == "spill_not_found"
            _assert_zero_prose_leaks(r_cross_tenant.text, label="Cross-tenant 404 error")

            # Even after Tenant B initializes their own spill store with a distinct CSV, Tenant A's URI stays 404
            r_b_init = client_b.post(
                "/api/ide/harness-stream",
                headers={"Origin": TRUSTED_ORIGIN, "X-CSRF-Token": csrf_b},
                json={
                    "prompt": "@统计与因果建模 独立租户检验",
                    "csvText": "group,s1,s2,y\n甲,2,3,2.5\n乙,4,5,4.6\n甲,1,2,1.8\n乙,5,4,4.8\n甲,3,2,2.4\n乙,4,4,4.2\n甲,2,2,2.1\n乙,5,5,4.9\n",
                },
            )
            assert r_b_init.status_code == 200
            r_cross_after = client_b.get(
                "/api/ide/spills",
                params={"spill_uri": dist_spill["uri"], "row_offset": 0, "row_limit": 10},
            )
            assert r_cross_after.status_code == 404
            assert r_cross_after.json()["error"]["code"] == "spill_not_found"
    finally:
        engine.dispose()


def test_24_topic_multi_lora_batch_distiller_receipts_dpo_and_hygiene(tmp_path: Path) -> None:
    assert len(COMPETITION_DISTILLATION_TOPICS) == 24
    scenario0, sandbox0 = build_distillation_scenario_sandbox(0)
    assert 85 <= scenario0.respondent_count <= 140
    assert len(sandbox0.raw_responses) == scenario0.respondent_count

    out_dir = tmp_path / "distill"
    manifest = distill_batch_trajectories(out_dir, count=24)

    assert manifest["schemaVersion"] == "HarnessMultiLoraDistillationManifest/v1"
    assert manifest["scenarioCount"] == 24
    assert manifest["allReceiptsVerified"] is True
    assert manifest["sftCount"] == 24
    assert manifest["dpoPairCount"] >= 8
    assert manifest["totalSnapshotsVerified"] >= 140
    assert len(manifest["domainCoverage"]) >= 12
    assert len(manifest["trapCoverage"]) >= 6
    assert all(item["receiptAuditPassed"] is True for item in manifest["scenarios"])

    manifest_file = out_dir / "distillation_manifest.json"
    assert manifest_file.is_file()
    on_disk_manifest = json.loads(manifest_file.read_text(encoding="utf-8"))
    assert on_disk_manifest == manifest

    # Verify Golden SFT JSONL
    sft_file = out_dir / "golden_sft_trajectories.jsonl"
    assert sft_file.is_file()
    sft_raw = sft_file.read_bytes()
    assert b"\r" not in sft_raw
    assert hashlib.sha256(sft_raw).hexdigest() == manifest["shardDigests"]["golden_sft_trajectories.jsonl"]
    sft_lines = sft_raw.decode("utf-8").splitlines()
    assert len(sft_lines) == 24

    # Verify Reviewer-Rework DPO preference pairs JSONL
    dpo_file = out_dir / "dpo_preference_pairs.jsonl"
    assert dpo_file.is_file()
    dpo_raw = dpo_file.read_bytes()
    assert b"\r" not in dpo_raw
    assert hashlib.sha256(dpo_raw).hexdigest() == manifest["shardDigests"]["dpo_preference_pairs.jsonl"]
    dpo_lines = dpo_raw.decode("utf-8").splitlines()
    assert len(dpo_lines) == manifest["dpoPairCount"] >= 8
    for raw_line in dpo_lines:
        pair = json.loads(raw_line)
        assert pair["prompt"].strip()
        assert pair["rejected"].strip()
        assert pair["chosen"].strip()
        assert pair["critique"].strip()
        assert pair["rejected"] != pair["chosen"]

    # Verify all 5 Multi-LoRA JSONL shards + 205-Corpus enriched counts + strict hygiene / zero PII / zero jargon
    corpus_digest = load_corpus_skill_digest()
    assert corpus_digest["corpusReportCount"] == 205
    assert corpus_digest["corpusTotalPages"] == 18148
    assert corpus_digest["verbatimCopyForbidden"] is True
    assert len(CORPUS_STRUCTURAL_ARCHETYPES) == 6
    assert len(FATAL_CORPUS_PITFALLS) == 11

    expected_role_counts = {
        "lora_topic_framing": 24,
        "lora_data_cleaning_qc": 24,
        "lora_stat_ptc_modeling": 24,
        "lora_academic_writing": 96,   # 24 base + 72 corpus-skeleton (24 abstracts + 24 table weaves + 24 actions)
        "lora_redteam_reviewer": 60,   # 24 base + 36 needle audits (24 11-pitfall defects + 12 zero-defect controls)
    }
    for role in LORA_ADAPTER_ROLES:
        expected_cnt = expected_role_counts[role]
        assert manifest["perLoraCounts"][role] == expected_cnt
        shard_path = out_dir / "by_lora" / f"{role}.jsonl"
        assert shard_path.is_file()
        raw_bytes = shard_path.read_bytes()
        assert b"\r" not in raw_bytes
        assert hashlib.sha256(raw_bytes).hexdigest() == manifest["shardDigests"][f"by_lora/{role}.jsonl"]
        shard_lines = raw_bytes.decode("utf-8").splitlines()
        assert len(shard_lines) == expected_cnt
        for ln in shard_lines:
            assert _PII_OR_SECRET_LEAK_RE.search(ln) is None
            entry = json.loads(ln)
            assert entry["lora_role"] == role
            assert isinstance(entry["conversations"], list) and len(entry["conversations"]) >= 3
            for turn in entry["conversations"]:
                issues = find_prose_hygiene_issues(str(turn.get("value") or ""), check_zero_p=True)
                assert issues == [], f"Hygiene issues in {role}: {issues}"

    # Verify 24 single-page abstracts stay strictly inside 900..1020 chars (zero 1051..1450 dead-zone!)
    writing_entries = [
        json.loads(ln)
        for ln in (out_dir / "by_lora" / "lora_academic_writing.jsonl").read_text(encoding="utf-8").splitlines()
    ]
    abstract_entries = [e for e in writing_entries if e.get("corpus_task") == "single_page_5step_abstract"]
    assert len(abstract_entries) == 24
    for abs_e in abstract_entries:
        abs_txt = str(abs_e["conversations"][-1]["value"])
        assert 900 <= len(abs_txt) <= 1020
        assert abs_txt.splitlines()[-1].startswith("关键词：")

    # Verify 24 Writing Style DPO pairs (burstiness rhythm, zero clichés, causal restraint, 100% number retention)
    style_dpo_path = out_dir / "writing_style_dpo_pairs.jsonl"
    assert style_dpo_path.is_file()
    style_lines = style_dpo_path.read_text(encoding="utf-8").splitlines()
    assert len(style_lines) == 24
    for ln in style_lines:
        pair = json.loads(ln)
        c_score = score_national_award_prose(pair["chosen"])
        r_score = score_national_award_prose(pair["rejected"])
        assert c_score["passed_national_award_gate"] is True
        assert c_score["cliche_count"] == 0
        assert c_score["causal_overreach_count"] == 0
        assert c_score["burstiness_std"] >= 20.0
        assert r_score["passed_national_award_gate"] is False
        assert r_score["cliche_count"] > 0 and r_score["causal_overreach_count"] > 0

    # Verify 24 Red-Team Needle DPO pairs (all 11 fatal corpus pitfalls + zero-FP clean controls)
    redteam_entries = [
        json.loads(ln)
        for ln in (out_dir / "by_lora" / "lora_redteam_reviewer.jsonl").read_text(encoding="utf-8").splitlines()
    ]
    clean_sft_controls = [e for e in redteam_entries if e.get("verdict") == "PASS_ZERO_DEFECT"]
    assert len(clean_sft_controls) == 12
    covered_sft_pitfalls = {e.get("pitfall_code") for e in redteam_entries if e.get("verdict") == "REJECT_FATAL_PITFALL"}
    assert covered_sft_pitfalls == {p["code"] for p in FATAL_CORPUS_PITFALLS}

    needle_dpo_path = out_dir / "redteam_needle_dpo_pairs.jsonl"
    assert needle_dpo_path.is_file()
    needle_lines = [json.loads(ln) for ln in needle_dpo_path.read_text(encoding="utf-8").splitlines()]
    assert len(needle_lines) == 24
    assert sum(1 for p in needle_lines if p.get("verdict") == "PASS_ZERO_DEFECT") == 6
    assert sum(1 for p in needle_lines if p.get("verdict") == "REJECT_FATAL_PITFALL") == 18

    # Verify Turnkey Training & vLLM Multi-LoRA Serving Pack
    pack_files = manifest["trainingPackFiles"]
    assert len(pack_files) == 11
    for rel_key, expected_sha in pack_files.items():
        fpath = out_dir / rel_key
        assert fpath.is_file(), f"Missing training pack file: {rel_key}"
        fbytes = fpath.read_bytes()
        assert b"\r" not in fbytes
        assert hashlib.sha256(fbytes).hexdigest() == expected_sha

    ds_info = json.loads((out_dir / "training_pack" / "dataset_info.json").read_text(encoding="utf-8"))
    assert len(ds_info) == 9
    for ds_key, ds_meta in ds_info.items():
        resolved_jsonl = (out_dir / "training_pack" / ds_meta["file_name"]).resolve()
        assert resolved_jsonl.is_file(), f"Unresolved dataset_info target for {ds_key}: {resolved_jsonl}"
        assert hashlib.sha256(resolved_jsonl.read_bytes()).hexdigest() == ds_meta["sha256"]

    unsloth_src = (out_dir / "training_pack" / "unsloth_train_multi_lora.py").read_text(encoding="utf-8")
    ast.parse(unsloth_src)

    sh_src = (out_dir / "training_pack" / "serve_vllm_multi_lora.sh").read_text(encoding="utf-8")
    ps1_src = (out_dir / "training_pack" / "serve_vllm_multi_lora.ps1").read_text(encoding="utf-8")
    assert "--enable-lora" in sh_src and "--enable-lora" in ps1_src
    for served_mod in SERVED_VLLM_LORA_MODULES:
        assert f"{served_mod}=" in sh_src
        assert f"{served_mod}=" in ps1_src
