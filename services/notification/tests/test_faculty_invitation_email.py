import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from services.notification.app import main
from services.notification.app.email_templates import render_faculty_invitation_email

TOKEN = "A" * 43
URL = "https://classsync.example.edu/auth/teacher-invite#invite=" + TOKEN
BODY = {"email": "Teacher@Example.edu", "invite_url": URL, "expires_in_hours": 48}
HEADERS = {"X-ClassSync-Service-Token": "internal"}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(main.settings, "notification_service_token", SecretStr("internal"))
    monkeypatch.setattr(main.settings, "classsync_web_url", "https://classsync.example.edu")
    return TestClient(main.app)


def test_invitation_email_requires_the_internal_service_token(client):
    assert client.post("/internal/v1/faculty-invitation-email", json=BODY).status_code == 403


@pytest.mark.parametrize("url", [
    "https://evil.example.com/auth/teacher-invite#invite=" + TOKEN,
    "https://classsync.example.edu/auth/login#invite=" + TOKEN,
    "https://classsync.example.edu/auth/teacher-invite?invite=" + TOKEN,
    "https://classsync.example.edu/auth/teacher-invite#invite=short",
    "https://classsync.example.edu/auth/teacher-invite#invite=" + TOKEN + "&next=x",
])
def test_invitation_email_accepts_only_a_same_origin_fragment_link(client, url):
    result = client.post("/internal/v1/faculty-invitation-email",
                         json={**BODY, "invite_url": url}, headers=HEADERS)
    assert result.status_code == 422


def test_invitation_email_delivers_the_link(client, monkeypatch):
    sent = {}

    async def deliver(email, subject, text, html):
        sent.update(email=email, subject=subject, text=text, html=html)

    monkeypatch.setattr(main, "deliver_email", deliver)
    result = client.post("/internal/v1/faculty-invitation-email", json=BODY, headers=HEADERS)
    assert result.status_code == 202
    assert sent["email"] == "teacher@example.edu"
    assert sent["subject"] == "Your ClassSync Teacher Portal invitation"
    assert URL in sent["text"] and "2 days" in sent["text"]


def test_invitation_template_escapes_and_states_expiry():
    html, text = render_faculty_invitation_email(URL + '"><b>', 30)
    assert '"><b>' not in html and "30 hours" in text
    assert "click here" not in (html + text).lower()
