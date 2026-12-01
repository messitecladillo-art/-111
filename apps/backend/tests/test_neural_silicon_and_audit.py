"""Exercise the actual respondent transport and both public structured-draft audit entry points."""
import json
from types import SimpleNamespace

import httpx
import pytest

from application.presenters import silicon_view
from application.providers import LiveProvider, compatible_neural_critic
from application.services.survey_runs import SurveyRunService
from infrastructure.database.models import now
from multi_agent.agents.reviewer_agent.tools.submission_preflight import audit_draft_compliance
from multi_agent.agents.survey_agent.services import silicon
from multi_agent.agents.writing_agent.services.pre_submission_gate import run_preflight_audit
from tests.test_native_provider_protocols import KEY, config, transport
from tests.test_silicon import payload


@pytest.mark.asyncio
@pytest.mark.parametrize(("memory", "model", "expected"), [
    ("carry", "evix-silicon-14b", 1.2), ("independent", "evix-core-14b", 1.2),
    ("independent", "other-compatible", 0.65),
])
async def test_silicon_sampling_reaches_live_http(monkeypatch, tmp_path, memory, model, expected):
    profile = tmp_path / "calibration.json"
    profile.write_text(json.dumps({"recommended_profile": {"temperature": 0.65},
                                   "anti_collapse_system_prompt": "依照画像独立评分，避免全选4。必须只输出合法 JSON，键名为题项英文 ID。"}), encoding="utf-8")
    monkeypatch.setenv("EVIX_SILICON_CALIBRATION_PATH", str(profile))
    plan = silicon.silicon_plan(payload(memory=memory))
    sent = []

    def handler(request):
        data = json.loads(request.content)
        sent.append(data)
        answer = {"answers": [{"variable": "USE", "value": "1"}]} if memory == "carry" else {"value": "1"}
        return httpx.Response(200, json={"choices": [{"finish_reason": "stop", "message": {"content": json.dumps(answer)}}]})

    transport(monkeypatch, handler)
    service = SurveyRunService(settings=SimpleNamespace(silicon_call_seconds=4), engine=None, generator=LiveProvider(),
                               owned_project=None, owned_service=None, lock_user=None, tasks=set())
    result, calls = await service.silicon_unit(plan=plan, persona=plan["personas"][0], scenario=None, dead={},
                                             service=({"name": "test", "serviceId": "1"}, config("compatible", model=model), KEY))
    assert result["status"] == "ok" and calls == len(sent) and sent
    assert "evix_synthetic_reference_benchmark" in result["provenanceWarning"]
    for body in sent:
        prompt = body["messages"][0]["content"]
        assert body["temperature"] == expected and body["model"] == model
        assert "依照画像独立评分" in prompt and "键名为题项英文 ID" not in prompt
        assert "evix_synthetic_reference_benchmark" in prompt and "不能作为真人" in prompt
        assert ('"answers"' if memory == "carry" else '"value"') in prompt


def test_legacy_silicon_run_and_invalid_profile_keep_warning_and_defaults(tmp_path, monkeypatch):
    profile = tmp_path / "calibration.json"
    profile.write_text('{"recommended_profile": "broken"}', encoding="utf-8")
    monkeypatch.setenv("EVIX_SILICON_CALIBRATION_PATH", str(profile))
    plan = silicon.silicon_plan(payload())
    del plan["calibration"]
    assert silicon.respondent_temperature(plan, "another-model") == 0.8
    assert "习惯性全部选 4" in silicon.carry_prompt(plan, plan["personas"][0], None)
    run = SimpleNamespace(id="old", project_id="p", status="ready", done=1, total=1, services=[], created_at=now(),
                          plan=plan, finished_at=None, error_code=None, responses=[])
    assert "evix_synthetic_reference_benchmark" in silicon_view(run, full=True)["provenanceWarning"]


QUOTE = "线上便利样本能够无偏代表全国居民。"
DRAFT = {"title": "正大杯调查", "sections": [{"id": "s1", "title": "样本", "body": QUOTE}]}
NEEDLE = {"has_defect": True, "defect_types": ["srs_formula_on_convenience"], "severity": "fatal",
          "evidence_quote": QUOTE, "fix_instruction": "限定推断范围并说明便利抽样偏差。"}


@pytest.mark.parametrize("severity", ["fatal", "warning"])
def test_neural_needle_extends_gate_score_and_public_findings(severity):
    result = {**NEEDLE, "severity": severity}

    def critic(messages):
        assert [m["role"] for m in messages] == ["system", "user"]
        assert QUOTE in messages[-1]["content"]
        return json.dumps(result, ensure_ascii=False)

    baseline = run_preflight_audit(DRAFT)
    report = audit_draft_compliance(DRAFT, neural_critic=critic)
    combined = report["gate"]
    assert combined == run_preflight_audit(DRAFT, neural_critic=critic)
    assert combined["checks"][:-1] == baseline["checks"] and baseline["checks"]
    check = combined["checks"][-1]
    assert check["neuralFinding"] == result and check["excerpt"] == QUOTE
    assert combined["summary"]["errors" if severity == "fatal" else "warnings"] == baseline["summary"]["errors" if severity == "fatal" else "warnings"] + 1
    assert combined["score"] == max(0, baseline["score"] - (18 if severity == "fatal" else 7))
    assert report["findings"][-1]["code"] == "neural_needle_defect"
    assert QUOTE not in str(report["findings"])


def test_no_critic_disconnected_or_invalid_response_preserves_entire_gate():
    baseline = audit_draft_compliance(DRAFT)

    def offline(_):
        raise TimeoutError()

    for critic in (None, offline, lambda _: "broken", lambda _: {"has_defect": False},
                   lambda _: {**NEEDLE, "evidence_quote": "未出现在稿件里的话"},
                   lambda _: {**NEEDLE, "severity": "unknown"}, lambda _: {**NEEDLE, "has_defect": "false"},
                   lambda _: {**NEEDLE, "fix_instruction": "\ud800"}, lambda _: {**NEEDLE, "fix_instruction": "\x00"}):
        assert audit_draft_compliance(DRAFT, neural_critic=critic) == baseline


@pytest.mark.parametrize("model", ["evix-core-14b", "evix-critic-v2-14b"])
def test_opt_in_compatible_critic_uses_approved_chat_transport(settings, monkeypatch, model):
    base = "https://critic.example.test/v1"
    settings = settings.model_copy(update={"compatible_bases": [base]})
    requests = []

    def handler(request):
        requests.append(request)
        return httpx.Response(200, json={"choices": [{"finish_reason": "stop", "message": {"content": json.dumps(NEEDLE)}}]})

    transport(monkeypatch, handler)
    critic = compatible_neural_critic(settings, base_url=base, model=model, api_key=KEY)
    assert not requests
    assert run_preflight_audit(DRAFT, neural_critic=critic)["checks"][-1]["neuralFinding"] == NEEDLE
    assert len(requests) == 1
    request = requests[0]
    assert str(request.url) == base + "/chat/completions" and request.headers["authorization"] == "Bearer " + KEY
    assert json.loads(request.content)["model"] == model
    with pytest.raises(ValueError):
        compatible_neural_critic(settings, base_url="https://other.example.test/v1", api_key=KEY)
