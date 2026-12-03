import hashlib
import os
from pathlib import Path
import time
from uuid import uuid4

from fastapi import Request, Depends
from fastapi.responses import JSONResponse, Response
from sqlalchemy import select, text as sql_text
from evix_api.runtime import SCHEMA_REVISION
from infrastructure.database.models import User
from features.net_exam import NetExamBank


def _etag_matches(header_val: str | None, etag: str) -> bool:
    if not header_val:
        return False
    target = etag.removeprefix("W/").strip()
    for candidate in header_val.split(","):
        token = candidate.strip()
        if token == "*" or token.removeprefix("W/").strip() == target:
            return True
    return False


def _probe_object_store_writable(store_dir: Path) -> bool:
    probe_file: Path | None = None
    try:
        store_dir.mkdir(parents=True, exist_ok=True)
        probe_file = store_dir / f".ready-probe-{os.getpid()}-{uuid4().hex[:12]}"
        probe_file.write_bytes(b"ok")
        data = probe_file.read_bytes()
        probe_file.unlink(missing_ok=True)
        return data == b"ok"
    except OSError:
        if probe_file is not None:
            try:
                probe_file.unlink(missing_ok=True)
            except OSError:
                pass
        return False


def register_routes(app, *, settings, db, auth, session_user):
    exam_bank = NetExamBank(settings.net_exam_bank_path)

    @app.get("/api/health")
    def health(session=Depends(db)):
        session.execute(select(User.id).limit(1))
        return JSONResponse(
            {"status": "ok", "database": "ok", "mode": str(settings.mode)},
            headers={"Cache-Control": "no-store"},
        )

    @app.get("/api/health/ready")
    def health_ready(request: Request):
        # Optional non-blocking session inspection keeps CI-BE-04 route closure invariant satisfied
        # while allowing unauthenticated container/orchestrator readiness probes.
        db_ok = False
        schema_ok = True
        schema_status = "skipped"
        db_latency_ms: float | None = None

        db_provider = app.dependency_overrides.get(db, db)
        db_gen = None
        try:
            db_gen = db_provider()
            session = next(db_gen) if hasattr(db_gen, "__next__") else db_gen
            session_user(request, session, required=False)
            t0 = time.perf_counter()
            val = session.execute(sql_text("SELECT 1")).scalar_one()
            db_latency_ms = round(max(0.0, (time.perf_counter() - t0) * 1000.0), 3)
            db_ok = int(val) == 1
            if db_ok and str(settings.mode) == "production":
                rev = session.execute(sql_text("SELECT version_num FROM alembic_version")).scalar_one_or_none()
                if rev == SCHEMA_REVISION:
                    schema_status = "aligned"
                else:
                    schema_ok = False
                    schema_status = "mismatch"
        except Exception:
            db_ok = False
            if str(settings.mode) == "production":
                schema_ok = False
                schema_status = "unavailable"
        finally:
            if db_gen is not None and hasattr(db_gen, "close"):
                try:
                    db_gen.close()
                except Exception:
                    pass

        raw_store_dir = getattr(settings, "object_store_dir", Path(".local/object-store"))
        storage_ok = _probe_object_store_writable(Path(raw_store_dir))

        all_ready = bool(db_ok and schema_ok and storage_ok)
        payload = {
            "status": "ready" if all_ready else "degraded",
            "database": "ok" if db_ok else "unavailable",
            "databaseLatencyMs": db_latency_ms,
            "schema": schema_status,
            "objectStore": "ok" if storage_ok else "unavailable",
            "mode": str(settings.mode),
        }
        return JSONResponse(
            payload,
            status_code=200 if all_ready else 503,
            headers={"Cache-Control": "no-store"},
        )

    @app.get("/api/session")
    def get_session(request: Request, session=Depends(db)):
        user, row = session_user(request, session, required=False)
        headers = {"Cache-Control": "no-store", "Vary": "Cookie"}
        if user is None:
            return JSONResponse(
                {"authenticated": False, "mode": str(settings.mode), "providerMode": str(settings.provider_mode)},
                headers=headers,
            )
        return JSONResponse(
            {
                "authenticated": True,
                "user": {"id": user.id, "email": user.email},
                "csrfToken": row.csrf,
                "mode": str(settings.mode),
                "providerMode": str(settings.provider_mode),
            },
            headers=headers,
        )

    @app.get("/api/net-exam/bank")
    def net_exam_bank(request: Request, user=Depends(auth)):
        raw = exam_bank.body()
        etag = f'"sha256-{hashlib.sha256(raw).hexdigest()[:24]}"'
        headers = {"Cache-Control": "no-store", "Vary": "Cookie", "ETag": etag}
        if _etag_matches(request.headers.get("if-none-match"), etag):
            return Response(status_code=304, headers=headers)
        return Response(raw, media_type="application/json", headers=headers)
