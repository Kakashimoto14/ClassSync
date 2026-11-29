"""Deleting an academic record must reach the Academic service through the Gateway."""

from uuid import uuid4

import httpx
import pytest
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient

from services.academic.app import main as academic
from services.gateway.app import main

HEADERS = {"Authorization": "Bearer e30.e30.synthetic-signature"}


@pytest.fixture
def forwarded(monkeypatch):
    calls = []

    async def proxy(service, path, request):
        calls.append((service, request.method, path, dict(request.query_params)))
        return JSONResponse({"data": {"ok": True}})

    monkeypatch.setattr(main, "service_proxy", proxy)
    return calls


def record_path(period, kind="subjects", record="subject-a", scope=""):
    return f"/api/v1/academic/{scope}periods/{period}/records/{kind}/{record}"


def test_administrator_record_delete_is_forwarded_with_its_revision(identity_adapters, forwarded):
    identity_adapters(main, "administrator")
    path = record_path(uuid4())
    response = TestClient(main.app).delete(path, params={"expected_revision": 3}, headers=HEADERS)
    assert response.status_code == 200
    assert forwarded == [("academic", "DELETE", path, {"expected_revision": "3"})]


@pytest.mark.parametrize("role", ["teacher", "student"])
def test_non_administrators_cannot_delete_records(identity_adapters, forwarded, role):
    identity_adapters(main, role)
    response = TestClient(main.app).delete(
        record_path(uuid4()), params={"expected_revision": 1}, headers=HEADERS
    )
    assert response.status_code == 403
    assert forwarded == []


def test_anonymous_record_delete_is_denied(identity_adapters, forwarded):
    identity_adapters(main, "administrator")
    response = TestClient(main.app).delete(record_path(uuid4()), params={"expected_revision": 1})
    assert response.status_code == 401
    assert forwarded == []


@pytest.mark.parametrize(
    ("kind", "record"), [("users", "x"), ("subjects", ".hidden"), ("subjects", "a" * 81)]
)
def test_malformed_delete_targets_are_rejected_before_forwarding(
    identity_adapters, forwarded, kind, record
):
    identity_adapters(main, "administrator")
    response = TestClient(main.app).delete(
        record_path(uuid4(), kind, record), params={"expected_revision": 1}, headers=HEADERS
    )
    assert response.status_code == 422
    assert forwarded == []


def test_sandbox_record_delete_needs_the_local_sandbox_flag(forwarded, monkeypatch):
    monkeypatch.setattr(main.settings, "enable_scheduling_sandbox", False)
    response = TestClient(main.app).delete(
        record_path(uuid4(), scope="sandbox/"), params={"expected_revision": 1}
    )
    assert response.status_code == 403
    assert forwarded == []


@pytest.fixture
def chain(monkeypatch, tmp_path):
    """The real Gateway calling the real Academic application over its sandbox store."""
    for settings in (main.settings, academic.settings):
        monkeypatch.setattr(settings, "classsync_env", "development")
        monkeypatch.setattr(settings, "enable_scheduling_sandbox", True)
        monkeypatch.setattr(settings, "cloud_run_iam_enabled", False)
    monkeypatch.setattr(academic.settings, "academic_database_path", str(tmp_path / "a.sqlite3"))
    real_client = httpx.AsyncClient

    def in_process(**options):
        return real_client(transport=httpx.ASGITransport(app=academic.app), **options)

    monkeypatch.setattr(main.httpx, "AsyncClient", in_process)
    return TestClient(main.app)


def test_a_record_can_be_deleted_end_to_end(chain):
    base = "/api/v1/academic/sandbox/periods"
    created = chain.post(base, json={"title": "Delete check", "include_cdm_catalog": False})
    assert created.status_code == 201, created.text
    period = created.json()["data"]["period"]["id"]

    def save(kind, record):
        path = record_path(period, kind, record["id"], scope="sandbox/")
        response = chain.put(path, json={"expected_revision": 0, "record": record})
        assert response.status_code == 200, response.text
        return path

    program = save(
        "programs",
        {"kind": "programs", "id": "prog-a", "acronym": "DEMO", "name": "Demo",
         "institute": "ICS"},
    )
    subject = save(
        "subjects",
        {"kind": "subjects", "id": "subj-a", "code": "D-1", "name": "Demo subject",
         "program_ids": ["prog-a"]},
    )

    referenced = chain.delete(program, params={"expected_revision": 1})
    assert referenced.status_code == 409
    assert referenced.json()["error"]["code"] == "record_in_use"
    stale = chain.delete(subject, params={"expected_revision": 9})
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "academic_version_conflict"

    removed = chain.delete(subject, params={"expected_revision": 1})
    assert removed.status_code == 200, removed.text
    remaining = {entry["record"]["id"] for entry in removed.json()["data"]["records"]}
    assert "subj-a" not in remaining and "prog-a" in remaining
    assert chain.delete(program, params={"expected_revision": 1}).status_code == 200
    assert chain.delete(subject, params={"expected_revision": 1}).status_code == 404
