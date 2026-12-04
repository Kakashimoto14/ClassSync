"""Scheduling privilege never comes from the browser's role-preview selection."""

from fastapi import HTTPException, Request
from pydantic import Field

from .firebase import FirebaseSettings
from .models import UserRole
from .request_authorization import request_identity


class SchedulingSecuritySettings(FirebaseSettings):
    classsync_env: str = "production"
    enable_scheduling_sandbox: bool = False
    institutional_tenant_id: str | None = None
    enable_test_identity_adapters: bool = False
    database_pool_size: int = Field(default=5, ge=1, le=5)
    # How long a request waits for a free connection before the membership lookup reports
    # `membership_unavailable`. Three seconds was too short while a free host is busy.
    database_pool_timeout_seconds: float = Field(default=10.0, ge=1.0, le=30.0)
    cloud_run_iam_enabled: bool = False
    postgres_tls_root_cert: str | None = None


def require_sandbox(settings):
    if settings.classsync_env != "development" or not settings.enable_scheduling_sandbox:
        raise HTTPException(403, "Scheduling sandbox is disabled outside explicit development mode")


def require_administrator(request: Request, settings):
    return request_identity(request, settings, UserRole.ADMINISTRATOR)


def require_identity(request: Request, settings):
    return request_identity(request, settings)
