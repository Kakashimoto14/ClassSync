"""The profile email sync on a throwaway PostgreSQL cluster, under forced row-level security.

The runtime role gets the hosted onboarding grants plus exactly `UPDATE (registered_email)` on
`classsync_identity.students`; without that column grant the sync fails closed with no change.
"""

from types import SimpleNamespace

import pytest
from classync_contracts.identity import VerifiedPrincipal
from classync_persistence.database import transaction
from classync_persistence.membership_changes import audit_actor
from classync_persistence.memberships import identity_context
from fastapi import HTTPException
from sqlalchemy import text

from services.gateway.app.onboarding_repository import OnboardingRepository
from services.testing.postgres_cluster import cluster, execute, provision  # noqa: F401

TENANT, PROJECT = "cdm", "demo-classsync-email-sync"
STUDENTS = (("uid-a", "p-a", "24-00001", "juan.old@gmail.com"),
            ("uid-b", "p-b", "24-00002", "maria.cruz@gmail.com"))


def principal(uid, email):
    return VerifiedPrincipal(uid=uid, email=email, email_verified=True)


@pytest.fixture(scope="module")
def world(cluster):  # noqa: F811
    provisioned = provision(cluster)
    engine = provisioned.engine
    with transaction(engine("boot")) as db:
        execute(db, "GRANT SELECT,INSERT,UPDATE ON classsync_identity.memberships TO runtime")
        execute(db, "GRANT SELECT ON classsync_identity.tenants,classsync_identity.students "
                    "TO runtime")
        execute(db, "INSERT INTO classsync_identity.tenants VALUES (:t,:p)", t=TENANT, p=PROJECT)
        audit_actor(db, VerifiedPrincipal(uid="synthetic-provisioner"))
        for uid, person, student, email in STUDENTS:
            identity_context(db, tenant_id=TENANT, uid=uid)
            execute(db, "INSERT INTO classsync_identity.people(tenant_id,id) VALUES (:t,:p)",
                    t=TENANT, p=person)
            execute(db, "INSERT INTO classsync_identity.students"
                        "(tenant_id,id,person_id,registered_email,enrollment_status) "
                        "VALUES (:t,:s,:p,:e,'active')", t=TENANT, s=student, p=person, e=email)
            execute(db, "INSERT INTO classsync_identity.memberships "
                        "(tenant_id,uid,person_id,student_id,roles,state,revision) VALUES "
                        "(:t,:u,:p,:s,ARRAY['student'],'active',1)",
                    t=TENANT, u=uid, p=person, s=student)
    try:
        yield SimpleNamespace(
            engine=engine,
            onboarding=OnboardingRepository(engine("runtime"), tenant=TENANT, project=PROJECT),
        )
    finally:
        for item in provisioned.engines.values():
            item.dispose()


def emails(world):
    with transaction(world.engine("boot")) as db:
        return dict(db.execute(text(
            "SELECT id,registered_email FROM classsync_identity.students ORDER BY id")).all())


def test_without_the_column_grant_the_sync_fails_closed(world):
    with pytest.raises(HTTPException) as refused:
        world.onboarding.sync_student_email(principal("uid-a", "juan.new@gmail.com"))
    assert refused.value.status_code == 503
    assert emails(world)["24-00001"] == "juan.old@gmail.com"


def test_with_the_column_grant_only_the_callers_own_record_changes(world):
    with transaction(world.engine("boot")) as db:
        execute(db, "GRANT UPDATE (registered_email) ON classsync_identity.students TO runtime")
    sync = world.onboarding.sync_student_email
    assert sync(principal("uid-a", "Juan.New@Gmail.com")) == {"status": "updated"}
    assert sync(principal("uid-a", "juan.new@gmail.com")) == {"status": "unchanged"}
    assert emails(world) == {"24-00001": "juan.new@gmail.com", "24-00002": "maria.cruz@gmail.com"}
    # Another student's address is refused and nothing changes.
    with pytest.raises(HTTPException) as taken:
        sync(principal("uid-b", "juan.new@gmail.com"))
    assert taken.value.status_code == 409
    assert emails(world)["24-00002"] == "maria.cruz@gmail.com"
    # An account with no student membership has no roster email to change.
    assert sync(principal("uid-nobody", "someone@gmail.com")) == {"status": "not_student"}
    # The grant is one column: the runtime role still cannot rewrite a student number.
    with pytest.raises(Exception, match="permission denied"):
        with transaction(world.engine("runtime")) as db:
            identity_context(db, tenant_id=TENANT, uid="uid-a", project=PROJECT)
            db.execute(text("UPDATE classsync_identity.students SET id='24-99999' "
                            "WHERE tenant_id=:t AND id='24-00001'"), {"t": TENANT})
