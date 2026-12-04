"""Versioned weekly generation contracts. All times are local integer minutes.

These are administrator-supplied constraints, not verified institutional policy.
The contract never accepts a role or a publication instruction.
"""

import hashlib
import json
from enum import Enum
from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_serializer,
    model_validator,
)


class ActivityType(str, Enum):  # noqa: UP042 - explicit str Enum preserves supported runtime semantics
    ACADEMIC_INSTRUCTION = "academic_instruction"
    COMPUTER_LAB_INSTRUCTION = "computer_lab_instruction"
    BSE_SCIENCE_INSTRUCTION = "bse_science_instruction"
    PAHFIT = "pahfit"
    SPORTS = "sports"
    ASSEMBLY = "assembly"
    ROTC = "rotc"
    SPECIAL_BOOKING = "special_booking"


def _validated_activity_type(value):
    """Normalize allowlisted strings at Python construction boundaries."""
    if isinstance(value, str) and not isinstance(value, ActivityType):
        try:
            return ActivityType(value)
        except ValueError:
            return value
    return value


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Window(Contract):
    day: int = Field(ge=0, le=6, description="Monday=0 through Sunday=6")
    start: int = Field(ge=0, lt=1440)
    end: int = Field(gt=0, le=1440)

    @model_validator(mode="after")
    def valid_interval(self):
        if self.start >= self.end or self.start % 30 or self.end % 30:
            raise ValueError("Intervals must be increasing and aligned to 30-minute boundaries")
        return self


class Program(Contract):
    id: str = Field(min_length=1, max_length=80)
    acronym: str = Field(min_length=1)
    name: str
    institute: str
    aliases: list[str] = Field(default_factory=list)
    section_policy: Literal["degree", "custom"] = "degree"
    allowed_year_levels: list[int] | None = None


class Section(Contract):
    id: str = Field(min_length=1, max_length=80)
    program_id: str
    year_level: int | None = Field(default=None, ge=1, le=20)
    section_letter: str | None = Field(default=None, pattern=r"^[A-Z]{1,3}$")
    custom_label: str | None = None
    preferred_days: list[int] = Field(default_factory=list)


class Teacher(Contract):
    id: str = Field(min_length=1, max_length=80)
    name: str
    synthetic: bool = False
    availability: list[Window] = Field(default_factory=list)
    unavailable: list[Window] = Field(default_factory=list)
    preferred_days: list[int] = Field(default_factory=list)
    max_weekly_minutes: int | None = Field(default=None, ge=0, le=10080, multiple_of=30)
    max_daily_minutes: int | None = Field(default=None, ge=0, le=1440, multiple_of=30)
    # Longest uninterrupted teaching block; a break of at least 30 minutes must follow it.
    max_continuous_minutes: int | None = Field(default=None, ge=30, le=1440, multiple_of=30)


class Room(Contract):
    id: str = Field(min_length=1, max_length=80)
    name: str
    building: str
    floor: str | None = None
    location: str | None = None
    source: Literal["synthetic", "cdm-provisional", "administrator-supplied"]
    schedulable: bool = False
    condition: Literal["unknown", "operational", "maintenance"] = "unknown"
    room_type: str | None = None
    type_verified: bool = False
    allowed_activity_types: list[ActivityType] | None = Field(default=None, min_length=1)
    capacity: int | None = Field(default=None, gt=0)
    capacity_verified: bool = False
    equipment: list[str] = Field(default_factory=list)
    equipment_verified: bool = False
    allowed_program_ids: list[str] | None = None
    availability: list[Window] = Field(default_factory=list)
    blocked: list[Window] = Field(default_factory=list)

    @field_validator("allowed_activity_types", mode="before")
    @classmethod
    def validate_allowed_activity_types(cls, value):
        if value is None or not isinstance(value, list):
            return value
        return [_validated_activity_type(item) for item in value]


class DailyShapeRules(Contract):
    """Commuter-friendly section-day preferences. They never make a timetable infeasible."""

    min_sessions_per_active_day: int | None = Field(default=None, ge=1, le=6)
    max_sessions_per_day: int | None = Field(default=None, ge=1, le=10)
    max_daily_span_minutes: int | None = Field(default=None, ge=60, le=1440, multiple_of=30)

    @model_validator(mode="after")
    def ordered_session_bounds(self):
        low, high = self.min_sessions_per_active_day, self.max_sessions_per_day
        if low is not None and high is not None and low > high:
            raise ValueError("Minimum sessions per day cannot exceed the maximum")
        return self


class RuleMatch(Contract):
    """Which offerings an institutional rule is about. Every filled-in list must match."""

    subject_codes: list[str] = Field(default_factory=list, max_length=50)
    code_prefixes: list[str] = Field(default_factory=list, max_length=20)
    activity_types: list[ActivityType] = Field(default_factory=list, max_length=8)
    program_ids: list[str] = Field(default_factory=list, max_length=50)
    room_types: list[str] = Field(default_factory=list, max_length=20)

    @field_validator("subject_codes", "code_prefixes", mode="after")
    @classmethod
    def clean_codes(cls, value):
        cleaned = []
        for item in value:
            text = item.strip().upper()
            if not text or len(text) > 40:
                raise ValueError("Subject codes and prefixes must be 1 to 40 characters")
            if text not in cleaned:
                cleaned.append(text)
        return cleaned

    @field_validator("activity_types", mode="before")
    @classmethod
    def validate_activity_types(cls, value):
        if not isinstance(value, list):
            return value
        return [_validated_activity_type(item) for item in value]

    def empty(self) -> bool:
        return not (
            self.subject_codes
            or self.code_prefixes
            or self.activity_types
            or self.program_ids
            or self.room_types
        )


# allow_only: on these days only matching classes may be scheduled (Sunday = NSTP only).
# block:      matching classes may not be scheduled on these days.
# pin:        matching classes may only be scheduled on these days (labs on weekdays only).
RuleKind = Literal["allow_only", "block", "pin"]


class CustomRule(Contract):
    """An institutional scheduling rule the solver, validator and repair assistant all obey."""

    id: str = Field(min_length=1, max_length=60, pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]*$")
    kind: RuleKind
    name: str | None = Field(default=None, max_length=120)
    active: bool = True
    days: list[int] = Field(min_length=1, max_length=7)
    # Optional time window inside those days, as local minutes on the 30-minute grid.
    start: int | None = Field(default=None, ge=0, le=1410, multiple_of=30)
    end: int | None = Field(default=None, ge=30, le=1440, multiple_of=30)
    match: RuleMatch = Field(default_factory=RuleMatch)

    @field_validator("days", mode="after")
    @classmethod
    def valid_days(cls, value):
        if any(day < 0 or day > 6 for day in value) or len(set(value)) != len(value):
            raise ValueError("Days must be unique values from 0 (Monday) to 6 (Sunday)")
        return sorted(value)

    @model_validator(mode="after")
    def coherent(self):
        if (self.start is None) != (self.end is None):
            raise ValueError("Give both a start and an end, or neither")
        if self.start is not None and self.end is not None and self.start >= self.end:
            raise ValueError("The rule window must start before it ends")
        if self.match.empty():
            raise ValueError("Say which classes the rule is about (code, prefix, type or program)")
        if self.name is not None:
            self.name = self.name.strip() or None
        return self

    @model_serializer(mode="wrap")
    def omit_absent_window(self, handler):
        value = handler(self)
        for key in ("name", "start", "end"):
            if value.get(key) is None:
                value.pop(key, None)
        return value


# single = one 180-minute block; split = two 90-minute sessions; flexible = either.
PatternPolicy = Literal["single", "split", "flexible"]


def omit_none(value: dict, *keys: str) -> dict:
    """Keep payloads and hashes byte-identical while later optional fields are unset."""
    for key in keys:
        if value.get(key) is None:
            value.pop(key, None)
    return value


class SessionPattern(Contract):
    id: str = Field(min_length=1)
    durations: list[int] = Field(min_length=1, max_length=7)
    distinct_days: bool = True

    @model_validator(mode="after")
    def valid_durations(self):
        if any(d <= 0 or d > 1440 or d % 30 for d in self.durations):
            raise ValueError("Session durations must be positive multiples of 30 minutes")
        if self.durations == [90, 90] and not self.distinct_days:
            raise ValueError("The two-90-minute pattern requires distinct teaching days")
        return self


class Offering(Contract):
    id: str = Field(min_length=1, max_length=80)
    subject_id: str = Field(min_length=1)
    subject_name: str = Field(min_length=1)
    subject_code: str | None = Field(default=None, min_length=1, max_length=80)
    section_id: str
    activity_type: ActivityType = ActivityType.ACADEMIC_INSTRUCTION
    eligible_teacher_ids: list[str] = Field(default_factory=list)
    eligible_room_ids: list[str] = Field(default_factory=list)
    required_weekly_minutes: int = Field(default=180, gt=0, le=10080)
    patterns: list[SessionPattern] = Field(
        default_factory=lambda: [
            SessionPattern(id="one-180", durations=[180]),
            SessionPattern(id="two-90", durations=[90, 90]),
        ],
        min_length=1,
        max_length=5,
    )
    required_room_type: str | None = None
    required_equipment: list[str] = Field(default_factory=list)
    minimum_capacity: int | None = Field(default=None, gt=0)
    allowed_buildings: list[str] | None = None

    @field_validator("activity_type", mode="before")
    @classmethod
    def validate_activity_type(cls, value):
        return _validated_activity_type(value)

    @model_serializer(mode="wrap")
    def preserve_legacy_snapshot(self, handler):
        value = handler(self)
        if value.get("subject_code") is None:
            value.pop("subject_code", None)
        return value

    @model_validator(mode="after")
    def exact_minutes(self):
        if any(sum(p.durations) != self.required_weekly_minutes for p in self.patterns):
            raise ValueError(
                "Every permitted pattern must allocate exactly required_weekly_minutes"
            )
        if len({p.id for p in self.patterns}) != len(self.patterns):
            raise ValueError("Pattern IDs must be unique within an offering")
        return self


class Enrollment(Contract):
    student_id: str = Field(min_length=1)
    offering_ids: list[str] = Field(min_length=1)
    entry_cohort_year: int | None = Field(default=None, ge=1900, le=2200)
    curriculum_version_id: str | None = None


class Assignment(Contract):
    id: str = Field(min_length=1)
    offering_id: str
    day: int = Field(ge=0, le=6)
    start: int = Field(ge=0, lt=1440)
    end: int = Field(gt=0, le=1440)
    room_id: str
    teacher_id: str
    section_id: str
    subject_id: str

    @model_validator(mode="after")
    def valid_interval(self):
        if self.start >= self.end or self.start % 30 or self.end % 30:
            raise ValueError("Assignments must use increasing, 30-minute aligned intervals")
        return self


class ObjectiveWeights(Contract):
    idle_gaps: int = Field(default=2, ge=0, le=100)
    daily_balance: int = Field(default=1, ge=0, le=100)
    preferences: int = Field(default=3, ge=0, le=100)
    building_changes: int = Field(default=2, ge=0, le=100)
    disruption: int = Field(default=5, ge=0, le=100)
    room_balance: int = Field(default=1, ge=0, le=100)
    specialized_rooms: int = Field(default=3, ge=0, le=100)
    shift_compactness: int = Field(default=1, ge=0, le=100)
    faculty_rest: int = Field(default=2, ge=0, le=100)


# Weights added after S1; omitted from the input hash while they hold their defaults.
LATER_WEIGHT_DEFAULTS = {"specialized_rooms": 3, "shift_compactness": 1, "faculty_rest": 2}


class SolverOptions(Contract):
    time_limit_seconds: float = Field(default=5.0, gt=0, le=30)
    seed: int = Field(default=42, ge=0, le=2147483647)
    weights: ObjectiveWeights = Field(default_factory=ObjectiveWeights)


class GenerationInput(Contract):
    contract_version: Literal["v1"] = "v1"
    period_id: str = Field(min_length=1, max_length=120)
    data_version: str = Field(min_length=1, max_length=120)
    scope_description: str = Field(min_length=1, max_length=500)
    all_intended_offerings_supplied: bool = False
    synthetic: bool = False
    operating_windows: list[Window] = Field(default_factory=list, max_length=70)
    transition_buffer_minutes: int = Field(default=0, ge=0, le=120)
    programs: list[Program] = Field(default_factory=list, max_length=50)
    sections: list[Section] = Field(default_factory=list, max_length=500)
    teachers: list[Teacher] = Field(default_factory=list, max_length=500)
    rooms: list[Room] = Field(default_factory=list, max_length=200)
    offerings: list[Offering] = Field(default_factory=list, max_length=1000)
    enrollments: list[Enrollment] = Field(default_factory=list, max_length=10000)
    locked_assignments: list[Assignment] = Field(default_factory=list, max_length=7000)
    previous_assignments: list[Assignment] = Field(default_factory=list, max_length=7000)
    options: SolverOptions = Field(default_factory=SolverOptions)
    daily_shape: DailyShapeRules | None = None
    # Active institutional rules only. Absent (not an empty list) when there are none, so the
    # input hash of every existing draft stays byte-identical.
    custom_rules: list[CustomRule] | None = Field(default=None, max_length=50)

    @field_validator("custom_rules", mode="after")
    @classmethod
    def no_empty_rules(cls, value):
        return value or None

    @model_serializer(mode="wrap")
    def omit_absent_shape(self, handler):
        return omit_none(handler(self), "daily_shape", "custom_rules")


class Diagnostic(Contract):
    code: str
    message: str
    offering_id: str | None = None
    assignment_ids: list[str] = Field(default_factory=list)
    # Administrator setup screen that resolves the diagnostic, e.g. "/admin/teachers".
    action_path: str | None = Field(default=None, pattern=r"^/admin(/[a-z-]+)+$")

    @model_serializer(mode="wrap")
    def omit_absent_action(self, handler):
        value = handler(self)
        if value.get("action_path") is None:
            value.pop("action_path", None)
        return value


class Coverage(Contract):
    offering_id: str
    required_minutes: int
    allocated_minutes: int


class ValidationResult(Contract):
    valid: bool
    hard_conflict_count: int
    conflicts: list[Diagnostic]
    coverage: list[Coverage]


class ValidationInput(Contract):
    inputs: GenerationInput
    assignments: list[Assignment] = Field(max_length=7000)


class ReadinessResult(Contract):
    inputs: GenerationInput
    diagnostics: list[Diagnostic]


class ShapeMetrics(Contract):
    orphan_section_days: int
    short_section_days: int
    over_span_section_days: int
    over_max_section_days: int
    max_span_minutes: int
    lectures_in_specialized_rooms: int
    faculty_clopenings: int
    idle_gap_minutes: int


class SectionDayIssue(Contract):
    section_id: str
    day: int
    sessions: int
    span_minutes: int
    issues: list[Literal["below_min_sessions", "over_max_sessions", "over_span"]]


class PolishReport(Contract):
    moves: int
    evaluations: int
    elapsed_ms: int
    truncated: bool
    before: ShapeMetrics
    after: ShapeMetrics
    unmet: list[SectionDayIssue]


class RunMetadata(Contract):
    solver: str = "OR-Tools CP-SAT"
    solver_version: str
    seed: int
    wall_time_seconds: float
    time_limit_seconds: float
    objective: float | None = None
    best_bound: float | None = None
    polish: PolishReport | None = None

    @model_serializer(mode="wrap")
    def omit_absent_polish(self, handler):
        return omit_none(handler(self), "polish")


class GenerationResult(Contract):
    contract_version: Literal["v1"] = "v1"
    run_id: str
    period_id: str
    input_hash: str
    data_version: str
    solver_status: Literal[
        "optimal",
        "feasible",
        "infeasible",
        "invalid_input",
        "invalid_model",
        "unknown",
        "validation_failed",
    ]
    result_kind: Literal["generated_preview"] = "generated_preview"
    persisted: Literal[False] = False
    assignments: list[Assignment]
    total_offerings_requested: int
    total_offerings_scheduled: int
    coverage: list[Coverage]
    hard_conflict_count: int | None
    diagnostics: list[Diagnostic]
    validation: ValidationResult | None
    metadata: RunMetadata


class SaveDraftRequest(Contract):
    run_id: str = Field(min_length=1, max_length=100)
    input_hash: str = Field(pattern=r"^[a-f0-9]{64}$")
    title: str = Field(min_length=1, max_length=160)
    idempotency_key: str = Field(min_length=8, max_length=100)

    @model_validator(mode="after")
    def meaningful_title(self):
        self.title = self.title.strip()
        if not self.title:
            raise ValueError("Supply a draft title")
        return self


class DraftSummary(Contract):
    schema_version: Literal[1] = 1
    id: str
    title: str
    period_id: str
    created_at: str
    creator: str
    status: Literal["draft"] = "draft"
    published: Literal[False] = False
    source: Literal["synthetic-preview", "development-entered", "institutional"]
    run_id: str
    input_hash: str
    data_version: str
    solver_status: Literal["feasible", "optimal"]
    session_count: int
    offerings_requested: int
    offerings_scheduled: int
    required_minutes: int
    allocated_minutes: int
    hard_conflict_count: Literal[0] = 0
    validated: Literal[True] = True


class DraftDetail(DraftSummary):
    input_snapshot: GenerationInput
    generation_result: GenerationResult
    validation: ValidationResult


class DraftList(Contract):
    drafts: list[DraftSummary]
    limit: int
    offset: int
    has_more: bool


def scheduling_input_hash(inputs: GenerationInput):
    """Preserve S1 hashes when optional S2B workload constraints are absent."""
    value = inputs.model_dump(mode="json")
    if value.get("daily_shape") is None:
        value.pop("daily_shape", None)
    if not value.get("custom_rules"):
        value.pop("custom_rules", None)
    for teacher in value["teachers"]:
        if not teacher.get("synthetic"):
            teacher.pop("synthetic", None)
        for key in ("max_weekly_minutes", "max_daily_minutes", "max_continuous_minutes"):
            if teacher.get(key) is None:
                teacher.pop(key, None)
    weights = value["options"]["weights"]
    for key, default in LATER_WEIGHT_DEFAULTS.items():
        if weights.get(key) == default:
            weights.pop(key, None)
    for enrollment in value["enrollments"]:
        for key in ("entry_cohort_year", "curriculum_version_id"):
            if enrollment.get(key) is None:
                enrollment.pop(key, None)
    return hashlib.sha256(
        json.dumps(value, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()
