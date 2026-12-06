"""Gateway routes for Teacher invitations, account provisioning and the faculty save sync.

The repository and Firebase are stubs here; the database behaviour is covered by
`test_faculty_provisioning_postgres_runtime.py`.
"""

import logging
import time
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from classync_contracts.identity import VerifiedPrincipal
from fastapi import HTTPException
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient

from services.gateway.app import main, onboarding

HEADERS = {"Authorization": "Bearer e30.e30.synthetic-signature"}
TOKEN = "t" * 43
INVITE = {"faculty_id": "fac-1", "email": "Teacher@Example.edu", "expires_in_hours": 48}
TEACHER = {"role": "teacher", "email": "new.teacher@example.edu",
           "display_name": "New Teacher", "faculty_id": "fac-1"}
MEMBERSHIP = {"account_existed": False, "changed": True, "roles": ["teacher"],
              "revision": 1, "faculty_id": "fac-1"}


def admin(**changes):
    values = dict(uid="admin-uid", email="admin@example.edu", email_verified=True,
                  auth_time=int(time.time()) - 5)
    return VerifiedPrincipal(**{**values, **changes})


@pytest.fixture
def setup(identity_adapters, monkeypatch):
    verifier, _ = identity_adapters(main)
    with onboarding._LOGIN_LOCK:
        onboarding._LOGIN_ATTEMPTS.clear()
    repository = Mock()
    repository.invite.return_value = {"id": "inv-1", "token": TOKEN, "expires_in_hours": 48}
    repository.provision.return_value = MEMBERSHIP
    monkeypatch.setattr(main.app.state, "onboarding_repository", repository, raising=False)
    monkeypatch.setattr(main.settings, "classsync_web_url", "https://classsync.example.edu")
    monkeypatch.setattr(verifier, "verify", lambda _: admin())
    sent = []

    async def post_notification(_config, path, payload):
        sent.append((path, payload))

    monkeypatch.setattr(onboarding, "_post_notification", post_notification)
    return SimpleNamespace(client=TestClient(main.app), verifier=verifier,
                           repository=repository, sent=sent)


class FirebaseAuth:
    UserNotFoundError = type("UserNotFoundError", (Exception,), {})
    EmailAlreadyExistsError = type("EmailAlreadyExistsError", (Exception,), {})
    users: dict = {}
    created: list = []

    @classmethod
    def get_user_by_email(cls, email, app=None):
        if email not in cls.users:
            raise cls.UserNotFoundError(email)
        return cls.users[email]

    @classmethod
    def create_user(cls, **kwargs):
        cls.created.append(kwargs)
        return SimpleNamespace(uid="created-uid")


@pytest.fixture
def firebase(monkeypatch):
    FirebaseAuth.users, FirebaseAuth.created = {}, []
    monkeypatch.setattr(onboarding, "initialize_firebase", lambda *_: "firebase-app")
    monkeypatch.setattr(onboarding, "firebase_auth", FirebaseAuth)
    setup_links = []

    async def setup_link(_config, email, mode):
        setup_links.append((email, mode))

    monkeypatch.setattr(onboarding, "_send_firebase_action_email", setup_link)
    return SimpleNamespace(auth=FirebaseAuth, setup_links=setup_links)


def test_invitation_returns_a_fragment_link_and_emails_it_without_logging_it(setup, caplog):
    caplog.set_level(logging.DEBUG)
    result = setup.client.post("/api/v1/auth/faculty-invitations", headers=HEADERS, json=INVITE)
    assert result.status_code == 201
    assert result.headers["Cache-Control"] == "no-store"
    data = result.json()["data"]
    assert data["invite_url"] == f"https://classsync.example.edu/auth/teacher-invite#invite={TOKEN}"
    assert data["email_sent"] is True and data["token"] == TOKEN
    assert setup.sent == [("/internal/v1/faculty-invitation-email", {
        "email": "teacher@example.edu", "invite_url": data["invite_url"], "expires_in_hours": 48,
    })]
    assert TOKEN not in caplog.text


def test_invitation_survives_a_failed_email_and_says_so(setup, monkeypatch, caplog):
    async def unavailable(*_args):
        raise onboarding.EmailDeliveryError("notification_http_503")

    monkeypatch.setattr(onboarding, "_post_notification", unavailable)
    caplog.set_level(logging.DEBUG)
    result = setup.client.post("/api/v1/auth/faculty-invitations", headers=HEADERS, json=INVITE)
    assert result.status_code == 201
    assert result.json()["data"]["email_sent"] is False
    assert TOKEN not in caplog.text and "teacher@example.edu" not in caplog.text


def test_invitation_conflict_passes_through_as_409(setup):
    setup.repository.invite.side_effect = HTTPException(409, "No active faculty record")
    result = setup.client.post("/api/v1/auth/faculty-invitations", headers=HEADERS, json=INVITE)
    assert result.status_code == 409
    assert setup.sent == []


def test_provision_creates_a_verified_account_with_a_discarded_password(setup, firebase, caplog):
    caplog.set_level(logging.DEBUG)
    result = setup.client.post("/api/v1/auth/accounts/provision", headers=HEADERS, json=TEACHER)
    assert result.status_code == 201
    assert result.json()["data"] == {
        "uid": "created-uid", "roles": ["teacher"], "revision": 1, "faculty_id": "fac-1",
        "account_existed": False, "membership_changed": True, "email_sent": True,
    }
    (created,) = firebase.auth.created
    assert created["email_verified"] is True and created["email"] == TEACHER["email"]
    password = created["password"]
    assert len(password) == 32
    assert password not in result.text and password not in caplog.text
    assert firebase.setup_links == [(TEACHER["email"], "resetPassword")]
    setup.repository.provision.assert_called_once()
    assert setup.repository.provision.call_args.kwargs == {
        "uid": "created-uid", "role": "teacher", "faculty_id": "fac-1",
        "display_name": "New Teacher",
    }


def test_provision_reuses_an_existing_account_and_can_skip_the_email(setup, firebase):
    firebase.auth.users[TEACHER["email"]] = SimpleNamespace(uid="old-uid", disabled=False)
    setup.repository.provision.return_value = {**MEMBERSHIP, "account_existed": True}
    body = {**TEACHER, "send_setup_email": False}
    result = setup.client.post("/api/v1/auth/accounts/provision", headers=HEADERS, json=body)
    assert result.status_code == 201
    data = result.json()["data"]
    assert data["uid"] == "old-uid" and data["account_existed"] is True
    assert data["email_sent"] is False
    assert firebase.auth.created == [] and firebase.setup_links == []


def test_provision_refuses_a_disabled_account(setup, firebase):
    firebase.auth.users[TEACHER["email"]] = SimpleNamespace(uid="old-uid", disabled=True)
    result = setup.client.post("/api/v1/auth/accounts/provision", headers=HEADERS, json=TEACHER)
    assert result.status_code == 409
    setup.repository.provision.assert_not_called()


@pytest.mark.parametrize("principal, status", [
    (None, 401),
    (admin(email_verified=False), 403),
    (admin(auth_time=int(time.time()) - 601), 403),
])
def test_provision_requires_a_verified_recent_sign_in(setup, firebase, monkeypatch, principal,
                                                      status):
    headers = HEADERS
    if principal is None:
        headers = {}
    else:
        monkeypatch.setattr(setup.verifier, "verify", lambda _: principal)
    result = setup.client.post("/api/v1/auth/accounts/provision", headers=headers, json=TEACHER)
    assert result.status_code == status
    assert firebase.auth.created == []
    setup.repository.provision.assert_not_called()


def test_provision_non_administrator_is_refused_by_the_repository(setup, firebase):
    setup.repository.provision.side_effect = HTTPException(
        403, "Current Administrator membership required"
    )
    result = setup.client.post("/api/v1/auth/accounts/provision", headers=HEADERS, json=TEACHER)
    assert result.status_code == 403


@pytest.mark.parametrize("body", [
    {**TEACHER, "faculty_id": None},
    {**TEACHER, "role": "administrator"},
    {**TEACHER, "role": "student"},
    {**TEACHER, "password": "Chosen-by-admin-1!"},
    {**TEACHER, "email": "not-an-email"},
    {**TEACHER, "send_setup_email": "yes"},
])
def test_provision_schema_is_strict(setup, firebase, body):
    result = setup.client.post("/api/v1/auth/accounts/provision", headers=HEADERS, json=body)
    assert result.status_code == 422
    assert firebase.auth.created == []


def test_provision_refuses_the_callers_own_email(setup, firebase):
    body = {**TEACHER, "role": "administrator", "faculty_id": None, "email": "admin@example.edu"}
    result = setup.client.post("/api/v1/auth/accounts/provision", headers=HEADERS, json=body)
    assert result.status_code == 409
    assert firebase.auth.created == []


def test_provision_is_rate_limited_per_address(setup, firebase, monkeypatch):
    # A fresh UID, so only the per-address limit (5 a minute) can refuse.
    monkeypatch.setattr(setup.verifier, "verify", lambda _: admin(uid="rate-limit-admin"))
    statuses = [
        setup.client.post("/api/v1/auth/accounts/provision", headers=HEADERS, json=TEACHER)
        .status_code for _ in range(6)
    ]
    assert statuses[:5] == [201] * 5 and statuses[5] == 429


def test_saving_faculty_syncs_identity_and_other_kinds_do_not(setup, monkeypatch):
    calls = []

    async def saved(path, request, sandbox):
        request.state.verified_claims = {"uid": "admin-uid"}
        return JSONResponse({"data": {}})

    monkeypatch.setattr(main, "academic_proxy", saved)
    setup.repository.ensure_faculty_identity.side_effect = (
        lambda principal, record_id: calls.append((principal.uid, record_id))
    )
    base = "/api/v1/academic/periods/00000000-0000-0000-0000-000000000001/records"
    assert setup.client.put(f"{base}/faculty/fac-9", json={}).status_code == 200
    assert setup.client.put(f"{base}/rooms/fac-9", json={}).status_code == 422
    assert setup.client.put(f"{base}/subjects/sub-1", json={}).status_code == 200
    assert calls == [("admin-uid", "fac-9")]


def test_a_failed_sync_never_fails_the_saved_record(setup, monkeypatch):
    async def saved(path, request, sandbox):
        request.state.verified_claims = {"uid": "admin-uid"}
        return JSONResponse({"data": {"saved": True}})

    # Other suites reconfigure logging, so read the call rather than captured text.
    log = Mock()
    monkeypatch.setattr(main, "logger", log)
    monkeypatch.setattr(main, "academic_proxy", saved)
    setup.repository.ensure_faculty_identity.side_effect = HTTPException(409, "unavailable")
    base = "/api/v1/academic/periods/00000000-0000-0000-0000-000000000001/records"
    result = setup.client.put(f"{base}/faculty/fac-9", json={})
    assert result.status_code == 200 and result.json() == {"data": {"saved": True}}
    (message,), details = log.warning.call_args
    assert message == "faculty_identity_sync_failed"
    assert details["extra"]["failure_type"] == "HTTPException"
