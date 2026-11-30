"""A finished temporary upload must release its monitor even if a probe consumes cancellation."""

import asyncio

import pytest

from evix_api.uploads import sav, submission
from tests import test_submission_preflight_api as preflight_cases
from tests import test_survey_import_api as sav_cases


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", ["submission", "sav"])
async def test_finished_upload_stops_disconnect_monitor(kind, settings, monkeypatch):
    raw = b"synthetic upload"
    events = [{"type": "http.request", "body": raw, "more_body": False}]
    if kind == "submission":
        service = submission.TemporarySubmissionPreflights(settings)
        request = preflight_cases.request(events)
        receipt = preflight_cases.result(raw)
        module, parser_name = submission.submission_preflight, "audit_bytes"
    else:
        service = sav.TemporarySavImports(settings)
        request = sav_cases.request_with_events(events)
        receipt = sav_cases.result()
        module, parser_name = sav.survey_import, "parse_sav_bytes"

    entered = asyncio.Event()
    calls = 0
    stopped = False

    async def probe():
        nonlocal calls, stopped
        calls += 1
        if calls > 1:
            return True  # Even the old loop terminates; the count exposes the extra poll.
        entered.set()
        try:
            await asyncio.wait_for(asyncio.Event().wait(), timeout=2)
        except asyncio.CancelledError:
            stopped = True
        return False

    async def parse(content, **kwargs):
        assert content == raw
        await asyncio.wait_for(entered.wait(), timeout=2)
        return receipt

    authorizations = []

    def authorize(req, *, charge):
        assert req is request
        authorizations.append(charge)
        return "fixture-user"

    def reauthorize(req, user_id):
        assert req is request and user_id == "fixture-user"
        authorizations.append("rechecked")

    monkeypatch.setattr(request, "is_disconnected", probe)
    monkeypatch.setattr(module, parser_name, parse)
    response = await asyncio.wait_for(service.convert(request, authorize, reauthorize), timeout=4)
    assert response.status_code == 200 and stopped and calls == 1
    assert authorizations == [False, True, "rechecked"]
    assert not service._users and not service._parsers and not service._operations
