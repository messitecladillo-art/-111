"""Exercise optional methodology retrieval at the four production prompt boundaries."""

from contextlib import closing
import json
import sqlite3

import pytest

from multi_agent import award_corpus_rag
from multi_agent.agents.research_agent.services import topic_agent, topics
from multi_agent.agents.survey_agent.services import proposals
from multi_agent.prompt_registry import build_messages
from tests.test_award_corpus_rag_and_neural_presets import _create_fixture_rag
from tests.test_topic_agent import request


def _topic_prompts(goal):
    corpus = topics.load_corpus()
    data = request(message=goal)
    context = topic_agent.inspect_context(data, corpus, [])
    chat = topic_agent.agent_prompt(data, context, [])
    proposal, allowed_ids, _, _ = topics.build_prompt(data["profile"], context["eligible"], corpus, goal)
    assert "rep_01" not in allowed_ids  # Methodology examples cannot become evidence IDs.
    return (json.loads(message.split("资料JSON：", 1)[1]) for message in (chat, proposal))


def _sampling_payload(goal, step="design_sampling"):
    messages = build_messages("survey", {"task": {"requirements": {"goal": goal}}}, step=step)
    assert "rep_01" not in messages[0]["content"]
    return json.loads(messages[1]["content"].split("<task-json>\n", 1)[1].split("\n</task-json>", 1)[0])


def test_topic_questionnaire_and_sampling_receive_matching_l1_methodology(monkeypatch, tmp_path):
    db, _ = _create_fixture_rag(tmp_path)
    monkeypatch.setenv("EVIX_AWARD_RAG_DB_PATH", str(db))
    goal = "银发群体智能穿戴"
    references = [obj["awardMethodReference"] for obj in _topic_prompts(goal)]
    references.extend([_sampling_payload(goal)["awardMethodReference"], proposals.prompt(goal),
                       proposals.prompt({"topic": goal, "itemCount": 16})])
    for reference in references:
        assert "rep_01" in reference and "多阶段分层PPS抽样" in reference
        assert "2份报告蓝图的方法共现" in reference and "严禁照抄原文与数据" in reference
        assert "q_01" not in reference
    assert "awardMethodReference" not in _sampling_payload(goal, step="design_variables")
    assert award_corpus_rag.award_method_context("zzzzunmatched") == ""


@pytest.mark.parametrize("asset", ["missing", "corrupt"])
def test_unavailable_rag_leaves_normal_prompts_usable(monkeypatch, tmp_path, asset):
    db = tmp_path / "unavailable.sqlite"
    monkeypatch.setenv("EVIX_AWARD_RAG_DB_PATH", str(db))
    if asset == "corrupt":
        db.write_bytes(b"invalid SQLite")
    else:
        monkeypatch.setattr(award_corpus_rag.sqlite3, "connect",
                            lambda *args, **kwargs: pytest.fail("missing index must never open SQLite"))
    goal = "银发群体智能穿戴"
    for material in (*_topic_prompts(goal), _sampling_payload(goal)):
        assert "awardMethodReference" not in material
    proposal = proposals.prompt(goal)
    assert "国奖方法论参考" not in proposal and "未预测试" in proposal and goal in proposal
    assert db.exists() == (asset == "corrupt")


def test_live_method_reference_respects_usage_and_award_metadata(monkeypatch, tmp_path):
    db, _ = _create_fixture_rag(tmp_path)
    monkeypatch.setenv("EVIX_AWARD_RAG_DB_PATH", str(db))
    with closing(sqlite3.connect(db)) as conn:
        conn.execute("UPDATE chunks SET award_hint = NULL WHERE doc_id = 'rep_01'")
        conn.commit()
        reference = award_corpus_rag.award_method_context("银发智能穿戴")
        assert "rep_01" in reference and "奖项未标注" in reference
        conn.execute("UPDATE chunks SET reuse_safety = 'restricted' WHERE doc_id = 'rep_01'")
        conn.commit()
    assert "rep_01" not in award_corpus_rag.award_method_context("银发智能穿戴")
