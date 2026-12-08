"""Verified email changes reach the student roster, from the ID token only."""

from contextlib import contextmanager
from unittest.mock import Mock

import pytest
from classync_contracts.identity import VerifiedPrincipal
from fastapi import HTTPException
from fastapi.testclient import TestClient

from services.gateway.app import main
from services.gateway.app import onboarding_repository as module
from services.gateway.app.onboarding_repository import OnboardingRepository

HEADERS = {"Authorization": "Bearer e30.e30.synthetic-signature"}
ROUTE = "/api/v1/auth/profile/email-sync"


@pytest.fixture
def client(identity_adapters, monkeypatch):
    identity_adapters(main)
    repository = Mock()
    repository.sync_student_email.return_value = {"status": "updated"}
    monkeypatch.setattr(main.app.state, "onboarding_repository", repository, raising=False)
    return TestClient(main.app), repository


def test_route_needs_a_token_and_takes_no_institutional_fields(client):
    http, repository = client
    assert http.post(ROUTE, json={}).status_code == 401
    for tampered in (
        {"student_id": "24-00001"},
        {"email": "someone.else@example.com"},
        {"role": "administrator"},
        {"section_id": "bsit-3a"},
    ):
        refused = http.post(ROUTE, headers=HEADERS, json=tampered)
        assert refused.status_code == 422, tampered
    repository.sync_student_email.assert_not_called()
    accepted = http.post(ROUTE, headers=HEADERS, json={})
    assert accepted.status_code == 200
    assert accepted.json() == {"data": {"status": "updated"}}
    assert accepted.headers["cache-control"] == "no-store"
    (principal,), _ = repository.sync_student_email.call_args
    assert isinstance(principal, VerifiedPrincipal)


class Result:
    def __init__(self, row):
        self.row = row

    def mappings(self):
        return self

    def first(self):
        return self.row


class Database:
    def __init__(self, *, row, taken=False):
        self.row, self.taken, self.updates = row, taken, []

    def execute(self, statement, params=None):
        query = str(statement)
        if "FROM classsync_identity.memberships m" in query:
            assert "m.uid=:uid" in query and "FOR UPDATE OF s" in query
            assert params["uid"] == "student-uid"
            return Result(self.row)
        if query.lstrip().startswith("UPDATE classsync_identity.students"):
            self.updates.append(params)
        return Result(None)

    def scalar(self, statement, params=None):
        query = str(statement)
        if "classsync_identity.tenants" in query:
            return 1
        if "lower(registered_email)=:email" in query:
            assert params["student"] == "24-00001"
            return 1 if self.taken else None
        return None


def repository(monkeypatch, db):
    @contextmanager
    def transaction(_engine):
        yield db

    monkeypatch.setattr(module, "transaction", transaction)
    monkeypatch.setattr(module, "identity_context", lambda *_a, **_k: None)
    monkeypatch.setattr(module, "audit_actor", lambda *_a, **_k: None)
    return OnboardingRepository(object(), tenant="cdm", project="synthetic-project")


def principal(email="Juan.New@Gmail.com", verified=True):
    return VerifiedPrincipal(uid="student-uid", email=email, email_verified=verified)


STUDENT = {"student_id": "24-00001", "registered_email": "juan.old@gmail.com"}


def test_a_verified_new_address_replaces_the_roster_email(monkeypatch):
    db = Database(row=STUDENT)
    assert repository(monkeypatch, db).sync_student_email(principal()) == {"status": "updated"}
    assert db.updates == [
        {"tenant": "cdm", "uid": "student-uid", "email": "juan.new@gmail.com",
         "student": "24-00001"},
    ]


def test_the_same_address_changes_nothing(monkeypatch):
    db = Database(row={**STUDENT, "registered_email": "juan.new@gmail.com"})
    assert repository(monkeypatch, db).sync_student_email(principal()) == {"status": "unchanged"}
    assert db.updates == []


def test_a_teacher_or_administrator_has_no_roster_email(monkeypatch):
    db = Database(row=None)
    assert repository(monkeypatch, db).sync_student_email(principal()) == {
        "status": "not_student"
    }
    assert db.updates == []


def test_an_address_another_student_holds_is_refused(monkeypatch):
    db = Database(row=STUDENT, taken=True)
    with pytest.raises(HTTPException) as refused:
        repository(monkeypatch, db).sync_student_email(principal())
    assert refused.value.status_code == 409
    assert "juan.new" not in str(refused.value.detail)
    assert db.updates == []


def test_an_unverified_address_is_never_copied(monkeypatch):
    db = Database(row=STUDENT)
    with pytest.raises(HTTPException) as refused:
        repository(monkeypatch, db).sync_student_email(principal(verified=False))
    assert refused.value.status_code == 403
    assert db.updates == []
