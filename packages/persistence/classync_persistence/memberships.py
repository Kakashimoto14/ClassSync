"""Current membership lookup with a short in-process cache for read requests.

A found membership is remembered for `MEMBERSHIP_TTL_SECONDS` so repeated reads do not pay a
cross-region round trip each. A missing membership is never cached, a change made in this
process drops the entry at once, and a change made by another process is visible within the TTL.
Every mutating request calls `invalidate` first, so a write always re-reads the database.
"""

import weakref

from classync_contracts.identity import MembershipSnapshot
from classync_contracts.token_verification import AdapterTrust
from sqlalchemy import Connection, Engine, text

from .database import transaction
from .ttl_cache import TTLCache

MEMBERSHIP_TTL_SECONDS = 30.0

_lookups: "weakref.WeakSet[PostgresMembershipLookup]" = weakref.WeakSet()
# (tenant, uid, project) -> True once the database confirmed an active Administrator.
_verified_admins: TTLCache[bool] = TTLCache(ttl_seconds=MEMBERSHIP_TTL_SECONDS, max_entries=512)


def administrator_recently_verified(tenant_id: str, uid: str, project: str) -> bool:
    """True when this process confirmed an active Administrator moments ago (reads only)."""
    return _verified_admins.get((tenant_id, uid, project)) is True


def remember_administrator(tenant_id: str, uid: str, project: str) -> None:
    _verified_admins.put((tenant_id, uid, project), True)


def invalidate_membership(tenant_id: str, uid: str) -> None:
    """Forget every cached fact about one membership; call after changing it in this process."""
    for lookup in list(_lookups):
        lookup.invalidate(tenant_id, uid)
    _verified_admins.discard_where(lambda key: key[0] == tenant_id and key[1] == uid)


def identity_context(
    connection: Connection, *, tenant_id: str, uid: str, project: str | None = None
):
    """Caller supplies server-bound tenant and verified UID, never request grants.

    `project` binds the verifier project in the same statement (one round trip, not two).
    """
    if not isinstance(tenant_id, str) or not tenant_id.strip():
        raise ValueError("Explicit tenant required")
    if not isinstance(uid, str) or not uid.strip():
        raise ValueError("Verified UID required")
    if project is None:
        connection.execute(text(
            "SELECT set_config('classsync.tenant_id', :tenant, true), "
            "set_config('classsync.uid', :uid, true)"
        ), {"tenant": tenant_id, "uid": uid})
        return
    connection.execute(text(
        "SELECT set_config('classsync.tenant_id', :tenant, true), "
        "set_config('classsync.uid', :uid, true), "
        "set_config('classsync.project_id', :project, true)"
    ), {"tenant": tenant_id, "uid": uid, "project": project})


class PostgresMembershipLookup:
    trust = AdapterTrust.AUTHORITATIVE

    def __init__(
        self, engine: Engine, *, firebase_project_id: str, ttl_seconds: float | None = None
    ):
        if not firebase_project_id or not firebase_project_id.strip():
            raise ValueError("Explicit verifier project binding required")
        self.engine = engine
        self.firebase_project_id = firebase_project_id
        ttl = MEMBERSHIP_TTL_SECONDS if ttl_seconds is None else ttl_seconds
        self.cache: TTLCache[MembershipSnapshot] | None = (
            TTLCache(ttl_seconds=ttl, max_entries=512) if ttl > 0 else None
        )
        _lookups.add(self)

    def invalidate(self, tenant_id: str, uid: str) -> None:
        if self.cache is not None:
            self.cache.discard((tenant_id, uid))

    def lookup_current(self, *, tenant_id: str, uid: str) -> MembershipSnapshot | None:
        # Outages propagate to the P2a authorization boundary as unavailable. Token claims and
        # sample data never stand in for the database; only a recent database answer is reused.
        key = (tenant_id, uid)
        if self.cache is not None:
            cached = self.cache.get(key)
            if cached is not None:
                return cached
        found = self._read(tenant_id, uid)
        if self.cache is not None:
            if found is not None:
                self.cache.put(key, found)
            else:
                self.cache.discard(key)
        return found

    def _read(self, tenant_id: str, uid: str) -> MembershipSnapshot | None:
        with transaction(self.engine) as connection:
            identity_context(connection, tenant_id=tenant_id, uid=uid)
            row = connection.execute(text("""
                SELECT m.tenant_id, m.uid, m.person_id, m.student_id, m.faculty_id,
                       m.roles, m.state, m.revision
                FROM classsync_identity.memberships m
                JOIN classsync_identity.tenants t ON t.id = m.tenant_id
                WHERE m.tenant_id = :tenant AND m.uid = :uid
                    AND t.firebase_project_id = :project
            """), {"tenant": tenant_id, "uid": uid, "project": self.firebase_project_id})
            membership = row.mappings().one_or_none()
            return MembershipSnapshot(**membership) if membership is not None else None
