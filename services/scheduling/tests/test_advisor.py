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


def test_advisor_validates_json_and_uses_the_configured_timeout(monkeypatch):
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
    assert captured["timeout"] == 30.0 and captured["trust_env"] is False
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


ALLOWED_TOP_LEVEL = {"systemInstruction", "contents", "generationConfig"}
ALLOWED_GENERATION = {"responseMimeType", "temperature", "maxOutputTokens"}


@pytest.mark.parametrize("shape", ["conflict", "health"])
def test_generate_content_payload_uses_json_mode_without_constrained_decoding(
    monkeypatch, shape
):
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
    # Constrained decoding is the slow path, and gemini-3.5-flash-lite rejects a zero thinking
    # budget, so neither may ever be sent.
    assert "responseSchema" not in config and "responseJsonSchema" not in config
    assert "thinkingConfig" not in config and "thinking_budget" not in json.dumps(payload)
    system = payload["systemInstruction"]["parts"][0]["text"]
    assert "JSON object" in system and ("suggestions" in system or "observations" in system)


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


class Scripted:
    """An `httpx.AsyncClient` stand-in that plays one scripted outcome per request."""

    def __init__(self, *outcomes):
        self.outcomes, self.requests, self.timeouts = list(outcomes), 0, []

    def client(self, **kwargs):
        script = self
        script.timeouts.append(kwargs.get("timeout"))

        class Client:
            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                return False

            def stream(self, method, url, **request):
                script.requests += 1
                outcome = script.outcomes.pop(0)
                if isinstance(outcome, Exception):
                    raise outcome

                class Response:
                    status_code = outcome[0]

                    async def aiter_bytes(self):
                        yield outcome[1]

                @asynccontextmanager
                async def context():
                    yield Response()

                return context()

        return Client()


def reply(text):
    body = {"candidates": [{"content": {"parts": [{"text": text}]}}]}
    return 200, json.dumps(body).encode()


GOOD = json.dumps({"observations": [{"finding_id": "room-1", "rationale": "Busy room."}]})


@pytest.fixture
def scripted(monkeypatch):
    async def no_wait():
        return None

    monkeypatch.setattr(advisor, "_pause", no_wait)

    def run(*outcomes, settings=None):
        provider = Scripted(*outcomes)
        monkeypatch.setattr(advisor.httpx, "AsyncClient", provider.client)
        result = asyncio.run(
            advisor._advise(
                settings or Settings(), {"count": 1}, shape="health", finding_ids={"room-1"}
            )
        )
        return provider, result

    return run


@pytest.mark.parametrize(
    "first",
    [
        httpx.ReadTimeout("slow"),
        httpx.ConnectError("reset"),
        (503, b'{"error":{"status":"UNAVAILABLE"}}'),
        (500, b"{}"),
        (429, b'{"error":{"status":"RESOURCE_EXHAUSTED"}}'),
    ],
)
def test_one_transient_failure_is_retried_and_the_second_attempt_answers(scripted, first):
    provider, result = scripted(first, reply(GOOD))
    assert provider.requests == 2
    assert result.available and result.ai.source == "gemini"
    assert result.observations == {"room-1": "Busy room."}


def test_two_timeouts_fall_back_once_with_the_timeout_reason(scripted):
    provider, result = scripted(httpx.ReadTimeout("slow"), httpx.ReadTimeout("slow"))
    assert provider.requests == 2
    assert not result.available and result.ai.reason_code == "provider_timeout"


@pytest.mark.parametrize(
    ("outcome", "reason"),
    [
        ((400, b'{"error":{"status":"INVALID_ARGUMENT"}}'), "provider_invalid_argument"),
        ((403, b'{"error":{"status":"PERMISSION_DENIED"}}'), "provider_permission_denied"),
        ((404, b'{"error":{"status":"NOT_FOUND"}}'), "provider_model_not_found"),
    ],
)
def test_a_permanent_provider_rejection_is_not_retried(scripted, outcome, reason):
    provider, result = scripted(outcome, reply(GOOD))
    assert provider.requests == 1
    assert not result.available and result.ai.reason_code == reason


def test_a_bad_answer_is_not_retried_and_never_shown(scripted):
    provider, result = scripted(reply("not json at all"), reply(GOOD))
    assert provider.requests == 1
    assert not result.available and result.ai.reason_code == "invalid_response"


def test_json_wrapped_in_a_code_fence_is_still_accepted(scripted):
    _, result = scripted(reply("```json\n" + GOOD + "\n```"))
    assert result.available and result.observations == {"room-1": "Busy room."}


def test_an_unknown_finding_id_is_rejected_by_local_validation(scripted):
    unknown = json.dumps({"observations": [{"finding_id": "ghost", "rationale": "x"}]})
    _, result = scripted(reply(unknown))
    assert not result.available and result.ai.reason_code == "invalid_response"


def test_an_empty_or_oversized_list_is_rejected_by_local_validation(scripted):
    many = {"observations": [{"finding_id": "room-1", "rationale": "x"}] * 6}
    _, result = scripted(reply(json.dumps(many)))
    assert result.ai.reason_code == "invalid_response"
    _, result = scripted(reply(json.dumps({"observations": []})))
    assert result.ai.reason_code == "invalid_response"


def test_the_timeout_comes_from_settings(scripted):
    settings = Settings()
    settings.gemini_timeout_seconds = 42.0
    provider, result = scripted(reply(GOOD), settings=settings)
    assert result.available and provider.timeouts == [42.0]


def test_a_fallback_is_never_remembered(scripted):
    """Every call goes to Gemini again: a timed-out analysis does not stick."""
    provider, first = scripted(httpx.ReadTimeout("slow"), httpx.ReadTimeout("slow"))
    assert not first.available
    provider, second = scripted(reply(GOOD))
    assert second.available and provider.requests == 1
