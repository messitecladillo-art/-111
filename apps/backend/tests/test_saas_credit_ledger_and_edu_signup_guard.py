"""CI-BE-81: Permanent SaaS Productization guard for Team Credit Wallets, Voucher Redemption, Atomic Reserve/Settle/Refund, Multi-LoRA Managed Status & .edu.cn Campus Self-Signup.

Covers Wave 46 (`#1018` §1):
1. Layer architecture (`test_architecture.py`), pure LF, zero forbidden brackets, zero host paths, and pure-Chinese ApiError hygiene across all 9 owned files.
2. `is_edu_cn_email` / `is_admitted_account`, public `GET /api/auth/admission-policy`, `.edu.cn` passwordless OTP self-signup when `allow_edu_cn_self_signup=True`, default `False` compatibility, and non-`.edu.cn` blocking.
3. Team `'advisor'` (faculty advisor) membership lifecycle and 5-role (`owner`/`editor`/`advisor`/`viewer`/`outsider`) RBAC across team credit endpoints.
4. Lazy `TeamCreditWallet` initialization, HMAC-hashed `CreditRedeemCode` issuance (`issue_redeem_code`), NFKC normalization, monotonic plan-tier upgrades, campus batch voucher anti-double-dip, and idempotent redemption.
5. Atomic `reserve` / `settle` / `refund` / admin `grant` `CreditLedgerEntry` transitions, overage handling, double-settlement prevention, and non-negative balance invariants.
6. `GET /api/services/managed-status` single-GPU Multi-LoRA + cloud fallback dual-active status modes with zero API secret leakage and CSRF/auth enforcement.
"""
from __future__ import annotations

import ast
from datetime import timedelta, timezone
from pathlib import Path
import re
import secrets
import sqlite3
from typing import Any

from fastapi.testclient import TestClient
import pytest
import sqlalchemy as sa
from sqlalchemy import create_engine, event, select
from sqlalchemy.dialects.sqlite.base import DATETIME as SqDateTime
from sqlalchemy.orm import Session as DBSession

from application.providers import FixtureProvider
from application.services.quotas import (
    PLAN_TIER_LABELS,
    VALID_LEDGER_KINDS,
    VALID_PLAN_TIERS,
    generate_redeem_code,
    issue_redeem_code,
    normalize_redeem_code,
    redeem_code_hash,
)
from evix_api.app import create_app
from infrastructure.database.models import (
    Base,
    CreditLedgerEntry,
    CreditRedeemCode,
    TeamCreditWallet,
    now,
)
from infrastructure.settings import Settings, is_admitted_account, is_edu_cn_email

REPO_ROOT = Path(__file__).resolve().parents[3]
BACKEND_DIR = REPO_ROOT / "apps" / "backend"
BACKEND_SRC = BACKEND_DIR / "src"
THIS_TEST_FILE = Path(__file__).resolve()

WAVE46_OWNED_FILES: tuple[Path, ...] = (
    BACKEND_SRC / "application" / "services" / "quotas.py",
    BACKEND_SRC / "evix_api" / "dependencies.py",
    BACKEND_SRC / "application" / "services" / "auth.py",
    BACKEND_SRC / "evix_api" / "routes" / "auth.py",
    BACKEND_SRC / "application" / "services" / "teams.py",
    BACKEND_SRC / "evix_api" / "routes" / "teams.py",
    BACKEND_SRC / "application" / "services" / "model_services.py",
    BACKEND_SRC / "evix_api" / "routes" / "model_services.py",
    THIS_TEST_FILE,
)

ORIGIN = "http://localhost:3180"
FORBIDDEN_BRACKETS_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
CJK_RE = re.compile(r"[\u4e00-\u9fff]")


class _AwareSqDateTime(SqDateTime):
    """Ensure SQLite returns UTC-aware `datetime` values matching PostgreSQL `TIMESTAMPTZ`."""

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
    def cursor(self, *args: Any, **kwargs: Any):
        kwargs.setdefault("factory", _PgCompatCursor)
        return super().cursor(*args, **kwargs)


def _make_sqlite_engine(db_path: Path):
    db_path.parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(
        f"sqlite:///{db_path.as_posix()}",
        connect_args={
            "check_same_thread": False,
            "timeout": 15.0,
            "factory": _PgCompatConnection,
        },
    )
    engine.dialect.colspecs = {**engine.dialect.colspecs, sa.DateTime: _AwareSqDateTime}

    @event.listens_for(engine, "connect")
    def _on_connect(dbapi_conn: Any, _rec: Any) -> None:
        dbapi_conn.create_function("set_config", 3, lambda _k, val, _local: val)
        dbapi_conn.create_function("pg_advisory_xact_lock", 1, lambda _lock_id: 1)

    Base.metadata.create_all(engine)
    return engine


def _make_settings(tmp_path: Path, **overrides: Any) -> Settings:
    payload: dict[str, Any] = {
        "mode": "local_test",
        "database_url": "postgresql+psycopg://unused:synthetic@127.0.0.1:55432/evix_p0_test",
        "allowed_origins": [ORIGIN],
        "invited_emails": ["admin@example.test", "teammate@example.test"],
        "auth_secret": secrets.token_hex(32),
        "keyring": {"v1": secrets.token_hex(32)},
        "mail_mode": "fixture",
        "provider_mode": "fixture",
        "mailbox_dir": tmp_path / "mailbox",
        "sav_temp_dir": tmp_path / "sav",
        "preflight_temp_dir": tmp_path / "preflight",
        "object_store_dir": tmp_path / "objstore",
    }
    payload.update(overrides)
    return Settings(**payload)


def _build_saas_harness(tmp_path: Path, **setting_overrides: Any):
    cfg = _make_settings(tmp_path, **setting_overrides)
    engine = _make_sqlite_engine(tmp_path / f"saas_{secrets.token_hex(4)}.sqlite3")
    deliveries: dict[str, tuple[str, str]] = {}

    async def _mailer(challenge_id: str, email: str, code: str) -> None:
        deliveries[challenge_id] = (email, code)

    app = create_app(cfg, mail=_mailer, provider=FixtureProvider(), engine=engine)
    clients: list[TestClient] = []

    def login(email: str = "admin@example.test", invite_code: str | None = None) -> tuple[TestClient, dict[str, Any]]:
        client = TestClient(app)
        body: dict[str, Any] = {"email": email}
        if invite_code is not None:
            body["inviteCode"] = invite_code
        r_code = client.post("/api/auth/code", headers={"origin": ORIGIN}, json=body)
        assert r_code.status_code == 202, r_code.text
        cid = r_code.json()["challengeId"]
        assert cid in deliveries, f"Expected OTP delivery for {email}, but challenge {cid} was not mailed"
        r_ver = client.post(
            "/api/auth/verify",
            headers={"origin": ORIGIN},
            json={"challengeId": cid, "code": deliveries[cid][1]},
        )
        assert r_ver.status_code == 200, r_ver.text
        data = r_ver.json()
        client.headers.update({"origin": ORIGIN, "x-csrf-token": data["csrfToken"]})
        clients.append(client)
        return client, data

    def cleanup() -> None:
        for c in clients:
            c.close()
        engine.dispose()

    return cfg, engine, app, login, deliveries, cleanup


# ==============================================================================
# Suite 1: Architecture, Pure LF & Hygiene Across All 9 Owned Files (`10` cases)
# ==============================================================================


@pytest.mark.parametrize(
    "owned_path",
    WAVE46_OWNED_FILES,
    ids=[f"hygiene_{p.parent.name}_{p.name}" for p in WAVE46_OWNED_FILES],
)
def test_wave46_owned_files_pure_lf_no_bom_zero_forbidden_brackets_and_host_paths(owned_path: Path) -> None:
    assert owned_path.is_file(), f"Missing owned file: {owned_path}"
    raw = owned_path.read_bytes()
    assert not raw.startswith(b"\xef\xbb\xbf"), f"UTF-8 BOM forbidden in {owned_path}"
    assert b"\r\n" not in raw, f"CRLF forbidden in {owned_path}"
    src = raw.decode("utf-8")
    assert FORBIDDEN_BRACKETS_RE.search(src) is None, f"Forbidden brackets in {owned_path}"
    assert re.search(rf"c:\\us{'ers'}\\|/ho{'me'}/user", src, re.IGNORECASE) is None, f"Host path in {owned_path}"


def test_quotas_service_strictly_obeys_clean_layer_architecture() -> None:
    quotas_path = BACKEND_SRC / "application" / "services" / "quotas.py"
    tree = ast.parse(quotas_path.read_text(encoding="utf-8"), filename=str(quotas_path))
    forbidden_roots = {"evix_api", "fastapi", "starlette"}
    imported: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                imported.add(alias.name.split(".")[0])
        elif isinstance(node, ast.ImportFrom) and node.module:
            imported.add(node.module.split(".")[0])
    assert not (imported & forbidden_roots), f"Layer violation in quotas.py: {imported & forbidden_roots}"
    assert VALID_PLAN_TIERS == ("campus_trial", "season_pass", "pro_byok")
    assert VALID_LEDGER_KINDS == ("grant", "redeem", "reserve", "settle", "refund")
    assert set(PLAN_TIER_LABELS) == set(VALID_PLAN_TIERS)


# ==============================================================================
# Suite 2: `.edu.cn` Admission Policy & Self-Signup Lifecycle (`14` cases)
# ==============================================================================


@pytest.mark.parametrize(
    ("candidate_email", "expected_is_edu_cn"),
    [
        ("student@pku.edu.cn", True),
        ("Team.Lead_2026@ZJU.EDU.CN", True),
        ("advisor@fudan.edu.cn", True),
        ("stat@ruc.edu.cn", True),
        ("root@edu.cn", True),
        ("spoof@notedu.cn", False),
        ("phish@edu.cn.attacker.example", False),
        ("student@gmail.com", False),
        ("edu.cn@163.com", False),
        ("not-an-email-at-all", False),
    ],
)
def test_is_edu_cn_email_and_is_admitted_account_boundary_matrix(
    tmp_path: Path,
    candidate_email: str,
    expected_is_edu_cn: bool,
) -> None:
    assert is_edu_cn_email(candidate_email) is expected_is_edu_cn
    cfg_closed = _make_settings(tmp_path, allow_edu_cn_self_signup=False)
    cfg_open = _make_settings(tmp_path, allow_edu_cn_self_signup=True)
    norm = candidate_email.strip().lower()
    assert is_admitted_account(cfg_closed, norm, None) is False
    assert is_admitted_account(cfg_closed, norm, "inv-123") is True
    assert is_admitted_account(cfg_open, norm, None) is expected_is_edu_cn


def test_public_admission_policy_endpoint_reflects_edu_signup_and_trial_credits(tmp_path: Path) -> None:
    _, _, app_closed, _, _, cleanup_closed = _build_saas_harness(
        tmp_path / "closed",
        allow_edu_cn_self_signup=False,
        default_team_trial_credits=200,
    )
    try:
        with TestClient(app_closed) as anon:
            res = anon.get("/api/auth/admission-policy")
            assert res.status_code == 200
            assert res.headers.get("cache-control") == "no-store"
            body = res.json()
            assert body["allowEduCnSelfSignup"] is False
            assert body["defaultTrialCredits"] == 200
            assert body["eduDomainSuffix"] == ".edu.cn"
            assert body["authenticated"] is False
    finally:
        cleanup_closed()

    _, _, app_open, login_open, _, cleanup_open = _build_saas_harness(
        tmp_path / "open",
        allow_edu_cn_self_signup=True,
        default_team_trial_credits=350,
    )
    try:
        authed_client, _ = login_open("admin@example.test")
        res_open = authed_client.get("/api/auth/admission-policy")
        assert res_open.status_code == 200
        data_open = res_open.json()
        assert data_open["allowEduCnSelfSignup"] is True
        assert data_open["defaultTrialCredits"] == 350
        assert data_open["authenticated"] is True
    finally:
        cleanup_open()


def test_edu_cn_blocked_when_self_signup_disabled_default(tmp_path: Path) -> None:
    _, _, app, _, deliveries, cleanup = _build_saas_harness(tmp_path, allow_edu_cn_self_signup=False)
    try:
        with TestClient(app) as client:
            r = client.post("/api/auth/code", headers={"origin": ORIGIN}, json={"email": "captain@zju.edu.cn"})
            # Uniform anti-enumeration 202 response, zero OTP mail dispatched
            assert r.status_code == 202
            cid = r.json()["challengeId"]
            assert cid not in deliveries
    finally:
        cleanup()


def test_edu_cn_self_signup_end_to_end_creates_team_and_wallet_when_enabled(tmp_path: Path) -> None:
    _, _, _, login, _, cleanup = _build_saas_harness(
        tmp_path,
        allow_edu_cn_self_signup=True,
        default_team_trial_credits=260,
    )
    try:
        edu_client, session_data = login("captain@zju.edu.cn")
        assert session_data["authenticated"] is True
        assert session_data["user"]["email"] == "captain@zju.edu.cn"

        sess_check = edu_client.get("/api/session")
        assert sess_check.status_code == 200 and sess_check.json()["authenticated"] is True

        teams_res = edu_client.get("/api/teams")
        assert teams_res.status_code == 200
        teams = teams_res.json()["teams"]
        assert len(teams) == 1 and teams[0]["role"] == "owner"

        team_id = teams[0]["id"]
        cred_res = edu_client.get(f"/api/teams/{team_id}/credits")
        assert cred_res.status_code == 200
        cred = cred_res.json()
        assert cred["planTier"] == "campus_trial"
        assert cred["balanceCredits"] == 260
        assert cred["reservedCredits"] == 0
        assert cred["wallet"]["balanceCredits"] == 260
    finally:
        cleanup()


def test_non_edu_external_email_still_requires_invite_when_edu_signup_enabled(tmp_path: Path) -> None:
    _, _, app, login, deliveries, cleanup = _build_saas_harness(tmp_path, allow_edu_cn_self_signup=True)
    try:
        with TestClient(app) as anon:
            r = anon.post("/api/auth/code", headers={"origin": ORIGIN}, json={"email": "visitor@gmail.com"})
            assert r.status_code == 202
            assert r.json()["challengeId"] not in deliveries

        # With a valid operator-issued invite code, visitor@gmail.com CAN still register
        admin_client, _ = login("admin@example.test")
        inv_res = admin_client.post("/api/invites", json={"label": "校外合作专家", "maxUses": 1, "days": 7})
        assert inv_res.status_code == 201
        inv_code = inv_res.json()["code"]

        guest_client, guest_sess = login("visitor_invited@gmail.com", invite_code=inv_code)
        assert guest_sess["authenticated"] is True
        assert guest_client.get("/api/teams").status_code == 200
    finally:
        cleanup()


# ==============================================================================
# Suite 3: Team `'advisor'` Role & Multi-Role Credit RBAC (`10` cases)
# ==============================================================================


def test_team_owner_can_add_faculty_advisor_and_list_presence(tmp_path: Path) -> None:
    _, _, _, login, _, cleanup = _build_saas_harness(tmp_path, allow_edu_cn_self_signup=True)
    try:
        owner_client, _ = login("student_lead@pku.edu.cn")
        advisor_client, advisor_sess = login("prof_wang@pku.edu.cn")
        team_id = owner_client.get("/api/teams").json()["teams"][0]["id"]

        add_res = owner_client.post(
            f"/api/teams/{team_id}/members",
            json={"email": "prof_wang@pku.edu.cn", "role": "advisor"},
        )
        assert add_res.status_code == 201, add_res.text
        assert add_res.json()["role"] == "advisor"

        members = owner_client.get(f"/api/teams/{team_id}/members").json()["members"]
        by_email = {m["email"]: m["role"] for m in members}
        assert by_email["prof_wang@pku.edu.cn"] == "advisor"

        # Advisor sees the shared team in `/api/teams` with role == 'advisor' and can post presence
        adv_teams = advisor_client.get("/api/teams").json()["teams"]
        assert any(t["id"] == team_id and t["role"] == "advisor" for t in adv_teams)
        hb = advisor_client.post(
            f"/api/teams/{team_id}/presence",
            json={"status": "online", "note": "审阅第四章回归结果"},
        )
        assert hb.status_code == 200
        assert advisor_sess["user"]["email"] == "prof_wang@pku.edu.cn"
    finally:
        cleanup()


@pytest.mark.parametrize(
    ("member_role", "expect_read_status", "expect_write_status"),
    [
        ("owner", 200, 200),
        ("editor", 200, 200),
        ("advisor", 200, 403),
        ("viewer", 200, 403),
        ("outsider", 404, 404),
    ],
)
def test_five_role_rbac_matrix_across_team_credits_read_redeem_and_ledger(
    tmp_path: Path,
    member_role: str,
    expect_read_status: int,
    expect_write_status: int,
) -> None:
    cfg, engine, _, login, _, cleanup = _build_saas_harness(tmp_path, allow_edu_cn_self_signup=True)
    try:
        owner_client, _ = login("owner@zju.edu.cn")
        team_id = owner_client.get("/api/teams").json()["teams"][0]["id"]

        with DBSession(engine) as db:
            voucher = issue_redeem_code(db, cfg, label="RBAC测试券", credits_amount=500, max_uses=5)

        if member_role == "owner":
            actor = owner_client
        elif member_role == "outsider":
            actor, _ = login("outsider@fudan.edu.cn")
        else:
            actor_email = f"{member_role}@zju.edu.cn"
            actor, _ = login(actor_email)
            r_add = owner_client.post(
                f"/api/teams/{team_id}/members",
                json={"email": actor_email, "role": member_role},
            )
            assert r_add.status_code == 201

        r_get = actor.get(f"/api/teams/{team_id}/credits")
        assert r_get.status_code == expect_read_status

        r_redeem = actor.post(
            f"/api/teams/{team_id}/credits/redeem",
            json={"code": voucher["code"], "idempotencyKey": f"idem-redeem-{member_role}"},
        )
        assert r_redeem.status_code == expect_write_status
        if expect_write_status >= 400:
            assert CJK_RE.search(r_redeem.json()["error"]["message"])

        r_ledger = actor.post(
            f"/api/teams/{team_id}/credits/ledger",
            json={"kind": "reserve", "amount": 20, "idempotencyKey": f"idem-res-{member_role}"},
        )
        assert r_ledger.status_code == expect_write_status
    finally:
        cleanup()


@pytest.mark.parametrize("bad_role", ["owner", "superadmin", "root", ""])
def test_add_member_blocks_owner_escalation_and_unknown_roles(tmp_path: Path, bad_role: str) -> None:
    _, _, _, login, _, cleanup = _build_saas_harness(tmp_path, allow_edu_cn_self_signup=True)
    try:
        owner_client, _ = login("lead@ruc.edu.cn")
        login("peer@ruc.edu.cn")
        team_id = owner_client.get("/api/teams").json()["teams"][0]["id"]
        res = owner_client.post(
            f"/api/teams/{team_id}/members",
            json={"email": "peer@ruc.edu.cn", "role": bad_role},
        )
        assert res.status_code == 422
    finally:
        cleanup()


# ==============================================================================
# Suite 4: Voucher Issuance, Normalization, Plan Upgrades & Redemption (`10` cases)
# ==============================================================================


def test_redeem_code_hashed_at_rest_and_nfkc_prefix_normalized() -> None:
    code = generate_redeem_code()
    assert len(code) == 14 and code.count("-") == 2
    norm = normalize_redeem_code(f"  evix-{code.lower().replace('-', '－')}  ")
    assert norm == code.replace("-", "")
    assert normalize_redeem_code("bad!code") is None
    assert normalize_redeem_code("0000-1111-OOOO") is None  # Confusable 0/1/O rejected


def test_zero_trial_credits_setting_initializes_zero_balance_wallet(tmp_path: Path) -> None:
    _, _, _, login, _, cleanup = _build_saas_harness(tmp_path, default_team_trial_credits=0)
    try:
        client, _ = login("admin@example.test")
        team_id = client.get("/api/teams").json()["teams"][0]["id"]
        cred = client.get(f"/api/teams/{team_id}/credits").json()
        assert cred["balanceCredits"] == 0
        assert cred["recentEntries"] == []
    finally:
        cleanup()


def test_voucher_redemption_monotonic_tier_upgrade_and_idempotent_replay(tmp_path: Path) -> None:
    cfg, engine, _, login, _, cleanup = _build_saas_harness(tmp_path, default_team_trial_credits=200)
    try:
        client, _ = login("admin@example.test")
        team_id = client.get("/api/teams").json()["teams"][0]["id"]

        with DBSession(engine) as db:
            v_pro = issue_redeem_code(db, cfg, label="旗舰自配卡", credits_amount=1500, plan_tier="pro_byok")
            v_season = issue_redeem_code(db, cfg, label="补充算力包", credits_amount=400, plan_tier="season_pass")
            stored_row = db.get(CreditRedeemCode, v_pro["id"])
            assert stored_row is not None
            assert v_pro["code"] not in stored_row.code_hash
            assert stored_row.code_hash == redeem_code_hash(cfg, normalize_redeem_code(v_pro["code"]) or "")

        # Redeem `pro_byok` voucher -> balance 200 + 1500 = 1700, tier -> pro_byok
        r1 = client.post(
            f"/api/teams/{team_id}/credits/redeem",
            json={"code": f"evix-{v_pro['code'].lower()}", "idempotencyKey": "redeem-pro-1"},
        )
        assert r1.status_code == 200, r1.text
        b1 = r1.json()
        assert b1["balanceCredits"] == 1700
        assert b1["planTier"] == "pro_byok"
        assert b1["idempotentReplay"] is False

        # Replay exact same `idempotencyKey` -> zero double-credit!
        r1_replay = client.post(
            f"/api/teams/{team_id}/credits/redeem",
            json={"code": v_pro["code"], "idempotencyKey": "redeem-pro-1"},
        )
        assert r1_replay.status_code == 200
        assert r1_replay.json()["balanceCredits"] == 1700
        assert r1_replay.json()["idempotentReplay"] is True

        # Reusing `redeem-pro-1` for `reserve` -> 409 idempotency_conflict
        r_conflict = client.post(
            f"/api/teams/{team_id}/credits/ledger",
            json={"kind": "reserve", "amount": 50, "idempotencyKey": "redeem-pro-1"},
        )
        assert r_conflict.status_code == 409
        assert r_conflict.json()["error"]["code"] == "idempotency_conflict"

        # Redeem lower-tier `season_pass` top-up -> adds +400 (= 2100) WITHOUT downgrading `pro_byok`!
        r2 = client.post(
            f"/api/teams/{team_id}/credits/redeem",
            json={"code": v_season["code"], "idempotencyKey": "redeem-topup-2"},
        )
        assert r2.status_code == 200
        assert r2.json()["balanceCredits"] == 2100
        assert r2.json()["planTier"] == "pro_byok"
    finally:
        cleanup()


@pytest.mark.parametrize(
    ("bad_voucher_mode", "expected_status", "expected_code"),
    [
        ("malformed_symbols", 422, "invalid_redeem_code"),
        ("blank_code", 422, "invalid_redeem_code"),
        ("unknown_code", 404, "redeem_code_unavailable"),
        ("expired_voucher", 404, "redeem_code_unavailable"),
        ("revoked_voucher", 404, "redeem_code_unavailable"),
        ("exhausted_single_use", 404, "redeem_code_unavailable"),
        ("same_team_batch_double_dip", 409, "redeem_code_already_used"),
    ],
)
def test_voucher_redemption_rejects_invalid_expired_revoked_exhausted_and_double_dip(
    tmp_path: Path,
    bad_voucher_mode: str,
    expected_status: int,
    expected_code: str,
) -> None:
    cfg, engine, _, login, _, cleanup = _build_saas_harness(tmp_path, allow_edu_cn_self_signup=True)
    try:
        team_a, _ = login("team_a@pku.edu.cn")
        team_b, _ = login("team_b@fudan.edu.cn")
        tid_a = team_a.get("/api/teams").json()["teams"][0]["id"]
        tid_b = team_b.get("/api/teams").json()["teams"][0]["id"]

        if bad_voucher_mode == "malformed_symbols":
            code_to_send = "INVALID-0000-!!!!"
        elif bad_voucher_mode == "blank_code":
            code_to_send = "   "
        elif bad_voucher_mode == "unknown_code":
            code_to_send = generate_redeem_code()
        else:
            with DBSession(engine) as db:
                v = issue_redeem_code(
                    db,
                    cfg,
                    label="边界核销测试码",
                    credits_amount=300,
                    max_uses=3 if bad_voucher_mode == "same_team_batch_double_dip" else 1,
                )
                row = db.get(CreditRedeemCode, v["id"])
                assert row is not None
                if bad_voucher_mode == "expired_voucher":
                    row.expires_at = now() - timedelta(minutes=5)
                elif bad_voucher_mode == "revoked_voucher":
                    row.revoked_at = now()
                db.commit()
            code_to_send = v["code"]

            if bad_voucher_mode == "exhausted_single_use":
                ok_b = team_b.post(
                    f"/api/teams/{tid_b}/credits/redeem",
                    json={"code": code_to_send, "idempotencyKey": "b-claim-1"},
                )
                assert ok_b.status_code == 200
            elif bad_voucher_mode == "same_team_batch_double_dip":
                # Team A claims once (200), Team B claims once (200), Team A tries 2nd time with new key (409!)
                assert team_a.post(
                    f"/api/teams/{tid_a}/credits/redeem",
                    json={"code": code_to_send, "idempotencyKey": "a-claim-1"},
                ).status_code == 200
                assert team_b.post(
                    f"/api/teams/{tid_b}/credits/redeem",
                    json={"code": code_to_send, "idempotencyKey": "b-claim-batch"},
                ).status_code == 200

        res = team_a.post(
            f"/api/teams/{tid_a}/credits/redeem",
            json={"code": code_to_send, "idempotencyKey": f"attempt-{bad_voucher_mode}"},
        )
        assert res.status_code == expected_status, res.text
        assert res.json()["error"]["code"] == expected_code
    finally:
        cleanup()


# ==============================================================================
# Suite 5: Atomic `reserve` / `settle` / `refund` / `grant` Ledger (`10` cases)
# ==============================================================================


def test_reserve_settle_partial_refund_and_idempotency_lifecycle(tmp_path: Path) -> None:
    _, _, _, login, _, cleanup = _build_saas_harness(tmp_path, default_team_trial_credits=200)
    try:
        client, _ = login("admin@example.test")
        team_id = client.get("/api/teams").json()["teams"][0]["id"]

        # 1. Reserve 80 credits -> balance=120, reserved=80
        r_res = client.post(
            f"/api/teams/{team_id}/credits/ledger",
            json={
                "kind": "reserve",
                "amount": 80,
                "idempotencyKey": "run-001-reserve",
                "modelId": "evix-core-14b",
                "note": "全文起草预扣",
            },
        )
        assert r_res.status_code == 200, r_res.text
        assert r_res.json()["balanceCredits"] == 120
        assert r_res.json()["reservedCredits"] == 80

        # Replay reserve -> idempotent, still 120 / 80
        r_res_dup = client.post(
            f"/api/teams/{team_id}/credits/ledger",
            json={"kind": "reserve", "amount": 80, "idempotencyKey": "run-001-reserve"},
        )
        assert r_res_dup.status_code == 200
        assert r_res_dup.json()["idempotentReplay"] is True
        assert r_res_dup.json()["balanceCredits"] == 120
        assert r_res_dup.json()["reservedCredits"] == 80

        # 2. Settle actual usage = 55 (< 80 reserved) -> refunds +25 -> balance=145, reserved=0
        r_settle = client.post(
            f"/api/teams/{team_id}/credits/ledger",
            json={
                "kind": "settle",
                "amount": 55,
                "reservationKey": "run-001-reserve",
                "idempotencyKey": "run-001-settle",
                "promptTokens": 4200,
                "completionTokens": 1850,
                "modelId": "evix-core-14b",
            },
        )
        assert r_settle.status_code == 200, r_settle.text
        s_body = r_settle.json()
        assert s_body["balanceCredits"] == 145
        assert s_body["reservedCredits"] == 0
        assert s_body["entry"]["deltaCredits"] == 25
        assert s_body["entry"]["promptTokens"] == 4200
        assert s_body["entry"]["completionTokens"] == 1850

        # 3. Attempting a second settle or refund on already closed `run-001-reserve` -> 409
        r_double = client.post(
            f"/api/teams/{team_id}/credits/ledger",
            json={
                "kind": "refund",
                "amount": 80,
                "reservationKey": "run-001-reserve",
                "idempotencyKey": "run-001-late-refund",
            },
        )
        assert r_double.status_code == 409
        assert r_double.json()["error"]["code"] == "reservation_already_closed"
    finally:
        cleanup()


def test_reserve_full_refund_on_provider_abort_restores_exact_balance(tmp_path: Path) -> None:
    _, _, _, login, _, cleanup = _build_saas_harness(tmp_path, default_team_trial_credits=150)
    try:
        client, _ = login("admin@example.test")
        team_id = client.get("/api/teams").json()["teams"][0]["id"]

        r_res = client.post(
            f"/api/teams/{team_id}/credits/ledger",
            json={"kind": "reserve", "amount": 90, "idempotencyKey": "silicon-res-1"},
        )
        assert r_res.status_code == 200
        assert r_res.json()["balanceCredits"] == 60 and r_res.json()["reservedCredits"] == 90

        r_ref = client.post(
            f"/api/teams/{team_id}/credits/ledger",
            json={
                "kind": "refund",
                "amount": 90,
                "reservationKey": "silicon-res-1",
                "idempotencyKey": "silicon-refund-1",
                "note": "上游推理超时全额退回",
            },
        )
        assert r_ref.status_code == 200
        assert r_ref.json()["balanceCredits"] == 150
        assert r_ref.json()["reservedCredits"] == 0
    finally:
        cleanup()


def test_settle_overage_deducts_extra_when_solvent_and_blocks_when_insolvent(tmp_path: Path) -> None:
    _, _, _, login, _, cleanup = _build_saas_harness(tmp_path, default_team_trial_credits=100)
    try:
        client, _ = login("admin@example.test")
        team_id = client.get("/api/teams").json()["teams"][0]["id"]

        # Reserve 60 -> balance=40, reserved=60
        assert client.post(
            f"/api/teams/{team_id}/credits/ledger",
            json={"kind": "reserve", "amount": 60, "idempotencyKey": "ov-res-1"},
        ).status_code == 200

        # Overage settle of 120 (> 60 + 40 = 100 total) -> 409 insufficient_credits, state preserved!
        r_too_much = client.post(
            f"/api/teams/{team_id}/credits/ledger",
            json={
                "kind": "settle",
                "amount": 120,
                "reservationKey": "ov-res-1",
                "idempotencyKey": "ov-settle-fail",
            },
        )
        assert r_too_much.status_code == 409
        assert r_too_much.json()["error"]["code"] == "insufficient_credits"

        # Overage settle of 75 (<= 100 total) -> deducts 15 overage -> balance=25, reserved=0
        r_ok = client.post(
            f"/api/teams/{team_id}/credits/ledger",
            json={
                "kind": "settle",
                "amount": 75,
                "reservationKey": "ov-res-1",
                "idempotencyKey": "ov-settle-ok",
            },
        )
        assert r_ok.status_code == 200
        assert r_ok.json()["balanceCredits"] == 25
        assert r_ok.json()["reservedCredits"] == 0
        assert r_ok.json()["entry"]["deltaCredits"] == -15
    finally:
        cleanup()


@pytest.mark.parametrize(
    ("ledger_err_case", "payload", "expected_status", "expected_err_code"),
    [
        (
            "over_reserve_beyond_balance",
            {"kind": "reserve", "amount": 500, "idempotencyKey": "err-1"},
            409,
            "insufficient_credits",
        ),
        (
            "unknown_ledger_kind",
            {"kind": "steal", "amount": 10, "idempotencyKey": "err-2"},
            422,
            "invalid_ledger_kind",
        ),
        (
            "settle_missing_reservation_key",
            {"kind": "settle", "amount": 10, "reservationKey": "ghost-res", "idempotencyKey": "err-3"},
            404,
            "reservation_not_found",
        ),
        (
            "refund_without_any_reserved_balance",
            {"kind": "refund", "amount": 10, "idempotencyKey": "err-4"},
            409,
            "invalid_reservation_state",
        ),
        (
            "invalid_idempotency_key_whitespace",
            {"kind": "reserve", "amount": 10, "idempotencyKey": "bad key with spaces"},
            422,
            "invalid_input",
        ),
    ],
)
def test_ledger_error_boundaries_preserve_wallet_invariants(
    tmp_path: Path,
    ledger_err_case: str,
    payload: dict[str, Any],
    expected_status: int,
    expected_err_code: str,
) -> None:
    assert ledger_err_case
    _, _, _, login, _, cleanup = _build_saas_harness(tmp_path, default_team_trial_credits=100)
    try:
        client, _ = login("admin@example.test")
        team_id = client.get("/api/teams").json()["teams"][0]["id"]
        res = client.post(f"/api/teams/{team_id}/credits/ledger", json=payload)
        assert res.status_code == expected_status, res.text
        assert res.json()["error"]["code"] == expected_err_code
        snap = client.get(f"/api/teams/{team_id}/credits").json()
        assert snap["balanceCredits"] == 100 and snap["reservedCredits"] == 0
    finally:
        cleanup()


def test_direct_grant_allowed_for_operator_admin_and_blocked_for_edu_user(tmp_path: Path) -> None:
    _, engine, _, login, _, cleanup = _build_saas_harness(tmp_path, allow_edu_cn_self_signup=True)
    try:
        edu_client, _ = login("captain@fudan.edu.cn")
        edu_tid = edu_client.get("/api/teams").json()["teams"][0]["id"]
        r_denied = edu_client.post(
            f"/api/teams/{edu_tid}/credits/ledger",
            json={"kind": "grant", "amount": 500, "idempotencyKey": "self-grant-blocked"},
        )
        assert r_denied.status_code == 403

        admin_client, _ = login("admin@example.test")
        admin_tid = admin_client.get("/api/teams").json()["teams"][0]["id"]
        r_ok = admin_client.post(
            f"/api/teams/{admin_tid}/credits/ledger",
            json={"kind": "grant", "amount": 300, "idempotencyKey": "admin-grant-ok", "note": "校赛专项扶持额度"},
        )
        assert r_ok.status_code == 200
        assert r_ok.json()["balanceCredits"] == 500

        with DBSession(engine) as db:
            w = db.get(TeamCreditWallet, admin_tid)
            assert w is not None and w.balance_credits == 500
            entries = db.execute(select(CreditLedgerEntry).where(CreditLedgerEntry.team_id == admin_tid)).scalars().all()
            assert len(entries) == 2
    finally:
        cleanup()


# ==============================================================================
# Suite 6: `GET /api/services/managed-status` Dual-Active & Secret Safety (`6` cases)
# ==============================================================================


@pytest.mark.parametrize(
    ("mode_case", "vllm_url", "vllm_key", "fb_provider", "fb_key", "expected_mode", "expected_dual"),
    [
        ("user_service_only_default", "", "", "", "", "user_service_only", False),
        (
            "managed_vllm_single_gpu_lora",
            "https://vllm-lora.evix.example/v1",
            "sk-vllm-super-secret-998877",
            "",
            "",
            "managed_vllm",
            False,
        ),
        (
            "cloud_fallback_only",
            "",
            "",
            "deepseek",
            "sk-deepseek-fallback-secret-112233",
            "cloud_fallback",
            False,
        ),
        (
            "dual_active_vllm_plus_cloud_fallback",
            "https://vllm-lora.evix.example/v1",
            "sk-vllm-super-secret-998877",
            "qwen",
            "sk-qwen-fallback-secret-445566",
            "dual_active",
            True,
        ),
    ],
)
def test_managed_compute_status_modes_and_zero_secret_leakage(
    tmp_path: Path,
    mode_case: str,
    vllm_url: str,
    vllm_key: str,
    fb_provider: str,
    fb_key: str,
    expected_mode: str,
    expected_dual: bool,
) -> None:
    assert mode_case
    _, _, _, login, _, cleanup = _build_saas_harness(
        tmp_path,
        managed_vllm_base_url=vllm_url,
        managed_vllm_api_key=vllm_key,
        managed_fallback_provider=fb_provider,
        managed_fallback_api_key=fb_key,
    )
    try:
        client, _ = login("admin@example.test")
        res = client.get("/api/services/managed-status")
        assert res.status_code == 200, res.text
        raw_text = res.text
        if vllm_key:
            assert vllm_key not in raw_text, "Managed vLLM API key leaked in /api/services/managed-status!"
        if fb_key:
            assert fb_key not in raw_text, "Managed fallback API key leaked in /api/services/managed-status!"

        data = res.json()
        assert data["schema"] == "ManagedComputeStatus/v1"
        assert data["activeMode"] == expected_mode
        assert data["dualActiveReady"] is expected_dual
        assert data["maxLoraAdapters"] == 5
        assert CJK_RE.search(data["modeLabel"])
        assert FORBIDDEN_BRACKETS_RE.search(data["modeLabel"]) is None
        assert len(data["availablePresets"]) >= 5
        assert "evix-core-14b-flagship" in data["availablePresets"]
        assert "evix-critic-v2-14b-grpo" in data["availablePresets"]
    finally:
        cleanup()


def test_managed_status_requires_authentication_and_credit_writes_enforce_csrf(tmp_path: Path) -> None:
    _, _, app, login, _, cleanup = _build_saas_harness(tmp_path)
    try:
        with TestClient(app) as anon:
            r_unauth = anon.get("/api/services/managed-status")
            assert r_unauth.status_code == 401
            assert r_unauth.json()["error"]["code"] == "session_required"

        authed, _ = login("admin@example.test")
        team_id = authed.get("/api/teams").json()["teams"][0]["id"]
        r_no_csrf = authed.post(
            f"/api/teams/{team_id}/credits/redeem",
            headers={"origin": ORIGIN, "x-csrf-token": "forged-csrf-token"},
            json={"code": generate_redeem_code(), "idempotencyKey": "csrf-blocked"},
        )
        assert r_no_csrf.status_code == 403
        assert r_no_csrf.json()["error"]["code"] == "csrf_required"
    finally:
        cleanup()


def test_managed_vllm_base_url_auto_registered_in_compatible_allowlist_for_preset_config(tmp_path: Path) -> None:
    managed_url = "https://vllm-campus.evix.example/v1"
    _, _, _, login, _, cleanup = _build_saas_harness(
        tmp_path,
        managed_vllm_base_url=managed_url,
        managed_vllm_api_key="sk-campus-secret-001122",
    )
    try:
        client, _ = login("admin@example.test")
        res = client.post(
            "/api/services/neural-presets/config",
            json={"presetId": "evix-core-14b-flagship", "baseUrl": managed_url},
        )
        assert res.status_code == 200, res.text
        cfg_out = res.json()["serviceConfig"]
        assert cfg_out["provider"] == "compatible"
        assert cfg_out["baseUrl"] == managed_url
        assert cfg_out["model"] == "evix-core-14b"
    finally:
        cleanup()
