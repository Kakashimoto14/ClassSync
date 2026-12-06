"""Migration 0032 on a throwaway PostgreSQL cluster, through the Gateway's onboarding repository.

The runtime role keeps the hosted onboarding grants (memberships, invitations) and has no
INSERT on `people` or `faculty`: every identity row below is written by the 0032 functions.
"""

from types import SimpleNamespace

import pytest
from classync_contracts.academic import PeriodCreate, RecordWrite
from classync_contracts.identity import VerifiedPrincipal
from classync_persistence.database import transaction
from classync_persistence.membership_changes import audit_actor
from classync_persistence.memberships import identity_context
from fastapi import HTTPException
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from services.academic.app.postgres_repository import PostgresAcademicRepository
from services.gateway.app import main
from services.gateway.app.onboarding_repository import OnboardingRepository
from services.testing.postgres_cluster import cluster, execute, provision  # noqa: F401

TENANT, PROJECT = "cdm", "demo-classsync-provisioning"
ADMIN, OTHER_ADMIN, STRANGER = "admin-uid", "admin-two", "stranger-uid"
FUNCTIONS = (
    "classsync_identity.ensure_faculty_identity(text)",
    "classsync_identity.admin_provision_membership(text,text,text,text)",
    "classsync_identity.faculty_directory()",
)


def principal(uid, email=None):
    return VerifiedPrincipal(uid=uid, email=email, email_verified=email is not None)


@pytest.fixture(scope="module")
def world(cluster):  # noqa: F811
    provisioned = provision(cluster)
    engine = provisioned.engine
    with transaction(engine("boot")) as db:
        # The hosted onboarding grants (scripts/postgres_onboarding_qualification.py).
        execute(db, "GRANT SELECT,INSERT,UPDATE ON classsync_identity.memberships,"
                    "classsync_identity.account_claims,classsync_identity.faculty_invitations "
                    "TO runtime")
        execute(db, "INSERT INTO classsync_identity.tenants VALUES (:t,:p)", t=TENANT, p=PROJECT)
        audit_actor(db, VerifiedPrincipal(uid="synthetic-provisioner"))
        for uid, person in ((ADMIN, "p-admin"), (OTHER_ADMIN, "p-admin-two")):
            identity_context(db, tenant_id=TENANT, uid=uid)
            execute(db, "INSERT INTO classsync_identity.people(tenant_id,id) VALUES (:t,:p)",
                    t=TENANT, p=person)
            execute(db, "INSERT INTO classsync_identity.memberships "
                        "(tenant_id,uid,person_id,roles,state,revision) VALUES "
                        "(:t,:u,:p,ARRAY['administrator'],'active',1)", t=TENANT, u=uid, p=person)
    academic = PostgresAcademicRepository(
        engine("runtime"), tenant_id=TENANT, firebase_project_id=PROJECT,
        principal=VerifiedPrincipal(uid=ADMIN),
    )
    period = academic.create_period(
        PeriodCreate(title="Provisioning period", include_cdm_catalog=False)
    ).period.id

    def save_faculty(record_id, name, *, active=True):
        return academic.save(period, "faculty", record_id, RecordWrite(
            expected_revision=0,
            record={"kind": "faculty", "id": record_id, "name": name, "active": active},
        ))

    try:
        yield SimpleNamespace(
            engine=engine, period=period, save_faculty=save_faculty,
            onboarding=OnboardingRepository(engine("runtime"), tenant=TENANT, project=PROJECT),
        )
    finally:
        for item in provisioned.engines.values():
            item.dispose()


def identity_rows(world, faculty_id):
    with transaction(world.engine("boot")) as db:
        return db.execute(text(
            "SELECT f.person_id,p.display_name FROM classsync_identity.faculty f "
            "JOIN classsync_identity.people p ON p.tenant_id=f.tenant_id AND p.id=f.person_id "
            "WHERE f.tenant_id=:t AND f.id=:f"), {"t": TENANT, "f": faculty_id}).all()


def membership(world, uid):
    with transaction(world.engine("boot")) as db:
        return db.execute(text(
            "SELECT roles,state,revision,faculty_id FROM classsync_identity.memberships "
            "WHERE tenant_id=:t AND uid=:u"), {"t": TENANT, "u": uid}).mappings().first()


def audit_revisions(world, uid):
    with transaction(world.engine("boot")) as db:
        return db.scalars(text(
            "SELECT revision FROM classsync_identity.membership_audit "
            "WHERE tenant_id=:t AND subject_uid=:u ORDER BY revision"),
            {"t": TENANT, "u": uid}).all()


def test_runtime_role_writes_identity_only_through_the_functions(world):
    with transaction(world.engine("boot")) as db:
        for table in ("people", "faculty"):
            assert not db.scalar(text(
                f"SELECT has_table_privilege('runtime','classsync_identity.{table}','INSERT')"))
        for signature in FUNCTIONS:
            assert db.scalar(text(
                "SELECT has_function_privilege('runtime',:f,'EXECUTE')"), {"f": signature})
            # Not executable by PUBLIC: no grant to any role except the runtime.
            assert not db.scalar(text(
                "SELECT bool_or(a.grantee=0) FROM pg_proc p, aclexplode(p.proacl) a "
                "WHERE p.oid=CAST(:f AS regprocedure)"), {"f": signature})
            assert db.scalar(text(
                "SELECT prosecdef FROM pg_proc WHERE oid=CAST(:f AS regprocedure)"),
                {"f": signature})


def test_saving_new_faculty_through_the_gateway_syncs_identity_and_invites(world, monkeypatch):
    async def saved_by_academic(path, request, sandbox):
        request.state.verified_claims = {"uid": ADMIN, "tenant_id": TENANT}
        world.save_faculty("fac-new", "Daculan, John Khian")
        return JSONResponse({"data": {"saved": True}})

    monkeypatch.setattr(main, "academic_proxy", saved_by_academic)
    monkeypatch.setattr(main.app.state, "onboarding_repository", world.onboarding, raising=False)
    response = TestClient(main.app).put(
        f"/api/v1/academic/periods/{world.period}/records/faculty/fac-new", json={}
    )
    assert response.status_code == 200
    assert identity_rows(world, "fac-new")[0][1] == "Daculan, John Khian"

    created = world.onboarding.invite(principal(ADMIN), "fac-new", "teacher@example.edu", 48)
    assert len(created["token"]) >= 40
    teacher = principal("teacher-uid", "teacher@example.edu")
    assert world.onboarding.accept(teacher, created["token"]) == {"status": "active"}
    linked = membership(world, "teacher-uid")
    assert linked["roles"] == ["teacher"] and linked["state"] == "active"
    assert linked["faculty_id"] == "fac-new"
    with pytest.raises(HTTPException) as reused:
        world.onboarding.accept(principal("someone", "teacher@example.edu"), created["token"])
    assert reused.value.status_code == 403


def test_invite_syncs_a_record_saved_before_this_change(world):
    world.save_faculty("fac-legacy", "Reyes, Ana")
    assert identity_rows(world, "fac-legacy") == []
    created = world.onboarding.invite(principal(ADMIN), "fac-legacy", "ana@example.edu", 24)
    assert created["expires_in_hours"] == 24
    assert identity_rows(world, "fac-legacy")[0][1] == "Reyes, Ana"
    # Idempotent: a second invitation reuses the same person.
    person = identity_rows(world, "fac-legacy")[0][0]
    world.onboarding.invite(principal(ADMIN), "fac-legacy", "ana@example.edu", 24)
    assert identity_rows(world, "fac-legacy") == [(person, "Reyes, Ana")]


@pytest.mark.parametrize("faculty_id", ["fac-invented", "fac-inactive"])
def test_invented_or_inactive_faculty_ids_are_still_refused(world, faculty_id):
    if faculty_id == "fac-inactive":
        world.save_faculty("fac-inactive", "Inactive, Ian", active=False)
    with pytest.raises(HTTPException) as refused:
        world.onboarding.invite(principal(ADMIN), faculty_id, "x@example.edu", 24)
    assert refused.value.status_code == 409
    assert identity_rows(world, faculty_id) == []


def test_another_administrators_record_is_not_synced(world):
    world.save_faculty("fac-owned", "Owned, Olive")
    with pytest.raises(HTTPException) as refused:
        world.onboarding.invite(principal(OTHER_ADMIN), "fac-owned", "o@example.edu", 24)
    assert refused.value.status_code == 409


def test_non_administrator_cannot_sync_or_provision(world):
    with pytest.raises(HTTPException) as denied:
        world.onboarding.ensure_faculty_identity(principal(STRANGER), "fac-new")
    assert denied.value.status_code == 403
    with pytest.raises(HTTPException) as denied:
        world.onboarding.provision(principal(STRANGER), uid="x", role="administrator",
                                   faculty_id=None, display_name="X")
    assert denied.value.status_code == 403
    # The function re-checks on its own when called without the repository's guard.
    with pytest.raises(DBAPIError) as raw, transaction(world.engine("runtime")) as db:
        identity_context(db, tenant_id=TENANT, uid=STRANGER, project=PROJECT)
        audit_actor(db, VerifiedPrincipal(uid=STRANGER))
        db.execute(text("SELECT classsync_identity.ensure_faculty_identity('fac-new')"))
    assert raw.value.orig.sqlstate == "42501"


def test_provision_new_teacher_then_upgrade_to_administrator(world):
    world.save_faculty("fac-prov", "Santos, Paolo")
    created = world.onboarding.provision(
        principal(ADMIN), uid="prov-uid", role="teacher", faculty_id="fac-prov",
        display_name="Paolo Santos",
    )
    assert created == {"account_existed": False, "changed": True, "roles": ["teacher"],
                       "revision": 1, "faculty_id": "fac-prov"}
    upgraded = world.onboarding.provision(
        principal(ADMIN), uid="prov-uid", role="administrator", faculty_id=None,
        display_name="Paolo Santos",
    )
    assert upgraded["roles"] == ["teacher", "administrator"] and upgraded["revision"] == 2
    assert upgraded["account_existed"] and upgraded["faculty_id"] == "fac-prov"
    assert audit_revisions(world, "prov-uid") == [1, 2]
    again = world.onboarding.provision(
        principal(ADMIN), uid="prov-uid", role="administrator", faculty_id=None,
        display_name="Paolo Santos",
    )
    assert again["changed"] is False and again["revision"] == 2
    assert audit_revisions(world, "prov-uid") == [1, 2]


def test_provision_new_administrator(world):
    created = world.onboarding.provision(
        principal(ADMIN), uid="new-admin", role="administrator", faculty_id=None,
        display_name="Registrar Office",
    )
    assert created["roles"] == ["administrator"] and created["revision"] == 1
    assert membership(world, "new-admin")["state"] == "active"
    assert audit_revisions(world, "new-admin") == [1]


def test_provision_refuses_revoked_self_and_conflicting_links(world):
    world.save_faculty("fac-conflict", "Cruz, Carla")
    world.save_faculty("fac-second", "Lim, Leo")
    world.onboarding.provision(principal(ADMIN), uid="revoked-uid", role="teacher",
                               faculty_id="fac-conflict", display_name="Carla Cruz")
    world.onboarding.revoke_membership(principal(ADMIN), "revoked-uid", 1)
    cases = [
        dict(uid="revoked-uid", role="administrator", faculty_id=None),
        dict(uid=ADMIN, role="administrator", faculty_id=None),
        # A second account cannot take a faculty record that is already linked.
        dict(uid="another-uid", role="teacher", faculty_id="fac-conflict"),
        # An Administrator's own person is not this faculty member's person.
        dict(uid=OTHER_ADMIN, role="teacher", faculty_id="fac-second"),
    ]
    for case in cases:
        with pytest.raises(HTTPException) as refused:
            world.onboarding.provision(principal(ADMIN), display_name="X", **case)
        assert refused.value.status_code == 409, case
    assert membership(world, "revoked-uid")["state"] == "revoked"
    assert membership(world, "another-uid") is None
    assert membership(world, OTHER_ADMIN)["roles"] == ["administrator"]


def test_faculty_directory_names_records_and_lists_unlinked_first(world):
    world.save_faculty("fac-zz-unsynced", "Aquino, Zed")
    rows = world.onboarding.faculty_records(principal(ADMIN))
    by_id = {row["id"]: row for row in rows}
    assert by_id["fac-zz-unsynced"] == {
        "id": "fac-zz-unsynced", "display_name": "Aquino, Zed", "has_active_account": False,
    }
    assert by_id["fac-new"]["has_active_account"] is True
    assert "fac-inactive" not in by_id and "fac-invented" not in by_id
    flags = [row["has_active_account"] for row in rows]
    assert flags == sorted(flags)


def test_only_the_directory_function_opens_the_owner_read_policy(world):
    # The runtime role setting the flag itself sees only its own membership row.
    with transaction(world.engine("runtime")) as db:
        identity_context(db, tenant_id=TENANT, uid=ADMIN, project=PROJECT)
        db.execute(text("SELECT set_config('classsync.directory_read','on',true)"))
        assert db.scalars(text("SELECT uid FROM classsync_identity.memberships")).all() == [ADMIN]
    with transaction(world.engine("runtime")) as db:
        identity_context(db, tenant_id=TENANT, uid=ADMIN, project=PROJECT)
        assert db.execute(text("SELECT * FROM classsync_identity.faculty_directory()")).all()
        # The function closes the policy again before it returns.
        assert db.scalar(text("SELECT current_setting('classsync.directory_read',true)")) == ""
        assert db.scalars(text("SELECT uid FROM classsync_identity.memberships")).all() == [ADMIN]
    # The owner outside the function is still bound to its own row.
    with transaction(world.engine("migrator")) as db:
        identity_context(db, tenant_id=TENANT, uid=ADMIN)
        assert db.scalars(text("SELECT uid FROM classsync_identity.memberships")).all() == [ADMIN]
