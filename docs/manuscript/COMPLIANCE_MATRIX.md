# CdM integrated project compliance matrix

Mapped to `docs/reference/BSIT_Integrated_Final_Project_Technical_Documentation_Guide.docx`
(Academic Year 2026–2027). The guide is the reference; the six subject instructors' own rubrics
were not supplied, so this matrix does not claim they are met.

## How to read it

| Status | Meaning |
| --- | --- |
| Ready | Repository material supports the section. The group still writes and formats the prose. |
| Partial | Some material exists; the gap is named. |
| Owner | Only the group can supply it (opinions, literature, participants, signatures). |
| Capture | Needs live evidence marked `[CAPTURE LIVE EVIDENCE]`. |

Nothing here is a manuscript in DOCX or PDF form. Formatting (A4, margins, Times New Roman,
numbering, captions, APA 7th) is still to be applied.

## Verified counts (local, external providers stubbed)

| Gate | Result |
| --- | --- |
| Web tests (Vitest) | 110 files, 1,294 passed |
| Python tests (pytest, including throwaway PostgreSQL) | 1,561 passed (30 November, after the record-delete fix). One earlier F4 run had 1 failure: the seeded campus determinism test (see Open items) |
| Lint, type check, production build | All passed; Node security (20) and artifact (5) tests passed |
| Main entry size | 92,422 bytes (soft stop 98,000, hard limit 101,376) |

These are local results on an uncommitted working tree. CI, hosted services and devices were not
exercised.

## Preliminary pages

| Item | Source | Status |
| --- | --- | --- |
| Title page, approval sheet, acknowledgment | Guide cover format | Owner |
| Abstract (150–250 words) | Write after live evaluation | Owner |
| Table of contents, lists of figures, tables, appendices | Word processor | Owner |

## Chapters

| Section | Repository material | Status and what is missing |
| --- | --- | --- |
| 1.1 Introduction | `README.md` | Partial: rewrite in academic voice |
| 1.2 Background | `README.md`, `docs/audit/FUNCTIONALITY_AUDIT.md` | Owner: current CdM process, with sources |
| 1.3 Statement of the problem | — | Owner |
| 1.4 Objectives | — | Owner: measurable objectives |
| 1.5 Scope and limitations | `docs/defense/RUNBOOK.md` (Known limits), "Open items" below | Ready |
| 1.6 Significance | — | Owner |
| 1.7 Definition of terms | `DATABASE_ERD_AND_DICTIONARY.md` | Partial |
| 2.1 Project description | `docs/architecture.md` | Ready |
| 2.2 Stakeholders and users | Roles in `USER_MANUAL_AND_DEPLOYMENT.md` | Ready |
| 2.3 Functional requirements | `REQUIREMENTS_TRACEABILITY_MATRIX.md` FR-01 to FR-27 | Ready |
| 2.4 Non-functional requirements | same, NFR-01 to NFR-15 | Ready; several Partial |
| 2.5 Use case diagram | Annex A below | Partial: group review |
| 2.6 Use case descriptions | Annex B below (two cases) | Partial: add the others |
| 2.7 Process flowchart | Annex C below | Partial: group review |
| 2.8 System architecture | Annex D below, `docs/architecture.md` | Ready |
| 2.9 Traceability matrix | `REQUIREMENTS_TRACEABILITY_MATRIX.md` | Ready |
| 3.1 Methodology | `docs/autonomy/ROADMAP.md`, `STATUS.md` show iterative slices | Owner: describe what the group did |
| 3.2 Architecture design | Annex D | Ready |
| 3.3, 3.3.1–3.3.4 Database | `DATABASE_ERD_AND_DICTIONARY.md`, `postgresql_schema.sql` | Ready; Neon capture |
| 3.4.1 User-centred design | `docs/hci/*.md` | Owner: no user research is recorded in the repository |
| 3.4.2 Wireframes and prototypes | none in the repository | **Gap**: owner supplies initial and revised wireframes |
| 3.4.3 UI design | `apps/web/src/tokens.css`, `docs/ui-ux.md` | Partial: `docs/ui-ux.md` may describe the earlier theme; current brand is crimson `#991B2E` |
| 3.4.4 Navigation | `apps/web/src/routes/route-config.ts` | Ready |
| 3.4.5 Responsive design | CSS and rendered checks in `STATUS.md` | Capture: 360, 768 and 1440 px |
| 3.4.6 Accessibility | `docs/autonomy/TRACEABILITY.md` | Partial: screen reader and 200% zoom untested |
| 3.5 Frontend development | `apps/web`, `package.json`, PWA files | Ready |
| 3.6 Backend development | `services/` | Ready |
| 3.6.1 Setup and startup | Appendix H | Ready; the literal `uvicorn main:app` form does not apply; Capture |
| 3.6.2 Endpoint documentation | `API_ENDPOINTS.md` | Ready |
| 3.6.3 OpenAPI / Swagger | `openapi.json`, `openapi/`, `/docs` | Capture |
| 3.6.4 CRUD | `API_ENDPOINTS.md` (announcements, roster) | Capture |
| 3.6.5 Authentication and errors | `API_ENDPOINTS.md` | Ready |
| 3.6.6 External services | Table below | Capture |
| 3.6.7 Logging and monitoring | `service_logging.py`, Appendix H.6 | Partial: no monitoring service; hosted access log off |
| 3.6.8 Environment and secrets | `.env*.example`, `.gitignore` | Ready |
| 3.7.1 Authentication and passwords | Firebase Auth holds passwords; `auth/password-strength.ts` | Ready |
| 3.7.2 Authorization | `request_authorization.py`, RLS in the dictionary | Ready |
| 3.7.3 Validation | Pydantic contracts, database CHECK constraints | Ready |
| 3.7.4 Data protection | `vercel.json`, verified-TLS settings, `docs/security.md` | Partial: backups and retention unverified |
| 3.7.5 Application security | Headers, parameterised SQL, React escaping, bearer tokens (no cookie session for the API) | Partial: no penetration test; dependency audit not re-run in F4 |
| 4.1 Environment | `package.json`, `requirements.txt`, Appendix H.1 | Ready: add the group's hardware |
| 4.2 Deployment | Appendix H.5 | Partial: record actual deployment values |
| 4.3 Frontend testing | Vitest files, traceability matrix | Capture: live walkthrough |
| 4.4 Backend and API testing | pytest files | Capture: Postman (steps below) |
| 4.5 Database testing | `*_postgres_runtime.py` | Capture: cloud persistence |
| 4.6 Security testing | Authorization, token, Turnstile and RLS tests | Capture: live 401 and 403 |
| 4.7 Usability evaluation | Instrument below | **Capture/Owner**: no participants, scores or findings exist |
| 4.8 Performance | See below | Partial: no hosted measurements |
| 4.9 Testing summary | Counts above, open items below | Ready once live results exist |
| 4.10 Test case format | Traceability matrix, section 4.10 | Ready |
| 5.1–5.4 Results | Appendix A screenshots and captures | Capture |
| 5.5 Security results | Traceability matrix | Partial |
| 5.6 HCI results | none | **Capture**: do not write results before a real session |
| 5.7 Overall evaluation | — | Owner, after evidence |
| 6.1 Conclusion, 6.2 Recommendations | Open items below suggest recommendations | Owner |
| References | Official documentation for React, Vite, FastAPI, PostgreSQL, Neon, Firebase, OR-Tools, Turnstile, Resend, Gemini | Owner: APA 7th with access dates |

## Six subjects

| Subject | Contribution in this project | Evidence in the repository | Still to capture |
| --- | --- | --- | --- |
| Information Management | Academic information model, guided data-preparation process, reports and audit trail | Data dictionary, Annex C and D, `services/scheduling/app/reports.py`, `AdminOperations.test.tsx` | Report screenshots and CSV |
| Information Assurance and Security | Firebase identity, server-side roles, forced RLS, Turnstile, one-time codes, rate limits, security headers, redacted logs | `API_ENDPOINTS.md`, `test_request_authorization.py`, `test_token_verification.py`, `security-headers.test.ts` | 401/403 captures, response headers |
| Human-Computer Interaction | Role workspaces, loading and error states, focus handling, responsive layouts | `docs/hci/`, `PhaseF2.test.tsx`, `Drawer.test.tsx` | Wireframes, screenshots, evaluation |
| Integrative Programming and Technologies 2 | FastAPI services, REST endpoints, OpenAPI, PostgreSQL, Firebase, Resend, Turnstile and Gemini integration | `services/`, `openapi.json` | Running server, `/docs`, Postman, Neon, logs |
| Advanced Database Management System | 3 schemas, constraints, triggers, row-level security, transactions, 30 migrations | `DATABASE_ERD_AND_DICTIONARY.md`, `postgresql_schema.sql`, database tests | Neon Console |
| Application Development | Installable React PWA with three role workflows, CI, deployment configuration | `apps/web`, `.github/workflows/quality.yml`, Appendices G and H | Install and offline captures, live demo |

## Appendices A–I

| Appendix | Source | Status |
| --- | --- | --- |
| A System screenshots | list below | Capture |
| B API documentation | `API_ENDPOINTS.md`, `openapi.json` | Ready; add real samples |
| C Postman evidence | `docs/api/ClassSync.postman_collection.json` | Capture |
| D Database documentation | `DATABASE_ERD_AND_DICTIONARY.md` | Ready; add anonymized rows |
| E Security testing evidence | tests above | Capture |
| F HCI instrument and results | instrument below | Instrument ready; results Capture |
| G User manual | `USER_MANUAL_AND_DEPLOYMENT.md` | Ready; verify on the live system |
| H Installation and deployment | same | Ready; verify while deploying |
| I Repository and files | same | Ready |

## Minimum technical demonstration checklist

| Area | Local evidence now | Live evidence to capture |
| --- | --- | --- |
| FastAPI starts | Gateway started locally with the module path | `[CAPTURE LIVE EVIDENCE]` terminal |
| OpenAPI `/docs` | `/docs` returned 200 locally | `[CAPTURE LIVE EVIDENCE]` browser |
| CRUD | Announcement and roster tests | `[CAPTURE LIVE EVIDENCE]` Postman |
| Authentication | Missing token returned 401 locally; token tests | `[CAPTURE LIVE EVIDENCE]` valid, missing, invalid |
| Authorization | Role and RLS tests | `[CAPTURE LIVE EVIDENCE]` Student calling an Admin route |
| Cloud database | Local PostgreSQL only. Neon replaces Firestore (needs faculty approval) | `[CAPTURE LIVE EVIDENCE]` Neon Console |
| External service | Stubbed tests only | `[CAPTURE LIVE EVIDENCE]` e-mail, Turnstile, Gemini |
| Logging | Formatter tests and sample lines | `[CAPTURE LIVE EVIDENCE]` redacted hosted logs |
| Secrets management | `.env*.example`, completeness test | Redacted hosting variable list |
| Frontend workflows | Vitest | `[CAPTURE LIVE EVIDENCE]` walkthrough |
| PWA | Manifest, worker and offline tests; local offline page rendered | `[CAPTURE LIVE EVIDENCE]` DevTools and install |
| HCI | Component tests only | `[CAPTURE LIVE EVIDENCE]` devices and evaluation |

## External services (3.6.6)

| Service | Purpose | Data sent | When it fails |
| --- | --- | --- | --- |
| Firebase Authentication | Identity | E-mail, password or Google sign-in | Access is refused |
| Neon PostgreSQL | Authoritative data | All institutional records | Requests fail; no sample data fallback |
| Cloudflare Turnstile | Human check | Challenge token | Protected action is refused |
| Resend (or Brevo) | E-mail | Recipient address and message | Account e-mails report the failure; room-decision e-mails are best-effort and only logged |
| Google Gemini | Advisory ranking | Aggregates and one class's neighbourhood, no names | Labelled deterministic fallback |
| Firestore and Cloud Storage | Optional course demo | Synthetic preferences and text | Disabled by default (503) |

## How to capture the live evidence

Use only test accounts and synthetic data. Redact tokens, e-mail addresses, UIDs and host names.
Each step is an owner action.

**Before starting.** Deploy the reviewed commit, apply migrations (`docs/defense/RUNBOOK.md`),
and confirm the security-header checklist in Appendix H.5.

**1. Server and `/docs`.** Follow Appendix H.3 and capture the terminal and browser.

**2. Postman (Appendix C).**
1. Import the collection and environment from `docs/api/`; set `base_url`.
2. Sign in to the web app with a test Administrator. In DevTools → Network, copy that request's
   bearer token into the `id_token` *current value* only. Never export or save it.
3. Run the first folder (core reads), one request at a time. Do not run the whole collection.
4. The collection has no announcement create, edit or delete requests. Add four requests as listed
   under "CRUD demonstration" in `API_ENDPOINTS.md` and capture each with its status code.
5. Capture `GET /api/v1/auth/me` with a valid token, with none, and with one character changed.
6. With a Student token, capture the 403 from creating an announcement.

**3. Neon Console.** Follow section 1 of `DATABASE_ERD_AND_DICTIONARY.md`; after step 2.4, query
the new announcement row.

**4. External services.**
1. Request a password reset for a test account; capture the message received (redacted).
2. Capture a completed Turnstile check on student-number sign-in.
3. Gemini: with `GEMINI_API_KEY` set on the API, open a saved draft → **AI schedule review**. Capture
   the model name, the **AI-Analyzed** badge, latency and one before/after card. If it shows
   **Deterministic Fallback**, that is not Gemini evidence; check the key and logs.

**5. PWA.** On the deployed site: DevTools → Application → Manifest (no errors, maskable icon) and
Service workers (activated). Check Cache Storage holds only static files. Set Network to Offline,
reload, capture the offline page. Install on one desktop and one phone. Run a Lighthouse report
and record it as produced.

**6. Appendix A screenshots.** Sign-in; verification; Admin Dashboard stages, rooms, roster,
generation, AI review, publish, requests, reports; Teacher dashboard, schedule, rooms, request,
issue report; Student home, schedule, rooms, notifications; one view each at 360, 768 and 1440 px.

## Appendix F: HCI evaluation instrument

**No evaluation has been run. There are no participants, scores or findings.**

- **Participants:** `[CAPTURE LIVE EVIDENCE]` agree the number with the instructor (for example, a
  few Administrators, Teachers and Students). Obtain consent; record roles, not names.
- **Setting:** deployed test system, synthetic data, the participant's usual device.
- **Procedure:** explain think-aloud; read one task at a time; do not help unless blocked; record
  completion (unaided, aided, not completed), time and errors.

| Task | Role | Task given to the participant |
| --- | --- | --- |
| T1 | Student | Find your next class and its room |
| T2 | Student | Find a room that is free at a time you are given |
| T3 | Teacher | Ask to move one class to another room |
| T4 | Teacher | Report a broken projector |
| T5 | Administrator | Find what still blocks timetable generation and open the record |
| T6 | Administrator | Review and decide a room request |

| Task | Participant code | Completion | Time (s) | Errors | Comments |
| --- | --- | --- | --- | --- | --- |
| `[CAPTURE LIVE EVIDENCE]` | | | | | |

After the tasks, administer the System Usability Scale (Brooke, 1996) using the standard ten items
on a 1–5 scale. Score each odd item as response − 1 and each even item as 5 − response, add the ten
values and multiply by 2.5. Then ask: what was hardest, what was missing, and what would you
change? Report the number of participants with every figure.

## 4.8 Performance: what exists

| Measure | Value | Conditions | Limitation |
| --- | --- | --- | --- |
| Main entry script | see counts above | Production build, uncompressed | Not a load-time measurement |
| Campus-scale repair search | 0.82 s | 250-session synthetic draft, local (Slice F3) | Single run, one machine |
| Validated moves, seeded campus | 1.76 s | 265 sessions, 247 offerings, local (Slice F3) | Single run, one machine |

`[CAPTURE LIVE EVIDENCE]` Time ten requests each for sign-in, the published calendar and generation
on the deployed system, including one cold start; report median, maximum, sample size and network.

## Open items to state honestly

- Academic record deletion works locally; confirm the hosted runtime role may delete (Appendix H.5).
- Generation is not guaranteed identical under load: a seeded campus test that expects the same
  timetable twice has failed intermittently (260 sessions instead of 265) and passes on re-run.
  Do not claim reproducible generation.
- No live verification of sign-in, e-mail, Turnstile, Gemini, Neon, Render or the new headers.
- Search the manuscript for "Firestore": Neon replaces it, pending faculty approval.
- No screen-reader, 200% zoom or physical-device testing.
- No usability evaluation, wireframes or recorded user research.
- The seeded dataset is owner-authorized demonstration data, not Registrar- or Facilities-verified.
- Teacher and Student schedules are not available offline, by design.
- The one-time `.ics` export does not update.
- A password-reset delivery failure or timing difference can hint that an address exists; Turnstile
  and rate limits only limit probing.

## Annex A: Use case diagram (2.5)

```mermaid
flowchart LR
    Admin([Administrator])
    Teacher([Teacher])
    Student([Student])
    Admin --> U1(Prepare academic data)
    Admin --> U2(Generate and review timetable)
    Admin --> U3(Publish timetable)
    Admin --> U4(Decide room requests and triage issues)
    Admin --> U5(Manage accounts and announcements)
    Admin --> U6(View reports and audit logs)
    Teacher --> U7(View teaching schedule)
    Teacher --> U8(Check room availability)
    Teacher --> U9(Request room change)
    Teacher --> U10(Report facility issue)
    Student --> U11(Verify student record)
    Student --> U12(View class schedule)
    Student --> U8
    Student --> U13(Read notifications and announcements)
```

## Annex B: Use case descriptions (2.6)

| Field | Publish a timetable | Request a room change |
| --- | --- | --- |
| Actor | Administrator | Teacher; Administrator decides |
| Preconditions | Saved, validated draft; term calendar | Published class assigned to the Teacher |
| Trigger | **Review and publish** | **Request room change** |
| Main flow | Check dates → server review → confirm → version and head written in one transaction | Choose available room → give reason → Administrator checks conflicts → approves → new version published and request fulfilled in one transaction |
| Alternate flows | Academic inputs changed: publication blocked, regenerate. Conflict: refused with reason | Room taken or class changed: approval refused, nothing written. Administrator declines with a note |
| Postconditions | New immutable version visible to affected users | Timetable shows the new room, or is unchanged |

## Annex C: Scheduling process (2.7)

```mermaid
flowchart TD
    A[Save period and calendar] --> B[Complete rooms, catalog, offerings, rules]
    B --> C{Server readiness passes?}
    C -- No --> B
    C -- Yes --> D[CP-SAT generation]
    D --> E{Feasible or optimal?}
    E -- No --> B
    E -- Yes --> F[Independent validation]
    F --> G[Save immutable draft]
    G --> H[Optional AI review; moves re-validated]
    H --> I{Inputs unchanged and checks pass?}
    I -- No --> D
    I -- Yes --> J[Publish atomically]
    J --> K[Role-scoped schedules and notifications]
```

## Annex D: System architecture and data flow (2.8, 3.2)

```mermaid
flowchart LR
    B[React PWA in the browser] -- sign in --> FA[Firebase Authentication]
    B -- HTTPS /api/v1 via Vercel rewrite --> G[FastAPI Gateway]
    G -- verify ID token --> FA
    G --> AC[Academic service]
    G --> SC[Scheduling service with OR-Tools]
    G --> NO[Notification service]
    G --> DB[(Neon PostgreSQL with RLS)]
    AC --> DB
    SC --> DB
    NO --> MAIL[Resend or Brevo]
    SC --> AI[Gemini]
    G --> TS[Cloudflare Turnstile]
    B --- SW[Service worker: static files and offline page only]
```
