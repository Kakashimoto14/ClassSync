"""Gateway read cache: authorized, per-user, short-lived, dropped by any mutation."""

from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

from services.gateway.app import main
from services.gateway.app.read_cache import CachedRead, GatewayReadCache

HEADERS = {"Authorization": "Bearer e30.e30.synthetic-signature"}


class Clock:
    now = 1000.0

    def __call__(self):
        return self.now


@pytest.fixture
def downstream(monkeypatch):
    """Stand in for the Academic/Scheduling services; counts what actually reaches them."""
    calls = []
    state = {"status": 200, "body": {"periods": [{"id": "p1"}]}}

    class FakeClient:
        def __init__(self, *a, **k):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def request(self, method, url, **kwargs):
            calls.append((method, url))
            return httpx.Response(state["status"], json=state["body"])

    monkeypatch.setattr(main.httpx, "AsyncClient", FakeClient)
    monkeypatch.setattr(main, "read_cache", GatewayReadCache(ttl_seconds=20.0))
    return calls, state


def test_a_repeated_authorized_read_reaches_the_service_once(identity_adapters, downstream):
    calls, _ = downstream
    identity_adapters(main, "administrator")
    client = TestClient(main.app)
    first = client.get("/api/v1/academic/periods", headers=HEADERS)
    second = client.get("/api/v1/academic/periods", headers=HEADERS)
    assert first.status_code == second.status_code == 200
    assert first.json() == second.json()
    assert first.headers["X-ClassSync-Cache"] == "miss"
    assert second.headers["X-ClassSync-Cache"] == "hit"
    assert len(calls) == 1


def test_one_users_cached_read_is_never_served_to_another(identity_adapters, downstream):
    calls, _ = downstream
    client = TestClient(main.app)
    identity_adapters(main, "administrator", uid="admin-one")
    client.get("/api/v1/academic/periods", headers=HEADERS)
    identity_adapters(main, "administrator", uid="admin-two")
    other = client.get("/api/v1/academic/periods", headers=HEADERS)
    assert other.headers["X-ClassSync-Cache"] == "miss"
    assert len(calls) == 2


def test_a_cache_hit_still_requires_current_authorization(identity_adapters, downstream):
    calls, _ = downstream
    client = TestClient(main.app)
    identity_adapters(main, "administrator")
    assert client.get("/api/v1/academic/periods", headers=HEADERS).status_code == 200
    # Same cached path, but the caller is now only a Student: denied before the cache is asked.
    identity_adapters(main, "student")
    assert client.get("/api/v1/academic/periods", headers=HEADERS).status_code == 403
    assert client.get("/api/v1/academic/periods").status_code == 401
    assert len(calls) == 1


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("PUT", "/api/v1/academic/periods/{p}/records/subjects/s1", {"x": 1}),
        ("POST", "/api/v1/academic/periods/{p}/roster", {"x": 1}),
        ("DELETE", "/api/v1/academic/periods/{p}/records/subjects/s1", None),
    ],
)
def test_any_mutation_drops_cached_reads_at_once(identity_adapters, downstream, method, path, body):
    calls, _ = downstream
    identity_adapters(main, "administrator")
    client = TestClient(main.app)
    period = uuid4()
    client.get("/api/v1/academic/periods", headers=HEADERS)
    client.request(method, path.format(p=period), headers=HEADERS, json=body)
    again = client.get("/api/v1/academic/periods", headers=HEADERS)
    assert again.headers["X-ClassSync-Cache"] == "miss"


def test_failed_reads_and_audit_trails_are_never_stored(identity_adapters, downstream):
    calls, state = downstream
    identity_adapters(main, "administrator")
    client = TestClient(main.app)
    state["status"], state["body"] = 503, {"error": {"code": "x", "message": "down"}}
    client.get("/api/v1/academic/periods", headers=HEADERS)
    state["status"], state["body"] = 200, {"events": []}
    client.get("/api/v1/academic/periods", headers=HEADERS)
    assert len(calls) == 2  # the error was not remembered
    audit = f"/api/v1/timetables/audit/{uuid4()}"
    client.get(audit, headers=HEADERS)
    client.get(audit, headers=HEADERS)
    assert len(calls) == 4  # audit reads always reach the service


def test_cache_entries_expire_and_a_racing_mutation_blocks_storing():
    clock = Clock()
    cache = GatewayReadCache(ttl_seconds=20.0, clock=clock)
    key = cache.key("t", "u", "administrator", "/api/v1/academic/periods", "")
    cache.put(key, cache.generation("t"), CachedRead(200, {"a": 1}), 10)
    assert cache.get(key).payload == {"a": 1}
    clock.now += 21
    assert cache.get(key) is None
    started = cache.generation("t")
    cache.invalidate("t")  # a mutation overlapped the read
    assert cache.put(key, started, CachedRead(200, {"stale": True}), 10) is False
    assert cache.get(key) is None
    assert cache.put(key, cache.generation("t"), CachedRead(200, {}), 2_000_000) is False


def test_invalidation_is_per_tenant_and_the_allowlist_is_narrow():
    cache = GatewayReadCache()
    mine = cache.key("t1", "u", "administrator", "/api/v1/academic/periods", "")
    theirs = cache.key("t2", "u", "administrator", "/api/v1/academic/periods", "")
    for key in (mine, theirs):
        cache.put(key, 0, CachedRead(200, {}), 1)
    cache.invalidate("t1")
    assert cache.get(mine) is None and cache.get(theirs) is not None
    assert cache.key("t", "u", "r", "/p", "b=2&a=1") == cache.key("t", "u", "r", "/p", "a=1&b=2")
    assert cache.cacheable("GET", "/api/v1/scheduling/drafts")
    assert cache.cacheable("GET", f"/api/v1/scheduling/academic/{uuid4()}/readiness")
    assert not cache.cacheable("POST", "/api/v1/scheduling/drafts")
    assert not cache.cacheable("GET", f"/api/v1/timetables/audit/{uuid4()}")
    assert not cache.cacheable("GET", f"/api/v1/timetables/history/{uuid4()}")
    assert not cache.cacheable("GET", f"/api/v1/timetables/events/{uuid4()}")
    assert not cache.cacheable("GET", "/api/v1/academic/sandbox/periods")
    assert not cache.cacheable("GET", "/api/v1/academic/periods/../secrets")
