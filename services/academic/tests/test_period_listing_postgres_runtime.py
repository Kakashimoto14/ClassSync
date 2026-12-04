"""Listing periods costs a fixed number of database statements, however many periods exist.

Each statement is a cross-region round trip in the hosted layout, so a per-period query made
the Administrator's first screen wait many seconds.
"""

import pytest
from classync_contracts.academic import PeriodCreate
from classync_contracts.identity import VerifiedPrincipal
from classync_persistence.database import transaction
from classync_persistence.membership_changes import audit_actor
from classync_persistence.memberships import identity_context
from sqlalchemy import event

from services.academic.app.postgres_repository import PostgresAcademicRepository
from services.testing.postgres_cluster import cluster, execute, provision  # noqa: F401

TENANT, PROJECT, ADMIN = "cdm", "demo-classsync-listing", "admin-uid"


@pytest.fixture(scope="module")
def world(cluster):  # noqa: F811
    provisioned = provision(cluster)
    engine = provisioned.engine
    with transaction(engine("boot")) as db:
        execute(db, "INSERT INTO classsync_identity.tenants VALUES (:t,:p)", t=TENANT, p=PROJECT)
        identity_context(db, tenant_id=TENANT, uid=ADMIN)
        audit_actor(db, VerifiedPrincipal(uid="synthetic-provisioner"))
        execute(db, "INSERT INTO classsync_identity.people(tenant_id,id) VALUES (:t,'p-admin')",
                t=TENANT)
        execute(db, "INSERT INTO classsync_identity.memberships "
                    "(tenant_id,uid,person_id,roles,state,revision) VALUES "
                    "(:t,:u,'p-admin',ARRAY['administrator'],'active',1)", t=TENANT, u=ADMIN)
    runtime = engine("runtime")
    repository = PostgresAcademicRepository(
        runtime, tenant_id=TENANT, firebase_project_id=PROJECT,
        principal=VerifiedPrincipal(uid=ADMIN),
    )
    try:
        yield repository, runtime
    finally:
        for item in provisioned.engines.values():
            item.dispose()


def statements(engine, call):
    seen = []
    listener = lambda *args: seen.append(args[2])  # noqa: E731
    event.listen(engine, "before_cursor_execute", listener)
    try:
        result = call()
    finally:
        event.remove(engine, "before_cursor_execute", listener)
    return result, len(seen)


def test_period_listing_uses_a_fixed_number_of_statements(world):
    repository, engine = world
    repository.create_period(PeriodCreate(title="Term 1", include_cdm_catalog=False))
    _, few = statements(engine, repository.periods)
    for number in range(2, 8):
        repository.create_period(PeriodCreate(title=f"Term {number}", include_cdm_catalog=False))
    listed, many = statements(engine, repository.periods)
    assert len(listed) == 7
    assert many == few
    assert many <= 3  # context, one joined query, and the first-use administrator check at most


def test_every_listed_period_keeps_its_calendar_and_order(world):
    repository, _ = world
    listed = repository.periods()
    assert [item.id for item in listed] == [
        item.id for item in sorted(listed, key=lambda p: p.created_at, reverse=True)
    ]
    for item in listed:
        assert repository.snapshot(item.id).period == item
