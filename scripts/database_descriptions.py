"""Human descriptions for the data dictionary. Structure comes from the migrated database.

The generator fails on any table or column without a description here, and on any entry that no
longer matches the schema.
"""

SCHEMAS = {
    "classsync_identity": "Who a signed-in Firebase account is inside the institution.",
    "classsync_academic": "Period-scoped academic inputs, calendars and announcements.",
    "classsync_scheduling": (
        "Solver runs, drafts, published timetables, room restrictions, requests, issue reports "
        "and audit history."
    ),
}

TABLES = {
    "classsync_identity.tenants": "One institution, bound to exactly one Firebase project.",
    "classsync_identity.people": "A person key shared by student, faculty and membership rows.",
    "classsync_identity.students": "Student record keys with roster verification state.",
    "classsync_identity.faculty": "Faculty record keys.",
    "classsync_identity.memberships": (
        "Current institutional access for one Firebase UID: roles, state and linked records."
    ),
    "classsync_identity.membership_audit": "Append-only history of every membership change.",
    "classsync_identity.account_claims": "A signed-in account asking to be linked to a student.",
    "classsync_identity.faculty_invitations": "One-use, expiring invitations for faculty accounts.",
    "classsync_identity.email_verification_challenges": (
        "Single-use student e-mail one-time codes, stored only as an HMAC."
    ),
    "classsync_academic.period_metadata": "One academic period owned by an Administrator.",
    "classsync_academic.records": (
        "Typed academic records (programs, subjects, sections, faculty, resources, offerings, "
        "constraints) stored as checksummed JSON."
    ),
    "classsync_academic.record_references": "Referential links between academic records.",
    "classsync_academic.calendars": "The instructional calendar of a period.",
    "classsync_academic.cohort_bindings": "A student's entry cohort and curriculum version.",
    "classsync_academic.announcements": "Audience-targeted notices; archived, never deleted.",
    "classsync_scheduling.solver_runs": "Immutable record of a successful solver run.",
    "classsync_scheduling.drafts": "Immutable saved timetable drafts.",
    "classsync_scheduling.published_versions": "Immutable official timetable versions.",
    "classsync_scheduling.publication_heads": "Pointer to the current version of each period.",
    "classsync_scheduling.publication_late_enrollments": (
        "Append-only record that a late-enrolled student sees one section's classes on a "
        "published version; the version itself is never changed."
    ),
    "classsync_scheduling.legacy_publication_archive": (
        "Read-only evidence of publications imported from the earlier local store."
    ),
    "classsync_scheduling.room_restrictions": "Time windows when a room may not be used.",
    "classsync_scheduling.restriction_audit": "Append-only history of room restrictions.",
    "classsync_scheduling.classroom_requests": "Teacher requests to move a class to another room.",
    "classsync_scheduling.facility_issue_reports": "Teacher reports about a room or equipment.",
    "classsync_scheduling.facility_issue_events": "Append-only history of each issue report.",
    "classsync_scheduling.administrator_activity": (
        "Append-only administrative activity without record contents."
    ),
}

# Descriptions shared by columns with the same name; table-specific entries below override these.
COMMON = {
    "tenant_id": "Institution that owns the row; part of every row-level security predicate.",
    "owner_uid": "Firebase UID of the Administrator who owns the row.",
    "period_id": "Academic period identifier.",
    "payload": "Canonical JSON document (an object).",
    "checksum": "SHA-256 of `payload`, verified by a CHECK constraint.",
    "revision": "Optimistic-concurrency revision, starting at 1.",
    "created_at": "When the row was created.",
    "updated_at": "When the row was last changed.",
    "dataset": "`institutional` or `synthetic`; keeps demonstration data separate.",
    "idempotency_key": "Client-supplied key that makes a retried command safe.",
    "schema_version": "Version of the JSON payload format.",
    "actor_uid": "Firebase UID that performed the change.",
    "occurred_at": "When the change happened.",
    "old_snapshot": "Row before the change; empty for the first revision.",
    "new_snapshot": "Row after the change.",
    "status": "Lifecycle state.",
}

COLUMNS = {
    "classsync_identity.tenants.id": "Institution key.",
    "classsync_identity.tenants.firebase_project_id": (
        "Only tokens from this Firebase project are accepted for the tenant."
    ),
    "classsync_identity.people.id": "Person key.",
    "classsync_identity.people.display_name": "Name shown in rosters.",
    "classsync_identity.students.id": "Student number (`NN-NNNNN` when verified).",
    "classsync_identity.students.person_id": "The person this student record belongs to.",
    "classsync_identity.students.registered_email": "Lower-case e-mail used for verification.",
    "classsync_identity.students.enrollment_status": "`active`, `inactive` or `unverified`.",
    "classsync_identity.students.password_configured": "Student portal password has been set.",
    "classsync_identity.students.verification_source": (
        "`unverified`, `registrar_roster` or `cor_self_verified`."
    ),
    "classsync_identity.faculty.id": "Faculty record key.",
    "classsync_identity.faculty.person_id": "The person this faculty record belongs to.",
    "classsync_identity.memberships.uid": "Firebase Authentication UID.",
    "classsync_identity.memberships.person_id": "The person behind the account.",
    "classsync_identity.memberships.student_id": "Linked student record; required for `student`.",
    "classsync_identity.memberships.faculty_id": "Linked faculty record; required for `teacher`.",
    "classsync_identity.memberships.roles": "Granted roles: student, teacher, administrator.",
    "classsync_identity.memberships.state": "`active`, `inactive` or `revoked`.",
    "classsync_identity.memberships.revision": "Must increase by exactly one on every update.",
    "classsync_identity.membership_audit.subject_uid": "UID whose membership changed.",
    "classsync_identity.membership_audit.revision": "Membership revision recorded.",
    "classsync_identity.membership_audit.database_session_user": "Database role that wrote it.",
    "classsync_identity.account_claims.uid": "Firebase UID making the claim.",
    "classsync_identity.account_claims.student_id": "Student number claimed.",
    "classsync_identity.account_claims.state": "`pending`, `approved` or `rejected`.",
    "classsync_identity.account_claims.verification_reference": "Evidence noted on approval.",
    "classsync_identity.account_claims.decided_by": "Administrator who decided the claim.",
    "classsync_identity.faculty_invitations.id": "Invitation identifier.",
    "classsync_identity.faculty_invitations.faculty_id": "Faculty record being invited.",
    "classsync_identity.faculty_invitations.email": "Address the invitation is issued to.",
    "classsync_identity.faculty_invitations.token_hash": "Hash of the one-use token.",
    "classsync_identity.faculty_invitations.issued_by": "Administrator who issued it.",
    "classsync_identity.faculty_invitations.expires_at": "At most seven days after creation.",
    "classsync_identity.faculty_invitations.used_by": "UID that accepted it.",
    "classsync_identity.faculty_invitations.revoked": "Withdrawn by an Administrator.",
    "classsync_identity.email_verification_challenges.uid": "Account being verified.",
    "classsync_identity.email_verification_challenges.challenge_id": "Challenge identifier.",
    "classsync_identity.email_verification_challenges.student_id": "Student record being verified.",
    "classsync_identity.email_verification_challenges.otp_hmac": (
        "32-byte HMAC of the one-time code; the code itself is never stored."
    ),
    "classsync_identity.email_verification_challenges.expires_at": "At most five minutes.",
    "classsync_identity.email_verification_challenges.resend_after": "Earliest permitted resend.",
    "classsync_identity.email_verification_challenges.failed_attempts": "Wrong codes (0 to 5).",
    "classsync_identity.email_verification_challenges.consumed_at": "When it stopped being usable.",
    "classsync_identity.email_verification_challenges.verified_at": "When the code matched.",
    "classsync_academic.period_metadata.id": "Period identifier.",
    "classsync_academic.period_metadata.title": "Period name shown to users.",
    "classsync_academic.period_metadata.data_mode": "`institutional` or `synthetic-review`.",
    "classsync_academic.period_metadata.archived_at": "Set once; the period is then read-only.",
    "classsync_academic.period_metadata.archived_by": "Administrator who archived it.",
    "classsync_academic.period_metadata.cloned_from": "Source period when cloned.",
    "classsync_academic.records.kind": "Record type; matches `payload.kind`.",
    "classsync_academic.records.id": "Record identifier; matches `payload.id`.",
    "classsync_academic.records.unique_label": "Normalised label unique within kind and period.",
    "classsync_academic.records.updated_by": "UID of the last editor (must equal the owner).",
    "classsync_academic.record_references.source_kind": "Kind of the referring record.",
    "classsync_academic.record_references.source_id": "Referring record.",
    "classsync_academic.record_references.target_kind": "Kind of the referenced record.",
    "classsync_academic.record_references.target_id": "Referenced record; deletion is blocked.",
    "classsync_academic.cohort_bindings.student_id": "Student record key.",
    "classsync_academic.cohort_bindings.entry_cohort_year": "Year the student entered.",
    "classsync_academic.cohort_bindings.curriculum_version_id": "Curriculum the cohort follows.",
    "classsync_academic.announcements.id": "Announcement identifier.",
    "classsync_academic.announcements.title": "1 to 120 characters.",
    "classsync_academic.announcements.body": "1 to 3000 characters.",
    "classsync_academic.announcements.audience": "Roles that may read it.",
    "classsync_academic.announcements.created_by": "Author UID.",
    "classsync_academic.announcements.updated_by": "Last editor UID.",
    "classsync_academic.announcements.archived": "Hidden from readers; the row is retained.",
    "classsync_scheduling.solver_runs.id": "Solver run identifier.",
    "classsync_scheduling.drafts.id": "Draft identifier.",
    "classsync_scheduling.drafts.run_id": "Solver run that produced the draft.",
    "classsync_scheduling.drafts.title": "Draft name.",
    "classsync_scheduling.drafts.status": "Always `draft`; publishing creates a version instead.",
    "classsync_scheduling.published_versions.id": "Version identifier.",
    "classsync_scheduling.published_versions.actor_uid": "Publisher (must equal the owner).",
    "classsync_scheduling.published_versions.draft_id": "Draft that was published.",
    "classsync_scheduling.published_versions.sequence": "Database-generated publication order.",
    "classsync_scheduling.published_versions.revision": "Version number within the period.",
    "classsync_scheduling.published_versions.academic_revision": (
        "Period revision the draft was reviewed against."
    ),
    "classsync_scheduling.published_versions.command": "The exact publish command received.",
    "classsync_scheduling.published_versions.request_hash": "SHA-256 of `command`.",
    "classsync_scheduling.publication_heads.revision": "Current version number of the period.",
    "classsync_scheduling.legacy_publication_archive.source_fingerprint": "Hash of the source.",
    "classsync_scheduling.legacy_publication_archive.source_tenant": "Tenant in the source.",
    "classsync_scheduling.legacy_publication_archive.source_actor": "Publisher in the source.",
    "classsync_scheduling.legacy_publication_archive.legacy_id": "Identifier in the source.",
    "classsync_scheduling.legacy_publication_archive.source_sequence": "Order in the source.",
    "classsync_scheduling.legacy_publication_archive.draft_id": "Draft named by the payload.",
    "classsync_scheduling.legacy_publication_archive.request_hash": "Original request hash.",
    "classsync_scheduling.legacy_publication_archive.archived_at": "Import time.",
    "classsync_scheduling.room_restrictions.id": "Restriction identifier.",
    "classsync_scheduling.room_restrictions.owner_uid": "Administrator who last edited it.",
    "classsync_scheduling.room_restrictions.room_id": "Restricted room.",
    "classsync_scheduling.room_restrictions.starts_at": "Start of the closed window.",
    "classsync_scheduling.room_restrictions.ends_at": "End of the window; after the start.",
    "classsync_scheduling.restriction_audit.id": "Restriction identifier.",
    "classsync_scheduling.classroom_requests.id": "Request identifier.",
    "classsync_scheduling.classroom_requests.owner_uid": "Requesting Teacher's UID.",
    "classsync_scheduling.classroom_requests.faculty_id": "Requesting faculty record.",
    "classsync_scheduling.classroom_requests.publication_id": "Published version concerned.",
    "classsync_scheduling.classroom_requests.occurrence_id": "Class occurrence concerned.",
    "classsync_scheduling.classroom_requests.proposed_room_id": "Requested room.",
    "classsync_scheduling.classroom_requests.reason": "3 to 1000 characters.",
    "classsync_scheduling.classroom_requests.context": "Evidence captured at submission.",
    "classsync_scheduling.classroom_requests.status": (
        "`pending`, `approved`, `rejected` or `fulfilled`."
    ),
    "classsync_scheduling.classroom_requests.decision_note": "Required once decided.",
    "classsync_scheduling.classroom_requests.decided_by": "Deciding Administrator.",
    "classsync_scheduling.classroom_requests.fulfilled_by": "Administrator who fulfilled it.",
    "classsync_scheduling.classroom_requests.fulfilled_version": "Version carrying the change.",
    "classsync_scheduling.classroom_requests.input_hash": "Hash of the submitted input.",
    "classsync_scheduling.publication_late_enrollments.student_id": (
        "Student added after publication."
    ),
    "classsync_scheduling.publication_late_enrollments.section_id": (
        "Section whose classes the student sees."
    ),
    "classsync_scheduling.publication_late_enrollments.offering_ids": (
        "Offerings of that section, as a JSON array."
    ),
    "classsync_scheduling.facility_issue_reports.id": "Report identifier.",
    "classsync_scheduling.facility_issue_reports.reporter_uid": "Reporting Teacher's UID.",
    "classsync_scheduling.facility_issue_reports.room_id": "Room concerned.",
    "classsync_scheduling.facility_issue_reports.occurrence_id": "Class occurrence, if any.",
    "classsync_scheduling.facility_issue_reports.occurrence_date": "Date of that occurrence.",
    "classsync_scheduling.facility_issue_reports.category": (
        "equipment, electrical, furniture, cleanliness, safety or other."
    ),
    "classsync_scheduling.facility_issue_reports.description": "3 to 2000 characters.",
    "classsync_scheduling.facility_issue_reports.status": (
        "`open`, `in_progress`, `resolved` or `dismissed`."
    ),
    "classsync_scheduling.facility_issue_reports.resolution_note": "Required to close.",
    "classsync_scheduling.facility_issue_reports.linked_restriction_id": "Related room closure.",
    "classsync_scheduling.facility_issue_events.issue_id": "Report the event belongs to.",
    "classsync_scheduling.facility_issue_events.revision": "Report revision recorded.",
    "classsync_scheduling.facility_issue_events.from_status": "Previous status.",
    "classsync_scheduling.facility_issue_events.to_status": "New status.",
    "classsync_scheduling.facility_issue_events.note": "Resolution note at that time.",
    "classsync_scheduling.facility_issue_events.linked_restriction_id": "Linked closure then.",
    "classsync_scheduling.administrator_activity.event_id": "Event identifier.",
    "classsync_scheduling.administrator_activity.period_id": (
        "Academic period; empty only for campus-wide restriction events."
    ),
    "classsync_scheduling.administrator_activity.event_type": "What happened.",
    "classsync_scheduling.administrator_activity.entity_type": "Kind of record affected.",
    "classsync_scheduling.administrator_activity.entity_ref": (
        "SHA-256 of the record reference; no record content is stored."
    ),
    "classsync_scheduling.administrator_activity.revision": "Record revision, when it has one.",
}

# Columns a trigger or function fills regardless of what the caller sends.
TRIGGER_SET = {
    "classsync_academic.announcements.updated_at",
    "classsync_academic.period_metadata.archived_at",
    "classsync_scheduling.classroom_requests.updated_at",
    "classsync_scheduling.facility_issue_reports.created_at",
    "classsync_scheduling.facility_issue_reports.updated_at",
}
# Tables whose rows are written by triggers or definer functions, never directly by the app.
SYSTEM_TABLES = {
    "classsync_identity.membership_audit",
    "classsync_scheduling.administrator_activity",
    "classsync_scheduling.restriction_audit",
    "classsync_scheduling.facility_issue_events",
}
