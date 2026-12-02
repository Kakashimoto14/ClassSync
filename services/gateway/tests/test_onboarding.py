import time
from collections import deque
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import UUID

import pytest
from classync_contracts.identity import VerifiedPrincipal
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import SecretStr

from services.gateway.app import main, onboarding
from services.gateway.app.onboarding import STUDENT_VERIFICATION_ERROR
from services.gateway.app.onboarding_repository import student_record_matches

HEADERS = {"Authorization": "Bearer e30.e30.synthetic-signature"}


@pytest.fixture
def setup(identity_adapters, monkeypatch):
    verifier, _ = identity_adapters(main)
    with onboarding._LOGIN_LOCK:
        onboarding._LOGIN_ATTEMPTS.clear()
    with onboarding._EMAIL_SEND_LOCK:
        onboarding._EMAIL_SENDS.clear()
    repository = Mock()
    repository.status.return_value = {"status": "unlinked"}
    monkeypatch.setattr(main.app.state, "onboarding_repository", repository, raising=False)
    async def allow_turnstile(*_args):
        return None
    monkeypatch.setattr(onboarding, "verify_turnstile_token", allow_turnstile)
    return TestClient(main.app), verifier, repository


def test_onboarding_requires_token_and_never_takes_subject_or_role_from_payload(setup):
    client, _, repository = setup
    assert client.get("/api/v1/auth/onboarding").status_code == 401
    result = client.post(
        "/api/v1/auth/student-claims",
        headers=HEADERS,
        json={"student_id": "24-98096", "role": "administrator"},
    )
    assert result.status_code == 422
    repository.submit_claim.assert_not_called()


def test_email_cooldown_capacity_does_not_evict_active_entries(monkeypatch):
    monkeypatch.setattr(onboarding, "EMAIL_SENDS_LIMIT", 2, raising=False)
    with onboarding._EMAIL_SEND_LOCK:
        onboarding._EMAIL_SENDS.clear()

    assert onboarding.email_cooldown_remaining("reset", "anonymous", "one@example.com") == 0
    assert onboarding.email_cooldown_remaining("reset", "anonymous", "two@example.com") == 0
    assert onboarding.email_cooldown_remaining("reset", "anonymous", "three@example.com") > 0

    assert len(onboarding._EMAIL_SENDS) == 2
    assert onboarding.email_cooldown_remaining("reset", "anonymous", "one@example.com") > 0


def test_expired_email_cooldowns_are_purged_before_capacity_is_checked(monkeypatch):
    monkeypatch.setattr(onboarding, "EMAIL_SENDS_LIMIT", 1, raising=False)
    with onboarding._EMAIL_SEND_LOCK:
        onboarding._EMAIL_SENDS.clear()
        onboarding._EMAIL_SENDS[("expired", "entry")] = time.monotonic() - 1

    assert onboarding.email_cooldown_remaining("reset", "anonymous", "new@example.com") == 0
    assert len(onboarding._EMAIL_SENDS) == 1
    assert next(iter(onboarding._EMAIL_SENDS))[0] == "reset"


def test_login_bucket_capacity_does_not_evict_active_lockouts(monkeypatch):
    monkeypatch.setattr(onboarding, "LOGIN_ATTEMPT_BUCKET_LIMIT", 2, raising=False)
    with onboarding._LOGIN_LOCK:
        onboarding._LOGIN_ATTEMPTS.clear()

    def request(address):
        return SimpleNamespace(
            client=SimpleNamespace(host=address),
            url=SimpleNamespace(path="/api/v1/auth/student-password-login"),
        )

    for _ in range(onboarding.LOGIN_MAX_ATTEMPTS):
        onboarding.limit_student_login(request("192.0.2.1"))
    for _ in range(onboarding.LOGIN_MAX_ATTEMPTS):
        onboarding.limit_student_login(request("192.0.2.2"))

    with pytest.raises(HTTPException) as full:
        onboarding.limit_student_login(request("192.0.2.3"))
    assert full.value.status_code == 429

    with pytest.raises(HTTPException) as locked:
        onboarding.limit_student_login(request("192.0.2.1"))
    assert locked.value.status_code == 429
    assert len(onboarding._LOGIN_ATTEMPTS) == 2


def test_login_bucket_capacity_evicts_oldest_non_locked_bucket(monkeypatch):
    monkeypatch.setattr(onboarding, "LOGIN_ATTEMPT_BUCKET_LIMIT", 2, raising=False)
    with onboarding._LOGIN_LOCK:
        onboarding._LOGIN_ATTEMPTS.clear()

    def request(address):
        return SimpleNamespace(
            client=SimpleNamespace(host=address),
            url=SimpleNamespace(path="/api/v1/auth/student-password-login"),
        )

    for _ in range(onboarding.LOGIN_MAX_ATTEMPTS):
        onboarding.limit_student_login(request("192.0.2.10"))
    onboarding.limit_student_login(request("192.0.2.20"))

    onboarding.limit_student_login(request("192.0.2.30"))

    assert ("192.0.2.10", "/api/v1/auth/student-password-login") in onboarding._LOGIN_ATTEMPTS
    assert ("192.0.2.20", "/api/v1/auth/student-password-login") not in onboarding._LOGIN_ATTEMPTS
    assert ("192.0.2.30", "/api/v1/auth/student-password-login") in onboarding._LOGIN_ATTEMPTS


def test_email_trigger_rate_limit_is_shared_across_email_routes(monkeypatch):
    monkeypatch.setattr(onboarding, "LOGIN_MAX_ATTEMPTS", 2, raising=False)
    with onboarding._LOGIN_LOCK:
        onboarding._LOGIN_ATTEMPTS.clear()

    def request(path):
        return SimpleNamespace(
            client=SimpleNamespace(host="192.0.2.50"),
            url=SimpleNamespace(path=path),
        )

    onboarding.limit_email_trigger(request("/api/v1/auth/request-password-reset"))
    onboarding.limit_email_trigger(request("/api/v1/auth/send-verification-email"))

    with pytest.raises(HTTPException) as limited:
        onboarding.limit_email_trigger(request("/api/v1/auth/request-password-reset"))

    assert limited.value.status_code == 429


def test_expired_login_buckets_are_purged_before_capacity_is_checked(monkeypatch):
    monkeypatch.setattr(onboarding, "LOGIN_ATTEMPT_BUCKET_LIMIT", 1, raising=False)
    with onboarding._LOGIN_LOCK:
        onboarding._LOGIN_ATTEMPTS.clear()
        onboarding._LOGIN_ATTEMPTS[("192.0.2.1", "/old")] = deque(
            [time.monotonic() - onboarding.LOGIN_WINDOW_SECONDS - 1]
        )
    request = SimpleNamespace(
        client=SimpleNamespace(host="192.0.2.2"),
        url=SimpleNamespace(path="/api/v1/auth/student-password-login"),
    )

    onboarding.limit_student_login(request)

    assert list(onboarding._LOGIN_ATTEMPTS) == [
        ("192.0.2.2", "/api/v1/auth/student-password-login")
    ]


def test_password_reset_request_verifies_turnstile_and_sends_only_clean_app_link(
    setup, monkeypatch
):
    client, _, _ = setup
    monkeypatch.setattr(main.settings, "notification_service_token", SecretStr("service-secret"))
    monkeypatch.setattr(main.settings, "classsync_web_url", "https://class-sync-bhiv.vercel.app")
    observed = {}

    class FirebaseAuth:
        class ActionCodeSettings:
            def __init__(self, *, url):
                observed["continue_url"] = url

        @staticmethod
        def generate_password_reset_link(email, *, action_code_settings, app):
            observed["email"] = email
            observed["firebase_app"] = app
            return (
                "https://classsync-f444c.firebaseapp.com/__/auth/action?mode=resetPassword"
                "&oobCode=opaque-code&apiKey=secret-key"
            )

    class Result:
        def raise_for_status(self):
            return None

    class Client:
        def __init__(self, **kwargs):
            observed["client"] = kwargs

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def post(self, url, *, json, headers):
            observed.update({"url": url, "body": json, "headers": headers})
            return Result()

    monkeypatch.setattr(onboarding, "initialize_firebase", lambda *_: "firebase-app")
    monkeypatch.setattr(onboarding, "firebase_auth", FirebaseAuth)
    monkeypatch.setattr(onboarding.httpx, "AsyncClient", Client)
    result = client.post("/api/v1/auth/request-password-reset", json={
        "email": " Student.Demo@Gmail.com ",
        "turnstile_token": "single-use-turnstile-token",
    })

    assert result.status_code == 200
    assert result.json() == {"data": {"accepted": True}}
    assert observed["continue_url"] == (
        "https://class-sync-bhiv.vercel.app/auth/action?mode=resetPassword"
    )
    assert observed["email"] == "student.demo@gmail.com"
    assert observed["url"] == "http://127.0.0.1:8003/internal/v1/email-action"
    assert observed["body"] == {
        "email": "student.demo@gmail.com", "mode": "resetPassword",
        "action_url": "https://class-sync-bhiv.vercel.app/auth/action?mode=resetPassword&oobCode=opaque-code",
    }
    assert "classsync-f444c" not in result.text + str(observed["body"])
    assert "apiKey" not in result.text + str(observed["body"])


def test_password_reset_request_is_generic_for_unknown_accounts(setup, monkeypatch):
    client, _, _ = setup
    monkeypatch.setattr(main.settings, "notification_service_token", SecretStr("service-secret"))

    class FirebaseAuth:
        class ActionCodeSettings:
            def __init__(self, *, url):
                pass

        class UserNotFoundError(Exception):
            pass

        @staticmethod
        def generate_password_reset_link(*_args, **_kwargs):
            raise FirebaseAuth.UserNotFoundError()

    monkeypatch.setattr(onboarding, "initialize_firebase", lambda *_: "firebase-app")
    monkeypatch.setattr(onboarding, "firebase_auth", FirebaseAuth)
    result = client.post("/api/v1/auth/request-password-reset", json={
        "email": "unknown@student.pnm.edu.ph",
        "turnstile_token": "single-use-turnstile-token",
    })

    assert result.status_code == 200
    assert result.json() == {"data": {"accepted": True}}


def test_verification_email_accepts_personal_email_and_applies_thirty_second_cooldown(
    setup, monkeypatch
):
    client, verifier, _ = setup
    monkeypatch.setattr(main.settings, "notification_service_token", SecretStr("service-secret"))
    monkeypatch.setattr(main.settings, "classsync_web_url", "https://class-sync-bhiv.vercel.app")
    monkeypatch.setattr(verifier, "verify", lambda _: VerifiedPrincipal(
        uid="gmail-student", email="Student.Demo@Gmail.com", email_verified=False,
    ))
    observed = {}

    class FirebaseAuth:
        class ActionCodeSettings:
            def __init__(self, *, url):
                observed["continue_url"] = url

        @staticmethod
        def generate_email_verification_link(email, *, action_code_settings, app):
            observed["email"] = email
            return "https://firebase.invalid/action?mode=verifyEmail&oobCode=one-use"

    class Result:
        def raise_for_status(self):
            return None

    class Client:
        def __init__(self, **kwargs):
            observed["client"] = kwargs

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def post(self, url, *, json, headers):
            observed.update({"url": url, "body": json})
            return Result()

    monkeypatch.setattr(onboarding, "initialize_firebase", lambda *_: "firebase-app")
    monkeypatch.setattr(onboarding, "firebase_auth", FirebaseAuth)
    monkeypatch.setattr(onboarding.httpx, "AsyncClient", Client)

    first = client.post("/api/v1/auth/send-verification-email", headers=HEADERS)
    second = client.post("/api/v1/auth/send-verification-email", headers=HEADERS)

    assert first.status_code == 202
    assert observed["email"] == "student.demo@gmail.com"
    assert observed["continue_url"] == (
        "https://class-sync-bhiv.vercel.app/auth/action?mode=verifyEmail"
    )
    assert observed["url"] == "http://127.0.0.1:8003/internal/v1/email-action"
    assert observed["body"] == {
        "email": "student.demo@gmail.com", "mode": "verifyEmail",
        "action_url": "https://class-sync-bhiv.vercel.app/auth/action?mode=verifyEmail&oobCode=one-use",
    }
    assert second.status_code == 429
    assert second.headers["Retry-After"] == "30"
    assert second.json()["error"] == {
        "code": "rate_limited",
        "message": "Please wait before requesting another email.",
        "retryAfterSeconds": 30,
    }


def test_unverified_identity_can_only_read_pending_status(setup, monkeypatch):
    client, verifier, repository = setup
    monkeypatch.setattr(
        verifier,
        "verify",
        lambda _: VerifiedPrincipal(
            uid="unverified",
            email="synthetic@example.invalid",
            email_verified=False,
        ),
    )
    assert client.get("/api/v1/auth/onboarding", headers=HEADERS).status_code == 200
    assert client.get("/api/v1/auth/me", headers=HEADERS).status_code == 403
    assert (
        client.post(
            "/api/v1/auth/student-claims", headers=HEADERS, json={"student_id": "24-98096"}
        ).status_code
        == 403
    )
    repository.submit_claim.assert_not_called()


def test_student_verification_requires_verified_firebase_email(setup, monkeypatch):
    client, verifier, repository = setup
    monkeypatch.setattr(
        verifier,
        "verify",
        lambda _: VerifiedPrincipal(
            uid="unverified-student",
            email="jane.doe@student.pnm.edu.ph",
            email_verified=False,
        ),
    )

    result = client.post(
        "/api/v1/auth/verify-student",
        headers=HEADERS,
        json={"student_id": "24-98096", "challenge_id": "00000000-0000-0000-0000-000000000001",
              "code": "123456", "turnstile_token": "test-token"},
    )

    assert result.status_code == 403
    assert result.json()["error"]["message"] == "Verify your email before continuing"
    repository.verify_student_challenge.assert_not_called()


def test_privileged_account_management_requires_recent_sign_in(setup, monkeypatch):
    client, verifier, repository = setup
    monkeypatch.setattr(
        verifier,
        "verify",
        lambda _: VerifiedPrincipal(
            uid="synthetic",
            email="synthetic@example.invalid",
            email_verified=True,
            auth_time=int(time.time()) - 601,
        ),
    )
    assert client.get("/api/v1/auth/student-claims", headers=HEADERS).status_code == 403
    repository.claims.assert_not_called()


def test_mutation_throttle_returns_retry_after_without_calling_repository(setup, monkeypatch):
    client, verifier, repository = setup
    monkeypatch.setattr(
        verifier,
        "verify",
        lambda _: VerifiedPrincipal(
            uid="throttle-fixture",
            email="synthetic@example.invalid",
            email_verified=True,
        ),
    )
    repository.submit_claim.return_value = {"status": "pending"}
    for _ in range(10):
        assert (
            client.post(
                "/api/v1/auth/student-claims", headers=HEADERS, json={"student_id": "24-98096"}
            ).status_code
            == 201
        )
    result = client.post(
        "/api/v1/auth/student-claims", headers=HEADERS, json={"student_id": "24-98096"}
    )
    assert result.status_code == 429
    assert result.headers["Retry-After"] == "60"
    assert repository.submit_claim.call_count == 10


def test_student_verification_uses_verified_firebase_email_and_strict_roster_id(setup, monkeypatch):
    client, verifier, repository = setup
    principal = VerifiedPrincipal(
        uid="new-student",
        email="juan.delacruz@student.pnm.edu.ph",
        email_verified=True,
    )
    monkeypatch.setattr(verifier, "verify", lambda _: principal)
    monkeypatch.setattr(main.settings, "otp_hmac_secret", SecretStr("test-secret"))
    repository.verify_student_challenge.return_value = {"status": "verified"}

    result = client.post(
        "/api/v1/auth/verify-student",
        headers=HEADERS,
        json={"student_id": "24-98096", "challenge_id": "00000000-0000-0000-0000-000000000001",
              "code": "123456", "turnstile_token": "test-token"},
    )

    assert result.status_code == 200
    assert result.json() == {"data": {"status": "verified"}}
    repository.verify_student_challenge.assert_called_once_with(
        principal, "24-98096", UUID("00000000-0000-0000-0000-000000000001"),
        "123456", b"test-secret",
    )


@pytest.mark.parametrize(
    "body",
    [
        {"student_id": "<script>alert(1)</script>"},
        {"student_id": "24-98096", "challenge_id": "00000000-0000-0000-0000-000000000001",
         "code": "123456", "turnstile_token": "test-token", "email": "attacker@example.invalid"},
    ],
)
def test_student_verification_rejects_invalid_or_untrusted_fields_before_repository(setup, body):
    client, _, repository = setup

    result = client.post("/api/v1/auth/verify-student", headers=HEADERS, json=body)

    assert result.status_code == 422
    repository.verify_student_challenge.assert_not_called()


def test_roster_mismatch_shares_registrar_message_before_otp_delivery(setup, monkeypatch):
    client, _, repository = setup
    monkeypatch.setattr(main.settings, "otp_hmac_secret", SecretStr("test-secret"))
    monkeypatch.setattr(main.settings, "notification_service_token", SecretStr("service-secret"))
    repository.issue_student_challenge.side_effect = HTTPException(403, STUDENT_VERIFICATION_ERROR)

    result = client.post(
        "/api/v1/auth/student-verification-challenges", headers=HEADERS,
        json={"student_id": "24-98096", "turnstile_token": "test-token"},
    )

    assert result.status_code == 403
    assert result.json()["error"]["message"] == (
        "No matching active student record was found. "
        "Scan your Registration Form or contact the Registrar."
    )
    repository.issue_student_challenge.assert_called_once()


def test_student_challenge_preserves_repository_retry_after(setup, monkeypatch):
    client, _, repository = setup
    monkeypatch.setattr(main.settings, "otp_hmac_secret", SecretStr("test-secret"))
    monkeypatch.setattr(main.settings, "notification_service_token", SecretStr("service-secret"))
    repository.issue_student_challenge.side_effect = HTTPException(
        429, "Wait before requesting another verification code", headers={"Retry-After": "17"},
    )

    result = client.post(
        "/api/v1/auth/student-verification-challenges", headers=HEADERS,
        json={"student_id": "24-98096", "turnstile_token": "test-token"},
    )

    assert result.status_code == 429
    assert result.headers["Retry-After"] == "17"
    assert result.json()["error"]["retryAfterSeconds"] == 17


def test_student_challenge_fails_closed_when_hmac_or_delivery_secret_is_missing(setup, monkeypatch):
    client, _, repository = setup
    monkeypatch.setattr(main.settings, "otp_hmac_secret", None)
    monkeypatch.setattr(main.settings, "notification_service_token", None)

    result = client.post(
        "/api/v1/auth/student-verification-challenges", headers=HEADERS,
        json={"student_id": "24-98096", "turnstile_token": "test-token"},
    )

    assert result.status_code == 503
    assert result.json()["error"]["message"] == "Email verification is unavailable"
    repository.issue_student_challenge.assert_not_called()


def test_student_number_login_contract_rejects_extra_fields_before_lookup(setup):
    client, _, repository = setup
    result = client.post("/api/v1/auth/student-password-login", json={
        "student_id": "23-01425", "password": "campus-pass-2026",
        "turnstile_token": "test-token", "email": "juan.delacruz@student.pnm.edu.ph",
    })
    assert result.status_code == 422
    repository.student_login_email.assert_not_called()


def test_password_completion_rechecks_turnstile_before_firebase_or_membership(setup, monkeypatch):
    client, _, repository = setup
    calls = []

    async def reject_turnstile(token, _settings):
        calls.append(token)
        raise HTTPException(403, "Human verification failed")

    monkeypatch.setattr(onboarding, "verify_turnstile_token", reject_turnstile)
    monkeypatch.setattr(
        "services.gateway.app.onboarding.initialize_firebase",
        lambda *_: pytest.fail("Firebase must not be reached before Turnstile"),
    )

    result = client.post("/api/v1/auth/complete-student-onboarding", headers=HEADERS, json={
        "student_id": "23-01425",
        "challenge_id": "00000000-0000-0000-0000-000000000001",
        "turnstile_token": "invalid-token",
        "password": "Campus-password-26!",
    })

    assert result.status_code == 403
    assert calls == ["invalid-token"]
    repository.complete_student_onboarding.assert_not_called()


def test_password_completion_requires_firebase_password_provider(setup, monkeypatch):
    client, _, repository = setup
    monkeypatch.setattr(
        "services.gateway.app.onboarding.initialize_firebase", lambda *_: object()
    )
    monkeypatch.setattr(
        "services.gateway.app.onboarding.firebase_auth.get_user",
        lambda *_args, **_kwargs: type("FirebaseUser", (), {
            "provider_data": [type("Provider", (), {"provider_id": "google.com"})()],
            "email": "jane.doe@student.pnm.edu.ph",
        })(),
    )

    result = client.post("/api/v1/auth/complete-student-onboarding", headers=HEADERS, json={
        "student_id": "23-01425",
        "challenge_id": "00000000-0000-0000-0000-000000000001",
        "turnstile_token": "test-token",
        "password": "Campus-password-26!",
    })

    assert result.status_code == 403
    assert result.json()["error"]["message"] == (
        "Verify your email before continuing"
    )
    repository.complete_student_onboarding.assert_not_called()


def test_student_auth_mutations_apply_ip_rate_limit(setup, monkeypatch):
    client, _, _ = setup
    monkeypatch.setattr(main.settings, "firebase_web_api_key", None)
    payload = {
        "student_id": "23-01425", "password": "Campus-password-26!",
        "turnstile_token": "test-token",
    }
    results = [client.post("/api/v1/auth/student-password-login", json=payload)
               for _ in range(6)]
    assert [result.status_code for result in results] == [503, 503, 503, 503, 503, 429]
    assert results[-1].headers["retry-after"] == "60"


@pytest.mark.parametrize("password", [
    "short-1!", "alllowercase-123!", "ALLUPPERCASE-123!", "NoNumberPassword!!",
    "NoSpecialPassword123",
])
def test_password_completion_rejects_weak_password_at_contract_boundary(password):
    with pytest.raises(ValueError, match="security requirements|at least 12"):
        onboarding.StudentPasswordCompletion(
            student_id="23-01425", challenge_id=UUID(int=1),
            turnstile_token="test-token", password=password,
        )


def test_student_number_login_does_not_reveal_missing_roster_records(setup, monkeypatch):
    client, _, repository = setup
    repository.student_login_email.return_value = None
    monkeypatch.setattr(main.settings, "firebase_web_api_key", SecretStr("public-key"))
    observed = {}

    class Result:
        status_code = 400

    class Client:
        def __init__(self, **_kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def post(self, _url, *, json, **_kwargs):
            observed["email"] = json["email"]
            return Result()

    monkeypatch.setattr("services.gateway.app.onboarding.httpx.AsyncClient", Client)

    result = client.post("/api/v1/auth/student-password-login", json={
        "student_id": "23-01425", "password": "campus-pass-2026",
        "turnstile_token": "test-token",
    })

    assert result.status_code == 401
    assert result.json()["error"]["message"] == "Invalid student number or password."
    assert observed["email"] == "unmatched-student-login@example.invalid"
    assert "email" not in result.json()
    repository.student_login_email.assert_called_once_with("23-01425")


def test_student_number_login_never_returns_the_roster_email(setup, monkeypatch):
    client, _, repository = setup
    repository.student_login_email.return_value = "juan.delacruz@student.pnm.edu.ph"
    repository.student_login_membership_matches.return_value = True
    monkeypatch.setattr(main.settings, "firebase_web_api_key", SecretStr("public-key"))
    monkeypatch.setattr("services.gateway.app.onboarding.initialize_firebase", lambda *_: object())
    monkeypatch.setattr("services.gateway.app.onboarding.firebase_auth.create_custom_token",
                        lambda *_args, **_kwargs: b"custom-token")

    observed = {}

    class Result:
        status_code = 200

        def raise_for_status(self):
            return None

        def json(self):
            return {"localId": "student-uid", "email": "juan.delacruz@student.pnm.edu.ph"}

    class Client:
        def __init__(self, **kwargs):
            observed["client"] = kwargs

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def post(self, url, *, params, json, follow_redirects):
            observed.update({"url": url, "params": params, "body": json,
                             "follow_redirects": follow_redirects})
            return Result()

    monkeypatch.setattr("services.gateway.app.onboarding.httpx.AsyncClient", Client)

    result = client.post("/api/v1/auth/student-password-login", json={
        "student_id": "23-01425", "password": "campus-pass-2026",
        "turnstile_token": "test-token",
    })

    assert result.status_code == 200
    assert result.json() == {"data": {"custom_token": "custom-token"}}
    assert "juan.delacruz@student.pnm.edu.ph" not in result.text
    assert observed == {
        "client": {"timeout": 15.0, "trust_env": False},
        "url": "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword",
        "params": {"key": "public-key"},
        "body": {"email": "juan.delacruz@student.pnm.edu.ph",
                 "password": "campus-pass-2026", "returnSecureToken": True},
        "follow_redirects": False,
    }
    repository.student_login_membership_matches.assert_called_once_with("student-uid", "23-01425")


@pytest.mark.parametrize(
    "row,student_id,email,expected",
    [
        ({"id": "24-98096", "registered_email": "student.demo@gmail.com",
          "enrollment_status": "active"}, "24-98096", " Student.Demo@Gmail.com ", True),
        ({"id": "24-98096", "registered_email": "jane.doe@student.pnm.edu.ph",
          "enrollment_status": "active"}, "24-98096", "jane.doe@student.pnm.edu.ph", True),
        ({"id": "24-98096", "registered_email": "jane.doe@student.pnm.edu.ph",
          "enrollment_status": "active"}, "24-98096", "other.name@student.pnm.edu.ph", False),
        ({"id": "24-98096", "registered_email": "jane.doe@student.pnm.edu.ph",
          "enrollment_status": "inactive"}, "24-98096", "jane.doe@student.pnm.edu.ph", False),
        (None, "24-98096", "jane.doe@student.pnm.edu.ph", False),
        ({"id": "24-98096", "registered_email": "jane.doe@student.pnm.edu.ph",
          "enrollment_status": "active"}, None, "jane.doe@student.pnm.edu.ph", False),
        ({"id": "24-98096", "registered_email": "jane.doe@student.pnm.edu.ph",
          "enrollment_status": "active"}, "24-98096", "JANE_DOE@example.com", False),
        ({"id": "24-98096", "registered_email": "jane.doe@student.pnm.edu.ph",
          "enrollment_status": "active"}, "24-98096", "Jane.Doe@student.pnm.edu.ph", True),
    ],
)
def test_student_verification_requires_exact_active_registrar_record(
    row, student_id, email, expected
):
    assert student_record_matches(row, student_id, email) is expected


# --- Student onboarding: one Turnstile check, and no second password for password accounts ---

EMAIL = "juan.delacruz@student.pnm.edu.ph"
COMPLETE = "/api/v1/auth/complete-student-onboarding"
COMPLETION_BODY = {"student_id": "23-01425", "challenge_id": "00000000-0000-0000-0000-000000000001"}


def _firebase_account(monkeypatch, verifier, providers, *, auth_time=None):
    monkeypatch.setattr(verifier, "verify", lambda _: VerifiedPrincipal(
        uid="student-uid", email=EMAIL, email_verified=True,
        auth_time=int(time.time()) - 5 if auth_time is None else auth_time,
    ))
    updates = []
    monkeypatch.setattr("services.gateway.app.onboarding.initialize_firebase", lambda *_: object())
    monkeypatch.setattr(
        "services.gateway.app.onboarding.firebase_auth.get_user",
        lambda *_a, **_k: SimpleNamespace(
            email=EMAIL,
            provider_data=[SimpleNamespace(provider_id=item) for item in providers],
        ),
    )
    monkeypatch.setattr(
        "services.gateway.app.onboarding.firebase_auth.update_user",
        lambda uid, **kwargs: updates.append((uid, kwargs)),
    )
    return updates


def test_email_signup_account_completes_without_a_second_password(setup, monkeypatch):
    client, verifier, repository = setup
    # Older than the 10-minute recency window: no credential changes, so none is demanded.
    updates = _firebase_account(monkeypatch, verifier, ["password"],
                                auth_time=int(time.time()) - 3600)
    repository.complete_student_onboarding.return_value = {"status": "active"}

    result = client.post(COMPLETE, headers=HEADERS, json=COMPLETION_BODY)

    assert result.status_code == 200
    assert updates == []
    repository.complete_student_onboarding.assert_called_once()


def test_email_signup_password_is_never_overwritten_even_if_one_is_sent(setup, monkeypatch):
    client, verifier, repository = setup
    updates = _firebase_account(monkeypatch, verifier, ["password"])
    repository.complete_student_onboarding.return_value = {"status": "active"}

    result = client.post(COMPLETE, headers=HEADERS,
                         json={**COMPLETION_BODY, "password": "Campus-password-26!"})

    assert result.status_code == 200
    assert updates == []


def test_google_account_must_supply_a_password_and_it_is_set_once(setup, monkeypatch):
    client, verifier, repository = setup
    updates = _firebase_account(monkeypatch, verifier, ["google.com"])
    repository.complete_student_onboarding.return_value = {"status": "active"}

    missing = client.post(COMPLETE, headers=HEADERS, json=COMPLETION_BODY)
    assert missing.status_code == 422
    repository.complete_student_onboarding.assert_not_called()

    result = client.post(COMPLETE, headers=HEADERS,
                         json={**COMPLETION_BODY, "password": "Campus-password-26!"})
    assert result.status_code == 200
    assert len(updates) == 1
    assert updates[0][0] == "student-uid"
    assert updates[0][1]["password"] == "Campus-password-26!"


def test_google_account_needs_a_recent_sign_in_only_to_set_its_password(setup, monkeypatch):
    client, verifier, repository = setup
    updates = _firebase_account(monkeypatch, verifier, ["google.com"],
                                auth_time=int(time.time()) - 3600)

    result = client.post(COMPLETE, headers=HEADERS,
                         json={**COMPLETION_BODY, "password": "Campus-password-26!"})

    assert result.status_code == 403
    assert result.json()["error"]["message"] == "Sign in again to create your portal password"
    assert updates == []
    repository.complete_student_onboarding.assert_not_called()


def test_account_with_no_known_sign_in_provider_is_refused(setup, monkeypatch):
    client, verifier, repository = setup
    _firebase_account(monkeypatch, verifier, ["facebook.com"])

    result = client.post(COMPLETE, headers=HEADERS, json=COMPLETION_BODY)

    assert result.status_code == 403
    repository.complete_student_onboarding.assert_not_called()


def test_verify_student_needs_no_turnstile_but_still_rejects_a_bad_one(setup, monkeypatch):
    client, verifier, repository = setup
    monkeypatch.setattr(verifier, "verify", lambda _: VerifiedPrincipal(
        uid="student-uid", email=EMAIL, email_verified=True))
    monkeypatch.setattr(main.settings, "otp_hmac_secret", SecretStr("test-secret"))
    repository.verify_student_challenge.return_value = {"status": "verified"}
    body = {"student_id": "24-98096", "challenge_id": "00000000-0000-0000-0000-000000000001",
            "code": "123456"}

    assert client.post("/api/v1/auth/verify-student", headers=HEADERS, json=body).status_code == 200

    async def reject(*_args):
        raise HTTPException(403, "Human verification failed")

    monkeypatch.setattr(onboarding, "verify_turnstile_token", reject)
    rejected = client.post("/api/v1/auth/verify-student", headers=HEADERS,
                           json={**body, "turnstile_token": "bad"})
    assert rejected.status_code == 403
    assert repository.verify_student_challenge.call_count == 1


def test_sending_a_code_still_requires_turnstile(setup):
    client, _, repository = setup
    result = client.post("/api/v1/auth/student-verification-challenges", headers=HEADERS,
                         json={"student_id": "24-98096"})
    assert result.status_code == 422
    repository.issue_student_challenge.assert_not_called()
