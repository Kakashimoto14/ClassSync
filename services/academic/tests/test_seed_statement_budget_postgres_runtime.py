"""The all-program defense seed costs a bounded number of statements on PostgreSQL.

Each statement is a cross-region round trip when the seed runs against a hosted database.
Re-reading the whole period after every record write made the run quadratic: a first
Neon seed sat in one open transaction for 20 minutes before it was stopped and rolled back.
"""

from collections import Counter

from classync_contracts.identity import VerifiedPrincipal
from classync_persistence.database import transaction
from classync_persistence.membership_changes import audit_actor
from classync_persistence.memberships import identity_context
from sqlalchemy import event

from scripts.seed_campus_data import PERIOD_ID, apply_seed
from services.academic.app.postgres_repository import PostgresAcademicRepository
from services.testing.postgres_cluster import cluster, execute, provision  # noqa: F401

TENANT, PROJECT, ADMIN = "cdm", "demo-classsync-seed-budget", "admin-uid"
# Measured 2026-12-09: 1854 first run, 9 rerun. What remains goes through the app's own
# write_in path: the 41 room updates and the one constraints write, which binds 432 student
# cohorts at two statements each. New records, students and faculty identities are batched.
FIRST_RUN_CEILING = 2000
RERUN_CEILING = 30


def test_seed_statements_stay_bounded_and_the_result_is_complete(cluster):  # noqa: F811
    provisioned = provision(cluster)
    engine = provisioned.engine
    try:
        with transaction(engine("boot")) as db:
            execute(db, "INSERT INTO classsync_identity.tenants VALUES (:t,:p)",
                    t=TENANT, p=PROJECT)
            identity_context(db, tenant_id=TENANT, uid=ADMIN)
            audit_actor(db, VerifiedPrincipal(uid="synthetic-provisioner"))
            execute(db, "INSERT INTO classsync_identity.people(tenant_id,id) "
                        "VALUES (:t,'p-admin')", t=TENANT)
            execute(db, "INSERT INTO classsync_identity.memberships "
                        "(tenant_id,uid,person_id,roles,state,revision) VALUES "
                        "(:t,:u,'p-admin',ARRAY['administrator'],'active',1)",
                    t=TENANT, u=ADMIN)
        operator = engine("operator")
        repository = PostgresAcademicRepository(
            operator, tenant_id=TENANT, firebase_project_id=PROJECT,
            principal=VerifiedPrincipal(uid=ADMIN),
        )
        seen = []
        listener = lambda *args: seen.append(args[2])  # noqa: E731
        event.listen(operator, "before_cursor_execute", listener)
        try:
            first = apply_seed(repository)
            first_count = len(seen)
            shapes = Counter(" ".join(sql.split())[:70] for sql in seen)
            print("\nMost frequent first-run statements:")
            for shape, count in shapes.most_common(8):
                print(f"  {count:5} {shape}")
            seen.clear()
            second = apply_seed(repository)
            second_count = len(seen)
        finally:
            event.remove(operator, "before_cursor_execute", listener)
        print(f"\nSeed statements: first run {first_count}, rerun {second_count}")
        assert first[1] == 432 and first[0] > 0
        assert second == (0, 0)
        assert first_count <= FIRST_RUN_CEILING
        assert second_count <= RERUN_CEILING

        snapshot = repository.snapshot(PERIOD_ID)
        kinds = {}
        for entry in snapshot.records:
            kinds[entry.record.kind] = kinds.get(entry.record.kind, 0) + 1
        assert (kinds["offerings"], kinds["sections"], kinds["resources"]) == (247, 36, 53)
        assert kinds["faculty"] == 57
        # The column starts at 1, the calendar adds one, and each record write adds one, as
        # one write_in per record did: batching changes the statement count, not the revision.
        assert snapshot.period.revision == 1 + 1 + sum(e.revision for e in snapshot.records)
        with transaction(engine("boot")) as db:
            counts = execute(
                db,
                "SELECT (SELECT count(*) FROM classsync_identity.students WHERE tenant_id=:t),"
                " (SELECT count(*) FROM classsync_identity.faculty WHERE tenant_id=:t),"
                " (SELECT count(*) FROM classsync_academic.period_metadata"
                "  WHERE tenant_id=:t)",
                t=TENANT,
            ).one()
        assert tuple(counts) == (432, 57, 1)
    finally:
        for item in provisioned.engines.values():
            item.dispose()
