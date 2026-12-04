"""Institutional scheduling rules as one pure decision: may this class run in this slot?

The solver's placement domain, the independent validator, the repair assistant, the polisher and
the AI advisor all call `violated_rule`, so a rule cannot be enforced in one place and forgotten in
another. No solver state and no I/O.
"""

from classync_contracts.scheduling import ActivityType, CustomRule, GenerationInput

DAY_NAMES = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
ACTIVITY_NAMES = {
    ActivityType.ACADEMIC_INSTRUCTION: "lecture",
    ActivityType.COMPUTER_LAB_INSTRUCTION: "computer lab",
    ActivityType.BSE_SCIENCE_INSTRUCTION: "science lab",
    ActivityType.PAHFIT: "PAHFIT",
    ActivityType.SPORTS: "sports",
    ActivityType.ASSEMBLY: "assembly",
    ActivityType.ROTC: "ROTC",
    ActivityType.SPECIAL_BOOKING: "special booking",
}


def active_rules(inputs: GenerationInput) -> list[CustomRule]:
    return [rule for rule in inputs.custom_rules or [] if rule.active]


def matches(rule: CustomRule, offering, program_id: str | None) -> bool:
    """Every filled-in criterion must match; criteria inside one list are alternatives."""
    match = rule.match
    code = (offering.subject_code or "").upper()
    if match.subject_codes and code not in match.subject_codes:
        return False
    if match.code_prefixes and not any(code.startswith(prefix) for prefix in match.code_prefixes):
        return False
    if match.activity_types and offering.activity_type not in match.activity_types:
        return False
    if match.program_ids and program_id not in match.program_ids:
        return False
    return not (match.room_types and offering.required_room_type not in match.room_types)


def in_scope(rule: CustomRule, day: int, start: int, end: int) -> bool:
    """The class touches the rule's days and, when given, its time window."""
    if day not in rule.days:
        return False
    return rule.start is None or (start < rule.end and rule.start < end)


def inside(rule: CustomRule, day: int, start: int, end: int) -> bool:
    """The class lies fully within the rule's days and, when given, its time window."""
    if day not in rule.days:
        return False
    return rule.start is None or (rule.start <= start and end <= rule.end)


def breaks_rule(rule: CustomRule, offering, program_id, day, start, end) -> bool:
    if rule.kind == "allow_only":
        return in_scope(rule, day, start, end) and not matches(rule, offering, program_id)
    if rule.kind == "block":
        return in_scope(rule, day, start, end) and matches(rule, offering, program_id)
    # pin: matching classes may run only inside the rule's days and window
    return matches(rule, offering, program_id) and not inside(rule, day, start, end)


def violated_rule(rules, offering, program_id, day, start, end) -> CustomRule | None:
    """The first active rule this placement breaks, or None. `rules` are active rules only."""
    for rule in rules:
        if breaks_rule(rule, offering, program_id, day, start, end):
            return rule
    return None


def _clock(minutes: int) -> str:
    hour = minutes // 60 % 24
    return f"{hour % 12 or 12}:{minutes % 60:02d} {'AM' if hour < 12 else 'PM'}"


def day_phrase(days, *, lead: bool = False) -> str:
    """`Sunday`, `Saturday and Sunday`, `weekdays` (capitalised when it starts a sentence)."""
    days = sorted(days)
    named = {(0, 1, 2, 3, 4): "weekdays", (5, 6): "weekends", (0, 1, 2, 3, 4, 5, 6): "every day"}
    text = named.get(tuple(days))
    if text is None:
        names = [DAY_NAMES[day] for day in days]
        text = (
            " and ".join(names)
            if len(names) <= 2
            else ", ".join(names[:-1]) + " and " + names[-1]
        )
    return text[:1].upper() + text[1:] if lead else text


def _either(values) -> str:
    return " or ".join(values)


def subject_phrase(rule: CustomRule) -> str:
    """`NSTP subjects`, `computer lab classes`, `BSIT classes`: the classes a rule is about."""
    match = rule.match
    parts = []
    if match.code_prefixes:
        parts.append(f"{_either(match.code_prefixes)} subjects")
    if match.subject_codes:
        parts.append(_either(match.subject_codes))
    if match.activity_types:
        kinds = _either(ACTIVITY_NAMES.get(a, str(a)) for a in match.activity_types)
        parts.append(f"{kinds} classes")
    if match.room_types:
        parts.append(_either(match.room_types) + " classes")
    if match.program_ids:
        parts.append(_either(p.upper() for p in match.program_ids) + " classes")
    if len(parts) == 1:
        return parts[0]
    return "classes matching " + " and ".join(parts)


def window_phrase(rule: CustomRule) -> str:
    if rule.start is None:
        return ""
    return f" between {_clock(rule.start)} and {_clock(rule.end)}"


def rule_sentence(rule: CustomRule) -> str:
    """One plain-English sentence, e.g. `Sunday allows NSTP subjects only.`"""
    what, window = subject_phrase(rule), window_phrase(rule)
    capital = what[:1].upper() + what[1:]
    if rule.kind == "allow_only":
        verb = "allows" if len(rule.days) == 1 else "allow"
        return f"{day_phrase(rule.days, lead=True)} {verb} {what} only{window}."
    if rule.kind == "block":
        return f"{capital} cannot be scheduled on {day_phrase(rule.days)}{window}."
    return f"{capital} can only be scheduled on {day_phrase(rule.days)}{window}."


def violation_message(rule: CustomRule) -> str:
    """The sentence an Administrator reads when the solver, validator or advisor says no."""
    return f"Blocked by institutional rule: {rule_sentence(rule)}"
