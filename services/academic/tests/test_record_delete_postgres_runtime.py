"""Academic record deletion on a throwaway PostgreSQL cluster, as the runtime role.

Covers the in-use and stale-revision refusals, the period revision step, reference cleanup and
the append-only activity event.
"""

import pytest
from classync_contracts.academic import (
    AcademicProgram,
    AcademicSubject,
    PeriodArchive,
    PeriodCreate,
    RecordWrite,
)
from classync_contracts.identity import VerifiedPrincipal
from classync_persistence.database import transaction
from classync_persistence.membership_changes import audit_actor
from classync_persistence.memberships import identity_context

from services.academic.app.postgres_repository import PostgresAcademicRepository
from services.academic.app.record_rules import AcademicError
from services.testing.postgres_cluster import cluster, execute, provision  # noqa: F401

TENANT, PROJECT, ADMIN = "cdm", "demo-classsync-delete", "admin-uid"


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
    repository = PostgresAcademicRepository(
        engine("runtime"), tenant_id=TENANT, firebase_project_id=PROJECT,
        principal=VerifiedPrincipal(uid=ADMIN),
    )
    try:
        yield repository, engine
    finally:
        for item in provisioned.engines.values():
            item.dispose()


def new_period(repository):
    period = repository.create_period(
        PeriodCreate(title="Delete check", include_cdm_catalog=False)
    ).period.id
    for record in (
        AcademicProgram(id="prog-a", acronym="DEMO", name="Demo program", institute="ICS"),
        AcademicSubject(id="subj-a", code="D-1", name="Demo subject", program_ids=["prog-a"]),
    ):
        repository.save(period, record.kind, record.id,
                        RecordWrite(expected_revision=0, record=record))
    return period


def entered(snapshot):
    """Record ids other than the scheduling rules every new period starts with."""
    return sorted(entry.record.id for entry in snapshot.records if entry.record.id != "rules")


def refused(call, status, code):
    with pytest.raises(AcademicError) as error:
        call()
    assert (error.value.status, error.value.code) == (status, code)


def test_runtime_role_deletes_only_unreferenced_current_records(world):
    repository, engine = world
    period = new_period(repository)
    before = repository.snapshot(period).period.revision

    refused(lambda: repository.delete(period, "programs", "prog-a", 1), 409, "record_in_use")
    refused(lambda: repository.delete(period, "subjects", "subj-a", 2), 409,
            "academic_version_conflict")
    assert repository.snapshot(period).period.revision == before

    after = repository.delete(period, "subjects", "subj-a", 1)
    assert entered(after) == ["prog-a"]
    assert after.period.revision == before + 1
    # The subject's reference went with it, so the program is no longer in use.
    assert entered(repository.delete(period, "programs", "prog-a", 1)) == []
    refused(lambda: repository.delete(period, "subjects", "subj-a", 1), 404, "record_not_found")

    with transaction(engine("boot")) as db:
        events = execute(
            db,
            "SELECT entity_type FROM classsync_scheduling.administrator_activity "
            "WHERE period_id=:period AND event_type='academic.record.deleted' ORDER BY 1",
            period=period,
        ).scalars().all()
    assert events == ["programs", "subjects"]


def test_an_archived_period_refuses_deletion(world):
    repository, _ = world
    period = new_period(repository)
    revision = repository.snapshot(period).period.revision
    repository.archive_period(period, PeriodArchive(expected_revision=revision))
    refused(lambda: repository.delete(period, "subjects", "subj-a", 1), 409, "period_archived")
    assert entered(repository.snapshot(period)) == ["prog-a", "subj-a"]
