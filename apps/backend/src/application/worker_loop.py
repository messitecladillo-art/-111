"""PostgreSQL `FOR UPDATE SKIP LOCKED` durable worker loop and runtime table GC.

Layering contract (enforced by test_architecture.py):
- Lives in `application`: imports only standard library, SQLAlchemy, `infrastructure`,
  and `shared`. Zero imports from `evix_api`, `fastapi`, or `starlette`.
- Operates safely under unprivileged PostgreSQL roles (`evix_app`, `rolbypassrls=false`)
  by scoping each short lock/claim transaction with `SET LOCAL evix.user_id` using
  one active `owner`/`editor` actor per team.
- Uses `SELECT ... FOR UPDATE SKIP LOCKED` to guarantee zero duplicate claims and
  zero lock convoys across concurrent `evix-worker` replicas.
- Respects immutable database triggers (`0009_agent_task_collaboration` and
  `0010_agent_task_executions`), never mutating `AgentTaskExecution.lease_expires_at`
  and fencing `AutonomousRun` leases inside `checkpoint_json["workerLease"]`.
"""

from __future__ import annotations

import argparse
import asyncio
from collections.abc import Awaitable, Callable, Mapping, Sequence
from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import inspect
import json
import os
from pathlib import Path
import signal
import socket
from typing import Any
from uuid import uuid4

from sqlalchemy import and_, case, create_engine, delete, func, or_, select, text as sql_text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session as OrmSession

from infrastructure.database.models import (
    AgentTask,
    AgentTaskExecution,
    AutonomousRun,
    AutonomousRunEvent,
    Challenge,
    Member as Membership,
    RateEvent,
    Session as AuthSession,
    User,
    new_id,
    now,
)

WORKER_LOOP_SCHEMA = "EvixDurableWorkerLoop/v1"
WORKER_HEARTBEAT_SCHEMA = "EvixWorkerHeartbeat/v1"
DEFAULT_LEASE_SECONDS = 90
DEFAULT_HEARTBEAT_SECONDS = 25.0
DEFAULT_ORPHAN_STALE_SECONDS = 180
DEFAULT_POLL_SECONDS = 2.0
DEFAULT_RATE_EVENT_TTL_HOURS = 24.0
DEFAULT_MAX_WORKER_ATTEMPTS = 3
DEFAULT_HEALTHCHECK_MAX_AGE_SECONDS = 180.0

_SAFE_LEASE_EXHAUSTED_MESSAGE = "后台任务多次重试后租约仍超时中断，已安全终止，请核查检查点后重新发起。"
_SAFE_ORPHAN_RECLAIMED_MESSAGE = "检测到原服务实例重启遗留的未结运行，已安全回收租约，请从最新检查点继续。"
_SAFE_WORKER_FAILURE_MESSAGE = "后台任务执行期间发生未预期中断，已安全保存当前进度。"


def _as_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _iso_utc(value: datetime) -> str:
    return _as_utc(value).isoformat().replace("+00:00", "Z")  # type: ignore[union-attr]


def _parse_iso_utc(raw: Any) -> datetime | None:
    if not isinstance(raw, str) or not raw.strip():
        return None
    text = raw.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    return _as_utc(parsed)


def _is_postgres(session: OrmSession) -> bool:
    bind = session.get_bind()
    return bool(bind is not None and bind.dialect.name == "postgresql")


def _set_rls_actor(session: OrmSession, actor_id: str) -> None:
    if _is_postgres(session):
        session.execute(
            sql_text("SELECT set_config('evix.user_id', :uid, true)"),
            {"uid": actor_id},
        )


def resolve_worker_heartbeat_path(explicit_path: str | Path | None = None) -> Path:
    """Resolve the atomic worker heartbeat JSON path without exposing host paths on output."""
    if explicit_path is not None and str(explicit_path).strip():
        return Path(explicit_path)
    env_hb = os.environ.get("EVIX_WORKER_HEARTBEAT_PATH", "").strip()
    if env_hb:
        return Path(env_hb)
    store_root = os.environ.get("EVIX_OBJECT_STORE_DIR", "").strip() or ".local/object-store"
    return Path(store_root) / ".worker-heartbeat.json"


def write_worker_heartbeat(
    *,
    worker_id: str,
    sweep_count: int,
    summary: WorkerSweepSummary | None = None,
    heartbeat_path: str | Path | None = None,
    now_ts: datetime | None = None,
) -> bool:
    """Atomically persist the latest worker liveness heartbeat via sibling temp file + os.replace."""
    ref_now = _as_utc(now_ts) or _as_utc(now())
    assert ref_now is not None
    target = resolve_worker_heartbeat_path(heartbeat_path)
    payload: dict[str, Any] = {
        "schema": WORKER_HEARTBEAT_SCHEMA,
        "status": "alive",
        "workerId": worker_id,
        "sweepCount": int(sweep_count),
        "updatedAt": _iso_utc(ref_now),
        "epochSeconds": round(ref_now.timestamp(), 3),
    }
    if summary is not None:
        payload["lastSweep"] = {
            "claimedAutonomousRuns": summary.claimed_autonomous_runs,
            "completedAutonomousRuns": summary.completed_autonomous_runs,
            "failedAutonomousRuns": summary.failed_autonomous_runs,
            "requeuedAutonomousRuns": summary.requeued_autonomous_runs,
            "reclaimedTaskExecutions": summary.reclaimed_task_executions,
            "reclaimedOrphanRuns": summary.reclaimed_orphan_runs,
        }
    encoded = (json.dumps(payload, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    tmp_file: Path | None = None
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp_file = target.parent / f".{target.name}.{os.getpid()}.{uuid4().hex[:10]}.tmp"
        tmp_file.write_bytes(encoded)
        os.replace(tmp_file, target)
        return True
    except OSError:
        if tmp_file is not None:
            try:
                tmp_file.unlink(missing_ok=True)
            except OSError:
                pass
        return False


def check_worker_health(
    engine: Engine,
    *,
    heartbeat_path: str | Path | None = None,
    max_age_seconds: float = DEFAULT_HEALTHCHECK_MAX_AGE_SECONDS,
    now_ts: datetime | None = None,
) -> tuple[bool, dict[str, Any]]:
    """Verify worker heartbeat JSON freshness and live database connectivity (`SELECT 1`)."""
    if max_age_seconds <= 0 or max_age_seconds > 86400:
        return False, {"status": "unhealthy", "code": "invalid_max_age", "database": "unknown", "heartbeat": "invalid"}

    ref_now = _as_utc(now_ts) or _as_utc(now())
    assert ref_now is not None
    target = resolve_worker_heartbeat_path(heartbeat_path)

    try:
        raw_bytes = target.read_bytes()
        parsed = json.loads(raw_bytes.decode("utf-8"))
    except FileNotFoundError:
        return False, {"status": "unhealthy", "code": "heartbeat_missing", "heartbeat": "missing", "database": "unknown"}
    except (OSError, UnicodeDecodeError, ValueError):
        return False, {"status": "unhealthy", "code": "heartbeat_corrupted", "heartbeat": "corrupted", "database": "unknown"}

    if not isinstance(parsed, Mapping):
        return False, {"status": "unhealthy", "code": "heartbeat_corrupted", "heartbeat": "corrupted", "database": "unknown"}

    hb_ts = _parse_iso_utc(parsed.get("updatedAt"))
    if hb_ts is None:
        return False, {"status": "unhealthy", "code": "heartbeat_invalid_timestamp", "heartbeat": "invalid", "database": "unknown"}

    age_seconds = round((ref_now - hb_ts).total_seconds(), 3)
    if age_seconds > float(max_age_seconds):
        return False, {
            "status": "unhealthy",
            "code": "heartbeat_stale",
            "heartbeat": "stale",
            "ageSeconds": age_seconds,
            "maxAgeSeconds": float(max_age_seconds),
            "database": "unknown",
        }

    try:
        with OrmSession(engine, expire_on_commit=False) as session:
            probe = session.execute(sql_text("SELECT 1")).scalar_one()
            if int(probe) != 1:
                raise RuntimeError("Unexpected probe result")
    except Exception:
        return False, {
            "status": "unhealthy",
            "code": "database_unavailable",
            "heartbeat": "fresh",
            "ageSeconds": max(0.0, age_seconds),
            "database": "unavailable",
        }

    return True, {
        "status": "healthy",
        "heartbeat": "fresh",
        "ageSeconds": max(0.0, age_seconds),
        "maxAgeSeconds": float(max_age_seconds),
        "database": "ok",
        "workerId": str(parsed.get("workerId") or ""),
        "sweepCount": int(parsed.get("sweepCount") or 0),
    }


@dataclass(frozen=True)
class ClaimedAutonomousRun:
    """Immutable snapshot of an `AutonomousRun` claimed via `FOR UPDATE SKIP LOCKED`."""

    run_id: str
    project_id: str
    created_by: str
    actor_id: str
    goal: str
    geography: str
    dataset_mode: str
    lease_mode: str
    budget_cap: int
    used_calls: int
    revision: int
    attempt: int
    worker_id: str
    lease_expires_at: str
    checkpoint_json: dict[str, Any]


@dataclass(frozen=True)
class WorkerSweepSummary:
    """Structured telemetry from a single durable worker iteration."""

    worker_id: str
    reclaimed_task_executions: int
    blocked_tasks: int
    reclaimed_orphan_runs: int
    claimed_autonomous_runs: int
    completed_autonomous_runs: int
    failed_autonomous_runs: int
    requeued_autonomous_runs: int
    gc_report: dict[str, Any] | None

    def to_dict(self) -> dict[str, Any]:
        return {
            "schema": WORKER_LOOP_SCHEMA,
            "workerId": self.worker_id,
            "reclaimedTaskExecutions": self.reclaimed_task_executions,
            "blockedTasks": self.blocked_tasks,
            "reclaimedOrphanRuns": self.reclaimed_orphan_runs,
            "claimedAutonomousRuns": self.claimed_autonomous_runs,
            "completedAutonomousRuns": self.completed_autonomous_runs,
            "failedAutonomousRuns": self.failed_autonomous_runs,
            "requeuedAutonomousRuns": self.requeued_autonomous_runs,
            "gcReport": self.gc_report,
        }

    def __getitem__(self, item: str) -> Any:
        payload = self.to_dict()
        if item not in payload:
            raise KeyError(item)
        return payload[item]


AutonomousRunHandler = Callable[
    [ClaimedAutonomousRun, Callable[[], Awaitable[datetime | None]]],
    Awaitable[Mapping[str, Any] | None] | Mapping[str, Any] | None,
]


# ============================================================================
# 1. Runtime Table Garbage Collector (`sessions`, `email_challenges`, `rate_events`)
# ============================================================================


def purge_expired_runtime_records(
    session: OrmSession,
    *,
    now_ts: datetime | None = None,
    rate_event_ttl_hours: float = DEFAULT_RATE_EVENT_TTL_HOURS,
    batch_limit: int = 5000,
    commit: bool = True,
) -> dict[str, Any]:
    """Purge expired sessions, expired unconsumed OTP challenges, and aged rate events.

    Prevents unbounded bloat on high-churn authentication and rate-limiting tables
    without touching active sessions, consumed audit trails, or recent rate windows.
    """
    if rate_event_ttl_hours <= 0 or rate_event_ttl_hours > 24 * 365:
        raise ValueError("速率事件保留时长必须位于 (0, 8760] 小时区间内。")
    if batch_limit < 1 or batch_limit > 100_000:
        raise ValueError("单批清理上限必须介于 1 至 100000 之间。")

    ref_now = _as_utc(now_ts) or _as_utc(now())
    assert ref_now is not None
    rate_cutoff = ref_now - timedelta(hours=float(rate_event_ttl_hours))

    # 1. Expired sessions (or revoked sessions older than the retention horizon)
    expired_session_hashes = list(
        session.scalars(
            select(AuthSession.token_hash)
            .where(
                or_(
                    AuthSession.expires_at <= ref_now,
                    and_(
                        AuthSession.revoked_at.is_not(None),
                        AuthSession.revoked_at <= rate_cutoff,
                    ),
                )
            )
            .order_by(AuthSession.expires_at.asc())
            .limit(batch_limit)
        ).all()
    )
    deleted_sessions = 0
    if expired_session_hashes:
        res_sess = session.execute(
            delete(AuthSession).where(AuthSession.token_hash.in_(expired_session_hashes))
        )
        deleted_sessions = int(res_sess.rowcount or len(expired_session_hashes))

    # 2. Expired AND unconsumed email challenges (keep consumed challenges for audit)
    expired_challenge_ids = list(
        session.scalars(
            select(Challenge.id)
            .where(
                Challenge.consumed.is_(False),
                Challenge.expires_at <= ref_now,
            )
            .order_by(Challenge.expires_at.asc())
            .limit(batch_limit)
        ).all()
    )
    deleted_challenges = 0
    if expired_challenge_ids:
        res_chal = session.execute(
            delete(Challenge).where(Challenge.id.in_(expired_challenge_ids))
        )
        deleted_challenges = int(res_chal.rowcount or len(expired_challenge_ids))

    # 3. Rate-limiting events older than rate_event_ttl_hours (default 24h)
    expired_rate_ids = list(
        session.scalars(
            select(RateEvent.id)
            .where(RateEvent.created_at <= rate_cutoff)
            .order_by(RateEvent.created_at.asc())
            .limit(batch_limit)
        ).all()
    )
    deleted_rate_events = 0
    if expired_rate_ids:
        res_rate = session.execute(
            delete(RateEvent).where(RateEvent.id.in_(expired_rate_ids))
        )
        deleted_rate_events = int(res_rate.rowcount or len(expired_rate_ids))

    if commit:
        session.commit()
    else:
        session.flush()

    total_deleted = deleted_sessions + deleted_challenges + deleted_rate_events
    return {
        "deletedSessions": deleted_sessions,
        "deletedChallenges": deleted_challenges,
        "deletedRateEvents": deleted_rate_events,
        "totalDeleted": total_deleted,
        "referenceTime": _iso_utc(ref_now),
        "rateEventCutoff": _iso_utc(rate_cutoff),
    }


# ============================================================================
# 2. Helper to Enqueue an `AutonomousRun` for Out-of-Process Worker Execution
# ============================================================================


def enqueue_autonomous_run_for_worker(
    session: OrmSession,
    *,
    run_id: str,
    project_id: str,
    actor_id: str | None = None,
    worker_payload: Mapping[str, Any] | None = None,
    now_ts: datetime | None = None,
    commit: bool = True,
) -> dict[str, Any]:
    """Mark an existing `running` `AutonomousRun` as queued for `DurableWorkerLoop`."""
    ref_now = _as_utc(now_ts) or _as_utc(now())
    assert ref_now is not None
    if actor_id:
        _set_rls_actor(session, actor_id)

    row = session.execute(
        select(AutonomousRun)
        .where(AutonomousRun.id == run_id, AutonomousRun.project_id == project_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).scalar_one_or_none()
    if row is None:
        raise ValueError("未找到待入队的自主研究运行记录。")
    if row.status != "running":
        raise ValueError("仅处于运行待调度状态的记录可加入持久队列。")

    cp = deepcopy(row.checkpoint_json) if isinstance(row.checkpoint_json, dict) else {}
    existing_lease = cp.get("workerLease") if isinstance(cp.get("workerLease"), dict) else {}
    prev_attempt = int(existing_lease.get("attempt") or 0)
    cp["queuedForWorker"] = True
    cp["workerLease"] = {
        "state": "queued",
        "workerId": None,
        "attempt": prev_attempt,
        "queuedAt": _iso_utc(ref_now),
        "claimedAt": None,
        "heartbeatAt": None,
        "leaseExpiresAt": None,
    }
    if worker_payload is not None:
        cp["workerPayload"] = dict(worker_payload)
    row.checkpoint_json = cp
    row.updated_at = ref_now

    if commit:
        session.commit()
    else:
        session.flush()
    return deepcopy(cp["workerLease"])


# ============================================================================
# 3. PostgreSQL `FOR UPDATE SKIP LOCKED` Durable Worker Loop
# ============================================================================


async def _default_autonomous_handler(
    claimed: ClaimedAutonomousRun,
    renew_lease: Callable[[], Awaitable[datetime | None]],
) -> Mapping[str, Any]:
    """Deterministic fallback completion when no custom LLM orchestrator is injected."""
    await renew_lease()
    payload = claimed.checkpoint_json.get("workerPayload")
    target_status = "completed"
    used_calls = max(claimed.used_calls, 1)
    summary_note = "持久工作进程已完成队列检查点推进。"
    if isinstance(payload, dict):
        cand_status = str(payload.get("targetStatus") or "completed")
        if cand_status in {"completed", "awaiting_milestone", "failed"}:
            target_status = cand_status
        if isinstance(payload.get("usedCalls"), int) and payload["usedCalls"] >= 0:
            used_calls = payload["usedCalls"]
        if isinstance(payload.get("summary"), str) and payload["summary"].strip():
            summary_note = payload["summary"].strip()[:240]
    return {
        "status": target_status,
        "usedCalls": used_calls,
        "summary": summary_note,
    }


class DurableWorkerLoop:
    """Out-of-process durable worker using `SELECT ... FOR UPDATE SKIP LOCKED`."""

    def __init__(
        self,
        engine: Engine,
        *,
        worker_id: str | None = None,
        lease_seconds: int = DEFAULT_LEASE_SECONDS,
        heartbeat_seconds: float = DEFAULT_HEARTBEAT_SECONDS,
        orphan_stale_seconds: int = DEFAULT_ORPHAN_STALE_SECONDS,
        poll_seconds: float = DEFAULT_POLL_SECONDS,
        max_attempts: int = DEFAULT_MAX_WORKER_ATTEMPTS,
        rate_event_ttl_hours: float = DEFAULT_RATE_EVENT_TTL_HOURS,
        gc_every_sweeps: int = 30,
        requeue_on_shutdown: bool = True,
        autonomous_handler: AutonomousRunHandler | None = None,
        clock: Callable[[], datetime] | None = None,
        heartbeat_path: str | Path | None = None,
    ) -> None:
        if lease_seconds < 5 or lease_seconds > 7200:
            raise ValueError("工作进程租约时长必须介于 5 至 7200 秒之间。")
        if orphan_stale_seconds < 10 or orphan_stale_seconds > 86400:
            raise ValueError("孤儿任务超时判定阈值必须介于 10 至 86400 秒之间。")
        if max_attempts < 1 or max_attempts > 10:
            raise ValueError("最大重试次数必须介于 1 至 10 次之间。")

        host_tag = socket.gethostname()[:24] or "node"
        self.engine = engine
        self.worker_id = (worker_id or f"evix-worker-{host_tag}-{os.getpid()}-{uuid4().hex[:8]}")[:80]
        self.lease_seconds = int(lease_seconds)
        self.heartbeat_seconds = max(0.05, min(float(heartbeat_seconds), self.lease_seconds / 2.0))
        self.orphan_stale_seconds = int(orphan_stale_seconds)
        self.poll_seconds = max(0.05, float(poll_seconds))
        self.max_attempts = int(max_attempts)
        self.rate_event_ttl_hours = float(rate_event_ttl_hours)
        self.gc_every_sweeps = max(1, int(gc_every_sweeps))
        self.requeue_on_shutdown = bool(requeue_on_shutdown)
        self.autonomous_handler: AutonomousRunHandler = autonomous_handler or _default_autonomous_handler
        self._clock: Callable[[], datetime] = clock or now
        self.heartbeat_path: Path | None = Path(heartbeat_path) if heartbeat_path is not None else None
        self._stop_requested = False
        self._stop_event: asyncio.Event | None = None
        self._sweep_counter = 0

    @property
    def stop_requested(self) -> bool:
        return self._stop_requested

    def request_stop(self) -> None:
        """Signal the worker loop to stop claiming new work and exit gracefully."""
        self._stop_requested = True
        if self._stop_event is not None:
            self._stop_event.set()

    def install_signal_handlers(self) -> list[int]:
        """Bind SIGINT and SIGTERM handlers to trigger graceful worker shutdown."""
        installed: list[int] = []
        for sig_name in ("SIGINT", "SIGTERM"):
            sig = getattr(signal, sig_name, None)
            if sig is None:
                continue
            try:
                signal.signal(sig, lambda _signum, _frame: self.request_stop())
                installed.append(int(sig))
            except (ValueError, OSError):
                # Non-main thread cannot install OS signal handlers; caller uses request_stop().
                continue
        return installed

    def _now(self, override: datetime | None = None) -> datetime:
        ts = _as_utc(override) if override is not None else _as_utc(self._clock())
        assert ts is not None
        return ts

    def _discover_team_actors(self) -> list[str]:
        """Select at most one `owner`/`editor` user ID per team for RLS-compliant sweeps."""
        with OrmSession(self.engine, expire_on_commit=False) as session:
            role_rank = case((Membership.role == "owner", 0), else_=1)
            rows = session.execute(
                select(Membership.team_id, Membership.user_id)
                .where(Membership.role.in_(("owner", "editor")))
                .order_by(Membership.team_id.asc(), role_rank.asc(), Membership.user_id.asc())
            ).all()
            seen_teams: set[str] = set()
            actors: list[str] = []
            seen_users: set[str] = set()
            for team_id, user_id in rows:
                if team_id not in seen_teams:
                    seen_teams.add(team_id)
                    if user_id not in seen_users:
                        seen_users.add(user_id)
                        actors.append(user_id)
            if not actors:
                # Fallback when rows exist without memberships (e.g. minimal unit fixtures)
                actors = list(session.scalars(select(User.id).order_by(User.id.asc()).limit(100)).all())
            return actors

    @staticmethod
    def build_expired_execution_claim_query(ref_now: datetime, batch_size: int = 25):
        """Construct the exact `SELECT ... FOR UPDATE SKIP LOCKED` query for expired receipts."""
        return (
            select(AgentTaskExecution)
            .where(
                AgentTaskExecution.status == "running",
                AgentTaskExecution.lease_expires_at <= ref_now,
            )
            .order_by(AgentTaskExecution.lease_expires_at.asc(), AgentTaskExecution.id.asc())
            .limit(batch_size)
            .with_for_update(skip_locked=True)
        )

    @staticmethod
    def build_running_autonomous_claim_query(batch_size: int = 25):
        """Construct the exact `SELECT ... FOR UPDATE SKIP LOCKED` query for running autonomous runs."""
        return (
            select(AutonomousRun)
            .where(AutonomousRun.status == "running")
            .order_by(AutonomousRun.created_at.asc(), AutonomousRun.id.asc())
            .limit(batch_size)
            .with_for_update(skip_locked=True)
        )

    def reclaim_expired_task_executions(
        self,
        *,
        now_ts: datetime | None = None,
        batch_size: int = 25,
    ) -> dict[str, int]:
        """Reclaim timed-out `AgentTaskExecution` leases using `FOR UPDATE SKIP LOCKED`."""
        ref_now = self._now(now_ts)
        reclaimed_receipts = 0
        blocked_tasks = 0

        for actor_id in self._discover_team_actors():
            with OrmSession(self.engine, expire_on_commit=False) as session:
                _set_rls_actor(session, actor_id)
                stmt = self.build_expired_execution_claim_query(ref_now, batch_size=batch_size)
                expired_rows = list(
                    session.scalars(stmt.execution_options(populate_existing=True)).all()
                )
                if not expired_rows:
                    session.rollback()
                    continue

                for execution in expired_rows:
                    # Respect 0010_agent_task_executions immutable trigger: NEVER touch lease_expires_at!
                    execution.status = "outcome_unknown"
                    execution.error_code = "execution_lease_expired"
                    execution.finished_at = ref_now
                    reclaimed_receipts += 1

                    task_row = session.scalars(
                        select(AgentTask)
                        .where(AgentTask.id == execution.task_id)
                        .with_for_update(skip_locked=True)
                        .execution_options(populate_existing=True)
                    ).first()
                    if (
                        task_row is not None
                        and task_row.status == "running"
                        and task_row.revision == execution.claimed_revision
                    ):
                        next_state = deepcopy(task_row.state) if isinstance(task_row.state, dict) else {}
                        errs = list(next_state.get("errors") or [])
                        if "execution_requires_reconciliation" not in errs:
                            errs.append("execution_requires_reconciliation")
                        next_state["status"] = "blocked"
                        next_state["errors"] = errs
                        task_row.state = next_state
                        task_row.status = "blocked"
                        task_row.revision = int(task_row.revision) + 1
                        task_row.updated_at = ref_now
                        blocked_tasks += 1

                session.commit()

        return {
            "reclaimedExecutions": reclaimed_receipts,
            "blockedTasks": blocked_tasks,
        }

    def _append_run_event(
        self,
        session: OrmSession,
        *,
        run_row: AutonomousRun,
        actor_id: str,
        event_type: str,
        payload: dict[str, Any],
        created_at: datetime,
    ) -> int:
        max_seq = int(
            session.scalar(
                select(func.coalesce(func.max(AutonomousRunEvent.seq), 0)).where(
                    AutonomousRunEvent.run_id == run_row.id
                )
            )
            or 0
        )
        next_seq = max_seq + 1
        session.add(
            AutonomousRunEvent(
                id=new_id(),
                run_id=run_row.id,
                project_id=run_row.project_id,
                created_by=actor_id,
                seq=next_seq,
                event_type=event_type,
                payload_json=payload,
                created_at=created_at,
            )
        )
        return next_seq

    def reclaim_stale_autonomous_runs(
        self,
        *,
        now_ts: datetime | None = None,
        batch_size: int = 25,
    ) -> int:
        """Reclaim unleased web-process orphan `AutonomousRun` rows stuck in `running`."""
        ref_now = self._now(now_ts)
        stale_cutoff = ref_now - timedelta(seconds=self.orphan_stale_seconds)
        reclaimed_count = 0

        for actor_id in self._discover_team_actors():
            with OrmSession(self.engine, expire_on_commit=False) as session:
                _set_rls_actor(session, actor_id)
                candidates = list(
                    session.scalars(
                        self.build_running_autonomous_claim_query(batch_size=batch_size).execution_options(
                            populate_existing=True
                        )
                    ).all()
                )
                dirty = False
                for run_row in candidates:
                    cp = deepcopy(run_row.checkpoint_json) if isinstance(run_row.checkpoint_json, dict) else {}
                    lease = cp.get("workerLease") if isinstance(cp.get("workerLease"), dict) else None
                    is_worker_managed = bool(cp.get("queuedForWorker")) or (
                        lease is not None and lease.get("state") in {"queued", "claimed"}
                    )
                    if is_worker_managed:
                        continue
                    updated_utc = _as_utc(run_row.updated_at) or _as_utc(run_row.created_at)
                    if updated_utc is not None and updated_utc <= stale_cutoff:
                        cp["workerLease"] = {
                            "state": "reclaimed_orphan",
                            "workerId": self.worker_id,
                            "reclaimedAt": _iso_utc(ref_now),
                        }
                        run_row.checkpoint_json = cp
                        run_row.status = "failed"
                        run_row.revision = int(run_row.revision) + 1
                        run_row.updated_at = ref_now
                        self._append_run_event(
                            session,
                            run_row=run_row,
                            actor_id=actor_id,
                            event_type="error",
                            payload={
                                "code": "worker_orphan_reclaimed",
                                "message": _SAFE_ORPHAN_RECLAIMED_MESSAGE,
                            },
                            created_at=ref_now,
                        )
                        reclaimed_count += 1
                        dirty = True

                if dirty:
                    session.commit()
                else:
                    session.rollback()

        return reclaimed_count

    def claim_next_autonomous_run(
        self,
        *,
        now_ts: datetime | None = None,
        batch_size: int = 25,
    ) -> tuple[ClaimedAutonomousRun | None, int]:
        """Atomically claim one queued or lease-expired `AutonomousRun` via `SKIP LOCKED`.

        Returns `(claimed_run_or_none, exhausted_failures_count)`.
        """
        if self._stop_requested:
            return None, 0

        ref_now = self._now(now_ts)
        exhausted_count = 0

        for actor_id in self._discover_team_actors():
            with OrmSession(self.engine, expire_on_commit=False) as session:
                _set_rls_actor(session, actor_id)
                candidates = list(
                    session.scalars(
                        self.build_running_autonomous_claim_query(batch_size=batch_size).execution_options(
                            populate_existing=True
                        )
                    ).all()
                )
                for run_row in candidates:
                    cp = deepcopy(run_row.checkpoint_json) if isinstance(run_row.checkpoint_json, dict) else {}
                    lease = cp.get("workerLease") if isinstance(cp.get("workerLease"), dict) else None
                    queued = bool(cp.get("queuedForWorker")) or (
                        lease is not None and lease.get("state") == "queued"
                    )
                    lease_exp = _parse_iso_utc(lease.get("leaseExpiresAt")) if lease else None
                    claimed_expired = (
                        lease is not None
                        and lease.get("state") == "claimed"
                        and lease_exp is not None
                        and lease_exp <= ref_now
                    )
                    if not (queued or claimed_expired):
                        continue

                    prev_attempt = int((lease or {}).get("attempt") or 0)
                    if prev_attempt >= self.max_attempts:
                        cp["queuedForWorker"] = False
                        cp["workerLease"] = {
                            "state": "exhausted",
                            "workerId": self.worker_id,
                            "attempt": prev_attempt,
                            "exhaustedAt": _iso_utc(ref_now),
                        }
                        run_row.checkpoint_json = cp
                        run_row.status = "failed"
                        run_row.revision = int(run_row.revision) + 1
                        run_row.updated_at = ref_now
                        self._append_run_event(
                            session,
                            run_row=run_row,
                            actor_id=actor_id,
                            event_type="error",
                            payload={
                                "code": "worker_lease_exhausted",
                                "message": _SAFE_LEASE_EXHAUSTED_MESSAGE,
                            },
                            created_at=ref_now,
                        )
                        exhausted_count += 1
                        session.commit()
                        return None, exhausted_count

                    next_attempt = prev_attempt + 1
                    new_exp = ref_now + timedelta(seconds=self.lease_seconds)
                    lease_record = {
                        "state": "claimed",
                        "workerId": self.worker_id,
                        "attempt": next_attempt,
                        "claimedAt": _iso_utc(ref_now),
                        "heartbeatAt": _iso_utc(ref_now),
                        "leaseExpiresAt": _iso_utc(new_exp),
                    }
                    cp["queuedForWorker"] = False
                    cp["workerLease"] = lease_record
                    run_row.checkpoint_json = cp
                    run_row.updated_at = ref_now

                    claimed = ClaimedAutonomousRun(
                        run_id=run_row.id,
                        project_id=run_row.project_id,
                        created_by=run_row.created_by,
                        actor_id=actor_id,
                        goal=run_row.goal,
                        geography=run_row.geography,
                        dataset_mode=run_row.dataset_mode,
                        lease_mode=run_row.lease_mode,
                        budget_cap=int(run_row.budget_cap),
                        used_calls=int(run_row.used_calls),
                        revision=int(run_row.revision),
                        attempt=next_attempt,
                        worker_id=self.worker_id,
                        lease_expires_at=_iso_utc(new_exp),
                        checkpoint_json=deepcopy(cp),
                    )
                    session.commit()
                    return claimed, exhausted_count

                session.rollback()

        return None, exhausted_count

    def renew_autonomous_run_lease(
        self,
        claimed: ClaimedAutonomousRun,
        *,
        now_ts: datetime | None = None,
    ) -> datetime | None:
        """Extend `leaseExpiresAt` if and only if this worker still holds the fencing token."""
        ref_now = self._now(now_ts)
        new_exp = ref_now + timedelta(seconds=self.lease_seconds)

        with OrmSession(self.engine, expire_on_commit=False) as session:
            _set_rls_actor(session, claimed.actor_id)
            run_row = session.scalars(
                select(AutonomousRun)
                .where(
                    AutonomousRun.id == claimed.run_id,
                    AutonomousRun.project_id == claimed.project_id,
                )
                .with_for_update(skip_locked=True)
                .execution_options(populate_existing=True)
            ).first()
            if run_row is None or run_row.status != "running":
                session.rollback()
                return None

            cp = deepcopy(run_row.checkpoint_json) if isinstance(run_row.checkpoint_json, dict) else {}
            lease = cp.get("workerLease") if isinstance(cp.get("workerLease"), dict) else None
            if (
                lease is None
                or lease.get("state") != "claimed"
                or lease.get("workerId") != self.worker_id
                or int(lease.get("attempt") or 0) != claimed.attempt
            ):
                session.rollback()
                return None

            lease["heartbeatAt"] = _iso_utc(ref_now)
            lease["leaseExpiresAt"] = _iso_utc(new_exp)
            cp["workerLease"] = lease
            run_row.checkpoint_json = cp
            run_row.updated_at = ref_now
            session.commit()
            return new_exp

    def _finalize_claimed_run(
        self,
        claimed: ClaimedAutonomousRun,
        *,
        target_status: str,
        used_calls: int,
        extra_checkpoint: Mapping[str, Any] | None = None,
        event_type: str,
        event_payload: dict[str, Any],
    ) -> bool:
        """Publish terminal/milestone result guarded by `(workerId, attempt)` fencing."""
        ref_now = self._now()
        with OrmSession(self.engine, expire_on_commit=False) as session:
            _set_rls_actor(session, claimed.actor_id)
            run_row = session.scalars(
                select(AutonomousRun)
                .where(
                    AutonomousRun.id == claimed.run_id,
                    AutonomousRun.project_id == claimed.project_id,
                )
                .with_for_update()
                .execution_options(populate_existing=True)
            ).first()
            if run_row is None or run_row.status != "running":
                session.rollback()
                return False

            cp = deepcopy(run_row.checkpoint_json) if isinstance(run_row.checkpoint_json, dict) else {}
            lease = cp.get("workerLease") if isinstance(cp.get("workerLease"), dict) else None
            if (
                lease is None
                or lease.get("workerId") != self.worker_id
                or int(lease.get("attempt") or 0) != claimed.attempt
            ):
                # Fencing guard: a newer worker already reclaimed an expired lease; discard zombie write!
                session.rollback()
                return False

            if extra_checkpoint:
                for ck, cv in extra_checkpoint.items():
                    if ck not in {"workerLease", "queuedForWorker"}:
                        cp[ck] = deepcopy(cv)

            cp["queuedForWorker"] = False
            cp["workerLease"] = {
                **lease,
                "state": target_status,
                "finishedAt": _iso_utc(ref_now),
            }
            run_row.checkpoint_json = cp
            run_row.status = target_status
            run_row.used_calls = max(int(run_row.used_calls), int(used_calls))
            run_row.revision = int(run_row.revision) + 1
            run_row.updated_at = ref_now
            self._append_run_event(
                session,
                run_row=run_row,
                actor_id=claimed.actor_id,
                event_type=event_type,
                payload=event_payload,
                created_at=ref_now,
            )
            session.commit()
            return True

    def _requeue_interrupted_run(self, claimed: ClaimedAutonomousRun) -> bool:
        """Release lease back to `'queued'` on graceful container shutdown so next worker resumes."""
        ref_now = self._now()
        with OrmSession(self.engine, expire_on_commit=False) as session:
            _set_rls_actor(session, claimed.actor_id)
            run_row = session.scalars(
                select(AutonomousRun)
                .where(
                    AutonomousRun.id == claimed.run_id,
                    AutonomousRun.project_id == claimed.project_id,
                )
                .with_for_update()
                .execution_options(populate_existing=True)
            ).first()
            if run_row is None or run_row.status != "running":
                session.rollback()
                return False

            cp = deepcopy(run_row.checkpoint_json) if isinstance(run_row.checkpoint_json, dict) else {}
            lease = cp.get("workerLease") if isinstance(cp.get("workerLease"), dict) else None
            if (
                lease is None
                or lease.get("workerId") != self.worker_id
                or int(lease.get("attempt") or 0) != claimed.attempt
            ):
                session.rollback()
                return False

            # Decrement attempt back by 1 because graceful shutdown is not an application crash
            cp["queuedForWorker"] = True
            cp["workerLease"] = {
                "state": "queued",
                "workerId": None,
                "attempt": max(0, claimed.attempt - 1),
                "queuedAt": _iso_utc(ref_now),
                "claimedAt": None,
                "heartbeatAt": None,
                "leaseExpiresAt": None,
            }
            run_row.checkpoint_json = cp
            run_row.updated_at = ref_now
            session.commit()
            return True

    async def execute_claimed_run(self, claimed: ClaimedAutonomousRun) -> str:
        """Execute a claimed `AutonomousRun` outside DB transactions with live lease heartbeats."""

        async def _async_renew() -> datetime | None:
            return await asyncio.to_thread(self.renew_autonomous_run_lease, claimed)

        heartbeat_stop = asyncio.Event()

        async def _heartbeat_loop() -> None:
            while not heartbeat_stop.is_set():
                try:
                    await asyncio.wait_for(heartbeat_stop.wait(), timeout=self.heartbeat_seconds)
                    break
                except TimeoutError:
                    renewed = await _async_renew()
                    if renewed is None:
                        break

        hb_task = asyncio.create_task(_heartbeat_loop())
        try:
            if inspect.iscoroutinefunction(self.autonomous_handler) or inspect.iscoroutinefunction(
                getattr(self.autonomous_handler, "__call__", None)
            ):
                raw_outcome = await self.autonomous_handler(claimed, _async_renew)
            else:
                raw_outcome = await asyncio.to_thread(self.autonomous_handler, claimed, _async_renew)
                if inspect.isawaitable(raw_outcome):
                    raw_outcome = await raw_outcome

            outcome = dict(raw_outcome) if isinstance(raw_outcome, Mapping) else {}
            target_status = str(outcome.get("status") or "completed")
            if target_status not in {"completed", "awaiting_milestone", "failed"}:
                target_status = "completed"
            used_calls = int(outcome.get("usedCalls") or max(claimed.used_calls, 1))
            extra_cp = outcome.get("checkpoint") if isinstance(outcome.get("checkpoint"), Mapping) else None
            ev_type = (
                "milestone_pause"
                if target_status == "awaiting_milestone"
                else ("error" if target_status == "failed" else "completed")
            )
            ev_payload = {
                "workerId": self.worker_id,
                "attempt": claimed.attempt,
                "status": target_status,
                "summary": str(outcome.get("summary") or "后台持久工作进程已完成当前阶段执行。")[:240],
            }
            published = await asyncio.to_thread(
                self._finalize_claimed_run,
                claimed,
                target_status=target_status,
                used_calls=used_calls,
                extra_checkpoint=extra_cp,
                event_type=ev_type,
                event_payload=ev_payload,
            )
            return target_status if published else "superseded"
        except asyncio.CancelledError:
            if self.requeue_on_shutdown:
                requeued = await asyncio.to_thread(self._requeue_interrupted_run, claimed)
                if requeued:
                    return "requeued"
            raise
        except Exception:
            published = await asyncio.to_thread(
                self._finalize_claimed_run,
                claimed,
                target_status="failed",
                used_calls=claimed.used_calls,
                extra_checkpoint=None,
                event_type="error",
                event_payload={
                    "code": "worker_execution_failed",
                    "message": _SAFE_WORKER_FAILURE_MESSAGE,
                },
            )
            return "failed" if published else "superseded"
        finally:
            heartbeat_stop.set()
            hb_task.cancel()
            await asyncio.gather(hb_task, return_exceptions=True)

    async def run_once(
        self,
        *,
        include_gc: bool = False,
        max_runs: int = 10,
        now_ts: datetime | None = None,
    ) -> WorkerSweepSummary:
        """Perform one bounded sweep of orphan reclamation, queued runs, and optional GC."""
        self._sweep_counter += 1
        task_rec = await asyncio.to_thread(self.reclaim_expired_task_executions, now_ts=now_ts)
        orphan_runs = await asyncio.to_thread(self.reclaim_stale_autonomous_runs, now_ts=now_ts)

        claimed_count = 0
        completed_count = 0
        failed_count = 0
        requeued_count = 0

        for _ in range(max(0, int(max_runs))):
            if self._stop_requested:
                break
            claimed, exhausted = await asyncio.to_thread(
                self.claim_next_autonomous_run,
                now_ts=now_ts,
            )
            failed_count += exhausted
            if claimed is None:
                break
            claimed_count += 1
            status = await self.execute_claimed_run(claimed)
            if status in {"completed", "awaiting_milestone"}:
                completed_count += 1
            elif status == "failed":
                failed_count += 1
            elif status == "requeued":
                requeued_count += 1
                self.request_stop()
                break

        gc_report: dict[str, Any] | None = None
        if include_gc:
            def _run_gc() -> dict[str, Any]:
                with OrmSession(self.engine, expire_on_commit=False) as session:
                    return purge_expired_runtime_records(
                        session,
                        now_ts=now_ts,
                        rate_event_ttl_hours=self.rate_event_ttl_hours,
                        commit=True,
                    )

            gc_report = await asyncio.to_thread(_run_gc)

        summary = WorkerSweepSummary(
            worker_id=self.worker_id,
            reclaimed_task_executions=task_rec["reclaimedExecutions"],
            blocked_tasks=task_rec["blockedTasks"],
            reclaimed_orphan_runs=orphan_runs,
            claimed_autonomous_runs=claimed_count,
            completed_autonomous_runs=completed_count,
            failed_autonomous_runs=failed_count,
            requeued_autonomous_runs=requeued_count,
            gc_report=gc_report,
        )
        await asyncio.to_thread(
            write_worker_heartbeat,
            worker_id=self.worker_id,
            sweep_count=self._sweep_counter,
            summary=summary,
            heartbeat_path=self.heartbeat_path,
            now_ts=self._now(now_ts),
        )
        return summary

    def run_once_sync(
        self,
        *,
        include_gc: bool = False,
        max_runs: int = 10,
        now_ts: datetime | None = None,
    ) -> WorkerSweepSummary:
        """Synchronous convenience wrapper for CLI `--once` and deterministic unit tests."""
        return asyncio.run(
            self.run_once(include_gc=include_gc, max_runs=max_runs, now_ts=now_ts)
        )

    async def serve_forever(self, *, max_sweeps: int | None = None) -> list[WorkerSweepSummary]:
        """Continuously poll and execute durable tasks until `request_stop()` or `max_sweeps`."""
        self._stop_event = asyncio.Event()
        if self._stop_requested:
            self._stop_event.set()

        history: list[WorkerSweepSummary] = []
        sweeps_done = 0
        while not self._stop_requested:
            should_gc = (sweeps_done % self.gc_every_sweeps) == 0
            summary = await self.run_once(include_gc=should_gc)
            history.append(summary)
            sweeps_done += 1
            if max_sweeps is not None and sweeps_done >= max_sweeps:
                break
            if self._stop_requested:
                break
            # Immediately continue without sleeping if work was found; otherwise wait poll_seconds
            if summary.claimed_autonomous_runs > 0 or summary.reclaimed_task_executions > 0:
                continue
            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=self.poll_seconds)
            except TimeoutError:
                pass
        return history


# ============================================================================
# 4. CLI Entrypoint (`python -m application.worker_loop --once / --gc-only`)
# ============================================================================


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m application.worker_loop",
        description="证见持久后台工作进程与运行态过期记录清理器",
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--once",
        action="store_true",
        help="执行单轮孤儿租约回收与队列消费后立即退出",
    )
    mode.add_argument(
        "--gc-only",
        action="store_true",
        help="仅执行一次过期会话、未消费验证码与超期速率事件清理后退出",
    )
    mode.add_argument(
        "--healthcheck",
        action="store_true",
        help="核验工作进程心跳新鲜度与数据库连通性（健康返回 0，异常返回 1）",
    )
    parser.add_argument(
        "--max-age-seconds",
        type=float,
        default=DEFAULT_HEALTHCHECK_MAX_AGE_SECONDS,
        help="健康检查允许的最大心跳陈旧秒数（默认 180 秒）",
    )
    parser.add_argument(
        "--heartbeat-path",
        default="",
        help="工作进程心跳 JSON 文件路径（默认读取 EVIX_WORKER_HEARTBEAT_PATH 或对象存储目录）",
    )
    parser.add_argument(
        "--include-gc",
        action="store_true",
        help="在 --once 模式下同步执行运行态表过期数据清理",
    )
    parser.add_argument(
        "--database-url",
        default="",
        help="显式指定数据库连接串（默认读取 EVIX_DATABASE_URL）",
    )
    parser.add_argument("--worker-id", default="", help="工作进程唯一标识")
    parser.add_argument(
        "--lease-seconds",
        type=int,
        default=DEFAULT_LEASE_SECONDS,
        help="单次任务租约秒数",
    )
    parser.add_argument(
        "--stale-seconds",
        type=int,
        default=DEFAULT_ORPHAN_STALE_SECONDS,
        help="无租约运行态孤儿任务超时秒数",
    )
    parser.add_argument(
        "--poll-seconds",
        type=float,
        default=DEFAULT_POLL_SECONDS,
        help="空闲轮询间隔秒数",
    )
    parser.add_argument(
        "--rate-ttl-hours",
        type=float,
        default=DEFAULT_RATE_EVENT_TTL_HOURS,
        help="速率限制事件保留小时数（默认 24 小时）",
    )
    parser.add_argument(
        "--max-runs",
        type=int,
        default=10,
        help="单轮最多消费的队列任务数",
    )
    return parser


def main(argv: Sequence[str] | None = None, *, engine: Engine | None = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(list(argv) if argv is not None else None)

    owns_engine = engine is None
    active_engine = engine
    if active_engine is None:
        db_url = (args.database_url or os.environ.get("EVIX_DATABASE_URL", "")).strip()
        if not db_url:
            print(
                json.dumps(
                    {"status": "error", "code": "missing_database_url", "message": "未配置数据库连接地址。"},
                    ensure_ascii=False,
                )
            )
            return 1 if args.healthcheck else 2
        try:
            active_engine = create_engine(
                db_url,
                pool_pre_ping=True,
                hide_parameters=True,
            )
        except Exception:
            if args.healthcheck:
                print(
                    json.dumps(
                        {"status": "unhealthy", "code": "database_unavailable", "database": "unavailable"},
                        ensure_ascii=False,
                    )
                )
                return 1
            raise

    hb_override = args.heartbeat_path.strip() or None

    try:
        if args.healthcheck:
            healthy, report = check_worker_health(
                active_engine,
                heartbeat_path=hb_override,
                max_age_seconds=args.max_age_seconds,
            )
            print(json.dumps(report, ensure_ascii=False))
            return 0 if healthy else 1

        if args.gc_only:
            with OrmSession(active_engine, expire_on_commit=False) as session:
                report = purge_expired_runtime_records(
                    session,
                    rate_event_ttl_hours=args.rate_ttl_hours,
                    commit=True,
                )
            print(json.dumps({"status": "ok", "mode": "gc_only", "gcReport": report}, ensure_ascii=False))
            return 0

        worker = DurableWorkerLoop(
            active_engine,
            worker_id=args.worker_id or None,
            lease_seconds=args.lease_seconds,
            orphan_stale_seconds=args.stale_seconds,
            poll_seconds=args.poll_seconds,
            rate_event_ttl_hours=args.rate_ttl_hours,
            heartbeat_path=hb_override,
        )
        worker.install_signal_handlers()

        if args.once:
            summary = worker.run_once_sync(
                include_gc=bool(args.include_gc),
                max_runs=args.max_runs,
            )
            print(json.dumps({"status": "ok", "mode": "once", "summary": summary.to_dict()}, ensure_ascii=False))
            return 0

        asyncio.run(worker.serve_forever())
        print(json.dumps({"status": "ok", "mode": "stopped", "workerId": worker.worker_id}, ensure_ascii=False))
        return 0
    finally:
        if owns_engine and active_engine is not None:
            active_engine.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
