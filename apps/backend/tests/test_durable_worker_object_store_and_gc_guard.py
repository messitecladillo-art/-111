"""CI-BE-83: Durable PostgreSQL `FOR UPDATE SKIP LOCKED` worker, CAS/SigV4 object store, and GC guard.

Covers Wave 46 Phase 2 SaaS productization backend infrastructure:
1. Strict clean-architecture layering (`infrastructure.object_store` and `application.worker_loop`
   obey `test_architecture.py` zero forbidden imports, pure UTF-8 LF, and pure Chinese domain errors);
2. Content-addressed `LocalObjectStore` (SHA-256 deduplication, expected-digest verification,
   tamper/bit-rot detection, atomic temp-file replacement, 12-vector path-traversal & symlink blocks,
   and orphan CAS blob garbage collection);
3. Pure-stdlib AWS Signature Version 4 (`AWS4-HMAC-SHA256`) key derivation, canonical request,
   presigned URLs, HTTPS-only production enforcement, and `S3CompatibleObjectStore` lifecycle;
4. `DurableWorkerLoop` (`SELECT ... FOR UPDATE SKIP LOCKED` SQL compilation & multi-worker safety,
   expired `AgentTaskExecution` lease reclamation + `AgentTask` blocked reconciliation without
   violating `0010` immutable triggers, queued/crashed `AutonomousRun` claiming, live lease
   heartbeat renewal, `(workerId, attempt)` fencing against zombie workers, max-attempt exhaustion,
   web-process orphan reclamation, and graceful shutdown requeue);
5. `purge_expired_runtime_records` (`Session`, unconsumed `Challenge`, and >24h `RateEvent` GC)
   plus `python -m application.worker_loop --once / --gc-only` CLI subprocess execution.
"""

from __future__ import annotations

import ast
import asyncio
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from typing import Any

import pytest
from sqlalchemy import create_engine, select, text
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Session as OrmSession
from sqlalchemy.pool import StaticPool

from application.worker_loop import (
    DEFAULT_LEASE_SECONDS,
    DEFAULT_MAX_WORKER_ATTEMPTS,
    DEFAULT_ORPHAN_STALE_SECONDS,
    DEFAULT_RATE_EVENT_TTL_HOURS,
    WORKER_LOOP_SCHEMA,
    DurableWorkerLoop,
    build_arg_parser,
    enqueue_autonomous_run_for_worker,
    main as worker_cli_main,
    purge_expired_runtime_records,
)
from infrastructure.database.models import (
    AgentTask,
    AgentTaskExecution,
    AutonomousRun,
    AutonomousRunEvent,
    Base,
    Challenge,
    Member as Membership,
    Project,
    RateEvent,
    Session as AuthSession,
    Team,
    User,
)
from infrastructure.object_store import (
    OBJECT_STORE_SCHEMA,
    UNSIGNED_PAYLOAD,
    LocalObjectStore,
    ObjectStoreError,
    ObjectStoreProtocol,
    S3CompatibleObjectStore,
    S3TransportResponse,
    SignedS3Request,
    build_sigv4_canonical_request,
    canonical_uri_encode,
    create_object_store,
    derive_sigv4_signing_key,
    normalize_object_key,
    presign_s3_url,
    sha256_hex,
    sign_s3_request,
)

BACKEND_ROOT = Path(__file__).resolve().parents[1]
SRC_ROOT = BACKEND_ROOT / "src"
OBJECT_STORE_PATH = SRC_ROOT / "infrastructure" / "object_store.py"
WORKER_LOOP_PATH = SRC_ROOT / "application" / "worker_loop.py"
SELF_TEST_PATH = Path(__file__).resolve()

FORBIDDEN_BRACKETS_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")


def _make_memory_db_engine(tmp_path: Path):
    db_file = tmp_path / "worker_guard_unit.sqlite3"
    engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
    )
    Base.metadata.create_all(engine)
    return engine


def _seed_team_and_project(
    session: OrmSession,
    *,
    user_id: str = "u-owner-1",
    email: str = "owner1@example.test",
    team_id: str = "t-alpha-1",
    project_id: str = "p-alpha-1",
    now_ts: datetime,
) -> tuple[User, Team, Project]:
    user = User(id=user_id, email=email, created_at=now_ts, invite_id=None)
    team = Team(id=team_id, name="正大杯示范赛队")
    membership = Membership(team_id=team_id, user_id=user_id, role="owner")
    project = Project(
        id=project_id,
        team_id=team_id,
        title="城市社区助餐服务可持续运营调查",
        revision=0,
        questionnaire_revision=0,
        created_at=now_ts,
    )
    session.add_all([user, team])
    session.flush()
    session.add(membership)
    session.flush()
    session.add(project)
    session.commit()
    return user, team, project


# ============================================================================
# Section 1: Architecture Layering, Pure LF & Hygiene Guards
# ============================================================================


def test_ci_be_83_files_use_pure_utf8_lf_and_zero_forbidden_brackets() -> None:
    for path in (OBJECT_STORE_PATH, WORKER_LOOP_PATH, SELF_TEST_PATH):
        raw = path.read_bytes()
        assert not raw.startswith(b"\xef\xbb\xbf"), f"UTF-8 BOM forbidden in {path}"
        assert b"\r" not in raw, f"CRLF forbidden in {path}"
        text_content = raw.decode("utf-8")
        if path != SELF_TEST_PATH:
            assert FORBIDDEN_BRACKETS_RE.search(text_content) is None, (
                f"Forbidden CJK brackets found in {path}"
            )


def test_object_store_strictly_obeys_infrastructure_layer_isolation() -> None:
    tree = ast.parse(OBJECT_STORE_PATH.read_text(encoding="utf-8"))
    forbidden_roots = {
        "evix_api",
        "application",
        "multi_agent",
        "features",
        "fastapi",
        "starlette",
        "sqlalchemy",
        "httpx",
        "boto3",
        "botocore",
    }
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                assert alias.name.split(".")[0] not in forbidden_roots, alias.name
        elif isinstance(node, ast.ImportFrom) and node.module:
            assert node.module.split(".")[0] not in forbidden_roots, node.module


def test_worker_loop_strictly_obeys_application_layer_isolation() -> None:
    tree = ast.parse(WORKER_LOOP_PATH.read_text(encoding="utf-8"))
    forbidden_roots = {"evix_api", "fastapi", "starlette"}
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                assert alias.name.split(".")[0] not in forbidden_roots, alias.name
        elif isinstance(node, ast.ImportFrom) and node.module:
            assert node.module.split(".")[0] not in forbidden_roots, node.module


def test_postgresql_compiled_queries_emit_explicit_for_update_skip_locked() -> None:
    ref_now = datetime(2026, 12, 1, 12, 0, tzinfo=timezone.utc)
    exec_sql = str(
        DurableWorkerLoop.build_expired_execution_claim_query(ref_now).compile(
            dialect=postgresql.dialect()
        )
    )
    auto_sql = str(
        DurableWorkerLoop.build_running_autonomous_claim_query().compile(
            dialect=postgresql.dialect()
        )
    )
    assert "FOR UPDATE SKIP LOCKED" in exec_sql
    assert "FOR UPDATE SKIP LOCKED" in auto_sql


# ============================================================================
# Section 2: Content-Addressed LocalObjectStore & Security Guards
# ============================================================================


def test_local_object_store_roundtrip_cas_deduplication_and_dict_compat(tmp_path: Path) -> None:
    store = LocalObjectStore(tmp_path / "cas_store")
    assert isinstance(store, ObjectStoreProtocol)

    payload = b"evix-sav-dataset-bytes-v1\x00\xff\x10"
    expected_digest = hashlib.sha256(payload).hexdigest()

    meta1 = store.put_bytes(
        "projects/proj-01/raw.sav",
        payload,
        content_type="application/x-spss-sav",
        expected_sha256=expected_digest,
        metadata={"team": "alpha-01"},
    )
    meta2 = store.put_bytes(
        "projects/proj-02/copy.sav",
        payload,
        content_type="application/x-spss-sav",
    )

    assert meta1.sha256 == expected_digest == meta2.sha256
    assert meta1["key"] == "projects/proj-01/raw.sav"
    assert meta1["schema"] == OBJECT_STORE_SCHEMA
    assert meta1["sizeBytes"] == len(payload)
    assert meta1.blob_ref == meta2.blob_ref

    blob_files = [p for p in store.blobs_root.rglob("*") if p.is_file()]
    assert len(blob_files) == 1, "Identical payloads must deduplicate to a single CAS blob"

    assert store.exists("projects/proj-01/raw.sav") is True
    assert store.get_bytes("projects/proj-01/raw.sav") == payload
    assert store.get_bytes("projects/proj-02/copy.sav") == payload
    assert store.verify_integrity("projects/proj-01/raw.sav").sha256 == expected_digest
    assert store.list_keys("projects") == ["projects/proj-01/raw.sav", "projects/proj-02/copy.sav"]


@pytest.mark.parametrize(
    "malicious_key",
    [
        "",
        "   ",
        "../secret.txt",
        "projects/../../etc/passwd",
        "/etc/passwd",
        "projects/p1/",
        "projects//sample.sav",
        "projects\\p1\\sample.sav",
        "C:/Windows/win.ini",
        "projects/p1/bad\x00null.sav",
        "projects/.hidden/file.sav",
        "projects/p1/space name.sav",
    ],
)
def test_normalize_object_key_and_local_store_reject_traversal_vectors(
    malicious_key: str,
    tmp_path: Path,
) -> None:
    store = LocalObjectStore(tmp_path / "guard_store")
    with pytest.raises(ObjectStoreError) as exc_info:
        normalize_object_key(malicious_key)
    assert any("\u4e00" <= ch <= "\u9fff" for ch in exc_info.value.message)

    with pytest.raises(ObjectStoreError):
        store.put_bytes(malicious_key, b"blocked")

    with pytest.raises(ObjectStoreError):
        store.get_bytes(malicious_key)


def test_local_object_store_rejects_mismatched_expected_sha256_without_writing(tmp_path: Path) -> None:
    store = LocalObjectStore(tmp_path / "mismatch_store")
    wrong_sha = "a" * 64
    with pytest.raises(ObjectStoreError) as exc_info:
        store.put_bytes("exports/bundle.zip", b"authentic-zip-bytes", expected_sha256=wrong_sha)
    assert exc_info.value.code == "integrity_mismatch"
    assert store.exists("exports/bundle.zip") is False
    assert [p for p in store.blobs_root.rglob("*") if p.is_file()] == []


def test_local_object_store_detects_on_disk_bit_rot_during_read_and_verify(tmp_path: Path) -> None:
    store = LocalObjectStore(tmp_path / "bitrot_store")
    meta = store.put_bytes("exports/main_report.docx", b"clean-docx-archive-bytes")
    blob_file = store.blobs_root / meta.sha256[:2] / meta.sha256[2:4] / meta.sha256
    blob_file.write_bytes(b"corrupted-docx-archive!!")

    with pytest.raises(ObjectStoreError) as exc_info:
        store.get_bytes("exports/main_report.docx", verify=True)
    assert exc_info.value.code == "integrity_mismatch"

    with pytest.raises(ObjectStoreError):
        store.verify_integrity("exports/main_report.docx")


def test_local_object_store_enforces_max_object_bytes_limit(tmp_path: Path) -> None:
    store = LocalObjectStore(tmp_path / "bounded_store", max_object_bytes=64)
    store.put_bytes("small/ok.bin", b"x" * 64)
    with pytest.raises(ObjectStoreError) as exc_info:
        store.put_bytes("small/too_big.bin", b"x" * 65)
    assert exc_info.value.code == "size_exceeded"


def test_local_object_store_delete_and_orphan_blob_gc(tmp_path: Path) -> None:
    store = LocalObjectStore(tmp_path / "gc_blob_store")
    store.put_bytes("bundles/team1.zip", b"unique-team1-zip")
    store.put_bytes("bundles/team2.zip", b"shared-zip-payload")
    store.put_bytes("bundles/team3.zip", b"shared-zip-payload")

    assert store.delete("bundles/team1.zip") is True
    assert store.delete("bundles/team1.zip") is False
    assert store.delete("bundles/team2.zip") is True

    gc_stats = store.gc_unreferenced_blobs()
    assert gc_stats["reclaimedBlobs"] == 1
    assert gc_stats["referencedBlobs"] == 1
    assert store.get_bytes("bundles/team3.zip") == b"shared-zip-payload"


# ============================================================================
# Section 3: Pure-Stdlib AWS SigV4 & S3CompatibleObjectStore
# ============================================================================


def test_sigv4_signing_key_and_canonical_request_match_deterministic_vector() -> None:
    # Deterministic NIST/AWS4 HMAC-SHA256 derivation test vector (official S3 SigV4 secret key)
    key = derive_sigv4_signing_key(
        "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
        "20130524",
        "us-east-1",
        "s3",
    )
    assert len(key) == 32
    assert len(key.hex()) == 64

    # Verify AWS S3 official example GET /test.txt signature matches exact known digest!
    fixed_ts = datetime(2013, 5, 24, 0, 0, 0, tzinfo=timezone.utc)
    empty_sha = sha256_hex(b"")
    signed = sign_s3_request(
        method="GET",
        endpoint_url="https://s3.amazonaws.com",
        bucket="examplebucket",
        object_key="test.txt",
        access_key_id="AKIAIOSFODNN7EXAMPLE",
        secret_access_key="wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
        region="us-east-1",
        payload_sha256=empty_sha,
        extra_headers={"range": "bytes=0-9"},
        path_style=False,
        now_utc=fixed_ts,
    )
    # Official AWS S3 SigV4 documentation test vector signature for GET examplebucket/test.txt Range: bytes=0-9!
    assert signed.signature == "f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"
    assert "Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request" in signed.headers["Authorization"]


def test_canonical_uri_encode_preserves_unreserved_and_encodes_utf8() -> None:
    assert canonical_uri_encode("projects/p_1-a.sav", encode_slash=False) == "projects/p_1-a.sav"
    assert canonical_uri_encode("projects/p_1-a.sav", encode_slash=True) == "projects%2Fp_1-a.sav"
    assert canonical_uri_encode("a b+c", encode_slash=True) == "a%20b%2Bc"
    creq, sh = build_sigv4_canonical_request(
        "PUT",
        "/bucket/Exports/file.zip",
        {"partNumber": "1", "uploadId": "abc"},
        {"Host": "oss.example.com", "X-Amz-Date": "20261201T000000Z"},
        UNSIGNED_PAYLOAD,
    )
    assert sh == "host;x-amz-date"
    assert "partNumber=1&uploadId=abc" in creq


def test_presign_s3_url_embeds_query_credentials_and_validates_expiry() -> None:
    fixed_ts = datetime(2026, 12, 1, 8, 30, 0, tzinfo=timezone.utc)
    url = presign_s3_url(
        method="GET",
        endpoint_url="https://oss-cn-shanghai.aliyuncs.com",
        bucket="evix-prod",
        object_key="submissions/team01/bundle.zip",
        access_key_id="LTAI5tTestKeyId",
        secret_access_key="TestSecretKeyValue1234567890",
        region="cn-shanghai",
        expires_seconds=600,
        path_style=False,
        now_utc=fixed_ts,
    )
    assert url.startswith("https://evix-prod.oss-cn-shanghai.aliyuncs.com/submissions/team01/bundle.zip?")
    assert "X-Amz-Algorithm=AWS4-HMAC-SHA256" in url
    assert "X-Amz-Expires=600" in url
    assert "X-Amz-Signature=" in url

    with pytest.raises(ObjectStoreError):
        presign_s3_url(
            method="GET",
            endpoint_url="https://oss-cn-shanghai.aliyuncs.com",
            bucket="evix-prod",
            object_key="submissions/team01/bundle.zip",
            access_key_id="k",
            secret_access_key="s",
            expires_seconds=700000,
        )


def test_s3_compatible_object_store_put_head_get_verify_delete_via_mock_transport() -> None:
    remote_blobs: dict[str, tuple[bytes, dict[str, str]]] = {}
    captured_requests: list[SignedS3Request] = []

    def fake_transport(
        signed: SignedS3Request,
        body: bytes | None,
        timeout_sec: float,
    ) -> S3TransportResponse:
        assert timeout_sec > 0
        assert signed.headers["Authorization"].startswith("AWS4-HMAC-SHA256 ")
        captured_requests.append(signed)
        if signed.method == "PUT":
            assert body is not None
            remote_blobs[signed.url] = (
                bytes(body),
                {
                    "content-type": signed.headers.get("content-type", "application/octet-stream"),
                    "content-length": str(len(body)),
                    "x-amz-meta-evix-sha256": signed.headers["x-amz-meta-evix-sha256"],
                    "x-amz-meta-evix-created-at": signed.headers["x-amz-meta-evix-created-at"],
                    **{
                        k: v
                        for k, v in signed.headers.items()
                        if k.startswith("x-amz-meta-usr-")
                    },
                },
            )
            return S3TransportResponse(status_code=200, headers={}, body=b"")
        if signed.method == "HEAD":
            if signed.url not in remote_blobs:
                return S3TransportResponse(status_code=404, headers={}, body=b"")
            _, hdrs = remote_blobs[signed.url]
            return S3TransportResponse(status_code=200, headers=hdrs, body=b"")
        if signed.method == "GET":
            if signed.url not in remote_blobs:
                return S3TransportResponse(status_code=404, headers={}, body=b"")
            raw_b, hdrs = remote_blobs[signed.url]
            return S3TransportResponse(status_code=200, headers=hdrs, body=raw_b)
        if signed.method == "DELETE":
            existed = signed.url in remote_blobs
            remote_blobs.pop(signed.url, None)
            return S3TransportResponse(status_code=204 if existed else 404, headers={}, body=b"")
        raise AssertionError(f"Unexpected method {signed.method}")

    fixed_clock = lambda: datetime(2026, 12, 1, 10, 0, 0, tzinfo=timezone.utc)
    s3_store = S3CompatibleObjectStore(
        endpoint_url="https://r2.cloudflarestorage.com",
        bucket="evix-artifacts",
        access_key_id="R2AccessKeyExample",
        secret_access_key="R2SecretKeyExample987654321",
        region="auto",
        key_prefix="prod-v1",
        transport=fake_transport,
        clock=fixed_clock,
    )
    assert isinstance(s3_store, ObjectStoreProtocol)
    assert "R2SecretKeyExample987654321" not in repr(s3_store)

    data = b"PK\x03\x04-evix-dual-volume-submission-bundle"
    meta = s3_store.put_bytes(
        "teams/t1/bundle.zip",
        data,
        content_type="application/zip",
        metadata={"revision": "4"},
    )
    assert meta.storage_backend == "s3"
    assert meta.blob_ref == "s3://evix-artifacts/prod-v1/teams/t1/bundle.zip"

    head_meta = s3_store.head("teams/t1/bundle.zip")
    assert head_meta is not None
    assert head_meta.sha256 == meta.sha256
    assert head_meta.custom_metadata == {"revision": "4"}
    assert s3_store.exists("teams/t1/bundle.zip") is True
    assert s3_store.get_bytes("teams/t1/bundle.zip") == data
    assert s3_store.verify_integrity("teams/t1/bundle.zip").sha256 == meta.sha256

    get_url = s3_store.presign_get_url("teams/t1/bundle.zip", expires_seconds=300)
    put_url = s3_store.presign_put_url("teams/t1/bundle.zip", expires_seconds=300)
    assert "X-Amz-Expires=300" in get_url and "X-Amz-Signature=" in put_url

    assert s3_store.delete("teams/t1/bundle.zip") is True
    assert s3_store.exists("teams/t1/bundle.zip") is False
    assert len(captured_requests) >= 5


def test_s3_compatible_object_store_blocks_insecure_http_and_detects_remote_tampering(
    tmp_path: Path,
) -> None:
    with pytest.raises(ObjectStoreError) as exc_info:
        S3CompatibleObjectStore(
            endpoint_url="http://oss.example.com",
            bucket="evix-prod",
            access_key_id="ak",
            secret_access_key="sk",
        )
    assert exc_info.value.code == "invalid_s3_config"

    def tampered_transport(
        signed: SignedS3Request,
        body: bytes | None,
        timeout_sec: float,
    ) -> S3TransportResponse:
        return S3TransportResponse(
            status_code=200,
            headers={"x-amz-meta-evix-sha256": "0" * 64, "content-length": "8"},
            body=b"tampered",
        )

    s3 = S3CompatibleObjectStore(
        endpoint_url="http://127.0.0.1:9000",
        bucket="evix-local",
        access_key_id="minio",
        secret_access_key="miniosecret",
        allow_insecure_http_for_local_test=True,
        transport=tampered_transport,
    )
    with pytest.raises(ObjectStoreError) as tamper_err:
        s3.get_bytes("projects/p1/data.sav")
    assert tamper_err.value.code == "integrity_mismatch"

    local_via_factory = create_object_store(local_root=tmp_path / "factory_local")
    assert isinstance(local_via_factory, LocalObjectStore)
    s3_via_factory = create_object_store(
        s3_endpoint_url="https://s3.example.com",
        s3_bucket="evix-bucket",
        s3_access_key_id="ak",
        s3_secret_access_key="sk",
    )
    assert isinstance(s3_via_factory, S3CompatibleObjectStore)


# ============================================================================
# Section 4: `purge_expired_runtime_records` Garbage Collection Guards
# ============================================================================


def test_purge_expired_runtime_records_cleans_only_expired_rows_and_preserves_active(
    tmp_path: Path,
) -> None:
    engine = _make_memory_db_engine(tmp_path)
    base_now = datetime(2026, 12, 1, 12, 0, 0, tzinfo=timezone.utc)

    with OrmSession(engine) as session:
        user = User(id="u-gc-1", email="gc@example.test", created_at=base_now, invite_id=None)
        session.add(user)
        session.flush()

        # Sessions: 1 expired, 1 revoked >24h ago, 1 active, 1 recently revoked (<24h)
        session.add_all(
            [
                AuthSession(
                    token_hash="h_expired",
                    user_id=user.id,
                    csrf="c1",
                    expires_at=base_now - timedelta(minutes=5),
                    revoked_at=None,
                ),
                AuthSession(
                    token_hash="h_old_revoked",
                    user_id=user.id,
                    csrf="c2",
                    expires_at=base_now + timedelta(days=3),
                    revoked_at=base_now - timedelta(hours=26),
                ),
                AuthSession(
                    token_hash="h_active",
                    user_id=user.id,
                    csrf="c3",
                    expires_at=base_now + timedelta(hours=12),
                    revoked_at=None,
                ),
                AuthSession(
                    token_hash="h_recent_revoked",
                    user_id=user.id,
                    csrf="c4",
                    expires_at=base_now + timedelta(hours=12),
                    revoked_at=base_now - timedelta(hours=2),
                ),
            ]
        )

        # Challenges: 2 expired unconsumed (purge), 1 expired consumed (keep), 1 active unconsumed (keep)
        session.add_all(
            [
                Challenge(
                    id="ch_exp_unconsumed_1",
                    email="a@example.test",
                    verifier="v1",
                    expires_at=base_now - timedelta(minutes=15),
                    attempts=1,
                    delivered=True,
                    consumed=False,
                ),
                Challenge(
                    id="ch_exp_unconsumed_2",
                    email="b@example.test",
                    verifier="v2",
                    expires_at=base_now - timedelta(hours=3),
                    attempts=0,
                    delivered=True,
                    consumed=False,
                ),
                Challenge(
                    id="ch_exp_consumed_keep",
                    email="a@example.test",
                    verifier="v3",
                    expires_at=base_now - timedelta(hours=5),
                    attempts=1,
                    delivered=True,
                    consumed=True,
                ),
                Challenge(
                    id="ch_future_keep",
                    email="c@example.test",
                    verifier="v4",
                    expires_at=base_now + timedelta(minutes=10),
                    attempts=0,
                    delivered=True,
                    consumed=False,
                ),
            ]
        )

        # RateEvents: 3 older than 24h (purge), 2 within 24h (keep)
        session.add_all(
            [
                RateEvent(id="re_old_1", scope="auth:ip", created_at=base_now - timedelta(hours=25)),
                RateEvent(id="re_old_2", scope="sav:user", created_at=base_now - timedelta(hours=48)),
                RateEvent(id="re_old_3", scope="survey:ip", created_at=base_now - timedelta(hours=24, seconds=1)),
                RateEvent(id="re_fresh_1", scope="auth:ip", created_at=base_now - timedelta(hours=23)),
                RateEvent(id="re_fresh_2", scope="survey:ip", created_at=base_now - timedelta(minutes=5)),
            ]
        )
        session.commit()

        report = purge_expired_runtime_records(
            session,
            now_ts=base_now,
            rate_event_ttl_hours=DEFAULT_RATE_EVENT_TTL_HOURS,
        )
        assert report["deletedSessions"] == 2
        assert report["deletedChallenges"] == 2
        assert report["deletedRateEvents"] == 3
        assert report["totalDeleted"] == 7

        remaining_sessions = set(session.scalars(select(AuthSession.token_hash)).all())
        assert remaining_sessions == {"h_active", "h_recent_revoked"}

        remaining_challenges = set(session.scalars(select(Challenge.id)).all())
        assert remaining_challenges == {"ch_exp_consumed_keep", "ch_future_keep"}

        remaining_rates = set(session.scalars(select(RateEvent.id)).all())
        assert remaining_rates == {"re_fresh_1", "re_fresh_2"}

    engine.dispose()


def test_purge_expired_runtime_records_honors_batch_limit_and_validates_bounds(
    tmp_path: Path,
) -> None:
    engine = _make_memory_db_engine(tmp_path)
    base_now = datetime(2026, 12, 1, 12, 0, 0, tzinfo=timezone.utc)

    with OrmSession(engine) as session:
        for idx in range(5):
            session.add(
                RateEvent(
                    id=f"re_batch_{idx}",
                    scope="compile",
                    created_at=base_now - timedelta(hours=30 + idx),
                )
            )
        session.commit()

        r1 = purge_expired_runtime_records(session, now_ts=base_now, batch_limit=2)
        assert r1["deletedRateEvents"] == 2
        r2 = purge_expired_runtime_records(session, now_ts=base_now, batch_limit=2)
        assert r2["deletedRateEvents"] == 2
        r3 = purge_expired_runtime_records(session, now_ts=base_now, batch_limit=2)
        assert r3["deletedRateEvents"] == 1

        with pytest.raises(ValueError):
            purge_expired_runtime_records(session, rate_event_ttl_hours=0)
        with pytest.raises(ValueError):
            purge_expired_runtime_records(session, batch_limit=0)

    engine.dispose()


# ============================================================================
# Section 5: `DurableWorkerLoop` Task Reclamation, Queues, Leases & Fencing
# ============================================================================


def test_worker_reclaims_expired_agent_task_execution_and_blocks_parent_task(
    tmp_path: Path,
) -> None:
    engine = _make_memory_db_engine(tmp_path)
    t0 = datetime(2026, 12, 1, 9, 0, 0, tzinfo=timezone.utc)

    with OrmSession(engine) as session:
        user, _, proj = _seed_team_and_project(session, now_ts=t0)
        expired_lease = t0 + timedelta(seconds=60)
        active_lease = t0 + timedelta(seconds=300)

        task_expired = AgentTask(
            id="task-exp-1",
            project_id=proj.id,
            created_by=user.id,
            task_type="full_research",
            status="running",
            state={"status": "running", "errors": []},
            revision=1,
            created_at=t0,
            updated_at=t0,
        )
        exec_expired = AgentTaskExecution(
            id="exec-exp-1",
            task_id=task_expired.id,
            project_id=proj.id,
            created_by=user.id,
            base_revision=0,
            claimed_revision=1,
            role="data",
            status="running",
            input_hash="1" * 64,
            result_hash=None,
            error_code=None,
            lease_expires_at=expired_lease,
            created_at=t0,
            finished_at=None,
        )

        task_active = AgentTask(
            id="task-act-2",
            project_id=proj.id,
            created_by=user.id,
            task_type="report",
            status="running",
            state={"status": "running", "errors": []},
            revision=1,
            created_at=t0,
            updated_at=t0,
        )
        exec_active = AgentTaskExecution(
            id="exec-act-2",
            task_id=task_active.id,
            project_id=proj.id,
            created_by=user.id,
            base_revision=0,
            claimed_revision=1,
            role="writing",
            status="running",
            input_hash="2" * 64,
            result_hash=None,
            error_code=None,
            lease_expires_at=active_lease,
            created_at=t0,
            finished_at=None,
        )
        session.add_all([task_expired, exec_expired, task_active, exec_active])
        session.commit()

    sweep_now = t0 + timedelta(seconds=120)
    worker = DurableWorkerLoop(engine, worker_id="w-reclaim-test", clock=lambda: sweep_now)
    summary = worker.run_once_sync(now_ts=sweep_now)

    assert summary["schema"] == WORKER_LOOP_SCHEMA
    assert summary.reclaimed_task_executions == 1
    assert summary.blocked_tasks == 1

    with OrmSession(engine) as session:
        e1 = session.get(AgentTaskExecution, "exec-exp-1")
        t1 = session.get(AgentTask, "task-exp-1")
        e2 = session.get(AgentTaskExecution, "exec-act-2")
        t2 = session.get(AgentTask, "task-act-2")
        assert e1 is not None and t1 is not None and e2 is not None and t2 is not None
        assert e1.status == "outcome_unknown"
        assert e1.error_code == "execution_lease_expired"
        assert e1.finished_at is not None
        # Immutable column lease_expires_at must NEVER be mutated
        assert e1.lease_expires_at.replace(tzinfo=timezone.utc) == expired_lease
        assert t1.status == "blocked"
        assert t1.revision == 2
        assert "execution_requires_reconciliation" in t1.state["errors"]

        # Unexpired execution remains untouched
        assert e2.status == "running"
        assert t2.status == "running"

    engine.dispose()


def test_worker_claims_renews_lease_and_completes_queued_autonomous_run(tmp_path: Path) -> None:
    engine = _make_memory_db_engine(tmp_path)
    t0 = datetime(2026, 12, 1, 10, 0, 0, tzinfo=timezone.utc)

    with OrmSession(engine) as session:
        user, _, proj = _seed_team_and_project(session, now_ts=t0)
        run = AutonomousRun(
            id="run-queue-1",
            project_id=proj.id,
            created_by=user.id,
            idempotency_key="idem-queue-1",
            status="running",
            lease_mode="pi_autonomous",
            dataset_mode="inline_dataset",
            goal="检验社区助餐价格与复购关联",
            geography="杭州市",
            budget_cap=16,
            used_calls=0,
            dataset_ref="inline:demo",
            dataset_sha256="a" * 64,
            checkpoint_json={},
            epistemic_graph_json={"nodes": [], "edges": []},
            revision=0,
            created_at=t0,
            updated_at=t0,
        )
        session.add(run)
        session.commit()
        lease_meta = enqueue_autonomous_run_for_worker(
            session,
            run_id=run.id,
            project_id=proj.id,
            actor_id=user.id,
            worker_payload={"summary": "已完成全流程实证核验", "usedCalls": 6},
            now_ts=t0,
        )
        assert lease_meta["state"] == "queued"

    renewed_timestamps: list[datetime] = []

    async def custom_handler(claimed, renew_fn):
        ts = await renew_fn()
        assert ts is not None
        renewed_timestamps.append(ts)
        return {
            "status": "completed",
            "usedCalls": 6,
            "summary": "已完成全流程实证核验",
            "checkpoint": {"lastStage": "synthesis_complete"},
        }

    t_exec = t0 + timedelta(seconds=10)
    worker = DurableWorkerLoop(
        engine,
        worker_id="worker-alpha",
        lease_seconds=DEFAULT_LEASE_SECONDS,
        autonomous_handler=custom_handler,
        clock=lambda: t_exec,
    )
    summary = worker.run_once_sync(now_ts=t_exec)
    assert summary.claimed_autonomous_runs == 1
    assert summary.completed_autonomous_runs == 1
    assert len(renewed_timestamps) == 1

    with OrmSession(engine) as session:
        updated_run = session.get(AutonomousRun, "run-queue-1")
        assert updated_run is not None
        assert updated_run.status == "completed"
        assert updated_run.used_calls == 6
        assert updated_run.revision == 1
        assert updated_run.checkpoint_json["lastStage"] == "synthesis_complete"
        assert updated_run.checkpoint_json["queuedForWorker"] is False
        assert updated_run.checkpoint_json["workerLease"]["workerId"] == "worker-alpha"

        events = list(
            session.scalars(
                select(AutonomousRunEvent).where(AutonomousRunEvent.run_id == "run-queue-1")
            ).all()
        )
        assert len(events) == 1
        assert events[0].event_type == "completed"

    engine.dispose()


def test_zombie_worker_fencing_prevents_overwriting_reclaimed_expired_lease(
    tmp_path: Path,
) -> None:
    engine = _make_memory_db_engine(tmp_path)
    t0 = datetime(2026, 12, 1, 11, 0, 0, tzinfo=timezone.utc)

    with OrmSession(engine) as session:
        user, _, proj = _seed_team_and_project(session, now_ts=t0)
        run = AutonomousRun(
            id="run-fence-1",
            project_id=proj.id,
            created_by=user.id,
            idempotency_key="idem-fence-1",
            status="running",
            lease_mode="pi_autonomous",
            dataset_mode="inline_dataset",
            goal="围栏令牌并发安全验证",
            geography="成都市",
            budget_cap=16,
            used_calls=0,
            dataset_ref="inline:demo",
            dataset_sha256="c" * 64,
            checkpoint_json={"queuedForWorker": True},
            epistemic_graph_json={},
            revision=0,
            created_at=t0,
            updated_at=t0,
        )
        session.add(run)
        session.commit()

    # Worker 1 claims at t0 with a 30s lease, then stalls
    worker1 = DurableWorkerLoop(engine, worker_id="worker-1-stalled", lease_seconds=30, clock=lambda: t0)
    claimed1, _ = worker1.claim_next_autonomous_run(now_ts=t0)
    assert claimed1 is not None and claimed1.attempt == 1

    # At t0 + 45s (lease expired!), Worker 2 reclaims and completes the run
    t_reclaim = t0 + timedelta(seconds=45)
    worker2 = DurableWorkerLoop(engine, worker_id="worker-2-rescuer", lease_seconds=30, clock=lambda: t_reclaim)
    claimed2, _ = worker2.claim_next_autonomous_run(now_ts=t_reclaim)
    assert claimed2 is not None
    assert claimed2.attempt == 2
    assert claimed2.worker_id == "worker-2-rescuer"

    # Stalled Worker 1 wakes up late and tries to renew lease & publish stale result -> MUST BE FENCED OUT!
    assert worker1.renew_autonomous_run_lease(claimed1, now_ts=t_reclaim) is None
    fenced_publish = worker1._finalize_claimed_run(
        claimed1,
        target_status="failed",
        used_calls=1,
        event_type="error",
        event_payload={"message": "僵尸节点过期写入"},
    )
    assert fenced_publish is False

    # Worker 2 finishes legitimately
    status2 = asyncio.run(worker2.execute_claimed_run(claimed2))
    assert status2 == "completed"

    with OrmSession(engine) as session:
        final_run = session.get(AutonomousRun, "run-fence-1")
        assert final_run is not None
        assert final_run.status == "completed"
        assert final_run.checkpoint_json["workerLease"]["workerId"] == "worker-2-rescuer"
        assert final_run.checkpoint_json["workerLease"]["attempt"] == 2

    engine.dispose()


def test_worker_exhausts_crashed_run_after_max_attempts_and_reclaims_web_orphan(
    tmp_path: Path,
) -> None:
    engine = _make_memory_db_engine(tmp_path)
    t0 = datetime(2026, 12, 1, 13, 0, 0, tzinfo=timezone.utc)

    with OrmSession(engine) as session:
        user, _, proj = _seed_team_and_project(session, now_ts=t0)
        # 1. Worker-managed run already at attempt == max_attempts with expired lease
        exhausted_run = AutonomousRun(
            id="run-exhausted-1",
            project_id=proj.id,
            created_by=user.id,
            idempotency_key="idem-ex-1",
            status="running",
            lease_mode="pi_autonomous",
            dataset_mode="inline_dataset",
            goal="最大重试耗尽保护测试",
            geography="武汉市",
            budget_cap=12,
            used_calls=2,
            dataset_ref="",
            dataset_sha256="d" * 64,
            checkpoint_json={
                "queuedForWorker": False,
                "workerLease": {
                    "state": "claimed",
                    "workerId": "crashed-worker",
                    "attempt": DEFAULT_MAX_WORKER_ATTEMPTS,
                    "leaseExpiresAt": (t0 - timedelta(seconds=10)).isoformat().replace("+00:00", "Z"),
                },
            },
            epistemic_graph_json={},
            revision=0,
            created_at=t0 - timedelta(minutes=10),
            updated_at=t0 - timedelta(minutes=5),
        )
        # 2. Unleased web-process orphan run older than DEFAULT_ORPHAN_STALE_SECONDS
        web_orphan = AutonomousRun(
            id="run-web-orphan-2",
            project_id=proj.id,
            created_by=user.id,
            idempotency_key="idem-orph-2",
            status="running",
            lease_mode="pi_autonomous",
            dataset_mode="inline_dataset",
            goal="容器滚动重启遗留无租约任务",
            geography="南京市",
            budget_cap=12,
            used_calls=1,
            dataset_ref="",
            dataset_sha256="e" * 64,
            checkpoint_json={"stage": "mid_analysis"},
            epistemic_graph_json={},
            revision=0,
            created_at=t0 - timedelta(seconds=DEFAULT_ORPHAN_STALE_SECONDS + 60),
            updated_at=t0 - timedelta(seconds=DEFAULT_ORPHAN_STALE_SECONDS + 30),
        )
        session.add_all([exhausted_run, web_orphan])
        session.commit()

    worker = DurableWorkerLoop(engine, worker_id="worker-janitor", clock=lambda: t0)
    summary = worker.run_once_sync(now_ts=t0)
    assert summary.reclaimed_orphan_runs == 1
    assert summary.failed_autonomous_runs == 1

    with OrmSession(engine) as session:
        r_ex = session.get(AutonomousRun, "run-exhausted-1")
        r_or = session.get(AutonomousRun, "run-web-orphan-2")
        assert r_ex is not None and r_or is not None
        assert r_ex.status == "failed"
        assert r_ex.checkpoint_json["workerLease"]["state"] == "exhausted"
        assert r_or.status == "failed"
        assert r_or.checkpoint_json["workerLease"]["state"] == "reclaimed_orphan"

    engine.dispose()


def test_graceful_shutdown_requeues_cancelled_in_flight_run_and_serve_forever_stops(
    tmp_path: Path,
) -> None:
    engine = _make_memory_db_engine(tmp_path)
    t0 = datetime(2026, 12, 1, 14, 0, 0, tzinfo=timezone.utc)

    with OrmSession(engine) as session:
        user, _, proj = _seed_team_and_project(session, now_ts=t0)
        session.add(
            AutonomousRun(
                id="run-requeue-1",
                project_id=proj.id,
                created_by=user.id,
                idempotency_key="idem-rq-1",
                status="running",
                lease_mode="pi_autonomous",
                dataset_mode="inline_dataset",
                goal="滚动重启优雅归还队列测试",
                geography="苏州市",
                budget_cap=12,
                used_calls=0,
                dataset_ref="",
                dataset_sha256="f" * 64,
                checkpoint_json={"queuedForWorker": True},
                epistemic_graph_json={},
                revision=0,
                created_at=t0,
                updated_at=t0,
            )
        )
        session.commit()

    async def interrupted_handler(_claimed, _renew):
        raise asyncio.CancelledError()

    worker_shutting_down = DurableWorkerLoop(
        engine,
        worker_id="worker-rolling-old",
        requeue_on_shutdown=True,
        autonomous_handler=interrupted_handler,
        clock=lambda: t0,
    )
    s1 = worker_shutting_down.run_once_sync(now_ts=t0)
    assert s1.claimed_autonomous_runs == 1
    assert s1.requeued_autonomous_runs == 1

    # Next replacement worker picks up the requeued run at attempt == 1 and completes it!
    worker_replacement = DurableWorkerLoop(
        engine,
        worker_id="worker-rolling-new",
        poll_seconds=0.05,
        clock=lambda: t0 + timedelta(seconds=2),
    )

    async def _run_replacement():
        async def _stop_soon():
            await asyncio.sleep(0.08)
            worker_replacement.request_stop()

        stopper = asyncio.create_task(_stop_soon())
        sweeps = await worker_replacement.serve_forever(max_sweeps=3)
        await stopper
        return sweeps

    sweeps = asyncio.run(_run_replacement())
    assert len(sweeps) >= 1
    assert sweeps[0].completed_autonomous_runs == 1
    assert sweeps[0].gc_report is not None

    with OrmSession(engine) as session:
        done_row = session.get(AutonomousRun, "run-requeue-1")
        assert done_row is not None
        assert done_row.status == "completed"
        assert done_row.checkpoint_json["workerLease"]["attempt"] == 1

    engine.dispose()


# ============================================================================
# Section 6: CLI Entrypoint (`python -m application.worker_loop --once / --gc-only`)
# ============================================================================


def test_worker_cli_arg_parser_and_direct_main_once_and_gc_only(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    parser = build_arg_parser()
    parsed_once = parser.parse_args(["--once", "--include-gc", "--max-runs", "4"])
    assert parsed_once.once is True and parsed_once.include_gc is True and parsed_once.max_runs == 4

    engine = _make_memory_db_engine(tmp_path)
    code_gc = worker_cli_main(["--gc-only", "--rate-ttl-hours", "12"], engine=engine)
    assert code_gc == 0
    out_gc = json.loads(capsys.readouterr().out.strip())
    assert out_gc["status"] == "ok" and out_gc["mode"] == "gc_only"

    code_once = worker_cli_main(["--once", "--include-gc", "--worker-id", "cli-unit"], engine=engine)
    assert code_once == 0
    out_once = json.loads(capsys.readouterr().out.strip())
    assert out_once["status"] == "ok"
    assert out_once["summary"]["workerId"] == "cli-unit"
    assert out_once["summary"]["gcReport"] is not None
    engine.dispose()


def test_worker_cli_subprocess_execution_handles_missing_url_and_sqlite_gc(
    tmp_path: Path,
) -> None:
    env = {
        **os.environ,
        "PYTHONPATH": str(SRC_ROOT),
        "EVIX_DATABASE_URL": "",
        "PYTHONUTF8": "1",
    }
    proc_missing = subprocess.run(
        [sys.executable, "-m", "application.worker_loop", "--once"],
        capture_output=True,
        text=True,
        encoding="utf-8",
        env=env,
        timeout=20,
        check=False,
    )
    assert proc_missing.returncode == 2
    payload_err = json.loads(proc_missing.stdout.strip())
    assert payload_err["code"] == "missing_database_url"

    sqlite_file = tmp_path / "cli_subproc.sqlite3"
    init_engine = create_engine(f"sqlite:///{sqlite_file.as_posix()}")
    Base.metadata.create_all(init_engine)
    init_engine.dispose()

    proc_ok = subprocess.run(
        [
            sys.executable,
            "-m",
            "application.worker_loop",
            "--gc-only",
            "--database-url",
            f"sqlite:///{sqlite_file.as_posix()}",
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        env=env,
        timeout=20,
        check=False,
    )
    assert proc_ok.returncode == 0, proc_ok.stderr
    payload_ok = json.loads(proc_ok.stdout.strip())
    assert payload_ok["status"] == "ok" and payload_ok["mode"] == "gc_only"


@pytest.mark.parametrize(
    ("bad_kwargs", "expected_substr"),
    [
        ({"lease_seconds": 1}, "租约"),
        ({"orphan_stale_seconds": 3}, "孤儿"),
        ({"max_attempts": 0}, "重试"),
    ],
)
def test_worker_loop_constructor_validates_parameter_bounds(
    bad_kwargs: dict[str, Any],
    expected_substr: str,
) -> None:
    mem_engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    try:
        with pytest.raises(ValueError) as exc_info:
            DurableWorkerLoop(mem_engine, **bad_kwargs)
        assert expected_substr in str(exc_info.value)
    finally:
        mem_engine.dispose()


def test_worker_handler_exception_records_safe_chinese_error_event(tmp_path: Path) -> None:
    engine = _make_memory_db_engine(tmp_path)
    t0 = datetime(2026, 12, 1, 15, 0, 0, tzinfo=timezone.utc)

    with OrmSession(engine) as session:
        user, _, proj = _seed_team_and_project(session, now_ts=t0)
        session.add(
            AutonomousRun(
                id="run-boom-1",
                project_id=proj.id,
                created_by=user.id,
                idempotency_key="idem-boom-1",
                status="running",
                lease_mode="pi_autonomous",
                dataset_mode="inline_dataset",
                goal="异常安全隔离测试",
                geography="西安市",
                budget_cap=12,
                used_calls=0,
                dataset_ref="",
                dataset_sha256="9" * 64,
                checkpoint_json={"queuedForWorker": True},
                epistemic_graph_json={},
                revision=0,
                created_at=t0,
                updated_at=t0,
            )
        )
        session.commit()

    def crashing_sync_handler(_claimed, _renew):
        raise RuntimeError("INTERNAL_SECRET_TRACE_SHOULD_NEVER_LEAK")

    worker = DurableWorkerLoop(
        engine,
        worker_id="worker-crash-guard",
        autonomous_handler=crashing_sync_handler,
        clock=lambda: t0,
    )
    summary = worker.run_once_sync(now_ts=t0)
    assert summary.claimed_autonomous_runs == 1
    assert summary.failed_autonomous_runs == 1

    with OrmSession(engine) as session:
        row = session.get(AutonomousRun, "run-boom-1")
        ev = session.scalars(
            select(AutonomousRunEvent).where(AutonomousRunEvent.run_id == "run-boom-1")
        ).one()
        assert row is not None and row.status == "failed"
        assert ev.event_type == "error"
        assert "INTERNAL_SECRET_TRACE_SHOULD_NEVER_LEAK" not in json.dumps(ev.payload_json)
        assert any("\u4e00" <= ch <= "\u9fff" for ch in ev.payload_json["message"])

    engine.dispose()


@pytest.mark.parametrize(
    "milestone_status",
    ["completed", "awaiting_milestone", "failed"],
)
def test_default_autonomous_handler_supports_all_valid_terminal_and_pause_states(
    milestone_status: str,
    tmp_path: Path,
) -> None:
    engine = _make_memory_db_engine(tmp_path)
    t0 = datetime(2026, 12, 1, 16, 0, 0, tzinfo=timezone.utc)

    with OrmSession(engine) as session:
        user, _, proj = _seed_team_and_project(session, now_ts=t0)
        run_id = f"run-def-{milestone_status}"
        session.add(
            AutonomousRun(
                id=run_id,
                project_id=proj.id,
                created_by=user.id,
                idempotency_key=f"idem-{milestone_status[:12]}",
                status="running",
                lease_mode="milestone_gated",
                dataset_mode="inline_dataset",
                goal="默认执行器状态映射验证",
                geography="上海市",
                budget_cap=16,
                used_calls=1,
                dataset_ref="",
                dataset_sha256="7" * 64,
                checkpoint_json={},
                epistemic_graph_json={},
                revision=0,
                created_at=t0,
                updated_at=t0,
            )
        )
        session.commit()
        enqueue_autonomous_run_for_worker(
            session,
            run_id=run_id,
            project_id=proj.id,
            actor_id=user.id,
            worker_payload={"targetStatus": milestone_status, "usedCalls": 4},
            now_ts=t0,
        )

    worker = DurableWorkerLoop(engine, worker_id="w-def", clock=lambda: t0)
    worker.run_once_sync(now_ts=t0)

    with OrmSession(engine) as session:
        r = session.get(AutonomousRun, f"run-def-{milestone_status}")
        assert r is not None
        assert r.status == milestone_status
        assert r.used_calls == 4

    engine.dispose()


# ============================================================================
# Section 7: Real PostgreSQL 17 `FOR UPDATE SKIP LOCKED`, RLS & Trigger Parity
# ============================================================================


def test_postgres_skip_locked_concurrent_workers_and_rls_trigger_compliance(pg_engine) -> None:
    """Exercises real PostgreSQL `FOR UPDATE SKIP LOCKED`, `evix_app` RLS, and `0010` triggers."""
    t0 = datetime(2026, 12, 1, 18, 0, 0, tzinfo=timezone.utc)

    with OrmSession(pg_engine) as session:
        session.execute(text("SELECT set_config('evix.user_id', :uid, true)"), {"uid": "u-pg-owner"})
        user, _, proj = _seed_team_and_project(
            session,
            user_id="u-pg-owner",
            email="pgowner@example.test",
            team_id="t-pg-team",
            project_id="p-pg-proj",
            now_ts=t0,
        )
        session.execute(text("SELECT set_config('evix.user_id', :uid, true)"), {"uid": user.id})

        # Seed 2 queued AutonomousRuns + 1 expired AgentTaskExecution under real 0010 trigger
        for idx in (1, 2):
            session.add(
                AutonomousRun(
                    id=f"pg-run-{idx}",
                    project_id=proj.id,
                    created_by=user.id,
                    idempotency_key=f"pg-idem-{idx}",
                    status="running",
                    lease_mode="pi_autonomous",
                    dataset_mode="inline_dataset",
                    goal=f"PostgreSQL 并发锁验证 {idx}",
                    geography="北京市",
                    budget_cap=16,
                    used_calls=0,
                    dataset_ref="",
                    dataset_sha256="8" * 64,
                    checkpoint_json={"queuedForWorker": True},
                    epistemic_graph_json={},
                    revision=0,
                    created_at=t0 + timedelta(seconds=idx),
                    updated_at=t0 + timedelta(seconds=idx),
                )
            )

        pg_task = AgentTask(
            id="pg-task-1",
            project_id=proj.id,
            created_by=user.id,
            task_type="data_analysis",
            status="running",
            state={"status": "running", "errors": []},
            revision=1,
            created_at=t0,
            updated_at=t0,
        )
        session.add(pg_task)
        session.flush()
        session.add(
            AgentTaskExecution(
                id="pg-exec-1",
                task_id=pg_task.id,
                project_id=proj.id,
                created_by=user.id,
                base_revision=0,
                claimed_revision=1,
                role="data",
                status="running",
                input_hash="5" * 64,
                result_hash=None,
                error_code=None,
                lease_expires_at=t0 - timedelta(seconds=30),
                created_at=t0 - timedelta(seconds=120),
                finished_at=None,
            )
        )
        session.commit()

    # Hold a live row lock on pg-run-1 in Session A while Worker B claims via SKIP LOCKED!
    with OrmSession(pg_engine) as lock_session:
        lock_session.execute(text("SELECT set_config('evix.user_id', 'u-pg-owner', true)"))
        locked = lock_session.scalars(
            select(AutonomousRun)
            .where(AutonomousRun.id == "pg-run-1")
            .with_for_update()
        ).one()
        assert locked.id == "pg-run-1"

        worker_b = DurableWorkerLoop(pg_engine, worker_id="pg-worker-B", clock=lambda: t0)
        claimed_b, _ = worker_b.claim_next_autonomous_run(now_ts=t0)
        # Because pg-run-1 is row-locked in lock_session, SKIP LOCKED immediately claims pg-run-2!
        assert claimed_b is not None
        assert claimed_b.run_id == "pg-run-2"
        lock_session.rollback()

    # Now run full sweep on Worker A to finish remaining run + reclaim expired AgentTaskExecution under 0010 trigger
    worker_a = DurableWorkerLoop(pg_engine, worker_id="pg-worker-A", clock=lambda: t0)
    sweep = worker_a.run_once_sync(include_gc=True, now_ts=t0)
    assert sweep.reclaimed_task_executions == 1
    assert sweep.blocked_tasks == 1
    assert sweep.completed_autonomous_runs == 1


# ============================================================================
# Section 8: Extended Object Store, Worker Concurrency & Self-Inventory Guards
# ============================================================================


def test_local_object_store_rejects_relative_dotdot_root_dir(tmp_path: Path) -> None:
    bad_path = tmp_path / "sub" / ".." / "escaped"
    with pytest.raises(ObjectStoreError) as exc_info:
        LocalObjectStore(bad_path)
    assert exc_info.value.code == "path_traversal"


def test_local_object_store_rejects_invalid_max_object_bytes(tmp_path: Path) -> None:
    with pytest.raises(ObjectStoreError) as exc_info:
        LocalObjectStore(tmp_path / "bad_max", max_object_bytes=0)
    assert exc_info.value.code == "invalid_config"


def test_local_object_store_rejects_non_bytes_payload(tmp_path: Path) -> None:
    store = LocalObjectStore(tmp_path / "type_guard")
    with pytest.raises(ObjectStoreError) as exc_info:
        store.put_bytes("projects/p1/text.bin", "not-bytes")  # type: ignore[arg-type]
    assert exc_info.value.code == "invalid_payload"


def test_local_object_store_rejects_malformed_expected_sha256_format(tmp_path: Path) -> None:
    store = LocalObjectStore(tmp_path / "sha_fmt")
    with pytest.raises(ObjectStoreError) as exc_info:
        store.put_bytes("projects/p1/ok.bin", b"123", expected_sha256="not-a-64-char-hex")
    assert exc_info.value.code == "invalid_sha256"


def test_local_object_store_rejects_excessive_or_control_char_metadata(tmp_path: Path) -> None:
    store = LocalObjectStore(tmp_path / "meta_guard")
    too_many = {f"k{i}": "v" for i in range(17)}
    with pytest.raises(ObjectStoreError) as e1:
        store.put_bytes("projects/p1/a.bin", b"abc", metadata=too_many)
    assert e1.value.code == "invalid_metadata"

    with pytest.raises(ObjectStoreError) as e2:
        store.put_bytes("projects/p1/b.bin", b"abc", metadata={"bad_val": "line1\nline2"})
    assert e2.value.code == "invalid_metadata"


def test_local_object_store_self_heals_corrupted_blob_on_subsequent_put(tmp_path: Path) -> None:
    store = LocalObjectStore(tmp_path / "heal_store")
    payload = b"self-healing-cas-content"
    meta = store.put_bytes("projects/p1/v1.bin", payload)
    blob_file = store.blobs_root / meta.sha256[:2] / meta.sha256[2:4] / meta.sha256
    blob_file.write_bytes(b"corrupted")

    # Re-putting authentic bytes repairs the damaged CAS blob atomically
    store.put_bytes("projects/p1/v2.bin", payload)
    assert store.get_bytes("projects/p1/v1.bin") == payload
    assert store.get_bytes("projects/p1/v2.bin") == payload


def test_local_object_store_head_returns_none_for_missing_object(tmp_path: Path) -> None:
    store = LocalObjectStore(tmp_path / "head_miss")
    assert store.head("projects/nonexistent/file.sav") is None
    assert store.exists("projects/nonexistent/file.sav") is False


def test_local_object_store_get_missing_raises_object_not_found_code(tmp_path: Path) -> None:
    store = LocalObjectStore(tmp_path / "get_miss")
    with pytest.raises(ObjectStoreError) as exc_info:
        store.get_bytes("projects/nonexistent/file.sav")
    assert exc_info.value.code == "object_not_found"


def test_local_object_store_get_expected_sha256_mismatch_raises_integrity_error(
    tmp_path: Path,
) -> None:
    store = LocalObjectStore(tmp_path / "get_sha_err")
    store.put_bytes("projects/p1/data.sav", b"real-bytes")
    with pytest.raises(ObjectStoreError) as exc_info:
        store.get_bytes("projects/p1/data.sav", expected_sha256="f" * 64)
    assert exc_info.value.code == "integrity_mismatch"


def test_local_object_store_list_keys_prefix_filtering_is_boundary_exact(tmp_path: Path) -> None:
    store = LocalObjectStore(tmp_path / "prefix_store")
    store.put_bytes("projects/p1/a.sav", b"1")
    store.put_bytes("projects/p10/b.sav", b"2")
    store.put_bytes("exports/p1/c.zip", b"3")

    assert store.list_keys("projects/p1") == ["projects/p1/a.sav"]
    assert len(store.list_keys()) == 3


def test_local_object_store_stored_meta_supports_in_keys_and_keyerror(tmp_path: Path) -> None:
    store = LocalObjectStore(tmp_path / "meta_dict_ops")
    meta = store.put("projects/p1/doc.docx", b"docx-bytes")
    assert "sha256" in meta
    assert "sizeBytes" in meta.keys()
    assert store.get("projects/p1/doc.docx") == b"docx-bytes"
    with pytest.raises(KeyError):
        _ = meta["missingField"]


def test_s3_compatible_object_store_rejects_invalid_bucket_region_and_credentials() -> None:
    with pytest.raises(ObjectStoreError):
        S3CompatibleObjectStore(
            endpoint_url="https://s3.example.com",
            bucket="INVALID_UPPERCASE_BUCKET",
            access_key_id="ak",
            secret_access_key="sk",
        )
    with pytest.raises(ObjectStoreError):
        S3CompatibleObjectStore(
            endpoint_url="https://s3.example.com",
            bucket="valid-bucket",
            access_key_id="",
            secret_access_key="sk",
        )
    with pytest.raises(ObjectStoreError):
        S3CompatibleObjectStore(
            endpoint_url="https://s3.example.com",
            bucket="valid-bucket",
            access_key_id="ak",
            secret_access_key="sk",
            region="bad region spaces",
        )


def test_s3_compatible_object_store_path_style_vs_virtual_hosted_urls() -> None:
    ts = datetime(2026, 12, 1, 0, 0, 0, tzinfo=timezone.utc)
    path_req = sign_s3_request(
        method="GET",
        endpoint_url="https://minio.example.com",
        bucket="evix-data",
        object_key="team1/sample.sav",
        access_key_id="ak",
        secret_access_key="sk",
        path_style=True,
        now_utc=ts,
    )
    vhost_req = sign_s3_request(
        method="GET",
        endpoint_url="https://oss-cn-beijing.aliyuncs.com",
        bucket="evix-data",
        object_key="team1/sample.sav",
        access_key_id="ak",
        secret_access_key="sk",
        path_style=False,
        now_utc=ts,
    )
    assert path_req.url == "https://minio.example.com/evix-data/team1/sample.sav"
    assert vhost_req.url == "https://evix-data.oss-cn-beijing.aliyuncs.com/team1/sample.sav"


def test_s3_compatible_object_store_handles_remote_500_with_safe_chinese_error() -> None:
    def failing_transport(_req, _body, _timeout):
        return S3TransportResponse(status_code=503, headers={}, body=b"SlowDown")

    s3 = S3CompatibleObjectStore(
        endpoint_url="https://s3.example.com",
        bucket="evix-bucket",
        access_key_id="ak",
        secret_access_key="sk",
        transport=failing_transport,
    )
    with pytest.raises(ObjectStoreError) as exc_info:
        s3.put_bytes("projects/p1/a.sav", b"payload")
    assert exc_info.value.code == "remote_http_error"
    assert any("\u4e00" <= ch <= "\u9fff" for ch in exc_info.value.message)


def test_s3_compatible_object_store_rejects_oversized_remote_get_body() -> None:
    def huge_transport(_req, _body, _timeout):
        return S3TransportResponse(status_code=200, headers={}, body=b"z" * 128)

    s3 = S3CompatibleObjectStore(
        endpoint_url="https://s3.example.com",
        bucket="evix-bucket",
        access_key_id="ak",
        secret_access_key="sk",
        max_object_bytes=64,
        transport=huge_transport,
    )
    with pytest.raises(ObjectStoreError) as exc_info:
        s3.get_bytes("projects/p1/huge.bin")
    assert exc_info.value.code == "size_exceeded"


def test_enqueue_autonomous_run_for_worker_rejects_missing_or_completed_run(
    tmp_path: Path,
) -> None:
    engine = _make_memory_db_engine(tmp_path)
    t0 = datetime(2026, 12, 1, 10, 0, 0, tzinfo=timezone.utc)
    with OrmSession(engine) as session:
        user, _, proj = _seed_team_and_project(session, now_ts=t0)
        with pytest.raises(ValueError):
            enqueue_autonomous_run_for_worker(session, run_id="missing", project_id=proj.id)

        done_run = AutonomousRun(
            id="run-already-done",
            project_id=proj.id,
            created_by=user.id,
            idempotency_key="idem-done",
            status="completed",
            lease_mode="pi_autonomous",
            dataset_mode="inline_dataset",
            goal="已完成研究任务",
            geography="",
            budget_cap=8,
            used_calls=3,
            dataset_ref="",
            dataset_sha256="1" * 64,
            checkpoint_json={},
            epistemic_graph_json={},
            revision=1,
            created_at=t0,
            updated_at=t0,
        )
        session.add(done_run)
        session.commit()
        with pytest.raises(ValueError):
            enqueue_autonomous_run_for_worker(session, run_id=done_run.id, project_id=proj.id)
    engine.dispose()


def test_worker_discovers_one_owner_or_editor_actor_per_team_ignoring_viewers(
    tmp_path: Path,
) -> None:
    engine = _make_memory_db_engine(tmp_path)
    t0 = datetime(2026, 12, 1, 10, 0, 0, tzinfo=timezone.utc)
    with OrmSession(engine) as session:
        session.add_all(
            [
                User(id="u-viewer", email="v@example.test", created_at=t0, invite_id=None),
                User(id="u-editor", email="e@example.test", created_at=t0, invite_id=None),
                User(id="u-owner", email="o@example.test", created_at=t0, invite_id=None),
                Team(id="t-1", name="赛队一"),
                Team(id="t-2", name="纯观察赛队"),
                Membership(team_id="t-1", user_id="u-editor", role="editor"),
                Membership(team_id="t-1", user_id="u-owner", role="owner"),
                Membership(team_id="t-2", user_id="u-viewer", role="viewer"),
            ]
        )
        session.commit()

    worker = DurableWorkerLoop(engine, worker_id="w-actors")
    actors = worker._discover_team_actors()
    # Team 1 prefers owner over editor; Team 2 has only viewer so is excluded
    assert actors == ["u-owner"]
    engine.dispose()


def test_worker_ignores_already_reconciled_or_mismatched_revision_agent_task(
    tmp_path: Path,
) -> None:
    engine = _make_memory_db_engine(tmp_path)
    t0 = datetime(2026, 12, 1, 10, 0, 0, tzinfo=timezone.utc)
    with OrmSession(engine) as session:
        user, _, proj = _seed_team_and_project(session, now_ts=t0)
        # Task already advanced to revision 3 ('completed'), while old receipt had claimed_revision=1
        task = AgentTask(
            id="task-moved-on",
            project_id=proj.id,
            created_by=user.id,
            task_type="report",
            status="completed",
            state={"status": "completed", "errors": []},
            revision=3,
            created_at=t0,
            updated_at=t0,
        )
        exec_old = AgentTaskExecution(
            id="exec-moved-on",
            task_id=task.id,
            project_id=proj.id,
            created_by=user.id,
            base_revision=0,
            claimed_revision=1,
            role="writing",
            status="running",
            input_hash="3" * 64,
            result_hash=None,
            error_code=None,
            lease_expires_at=t0 - timedelta(seconds=10),
            created_at=t0 - timedelta(seconds=100),
            finished_at=None,
        )
        session.add_all([task, exec_old])
        session.commit()

    worker = DurableWorkerLoop(engine, worker_id="w-rev", clock=lambda: t0)
    res = worker.reclaim_expired_task_executions(now_ts=t0)
    assert res["reclaimedExecutions"] == 1
    assert res["blockedTasks"] == 0

    with OrmSession(engine) as session:
        t_after = session.get(AgentTask, "task-moved-on")
        assert t_after is not None and t_after.status == "completed" and t_after.revision == 3
    engine.dispose()


def test_worker_skips_actively_leased_unexpired_autonomous_run(tmp_path: Path) -> None:
    engine = _make_memory_db_engine(tmp_path)
    t0 = datetime(2026, 12, 1, 10, 0, 0, tzinfo=timezone.utc)
    with OrmSession(engine) as session:
        user, _, proj = _seed_team_and_project(session, now_ts=t0)
        session.add(
            AutonomousRun(
                id="run-busy-peer",
                project_id=proj.id,
                created_by=user.id,
                idempotency_key="idem-busy",
                status="running",
                lease_mode="pi_autonomous",
                dataset_mode="inline_dataset",
                goal="其他工作节点正在执行",
                geography="",
                budget_cap=12,
                used_calls=2,
                dataset_ref="",
                dataset_sha256="4" * 64,
                checkpoint_json={
                    "queuedForWorker": False,
                    "workerLease": {
                        "state": "claimed",
                        "workerId": "other-live-worker",
                        "attempt": 1,
                        "leaseExpiresAt": (t0 + timedelta(seconds=60)).isoformat().replace("+00:00", "Z"),
                    },
                },
                epistemic_graph_json={},
                revision=0,
                created_at=t0,
                updated_at=t0,
            )
        )
        session.commit()

    worker = DurableWorkerLoop(engine, worker_id="polite-worker", clock=lambda: t0)
    claimed, exhausted = worker.claim_next_autonomous_run(now_ts=t0)
    assert claimed is None and exhausted == 0
    engine.dispose()


def test_worker_live_periodic_heartbeat_extends_lease_multiple_times_during_slow_run(
    tmp_path: Path,
) -> None:
    engine = _make_memory_db_engine(tmp_path)
    base_ts = datetime(2026, 12, 1, 10, 0, 0, tzinfo=timezone.utc)
    tick = {"step": 0}

    def advancing_clock() -> datetime:
        tick["step"] += 1
        return base_ts + timedelta(seconds=tick["step"] * 5)

    with OrmSession(engine) as session:
        user, _, proj = _seed_team_and_project(session, now_ts=base_ts)
        session.add(
            AutonomousRun(
                id="run-heartbeat-slow",
                project_id=proj.id,
                created_by=user.id,
                idempotency_key="idem-hb",
                status="running",
                lease_mode="pi_autonomous",
                dataset_mode="inline_dataset",
                goal="长耗时周期心跳续期验证",
                geography="",
                budget_cap=12,
                used_calls=0,
                dataset_ref="",
                dataset_sha256="6" * 64,
                checkpoint_json={"queuedForWorker": True},
                epistemic_graph_json={},
                revision=0,
                created_at=base_ts,
                updated_at=base_ts,
            )
        )
        session.commit()

    async def slow_handler(_claimed, _renew):
        await asyncio.sleep(0.14)
        return {"status": "completed", "usedCalls": 3}

    worker = DurableWorkerLoop(
        engine,
        worker_id="w-hb",
        lease_seconds=30,
        heartbeat_seconds=0.05,
        autonomous_handler=slow_handler,
        clock=advancing_clock,
    )
    summary = worker.run_once_sync()
    assert summary.completed_autonomous_runs == 1
    assert tick["step"] >= 4, "Background heartbeat must have fired multiple clock ticks"
    engine.dispose()


def test_worker_sync_callable_handler_executes_via_threadpool_and_publishes(
    tmp_path: Path,
) -> None:
    engine = _make_memory_db_engine(tmp_path)
    t0 = datetime(2026, 12, 1, 10, 0, 0, tzinfo=timezone.utc)
    with OrmSession(engine) as session:
        user, _, proj = _seed_team_and_project(session, now_ts=t0)
        session.add(
            AutonomousRun(
                id="run-sync-fn",
                project_id=proj.id,
                created_by=user.id,
                idempotency_key="idem-sync",
                status="running",
                lease_mode="milestone_gated",
                dataset_mode="inline_dataset",
                goal="同步处理器兼容验证",
                geography="",
                budget_cap=10,
                used_calls=0,
                dataset_ref="",
                dataset_sha256="a" * 64,
                checkpoint_json={"queuedForWorker": True},
                epistemic_graph_json={},
                revision=0,
                created_at=t0,
                updated_at=t0,
            )
        )
        session.commit()

    def sync_handler(claimed, _renew):
        assert claimed.run_id == "run-sync-fn"
        return {"status": "awaiting_milestone", "usedCalls": 2, "summary": "等待里程碑确认"}

    worker = DurableWorkerLoop(engine, worker_id="w-sync", autonomous_handler=sync_handler, clock=lambda: t0)
    summary = worker.run_once_sync(now_ts=t0)
    assert summary.completed_autonomous_runs == 1

    with OrmSession(engine) as session:
        r = session.get(AutonomousRun, "run-sync-fn")
        assert r is not None and r.status == "awaiting_milestone"
    engine.dispose()


def test_worker_stop_requested_prevents_claiming_new_runs(tmp_path: Path) -> None:
    engine = _make_memory_db_engine(tmp_path)
    t0 = datetime(2026, 12, 1, 10, 0, 0, tzinfo=timezone.utc)
    with OrmSession(engine) as session:
        user, _, proj = _seed_team_and_project(session, now_ts=t0)
        session.add(
            AutonomousRun(
                id="run-unclaimed-stop",
                project_id=proj.id,
                created_by=user.id,
                idempotency_key="idem-stop",
                status="running",
                lease_mode="pi_autonomous",
                dataset_mode="inline_dataset",
                goal="停机信号后禁止抢占新任务",
                geography="",
                budget_cap=10,
                used_calls=0,
                dataset_ref="",
                dataset_sha256="b" * 64,
                checkpoint_json={"queuedForWorker": True},
                epistemic_graph_json={},
                revision=0,
                created_at=t0,
                updated_at=t0,
            )
        )
        session.commit()

    worker = DurableWorkerLoop(engine, worker_id="w-stopped", clock=lambda: t0)
    worker.request_stop()
    assert worker.stop_requested is True
    summary = worker.run_once_sync(now_ts=t0)
    assert summary.claimed_autonomous_runs == 0
    engine.dispose()


def test_worker_install_signal_handlers_returns_bound_signals_safely(tmp_path: Path) -> None:
    engine = _make_memory_db_engine(tmp_path)
    worker = DurableWorkerLoop(engine, worker_id="w-signals")
    installed = worker.install_signal_handlers()
    assert isinstance(installed, list)
    assert len(installed) >= 1
    engine.dispose()


def test_ci_be_83_self_inventory_confirms_at_least_45_test_functions_and_no_only() -> None:
    src = SELF_TEST_PATH.read_text(encoding="utf-8")
    tree = ast.parse(src)
    test_fns = [
        node.name
        for node in tree.body
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name.startswith("test_")
    ]
    assert len(test_fns) >= 45, f"Expected >= 45 top-level test_* functions, got {len(test_fns)}"
    only_marker = "@pytest.mark." + "only"
    assert only_marker not in src
