# Requirements Traceability Matrix

Chapter 2.3, 2.4 and 2.9. Each row names one real automated test, written as `file :: test`.
`scripts/tests/test_evidence_exports.py` fails if a named file or test no longer exists.

## How to read the status

| Status | Meaning |
| --- | --- |
| Verified (automated) | The named test passed in the local run recorded in `COMPLIANCE_MATRIX.md`. External providers are stubbed unless stated. |
| Live open | Verified (automated), but the behaviour depends on a hosted service or device that has not been tested. Capture live evidence before claiming it. |
| Partial | Part of the requirement is missing or unverified; the note says which. |
| Defect | The requirement does not work end to end today. |

## 2.3 Functional requirements

| Req | Requirement | System module | Test case | Evidence (`file :: test`) | Status |
| --- | --- | --- | --- | --- | --- |
| FR-01 | A user can sign in with e-mail and password or Google | Authentication | TC-AUTH-01 | `apps/web/src/pages/InstitutionalEntrance.phase-f1.test.tsx :: signs in with email and password without any human-verification widget` | Live open |
| FR-02 | A student can sign in with a student number | Authentication | TC-AUTH-02 | `apps/web/src/pages/InstitutionalEntrance.test.tsx :: routes student-number sign-in through the Gateway with the one-use Turnstile token` | Live open |
| FR-03 | Verification and password-reset e-mails report the real delivery result | Gateway, Notification | TC-AUTH-03 | `services/gateway/tests/test_email_delivery.py :: test_success_is_reported_only_after_the_provider_answered` | Live open |
| FR-04 | An account is linked to a student record only after verification | Account onboarding | TC-AUTH-04 | `services/gateway/tests/test_onboarding.py :: test_onboarding_requires_token_and_never_takes_subject_or_role_from_payload` | Live open |
| FR-05 | A student can scan a registration form; only academic fields are returned | Registration scanner | TC-REG-01 | `services/gateway/tests/test_registration.py :: test_digital_pdf_returns_only_academic_fields_and_raw_section` | Partial: Linux OCR containers not re-run |
| FR-06 | Each role reaches only its own functions | Gateway, services, route guard | TC-AUTHZ-01 | `services/gateway/tests/test_request_authorization.py :: test_auth_me_uses_current_membership_not_client_claims` | Verified (automated) |
| FR-07 | An Administrator can create and update academic records | Academic | TC-ACA-01 | `services/academic/tests/test_academic.py :: test_crud_uniqueness_section_ownership_patterns_and_provenance` | Verified (automated) |
| FR-08 | An Administrator can delete an unreferenced academic record | Academic, Gateway | TC-ACA-02 | `services/gateway/tests/test_academic_record_proxy.py :: test_a_record_can_be_deleted_end_to_end` | Live open: hosted `DELETE` grant not checked |
| FR-09 | An Administrator can create, read, update and delete roster students | Academic | TC-ROS-01 | `services/academic/tests/test_roster_postgres_runtime.py :: test_runtime_role_creates_activates_rekeys_and_deletes_a_student` | Verified (automated) |
| FR-10 | Setup is guided in stages 0 to 7 with linked blockers | Admin dashboard | TC-ADM-01 | `apps/web/src/pages/GuidedStages.phase-f3.test.tsx :: lists stages 0 to 7 in order with a state for each` | Live open |
| FR-11 | Generated timetables have no resource overlap | CP-SAT engine | TC-SCH-01 | `services/scheduling/tests/test_engine.py :: test_each_resource_excludes_overlapping_sessions` | Verified (automated) |
| FR-12 | Institutional hard constraints are never silently dropped | CP-SAT engine, validator | TC-SCH-02 | `services/scheduling/tests/test_phase_b_constraints.py :: test_continuous_cap_is_a_hard_constraint_not_a_dropped_offering` | Verified (automated) |
| FR-13 | Infeasible and unknown results are never treated as success | CP-SAT engine | TC-SCH-03 | `services/scheduling/tests/test_engine.py :: test_infeasible_and_unknown_are_different` | Verified (automated) |
| FR-14 | AI suggestions are offered only after the validator accepts them | AI advisor | TC-AI-01 | `services/scheduling/tests/test_ai_review.py :: test_every_ai_move_passes_the_validator_before_it_is_offered` | Live open: Gemini is mocked |
| FR-15 | Drafts are saved once and never overwritten | Draft repository | TC-SCH-04 | `services/scheduling/tests/test_drafts.py :: test_idempotent_concurrent_saves_no_overwrite` | Verified (automated) |
| FR-16 | Publication is atomic, idempotent and versioned | Publication | TC-PUB-01 | `services/scheduling/tests/test_publication.py :: test_atomic_publication_idempotency_immutable_history_and_effective_revisions` | Verified (automated) |
| FR-17 | Students and Teachers see only their own published classes | Publication projection | TC-PUB-02 | `services/scheduling/tests/test_publication.py :: test_projection_isolation_irregular_enrollment_and_exception_conflicts` | Verified (automated) |
| FR-18 | Members can check which rooms are occupied for a time slot | Rooms | TC-ROOM-01 | `services/scheduling/tests/test_room_occupancy_postgres_runtime.py :: test_rooms_booked_by_another_publication_are_occupied_for_members` | Verified (automated) |
| FR-19 | A Teacher can request a room change; approval republishes in one transaction | Classroom requests | TC-REQ-01 | `services/scheduling/tests/test_request_approval_postgres_runtime.py :: test_approval_publishes_and_fulfils_in_one_transaction` | Verified (automated) |
| FR-20 | A Teacher can report a room issue and an Administrator triages it | Facility issues | TC-ISS-01 | `services/scheduling/tests/test_facility_issues_postgres_runtime.py :: test_administrator_transitions_are_checked_and_recorded` | Verified (automated) |
| FR-21 | An Administrator can restrict a room for a period of time | Room restrictions | TC-ROOM-02 | `services/scheduling/tests/test_reports_postgres_runtime.py :: test_active_restrictions_reduce_operating_minutes_and_cancelled_ones_do_not` | Verified (automated) |
| FR-22 | An Administrator can view and export utilisation reports | Reports | TC-REP-01 | `services/scheduling/tests/test_reports_postgres_runtime.py :: test_report_covers_every_room_instructor_and_program` | Verified (automated) |
| FR-23 | An Administrator can create, edit and archive announcements by audience | Announcements | TC-ANN-01 | `services/gateway/tests/test_announcements_postgres_runtime.py :: test_administrator_creates_lists_edits_and_archives_a_notice` | Verified (automated) |
| FR-24 | A user can download the published calendar as `.ics` | Calendar export | TC-CAL-01 | `apps/web/src/lib/calendar-ics.test.ts :: writes only the occurrences inside the selected range, in UTC` | Partial: import into a calendar app not tested |
| FR-25 | An Administrator can clone and archive an academic period | Period lifecycle | TC-ACA-03 | `services/scheduling/tests/test_period_lifecycle_postgres_runtime.py :: test_archive_is_one_way_blocks_every_write_and_still_allows_cloning` | Verified (automated) |
| FR-26 | A Teacher is e-mailed the decision on a room request without blocking it | Notification | TC-NOT-01 | `services/gateway/tests/test_request_decision_proxy.py :: test_committed_decision_returns_and_schedules_the_teacher_email` | Live open |
| FR-27 | The application is installable and shows an offline page without a connection | PWA | TC-PWA-01 | `apps/web/src/pwa.test.ts :: shows the offline page for a failed navigation and never caches the app page` | Live open: install prompt not tested |

## 2.4 Non-functional requirements

| Req | Quality requirement | System module | Test case | Evidence (`file :: test`) | Status |
| --- | --- | --- | --- | --- | --- |
| NFR-01 | Security: invalid or revoked tokens are rejected | Token verification | TC-SEC-01 | `services/gateway/tests/test_token_verification.py :: test_invalid_signature_denied` | Verified (automated) |
| NFR-02 | Security: the database isolates tenants and owners (forced RLS) | PostgreSQL | TC-SEC-02 | `services/persistence/tests/test_database_documentation_postgres_runtime.py :: test_every_tenant_table_is_documented_with_forced_row_security` | Verified (automated) |
| NFR-03 | Security: errors never echo input, schema or internals | Gateway | TC-SEC-03 | `services/gateway/tests/test_public_error_envelopes.py :: test_request_validation_envelope_does_not_echo_raw_request_or_schema_details` | Verified (automated) |
| NFR-04 | Security: automated abuse is checked and rate limited | Turnstile, limits | TC-SEC-04 | `services/gateway/tests/test_turnstile.py :: test_turnstile_fails_closed_when_production_secret_is_missing` | Live open |
| NFR-05 | Security: the web app sends restrictive security headers | `vercel.json` | TC-SEC-05 | `apps/web/src/security-headers.test.ts :: is restrictive by default and never allows inline or evaluated script` | Live open: not deployed |
| NFR-06 | Privacy: no authenticated data is cached on the device by the worker | Service worker | TC-PWA-02 | `apps/web/src/pwa.test.ts :: precaches only static files: no HTML document except the offline page, no API` | Verified (automated) |
| NFR-07 | Maintainability: failures are logged with reason codes, secrets redacted | Logging | TC-LOG-01 | `services/gateway/tests/test_service_logging.py :: test_secrets_and_personal_data_are_redacted_from_messages_and_fields` | Partial: hosted logs not inspected; access log off in the container |
| NFR-08 | Security: every setting is in an example file and none holds a secret | Configuration | TC-SEC-06 | `scripts/tests/test_evidence_exports.py :: test_environment_examples_name_every_setting` | Verified (automated); no full-history secret scan |
| NFR-09 | Reliability: audit history is append-only | PostgreSQL triggers | TC-DB-01 | `services/scheduling/tests/test_facility_issues_postgres_runtime.py :: test_history_is_append_only_even_for_a_superuser` | Verified (automated) |
| NFR-10 | Usability: slow starts show progress, never a false empty state | Web data layer | TC-UX-01 | `apps/web/src/pages/PhaseF2.test.tsx :: announces a waking server only when the health probe says it is asleep, then reports the failure` | Live open: hosted cold start |
| NFR-11 | Accessibility: dialogs trap and restore keyboard focus | UI components | TC-A11Y-01 | `apps/web/src/components/ui/Drawer.test.tsx :: contains keyboard focus, locks the background, and restores focus on close` | Partial: screen reader and 200% zoom not tested |
| NFR-12 | Compatibility: phone layouts keep core actions | Responsive UI | TC-RWD-01 | `apps/web/src/pages/PhaseE3.test.tsx :: opens the Teacher schedule on the agenda at phone width, with export` | Partial: no physical device testing |
| NFR-13 | Performance: the entry script stays within its size budget | Build | TC-PERF-01 | `scripts/check_bundle_budget.mjs` (a build gate, not a unit test) | Partial: no load or hosted timing test |
| NFR-14 | Reliability: a failed refresh keeps data; a denial removes it | Web data layer | TC-REL-01 | `apps/web/src/pages/PhaseF2.test.tsx :: keeps the timetable on screen when a background refresh fails, and drops it on denial` | Verified (automated) |
| NFR-15 | Maintainability: the data dictionary matches the migrations | Documentation | TC-DB-02 | `services/persistence/tests/test_database_documentation_postgres_runtime.py :: test_committed_dictionary_matches_the_migrated_columns` | Verified (automated) |

## 4.10 Detailed test case records

The guide's seven-column format. "Observed" holds only results actually seen. Replace the
placeholders after running the live steps; do not fill them from memory.

| Test Case ID | Test Scenario | Precondition / Test Data | Steps | Expected Result | Actual Result | Status |
| --- | --- | --- | --- | --- | --- | --- |
| TC-API-00 | Server starts and serves documentation | Local checkout, `CLASSSYNC_ENV=development`, no database | Start the Gateway; open `/health` and `/docs` | 200 for both | 200 for `/health`, `/docs` and `/openapi.json` (local, F4 session) | Pass (local) |
| TC-API-02 | Protected route without a token | Same server; no Authorization header | `GET /api/v1/auth/me` | 401 | 401, code `authentication_required`, with a `requestId` | Pass (local) |
| TC-API-03 | Sandbox route outside development mode | Same server; sandbox flag off | `GET /api/v1/scheduling/sandbox/catalogs` | Refused | 403, code `request_rejected` | Pass (local) |
| TC-API-01 | Create a record | Test Administrator; synthetic announcement | `POST /api/v1/community/announcements` | 201 and the record | `[CAPTURE LIVE EVIDENCE]` | Pending |
| TC-API-04 | Valid token accepted | Test account ID token | `GET /api/v1/auth/me` | 200 with role and workspaces | `[CAPTURE LIVE EVIDENCE]` | Pending |
| TC-API-05 | Invalid token rejected | A deliberately altered token | `GET /api/v1/auth/me` | 401 | `[CAPTURE LIVE EVIDENCE]` | Pending |
| TC-API-06 | Role restriction | Test Student token | `POST /api/v1/community/announcements` | 403 | `[CAPTURE LIVE EVIDENCE]` | Pending |
| TC-DB-03 | Persistence in the cloud database | Announcement from TC-API-01 | Query it in the Neon SQL Editor | Row present with revision 1 | `[CAPTURE LIVE EVIDENCE]` | Pending |
