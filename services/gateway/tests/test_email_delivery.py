"""Verification and reset mail report what the mail provider actually answered."""

import asyncio
import logging
from types import SimpleNamespace

import httpx
import pytest
from classync_contracts.identity import VerifiedPrincipal
from fastapi.testclient import TestClient
from pydantic import SecretStr

from services.gateway.app import main, onboarding

HEADERS = {"Authorization": "Bearer e30.e30.synthetic-signature"}
EMAIL = "student.demo@gmail.com"
VERIFY = "/api/v1/auth/send-verification-email"
RESET = "/api/v1/auth/request-password-reset"


@pytest.fixture(autouse=True)
def enabled_logging():
    # The OCR worker module calls logging.disable() when a test imports it.
    previous = logging.root.manager.disable
    logging.disable(logging.NOTSET)
    yield
    logging.disable(previous)


@pytest.fixture
def mail(identity_adapters, monkeypatch):
    verifier, _ = identity_adapters(main)
    with onboarding._LOGIN_LOCK:
        onboarding._LOGIN_ATTEMPTS.clear()
    with onboarding._EMAIL_SEND_LOCK:
        onboarding._EMAIL_SENDS.clear()
    monkeypatch.setattr(main.settings, "notification_service_token", SecretStr("service-secret"))
    monkeypatch.setattr(main.settings, "classsync_web_url", "https://class-sync-bhiv.vercel.app")
    monkeypatch.setattr(
        verifier,
        "verify",
        lambda _: VerifiedPrincipal(uid="gmail-student", email=EMAIL, email_verified=False),
    )

    async def allow_turnstile(*_):
        return None

    monkeypatch.setattr(onboarding, "verify_turnstile_token", allow_turnstile)
    state = SimpleNamespace(status=202, delay=0.0, raises=None, link_error=None, sent=[])

    class FirebaseAuth:
        class ActionCodeSettings:
            def __init__(self, *, url):
                pass

        class UserNotFoundError(Exception):
            pass

        @staticmethod
        def link(mode):
            if state.link_error:
                raise state.link_error
            return f"https://firebase.invalid/action?mode={mode}&oobCode=one-use"

        @staticmethod
        def generate_email_verification_link(*_, **__):
            return FirebaseAuth.link("verifyEmail")

        @staticmethod
        def generate_password_reset_link(*_, **__):
            return FirebaseAuth.link("resetPassword")

    class Client:
        def __init__(self, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

        async def post(self, url, *, json, headers):
            await asyncio.sleep(state.delay)
            if state.raises:
                raise state.raises
            state.sent.append(json)
            return httpx.Response(state.status, request=httpx.Request("POST", url))

    monkeypatch.setattr(onboarding, "initialize_firebase", lambda *_: "firebase-app")
    monkeypatch.setattr(onboarding, "firebase_auth", FirebaseAuth)
    monkeypatch.setattr(onboarding.httpx, "AsyncClient", Client)
    state.auth = FirebaseAuth
    state.client = TestClient(main.app)
    state.verify = lambda: state.client.post(VERIFY, headers=HEADERS)
    state.reset = lambda: state.client.post(
        RESET, json={"email": EMAIL, "turnstile_token": "single-use"}
    )
    return state


def failure(response):
    assert response.status_code == 503, response.text
    assert response.headers["cache-control"] == "no-store"
    error = response.json()["error"]
    assert "accepted" not in response.text
    assert "service-secret" not in response.text and "one-use" not in response.text
    return error["code"]


@pytest.mark.parametrize("send", ["verify", "reset"])
def test_a_rejected_delivery_is_reported_and_can_be_retried_at_once(mail, send, caplog):
    mail.status = 503

    assert failure(getattr(mail, send)()) == "email_delivery_failed"
    # No cooldown is kept for a message that was never sent.
    mail.status = 202
    again = getattr(mail, send)()
    assert again.status_code == (202 if send == "verify" else 200), again.text
    assert mail.sent
    record = next(r for r in caplog.records if r.getMessage() == "email_delivery_failed")
    assert record.reason_code == "notification_http_503"


@pytest.mark.parametrize("send", ["verify", "reset"])
def test_link_generation_failure_is_not_reported_as_sent(mail, send):
    mail.link_error = RuntimeError("firebase is down")

    assert failure(getattr(mail, send)()) == "email_delivery_failed"
    assert mail.sent == []


@pytest.mark.parametrize("send", ["verify", "reset"])
def test_missing_mail_configuration_fails_before_any_account_lookup(mail, send, monkeypatch):
    monkeypatch.setattr(main.settings, "notification_service_token", None)
    mail.link_error = AssertionError("must not look up the account")

    assert failure(getattr(mail, send)()) == "email_delivery_failed"


def test_a_silent_provider_is_bounded_and_reported_as_unconfirmed(mail, monkeypatch):
    monkeypatch.setattr(onboarding, "EMAIL_DELIVERY_TIMEOUT_SECONDS", 0.05)
    mail.delay = 5

    assert failure(mail.verify()) == "email_delivery_unconfirmed"
    # It may still arrive, so the cooldown stays.
    assert mail.verify().status_code == 429


def test_provider_timeout_is_unconfirmed(mail):
    mail.raises = httpx.ReadTimeout("slow")

    assert failure(mail.verify()) == "email_delivery_unconfirmed"


def test_success_is_reported_only_after_the_provider_answered(mail):
    result = mail.verify()

    assert result.status_code == 202 and result.json() == {"data": {"accepted": True}}
    assert [message["mode"] for message in mail.sent] == ["verifyEmail"]


def test_unknown_account_reset_stays_generic(mail):
    mail.link_error = mail.auth.UserNotFoundError()

    result = mail.reset()

    assert result.status_code == 200 and result.json() == {"data": {"accepted": True}}
    assert mail.sent == []


@pytest.mark.parametrize("name", ["UserNotFoundError", "EmailNotFoundError"])
def test_every_unknown_account_error_stays_generic(mail, monkeypatch, name):
    # The real SDK raises different classes for an unknown user and an unknown email. Treating
    # either as a delivery failure would reveal which addresses have accounts.
    from firebase_admin import auth as real

    monkeypatch.setattr(mail.auth, "UserNotFoundError", real.UserNotFoundError)
    monkeypatch.setattr(mail.auth, "EmailNotFoundError", real.EmailNotFoundError, raising=False)
    mail.link_error = getattr(real, name)("no such account")

    result = mail.reset()

    assert result.status_code == 200 and result.json() == {"data": {"accepted": True}}
    assert mail.sent == []


def test_the_unused_password_reset_proxy_is_gone(mail):
    result = mail.client.post(
        "/api/v1/auth/complete-password-reset",
        json={"oob_code": "opaque-code", "password": "Campus-password-26!"},
    )

    assert result.status_code == 404
    assert "/api/v1/auth/complete-password-reset" not in main.app.openapi()["paths"]
