"""Optional, bounded Gemini explanations for administrator schedule review."""

import asyncio
import json
import logging
import random
import re
import time
from typing import Literal

import httpx
from classync_contracts.scheduling import Assignment
from pydantic import BaseModel, Field, ValidationError

logger = logging.getLogger(__name__)
MODEL_PATTERN = re.compile(r"^[A-Za-z0-9._-]{1,80}$")


class AIRun(BaseModel):
    """Evidence of what produced a review: Gemini, or the deterministic fallback and why."""

    source: Literal["gemini", "deterministic"]
    model: str | None = None
    latency_ms: int | None = None
    reason_code: str | None = None


class Advice(BaseModel):
    available: bool
    message: str
    suggestions: list[str] = Field(default_factory=list, max_length=5)
    # Gemini rationale keyed by the server-issued finding id it explains.
    observations: dict[str, str] = Field(default_factory=dict)
    ai: AIRun | None = None


class ConflictPrompt(BaseModel):
    assignment_id: str = Field(min_length=1, max_length=100)
    # The kind of finding the Administrator is fixing; it decides which moves are tried first.
    addresses: Literal["conflict", "room", "faculty", "gap"] | None = None


class ConflictSuggestion(BaseModel):
    assignment: Assignment
    reason: str = Field(min_length=1, max_length=240)
    # A two-step repair also moves one flexible lecture; apply both or neither.
    also_moves: Assignment | None = None


class ConflictAdvice(BaseModel):
    available: bool
    message: str
    suggestions: list[ConflictSuggestion] = Field(default_factory=list, max_length=3)
    ai: AIRun | None = None


# Google reports the real cause of a 400 in the response body (`error.status` and
# `error.details[].reason`); the status code alone cannot tell a bad key from a bad model.
PROVIDER_REASONS = {
    "API_KEY_INVALID": "provider_key_invalid",
    "API_KEY_HTTP_REFERRER_BLOCKED": "provider_key_restricted",
    "API_KEY_IP_ADDRESS_BLOCKED": "provider_key_restricted",
    "API_KEY_SERVICE_BLOCKED": "provider_key_restricted",
    "RESOURCE_EXHAUSTED": "provider_quota_exhausted",
    "FAILED_PRECONDITION": "provider_precondition_failed",
    "NOT_FOUND": "provider_model_not_found",
    "PERMISSION_DENIED": "provider_permission_denied",
    "UNAUTHENTICATED": "provider_key_invalid",
    "INVALID_ARGUMENT": "provider_invalid_argument",
}


def provider_reason(status_code: int, body: bytes) -> str:
    """Map a Gemini error response to a stable, secret-free reason code."""
    try:
        error = json.loads(body).get("error", {})
        candidates = [d.get("reason") for d in error.get("details", []) if isinstance(d, dict)]
        candidates.append(error.get("status"))
        message = str(error.get("message", "")).lower()
    except (ValueError, AttributeError, TypeError):
        candidates, message = [], ""
    for candidate in candidates:
        if candidate in PROVIDER_REASONS:
            return PROVIDER_REASONS[candidate]
    if "location is not supported" in message:
        return "provider_precondition_failed"
    return f"provider_http_{status_code}"


class ProviderRejected(Exception):
    def __init__(self, reason_code: str, status_code: int | None = None):
        super().__init__(reason_code)
        self.reason_code = reason_code
        self.status_code = status_code


def fallback(reason_code: str) -> AIRun:
    return AIRun(source="deterministic", reason_code=reason_code)


INTERNAL_ID = re.compile(r"\b(?:option|conflict|room|faculty|gap)-\d+\b", re.IGNORECASE)
SENTENCE_END = re.compile(r"[.!?](?=\s|$)")


def plain_text(text: str, replacements: dict[str, str] | None = None, limit: int = 300) -> str:
    """Advice text for a dean: no internal ids, whole sentences, bounded length.

    `replacements` maps an id Gemini may have quoted to the title the Administrator sees.
    """
    value = " ".join(text.split())
    for key, title in (replacements or {}).items():
        value = re.sub(rf"\b{re.escape(key)}\b", title, value, flags=re.IGNORECASE)
    value = INTERNAL_ID.sub("this option", value)
    value = re.sub(r"\(\s*\)|\[\s*\]", "", value)
    value = " ".join(value.split())
    if len(value) <= limit:
        return value
    ends = [m.end() for m in SENTENCE_END.finditer(value) if m.end() <= limit]
    if ends:
        return value[: ends[-1]]
    cut = value[:limit].rsplit(" ", 1)[0].rstrip(",;:- ")
    return cut + "…"


class _Observation(BaseModel):
    finding_id: str = Field(min_length=1, max_length=120)
    rationale: str = Field(min_length=1, max_length=2000)


class _Observations(BaseModel):
    observations: list[_Observation] = Field(min_length=1, max_length=5)


class _Pick(BaseModel):
    option_id: str = Field(min_length=1, max_length=120)
    reason: str = Field(min_length=1, max_length=2000)


class _Picks(BaseModel):
    suggestions: list[_Pick] = Field(min_length=1, max_length=3)


# Without `responseSchema` Gemini does not run constrained decoding, which is the slow path.
# The schema is described in the prompt and every field is validated locally instead.
MAX_RESPONSE_BYTES = 64 * 1024
RETRYABLE_STATUS = {429, 500, 502, 503, 504}
ATTEMPTS = 2


async def _pause() -> None:
    """A short jittered wait before the single retry (replaced in tests)."""
    await asyncio.sleep(random.uniform(0.4, 0.9))


def _transient(error: Exception) -> bool:
    if isinstance(error, ProviderRejected):
        return error.status_code in RETRYABLE_STATUS
    return isinstance(error, httpx.TimeoutException | httpx.TransportError)


def _json_object(raw: bytes) -> dict:
    """The model's JSON object, tolerating a stray code fence around it."""
    text = json.loads(raw)["candidates"][0]["content"]["parts"][0]["text"]
    if not isinstance(text, str):
        raise ValueError("provider text is not a string")
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end < start:
        raise ValueError("provider text holds no JSON object")
    value = json.loads(text[start : end + 1])
    if not isinstance(value, dict):
        raise ValueError("provider JSON is not an object")
    return value


async def _generate(model: str, key: str, payload: dict, timeout: float) -> bytes:
    async with httpx.AsyncClient(timeout=timeout, trust_env=False) as client:
        async with client.stream(
            "POST",
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
            # Never in the URL: request URLs are routinely written to client and proxy logs.
            headers={"x-goog-api-key": key},
            json=payload,
        ) as response:
            chunks = bytearray()
            async for chunk in response.aiter_bytes():
                if len(chunks) + len(chunk) > MAX_RESPONSE_BYTES:
                    if response.status_code >= 400:
                        break
                    raise ValueError("provider response exceeds size limit")
                chunks.extend(chunk)
            if response.status_code >= 400:
                raise ProviderRejected(
                    provider_reason(response.status_code, bytes(chunks)), response.status_code
                )
    return bytes(chunks)




async def _advise(
    settings,
    prompt: dict,
    *,
    shape: Literal["conflict", "health"],
    option_assignments: dict[str, Assignment] | None = None,
    finding_ids: set[str] | None = None,
    finding_titles: dict[str, str] | None = None,
) -> Advice | ConflictAdvice:
    response_model = ConflictAdvice if shape == "conflict" else Advice

    def unavailable(message, reason_code):
        return response_model(available=False, message=message, ai=fallback(reason_code))

    temporary = (
        "AI advice is temporarily unavailable. Deterministic schedule checks remain available."
    )
    key = settings.gemini_api_key
    if key is None or not key.get_secret_value().strip():
        return unavailable(
            "AI advice is not configured. Deterministic schedule checks remain available.",
            "not_configured",
        )
    model = settings.gemini_model
    if not MODEL_PATTERN.fullmatch(model):
        logger.warning("scheduling_advisor_invalid_model", extra={"reason_code": "invalid_model"})
        return unavailable(temporary, "invalid_model")
    schema = (
        '{"suggestions":[{"option_id":"id from options","reason":"brief reason"}]}'
        " with 1 to 3 items"
        if shape == "conflict"
        else '{"observations":[{"finding_id":"id from findings","rationale":"brief advice"}]}'
        " with 1 to 5 items"
    )
    system = (
        "You advise a university dean who is not technical. The dean makes every decision. "
        "Use only supplied facts and do not invent availability. Write one or two short, plain "
        "sentences per item that say why it helps, for example 'Moves the class to a quieter "
        "room, so the busy room frees up'. Never quote an id such as option-1 or room-2, never "
        "write minutes after midnight or day numbers: say 'Wednesday 10:00 AM' using the "
        "supplied 'when' text. Reply with one JSON object and nothing else: no markdown and no "
        "code fence. The object must match " + schema
    )
    payload = {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": [
            {"role": "user", "parts": [{"text": json.dumps(prompt, separators=(",", ":"))}]}
        ],
        "generationConfig": {
            # JSON mode only. No `responseSchema` (slow constrained decoding) and no thinking
            # budget (gemini-3.5-flash-lite rejects `thinking_budget: 0`).
            "responseMimeType": "application/json",
            "temperature": 0.2,
            # Headroom for models that spend part of the budget on internal reasoning.
            "maxOutputTokens": 2048,
        },
    }
    timeout = float(getattr(settings, "gemini_timeout_seconds", 30.0))
    started = time.perf_counter()
    try:
        for attempt in range(1, ATTEMPTS + 1):
            try:
                raw = await _generate(model, key.get_secret_value(), payload, timeout)
                break
            except (ProviderRejected, httpx.HTTPError) as error:
                if attempt == ATTEMPTS or not _transient(error):
                    raise
                logger.info(
                    "scheduling_advisor_retry",
                    extra={"failure_type": type(error).__name__, "attempt": attempt},
                )
                await _pause()
        value = _json_object(raw)
        ran = AIRun(
            source="gemini",
            model=model,
            latency_ms=round((time.perf_counter() - started) * 1000),
        )
        if shape == "conflict":
            options = option_assignments or {}
            selected = {}
            for item in _Picks.model_validate(value).suggestions:
                option = options.get(item.option_id)
                if option is None or not item.reason.strip():
                    raise ValueError("unknown conflict option")
                selected[item.option_id] = ConflictSuggestion(
                    assignment=option, reason=plain_text(item.reason, limit=240)
                )
            return ConflictAdvice(
                available=True,
                message="Ranked by Gemini. Each move already passed deterministic validation.",
                suggestions=list(selected.values()),
                ai=ran,
            )
        observations = {}
        for item in _Observations.model_validate(value).observations:
            if item.finding_id not in (finding_ids or set()):
                raise ValueError("unknown finding")
            if not item.rationale.strip():
                raise ValueError("invalid rationale")
            observations[item.finding_id] = plain_text(
                item.rationale, finding_titles, limit=300
            )
        return Advice(
            available=True,
            message="Gemini notes are advisory; verify each change before saving.",
            suggestions=list(observations.values()),
            observations=observations,
            ai=ran,
        )
    except ProviderRejected as error:
        reason_code, failure_type = error.reason_code, type(error).__name__
    except httpx.HTTPStatusError as error:
        reason_code = f"provider_http_{error.response.status_code}"
        failure_type = type(error).__name__
    except httpx.TimeoutException as error:
        reason_code, failure_type = "provider_timeout", type(error).__name__
    except httpx.HTTPError as error:
        reason_code, failure_type = "provider_unavailable", type(error).__name__
    except (AttributeError, KeyError, IndexError, TypeError, ValueError, ValidationError) as error:
        reason_code, failure_type = "invalid_response", type(error).__name__
    logger.warning(
        "scheduling_advisor_unavailable",
        extra={"reason_code": reason_code, "failure_type": failure_type},
    )
    return unavailable(temporary, reason_code)
