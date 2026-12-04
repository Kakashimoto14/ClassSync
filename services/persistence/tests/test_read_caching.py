"""Membership and pool caching: short, bounded, dropped on change, never for a write."""

from types import SimpleNamespace

import classync_persistence.memberships as memberships
import pytest
from classync_contracts.identity import MembershipSnapshot
from classync_contracts.models import UserRole
from classync_contracts.request_authorization import AuthorizationAdapters, request_identity
from classync_contracts.token_verification import AdapterTrust, VerifiedPrincipal
from classync_persistence import database
from classync_persistence.memberships import PostgresMembershipLookup, invalidate_membership
from classync_persistence.ttl_cache import TTLCache
from sqlalchemy.engine import URL


class Clock:
    now = 100.0

    def __call__(self):
        return self.now


def test_ttl_cache_expires_evicts_oldest_and_discards_by_predicate():
    clock = Clock()
    cache = TTLCache[int](ttl_seconds=10, max_entries=2, clock=clock)
    cache.put("a", 1)
    cache.put("b", 2)
    cache.put("c", 3)
    assert cache.get("a") is None and cache.get("b") == 2 and len(cache) == 2
    clock.now += 11
    assert cache.get("b") is None and cache.get("c") is None and len(cache) == 0
    cache.put(("t", "x"), 1)
    cache.put(("u", "x"), 1)
    assert cache.discard_where(lambda key: key[0] == "t") == 1
    assert cache.get(("u", "x")) == 1
    with pytest.raises(ValueError):
        TTLCache(ttl_seconds=0)


def snapshot(revision=1, roles=("administrator",)):
    return MembershipSnapshot(
        tenant_id="t", roles=frozenset(UserRole(r) for r in roles), state="active",
        revision=revision, uid="u",
    )


def lookup_with(reads, clock=None):
    lookup = PostgresMembershipLookup(None, firebase_project_id="project")
    if clock:
        lookup.cache = TTLCache(ttl_seconds=30, clock=clock)
    lookup._read = lambda tenant_id, uid: reads.pop(0)
    return lookup


def test_a_found_membership_is_reused_until_it_expires():
    clock, reads = Clock(), [snapshot(1), snapshot(2)]
    lookup = lookup_with(reads, clock)
    assert lookup.lookup_current(tenant_id="t", uid="u").revision == 1
    assert lookup.lookup_current(tenant_id="t", uid="u").revision == 1
    clock.now += 31
    assert lookup.lookup_current(tenant_id="t", uid="u").revision == 2


def test_a_missing_membership_is_never_cached_and_invalidation_forces_a_read():
    reads = [None, snapshot(1), snapshot(2)]
    lookup = lookup_with(reads)
    assert lookup.lookup_current(tenant_id="t", uid="u") is None
    assert lookup.lookup_current(tenant_id="t", uid="u").revision == 1
    invalidate_membership("t", "u")  # a change made in this process
    assert lookup.lookup_current(tenant_id="t", uid="u").revision == 2


def test_the_administrator_check_is_remembered_and_forgotten_with_the_membership():
    memberships.remember_administrator("t", "u", "p")
    assert memberships.administrator_recently_verified("t", "u", "p")
    assert not memberships.administrator_recently_verified("t", "u", "other-project")
    invalidate_membership("t", "u")
    assert not memberships.administrator_recently_verified("t", "u", "p")


class Verifier:
    trust = AdapterTrust.EMULATOR

    def verify(self, token):
        return VerifiedPrincipal(uid="u", email_verified=True)


def test_a_mutating_request_rereads_membership_but_a_get_may_reuse_it(monkeypatch):
    reads = [snapshot(1), snapshot(2), snapshot(3)]
    lookup = lookup_with(reads)
    lookup.trust = AdapterTrust.AUTHORITATIVE
    adapters = AuthorizationAdapters(Verifier(), lookup)
    settings = SimpleNamespace(
        classsync_env="test", enable_test_identity_adapters=True, institutional_tenant_id="t"
    )

    def ask(method):
        request = SimpleNamespace(
            method=method,
            headers={"Authorization": "Bearer e30.e30."},
            app=SimpleNamespace(state=SimpleNamespace(authorization_adapters=adapters)),
        )
        return request_identity(request, settings, UserRole.ADMINISTRATOR)

    assert ask("GET")["membership_revision"] == 1
    assert ask("GET")["membership_revision"] == 1  # served from the short cache
    assert ask("PUT")["membership_revision"] == 2  # a write always reads the database
    assert ask("GET")["membership_revision"] == 2


def test_only_idle_pooled_connections_are_pinged(monkeypatch):
    engine = database.postgres_engine(URL.create("postgresql+psycopg", database="never-opened"))
    ping, checkout = [], list(engine.pool.dispatch.checkout)[0]
    checkin = list(engine.pool.dispatch.checkin)[0]

    class Cursor:
        def execute(self, sql):
            ping.append(sql)

        def close(self):
            pass

    class Raw:
        broken = False

        def cursor(self):
            if self.broken:
                raise OSError("closed")
            return Cursor()

        def rollback(self):
            pass

    clock, record, raw = Clock(), SimpleNamespace(info={}), Raw()
    monkeypatch.setattr(database.time, "monotonic", clock)
    checkout(raw, record, None)  # a brand-new connection: nothing to test yet
    checkin(raw, record)
    clock.now += 5
    checkout(raw, record, None)
    assert ping == []  # used moments ago: trusted
    checkin(raw, record)
    clock.now += database.IDLE_PING_SECONDS + 1
    checkout(raw, record, None)
    assert ping == ["SELECT 1"]
    checkin(raw, record)
    clock.now += database.IDLE_PING_SECONDS + 1
    raw.broken = True
    with pytest.raises(database.DisconnectionError):
        checkout(raw, record, None)
