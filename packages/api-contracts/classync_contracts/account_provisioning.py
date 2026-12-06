"""Administrator account provisioning contract (POST /api/v1/auth/accounts/provision).

The request never carries a password: a new sign-in account gets a random password that is
discarded at once, and the person sets their own through the emailed setup link or signs in
with Google. Roles are limited to Teacher and Administrator; students use their own flows.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .email_address import normalize_email


class AccountProvisionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    role: Literal["teacher", "administrator"]
    email: str = Field(min_length=3, max_length=320)
    display_name: str = Field(min_length=1, max_length=160)
    faculty_id: str | None = Field(
        default=None, min_length=1, max_length=128, pattern=r"^[A-Za-z0-9][A-Za-z0-9_.-]*$"
    )
    send_setup_email: bool = Field(default=True, strict=True)

    @field_validator("email")
    @classmethod
    def valid_email(cls, value):
        normalized = normalize_email(value)
        if not normalized:
            raise ValueError("Enter a valid email address")
        return normalized

    @model_validator(mode="after")
    def faculty_link_matches_role(self):
        if self.role == "teacher" and self.faculty_id is None:
            raise ValueError("Choose the faculty record this Teacher account belongs to")
        if self.role == "administrator" and self.faculty_id is not None:
            raise ValueError("Administrator accounts are not linked to a faculty record")
        return self


class AccountProvisionResult(BaseModel):
    uid: str
    roles: list[Literal["student", "teacher", "administrator"]]
    revision: int
    faculty_id: str | None = None
    account_existed: bool = Field(description="The sign-in account already existed")
    membership_changed: bool = Field(
        description="False when the account already had this role (nothing written)"
    )
    email_sent: bool = Field(description="The mail service confirmed the setup email")
