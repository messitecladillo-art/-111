"""Preset previews run offline and use the same authentication and save policy as services."""
from types import SimpleNamespace
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest

from application.agent_model_bindings import freeze_model_bindings
from tests.test_model_services_and_ssrf_encryption_guard import APPROVED_COMPAT_BASE, shared_svc_env


CATALOG = "/api/services/neural-presets"
CONFIG = CATALOG + "/config"
HYBRID = "/api/services/hybrid-plan"


@pytest.fixture
def client(shared_svc_env):
    return shared_svc_env["get_logged_in"]("user_a@example.test")[0]


def test_verified_catalog_and_role_filter(client):
    result = client.get(CATALOG)
    assert result.status_code == 200
    presets = result.json()["presets"]
    assert len(presets) == len({p["artifactPath"] for p in presets}) == 8
    assert all(p["verifiedBenchmarks"] and "provenanceWarning" in p for p in presets)
    assert next(p for p in presets if p["presetId"] == "evix-aigc-detector")["provenanceWarning"] is None
    core = next(p for p in presets if p["roleBinding"] == "all_roles")
    assert core["verifiedBenchmarks"]["taskA_needleCriticF1"] == 0.9948
    assert "evix_synthetic_reference_benchmark" in core["provenanceWarning"]
    silicon, = client.get(CATALOG, params={"role_binding": "survey_agent"}).json()["presets"]
    assert silicon["presetId"] == "evix-silicon-14b"
    assert "evix_synthetic_reference_benchmark" in silicon["provenanceWarning"]
    assert client.get(CATALOG, params={"role_binding": "unknown"}).json()["presets"] == []


def test_config_round_trip_and_hybrid_recommendations(client):
    # Save the five served adapters against an unreachable, operator-approved
    # fixture HTTPS URL. Configuration and routing never require a live endpoint.
    saved = {}
    for entry in client.get(CATALOG).json()["presets"]:
        if entry["baseModel"] != "Qwen/Qwen2.5-14B-Instruct":
            continue
        response = client.post(CONFIG, json={"presetId": entry["presetId"], "baseUrl": APPROVED_COMPAT_BASE + "/"})
        assert response.status_code == 200, response.text
        preview = response.json()
        assert preview["recommendedTemperature"] == entry["recommendedTemperature"]
        config = preview["serviceConfig"]
        assert config["baseUrl"] == APPROVED_COMPAT_BASE and config["model"] == entry["vllmServedModelName"]
        assert config["provider"] == "compatible" and config["maxOutputTokens"] == entry["recommendedMaxOutputTokens"]
        assert set(config) == {"label", "provider", "baseUrl", "model", "maxOutputTokens", "capabilities"}
        created = client.post("/api/services", json={
            **config, "apiKey": "unit-test-key-only", "idempotencyKey": str(uuid4()),
        })
        assert created.status_code == 201, created.text
        saved[entry["presetId"]] = created.json()
    assert len(saved) == 5

    plan = client.get(HYBRID).json()["plan"]
    assert plan["default"]["roleBinding"] == "all_roles" and plan["default"]["selection"] == "frontier"
    assert plan["roles"]["reviewer"]["model"] == "evix-critic-v2-14b"
    assert plan["steps"]["writing.draft_report"]["model"] == "evix-humanizer-14b"
    assert plan["steps"]["survey.design_questionnaire"]["model"] == "evix-core-14b"
    silicon = plan["siliconPretest"]
    assert silicon["model"] == "evix-silicon-14b"
    assert "evix_synthetic_reference_benchmark" in silicon["provenanceWarning"]
    assert "research" in saved[silicon["presetId"]]["capabilities"]

    # Verify that the recommendations address real workflow keys and that every
    # selected service has the capability freeze_model_bindings enforces.
    def selection(entry):
        row = saved[entry["presetId"]]
        return {"serviceId": row["id"], "revision": row["revision"]}

    by_id = {svc["id"]: SimpleNamespace(**svc, deleted=False) for svc in saved.values()}
    model_plan = {
        "schemaVersion": 1, "default": selection(plan["default"]["alternative"]),
        "roles": {role: selection(entry) for role, entry in plan["roles"].items()},
        "steps": {step: selection(entry) for step, entry in plan["steps"].items()},
    }
    frozen = freeze_model_bindings(model_plan, owner_id=str(uuid4()), task_type="full_research", resolve_service=by_id.get)
    assert frozen["steps"]["research.design_research"]["serviceId"] == model_plan["default"]["serviceId"]
    assert frozen["steps"]["reviewer.check_evidence"]["serviceId"] == model_plan["roles"]["reviewer"]["serviceId"]


@pytest.mark.parametrize("changes,code", [
    ({"presetId": "missing"}, "unknown_neural_preset"),
    ({"presetId": "evix-writer-32b-flagship"}, "unknown_neural_preset"),
    ({"presetId": "evix-aigc-detector"}, "unsupported_model_service"),
    ({"presetId": "evix-reranker-v2-m3"}, "unsupported_model_service"),
    ({"baseUrl": "http://localhost:8000/v1"}, "destination_not_allowed"),
    ({"baseUrl": "https://unlisted.example.test/v1"}, "destination_not_allowed"),
    ({"baseUrl": "https://user:private@dummy.example/v1"}, "destination_not_allowed"),
    ({"maxOutputTokens": 64}, "invalid_input"),
    ({"maxOutputTokens": True}, "invalid_input"),
    ({"apiKey": "unexpected-key"}, "invalid_input"),
])
def test_neural_preview_rejects_invalid_config(client, changes, code):
    response = client.post(CONFIG, json={"presetId": "evix-silicon-14b", "baseUrl": APPROVED_COMPAT_BASE, **changes})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == code
    assert "private@" not in response.text and "unexpected-key" not in response.text


def test_preset_endpoints_require_session_and_config_post_requires_csrf(shared_svc_env, client):
    with TestClient(shared_svc_env["app"]) as anonymous:
        assert anonymous.get(CATALOG).status_code == 401
        assert anonymous.get(HYBRID).status_code == 401
        assert anonymous.post(CONFIG, json={}).status_code == 401
    denied = client.post(CONFIG, json={}, headers={"x-csrf-token": ""})
    assert denied.status_code == 403 and denied.json()["error"]["code"] == "csrf_required"


@pytest.mark.postgres
def test_saved_preset_is_private_and_idempotent_in_postgres(harness, settings):
    settings.compatible_bases.append(APPROVED_COMPAT_BASE)
    _, login, _, provider = harness
    owner, _ = login()
    other, _ = login("b@example.test")
    preview = owner.post(CONFIG, json={"presetId": "evix-core-14b-flagship", "baseUrl": APPROVED_COMPAT_BASE})
    assert preview.status_code == 200
    body = {**preview.json()["serviceConfig"], "apiKey": "synthetic-private-key", "idempotencyKey": str(uuid4())}
    created = owner.post("/api/services", json=body)
    assert created.status_code == 201 and created.json()["model"] == "evix-core-14b"
    assert owner.post("/api/services", json=body).json() == created.json()
    assert owner.get("/api/services").json()["services"] == [created.json()]
    assert other.get("/api/services").json()["services"] == []
    assert body["apiKey"] not in created.text and provider.calls == 0
