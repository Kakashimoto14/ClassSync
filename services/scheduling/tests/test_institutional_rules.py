"""Institutional rules: one decision, enforced by the solver, validator, repair and polish."""

import pytest
from classync_contracts.scheduling import (
    ActivityType,
    Assignment,
    CustomRule,
    GenerationInput,
    RuleMatch,
    Window,
    scheduling_input_hash,
)
from pydantic import ValidationError

from services.scheduling.app import institutional_rules as rules_module
from services.scheduling.app.engine import generate_week
from services.scheduling.app.polish import Polisher
from services.scheduling.app.readiness import (
    infeasibility_diagnostics,
    placements,
    rule_warnings,
)
from services.scheduling.app.repair import Repair
from services.scheduling.app.validation import validate_timetable
from services.scheduling.tests.test_engine import tiny

SUNDAY_NSTP = CustomRule(
    id="sunday-nstp",
    kind="allow_only",
    name="Sunday = NSTP only",
    days=[6],
    match=RuleMatch(code_prefixes=["NSTP"]),
)


def week(days, *, rules=None, codes=("NSTP 1", "IT 101"), count=2):
    """A tiny campus open only on `days`, with offerings whose subject codes are `codes`."""
    inputs = tiny(count=count)
    windows = [Window(day=day, start=420, end=1020) for day in days]
    raw = inputs.model_dump()
    raw["operating_windows"] = [w.model_dump() for w in windows]
    raw["teachers"][0]["availability"] = [w.model_dump() for w in windows]
    raw["teachers"][0]["unavailable"] = []
    raw["rooms"][0]["availability"] = [w.model_dump() for w in windows]
    raw["rooms"][0]["blocked"] = []
    for offering, code in zip(raw["offerings"], codes, strict=False):
        offering["subject_code"] = code
        offering["subject_name"] = f"Subject {code}"
    if rules is not None:
        raw["custom_rules"] = [r.model_dump() for r in rules]
    return GenerationInput.model_validate(raw)


def assignment(inputs, offering_index, day, start=420, minutes=180):
    offering = inputs.offerings[offering_index]
    return Assignment(
        id=f"a-{offering_index}-{day}",
        offering_id=offering.id,
        day=day,
        start=start,
        end=start + minutes,
        room_id=offering.eligible_room_ids[0],
        teacher_id=offering.eligible_teacher_ids[0],
        section_id=offering.section_id,
        subject_id=offering.subject_id,
    )


# --- the contract -----------------------------------------------------------------------------


def test_a_draft_without_rules_hashes_exactly_as_before():
    plain = tiny()
    assert "custom_rules" not in plain.model_dump()
    assert "custom_rules" not in plain.model_dump(mode="json")
    empty = GenerationInput.model_validate({**plain.model_dump(), "custom_rules": []})
    assert empty.custom_rules is None
    assert scheduling_input_hash(empty) == scheduling_input_hash(plain)
    ruled = GenerationInput.model_validate({**plain.model_dump(), "custom_rules": [SUNDAY_NSTP]})
    assert scheduling_input_hash(ruled) != scheduling_input_hash(plain)


@pytest.mark.parametrize(
    "change",
    [
        {"days": []},
        {"days": [7]},
        {"days": [6, 6]},
        {"start": 480},
        {"start": 600, "end": 540},
        {"start": 485, "end": 600},
        {"match": RuleMatch()},
        {"kind": "forbid"},
    ],
)
def test_malformed_rules_are_rejected(change):
    base = SUNDAY_NSTP.model_dump()
    with pytest.raises(ValidationError):
        CustomRule.model_validate({**base, **change})


def test_codes_are_normalised_and_ids_are_safe():
    rule = CustomRule(
        id="r1", kind="block", days=[6], match=RuleMatch(subject_codes=[" nstp 1 ", "NSTP 1"])
    )
    assert rule.match.subject_codes == ["NSTP 1"]
    with pytest.raises(ValidationError):
        CustomRule(id="bad id!", kind="block", days=[6], match=RuleMatch(subject_codes=["X"]))


# --- the decision ----------------------------------------------------------------------------


def offering_of(code, *, activity=ActivityType.ACADEMIC_INSTRUCTION, room_type=None):
    base = tiny().offerings[0]
    return base.model_copy(
        update={"subject_code": code, "activity_type": activity, "required_room_type": room_type}
    )


def test_allow_only_blocks_everything_else_on_those_days():
    nstp, other = offering_of("NSTP 1"), offering_of("IT 101")
    rules = [SUNDAY_NSTP]
    assert rules_module.violated_rule(rules, nstp, "p", 6, 420, 600) is None
    assert rules_module.violated_rule(rules, other, "p", 6, 420, 600) is SUNDAY_NSTP
    assert rules_module.violated_rule(rules, other, "p", 0, 420, 600) is None
    # A class with no code at all is not NSTP.
    assert rules_module.violated_rule(rules, offering_of(None), "p", 6, 420, 600)


def test_block_and_pin_and_window_semantics():
    lab = offering_of("IT 201", activity=ActivityType.COMPUTER_LAB_INSTRUCTION)
    lecture = offering_of("IT 101")
    block = CustomRule(
        id="b",
        kind="block",
        days=[5, 6],
        match=RuleMatch(activity_types=["computer_lab_instruction"]),
    )
    assert rules_module.violated_rule([block], lab, "p", 5, 420, 600) is block
    assert rules_module.violated_rule([block], lecture, "p", 5, 420, 600) is None
    pin = CustomRule(
        id="p",
        kind="pin",
        days=[0, 1, 2, 3, 4],
        match=RuleMatch(activity_types=["computer_lab_instruction"]),
    )
    assert rules_module.violated_rule([pin], lab, "p", 6, 420, 600) is pin
    assert rules_module.violated_rule([pin], lab, "p", 2, 420, 600) is None
    assert rules_module.violated_rule([pin], lecture, "p", 6, 420, 600) is None
    # A window: Friday 12:00-1:00 PM is closed to BSIT classes. Touching it is enough.
    lunch = CustomRule(
        id="l", kind="block", days=[4], start=720, end=780, match=RuleMatch(program_ids=["bsit"])
    )
    assert rules_module.violated_rule([lunch], lecture, "bsit", 4, 660, 750) is lunch
    assert rules_module.violated_rule([lunch], lecture, "bsit", 4, 780, 900) is None
    assert rules_module.violated_rule([lunch], lecture, "other", 4, 660, 750) is None
    # A pin with a window needs the whole class inside it.
    morning = CustomRule(
        id="m", kind="pin", days=[1], start=420, end=720, match=RuleMatch(subject_codes=["IT 101"])
    )
    assert rules_module.violated_rule([morning], lecture, "p", 1, 420, 600) is None
    assert rules_module.violated_rule([morning], lecture, "p", 1, 600, 780) is morning


def test_inactive_rules_do_nothing():
    off = CustomRule.model_validate({**SUNDAY_NSTP.model_dump(), "active": False})
    inputs = GenerationInput.model_validate({**week([0, 6]).model_dump(), "custom_rules": [off]})
    assert rules_module.active_rules(inputs) == []
    assert any(d.day == 6 for d in inputs.operating_windows)
    result = validate_timetable(inputs, [assignment(inputs, 1, 6)], partial=True)
    assert "institutional_rule" not in {c.code for c in result.conflicts}


@pytest.mark.parametrize(
    ("rule", "expected"),
    [
        (SUNDAY_NSTP, "Sunday allows NSTP subjects only."),
        (
            CustomRule(
                id="x",
                kind="block",
                days=[6],
                match=RuleMatch(activity_types=["computer_lab_instruction"]),
            ),
            "Computer lab classes cannot be scheduled on Sunday.",
        ),
        (
            CustomRule(
                id="y",
                kind="pin",
                days=[0, 1, 2, 3, 4],
                match=RuleMatch(
                    activity_types=["computer_lab_instruction", "bse_science_instruction"]
                ),
            ),
            "Computer lab or science lab classes can only be scheduled on weekdays.",
        ),
        (
            CustomRule(
                id="z",
                kind="allow_only",
                days=[5, 6],
                start=480,
                end=1020,
                match=RuleMatch(subject_codes=["NSTP 1", "NSTP 2"]),
            ),
            "Weekends allow NSTP 1 or NSTP 2 only between 8:00 AM and 5:00 PM.",
        ),
    ],
)
def test_rules_read_as_plain_english(rule, expected):
    assert rules_module.rule_sentence(rule) == expected
    assert rules_module.violation_message(rule) == f"Blocked by institutional rule: {expected}"


# --- the solver ------------------------------------------------------------------------------


def test_the_solver_keeps_non_nstp_classes_off_sunday():
    inputs = week([0, 6], rules=[SUNDAY_NSTP])
    result = generate_week(inputs)
    assert result.solver_status in {"optimal", "feasible"}, result.model_dump()
    assert result.validation.valid
    by_code = {
        o.subject_code: [a for a in result.assignments if a.offering_id == o.id]
        for o in inputs.offerings
    }
    assert by_code["IT 101"] and all(a.day != 6 for a in by_code["IT 101"])
    assert validate_timetable(inputs, result.assignments).valid


def test_the_solver_may_use_sunday_for_the_allowed_subject():
    """Sunday is the only day this NSTP class can run, and the rule allows it."""
    inputs = week([6], rules=[SUNDAY_NSTP], codes=("NSTP 1",), count=1)
    result = generate_week(inputs)
    assert result.solver_status in {"optimal", "feasible"}, result.model_dump()
    assert [a.day for a in result.assignments] == [6]


def test_an_offering_left_with_no_slot_is_reported_with_the_rule_that_did_it():
    inputs = week([6], rules=[SUNDAY_NSTP])
    result = generate_week(inputs)
    assert result.solver_status not in {"optimal", "feasible"}
    blocked = [d for d in result.diagnostics if d.code == "blocked_by_institutional_rule"]
    assert blocked
    assert "Blocked by institutional rule: Sunday allows NSTP subjects only." in blocked[0].message
    assert blocked[0].action_path == "/admin/institutional-rules"
    assert blocked[0].offering_id == inputs.offerings[1].id
    # Control: the same week without the rule is solvable, so the rule is what blocked it.
    plain = week([6])
    assert not [d for d in infeasibility_diagnostics(plain) if "institutional" in d.code]
    assert generate_week(plain).solver_status in {"optimal", "feasible"}


def test_placements_never_offer_a_blocked_slot():
    inputs = week([0, 6], rules=[SUNDAY_NSTP])
    nstp, other = inputs.offerings
    sundays = lambda offering: {  # noqa: E731
        slot // 1440 for slot, _, _ in placements(inputs, offering, 180)
    }
    assert sundays(nstp) == {0, 6}
    assert sundays(other) == {0}


# --- the validator, repair and polish --------------------------------------------------------


def test_the_validator_rejects_a_sunday_class_with_the_readable_message():
    inputs = week([0, 6], rules=[SUNDAY_NSTP])
    result = validate_timetable(inputs, [assignment(inputs, 1, 6)], partial=True)
    broken = [c for c in result.conflicts if c.code == "institutional_rule"]
    assert len(broken) == 1
    assert broken[0].message == "Blocked by institutional rule: Sunday allows NSTP subjects only."
    assert broken[0].assignment_ids == ["a-1-6"]
    assert not result.valid
    allowed = validate_timetable(inputs, [assignment(inputs, 0, 6)], partial=True)
    assert not [c for c in allowed.conflicts if c.code == "institutional_rule"]


def test_repair_never_moves_a_class_to_a_blocked_day():
    inputs = week([0, 1, 6], rules=[SUNDAY_NSTP])
    placed = [assignment(inputs, 0, 6), assignment(inputs, 1, 0)]
    repair = Repair(inputs, placed)
    assert repair.unary(placed[1].model_copy(update={"day": 1}))
    assert not repair.unary(placed[1].model_copy(update={"day": 6}))
    assert repair.unary(placed[0])


def test_polish_does_not_search_blocked_positions():
    inputs = week([0, 1, 6], rules=[SUNDAY_NSTP])
    polisher = Polisher(inputs, [assignment(inputs, 0, 0), assignment(inputs, 1, 1)])
    other = inputs.offerings[1].id
    mask = polisher.rule_legal(other, 6)  # a 180-minute class is six slots
    day = lambda d: mask >> (d * 48) & ((1 << 48) - 1)  # noqa: E731
    assert day(6) == 0 and day(0) != 0 and day(1) != 0
    allowed = polisher.rule_legal(inputs.offerings[0].id, 6)
    assert allowed >> (6 * 48) & ((1 << 48) - 1)


def test_a_rule_day_without_a_teaching_window_is_a_warning_not_a_block():
    inputs = week([0], rules=[SUNDAY_NSTP])
    warnings = rule_warnings(inputs)
    assert [w.code for w in warnings] == ["rule_day_without_window"]
    assert "Sunday has no teaching window" in warnings[0].message
    assert warnings[0].action_path == "/admin/institutional-rules"
    assert rule_warnings(week([0, 6], rules=[SUNDAY_NSTP])) == []
    assert rule_warnings(tiny()) == []


def test_the_advisor_never_suggests_a_blocked_day_but_may_use_an_allowed_one():
    from services.scheduling.app.ai_review import neighbourhood_options

    inputs = week([0, 1, 6], rules=[SUNDAY_NSTP])
    placed = [assignment(inputs, 0, 0), assignment(inputs, 1, 0, start=780)]
    options = neighbourhood_options(inputs, placed, placed[1])
    assert options and all(move.day != 6 for move in options)
    for move in options:
        moved = [move if a.id == move.id else a for a in placed]
        assert validate_timetable(inputs, moved).valid
    allowed = neighbourhood_options(inputs, placed, placed[0])
    assert any(move.day == 6 for move in allowed)
