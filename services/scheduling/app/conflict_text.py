"""Plain-language reasons for a rejected draft edit, using names rather than record ids."""

from .ai_review import DAYS, clock, section_label

LIMIT = 230  # the gateway drops longer detail strings, so keep the reason short.

OVERLAP_NOUN = {
    "room_overlap": "Room",
    "teacher_overlap": "Instructor",
    "section_overlap": "Section",
    "student_overlap": "Student",
}
OTHER = {
    "operating_hours": "is outside the campus operating hours",
    "room_unavailable": "is outside the room's availability",
    "teacher_unavailable": "is outside the instructor's availability",
    "ineligible_assignment": "uses an instructor or room that is not eligible",
    "room_requirements": "uses a room that does not meet the class requirements",
    "teacher_weekly_workload": "exceeds the instructor's weekly workload limit",
    "teacher_daily_workload": "exceeds the instructor's daily workload limit",
    "teacher_continuous_teaching": "exceeds the instructor's continuous teaching limit",
    "locked_assignment_changed": "moves or removes a locked class",
    "instructor_consistency": "gives one subject more than one instructor",
    "unsatisfied_requirement": "is missing required weekly hours or uses an invalid pattern",
    "duplicate_assignment": "has a duplicate session identifier",
    "invalid_reference": "references an unknown offering, room, or instructor",
}


def explain(inputs, assignments, conflicts, *, shown=2) -> str:
    """One short sentence per conflict (first few), naming class, section, room and time."""
    by_id = {a.id: a for a in assignments}
    offerings = {o.id: o for o in inputs.offerings}
    rooms = {r.id: r for r in inputs.rooms}
    teachers = {t.id: t for t in inputs.teachers}
    sections = {s.id: s for s in inputs.sections}
    programs = {p.id: p for p in (inputs.programs or [])}

    def describe_offering(offering_id):
        offering = offerings.get(offering_id)
        subject = offering.subject_name if offering else "A class"
        section = section_label(sections.get(offering.section_id), programs) if offering else ""
        return f"{subject} ({section})" if section else subject

    def describe(a):
        offering = offerings.get(a.offering_id)
        subject = offering.subject_name if offering else "A class"
        section = section_label(sections.get(a.section_id), programs)
        return f"{subject} ({section})"

    def when(a):
        return f"{DAYS[a.day]} {clock(a.start)}–{clock(a.end)}"

    sentences = []
    for conflict in conflicts:
        items = [by_id[i] for i in conflict.assignment_ids if i in by_id]
        if not items:
            if conflict.offering_id and conflict.code in OTHER:
                sentences.append(
                    f"{describe_offering(conflict.offering_id)} {OTHER[conflict.code]}"
                )
            elif conflict.offering_id:
                sentences.append(
                    f"{describe_offering(conflict.offering_id)}: {conflict.message.rstrip('.')}"
                )
            else:
                sentences.append(conflict.message.rstrip("."))
        elif conflict.code in OVERLAP_NOUN and len(items) == 2:
            first, second = items
            key = {"room_overlap": "room_id", "teacher_overlap": "teacher_id"}.get(conflict.code)
            who = ""
            if key == "room_id":
                who = f" {rooms[first.room_id].name}" if first.room_id in rooms else ""
            elif key == "teacher_id":
                who = f" {teachers[first.teacher_id].name}" if first.teacher_id in teachers else ""
            sentences.append(
                f"{OVERLAP_NOUN[conflict.code]}{who} is already used by {describe(second)} "
                f"at {when(second)}, which overlaps {describe(first)}"
            )
        elif conflict.code == "institutional_rule":
            sentences.append(f"{describe(items[0])}: {conflict.message.rstrip('.')}")
        elif conflict.code in OTHER:
            sentences.append(f"{describe(items[0])} {OTHER[conflict.code]} ({when(items[0])})")
        else:
            sentences.append(f"{describe(items[0])}: {conflict.message.rstrip('.')}")
    unique = list(dict.fromkeys(sentences))
    text = "; ".join(unique[:shown])
    extra = len(unique) - shown
    if extra > 0:
        text += f"; and {extra} more"
    text = f"Not saved. {text}."
    return text if len(text) <= LIMIT else text[: LIMIT - 1].rstrip() + "…"
