"""A stored draft is fully re-validated once per content hash, never trusted blindly."""

import pytest
from classync_contracts.scheduling import Enrollment, SaveDraftRequest

from services.scheduling.app import draft_rules
from services.scheduling.app.draft_repository import (
    DraftError,
    DraftRepository,
    digest,
    encode,
)
from services.scheduling.app.engine import generate_week
from services.scheduling.app.validation import validate_timetable
from services.scheduling.tests.test_ai_review import campus
from services.scheduling.tests.test_engine import tiny


@pytest.fixture(autouse=True)
def empty_cache():
    draft_rules._verified.clear()
    yield
    draft_rules._verified.clear()


@pytest.fixture
def stored(tmp_path):
    repo = DraftRepository(tmp_path / "drafts.sqlite3")
    repo.migrate()
    inputs = tiny()
    result = generate_week(inputs)
    repo.remember_run(inputs, result, "sandbox", "development-sandbox")
    draft, _ = repo.save(
        SaveDraftRequest(
            run_id=result.run_id,
            input_hash=result.input_hash,
            title="Review week",
            idempotency_key="test-key-1234",
        ),
        "sandbox",
        "development-sandbox",
    )
    return repo, draft


@pytest.fixture
def full_checks(monkeypatch):
    calls = []
    real = draft_rules.verified_result

    def counting(inputs, result):
        calls.append(result.run_id)
        return real(inputs, result)

    monkeypatch.setattr(draft_rules, "verified_result", counting)
    return calls


def test_repeated_reads_validate_the_timetable_once(stored, full_checks):
    repo, draft = stored
    full_checks.clear()
    for _ in range(4):
        assert repo.get(draft.id, "sandbox", "development-sandbox").id == draft.id
    assert len(full_checks) == 1


def test_listing_reuses_the_verification_from_a_read(stored, full_checks):
    repo, draft = stored
    full_checks.clear()
    repo.get(draft.id, "sandbox", "development-sandbox")
    listed = repo.list("sandbox", "development-sandbox")
    assert [item.id for item in listed.drafts] == [draft.id]
    assert len(full_checks) == 1


def test_a_corrupted_checksum_is_still_rejected_after_a_cached_success(stored):
    repo, draft = stored
    repo.get(draft.id, "sandbox", "development-sandbox")
    with repo.connection(write=True) as db:
        db.execute("DROP TRIGGER immutable_draft")
        db.execute("UPDATE scheduling_drafts SET checksum='corrupt'")
    with pytest.raises(DraftError) as caught:
        repo.get(draft.id, "sandbox", "development-sandbox")
    assert caught.value.code == "snapshot_integrity"


def test_changed_content_gets_a_new_hash_and_is_validated_again(stored, full_checks):
    repo, draft = stored
    repo.get(draft.id, "sandbox", "development-sandbox")
    payload = draft.model_dump(mode="json")
    payload["generation_result"]["input_hash"] = "0" * 64
    value = encode(payload)
    with repo.connection(write=True) as db:
        db.execute("DROP TRIGGER immutable_draft")
        db.execute("UPDATE scheduling_drafts SET payload=?, checksum=?", (value, digest(value)))
    full_checks.clear()
    # A recomputed checksum is not trusted: the run no longer matches its stored inputs.
    with pytest.raises(DraftError):
        repo.get(draft.id, "sandbox", "development-sandbox")
    assert len(full_checks) == 1


def test_a_failed_verification_is_never_remembered(monkeypatch):
    attempts = []

    def failing(inputs, result):
        attempts.append(1)
        raise DraftError(422, "invalid_generated_run", "invalid")

    monkeypatch.setattr(draft_rules, "verified_result", failing)
    for _ in range(2):
        with pytest.raises(DraftError):
            draft_rules.verified_by_checksum("abc", None, None)
    assert len(attempts) == 2 and "abc" not in draft_rules._verified


def test_the_cache_is_bounded(monkeypatch):
    monkeypatch.setattr(draft_rules, "verified_result", lambda inputs, result: object())
    for index in range(draft_rules._VERIFIED_LIMIT + 10):
        draft_rules.verified_by_checksum(f"hash-{index}", None, None)
    assert len(draft_rules._verified) == draft_rules._VERIFIED_LIMIT
    assert "hash-0" not in draft_rules._verified


def test_student_overlaps_are_reported_exactly_as_before_for_each_enrolled_student():
    """The per-offering index must find the same pairs, students and order as a full scan."""
    inputs, assignments = campus()
    first, second = assignments[0], assignments[1]
    moved = second.model_copy(update={"day": first.day, "start": first.start, "end": first.end})
    offerings = [first.offering_id, second.offering_id]
    enrolled = inputs.model_copy(
        update={
            "enrollments": [
                Enrollment(student_id="23-00001", offering_ids=offerings),
                Enrollment(student_id="23-00002", offering_ids=[first.offering_id]),
                Enrollment(student_id="23-00003", offering_ids=list(reversed(offerings))),
            ]
        }
    )
    checked = validate_timetable(enrolled, [first, moved, *assignments[2:]])
    overlaps = [c.message for c in checked.conflicts if c.code == "student_overlap"]
    assert overlaps == [
        "Student 23-00001 has overlapping enrolled offerings.",
        "Student 23-00003 has overlapping enrolled offerings.",
    ]
