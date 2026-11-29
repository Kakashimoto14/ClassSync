"""Optional, bounded Gemini explanations for administrator schedule review."""

import json
import logging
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


def fallback(reason_code: str) -> AIRun:
    return AIRun(source="deterministic", reason_code=reason_code)


async def _advise(
    settings,
    prompt: dict,
    *,
    shape: Literal["conflict", "health"],
    option_assignments: dict[str, Assignment] | None = None,
    finding_ids: set[str] | None = None,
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
        "You advise a university scheduling administrator. The administrator makes every decision. "
        "Use only supplied facts and do not invent availability. Days are 0=Monday and times are "
        "minutes after midnight. Return JSON matching " + schema
    )
    payload = {
        "system_instruction": {"parts": [{"text": system}]},
        "contents": [{"parts": [{"text": json.dumps(prompt, separators=(",", ":"))}]}],
        "generationConfig": {
            "responseMimeType": "application/json",
            "temperature": 0.2,
            "maxOutputTokens": 1024,
        },
    }
    started = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=10.0, trust_env=False) as client:
            async with client.stream(
                "POST",
                f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                # Never in the URL: request URLs are routinely written to client and proxy logs.
                headers={"x-goog-api-key": key.get_secret_value()},
                json=payload,
            ) as response:
                response.raise_for_status()
                chunks = bytearray()
                async for chunk in response.aiter_bytes():
                    if len(chunks) + len(chunk) > 16 * 1024:
                        raise ValueError("provider response exceeds size limit")
                    chunks.extend(chunk)
        text = json.loads(chunks)["candidates"][0]["content"]["parts"][0]["text"]
        value = json.loads(text)
        items = value.get("suggestions" if shape == "conflict" else "observations")
        if not isinstance(items, list) or not 1 <= len(items) <= (3 if shape == "conflict" else 5):
            raise ValueError("invalid response shape")
        ran = AIRun(
            source="gemini",
            model=model,
            latency_ms=round((time.perf_counter() - started) * 1000),
        )
        if shape == "conflict":
            options = option_assignments or {}
            selected = {}
            for item in items:
                option_id = str(item.get("option_id"))
                option = options.get(option_id)
                reason = item.get("reason")
                if option is None or not isinstance(reason, str) or not reason.strip():
                    raise ValueError("unknown conflict option")
                selected[option_id] = ConflictSuggestion(assignment=option, reason=reason[:240])
            return ConflictAdvice(
                available=True,
                message="Ranked by Gemini. Each move already passed deterministic validation.",
                suggestions=list(selected.values()),
                ai=ran,
            )
        observations = {}
        for item in items:
            finding_id = item.get("finding_id")
            rationale = item.get("rationale")
            if finding_id not in (finding_ids or set()):
                raise ValueError("unknown finding")
            if not isinstance(rationale, str) or not rationale.strip():
                raise ValueError("invalid rationale")
            observations[finding_id] = rationale.strip()[:300]
        return Advice(
            available=True,
            message="Gemini notes are advisory; verify each change before saving.",
            suggestions=list(observations.values()),
            observations=observations,
            ai=ran,
        )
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
