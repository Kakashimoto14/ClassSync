import pytest
from classync_contracts.academic import PeriodCreate

from services.academic.app.record_rules import AcademicError, adapter, catalog_data, validate_record
from services.academic.app.repository import AcademicRepository
from services.scheduling.tests.test_calendar import configuration


def test_initial_calendar_cannot_claim_published_authority(tmp_path):
    repository = AcademicRepository(tmp_path / "synthetic.sqlite3")
    repository.migrate()
    calendar = configuration().calendar.model_copy(update={"published_version": "forged"})
    with pytest.raises(AcademicError) as denied:
        repository.create_period(
            PeriodCreate(title="Synthetic", include_cdm_catalog=False, calendar=calendar),
            "sandbox",
            "synthetic",
        )
    assert denied.value.code == "publication_version"
    assert repository.periods("sandbox", "synthetic") == []


def test_shared_rules_reject_out_of_scope_references_without_mutating_lookup():
    subject = adapter.validate_python(
        {
            "kind": "subjects",
            "id": "subject",
            "code": "SYN",
            "name": "Synthetic",
            "program_ids": ["private-program"],
        }
    )
    seen = []

    def lookup(kind, identity):
        seen.append((kind, identity))
        return None

    with pytest.raises(AcademicError) as denied:
        validate_record(subject, "period", lookup)
    assert denied.value.code == "missing_reference"
    assert seen == [("programs", "private-program")]


def test_admin_can_override_provisional_room_type_without_claiming_verification():
    room_data = catalog_data()[1][0]
    room = adapter.validate_python({
        **{
            key: value
            for key, value in room_data.items()
            if key not in {"aliasUnconfirmed", "alias"}
        },
        "kind": "resources",
        "source": "cdm-provisional",
        "alias": room_data.get("alias"),
        "alias_unconfirmed": room_data.get("aliasUnconfirmed", False),
    })
    changed = room.model_copy(update={"room_type": "computer_lab", "type_verified": False})
    validate_record(changed, "period", lambda *_: None)
    assert changed.type_verified is False


def test_institutional_rules_are_kept_with_the_period_constraints_and_checked():
    rules = [
        {
            "id": "sunday-nstp",
            "kind": "allow_only",
            "days": [6],
            "match": {"code_prefixes": ["nstp"]},
        },
        {"id": "no-lab-sunday", "kind": "block", "days": [6], "active": False,
         "match": {"program_ids": ["bsit"], "activity_types": ["computer_lab_instruction"]}},
    ]
    constraints = adapter.validate_python(
        {"kind": "constraints", "id": "rules", "custom_rules": rules}
    )
    stored = constraints.model_dump(mode="json")
    assert [r["id"] for r in stored["custom_rules"]] == ["sunday-nstp", "no-lab-sunday"]
    assert stored["custom_rules"][0]["match"]["code_prefixes"] == ["NSTP"]
    assert adapter.validate_python(stored) == constraints
    # Legacy records carry no such key at all, so their stored payload and hashes do not change.
    legacy = adapter.validate_python({"kind": "constraints", "id": "rules"})
    assert "custom_rules" not in legacy.model_dump()
    assert "custom_rules" not in adapter.validate_python(
        {"kind": "constraints", "id": "rules", "custom_rules": []}
    ).model_dump()
    # A program named by a rule must exist in this period.
    seen = []

    def lookup(kind, identity):
        seen.append((kind, identity))
        return None

    with pytest.raises(AcademicError) as denied:
        validate_record(constraints, "period", lookup)
    assert denied.value.code == "missing_reference"
    assert seen == [("programs", "bsit")]


def test_duplicate_rule_ids_are_rejected():
    from pydantic import ValidationError

    rule = {"id": "same", "kind": "block", "days": [6], "match": {"subject_codes": ["X"]}}
    with pytest.raises(ValidationError, match="unique"):
        adapter.validate_python(
            {"kind": "constraints", "id": "rules", "custom_rules": [rule, rule]}
        )
