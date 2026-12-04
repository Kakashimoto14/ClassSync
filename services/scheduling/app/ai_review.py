"""Campus-scale AI review of a saved draft.

The deterministic validator is the authority. Gemini only explains findings and ranks moves that
this module has already validated, and it receives aggregates and opaque ids: never names, section
labels, subjects or session ids.
"""

from collections import Counter, defaultdict
from statistics import median

from classync_contracts.scheduling import Assignment
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from .advisor import AIRun, ConflictAdvice, ConflictSuggestion, _advise, fallback
from .repair import EVALUATION_LIMIT, Repair
from .validation import validate_timetable

DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
OPTION_LIMIT = 5
OPTIONS_PER_DAY = 2
# Cheap neighbourhood screens, then full validations. Together they bound a campus-size request.
SCREEN_LIMIT = 3000
VALIDATION_LIMIT = 8


class Finding(BaseModel):
    id: str
    kind: str
    title: str
    detail: str
    # A session an administrator can open in the repair assistant.
    assignment_id: str | None = None
    rationale: str | None = None


class HealthAdvice(BaseModel):
    available: bool
    message: str
    ai: AIRun
    metrics: dict[str, int]
    findings: list[Finding] = Field(default_factory=list)


CONFLICT_NAMES = {
    "room_overlap": ("room double-booking", "room double-bookings"),
    "teacher_overlap": ("instructor double-booking", "instructor double-bookings"),
    "section_overlap": ("section clash", "section clashes"),
    "student_overlap": ("student clash", "student clashes"),
    "unsatisfied_requirement": ("unmet requirement", "unmet requirements"),
}
GOALS = {
    "room": "Free up a heavily booked room: prefer moving the class to a quieter room.",
    "faculty": "Ease an instructor's week: prefer a different day or a lighter day for the class.",
    "gap": "Cut the idle time between this section's classes on the same day.",
    "conflict": "Resolve the clash with the smallest change to the week.",
}


def conflict_name(code, count):
    one, many = CONFLICT_NAMES.get(code, (code.replace("_", " "),) * 2)
    return one if count == 1 else many


def when(day, start):
    """`Wednesday 10:00 AM`: the only form of a time Gemini is shown or asked to use."""
    return f"{DAYS[day]} {clock(start)}"


def clock(minutes):
    """12-hour wall clock, e.g. 7:30 AM; ClassSync shows no 24-hour times."""
    hour = minutes // 60 % 24
    return f"{hour % 12 or 12}:{minutes % 60:02d} {'AM' if hour < 12 else 'PM'}"


def section_label(section, programs):
    if section is None:
        return "A section"
    program = programs.get(section.program_id)
    return section.custom_label or (
        f"{program.acronym if program else section.program_id}-"
        f"{section.year_level}{section.section_letter}"
    )


def gap_minutes(sessions):
    ordered = sorted(sessions, key=lambda a: a.start)
    return sum(
        max(0, right.start - left.end) for left, right in zip(ordered, ordered[1:], strict=False)
    )


def diagnostics(inputs, assignments, validation):
    """A fixed-size description of the whole draft: aggregate metrics plus a few hotspots.

    Returns `(metrics, [(finding, facts_for_gemini)])`.
    """
    teachers = {t.id: t for t in inputs.teachers}
    rooms = {r.id: r for r in inputs.rooms}
    sections = {s.id: s for s in inputs.sections}
    programs = {p.id: p for p in inputs.programs}
    by_room, by_teacher, by_section_day = defaultdict(list), defaultdict(list), defaultdict(list)
    for a in assignments:
        by_room[a.room_id].append(a)
        by_teacher[a.teacher_id].append(a)
        by_section_day[(a.section_id, a.day)].append(a)

    def booked(sessions):
        return sum(a.end - a.start for a in sessions)

    week = sum(w.end - w.start for w in inputs.operating_windows) or 1
    loads = sorted(booked(items) // 60 for items in by_teacher.values()) or [0]
    gaps = {key: gap_minutes(items) for key, items in by_section_day.items()}
    metrics = {
        "sessions": len(assignments),
        "offerings": len(inputs.offerings),
        "sections": len(inputs.sections),
        "instructors": len(inputs.teachers),
        "rooms": len(inputs.rooms),
        "hard_conflicts": validation.hard_conflict_count,
        "room_utilization_percent": min(
            100, round(100 * booked(assignments) / (week * max(1, len(inputs.rooms))))
        ),
        "unused_rooms": sum(1 for room_id in rooms if room_id not in by_room),
        "instructors_without_classes": sum(1 for t in teachers if t not in by_teacher),
        "faculty_load_min_hours": loads[0],
        "faculty_load_median_hours": round(median(loads)),
        "faculty_load_p90_hours": loads[min(len(loads) - 1, round(0.9 * (len(loads) - 1)))],
        "faculty_load_max_hours": loads[-1],
        "section_days": len(by_section_day),
        "section_days_with_gaps": sum(1 for value in gaps.values() if value),
        "section_gap_minutes": sum(gaps.values()),
    }
    items = []

    def add(kind, number, title, detail, assignment_id, facts):
        finding = Finding(
            id=f"{kind}-{number}",
            kind=kind,
            title=title,
            detail=detail,
            assignment_id=assignment_id,
        )
        items.append((finding, {"id": finding.id, "kind": kind, **facts}))

    # Diagnostic messages can name a student, so only the code and counts are used.
    conflicts = defaultdict(list)
    for conflict in validation.conflicts:
        conflicts[conflict.code].append(conflict)
    for number, (code, found) in enumerate(
        sorted(conflicts.items(), key=lambda item: (-len(item[1]), item[0]))[:3], 1
    ):
        affected = [i for conflict in found for i in conflict.assignment_ids]
        add(
            "conflict",
            number,
            f"{len(found)} {conflict_name(code, len(found))}",
            f"{len(set(affected))} sessions affected. Resolve before publishing.",
            affected[0] if affected else None,
            {"code": code, "count": len(found)},
        )

    busiest = sorted(by_room, key=lambda r: (-booked(by_room[r]), r))[:3]
    for number, room_id in enumerate(busiest, 1):
        sessions, room = by_room[room_id], rooms.get(room_id)
        percent = min(100, round(100 * booked(sessions) / week))
        add(
            "room",
            number,
            f"{room.name if room else 'A room'} is {percent}% booked",
            f"{len(sessions)} sessions, {booked(sessions) // 60} of {week // 60} weekly hours.",
            sessions[0].id,
            {
                "booked_percent": percent,
                "sessions": len(sessions),
                "room_type": room.room_type if room else None,
                "example_class_when": when(sessions[0].day, sessions[0].start),
            },
        )

    by_load = sorted(by_teacher, key=lambda t: (-booked(by_teacher[t]), t))
    picked = by_load[:2] + (by_load[-1:] if len(by_load) > 2 else [])
    for number, teacher_id in enumerate(picked, 1):
        sessions, teacher = by_teacher[teacher_id], teachers.get(teacher_id)
        hours, days = booked(sessions) // 60, len({a.day for a in sessions})
        add(
            "faculty",
            number,
            f"{teacher.name if teacher else 'An instructor'} teaches {hours} h per week",
            f"{len(sessions)} sessions on {days} days; campus median "
            f"{metrics['faculty_load_median_hours']} h.",
            sessions[0].id,
            {
                "weekly_hours": hours,
                "median_hours": metrics["faculty_load_median_hours"],
                "teaching_days": days,
                "example_class_when": when(sessions[0].day, sessions[0].start),
            },
        )

    worst = sorted((k for k in gaps if gaps[k]), key=lambda k: (-gaps[k], k))[:3]
    for number, key in enumerate(worst, 1):
        sessions = sorted(by_section_day[key], key=lambda a: a.start)
        span = sessions[-1].end - sessions[0].start
        add(
            "gap",
            number,
            f"{section_label(sections.get(key[0]), programs)} waits {gaps[key]} min "
            f"on {DAYS[key[1]]}",
            f"{len(sessions)} classes from {clock(sessions[0].start)} to "
            f"{clock(sessions[-1].end)}.",
            sessions[-1].id,
            {
                "gap_minutes": gaps[key],
                "span_minutes": span,
                "sessions": len(sessions),
                "day": DAYS[key[1]],
                "first_class_starts": clock(sessions[0].start),
                "last_class_ends": clock(sessions[-1].end),
            },
        )
    return metrics, items


def summary_prompt(metrics, items):
    return {
        "task": "Explain the most useful improvements to this validated weekly timetable.",
        "metrics": metrics,
        "findings": [facts for _, facts in items],
    }


async def health_review(settings, inputs, assignments) -> HealthAdvice:
    validation = await run_in_threadpool(validate_timetable, inputs, assignments)
    metrics, items = diagnostics(inputs, assignments, validation)
    advice = await _advise(
        settings,
        summary_prompt(metrics, items),
        shape="health",
        finding_ids={finding.id for finding, _ in items},
        finding_titles={finding.id: finding.title for finding, _ in items},
    )
    for finding, _ in items:
        finding.rationale = advice.observations.get(finding.id)
    return HealthAdvice(
        available=advice.available,
        message=advice.message,
        ai=advice.ai,
        metrics=metrics,
        findings=[finding for finding, _ in items],
    )


def _slots(inputs, target, section_days):
    """(day, start) pairs, one per day in turn so options are not all early on Monday."""
    duration = target.end - target.start
    by_day = defaultdict(set)
    for window in inputs.operating_windows:
        if window.day < 6:
            by_day[window.day].update(range(window.start, window.end - duration + 1, 30))
    # Days where the section already has fewer classes come first.
    order = sorted(by_day, key=lambda day: (section_days[day], abs(day - target.day), day))
    queues = {day: sorted(by_day[day], key=lambda s: (abs(s - target.start), s)) for day in order}
    while any(queues.values()):
        for day in order:
            if queues[day]:
                yield day, queues[day].pop(0)


def neighbourhood_options(inputs, assignments, target, addresses=None):
    """Validated single moves of one session, spread across days, rooms and instructors.

    `addresses` is the kind of finding being fixed. Fixing a busy room tries other rooms first,
    and easing an instructor tries other instructors first; otherwise the smallest change leads.
    """
    repair = Repair(inputs, assignments)
    offering = repair.offerings[target.offering_id]
    leave_room, leave_teacher = addresses == "room", addresses == "faculty"
    teachers = sorted(
        offering.eligible_teacher_ids,
        key=lambda t: ((t == target.teacher_id) if leave_teacher else (t != target.teacher_id), t),
    )
    rooms = sorted(
        offering.eligible_room_ids,
        key=lambda r: ((r == target.room_id) if leave_room else (r != target.room_id), r),
    )
    section_days = Counter(a.day for a in assignments if a.section_id == target.section_id)
    duration = target.end - target.start
    options, per_day = [], Counter()
    screened = validated = 0

    def slots():
        yield target.day, target.start  # same time, another room or instructor
        yield from _slots(inputs, target, section_days)

    for day, start in slots():
        if len(options) >= OPTION_LIMIT or validated >= VALIDATION_LIMIT:
            break
        if per_day[day] >= OPTIONS_PER_DAY:
            continue
        found = None
        for teacher_id in teachers:
            for room_id in rooms:
                move = target.model_copy(
                    update={
                        "day": day,
                        "start": start,
                        "end": start + duration,
                        "teacher_id": teacher_id,
                        "room_id": room_id,
                    }
                )
                if move == target:
                    continue
                screened += 1
                if repair.unary(move) and not repair.clashes(move, assignments):
                    found = move
                if found or screened >= SCREEN_LIMIT:
                    break
            if found or screened >= SCREEN_LIMIT:
                break
        if found and not any(o.day == day and o.start == start for o in options):
            validated += 1
            if repair.confirmed({target.id: found}):
                options.append(found)
                per_day[day] += 1
        if screened >= SCREEN_LIMIT:
            break
    return rank_options(options, target, addresses)


def rank_options(options, target, addresses):
    """Moves that actually fix the stated problem first; the rest keep their search order."""
    if addresses == "room":
        return sorted(options, key=lambda move: move.room_id == target.room_id)
    if addresses == "faculty":
        return sorted(
            options,
            key=lambda move: (move.teacher_id == target.teacher_id, move.day == target.day),
        )
    return options


def _option_facts(inputs, assignments, target, move, option_id):
    others = [a for a in assignments if a.id != target.id]
    section = [a for a in others if a.section_id == target.section_id]

    def section_gaps(sessions):
        return sum(gap_minutes([a for a in sessions if a.day == day]) for day in range(7))

    room = next((r for r in inputs.rooms if r.id == move.room_id), None)
    return {
        "option_id": option_id,
        "when": when(move.day, move.start),
        "minutes": move.end - move.start,
        "room_type": room.room_type if room else None,
        "same_room": move.room_id == target.room_id,
        "same_instructor": move.teacher_id == target.teacher_id,
        "section_classes_that_day": 1 + sum(1 for a in section if a.day == move.day),
        "section_gap_change_minutes": section_gaps([*section, move])
        - section_gaps([*section, target]),
        "instructor_minutes_that_day": move.end
        - move.start
        + sum(
            a.end - a.start for a in others if a.teacher_id == move.teacher_id and a.day == move.day
        ),
    }


def neighbourhood_prompt(inputs, assignments, target, facts, addresses=None):
    offering = next(o for o in inputs.offerings if o.id == target.offering_id)
    section = [a for a in assignments if a.section_id == target.section_id]
    return {
        "task": "Rank these already validated moves of one class. "
        + GOALS.get(addresses, "Aim for fewer idle gaps and a balanced week."),
        "target": {
            "when": when(target.day, target.start),
            "minutes": target.end - target.start,
            "section_classes_that_day": sum(1 for a in section if a.day == target.day),
        },
        "neighbourhood": {
            "section_weekly_classes": len(section),
            "instructor_weekly_minutes": sum(
                a.end - a.start for a in assignments if a.teacher_id == target.teacher_id
            ),
            "eligible_rooms": len(offering.eligible_room_ids),
            "eligible_instructors": len(offering.eligible_teacher_ids),
        },
        "options": facts,
    }


def _passes_validator(inputs, assignments, target, suggestion: ConflictSuggestion):
    """The last gate: a move is offered only if the whole draft validates with it applied."""
    moves = {suggestion.assignment.id: suggestion.assignment}
    if suggestion.also_moves:
        moves[suggestion.also_moves.id] = suggestion.also_moves
    if suggestion.assignment.id != target.id or not moves.keys() <= {a.id for a in assignments}:
        return False
    return validate_timetable(inputs, [moves.get(a.id, a) for a in assignments]).valid


def plain_reason(inputs, assignments, target, move, addresses):
    """Why a validated move helps, in words a dean can read (no ids, no raw numbers)."""
    rooms = {r.id: r.name for r in inputs.rooms}
    teachers = {t.id for t in inputs.teachers}
    new_slot = (move.day, move.start) != (target.day, target.start)
    place = f"{DAYS[move.day]} {clock(move.start)}"
    if addresses == "room" and move.room_id != target.room_id:
        return (
            f"Moves the class to {rooms.get(move.room_id, 'another room')}, so "
            f"{rooms.get(target.room_id, 'the busy room')} has one class fewer"
            + (f" ({place})." if new_slot else ".")
        )
    if addresses == "faculty" and (move.teacher_id != target.teacher_id or move.day != target.day):
        if move.teacher_id != target.teacher_id and move.teacher_id in teachers:
            return "Gives the class to another eligible instructor and lightens this week."
        return f"Moves the class to {DAYS[move.day]}, which spreads the instructor's week."
    if addresses == "gap" and new_slot:
        change = _option_facts(inputs, assignments, target, move, "x")["section_gap_change_minutes"]
        if change < 0:
            return f"Moves to {place} and cuts {-change} minutes of waiting for the section."
    if new_slot:
        return f"Moves to {place} with no conflicts."
    return "Keeps the time and changes the room or instructor, with no conflicts."


def deterministic_repair(
    inputs, assignments, target, moves: list[Assignment], reason_code, addresses=None
):
    """Validated options without the AI: single moves first, otherwise a two-step swap."""
    suggestions = [
        ConflictSuggestion(
            assignment=move,
            reason=plain_reason(inputs, assignments, target, move, addresses),
        )
        for move in moves[:3]
    ]
    if not suggestions:
        subjects = {o.id: o.subject_name for o in inputs.offerings}
        for option in Repair(inputs, assignments).suggest(target):
            other = next((value for key, value in option.items() if key != target.id), None)
            reason = (
                f"Validated two-step repair: also moves "
                f"{subjects.get(other.offering_id, 'a lecture')} to {DAYS[other.day]} "
                f"{clock(other.start)}."
                if other
                else "Validated move with no hard conflicts."
            )
            suggestions.append(
                ConflictSuggestion(assignment=option[target.id], reason=reason, also_moves=other)
            )
    suggestions = [
        item for item in suggestions if _passes_validator(inputs, assignments, target, item)
    ]
    return ConflictAdvice(
        available=bool(suggestions),
        message=(
            "Deterministic repair options; each passed full validation."
            if suggestions
            else "No conflict-free one- or two-step repair was found within "
            f"{EVALUATION_LIMIT} checks. Adjust the academic constraints and validate again."
        ),
        suggestions=suggestions,
        ai=fallback(reason_code),
    )


async def conflict_review(
    settings, inputs, assignments, target, addresses=None
) -> ConflictAdvice:
    moves = await run_in_threadpool(
        neighbourhood_options, inputs, assignments, target, addresses
    )
    if not moves:
        return await run_in_threadpool(
            deterministic_repair, inputs, assignments, target, [], "no_single_move", addresses
        )
    option_assignments = {f"option-{index}": move for index, move in enumerate(moves, 1)}
    facts = [
        _option_facts(inputs, assignments, target, move, option_id)
        for option_id, move in option_assignments.items()
    ]
    advice = await _advise(
        settings,
        neighbourhood_prompt(inputs, assignments, target, facts, addresses),
        shape="conflict",
        option_assignments=option_assignments,
    )
    reason_code = advice.ai.reason_code
    if advice.available:
        advice.suggestions = [
            item
            for item in advice.suggestions
            if await run_in_threadpool(_passes_validator, inputs, assignments, target, item)
        ]
        if advice.suggestions:
            return advice
        reason_code = "failed_validation"
    return await run_in_threadpool(
        deterministic_repair, inputs, assignments, target, moves, reason_code, addresses
    )
