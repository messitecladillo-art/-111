"""Behavioral checks for evidence review using explicitly simulated inline data."""
import asyncio
import json
from types import SimpleNamespace

import pytest

from application.services.autonomous_research import (
    AutonomousResearchService, execute_autonomous_research_core, synthesize_national_award_recommendations,
)
from application.workflow_data_tools import build_inline_sandbox
from shared.contracts import fingerprint


def transit_dataset(n):
    return build_inline_sandbox(
        title="合成接驳调查",
        questions=[
            {"id": "x", "variable": "distance", "type": "number", "text": "步行距离"},
            {"id": "y", "variable": "wait", "type": "number", "text": "等待时间（分钟）"},
        ],
        rows=[{"answers": {"x": i, "y": 1.5 * i + (i % 3) * 0.5}} for i in range(n)],
        classification="simulated",
    )


class ReviewProvider:
    def __init__(self, draft, decision, *, verify):
        self.draft = draft
        self.decision = decision
        self.verify = verify
        self.review_context = None

    async def agent_step(self, config, key, messages, **kwargs):
        if "<reviewer-tools-ready/>" not in messages[1]["content"]:
            return SimpleNamespace(text=json.dumps(self.draft), tool_calls=())
        self.review_context = json.loads(messages[1]["content"].split("<reviewer-context>")[1].split("</reviewer-context>")[0])
        if self.verify and not any(m["role"] == "tool" for m in messages):
            call = SimpleNamespace(id="check", name="verify_evidence_hashes", arguments={})
            return SimpleNamespace(text="", tool_calls=(call,))
        return SimpleNamespace(text=json.dumps({"deliverable": {"decision": self.decision}}), tool_calls=())


def run_case(sandbox, provider):
    return asyncio.run(execute_autonomous_research_core(
        project_id="test-evidence", goal="缩短等待时间", geography="校园", dataset_title="合成",
        dataset_mode="inline_dataset", lease_mode="pi_autonomous", max_tool_calls=12,
        sandbox=sandbox, provider=provider, max_rework_rounds=0,
    ))


class MemoryCapture:
    """Record the writes without opening a database."""
    def __init__(self):
        self.rows = []

    def execute(self, statement):
        self.rows.append(statement.compile().params)


def memory_rows(view):
    capture = MemoryCapture()
    AutonomousResearchService._upsert_project_memory(
        None, capture, project_id="test-evidence", user_id="test", run_id="test-run", view=view,
    )
    return capture.rows


@pytest.mark.parametrize("decision", [None, "approve", "unknown"])
def test_zero_statistics_cannot_verify_or_imply_a_negative_result(decision):
    result = run_case(transit_dataset(12), ReviewProvider({"summary": "待核验主张"}, decision, verify=True))
    assert result["status"] == "completed"
    assert result["registeredResults"] == []
    assert result["falsificationReport"]["decision"] == "pending"
    assert result["falsificationReport"]["evidenceGaps"]
    assert "p≥0.05" not in result["motherInsight"]["headline"]
    assert result["epistemicGraph"]["completeness"]["hasVerifiedMotherInsight"] is False
    assert all(row["kind"] != "mother_insight" and row["status"] != "resolved" for row in memory_rows(result))


@pytest.mark.parametrize("decision,verify,status", [
    ("approve", True, "verified"), ("approve", False, "pending"), ("revise", True, "pending"),
])
def test_review_binds_rendered_claim_to_current_result_and_preserves_simulation(decision, verify, status):
    sandbox = transit_dataset(48)
    receipt = sandbox.fit_linear_regression(outcome="wait", predictors=["distance"]).data
    summary = "当前样本中的步行距离与等待时间呈正向关联。"
    provider = ReviewProvider({"summary": summary, "snapshot_ids": [receipt["snapshot_id"]]}, decision, verify=verify)
    result = run_case(sandbox, provider)
    assert result["motherInsight"] == provider.review_context["candidate"]
    assert result["motherInsight"]["headline"] == summary
    assert provider.review_context["evidence"][0]["hash"] == receipt["result_hash"]
    assert provider.review_context["evidence"][0]["n"] == 48
    assert result["falsificationReport"]["candidateHash"] == fingerprint({
        "candidate": result["motherInsight"], "evidence": [receipt["result_hash"]],
    })
    assert result["falsificationReport"]["evidenceStatus"] == status
    persisted = [r for r in memory_rows(result) if r["kind"] == "mother_insight"]
    if status == "verified":
        assert persisted and persisted[0]["summary"].startswith("模拟材料")
        assert persisted[0]["memory_key"].startswith("sim:")
        edited = {**result, "motherInsight": {**result["motherInsight"], "headline": "改写后的新结论"}}
        assert not any(row["kind"] == "mother_insight" for row in memory_rows(edited))
    else:
        assert not persisted
        assert not result["deliverable"]["actionable_recommendations"]


def test_replaced_citation_cannot_borrow_the_only_remaining_receipt():
    sandbox = transit_dataset(48)
    sandbox.inspect_distribution(variables=["distance"])
    provider = ReviewProvider({"summary": "旧等候时长", "snapshot_ids": ["snap_removed"]}, "approve", verify=True)
    result = run_case(sandbox, provider)
    assert result["registeredResults"]
    assert not result["motherInsight"]["supportingSnapshots"]
    assert result["falsificationReport"]["decision"] == "pending"


@pytest.mark.parametrize("goal,expected", [("缩短等待时间", "缩短等待时间"), ("研究出行行为", "团队确认期望方向")])
def test_wait_time_target_uses_the_goal_and_never_invents_a_budget(goal, expected):
    sandbox = transit_dataset(48)
    sandbox.fit_linear_regression(outcome="wait", predictors=["distance"])
    rec = synthesize_national_award_recommendations(sandbox, goal=goal)["actionable_recommendations"][0]
    assert rec["status"] == "proposed"
    assert expected in rec["kpi_target"]
    assert "净提升" not in rec["kpi_target"]
    assert "%" not in rec["quantified_kpi_and_stoploss"] and "1.25" not in rec["roi_constraint"]


@pytest.mark.postgres
def test_recall_uses_reviewed_data_version_but_retains_team_preferences(harness, pg_engine):
    from sqlalchemy import text
    from sqlalchemy.orm import Session
    from uuid import uuid4
    from infrastructure.database.models import AutonomousRun, ProjectEpistemicMemory
    from tests.test_postgres import project

    _, login, _, _ = harness
    client, ident = login()
    pid = project(client)[0]["id"]
    uid = ident["user"]["id"]
    dataset = SimpleNamespace(classification="actual", dataset_sha256="a" * 64)
    with Session(pg_engine) as session:
        session.execute(text("SELECT set_config('evix.user_id', :id, true)"), {"id": uid})

        def seed_run(name, classification, digest, status, validated, kinds):
            run = AutonomousRun(
                project_id=pid, created_by=uid, idempotency_key=str(uuid4()), status=status,
                lease_mode="pi_autonomous", dataset_mode="inline_dataset", goal="合成回归用例",
                budget_cap=12, dataset_sha256=digest, epistemic_graph_json={},
                checkpoint_json={"lastView": {
                    "datasetSummary": {"classification": classification},
                    "falsificationReport": {"decision": "approve", **({"evidenceStatus": "verified"} if validated else {})},
                }},
            )
            session.add(run)
            session.flush()
            for kind in kinds:
                session.add(ProjectEpistemicMemory(project_id=pid, created_by=uid, run_id=run.id, memory_key=name+kind,
                    kind=kind, status="active", summary=name+kind, snapshot_refs=[]))

        seed_run("current", "user_provided", dataset.dataset_sha256, "completed", True, ["mother_insight"])
        seed_run("legacy", "user_provided", dataset.dataset_sha256, "completed", False, ["mother_insight"])
        seed_run("paused", "user_provided", dataset.dataset_sha256, "awaiting_milestone", False, ["evidence_gap"])
        seed_run("old", "user_provided", "b"*64, "completed", True, ["mother_insight", "preference"])
        seed_run("demo", "simulated", dataset.dataset_sha256, "completed", True, ["mother_insight", "preference"])
        session.flush()
        recalled = AutonomousResearchService._load_prior_memory(None, session, pid, dataset)
        assert {m["memoryKey"] for m in recalled} == {"currentmother_insight", "pausedevidence_gap", "oldpreference"}


@pytest.mark.postgres
@pytest.mark.parametrize("dataset_mode", ["inline_dataset", "planted_trap_benchmark"])
def test_resume_legacy_checkpoint_reanalyzes_frozen_inputs(harness, pg_engine, monkeypatch, dataset_mode):
    from sqlalchemy import text
    from sqlalchemy.orm import Session
    from uuid import uuid4
    from application.services.autonomous_research import build_planted_trap_benchmark
    from application.workflow_data_tools import inline_dataset_legacy_digest
    from infrastructure.database.models import AutonomousRun
    from tests.test_postgres import project

    monkeypatch.setenv("EVIXLOCAL_AUTHORED_SLEEP", "0")
    _, login, _, _ = harness
    client, ident = login()
    pid, uid, rid = project(client)[0]["id"], ident["user"]["id"], str(uuid4())
    if dataset_mode == "planted_trap_benchmark":
        title, questions, rows = build_planted_trap_benchmark()
        sandbox = build_inline_sandbox(title=title, questions=questions, rows=rows, classification="simulated")
    else:
        title, sandbox = "合成接驳调查", transit_dataset(48)
    legacy_digest = inline_dataset_legacy_digest(sandbox, title)
    marker = "旧版证据不得沿用"
    cp = {"datasetTitle": title, "datasetClassification": "simulated", "dataSummaryPayload": {"summary": marker},
          "messages": [{"role": "user", "content": marker}], "epistemicGraph": {"nodes": [{"summary": marker}]}}
    if dataset_mode == "inline_dataset":
        cp.update(inlineQuestions=sandbox.questions,
                  inlineRows=[{"answers": r.answers, "visibility": r.visibility} for r in sandbox.raw_responses])
    with Session(pg_engine) as session:
        session.execute(text("SELECT set_config('evix.user_id', :id, true)"), {"id": uid})
        run = AutonomousRun(id=rid, project_id=pid, created_by=uid, idempotency_key=str(uuid4()), status="awaiting_milestone",
                            lease_mode="milestone_gated", dataset_mode=dataset_mode, goal="检验接驳服务", budget_cap=32,
                            used_calls=2, dataset_sha256=legacy_digest, checkpoint_json=cp, epistemic_graph_json={}, revision=1)
        session.add(run)
        session.commit()
    response = client.post(f"/api/projects/{pid}/autonomous-runs/{rid}/resume", json={"expectedRevision": 1, "decision": "approve"})
    assert response.status_code == 200, response.text
    view = response.json()
    assert view["runId"] == rid and view["status"] == "completed"
    assert view["lease"]["datasetSha256"] == sandbox.dataset_sha256 != legacy_digest
    assert 2 < view["lease"]["usedToolCalls"] <= view["lease"]["maxToolCalls"]
    assert view["registeredResults"] and all(item["sourceHash"] == sandbox.dataset_sha256 for item in view["registeredResults"])
    assert marker not in json.dumps(view, ensure_ascii=False)


@pytest.mark.parametrize("opposite_groups", [True, False])
def test_subgroup_scan_distinguishes_opposite_group_slopes_from_pooled_reversal(opposite_groups):
    questions = [
        {"id": "x", "variable": "x", "type": "number"},
        {"id": "y", "variable": "y", "type": "number"},
        {"id": "g", "variable": "g", "type": "single", "choices": [{"code": "A", "label": "甲"}, {"code": "B", "label": "乙"}]},
    ]
    rows = []
    for i in range(12):
        rows.append({"answers": {"x": i, "y": i + 50, "g": "A"}})
        rows.append({"answers": {"x": i if opposite_groups else 30 + i, "y": 50 - i if opposite_groups else i, "g": "B"}})
    sb = build_inline_sandbox(title="分层关联数值测试", questions=questions, rows=rows, classification="simulated")
    receipt = sb.scan_subgroup_heterogeneity(outcome="y", predictor="x", moderators=["g"]).data
    draft = {"summary": "某因素起决定作用", "snapshot_ids": [receipt["snapshot_id"]]}
    result = run_case(sb, ReviewProvider(draft if opposite_groups else {}, "approve", verify=True))
    insight = result["motherInsight"]
    if opposite_groups:
        pos, neg = receipt["reversals"][0]["positive_stratum"], receipt["reversals"][0]["negative_stratum"]
        assert pos["slope"] == 1 and neg["slope"] == -1 and max(pos["p"], neg["p"]) < 0.05
        assert "n=12" in insight["headline"] and "两组斜率方向相反" in insight["headline"]
        assert "交互项" in insight["scopeBoundary"] and "起决定作用" not in insight["mechanism"]
    else:
        # This fixture actually has a pooled negative slope and two positive within-group slopes.
        assert receipt["table"]["rows"][0][4] < 0 and all(row[4] > 0 for row in receipt["table"]["rows"][1:])
        assert receipt["reversals"] == [] and "未检出" in receipt["summary"]
    prose = json.dumps([receipt["table"], receipt["summary"], insight], ensure_ascii=False)
    assert all(term not in prose for term in ("辛普森悖论", "正向驱动", "负向抑制", "行为机制"))
