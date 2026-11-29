"""User-visible concurrency checks for hosted autonomous runs and sandbox requests."""

import asyncio
import threading
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, text

from application.services import autonomous_research as research
from evix_api.routes.autonomous_agent import register_autonomous_agent
from infrastructure.database.models import Operation
from multi_agent.agents.contracts import ToolResult
from tests.test_postgres import project


def test_sandbox_workers_leave_the_event_loop_available(monkeypatch):
    async def scenario():
        loop = asyncio.get_running_loop()
        loop_thread = threading.get_ident()
        two_started = asyncio.Event()
        third_ready = asyncio.Event()
        over_capacity = asyncio.Event()
        releases = threading.Event()
        active = 0
        maximum = 0
        lock = threading.Lock()
        commits = []

        class Session:
            def commit(self):
                assert threading.get_ident() == loop_thread
                commits.append(True)
                if len(commits) == 3:
                    third_ready.set()

        async def db():
            return Session()

        async def auth():
            return SimpleNamespace(id="user")

        def authorized(session, user, *args):
            assert threading.get_ident() == loop_thread
            assert isinstance(session, Session)

        def compute(kind):
            nonlocal active, maximum
            assert threading.get_ident() != loop_thread
            with lock:
                active += 1
                maximum = max(maximum, active)
                if active == 2:
                    loop.call_soon_threadsafe(two_started.set)
                if active > 2:
                    loop.call_soon_threadsafe(over_capacity.set)
            try:
                assert releases.wait(8), "event loop could not complete a concurrent request"
            finally:
                with lock:
                    active -= 1
            return {"svg": "test drawing"} if kind == "plot" else ToolResult(data={"snapshot_id": "stat-1"})

        monkeypatch.setattr(research, "execute_sandbox_plot", lambda *a, **k: compute("plot"))
        monkeypatch.setattr(research, "execute_sandbox_readonly_stat", lambda *a, **k: compute("stat"))
        app = FastAPI()
        register_autonomous_agent(
            app, settings=None, db=db, auth=auth, session_user=None, lock_user=authorized,
            operation=None, owned_project=authorized, owned_service=None, generator=None,
        )

        @app.get("/health")
        async def health():
            return {"ready": True}

        base = f"/api/projects/{uuid4()}/sandbox"
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            tasks = [
                asyncio.create_task(client.post(base + "/plot", json={"script": "FIG = None"})),
                asyncio.create_task(client.post(base + "/stat", json={"script": "RESULT = {}", "rows": [], "questions": []})),
            ]
            try:
                await asyncio.wait_for(two_started.wait(), 5)
                tasks.append(asyncio.create_task(client.post(base + "/plot", json={"script": "FIG = None"})))
                await asyncio.wait_for(third_ready.wait(), 5)  # queued work released its database transaction
                assert (await client.get("/health")).json() == {"ready": True}
                with pytest.raises(TimeoutError):
                    await asyncio.wait_for(over_capacity.wait(), 0.1)
            finally:
                releases.set()
                responses = await asyncio.gather(*tasks)
            assert maximum == 2
            assert all(response.status_code == 200 for response in responses)
            assert responses[1].json()["snapshotId"] == "stat-1"

    asyncio.run(scenario())


@pytest.mark.postgres
@pytest.mark.parametrize("mode,late_result", [
    ("create", "model"), ("create", "success"), ("create", "failure"),
    ("resume", "success"), ("resume", "failure"),
])
def test_cancellation_wins_over_in_flight_execution(harness, pg_engine, monkeypatch, mode, late_result):
    monkeypatch.setenv("EVIXLOCAL_AUTHORED_SLEEP", "0")
    _, login, _, _ = harness
    client, identity = login()
    proj, _ = project(client)
    project_url = f"/api/projects/{proj['id']}"
    runs = project_url + "/autonomous-runs"
    create_body = {
        "idempotencyKey": str(uuid4()), "goal": "合成案例取消回归", "datasetMode": "planted_trap_benchmark",
        "leaseMode": "milestone_gated", "maxToolCalls": 28,
    }
    url, body = runs, create_body
    if mode == "resume":
        paused = client.post(runs, json=create_body).json()
        assert paused["status"] == "awaiting_milestone"
        url = f"{runs}/{paused['runId']}/resume"
        body = {"expectedRevision": paused["revision"], "decision": "approve"}

    memory_url = project_url + "/epistemic-memory"
    memory_before = client.get(memory_url).json()
    entered, release = threading.Event(), threading.Event()
    started = []

    async def wait_for_cancel():
        started.append(True)
        entered.set()
        assert await asyncio.to_thread(release.wait, 12)

    if late_result == "model":
        async def delayed_model(self, *args, **kwargs):
            await wait_for_cancel()
            return SimpleNamespace(text='{"final": {}}', reasoning="", tool_calls=[])

        monkeypatch.setattr(research.AuthoredProvider, "agent_step", delayed_model)
    else:
        async def delayed_finalization(**kwargs):
            await wait_for_cancel()
            if late_result == "failure":
                raise RuntimeError("delayed synthetic model failure")
            return {"status": "completed", "lease": {"usedToolCalls": 1}, "epistemicGraph": {}}

        monkeypatch.setattr(research, "execute_autonomous_research_core", delayed_finalization)

    with client, ThreadPoolExecutor(max_workers=1) as requests:
        running = requests.submit(client.post, url, json=body)
        try:
            assert entered.wait(12), "run did not reach the controlled in-flight step"
            listing = client.get(runs).json()["runs"][0]
            assert listing["status"] == "running"
            detail = f"{runs}/{listing['runId']}"
            cancelled = client.post(detail + "/cancel", json={"expectedRevision": listing["revision"]})
            assert cancelled.status_code == 200, cancelled.text
            assert cancelled.json()["status"] == "cancelled"
        finally:
            release.set()
        late = running.result(timeout=12)
        assert late.status_code in (200, 201), late.text
        assert late.json() == cancelled.json()
        assert client.get(detail).json() == cancelled.json()
        assert client.post(runs, json=create_body).json() == cancelled.json()
        assert client.get(memory_url).json() == memory_before
        assert len(started) == 1

    with pg_engine.connect() as conn:
        conn.execute(text("SELECT set_config('evix.user_id', :id, true)"), {"id": identity["user"]["id"]})
        operation = conn.scalar(select(Operation.response).where(Operation.key == create_body["idempotencyKey"]))
        assert operation["status"] == "cancelled"
        assert operation["revision"] == cancelled.json()["revision"]
