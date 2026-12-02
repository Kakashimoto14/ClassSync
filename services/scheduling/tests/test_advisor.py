import asyncio
import json
from contextlib import asynccontextmanager

import httpx
import pytest
from pydantic import SecretStr

from services.scheduling.app import advisor


class Settings:
    gemini_api_key = SecretStr("test-secret")
    gemini_model = "gemini-3.5-flash-lite"


def test_advisor_returns_clean_fallback_without_key():
    settings = Settings()
    settings.gemini_api_key = None
    result = asyncio.run(advisor._advise(settings, {"count": 1}, shape="health"))
    assert not result.available
    assert "Deterministic" in result.message


def test_advisor_validates_json_and_uses_ten_second_timeout(monkeypatch):
    captured = {}

    class Client:
        def __init__(self, **kwargs):
            captured.update(kwargs)

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        def stream(self, method, url, **kwargs):
            captured["method"] = method
            captured["url"] = url
            captured["request"] = kwargs

            class Response:
                status_code = 200

                async def aiter_bytes(self):
                    body = {
                        "candidates": [
                            {
                                "content": {
                                    "parts": [
                                        {
                                            "text": json.dumps(
                                                {
                                                    "suggestions": [
                                                        {
                                                            "option_id": "opt-1",
                                                            "reason": "This room is free.",
                                                        }
                                                    ]
                                                }
                                            )
                                        }
                                    ]
                                }
                            }
                        ]
                    }
                    yield json.dumps(body).encode()

            @asynccontextmanager
            async def response_stream():
                yield Response()

            return response_stream()

    monkeypatch.setattr(advisor.httpx, "AsyncClient", Client)
    prompt = {"alternatives": [{"option_id": "opt-1", "day": 1, "start": 480}]}
    candidate = advisor.Assignment(
        id="assignment-1",
        offering_id="offering-1",
        day=1,
        start=480,
        end=600,
        room_id="room-1",
        teacher_id="teacher-1",
        section_id="section-1",
        subject_id="subject-1",
    )
    result = asyncio.run(
        advisor._advise(
            Settings(), prompt, shape="conflict", option_assignments={"opt-1": candidate}
        )
    )
    assert result.available and result.suggestions[0].assignment.room_id == "room-1"
    assert result.suggestions[0].reason == "This room is free."
    assert captured["timeout"] == 10.0 and captured["trust_env"] is False
    assert captured["method"] == "POST"
    assert "/v1beta/models/gemini-3.5-flash-lite:generateContent" in captured["url"]
    assert captured["request"]["headers"] == {"x-goog-api-key": "test-secret"}
    assert "params" not in captured["request"] and "test-secret" not in captured["url"]
    assert result.ai.source == "gemini" and result.ai.model == "gemini-3.5-flash-lite"


@pytest.mark.parametrize("failure", [httpx.TimeoutException("timeout"), ValueError("bad json")])
def test_advisor_provider_failures_are_clean(monkeypatch, failure):
    class Client:
        def __init__(self, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        def stream(self, *args, **kwargs):
            raise failure

    monkeypatch.setattr(advisor.httpx, "AsyncClient", Client)
    result = asyncio.run(advisor._advise(Settings(), {"count": 1}, shape="health"))
    assert not result.available
    assert "timeout" not in result.message.lower()
    assert "test-secret" not in result.message


ALLOWED_SCHEMA_KEYS = {"type", "properties", "items", "required", "minItems", "maxItems"}
ALLOWED_TOP_LEVEL = {"systemInstruction", "contents", "generationConfig"}
ALLOWED_GENERATION = {
    "responseMimeType",
    "responseSchema",
    "temperature",
    "maxOutputTokens",
}


def _schema_keys(node):
    if isinstance(node, dict):
        for key, value in node.items():
            if key != "properties":
                yield key
            yield from _schema_keys(value if key != "properties" else list(value.values()))
    elif isinstance(node, list):
        for item in node:
            yield from _schema_keys(item)


@pytest.mark.parametrize("shape", ["conflict", "health"])
def test_generate_content_payload_matches_google_contract(monkeypatch, shape):
    sent = {}

    class Client:
        def __init__(self, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        def stream(self, method, url, **kwargs):
            sent.update(kwargs)

            class Response:
                status_code = 200

                async def aiter_bytes(self):
                    yield b"{}"

            @asynccontextmanager
            async def context():
                yield Response()

            return context()

    monkeypatch.setattr(advisor.httpx, "AsyncClient", Client)
    asyncio.run(advisor._advise(Settings(), {"count": 1}, shape=shape))
    payload = sent["json"]
    assert set(payload) <= ALLOWED_TOP_LEVEL
    assert payload["contents"][0]["role"] == "user"
    assert set(payload["systemInstruction"]) == {"parts"}
    config = payload["generationConfig"]
    assert set(config) <= ALLOWED_GENERATION
    assert config["responseMimeType"] == "application/json"
    schema = config["responseSchema"]
    assert schema["type"] == "OBJECT"
    assert set(_schema_keys(schema)) <= ALLOWED_SCHEMA_KEYS
    assert "additionalProperties" not in json.dumps(schema)


@pytest.mark.parametrize(
    ("status", "body", "reason"),
    [
        (
            400,
            {"error": {"status": "INVALID_ARGUMENT", "details": [{"reason": "API_KEY_INVALID"}]}},
            "provider_key_invalid",
        ),
        (400, {"error": {"status": "FAILED_PRECONDITION"}}, "provider_precondition_failed"),
        (400, {"error": {"status": "INVALID_ARGUMENT"}}, "provider_invalid_argument"),
        (404, {"error": {"status": "NOT_FOUND"}}, "provider_model_not_found"),
        (429, {"error": {"status": "RESOURCE_EXHAUSTED"}}, "provider_quota_exhausted"),
        (400, "not json", "provider_http_400"),
    ],
)
def test_provider_rejections_get_a_specific_secret_free_reason(status, body, reason):
    raw = body.encode() if isinstance(body, str) else json.dumps(body).encode()
    assert advisor.provider_reason(status, raw) == reason
