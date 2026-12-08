"""Migration 0031 and the late-student publication path on a throwaway PostgreSQL cluster.

Covers upgrade and downgrade by the non-superuser owner, Administrator-only writes, Student
row-level isolation, that a late student reads exactly their section's classes through the
real projection, that no published version changes, append-only rows, idempotency and the
refusal to downgrade once a row exists. Only HTTP identity verification is replaced; every
statement is real.
"""

from datetime import timedelta
from types import SimpleNamespace

import pytest
from classync_contracts.academic import RosterStudentWrite
from classync_contracts.identity import MembershipAuthorizationError, VerifiedPrincipal
from classync_contracts.publication import PublicationCommand
from classync_contracts.scheduling import SaveDraftRequest
from classync_persistence import schema
from classync_persistence.database import transaction
from classync_persistence.membership_changes import audit_actor
from classync_persistence.memberships import identity_context
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from scripts.seed_campus_data import PERIOD_ID, apply_seed
from services.academic.app.postgres_repository import PostgresAcademicRepository
from services.scheduling.app.academic_input import academic_readiness
from services.scheduling.app.draft_rules import DraftError
from services.scheduling.app.engine import generate_week
from services.scheduling.app.postgres_draft_repository import PostgresDraftRepository
from services.scheduling.app.postgres_publication_repository import PostgresPublicationRepository
from services.testing.postgres_cluster import cluster, execute, provision  # noqa: F401

TENANT, PROJECT, ADMIN = "cdm", "demo-classsync-late", "admin-uid"
LATE, OTHER = "late-student-uid", "other-student-uid"
LATE_ID, OTHER_ID = "26-90001", "26-90002"
PREVIOUS, HEAD = "0030_facility_issue_reports", "0032_faculty_identity_provisioning"
TABLE = "classsync_scheduling.publication_late_enrollments"


def _member(engine, uid, person, role, student=None, *, on_roster=False):
    with transaction(engine("boot")) as db:
        identity_context(db, tenant_id=TENANT, uid=uid)
        audit_actor(db, VerifiedPrincipal(uid="synthetic-provisioner"))
        if on_roster:
            # The roster already created this student's identity; link the account to it.
            person = db.scalar(text(
                "SELECT person_id FROM classsync_identity.students "
                "WHERE tenant_id=:t AND id=:s"), {"t": TENANT, "s": student})
        else:
            execute(db, "INSERT INTO classsync_identity.people(tenant_id,id) VALUES (:t,:p)",
                    t=TENANT, p=person)
        if student and not on_roster:
            execute(db, "INSERT INTO classsync_identity.students(tenant_id,id,person_id) "
                        "VALUES (:t,:s,:p)", t=TENANT, s=student, p=person)
        execute(db, "INSERT INTO classsync_identity.memberships "
                    "(tenant_id,uid,person_id,student_id,roles,state,revision) VALUES "
                    "(:t,:u,:p,:s,ARRAY[:r],'active',1)",
                t=TENANT, u=uid, p=person, s=student, r=role)


@pytest.fixture(scope="module")
def world(cluster):  # noqa: F811
    provisioned = provision(cluster)
    engine = provisioned.engine
    with transaction(engine("migrator")) as db:
        schema.migrate(db, target=PREVIOUS, downgrade=True)
    with transaction(engine("boot")) as db:
        assert db.scalar(text(f"SELECT to_regclass('{TABLE}')")) is None
        execute(db, "CREATE ROLE classsync_app NOLOGIN NOSUPERUSER NOBYPASSRLS")
        execute(db, "ALTER DEFAULT PRIVILEGES FOR ROLE migrator IN SCHEMA classsync_scheduling "
                    "GRANT ALL ON TABLES TO classsync_app")
    with transaction(engine("migrator")) as db:
        schema.migrate(db)
    with transaction(engine("boot")) as db:
        for table in ("solver_runs", "drafts", "published_versions"):
            execute(db, f"GRANT INSERT ON classsync_scheduling.{table} TO runtime")
        execute(db, "GRANT INSERT,UPDATE ON classsync_scheduling.publication_heads TO runtime")
        execute(db, "GRANT EXECUTE ON FUNCTION "
                    "classsync_scheduling.lock_publication_authority() TO runtime")
        # Exactly what the migration gives classsync_app.
        execute(db, f"GRANT SELECT,INSERT ON {TABLE} TO runtime")
        execute(db, "INSERT INTO classsync_identity.tenants VALUES (:t,:p)", t=TENANT, p=PROJECT)
    _member(engine, ADMIN, "p-admin", "administrator")

    def repository(user, kind, uid=ADMIN):
        return kind(engine(user), tenant_id=TENANT, firebase_project_id=PROJECT,
                    principal=VerifiedPrincipal(uid=uid))

    apply_seed(repository("operator", PostgresAcademicRepository))
    snapshot = repository("runtime", PostgresAcademicRepository).snapshot(PERIOD_ID)
    inputs = academic_readiness(snapshot).inputs
    result = generate_week(inputs)
    assert result.solver_status in {"feasible", "optimal"}
    drafts = repository("runtime", PostgresDraftRepository)
    drafts.remember_run(inputs, result)
    draft, _ = drafts.save(SaveDraftRequest(
        run_id=result.run_id, input_hash=result.input_hash, title="Late runtime",
        idempotency_key="late-runtime-draft",
    ))
    repository("runtime", PostgresPublicationRepository).publish(PublicationCommand(
        draft_id=draft.id, dataset="institutional", expected_version=0,
        expected_academic_revision=snapshot.period.revision,
        idempotency_key="late-runtime-publish", calendar=snapshot.period.calendar,
    ), commit=True)
    enrolled = {e.student_id for e in inputs.enrollments}
    assert LATE_ID not in enrolled and OTHER_ID not in enrolled
    section, other_section = sorted(inputs.sections, key=lambda item: item.id)[:2]
    offerings = {o.id for o in inputs.offerings if o.section_id == section.id}
    assert offerings
    # Late enrollment after publication: the roster gets the students first, as the drawer does.
    academic = repository("runtime", PostgresAcademicRepository)
    for student_id, placed in ((LATE_ID, section), (OTHER_ID, other_section)):
        academic.create_roster_student(PERIOD_ID, RosterStudentWrite(
            expected_period_revision=academic.snapshot(PERIOD_ID).period.revision,
            student_id=student_id, full_name="Late Runtime",
            email=f"late{student_id.replace('-', '')}@student.example.edu",
            year_level=placed.year_level or 1, section_id=placed.id, enrollment_status="active",
        ))
    _member(engine, LATE, "p-late", "student", LATE_ID, on_roster=True)
    _member(engine, OTHER, "p-other", "student", OTHER_ID, on_roster=True)
    try:
        yield SimpleNamespace(
            engine=engine, repository=repository, section=section.id, offerings=offerings,
            calendar=snapshot.period.calendar,
        )
    finally:
        for item in provisioned.engines.values():
            item.dispose()


def _calendar(world, student_id, uid):
    start = world.calendar.effective_start
    return world.repository("runtime", PostgresPublicationRepository, uid=uid).calendar(
        TENANT, "institutional", PERIOD_ID, start, start + timedelta(days=6),
        {"role": "student", "uid": uid, "student_id": student_id},
    )


def _versions(world):
    with transaction(world.engine("boot")) as db:
        return db.execute(text(
            "SELECT id,checksum,revision FROM classsync_scheduling.published_versions "
            "ORDER BY sequence"
        )).all()


def test_late_student_reads_only_their_section_and_nothing_else_changes(world):
    before = _versions(world)
    for uid, student in ((LATE, LATE_ID), (OTHER, OTHER_ID)):
        with pytest.raises(DraftError) as hidden:
            _calendar(world, student, uid)
        assert hidden.value.status == 403

    admin = world.repository("runtime", PostgresPublicationRepository)
    added = admin.add_late_student("institutional", PERIOD_ID, LATE_ID, world.section, ADMIN)
    assert added["status"] == "added" and added["offerings"] == len(world.offerings)
    again = admin.add_late_student("institutional", PERIOD_ID, LATE_ID, world.section, ADMIN)
    assert again["status"] == "already_visible"

    shown = _calendar(world, LATE_ID, LATE)
    events = shown["occurrences"]
    assert events, "the late student must see the section's classes"
    assert {event["offering_id"] for event in events} <= world.offerings
    # The other student was not added and still sees nothing.
    with pytest.raises(DraftError):
        _calendar(world, OTHER_ID, OTHER)
    # The published history is byte-for-byte what it was.
    assert _versions(world) == before


def test_period_list_and_isolation_between_students(world):
    student = world.repository("runtime", PostgresPublicationRepository, uid=LATE)
    listed = student.periods("student", student_id=LATE_ID)
    assert [item["id"] for item in listed["periods"]] == [PERIOD_ID]
    other = world.repository("runtime", PostgresPublicationRepository, uid=OTHER)
    assert other.periods("student", student_id=OTHER_ID)["periods"] == []
    # Row-level security shows a student only their own row.
    with student.session(role="student", record_id=LATE_ID) as db:
        rows = db.execute(text(f"SELECT student_id FROM {TABLE}")).scalars().all()
    assert rows == [LATE_ID]
    with other.session(role="student", record_id=OTHER_ID) as db:
        assert db.execute(text(f"SELECT student_id FROM {TABLE}")).scalars().all() == []


def test_only_an_active_administrator_can_add(world):
    for uid in (LATE, OTHER):
        repo = world.repository("runtime", PostgresPublicationRepository, uid=uid)
        with pytest.raises(MembershipAuthorizationError):
            repo.add_late_student("institutional", PERIOD_ID, OTHER_ID, world.section, uid)
    admin = world.repository("runtime", PostgresPublicationRepository)
    with pytest.raises(MembershipAuthorizationError):
        admin.add_late_student("institutional", PERIOD_ID, OTHER_ID, world.section, "someone-else")
    with pytest.raises(DraftError) as unknown:
        admin.add_late_student("institutional", PERIOD_ID, OTHER_ID, "no-such-section", ADMIN)
    assert unknown.value.status == 422
    assert not [r for r in _rows(world) if r[0] == OTHER_ID]


def _rows(world):
    with transaction(world.engine("boot")) as db:
        return db.execute(text(f"SELECT student_id,revision FROM {TABLE}")).all()


def test_rows_are_append_only_and_downgrade_refuses_while_they_exist(world):
    assert _rows(world)
    for statement in (f"UPDATE {TABLE} SET section_id='x'", f"DELETE FROM {TABLE}"):
        # FORCE RLS hides the rows from the owner, so a privileged writer is used to reach
        # the trigger that must refuse the change.
        with pytest.raises(DBAPIError) as blocked, transaction(world.engine("boot")) as db:
            db.execute(text(statement))
        assert "append-only" in str(blocked.value) or "immutable" in str(blocked.value).lower()
    with pytest.raises(DBAPIError), transaction(world.engine("migrator")) as db:
        schema.migrate(db, target=PREVIOUS, downgrade=True)
    assert _rows(world)


def test_runbook_grant_check_is_all_true_for_the_hosted_runtime_role(world):
    """The exact query printed by RUNBOOK section 0a for migration 0031."""
    with transaction(world.engine("boot")) as db:
        row = db.execute(text('''SELECT
            has_table_privilege('classsync_app',l,'SELECT'),
            has_table_privilege('classsync_app',l,'INSERT'),
            NOT has_table_privilege('classsync_app',l,'UPDATE'),
            NOT has_table_privilege('classsync_app',l,'DELETE'),
            has_function_privilege('classsync_app',
                'classsync_scheduling.late_student_has_revision(text,text,text,bigint)','EXECUTE'),
            has_function_privilege('classsync_app',
                'classsync_scheduling.late_student_offerings(text,text,bigint)','EXECUTE'),
            (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid=l::regclass)
            FROM (VALUES ('classsync_scheduling.publication_late_enrollments')) AS t(l)''')).one()
    assert tuple(row) == (True,) * 7


def test_only_a_roster_student_of_that_section_can_be_added(world):
    admin = world.repository("runtime", PostgresPublicationRepository)
    with pytest.raises(DraftError) as missing:
        admin.add_late_student("institutional", PERIOD_ID, "26-90009", world.section, ADMIN)
    assert (missing.value.status, missing.value.code) == (422, "late_student_not_on_roster")
    # The roster places OTHER in a different section; the timetable must not disagree with it.
    with pytest.raises(DraftError) as elsewhere:
        admin.add_late_student("institutional", PERIOD_ID, OTHER_ID, world.section, ADMIN)
    assert (elsewhere.value.status, elsewhere.value.code) == (409, "late_student_section_mismatch")
    assert not [r for r in _rows(world) if r[0] in {OTHER_ID, "26-90009"}]
