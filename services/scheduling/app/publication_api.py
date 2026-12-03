"""Publication endpoints: no browser role or general development bypass grants writes."""

import asyncio
import json
from datetime import date, datetime, timedelta
from typing import Annotated
from uuid import UUID

from classync_contracts.publication import PublicationCommand, RoomRestriction
from classync_contracts.scheduling_security import require_administrator, require_sandbox
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field

from .draft_repository import DraftError
from .provider import require_local_publication
from .publication_repository import PublicationRepository

router = APIRouter(prefix="/api/v1/timetables")


def settings_only():
    from .main import settings

    return settings


def settings_and_repo():
    from .main import repository, settings

    return settings, PublicationRepository(repository())


def scoped_repo(request, claims):
    settings = settings_only()
    if settings.scheduling_database_url is None:
        return settings_and_repo()
    tenant = claims.get("tenant_id") if claims else None
    if tenant != settings.institutional_tenant_id:
        raise HTTPException(403, "A verified institutional tenant is required")
    engine = getattr(request.app.state, "scheduling_engine", None)
    if engine is None:
        raise HTTPException(503, "Scheduling storage is unavailable")
    from classync_contracts.identity import VerifiedPrincipal

    from .postgres_publication_repository import PostgresPublicationRepository

    return settings, PostgresPublicationRepository(
        engine, tenant_id=settings.institutional_tenant_id,
        firebase_project_id=settings.firebase_project_id,
        principal=VerifiedPrincipal(uid=claims["uid"]),
    )


def identity(request):
    from classync_contracts.scheduling_security import require_identity

    return require_identity(request, settings_only())


def read_scope(request, sandbox, role="student", section="", teacher="", claims=None):
    settings = settings_only()
    if sandbox:
        require_sandbox(settings)
        if role not in {"student", "teacher", "administrator"}:
            raise HTTPException(422, "Unknown preview role")
        require_local_publication(settings, True)
        _, repo = settings_and_repo()
        return (
            repo,
            "development-synthetic",
            "synthetic",
            {"role": role, "uid": "mock-viewer", "mock_section": section, "faculty_id": teacher},
        )
    claims = claims or identity(request)
    tenant = claims.get("tenant_id")
    if not isinstance(tenant, str) or not tenant:
        raise HTTPException(403, "A verified institutional tenant is required")
    require_local_publication(settings, False)
    _, repo = scoped_repo(request, claims)
    return repo, tenant, "institutional", claims


def prepare(body, request, commit):
    from .main import academic_readiness, persisted_academic_snapshot

    settings = settings_only()
    claims = require_administrator(request, settings)
    if not claims.get("uid"):
        raise HTTPException(401, "A verified administrator identity is required")
    synthetic = body.dataset == "synthetic"
    if synthetic:
        require_sandbox(settings)
        if body.source != "academic-sandbox":
            raise HTTPException(422, "Synthetic publication requires a synthetic academic draft")
        tenant, owner = "development-synthetic", "development-academic-sandbox"
    else:
        if body.source != "administrator" or not claims.get("tenant_id"):
            raise HTTPException(
                403, "Institutional publication needs a verified tenant and owned draft"
            )
        tenant, owner = claims["tenant_id"], claims["uid"]
    require_local_publication(settings, synthetic)
    if settings.scheduling_database_url is not None:
        _, repo = scoped_repo(request, claims)
        try:
            return repo.publish(body, commit=commit)
        except DraftError as error:
            raise HTTPException(error.status, detail={"error": {
                "code": error.code, "message": str(error),
            }}) from error
    _, repo = settings_and_repo()
    draft = repo.drafts.get(body.draft_id, body.source, owner)
    from .draft_repository import digest, encode

    with repo.drafts.connection() as db:
        prior = db.execute(
            "SELECT * FROM published_versions WHERE tenant=? AND dataset=? AND idempotency_key=?",
            (tenant, body.dataset, body.idempotency_key),
        ).fetchone()
        if prior:
            if prior["request_hash"] != digest(encode(body.model_dump(mode="json"))):
                raise HTTPException(409, "Publish key belongs to a different command")
            return repo.summary(prior, db)
    snapshot = persisted_academic_snapshot(draft.period_id, request, synthetic)
    checked = academic_readiness(snapshot)
    try:
        repo.validate_academic_scope(body, draft, snapshot, checked)
    except DraftError as error:
        raise HTTPException(error.status, str(error)) from error
    return repo.publish(body, draft, tenant, claims["uid"], commit=commit)


@router.post("/review")
def review(body: PublicationCommand, request: Request):
    return prepare(body, request, False)


@router.post("/publish")
def publish(body: PublicationCommand, request: Request):
    return prepare(body, request, True)


@router.get("/history/{period}")
def history(
    period: str,
    request: Request,
    dataset: str = "institutional",
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0, le=10000),
    include_details: bool = False,
):
    settings = settings_only()
    claims = require_administrator(request, settings)
    if dataset not in {"institutional", "synthetic"}:
        raise HTTPException(422, "Unknown dataset")
    if dataset == "synthetic":
        require_sandbox(settings)
        tenant = "development-synthetic"
    else:
        tenant = claims.get("tenant_id")
        if not tenant:
            raise HTTPException(403, "Verified tenant required")
    require_local_publication(settings, dataset == "synthetic")
    _, repo = scoped_repo(request, claims)
    if settings.scheduling_database_url is not None:
        try:
            versions = repo.history(
                dataset, period, limit=limit + 1, offset=offset,
                include_details=include_details,
            )
        except DraftError as error:
            raise HTTPException(error.status, detail={"error": {
                "code": error.code, "message": str(error),
            }}) from error
    else:
        versions = repo.history(
            tenant, dataset, period, limit=limit + 1, offset=offset,
            include_details=include_details,
        )
    return {"versions": versions[:limit], "has_more": len(versions) > limit}


class LateStudent(BaseModel):
    model_config = ConfigDict(extra="forbid")
    student_id: str = Field(pattern=r"^[0-9]{2}-[0-9]{5}$")
    section_id: str = Field(min_length=1, max_length=80)


@router.post("/late-students/{period}")
def add_late_student(
    period: str, body: LateStudent, request: Request, dataset: str = "institutional"
):
    """Administrator-only: let a late-enrolled student see their section's published classes.

    The published version is not changed and nothing is regenerated.
    """
    settings = settings_only()
    claims = require_administrator(request, settings)
    if not claims.get("uid"):
        raise HTTPException(401, "A verified administrator identity is required")
    if dataset not in {"institutional", "synthetic"}:
        raise HTTPException(422, "Unknown dataset")
    if dataset == "synthetic":
        require_sandbox(settings)
        tenant = "development-synthetic"
    else:
        tenant = claims.get("tenant_id")
        if not tenant:
            raise HTTPException(403, "Verified tenant required")
    require_local_publication(settings, dataset == "synthetic")
    _, repo = scoped_repo(request, claims)
    try:
        if not hasattr(repo, "add_late_student"):
            raise DraftError(
                409,
                "late_student_unavailable",
                "Adding a late student to a published timetable is not available on this "
                "storage yet. Publish a new revision instead.",
            )
        if settings.scheduling_database_url is not None:
            result = repo.add_late_student(
                dataset, period, body.student_id, body.section_id, claims["uid"]
            )
        else:
            result = repo.add_late_student(
                tenant, dataset, period, body.student_id, body.section_id, claims["uid"]
            )
        return {"data": result}
    except DraftError as error:
        raise HTTPException(error.status, detail={"error": {
            "code": error.code, "message": str(error),
        }}) from error


@router.get("/audit/{period}")
def administrator_activity(
    period: UUID, request: Request, limit: int = Query(100, ge=1, le=500)
):
    """Read redacted PostgreSQL activity for a verified institutional Administrator."""
    settings = settings_only()
    claims = require_administrator(request, settings)
    if settings.scheduling_database_url is None:
        raise HTTPException(503, "Institutional activity audit requires PostgreSQL storage")
    require_local_publication(settings, False)
    _, repo = scoped_repo(request, claims)
    try:
        return {"events": repo.administrator_activity(str(period), limit=limit)}
    except DraftError as error:
        raise HTTPException(error.status, detail={"error": {
            "code": error.code, "message": str(error),
        }}) from error


def periods_for(request, sandbox, role, section, teacher, claims=None):
    repo, tenant, dataset, viewer = read_scope(
        request, sandbox, role, section, teacher, claims=claims
    )
    if hasattr(repo, "periods"):
        return repo.periods(role, student_id=viewer.get("student_id"),
                            faculty_id=viewer.get("faculty_id"))
    with repo.drafts.connection() as db:
        ids = db.execute(
            "SELECT period_id,revision FROM publication_heads WHERE tenant=? AND dataset=? "
            "ORDER BY period_id",
            (tenant, dataset),
        ).fetchall()
        result = []
        for row in ids:
            versions = repo.rows(db, tenant, dataset, row["period_id"])
            payload = repo.decode(versions[-1])
            inputs = payload["draft"].input_snapshot
            eligible = (
                viewer["role"] == "administrator"
                or dataset == "synthetic"
                or (
                    viewer["role"] == "teacher"
                    and any(
                        a.teacher_id == viewer.get("faculty_id")
                        for a in payload["draft"].generation_result.assignments
                    )
                )
                or (
                    viewer["role"] == "student"
                    and (
                        any(e.student_id == viewer.get("student_id") for e in inputs.enrollments)
                        or viewer.get("student_id")
                        in repo.late_students(
                            db, tenant, dataset, row["period_id"], row["revision"]
                        )
                    )
                )
            )
            if eligible:
                result.append(
                    {
                        "id": row["period_id"],
                        "revision": row["revision"],
                        "title": payload["draft"].title,
                        "calendar": payload["calendar"].model_dump(mode="json"),
                    }
                )
    if sandbox:
        import httpx

        from .main import settings

        with httpx.Client(timeout=10) as client:
            response = client.get(
                settings.academic_service_url + "/api/v1/academic/sandbox/periods"
            )
        if response.is_success:
            existing = {p["id"] for p in result}
            for p in response.json()["periods"]:
                if p["id"] not in existing and p.get("calendar"):
                    result.append({**p, "revision": 0})
    return {"periods": result}


@router.get("/sandbox/periods")
def sandbox_periods(request: Request, role: str = "student", section: str = "", teacher: str = ""):
    return periods_for(request, True, role, section, teacher)


@router.get("/periods")
def periods(request: Request):
    claims = identity(request)
    return periods_for(request, False, claims["role"], "", "", claims=claims)


def calendar_for(period, request, sandbox, start, end, role, section, teacher, claims=None):
    repo, tenant, dataset, viewer = read_scope(
        request, sandbox, role, section, teacher, claims=claims
    )
    try:
        return repo.calendar(tenant, dataset, period, start, end, viewer)
    except DraftError as error:
        if error.status != 404 or not sandbox:
            raise
        from .main import persisted_academic_snapshot

        snapshot = persisted_academic_snapshot(period, request, True)
        if snapshot.period.calendar is None:
            raise HTTPException(422, "Academic calendar dates are required") from error
        return {
            "version": None,
            "sequence": 0,
            "revision": 0,
            "status": "not-published",
            "calendar": snapshot.period.calendar.model_dump(mode="json"),
            "sections": [
                e.record.model_dump() for e in snapshot.records if e.record.kind == "sections"
            ],
            "teachers": [
                e.record.model_dump() for e in snapshot.records if e.record.kind == "faculty"
            ],
            "occurrences": [],
        }


@router.get("/sandbox/calendar/{period}")
def sandbox_calendar(
    period: str,
    request: Request,
    start: date,
    end: date,
    role: str = "student",
    section: str = "",
    teacher: str = "",
):
    return calendar_for(period, request, True, start, end, role, section, teacher)


@router.get("/calendar/{period}")
def calendar(period: str, request: Request, start: date, end: date):
    claims = identity(request)
    return calendar_for(
        period, request, False, start, end, claims["role"], "", "", claims=claims
    )


async def stream(period, request, sandbox, start, end, role, section, teacher, after):
    repo, tenant, dataset, viewer = await asyncio.to_thread(
        read_scope, request, sandbox, role, section, teacher
    )
    # Authenticate before sending HTTP 200; reconnects revalidate tokens and revocation.
    await asyncio.to_thread(
        calendar_for, period, request, sandbox, start, end, role, section, teacher
    )

    async def events():
        cursor = after
        for _ in range(80):
            if await request.is_disconnected():
                break
            if not sandbox:
                try:
                    current = await asyncio.to_thread(identity, request)
                except HTTPException:
                    return
                # A reconnect must establish a fresh record/role projection. Never
                # continue a stream with revoked, rebound or unavailable membership.
                if current != viewer:
                    return
            try:
                value = await asyncio.to_thread(
                    repo.calendar, tenant, dataset, period, start, end, viewer
                )
            except DraftError as error:
                if error.status != 404:
                    raise
                value = {"sequence": 0, "version": None}
            if value["sequence"] > cursor:
                cursor = value["sequence"]
                minimal = {"sequence": cursor, "version": value["version"], "period_id": period}
                yield f"id: {cursor}\nevent: schedule-version\ndata: {json.dumps(minimal)}\n\n"
            elif _ % 12 == 0:
                yield ": heartbeat\n\n"
            await asyncio.sleep(0.25)

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )


@router.get("/sandbox/events/{period}")
async def sandbox_events(
    period: str,
    request: Request,
    start: date,
    end: date,
    role: str = "student",
    section: str = "",
    teacher: str = "",
    after: int = Query(0, ge=0),
):
    return await stream(period, request, True, start, end, role, section, teacher, after)


@router.get("/events/{period}")
async def events(
    period: str, request: Request, start: date, end: date, after: int = Query(0, ge=0)
):
    claims = identity(request)
    return await stream(period, request, False, start, end, claims["role"], "", "", after)


@router.get("/rooms/{period}")
def room_directory(period: UUID, request: Request):
    repo, _, _, viewer = read_scope(request, False)
    if not hasattr(repo, "room_directory"):
        raise HTTPException(503, "Connected room directory is unavailable")
    try:
        return repo.room_directory(str(period), viewer)
    except DraftError as error:
        raise HTTPException(error.status, str(error)) from error


@router.get("/rooms/{period}/slot")
def room_slot(
    period: UUID,
    request: Request,
    day: Annotated[date, Query(alias="date")],
    start: Annotated[int, Query(ge=0, le=1440)],
    end: Annotated[int, Query(ge=0, le=1440)],
):
    """All 41 schedulable spaces for one slot: occupancy and room metadata only."""
    repo, _, _, viewer = read_scope(request, False)
    if not hasattr(repo, "room_slot"):
        raise HTTPException(503, "Connected room availability is unavailable")
    try:
        return repo.room_slot(str(period), day, start, end, viewer)
    except DraftError as error:
        raise HTTPException(error.status, str(error)) from error


def availability_for(request, sandbox, room_id, start, end):
    repo, tenant, dataset, viewer = read_scope(request, sandbox, "administrator", "", "")
    if (
        start.tzinfo is None
        or end.tzinfo is None
        or not start < end
        or end - start > timedelta(days=2)
    ):
        raise HTTPException(422, "Supply increasing timezone-aware times within two days")
    from .occurrences import ZONE

    start, end = start.astimezone(ZONE), end.astimezone(ZONE)
    if hasattr(repo, "availability"):
        try:
            return repo.availability(dataset, room_id, start, end, viewer)
        except DraftError as error:
            raise HTTPException(error.status, detail={"error": {
                "code": error.code, "message": str(error),
            }}) from error
    with repo.drafts.connection() as db:
        rows = repo.rows(db, tenant, dataset)
        if not rows:
            raise HTTPException(404, "No published occupancy source is available")
        decoded = [repo.decode(r) for r in rows]
        from .catalog import catalogs

        known = {r.id for p in decoded for r in p["draft"].input_snapshot.rooms}
        known.update(r.id for r in catalogs()["cdm_spaces"])
        if room_id not in known:
            raise HTTPException(
                404, "Room not found in the published scope or provisional inventory"
            )
        day = start.date()
        covered = True
        stop = (end - timedelta(microseconds=1)).date()
        while day <= stop:
            covered = covered and any(
                p["calendar"].effective_start <= day <= p["calendar"].effective_end for p in decoded
            )
            day += timedelta(days=1)
        events = repo.expanded(rows, start.date(), end.date())
        requested = {"starts_at": start.isoformat(), "ends_at": end.isoformat()}
        matches = [
            e
            for e in events
            if e["room"]["id"] == room_id
            and e["starts_at"] < requested["ends_at"]
            and requested["starts_at"] < e["ends_at"]
        ]
        restrictions = [
            json.loads(r[0])
            for r in db.execute(
                "SELECT payload FROM publication_room_restrictions WHERE tenant=? AND dataset=?",
                (tenant, dataset),
            )
        ]
        restricted = any(
            r.get("status", "active") == "active"
            and r["room_id"] == room_id
            and r["starts_at"] < requested["ends_at"]
            and requested["starts_at"] < r["ends_at"]
            for r in restrictions
        )
        # Non-admin production callers receive occupancy only, never another role's timetable.
        return {
            "room_id": room_id,
            "occupancy": "restricted"
            if restricted
            else "occupied"
            if matches
            else "unoccupied"
            if covered
            else "unknown",
            "suitability": "unknown",
            "sessions": len(matches),
            "timezone": "Asia/Manila",
        }


@router.get("/sandbox/availability")
def sandbox_availability(request: Request, room_id: str, start: datetime, end: datetime):
    return availability_for(request, True, room_id, start, end)


@router.get("/availability")
def availability(request: Request, room_id: str, start: datetime, end: datetime):
    return availability_for(request, False, room_id, start, end)


def term_restrictions(request):
    """Stored institutional room restrictions for the generation path (Administrator only)."""
    settings = settings_only()
    claims = require_administrator(request, settings)
    if settings.scheduling_database_url is not None:
        _, repo = scoped_repo(request, claims)
        try:
            return repo.restriction_list("institutional")
        except DraftError as error:
            raise HTTPException(error.status, str(error)) from error
    stored = local_restrictions(claims.get("tenant_id"), "institutional")
    return [value for value in stored if value.get("status", "active") == "active"]


def local_restrictions(tenant, dataset):
    _, repo = settings_and_repo()
    with repo.drafts.connection() as db:
        return [
            json.loads(row[0])
            for row in db.execute(
                "SELECT payload FROM publication_room_restrictions WHERE tenant=? AND dataset=?",
                (tenant, dataset),
            )
        ]


def institutional_repo(request, feature):
    """Verified Administrator on PostgreSQL storage; there is no local fallback."""
    settings = settings_only()
    claims = require_administrator(request, settings)
    if settings.scheduling_database_url is None:
        raise HTTPException(503, f"{feature} requires PostgreSQL storage")
    require_local_publication(settings, False)
    _, repo = scoped_repo(request, claims)
    return repo


@router.get("/reports/{period}")
def report(period: UUID, request: Request):
    return institutional_repo(request, "Reporting").report(str(period))


@router.get("/restrictions")
def list_restrictions(request: Request, dataset: str = "institutional"):
    settings = settings_only()
    claims = require_administrator(request, settings)
    if dataset not in {"institutional", "synthetic"}:
        raise HTTPException(422, "Unknown dataset")
    if dataset == "synthetic":
        require_sandbox(settings)
        tenant = "development-synthetic"
    else:
        tenant = claims.get("tenant_id")
        if not tenant:
            raise HTTPException(403, "Verified tenant required")
    require_local_publication(settings, dataset == "synthetic")
    if settings.scheduling_database_url is None:
        return {
            "restrictions": [
                {"status": "active", **value} for value in local_restrictions(tenant, dataset)
            ]
        }
    _, repo = scoped_repo(request, claims)
    return {"restrictions": repo.restriction_list(dataset, include_cancelled=True)}


@router.post("/restrictions/preflight")
def restriction_preflight(body: RoomRestriction, request: Request):
    repo = institutional_repo(request, "Restriction preflight")
    if body.dataset != "institutional":
        raise HTTPException(422, "Preflight reviews institutional publications")
    return repo.restriction_preflight(body)


@router.put("/restrictions/{restriction_id}")
def save_restriction(restriction_id: str, body: RoomRestriction, request: Request):
    settings = settings_only()
    claims = require_administrator(request, settings)
    if body.id != restriction_id:
        raise HTTPException(422, "Restriction identity differs from its URL")
    if body.dataset == "synthetic":
        require_sandbox(settings)
        tenant = "development-synthetic"
    else:
        tenant = claims.get("tenant_id")
        if not tenant:
            raise HTTPException(403, "Verified tenant required")
    try:
        start, end = datetime.fromisoformat(body.starts_at), datetime.fromisoformat(body.ends_at)
    except ValueError as error:
        raise HTTPException(422, "Use ISO date/times with timezone offsets") from error
    if start.tzinfo is None or end.tzinfo is None or start >= end:
        raise HTTPException(422, "Use increasing timezone-aware restriction times")
    from .draft_repository import now
    from .occurrences import ZONE

    require_local_publication(settings, body.dataset == "synthetic")
    if settings.scheduling_database_url is not None:
        _, repo = scoped_repo(request, claims)
        return repo.put_restriction(body)
    _, repo = settings_and_repo()
    value = {
        **body.model_dump(),
        "starts_at": start.astimezone(ZONE).isoformat(),
        "ends_at": end.astimezone(ZONE).isoformat(),
        "revision": body.expected_revision + 1,
        "actor": claims["uid"],
        "updated_at": now(),
    }
    with repo.drafts.connection(write=True) as db:
        rows = repo.rows(db, tenant, body.dataset)
        known = {r.id for row in rows for r in repo.decode(row)["draft"].input_snapshot.rooms}
        if body.room_id not in known:
            raise HTTPException(422, "Choose a room in this authorized published scope")
        old = db.execute(
            "SELECT payload FROM publication_room_restrictions WHERE tenant=? AND dataset=? "
            "AND id=?",
            (tenant, body.dataset, body.id),
        ).fetchone()
        revision = json.loads(old[0])["revision"] if old else 0
        if revision != body.expected_revision:
            raise HTTPException(409, "Restriction changed; reload before editing")
        db.execute(
            "INSERT INTO publication_room_restrictions VALUES (?,?,?,?) "
            "ON CONFLICT(tenant,dataset,id) DO UPDATE SET payload=excluded.payload",
            (tenant, body.dataset, body.id, json.dumps(value)),
        )
    return value
