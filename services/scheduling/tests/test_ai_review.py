"""Campus-scale AI review: whole-draft summary, neighbourhood repair, validator authority.

Gemini is always replaced by an in-process transport; nothing here leaves the machine.
"""

import json
import logging
import time
from contextlib import asynccontextmanager
from types import SimpleNamespace

import pytest
from classync_contracts.scheduling import Assignment, GenerationInput
from fastapi.testclient import TestClient
from pydantic import SecretStr

from services.scheduling.app import advisor, main
from services.scheduling.app.validation import validate_timetable
from services.scheduling.tests.test_engine import tiny

KEY = "test-gemini-secret"
DRAFT = "11111111-1111-1111-1111-111111111111"
SESSIONS = 250
STARTS = (420, 600, 780, 960)  # four 180-minute blocks per day
GROUPS = 11  # rooms/teachers needed per block for 250 sessions over 24 blocks


def campus(count=SESSIONS):
    """A conflict-free draft far above the old 120-session cap, without running the solver."""
    base = tiny().model_dump()
    windows = [{"day": day, "start": 420, "end": 1140} for day in range(6)]
    room, teacher = base["rooms"][0], base["teachers"][0]
    section, offering = base["sections"][0], base["offerings"][0]
    base["operating_windows"] = windows
    base["rooms"] = [
        {
            **room,
            "id": f"room-{i}",
            "name": f"Room Secret {i}",
            "availability": windows,
            "blocked": [],
        }
        for i in range(GROUPS + 3)
    ]
    base["teachers"] = [
        {
            **teacher,
            "id": f"teacher-{i}",
            "name": f"Private Teacher {i}",
            "availability": windows,
            "unavailable": [],
        }
        for i in range(GROUPS * 2)
    ]
    base["sections"] = [
        {**section, "id": f"section-{i}", "custom_label": f"Cohort Secret {i}"}
        for i in range(GROUPS * 3)
    ]
    offerings, assignments = [], []
    for i in range(count):
        block, group = i % 24, i // 24
        day, start = block // 4, STARTS[block % 4]
        section_id = f"section-{group + GROUPS * (block % 3)}"
        offerings.append(
            {
                **offering,
                "id": f"offering-{i}",
                "subject_id": f"subject-{i}",
                "subject_name": f"Subject {i}",
                "section_id": section_id,
                "eligible_teacher_ids": [f"teacher-{group}", f"teacher-{group + GROUPS}"],
                "eligible_room_ids": [room["id"] for room in base["rooms"]],
                "patterns": [{"id": "one-180", "durations": [180]}],
            }
        )
        assignments.append(
            Assignment(
                id=f"assignment-{i}",
                offering_id=f"offering-{i}",
                day=day,
                start=start,
                end=start + 180,
                room_id=f"room-{group}",
                teacher_id=f"teacher-{group}",
                section_id=section_id,
                subject_id=f"subject-{i}",
            )
        )
    base["offerings"] = offerings
    inputs = GenerationInput.model_validate(base)
    return inputs, assignments


class Gemini:
    """Records each request and answers with whatever `reply(prompt)` returns."""

    def __init__(self, reply, status=200, error=None):
        self.reply, self.status, self.error, self.calls = reply, status, error, []

    def client(self, **kwargs):
        provider = self

        class Client:
            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                return False

            def stream(self, method, url, **request):
                prompt = json.loads(request["json"]["contents"][0]["parts"][0]["text"])
                provider.calls.append({"url": url, "prompt": prompt, **request})

                class Response:
                    status_code = provider.status

                    async def aiter_bytes(self):
                        if provider.status >= 400:
                            yield json.dumps(provider.error or {}).encode()
                            return
                        text = json.dumps(provider.reply(prompt))
                        yield json.dumps(
                            {"candidates": [{"content": {"parts": [{"text": text}]}}]}
                        ).encode()

                @asynccontextmanager
                async def context():
                    yield Response()

                return context()

        return Client()


def first_options(prompt):
    return {
        "suggestions": [
            {"option_id": item["option_id"], "reason": "Shorter idle gap for this section."}
            for item in prompt["options"][:2]
        ]
    }


def first_findings(prompt):
    return {
        "observations": [
            {"finding_id": item["id"], "rationale": "Spread these sessions across more days."}
            for item in prompt["findings"][:3]
        ]
    }


@pytest.fixture(scope="module")
def draft():
    inputs, assignments = campus()
    validation = validate_timetable(inputs, assignments)
    assert validation.valid, validation.conflicts[:3]
    return SimpleNamespace(
        source="institutional",
        input_snapshot=inputs,
        generation_result=SimpleNamespace(assignments=assignments),
        validation=validation,
    )


@pytest.fixture
def advise(monkeypatch, draft):
    monkeypatch.setattr(main, "authorize", lambda *_: ("administrator", "admin"))
    monkeypatch.setattr(
        main, "connected_repository", lambda *_: SimpleNamespace(get=lambda _: draft)
    )
    monkeypatch.setattr(main.settings, "gemini_api_key", SecretStr(KEY))
    monkeypatch.setattr(main.settings, "gemini_model", "gemini-test-model")

    def call(kind, gemini, body=None):
        monkeypatch.setattr(advisor.httpx, "AsyncClient", gemini.client)
        response = TestClient(main.app).post(
            f"/api/v1/scheduling/drafts/{DRAFT}/advisor/{kind}", json=body
        )
        assert response.status_code == 200, response.text
        return response.json()

    return call


def assert_private(call):
    """The key travels only in its header; no names, labels or session ids leave the service."""
    assert call["headers"] == {"x-goog-api-key": KEY}
    assert KEY not in call["url"] and not call.get("params")
    sent = json.dumps(call["json"])
    assert KEY not in sent
    for private in ("Secret", "Private Teacher", "Subject ", "assignment-", "offering-"):
        assert private not in sent


def applied(draft, suggestion):
    moves = {
        item["id"]: Assignment(**item)
        for item in (suggestion["assignment"], suggestion.get("also_moves"))
        if item
    }
    return [moves.get(a.id, a) for a in draft.generation_result.assignments]


def test_campus_draft_gets_a_compact_whole_schedule_summary_from_gemini(advise, draft):
    gemini = Gemini(first_findings)
    result = advise("health", gemini)

    assert len(gemini.calls) == 1
    call = gemini.calls[0]
    assert_private(call)
    assert call["prompt"]["metrics"]["sessions"] == SESSIONS
    assert len(json.dumps(call["prompt"])) < 6000
    assert result["available"] is True
    assert result["ai"]["source"] == "gemini"
    assert result["ai"]["model"] == "gemini-test-model"
    assert isinstance(result["ai"]["latency_ms"], int)
    assert result["metrics"]["sessions"] == SESSIONS
    explained = [item for item in result["findings"] if item["rationale"]]
    assert explained and all(item["title"] and item["detail"] for item in explained)


def test_the_summary_does_not_grow_with_the_number_of_offerings(advise, draft):
    from services.scheduling.app import ai_review

    sizes = []
    for count in (50, SESSIONS):
        inputs, assignments = campus(count)
        prompt = ai_review.summary_prompt(
            *ai_review.diagnostics(inputs, assignments, validate_timetable(inputs, assignments))
        )
        sizes.append(len(json.dumps(prompt)))
    assert sizes[1] < sizes[0] * 1.5


def test_campus_repair_sends_only_the_neighbourhood_and_returns_validated_moves(advise, draft):
    gemini = Gemini(first_options)
    started = time.perf_counter()
    result = advise("conflict", gemini, {"assignment_id": "assignment-100"})
    elapsed = time.perf_counter() - started
    logging.getLogger(__name__).info("campus repair took %.2fs", elapsed)
    print(f"campus repair took {elapsed:.2f}s")

    assert len(gemini.calls) == 1
    call = gemini.calls[0]
    assert_private(call)
    assert 1 <= len(call["prompt"]["options"]) <= 8
    assert len(json.dumps(call["prompt"])) < 6000
    # Options are spread over more than the first day of the week.
    assert len({item["when"].split()[0] for item in call["prompt"]["options"]}) > 1
    assert result["ai"]["source"] == "gemini"
    assert result["suggestions"]
    for suggestion in result["suggestions"]:
        assert suggestion["assignment"]["id"] == "assignment-100"
        assert suggestion["reason"] == "Shorter idle gap for this section."
        assert validate_timetable(draft.input_snapshot, applied(draft, suggestion)).valid
    assert elapsed < 10


def test_an_unvalidated_move_named_by_gemini_is_rejected(advise, draft):
    gemini = Gemini(
        lambda _: {"suggestions": [{"option_id": "option-999", "reason": "Move it anywhere."}]}
    )
    result = advise("conflict", gemini, {"assignment_id": "assignment-100"})

    assert result["ai"]["source"] == "deterministic"
    assert result["ai"]["reason_code"] == "invalid_response"
    assert all(item["reason"] != "Move it anywhere." for item in result["suggestions"])
    for suggestion in result["suggestions"]:
        assert validate_timetable(draft.input_snapshot, applied(draft, suggestion)).valid


def test_every_ai_move_passes_the_validator_before_it_is_offered(advise, draft, monkeypatch):
    # Even if the provider layer were wrong, a clashing move must never reach the administrator.
    assignments = draft.generation_result.assignments
    clashing = assignments[100].model_copy(
        update={
            "day": assignments[0].day,
            "start": assignments[0].start,
            "end": assignments[0].end,
            "room_id": assignments[0].room_id,
        }
    )
    assert not validate_timetable(
        draft.input_snapshot, [clashing if a.id == clashing.id else a for a in assignments]
    ).valid

    async def injected(*_, **__):
        return advisor.ConflictAdvice(
            available=True,
            message="Injected",
            suggestions=[advisor.ConflictSuggestion(assignment=clashing, reason="Unsafe move")],
            ai=advisor.AIRun(source="gemini", model="gemini-test-model", latency_ms=1),
        )

    monkeypatch.setattr(main.ai_review, "_advise", injected)
    result = advise("conflict", Gemini(first_options), {"assignment_id": "assignment-100"})

    assert all(item["reason"] != "Unsafe move" for item in result["suggestions"])
    assert result["ai"]["source"] == "deterministic"
    assert result["ai"]["reason_code"] == "failed_validation"


@pytest.mark.parametrize(
    ("key", "status", "reason"),
    [(None, 200, "not_configured"), (SecretStr(KEY), 429, "provider_http_429")],
)
def test_fallback_is_labelled_and_still_offers_validated_moves(
    advise, draft, monkeypatch, caplog, key, status, reason
):
    monkeypatch.setattr(main.settings, "gemini_api_key", key)
    gemini = Gemini(first_options, status=status)
    with caplog.at_level(logging.INFO):
        result = advise("conflict", gemini, {"assignment_id": "assignment-100"})

    assert result["available"] is True and result["suggestions"]
    assert result["ai"] == {
        "source": "deterministic",
        "model": None,
        "latency_ms": None,
        "reason_code": reason,
    }
    assert KEY not in caplog.text and KEY not in json.dumps(result)


def test_a_400_with_a_bad_key_reports_the_real_reason(advise, draft, monkeypatch):
    monkeypatch.setattr(main.settings, "gemini_api_key", SecretStr(KEY))
    error = {"error": {"status": "INVALID_ARGUMENT", "details": [{"reason": "API_KEY_INVALID"}]}}
    result = advise(
        "conflict",
        Gemini(first_options, status=400, error=error),
        {"assignment_id": "assignment-100"},
    )
    assert result["available"] is True and result["suggestions"]
    assert result["ai"]["reason_code"] == "provider_key_invalid"


def test_health_without_gemini_still_returns_the_deterministic_findings(advise, monkeypatch):
    monkeypatch.setattr(main.settings, "gemini_api_key", None)
    result = advise("health", Gemini(first_findings))

    assert result["ai"]["source"] == "deterministic"
    assert result["findings"] and all(item["rationale"] is None for item in result["findings"])
    assert "Private Teacher" in json.dumps(result["findings"])  # shown to the administrator only


def test_health_rejects_a_finding_the_server_did_not_issue(advise):
    gemini = Gemini(
        lambda _: {"observations": [{"finding_id": "made-up", "rationale": "Invented."}]}
    )
    result = advise("health", gemini)

    assert result["ai"] == {
        "source": "deterministic",
        "model": None,
        "latency_ms": None,
        "reason_code": "invalid_response",
    }
    assert "Invented." not in json.dumps(result)


# --- M2: plain English, ids never shown, ranking that follows the problem being fixed ---------


def test_gemini_is_given_readable_times_and_a_plain_english_brief(advise, draft):
    gemini = Gemini(first_options)
    advise("conflict", gemini, {"assignment_id": "assignment-100"})
    system = gemini.calls[0]["json"]["systemInstruction"]["parts"][0]["text"]
    prompt = gemini.calls[0]["prompt"]
    assert "not technical" in system and "Never quote an id" in system
    assert "when" in prompt["target"] and "day" not in prompt["target"]
    for option in prompt["options"]:
        assert option["when"].split()[0] in advisor_days()
        assert "day" not in option and "start" not in option


def advisor_days():
    return {"Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"}


def test_a_quoted_internal_id_is_replaced_by_the_finding_title():
    quoted = "Compare option-2 with room-1: this is worth a look. Then check gap-3."
    text = advisor.plain_text(quoted, {"room-1": "PRRC 302 is 71% booked"})
    assert "option-2" not in text and "room-1" not in text and "gap-3" not in text
    assert "PRRC 302 is 71% booked" in text and "this option" in text


def test_long_advice_is_cut_at_a_sentence_never_in_the_middle_of_one():
    sentence = "Moving this class to Tuesday frees the busiest room for the afternoon."
    text = advisor.plain_text(f"{sentence} {sentence} {sentence} {sentence}", limit=150)
    assert text.endswith(".") and len(text) <= 150
    assert text.count(sentence) == 2
    unbroken = advisor.plain_text("word " * 100, limit=60)
    assert unbroken.endswith("…") and len(unbroken) <= 61 and not unbroken.endswith("wo…")
    assert advisor.plain_text("Short and clear.") == "Short and clear."


def test_gemini_ids_in_the_rationale_never_reach_the_administrator(advise, draft):
    def quoting(prompt):
        return {
            "observations": [
                {
                    "finding_id": item["id"],
                    "rationale": f"See {item['id']} and option-1 before you decide.",
                }
                for item in prompt["findings"][:2]
            ]
        }

    result = advise("health", Gemini(quoting))
    explained = [item for item in result["findings"] if item["rationale"]]
    assert explained
    for item in explained:
        assert item["id"] not in item["rationale"] and "option-1" not in item["rationale"]
        assert item["title"] in item["rationale"]


def test_findings_use_plain_titles(advise, draft):
    result = advise("health", Gemini(first_findings))
    for finding in result["findings"]:
        assert "_" not in finding["title"] and "×" not in finding["title"]


@pytest.mark.parametrize("addresses", ["room", "faculty", "gap", "conflict", None])
def test_the_goal_is_stated_to_gemini_and_every_move_stays_valid(advise, draft, addresses):
    gemini = Gemini(first_options)
    body = {"assignment_id": "assignment-100"}
    if addresses:
        body["addresses"] = addresses
    result = advise("conflict", gemini, body)
    task = gemini.calls[0]["prompt"]["task"]
    assert ("quieter room" in task) == (addresses == "room")
    assert result["suggestions"]
    for suggestion in result["suggestions"]:
        assert validate_timetable(draft.input_snapshot, applied(draft, suggestion)).valid


def test_fixing_a_busy_room_tries_other_rooms_first(advise, draft):
    target = draft.generation_result.assignments[100]
    result = advise(
        "conflict",
        Gemini(lambda prompt: {"suggestions": []}),
        {"assignment_id": target.id, "addresses": "room"},
    )
    assert result["ai"]["source"] == "deterministic"
    assert result["suggestions"]
    assert all(item["assignment"]["room_id"] != target.room_id for item in result["suggestions"])
    for item in result["suggestions"]:
        assert "Room Secret" in item["reason"] or "room" in item["reason"].lower()
        assert "assignment-" not in item["reason"] and "room-" not in item["reason"]


def test_an_unknown_goal_is_rejected_before_any_work(advise, draft, monkeypatch):
    monkeypatch.setattr(main, "authorize", lambda *_: ("administrator", "admin"))
    response = TestClient(main.app).post(
        f"/api/v1/scheduling/drafts/{DRAFT}/advisor/conflict",
        json={"assignment_id": "assignment-100", "addresses": "everything"},
    )
    assert response.status_code == 422
