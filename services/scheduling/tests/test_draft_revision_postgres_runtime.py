"""Real PostgreSQL runtime tests for atomic draft revisions and run-to-revision persistence."""

from uuid import uuid4

import pytest
from classync_contracts.identity import VerifiedPrincipal
from classync_persistence.academic_periods import PostgresAcademicPeriods
from classync_persistence.database import transaction
from classync_persistence.membership_changes import audit_actor
from classync_persistence.memberships import identity_context
from sqlalchemy import text

from services.scheduling.app.draft_rules import DraftError
from services.scheduling.app.engine import generate_week
from services.scheduling.app.postgres_draft_repository import PostgresDraftRepository
from services.scheduling.tests.test_engine import tiny
from services.testing.postgres_cluster import cluster, execute, provision  # noqa: F401

TENANT, PROJECT = "cdm", "demo-classsync-revisions"
ADMIN_A, ADMIN_B = "admin-rev-a", "admin-rev-b"


@pytest.fixture(scope="module")
def world(cluster):  # noqa: F811
    provisioned = provision(cluster)
    engine = provisioned.engine
    with transaction(engine("boot")) as db:
        for table in ("solver_runs", "drafts"):
            execute(db, f"GRANT INSERT ON classsync_scheduling.{table} TO runtime")
        execute(db, "INSERT INTO classsync_identity.tenants VALUES (:t,:p)", t=TENANT, p=PROJECT)
        for idx, uid in enumerate((ADMIN_A, ADMIN_B), 1):
            identity_context(db, tenant_id=TENANT, uid=uid)
            audit_actor(db, VerifiedPrincipal(uid="synthetic-provisioner"))
            execute(
                db,
                "INSERT INTO classsync_identity.people(tenant_id,id) VALUES (:t,:p)",
                t=TENANT,
                p=f"p-rev-{idx}",
            )
            execute(
                db,
                "INSERT INTO classsync_identity.memberships "
                "(tenant_id,uid,person_id,roles,state,revision) VALUES "
                "(:t,:u,:p,ARRAY['administrator'],'active',1)",
                t=TENANT,
                u=uid,
                p=f"p-rev-{idx}",
            )

    def repo(uid=ADMIN_A):
        return PostgresDraftRepository(
            engine("runtime"),
            tenant_id=TENANT,
            firebase_project_id=PROJECT,
            principal=VerifiedPrincipal(uid=uid),
        )

    return engine, repo


def test_postgres_save_revision_is_atomic_idempotent_and_leaves_no_orphan_runs(world):
    engine, repo = world
    owner = repo(ADMIN_A)
    other = repo(ADMIN_B)

    period = PostgresAcademicPeriods(
        engine("boot"), tenant_id=TENANT, firebase_project_id=PROJECT
    ).create_for(VerifiedPrincipal(uid=ADMIN_A), title="Revision runtime test period")
    inputs = tiny(count=2).model_copy(update={"period_id": period.id})
    result = generate_week(inputs)
    assert result.solver_status in {"feasible", "optimal"}
    owner.remember_run(inputs, result)

    # Server-held run can be read by its owner and is hidden from another Administrator under RLS.
    loaded_inputs, loaded_result = owner.get_run(result.run_id)
    assert loaded_result.run_id == result.run_id
    assert loaded_inputs.period_id == inputs.period_id
    with pytest.raises(DraftError) as denied:
        other.get_run(result.run_id)
    assert denied.value.status == 404

    # First save_revision persists both solver_runs and drafts atomically.
    revised_result = result.model_copy(update={"run_id": str(uuid4())})
    saved, created = owner.save_revision(
        inputs=inputs,
        result=revised_result,
        title="Manual Revision v2",
        idempotency_key="pg-revision-retry-key-1",
    )
    assert created is True

    with transaction(engine("boot")) as db:
        runs_after_first = db.scalar(
            text(
                "SELECT count(*) FROM classsync_scheduling.solver_runs "
                "WHERE tenant_id=:t AND owner_uid=:u"
            ),
            {"t": TENANT, "u": ADMIN_A},
        )

    # Retrying with a fresh random run_id but the SAME idempotency_key + payload returns
    # the existing draft with created=False and inserts ZERO orphan solver_runs rows.
    retry_result = result.model_copy(update={"run_id": str(uuid4())})
    replayed, created_again = owner.save_revision(
        inputs=inputs,
        result=retry_result,
        title="Manual Revision v2",
        idempotency_key="pg-revision-retry-key-1",
    )
    assert created_again is False
    assert replayed.id == saved.id

    with transaction(engine("boot")) as db:
        runs_after_retry = db.scalar(
            text(
                "SELECT count(*) FROM classsync_scheduling.solver_runs "
                "WHERE tenant_id=:t AND owner_uid=:u"
            ),
            {"t": TENANT, "u": ADMIN_A},
        )
    assert runs_after_retry == runs_after_first

    # Reusing the same idempotency_key with a different title raises 409 idempotency_conflict.
    with pytest.raises(DraftError) as mismatch:
        owner.save_revision(
            inputs=inputs,
            result=result.model_copy(update={"run_id": str(uuid4())}),
            title="Changed title",
            idempotency_key="pg-revision-retry-key-1",
        )
    assert (mismatch.value.status, mismatch.value.code) == (409, "idempotency_conflict")
