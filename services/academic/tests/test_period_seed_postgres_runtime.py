"""Seeding a new period with the supplied catalog costs a fixed number of statements.

Each statement is a cross-region round trip in the hosted layout. Writing the 63 catalog
records one at a time took about 300 of them and outran the gateway's 45 s wait, so the
Administrator saw "Academic service unavailable" while the period could still be committed.
"""

from collections import Counter
from uuid import uuid4

import pytest
from classync_contracts.academic import PeriodCreate, RecordWrite
from classync_contracts.identity import VerifiedPrincipal
from classync_persistence.database import transaction
from classync_persistence.membership_changes import audit_actor
from classync_persistence.memberships import identity_context
from sqlalchemy import event, text

from services.academic.app.postgres_repository import PostgresAcademicRepository
from services.academic.app.record_rules import AcademicError, adapter, initial_records
from services.testing.postgres_cluster import cluster, execute, provision  # noqa: F401

TENANT, PROJECT, ADMIN = "cdm", "demo-classsync-seed", "admin-uid"
# Context, administrator check, period insert, record batch, reference batch, revision bump
# and the two snapshot reads, with a little headroom. It must never scale with the catalog.
STATEMENT_CEILING = 12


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
        yield repository, runtime, engine("boot")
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


def one_record_at_a_time(repository, title):
    """The previous seeding path, kept here as the reference for identical results."""
    period_id = str(uuid4())
    with repository.session(write=True) as db:
        db.execute(
            text("INSERT INTO classsync_academic.period_metadata (tenant_id,owner_uid,id,title) "
                 "VALUES (:tenant,:owner,:period,:title)"),
            repository.params(period_id, title=title),
        )
        for record in initial_records(True):
            repository.write_in(db, period_id, RecordWrite(expected_revision=0, record=record))
    return repository.snapshot(period_id)


def stored(boot, period_id):
    with transaction(boot) as db:
        records = execute(
            db,
            "SELECT kind,id,revision,unique_label,updated_by,payload,checksum "
            "FROM classsync_academic.records WHERE period_id=:p ORDER BY kind,id",
            p=period_id,
        ).all()
        links = execute(
            db,
            "SELECT source_kind,source_id,target_kind,target_id "
            "FROM classsync_academic.record_references WHERE period_id=:p ORDER BY 1,2,3,4",
            p=period_id,
        ).all()
        audit = execute(
            db,
            "SELECT event_type,entity_type,revision "
            "FROM classsync_scheduling.administrator_activity WHERE period_id=:p",
            p=period_id,
        ).all()
    return [tuple(r) for r in records], [tuple(r) for r in links], Counter(map(tuple, audit))


def test_catalog_seeding_uses_a_fixed_number_of_statements(world):
    repository, engine, _ = world
    empty_body = PeriodCreate(title="Empty", include_cdm_catalog=False)
    seeded_body = PeriodCreate(title="Seeded", include_cdm_catalog=True)
    _, empty = statements(engine, lambda: repository.create_period(empty_body))
    seeded, full = statements(engine, lambda: repository.create_period(seeded_body))
    _, legacy = statements(engine, lambda: one_record_at_a_time(repository, "Legacy count"))
    print(f"\nPeriod creation statements: catalog {full}, empty {empty}, one-at-a-time {legacy}")
    assert len(seeded.records) == len(initial_records(True)) == 63
    assert full <= STATEMENT_CEILING
    assert full <= empty + 1  # only the reference batch is added, whatever the catalog size
    assert legacy > 5 * full


def test_batched_seeding_stores_exactly_what_one_record_at_a_time_stored(world):
    repository, _, boot = world
    batched = repository.create_period(PeriodCreate(title="Batched", include_cdm_catalog=True))
    reference = one_record_at_a_time(repository, "Reference")
    # Same final revision: one bump per record before, one bump by the same total now.
    assert batched.period.revision == reference.period.revision
    assert [r.record for r in batched.records] == [r.record for r in reference.records]
    new_records, new_links, new_audit = stored(boot, batched.period.id)
    old_records, old_links, old_audit = stored(boot, reference.period.id)
    # Same payload bytes, SHA-256 checksums, labels, revisions and author.
    assert new_records == old_records
    assert new_links == old_links and new_links  # room program references survive
    # Row-level audit triggers fire once per record either way.
    assert new_audit == old_audit
    assert new_audit[("academic.record.created", "resources", 1)] == 53


def test_an_invalid_seed_record_rolls_back_the_whole_period(world):
    repository, _, boot = world
    with transaction(boot) as db:
        before = execute(db, "SELECT count(*) FROM classsync_academic.period_metadata").scalar()
    section = adapter.validate_python({
        "kind": "sections", "id": "sec-orphan", "program_id": "no-such-program",
        "period_id": "placeholder", "year_level": 1, "section_letter": "A",
    })
    period_id = str(uuid4())
    with pytest.raises(AcademicError) as raised:
        with repository.session(write=True) as db:
            db.execute(
                text("INSERT INTO classsync_academic.period_metadata "
                     "(tenant_id,owner_uid,id,title) VALUES (:tenant,:owner,:period,'Orphan')"),
                repository.params(period_id),
            )
            repository.seed_new_period(
                db, period_id, [section.model_copy(update={"period_id": period_id})],
                "institutional",
            )
    assert raised.value.code == "missing_reference"
    with transaction(boot) as db:
        after = execute(db, "SELECT count(*) FROM classsync_academic.period_metadata").scalar()
    assert after == before
