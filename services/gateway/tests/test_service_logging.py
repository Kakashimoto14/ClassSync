"""Structured reason codes reach the log line; secrets and personal data never do."""

import importlib
import io
import json
import logging

import pytest
from classync_contracts.service_logging import StructuredFormatter, configure_logging


@pytest.fixture(autouse=True)
def enabled_logging():
    # The OCR worker module calls logging.disable() when a test imports it.
    previous = logging.root.manager.disable
    logging.disable(logging.NOTSET)
    yield
    logging.disable(previous)


def render(message, *args, level=logging.WARNING, **extra):
    logger = logging.getLogger("services.test.logging")
    stream = io.StringIO()
    handler = logging.StreamHandler(stream)
    handler.setFormatter(StructuredFormatter())
    logger.addHandler(handler)
    try:
        logger.log(level, message, *args, extra=extra)
    finally:
        logger.removeHandler(handler)
    return stream.getvalue()


def test_reason_and_failure_codes_are_written():
    line = render(
        "email_action_notification_failed",
        reason_code="notification_timeout",
        failure_type="ReadTimeout",
        action="verifyEmail",
        request_id="req-123",
    )

    assert json.loads(line) == {
        "level": "WARNING",
        "logger": "services.test.logging",
        "event": "email_action_notification_failed",
        "reason_code": "notification_timeout",
        "failure_type": "ReadTimeout",
        "action": "verifyEmail",
        "request_id": "req-123",
    }


@pytest.mark.parametrize(
    "secret",
    [
        "https://api.invalid/v1?key=AIzaSyA-not-a-real-key-000000",
        "AIzaSyA-not-a-real-key-000000",
        "Authorization: Bearer abc.def.ghi",
        "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl",
        "https://app.invalid/auth/action?mode=verifyEmail&oobCode=one-time-code-value",
        "password=Campus-password-26!",
        "re_NotARealResendKey123456",
        "postgresql://runtime:database-password@db.invalid/classsync",
        "juan.delacruz@student.pnm.edu.ph",
        "student 23-01425",
    ],
)
def test_secrets_and_personal_data_are_redacted_from_messages_and_fields(secret):
    line = render("provider failed: %s", secret, failure_message=secret)

    for part in (
        "AIzaSy",
        "abc.def.ghi",
        "eyJhbGci",
        "one-time-code-value",
        "Campus-password",
        "re_NotARealResendKey",
        "database-password",
        "juan.delacruz",
        "23-01425",
    ):
        assert part not in line
    assert "[redacted]" in line


def test_fields_outside_the_allow_list_are_dropped():
    line = render(
        "membership_lookup_unavailable",
        token="session-token-value",
        email="person@example.invalid",
        password="hunter2-hunter2",
        reason_code="lookup_unavailable",
    )

    assert "session-token-value" not in line and "hunter2" not in line
    assert "person@example" not in line
    assert json.loads(line)["reason_code"] == "lookup_unavailable"


def test_exceptions_are_named_without_their_message_or_traceback():
    logger = logging.getLogger("services.test.logging")
    stream = io.StringIO()
    handler = logging.StreamHandler(stream)
    handler.setFormatter(StructuredFormatter())
    logger.addHandler(handler)
    try:
        try:
            raise ValueError("password=do-not-write-me")
        except ValueError:
            logger.exception("unhandled")
    finally:
        logger.removeHandler(handler)

    assert json.loads(stream.getvalue())["exception"] == "ValueError"
    assert "do-not-write-me" not in stream.getvalue()


@pytest.mark.parametrize("service", ["gateway", "academic", "scheduling", "notification"])
def test_every_service_installs_the_formatter_once(service):
    importlib.import_module(f"services.{service}.app.main")
    configure_logging()
    root = logging.getLogger()
    installed = [h for h in root.handlers if isinstance(h.formatter, StructuredFormatter)]

    assert len(installed) == 1
    assert logging.getLogger("services").level == logging.INFO
    # httpx logs whole request URLs at INFO, which can carry provider keys.
    assert logging.getLogger("httpx").level >= logging.WARNING
