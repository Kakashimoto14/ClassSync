from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from classync_contracts.academic import (
    AcademicPeriodList,
    AcademicSnapshot,
    CalendarWrite,
    PeriodArchive,
    PeriodClone,
    PeriodCreate,
    RecordWrite,
    RosterBulkStatus,
    RosterImportCommit,
    RosterImportPreview,
    RosterStudentWrite,
)
from classync_contracts.identity import MembershipAuthorizationError, MembershipErrorCode
from classync_contracts.models import HealthResponse
from classync_contracts.request_authorization import install_identity_errors
from classync_contracts.scheduling_security import (
    SchedulingSecuritySettings,
    require_administrator,
    require_sandbox,
)
from classync_contracts.service_logging import configure_logging
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from pydantic import SecretStr
from pydantic_settings import SettingsConfigDict

from .authorization import configured_academic
from .curriculum_catalog import review_catalog
from .fixtures import FixtureRequest, import_fixture
from .provider import institutional_repository
from .repository import AcademicError, AcademicRepository


class Settings(SchedulingSecuritySettings):
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[3] / ".env", extra="ignore"
    )
    academic_database_path: str = "var/academic.sqlite3"
    academic_database_url: SecretStr | None = None
    academic_database_transport: Literal["verify-full", "loopback-sspi-test"] = "verify-full"


settings = Settings()


def repository():
    path = Path(settings.academic_database_path)
    if not path.is_absolute():
        path = Path(__file__).resolve().parents[3] / path
    repo = AcademicRepository(path)
    repo.migrate()
    return repo


def authorize(request, sandbox):
    if sandbox:
        require_sandbox(settings)
        return "sandbox", "development-academic-sandbox"
    claims = require_administrator(request, settings)
    if not claims.get("uid"):
        raise HTTPException(401, "A verified Administrator identity is required")
    return "administrator", claims["uid"]


@asynccontextmanager
async def lifespan(application):
    with configured_academic(application, settings):
        yield


def connected_repository(request, owner):
    return institutional_repository(request, settings, owner, repository)


configure_logging()
app = FastAPI(title="ClassSync Academic Service", version="1.0.0", lifespan=lifespan)
install_identity_errors(app)


@app.post("/api/v1/academic/sandbox/fixtures", response_model=AcademicSnapshot)
def seed_fixture(body: FixtureRequest, request: Request):
    scope, owner = authorize(request, True)
    return import_fixture(repository(), body, scope, owner)


@app.exception_handler(AcademicError)
async def academic_error(_: Request, error: AcademicError):
    return JSONResponse(
        status_code=error.status, content={"error": {"code": error.code, "message": str(error)}}
    )


@app.exception_handler(MembershipAuthorizationError)
async def membership_error(_: Request, error: MembershipAuthorizationError):
    unavailable = error.code == MembershipErrorCode.UNAVAILABLE
    return JSONResponse(
        status_code=503 if unavailable else 403,
        content={
            "error": {
                "code": error.code.value,
                "message": "University access is unavailable"
                if unavailable
                else "Current membership required",
            }
        },
    )


@app.get("/health", response_model=HealthResponse, tags=["operations"])
def health() -> HealthResponse:
    return HealthResponse(service="academic")


@app.get("/api/v1/academic/curriculum-catalog")
def curriculum_catalog(request: Request):
    _, owner = authorize(request, False)
    # Verify current tenant membership using the same provider as record reads.
    connected_repository(request, owner).periods()
    return review_catalog()


@app.get("/api/v1/academic/sandbox/curriculum-catalog")
def sandbox_curriculum_catalog(request: Request):
    authorize(request, True)
    return review_catalog()


@app.get("/api/v1/academic/sandbox/periods", response_model=AcademicPeriodList)
def sandbox_periods(request: Request):
    scope, owner = authorize(request, True)
    return AcademicPeriodList(periods=repository().periods(scope, owner))


@app.get("/api/v1/academic/periods", response_model=AcademicPeriodList)
def periods(request: Request):
    scope, owner = authorize(request, False)
    return AcademicPeriodList(periods=connected_repository(request, owner).periods())


@app.post("/api/v1/academic/sandbox/periods", response_model=AcademicSnapshot, status_code=201)
def sandbox_create(body: PeriodCreate, request: Request):
    scope, owner = authorize(request, True)
    return repository().create_period(body, scope, owner)


@app.post("/api/v1/academic/periods", response_model=AcademicSnapshot, status_code=201)
def create(body: PeriodCreate, request: Request):
    scope, owner = authorize(request, False)
    return connected_repository(request, owner).create_period(body)


@app.get("/api/v1/academic/sandbox/periods/{period_id}", response_model=AcademicSnapshot)
def sandbox_snapshot(period_id: str, request: Request):
    scope, owner = authorize(request, True)
    return repository().snapshot(scope, owner, period_id)


@app.get("/api/v1/academic/periods/{period_id}", response_model=AcademicSnapshot)
def snapshot(period_id: str, request: Request):
    scope, owner = authorize(request, False)
    return connected_repository(request, owner).snapshot(period_id)


@app.get("/api/v1/academic/periods/{period_id}/roster")
def roster(
    period_id: str,
    request: Request,
    limit: int = Query(default=20, ge=1, le=25),
    offset: int = Query(default=0, ge=0, le=100000),
    search: str = Query(default="", max_length=100),
    year_level: int | None = Query(default=None, ge=1, le=4),
    section_id: str | None = Query(default=None, max_length=80),
    enrollment_status: Literal["active", "inactive", "unverified"] | None = Query(
        default=None, alias="status"
    ),
):
    _, owner = authorize(request, False)
    return connected_repository(request, owner).roster_page(
        period_id,
        limit=limit,
        offset=offset,
        search=search,
        year_level=year_level,
        section_id=section_id,
        status=enrollment_status,
    )


@app.post(
    "/api/v1/academic/periods/{period_id}/roster",
    status_code=201,
)
def create_roster_student(period_id: str, body: RosterStudentWrite, request: Request):
    _, owner = authorize(request, False)
    result = connected_repository(request, owner).create_roster_student(period_id, body)
    return {"created": True, **(result or {})}


@app.post("/api/v1/academic/periods/{period_id}/roster/bulk-status")
def bulk_roster_status(period_id: str, body: RosterBulkStatus, request: Request):
    _, owner = authorize(request, False)
    return connected_repository(request, owner).bulk_roster_status(period_id, body)


@app.post("/api/v1/academic/periods/{period_id}/roster/import/preview")
def preview_roster_import(period_id: str, body: RosterImportPreview, request: Request):
    _, owner = authorize(request, False)
    return connected_repository(request, owner).preview_roster_import(period_id, body)


@app.post("/api/v1/academic/periods/{period_id}/roster/import/commit", status_code=201)
def commit_roster_import(period_id: str, body: RosterImportCommit, request: Request):
    _, owner = authorize(request, False)
    return connected_repository(request, owner).commit_roster_import(period_id, body)


@app.post(
    "/api/v1/academic/periods/{period_id}/clone",
    response_model=AcademicSnapshot,
    status_code=201,
)
def clone_period(period_id: str, body: PeriodClone, request: Request):
    _, owner = authorize(request, False)
    return connected_repository(request, owner).clone_period(period_id, body)


@app.post("/api/v1/academic/periods/{period_id}/archive", response_model=AcademicSnapshot)
def archive_period(period_id: str, body: PeriodArchive, request: Request):
    _, owner = authorize(request, False)
    return connected_repository(request, owner).archive_period(period_id, body)


@app.put("/api/v1/academic/periods/{period_id}/roster/{student_id}")
def update_roster_student(
    period_id: str, student_id: str, body: RosterStudentWrite, request: Request
):
    _, owner = authorize(request, False)
    connected_repository(request, owner).update_roster_student(period_id, student_id, body)
    return {"updated": True}


@app.delete("/api/v1/academic/periods/{period_id}/roster/{student_id}")
def delete_roster_student(
    period_id: str,
    student_id: str,
    request: Request,
    expected_period_revision: int = Query(ge=1),
):
    _, owner = authorize(request, False)
    connected_repository(request, owner).delete_roster_student(
        period_id, student_id, expected_period_revision
    )
    return {"deleted": True}


@app.put(
    "/api/v1/academic/sandbox/periods/{period_id}/records/{kind}/{record_id}",
    response_model=AcademicSnapshot,
)
def sandbox_save(period_id: str, kind: str, record_id: str, body: RecordWrite, request: Request):
    scope, owner = authorize(request, True)
    return repository().save(scope, owner, period_id, kind, record_id, body)


@app.delete(
    "/api/v1/academic/sandbox/periods/{period_id}/records/{kind}/{record_id}",
    response_model=AcademicSnapshot,
)
def sandbox_delete(
    period_id: str, kind: str, record_id: str, expected_revision: int, request: Request
):
    scope, owner = authorize(request, True)
    return repository().delete(scope, owner, period_id, kind, record_id, expected_revision)


@app.put(
    "/api/v1/academic/periods/{period_id}/records/{kind}/{record_id}",
    response_model=AcademicSnapshot,
)
def save(period_id: str, kind: str, record_id: str, body: RecordWrite, request: Request):
    scope, owner = authorize(request, False)
    return connected_repository(request, owner).save(period_id, kind, record_id, body)


@app.delete(
    "/api/v1/academic/periods/{period_id}/records/{kind}/{record_id}",
    response_model=AcademicSnapshot,
)
def delete(period_id: str, kind: str, record_id: str, expected_revision: int, request: Request):
    scope, owner = authorize(request, False)
    return connected_repository(request, owner).delete(
        period_id, kind, record_id, expected_revision
    )


@app.put("/api/v1/academic/sandbox/periods/{period_id}/calendar")
def sandbox_calendar_write(period_id: str, body: CalendarWrite, request: Request):
    scope, owner = authorize(request, True)
    return repository().save_calendar(scope, owner, period_id, body)


@app.put("/api/v1/academic/periods/{period_id}/calendar")
def calendar_write(period_id: str, body: CalendarWrite, request: Request):
    scope, owner = authorize(request, False)
    return connected_repository(request, owner).save_calendar(period_id, body)
