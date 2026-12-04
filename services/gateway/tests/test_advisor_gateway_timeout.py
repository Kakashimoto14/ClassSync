"""Gemini advice may use two 30-second attempts, so the gateway waits longer for it only."""

import pytest
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient

from services.gateway.app import main

HEADERS = {"Authorization": "Bearer e30.e30.synthetic-signature"}
DRAFT = "11111111-1111-1111-1111-111111111111"


@pytest.fixture
def waits(monkeypatch):
    seen = []

    async def proxy(service, path, request, timeout=45.0):
        seen.append((request.method, path.rsplit("/", 1)[-1], timeout))
        return JSONResponse({"data": {}})

    monkeypatch.setattr(main, "service_proxy", proxy)
    return seen


def test_advice_waits_longer_than_other_scheduling_calls(identity_adapters, waits):
    identity_adapters(main, "administrator")
    client = TestClient(main.app)
    for kind in ("health", "conflict"):
        path = f"/api/v1/scheduling/drafts/{DRAFT}/advisor/{kind}"
        assert client.post(path, headers=HEADERS, json={}).status_code == 200
    assert client.get("/api/v1/scheduling/drafts", headers=HEADERS).status_code == 200
    assert waits == [
        ("POST", "health", 90.0),
        ("POST", "conflict", 90.0),
        ("GET", "drafts", 45.0),
    ]


def test_the_advice_wait_fits_two_gemini_attempts_inside_the_vercel_limit():
    assert 2 * 30.0 < main.ADVISOR_TIMEOUT < 120.0
