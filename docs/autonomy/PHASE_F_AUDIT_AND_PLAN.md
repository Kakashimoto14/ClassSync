# Phase F0 — System Audit and Phase F Plan

Date: 28 November 2026 · Base HEAD: `787ef7e` (clean `main`) · Mode: **read-only audit**.
No application code was modified. No commit, push, deployment, or contact with Neon, Firebase,
Render, Resend, Brevo, Cloudflare or Gemini. The only file written is this document.

## 0. Method, coverage and evidence level

| Item | Value |
| --- | --- |
| Frontend inventory | 196 non-test files under `apps/web/src` (~41,100 lines incl. a 3,364-line sample JSON), 90 web test files |
| Backend inventory | `services/{gateway,academic,scheduling,notification}`, `packages/{api-contracts,persistence}`; 149 HTTP route decorators; 30 Alembic revisions (`0001`–`0030`); 98 Python test files |
| How files were inspected | Full reads of the data-fetching hook, API transport, onboarding panel, Turnstile widget, advisor, email sender/templates, Gateway onboarding routes, manifest, Vite/Vercel config and focus/error CSS; repository-wide pattern sweeps (every `<details>/<summary>`, every `role="alert"` render, every `useEffect` fetch, every `:focus`/`aria-invalid` rule, every route definition, every FastAPI decorator). Not every one of the ~200 files was read line by line; findings below cite only lines actually opened. |
| Evidence level of this audit | Static source inspection only. **No tests, builds, browser renders or live calls were run in F0.** Every finding is IMPLEMENTED-UNVERIFIED as a defect until reproduced by a failing test in Phase F. |
| Missing input | The **CdM Integrated Final Project Technical Documentation Guide and the six subject rubrics are not in the repository** (search for `rubric`, `ITHUMCI`, `ITIASE`, `Appendix` found none). Section 10 maps to the subject list and appendix list given in the owner's prompt; it must be reconciled against the actual guide before Chapter/Appendix work is called complete. |

---

## 1. Route inventory (all 4 surfaces)

Routes come from `apps/web/src/routes/app-routes.tsx` and `routes/route-config.ts:74-714`.

### 1.1 Auth / public (institutional mode)
`/`, `/auth/login`, `/auth/signup`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/action`
(lazy `EmailActionPage`), `/auth/verify`, `/auth/student-onboarding`, `/auth/teacher-invite`,
`/auth/account`, `/forbidden`, `*` (lazy `NotFoundPage`); dev-only `/dev/design-system`,
`/dev/role-preview`.

### 1.2 Student (11)
`/student/dashboard` (Home), `/student/schedule`, `/student/calendar` (no nav entry — duplicate of
schedule), `/student/registration-scanner`, `/student/rooms`, `/student/find-room`,
`/student/notifications` (Alerts), `/student/announcements`, `/student/rooms/detail`,
`/student/profile`, `/student/settings`.

### 1.3 Teacher (14)
`/teacher/dashboard`, `/teacher/schedule`, `/teacher/calendar` (no nav — duplicate),
`/teacher/room-availability`, `/teacher/find-room` (titled **"Room Directory"** — name/URL mismatch),
`/teacher/change-requests`, `/teacher/change-requests/new`, `/teacher/change-requests/detail`,
`/teacher/report-issue`, `/teacher/notifications`, `/teacher/announcements`,
`/teacher/rooms/detail`, `/teacher/profile`, `/teacher/settings`.

### 1.4 Administrator (34)
Overview: `/admin/dashboard`. Scheduling: `/admin/schedule-manager`, `/admin/schedule-manager/create`,
`/admin/schedule-manager/drafts`, `/admin/schedule-manager/drafts/:draftId`, `/admin/calendar`
(Published Timetables), `/admin/conflicts`, `/admin/conflicts/detail`,
`/admin/ai-conflict-detection` (titled "Independent Conflict Validation"), `/admin/ai-scheduling`
(titled "Schedule Generation"), `/admin/requests`, `/admin/requests/detail`. Academic setup:
`/admin/academic`, `/admin/programs`, `/admin/subjects`, `/admin/sections`, `/admin/teachers`,
`/admin/students`, `/admin/offerings`, `/admin/academic/resources`, `/admin/scheduling-constraints`,
`/admin/academic/details`, `/admin/institutional-rules`. Campus: `/admin/rooms`, `/admin/rooms/detail`,
`/admin/buildings`, `/admin/buildings/detail`, `/admin/room-availability`. Insights: `/admin/reports`,
`/admin/utilization`. Communication/account: `/admin/notifications`, `/admin/announcements`,
`/admin/audit-logs`, `/admin/settings`, `/admin/profile`.

IA observations:
- Scheduling has **three overlapping entry points** (`schedule-manager`, `schedule-manager/create`,
  `ai-scheduling`) and two "AI" URLs whose titles do not say AI (`ai-scheduling` = deterministic
  generation; `ai-conflict-detection` = deterministic validator). For a project whose title claims
  AI-powered scheduling this is both confusing and a defense risk (see §5).
- Academic Setup has 11 sibling routes in one flat group with no visible order or dependency.
- `/admin/calendar` is named "calendar" but is the published-timetable surface.

---

## 2. Interactive control and hidden-control inventory

### 2.1 Every `<details>/<summary>` disclosure (46 occurrences) — verdict

`summary` gets the global focus ring (`styles.css:115`) but **no shared disclosure affordance**: only
the sidebar group (`AppShell.tsx:260-262`) renders a chevron. Elsewhere it is the browser's default
triangle or nothing (several stylesheets set custom `summary` layout), so many read as plain bold text.

| Location | Summary text | Problem | Verdict |
| --- | --- | --- | --- |
| `StudentSchedule.tsx:126-175` | Schedule options | Hides Academic period; **duplicates** Day/Week/Month segmented control (`:76-85`) with a "Calendar view" `<select>` (`:141-150`). Export `.ics` (`:117-124`) only renders after load with data, so during the false-empty window (§3) it is absent and users look for it inside the disclosure. | Remove "Calendar view" select; move period to a labelled inline select only when >1 period; Export always rendered (disabled with reason until data ready) |
| `StudentSchedule.tsx:153` | Preview tools (nested in above) | Nested disclosure inside disclosure | Keep only in sample/preview builds; un-nest |
| `StudentHome.tsx:158`, `StudentRooms.tsx:375` | Sample options / Preview tools | Sample-only | Keep, sample/preview only |
| `StudentHome.tsx:192`, `RoleScheduleWorkspace.tsx:366` | Request details / Technical details | Raw error text behind disclosure — acceptable | Keep, restyle via `<AlertBanner details>` |
| `StudentRooms.tsx:203` | Other dates in your schedule | OK | Keep, add chevron |
| `RoleScheduleWorkspace.tsx:196-197` | **Change context** | Teacher/Admin period/context selector hidden behind a vague label | Replace with visible labelled period select in `CommandBar` |
| `RoleScheduleWorkspace.tsx:256` | Data source details | Provenance — fine as `MetaDetails` | Keep |
| `TeacherDashboard.tsx:92` | Recent decisions | OK | Keep |
| `TeacherRequestOverview.tsx:24,39` | "Recent **demonstration** decisions", "About these request records" | Demo copy may surface in an institutional view | Gate to preview mode; verify in F2 |
| `AppShell.tsx:252-266` | Sidebar groups | `key={group.title + location.pathname}` (`:257`) remounts every group on each navigation, discarding a group the user opened manually | Key by title only; keep `open` controlled by active route |
| `AppShell.tsx:467-479` | Mobile page menu | OK | Keep |
| `RoomFilters.tsx:60` | Filters (n) | OK with count | Keep, add chevron |
| `AcademicCalendarEditor.tsx:83`, `AcademicPeriodSetup.tsx:161` | Academic year/semester calendar; Calendar setup | **Stage 0 prerequisite hidden in a collapsible** | Promote to Stage 0 page (§4) |
| `AcademicFixtureImport.tsx:71,78` | Sample Academic Scenario / Customize | Sample-only, nested | Sandbox only |
| `AcademicRecordEditor.tsx:88,108,249,256,257,264,281,293,322` | 9 editor sub-sections incl. "Classroom requirements", "Workload and unavailable times", "Solver, fixed assignments and enrollment conflicts" | Required scheduling inputs (room type, capacity, faculty unavailability) are hidden by default; validation errors inside a closed `<details>` are invisible | Auto-open any section containing an invalid field; show "n required" badge on summary |
| `AcademicGenerationPage.tsx:186,204,399` | Affected records…, readiness notes, **Advanced setup and data** | Readiness detail hidden; acceptable if the gate (§4 Stage 5) is visible | Keep with counts |
| `AdminSchedulingHome.tsx:364,386` | Show n more blockers / n data notes | OK | Keep |
| `AnnouncementsPage.tsx:158` | Create announcement | **Primary action hidden in disclosure** | Make a button opening the composer |
| `ConflictCenterPage.tsx:141` | Browse the saved timetable | OK | Keep |
| `IssueTriagePanel.tsx:154`, `PublicationPanel.tsx:315` | Status history; Publication history and audit | OK | Keep |
| `PublicationPanel.tsx:35` | **Review publication** | The publish workflow itself is collapsed | Promote to Stage 6 page section, always expanded when a valid draft exists |
| `PublishedRoomAvailability.tsx:54` | Check published room occupancy | Tool hidden | Keep as secondary |
| `OccurrenceExceptionEditor.tsx:39` | Holidays and occurrence changes | Stage 0/7 data hidden | Keep, show count |
| `PolishSummary.tsx:69` | Section-days still outside preferences | OK | Keep |
| `SchedulingDraftPages.tsx:227` | Browse another draft collection | OK | Keep |
| `SchedulingTimetable.tsx:76` | Filter timetable · Program, section… | Filters should be the CommandBar, not a disclosure | Replace with `CommandBar` |
| `SchedulingTimetable.tsx:137` | Weekly instructional coverage | OK | Keep |
| `WeeklySchedulingPage.tsx:214,319` | Inspect/edit complete input batch; Run provenance | Sandbox/engineering | Keep, sandbox only |
| `RegistrationScannerPage.tsx:520` | View raw scan details | OK | Keep |
| `AccountAdministrationPanel.tsx:249` | Revoke university membership | Destructive action behind disclosure — acceptable | Keep with confirm |
| `AccountOnboardingPanel.tsx:478` | Have a Teacher invitation? | OK | Keep |
| `DevelopmentRolePreviewPage.tsx:84`, `MetaDetails.tsx:15` | About preview / meta | OK | Keep |

### 2.2 Other control defects
- **Duplicate controls:** Student My Schedule view switch (above). Teacher schedule has a week
  matrix plus an "export range" select (E3) — keep but label as "Export range".
- **Icon-only buttons:** previous/next (`StudentSchedule.tsx:88-110`) have `aria-label`; AppShell
  settings/sign-out/menu have labels (`AppShell.tsx:324-343`). No unlabeled icon button found in the
  sweep; verify in F1 with an automated `button:not([aria-label]):empty`-style test.
- **44px coarse-pointer targets:** coarse rules exist in `tokens.css:68`, `styles.css:292`,
  `week-grid.css:173`, `up-next-hero.css:79`, `alerts-feed.css:55`, `academic-setup.css:138`. Not
  covered: `summary` elements (`.student-schedule-options summary` uses `--control-h`, fine if the
  token switches to 44px; others have no min-height), segmented buttons outside the week grid, OTP
  digit inputs, table row actions in `DataTable`. Never measured on a physical device (open).
- **Primary action hidden:** "Create announcement" and "Review publication" (above).

### 2.3 Teacher workspace audit (all 14 routes)
| Route | Findings |
| --- | --- |
| Dashboard | `UpNextHero` shortcuts good; request history in disclosure OK; per-mount fetch flicker (§3) |
| My Schedule / Calendar | Context hidden behind "Change context" (`RoleScheduleWorkspace.tsx:196`); duplicate `/teacher/calendar` route; skeleton on every remount |
| Room Availability / Find room | Two rooms routes with inconsistent naming ("Room Directory" at `find-room`); merge into one "Rooms" page with Availability/Directory tabs |
| Change requests list/new/detail | Load errors use `InlineError` (good, `ClassroomRequestsPage.tsx:338-344`) but **mutation errors and conflicts are bare `<p role="alert">` at the top of the page** (`:346`, `:545-546`), far from the submit button; success `notice` is a bare status `<p>` (`:347`) |
| Report issue | Bare `<p role="alert">` (`TeacherIssueReportPage.tsx:110`); 2 submit paths vs 2 busy guards — verify double-submit in F2 |
| Notifications / Announcements | `ConnectedUpdatesPage.tsx:67,115` bare alerts, no Retry button |
| Room detail, Profile, Settings | `AccountProfilePage.tsx:113` bare alert |

### 2.4 Student workspace audit
| Route | Findings |
| --- | --- |
| Home | **False "No schedule available yet"** on every mount (§3, `StudentHome.tsx:197-215`); week strip counts derive from empty `records` → shows 0 then real count |
| Schedule | Same false-empty (`StudentSchedule.tsx:257-266`; skeleton guard lacks `&& !w.data`); duplicate view control; Export absent until loaded |
| Calendar | Unlisted duplicate route — redirect to Schedule |
| Rooms / Find a Room / Room detail | OK structurally; `RoomSlotChecker.tsx:116` bare alert |
| Registration scanner | Styled `.registration-error` (good); camera permission UX not rendered (open) |
| Alerts / Announcements | `AlertsFeed` uses `Alert` (good) |
| Profile / Settings | Bare alert in profile |

---

## 3. Loading flicker and false empty states

### 3.1 Root causes (verified by reading the code; not yet reproduced in a test)
1. **No client cache is used at all.** `@tanstack/react-query` 5.x is installed and a
   `QueryClient` is mounted in `main.tsx:10-12`, but **no component calls `useQuery`**
   (only `useQueryClient` in `UniversitySessionProvider.tsx`). All reads are `useState` +
   `useEffect` (124 effects), so every route change unmounts the page, discards data and refetches.
2. **`periodUnlisted` forces a false empty on first render** (`lib/use-schedule-workspace.ts:259-268`).
   On mount `periods` is `[]`, so in institutional published mode `periodUnlisted` is `true`; the
   effect calls `setLoading(false)` and `setData(null)`. It runs after the periods effect that set
   `loading=true`, so the last write wins: `loading=false, data=null` → Student Home and My Schedule
   render **"No schedule available yet"** until `/periods` resolves, then the calendar fetch starts
   (loading true again → skeleton) and finally data. Sequence: *empty → skeleton → data*.
3. **Two serial round-trips** (periods, then calendar) per mount, each through Firebase
   `getIdToken` (`institutional-api.ts:66-69`).
4. **Transport timeout is shorter than a Render cold start.** `timeout ?? 10000`
   (`institutional-api.ts:56`) plus one retry after 1.5 s (`transient.ts`) caps a read at ~21.5 s,
   so a 30–60 s free-tier cold start surfaces as an error rather than a "waking" state.
5. **Per-route `Suspense` fallback** (`app-routes.tsx:24`) shows `ClassSyncPageLoader` on the first
   visit to each lazy chunk; no idle prefetch of the role's sibling routes.
6. Dashboard counts (Admin readiness, Teacher requests, AlertsFeed, room directory hook) each hold
   their own `useState(true)` loading flags (`AdminSchedulingHome.tsx:103-122`,
   `use-published-room-directory.ts:26`, `AlertsFeed.tsx:41`, `ConnectedUpdatesPage.tsx:42,93`).

### 3.2 Design — adopt the already-bundled TanStack Query (zero new dependency)
- Use `useQuery` with keys `['timetable','periods',role]`, `['timetable','calendar',role,period,identity,start,end]`,
  `['admin','readiness',period]`, `['teacher','requests']`, `['alerts',role]`, `['rooms','directory']`.
  `staleTime` 30 s (already the default), `gcTime` 10 min, `placeholderData: keepPreviousData` for
  date/week navigation, `refetchInterval` 30 s only on published timetable (replaces the manual
  `setInterval` at `use-schedule-workspace.ts:237-246`), `refetchOnReconnect`.
- Persist nothing sensitive: cache is in-memory only; cleared on sign-out via
  `queryClient.clear()` (`UniversitySessionProvider` already holds the client) — required so one
  user's timetable never renders for the next user on a shared device.
- **Derived view state machine** (pure function, unit-tested):

  | State | Condition | UI |
  | --- | --- | --- |
  | `idle` | query disabled (no period chosen / not signed in) | nothing or prompt |
  | `loading_initial` | `isPending && !data` | skeleton (never empty copy) |
  | `ready` | `data` with ≥1 occurrence | content |
  | `refreshing` | `data && isFetching` | content + subtle "Updating…" status |
  | `empty_confirmed` | fetch **settled successfully** and `status==='not-published'` or 0 occurrences, **and** periods query settled | "No schedule available yet" |
  | `waking` | fetch in flight > 4 s | "Starting the university service…" (cold start) |
  | `error` | settled error and no cached data | `AlertBanner` + Retry; with cached data → keep data + inline warning |

- `periodUnlisted` becomes "periods settled AND period not in list" — never true while periods pending.
- Prefetch the calendar query in parallel with periods when a remembered period exists
  (`readWorkspace(role)`), then validate when periods arrive.
- Reads: raise timeout to 20 s with a 2-attempt backoff (1.5 s, 5 s) for GET only; mutations unchanged.
- Route chunks: `requestIdleCallback` prefetch of the role's nav chunks after first paint.

**Bundle impact:** React Query already ships in `ui-vendor` (47,714 B) loaded by the entry; the
measured main entry is **87,712 B** (soft 98,000 / hard 101,376). `useQuery` observer code joins
`ui-vendor`, not the entry. The new hook lives in lazy chunks. Expected main-entry delta ≈ 0–1.5 KB
(only if `StudentHome` helpers are pulled into the entry — verify with the budget script).

---

## 4. Administrator guided scheduling lifecycle

Principle: one `/admin/setup` hub with a **stage rail** (8 stages, each Done / Needs attention /
Locked with counts), each stage linking to existing pages — not a rewrite of the editors. The rail
state comes from the existing readiness endpoint plus counts already returned by Academic.

| Stage | Route(s) (existing → proposed) | Done when | Gate / jump |
| --- | --- | --- | --- |
| 0 Academic Year & Term | `AcademicPeriodSetup`, `AcademicCalendarEditor` (now inside `<details>`) → `/admin/setup/term` | Active period selected, calendar saved, effective dates set | All later stages Locked with "Choose a term first" |
| 1 Campus & Rooms | `/admin/buildings`, `/admin/rooms`, `/admin/academic/resources` | ≥1 schedulable room with type + capacity; excluded spaces listed separately | Readiness codes `room_*`, `noninstitutional_room`, `excluded_space_selected` jump here |
| 2 Academic Catalog | `/admin/programs` → `/admin/subjects` → `/admin/sections` → `/admin/teachers` | Counts > 0 and no catalog blockers; each list shows "needs: n programs" prerequisite chips | Subjects locked until a program exists, etc. |
| 3 Offerings & Enrollments | `/admin/offerings`, `/admin/students` | Every section has offerings with eligible teacher+rooms; roster activation count shown | `missing_faculty`, `missing_room_eligibility`, `section_without_offerings` |
| 4 Rules & Constraints | `/admin/scheduling-constraints`, `/admin/institutional-rules` | Operating windows + commuter rules saved | `missing_operating_hours`, `insufficient_*` |
| 5 Generate & AI review | `/admin/ai-scheduling` (rename title "Generate schedule") | Draft generated, validator PASS, AI diagnostic shown (§5) | **Readiness gate**: list blockers from Stages 1–4 with one-click links (`readiness-navigation.ts` already maps 60+ codes); Generate disabled with reason |
| 6 Review & Publish | draft detail + `PublicationPanel` (now collapsed) → expanded section | Effective-date validated, occurrence preview, independent validation, typed confirmation | 409 `academic_version_conflict` / `academic_input_changed` → explicit recovery card |
| 7 Live operations | `/admin/requests`, issue triage, restrictions, `/admin/announcements`, `/admin/reports`, `/admin/audit-logs` | n/a (ongoing) | Badges: pending requests, open issues, "inputs changed since publication" |

**`academic_input_changed` (post-publication).** `GenerationInput` includes `enrollments`
(`packages/api-contracts/classync_contracts/scheduling.py:267`) and `scheduling_input_hash` hashes
the whole input (`:438`). So activating students or changing enrollments after a draft makes the
hash differ and publication/re-publication fails with 409 (`services/scheduling/app/publication_rules.py:75-81`).
The frontend has no dedicated handling (only the raw message). Plan: Stage 7 shows a persistent
"Academic inputs changed after this draft" card with (a) what changed (counts by record type, from a
new read-only diff endpoint or the readiness snapshot), (b) "Regenerate from published as locked
baseline" (uses existing `locked_assignments`/`previous_assignments`), (c) "Keep current
publication" (no action). Whether enrollment changes *should* invalidate a draft is a product
decision (D4).

Copy reduction rules (all Admin pages): page header = eyebrow + title + one meta line + one primary
CTA; move provenance/revision/UUID text into `MetaDetails`; max one explanatory sentence under a
header; readiness and empty states state the next action, not policy.

---

## 5. AI-powered scheduling — audit and upgrade

### 5.1 Current state (`services/scheduling/app/advisor.py`, `main.py:306-455`)
- Two endpoints: `POST /drafts/{id}/advisor/conflict` and `/advisor/health`. Gemini model default
  `gemini-3.5-flash-lite` (`main.py:74`), 10 s timeout, 300 output tokens, 16 KB response cap,
  JSON-mode, temperature 0.2. Good: AI output is constrained to choosing among **pre-validated**
  `option_id`s; unknown ids are rejected; deterministic validation stays authoritative.
- **Hard cap:** drafts with >120 assignments skip AI entirely and return deterministic repair
  (`main.py:350-356`). CdM's ~247 offerings produce more than 120 assignments, so **the AI path never
  runs on the real defense dataset**.
- Candidate search is the first 24 `(window, start, teacher, room)` combinations in nested order
  (`main.py:362-410`) — biased to the earliest Monday slots, low diversity; each check runs full
  `validate_timetable` on all assignments.
- **API key sent as a URL query parameter** (`advisor.py:95`, `params={"key": ...}`) — keys in URLs
  can land in proxy/HTTP client logs. Use the `x-goog-api-key` header.
- All provider failures collapse to one message; reason only at `logger.info` with `extra`, which the
  default formatter does not print (§10.4), so failures are invisible in Render logs.
- UI (`SchedulingDraftPages.tsx:505-528`): a `<select>` listing every assignment (unusable at 247+),
  two buttons, bare `<p role="alert">`. No model name, no latency, no "AI vs deterministic" badge,
  so a defense audience cannot tell whether Gemini actually ran. "Apply" does a full page reload
  (`:498`, `window.location.assign`).
- `health` prompt is already a compact aggregate (7 integers) — the right pattern.

### 5.2 Target architecture (deterministic validation remains the authority)
1. **Full-draft Quality & Conflict Diagnostic** — server builds a fixed-size summary regardless of
   size: totals, hard/soft conflict counts by type, top-10 worst section-days (gaps, span), faculty
   load distribution (min/p50/p90/max), room utilization by type, unmet preferences by rule. ≤ ~2 KB
   prompt. Gemini returns ≤5 ranked observations each tied to a **diagnostic id** the server issued
   (reject anything else). Display: model, latency, token count, "Deterministic: PASS/FAIL" badge.
2. **Neighborhood-scoped Repair Advisor** — remove the 120 cap. For a target assignment, extract the
   neighborhood: same section, same teacher, same room, and assignments overlapping candidate slots.
   Generate candidates deterministically with diversity (spread across days and rooms, scored by gap
   and load), validate each against the **full** timetable (existing `validate_timetable`), cap at
   8 validated options; send only the neighborhood summary + options to Gemini. Wall-clock budget
   ≤ 2 s for candidate generation (measured by a 247-offering seed test), Gemini timeout 8 s,
   deterministic fallback unchanged.
3. **AI Assistant panel UX** — searchable target picker (by section/teacher/room, conflicts first),
   result cards show "Gemini rationale" vs "Deterministic option", the validated diff
   (`MoveSummary` already exists), and "Apply as validated revision" that navigates client-side.
   An "AI run log" `MetaDetails` shows model id, request time, latency and response hash — real
   evidence for defense without exposing prompts containing personal data.
4. **Privacy in prompts:** send ids/aggregates only, no teacher or student names (current prompts
   already comply; keep a unit test that asserts no name fields).
5. Tests: unit tests with a mocked Gemini transport (never live in CI); a 247+ assignment synthetic
   fixture proving the cap is gone and latency budget holds. A live Gemini smoke test is an
   owner-run, separately approved step (D6).

---

## 6. Auth, registration, verification email and Turnstile

### 6.1 Flow as implemented
Create account → client `createUserWithEmailAndPassword` (`auth/account-actions.ts:111`) → Gateway
`POST /send-verification-email` (`:112`) → background task generates a Firebase verification link
with Admin SDK, extracts `oobCode`, builds `${CLASSSYNC_WEB_URL}/auth/action?...`
(`services/gateway/app/onboarding.py:124-182`) → Notification service → Resend or Brevo
(`services/notification/app/main.py:162-221`). The **Firebase default verification email is not
used**; all mail goes through Resend/Brevo. Student record claim → `POST
/student-verification-challenges` (Turnstile + HMAC OTP, `onboarding.py:384-436`) → `verify-student`
→ password setup.

### 6.2 Why a user may not receive the verification email
1. **Silent failure by design:** the endpoint returns 202 `accepted` before delivery; link generation
   errors, missing `NOTIFICATION_SERVICE_TOKEN`, Notification 503 (Resend not configured, rejected,
   timeout) are only logged (`onboarding.py:142-148, 161-182`). The UI then says "Verification email
   requested. Check your inbox." (`AccountOnboardingPanel.tsx:333-336`) even when nothing was sent.
2. **Resend sandbox/domain limits:** with an unverified domain or the shared `onboarding@resend.dev`
   sender, Resend only delivers to the account owner's address — other recipients are rejected (logged
   as `resend_http_4xx`, invisible to the user). `RESEND_FROM_EMAIL` has no default and is not
   validated against a verified domain at startup.
3. **In-memory cooldown** (`email_cooldown_remaining`, `onboarding.py:185-200`) is per process: on
   Render restarts it resets; on multiple instances it is inconsistent (minor).
4. **Mistyped email has no recovery:** the verify screen offers only "I've verified — Continue" and
   "Resend" (`AccountOnboardingPanel.tsx:308-343`); no sign-out/use-another-email, no spam hint.
5. **Logs drop reason codes** (§10.4), so the operator cannot tell which of the above happened.

### 6.3 Why it lands in Spam (confirmed by owner: delivered to Gmail Spam)
Source-level causes: text part contains **no link** and says "Open the button in the HTML version"
(`email_templates.py:33`) — HTML/text mismatch is a spam signal; "click here" anchor text (`:30`);
long Firebase `oobCode` URL on a shared `*.vercel.app` domain whose reputation is shared; no
`reply_to`; no `List-Unsubscribe` (not required for transactional, but helps Gmail classification).
DNS-level causes (cannot be verified from the repo, owner to check in Resend/DNS): sender domain
SPF include, DKIM CNAMEs published and verified in Resend, a DMARC record (`p=none` to start)
aligned with the From domain, and a custom-domain From (not `resend.dev`). Gmail also requires
alignment for bulk senders; low-volume new domains need warm-up.

Fix plan (F3): text part with the full URL; neutral subject/anchor ("Verify email address");
`reply_to` support; optional `List-Unsubscribe`/`mailto` header; startup warning when the From domain
is `resend.dev`; a `docs/production/EMAIL_DELIVERABILITY.md` checklist for SPF/DKIM/DMARC and an
optional custom web domain for action links.

### 6.4 Turnstile (`auth/TurnstileWidget.tsx`)
- Good: `onToken` is held in a `useRef` (`:25-27`); script tag de-duplicated by selector (`:67-70`);
  `reset()` handle exists.
- Gaps: no **Retry** button on `error-callback` (status text only, `:62`); the error code (e.g.
  `300010`, a generic client-side challenge failure) is not captured; no `retry: 'auto'` /
  `refresh-expired: 'auto'` options; no load timeout (script blocked → "Loading…" forever); widget
  re-keyed (`turnstileRevision`) after **every** failed claim attempt (`AccountOnboardingPanel.tsx:196-197`),
  so a second click immediately fails "Complete the human verification check" — this compounds the
  observed double-click bug. Not a true singleton loader: concurrent first mounts can each inject a
  script before `load`.
- Backend enforcement: student-number sign-in, password recovery, OTP challenge/verify and Google
  sign-in verify Turnstile server-side. **Email/password sign-in** calls `/auth/verify-turnstile`
  then signs in directly with Firebase (`InstitutionalEntrance.tsx` ~`:400-404`), so Turnstile there
  is client-enforced only. **Create account** has no Turnstile (client SDK). Firebase-side abuse
  protection (App Check / email enumeration protection) is a hosted setting not visible here (D2).
- `vercel.json` has **no `headers` block**: the web app is served without CSP, HSTS,
  X-Frame-Options, Referrer-Policy or Permissions-Policy (only Gateway API responses get them,
  `gateway/app/main.py:204-212`). A CSP must allow `challenges.cloudflare.com` (script + frame) and
  Firebase auth domains.

---

## 7. Input focus vs error colour collision (P0)

Evidence: `--focus-ring: #991b2e` and `--focus-shadow: rgb(153 27 46 / 16%)` (`tokens.css:61-62`)
applied to every focused control (`styles.css:115-122`), wrapper inputs get a 3px crimson outline
(`styles.css:452-455`), entrance inputs set `border-color: var(--brand-crimson)` on focus
(`pages/institutional-entrance.css:169-170`). Error is `--status-danger #dc2626` /
`--danger = #b91c1c` (`tokens.css:46-47`, `theme.css:32`). Crimson and red are perceptually the same
"error" hue, so a focused valid field looks invalid.

Token plan (F1, CSS only):
```css
--focus-ring: #1e40af;               /* cobalt, 8.7:1 on #fff, ≥3:1 non-text */
--focus-shadow: 0 0 0 3px rgb(30 64 175 / 18%);
--field-border-focus: #1e40af;
--field-border-invalid: #dc2626;     /* only with [aria-invalid="true"] */
--field-ring-invalid: 0 0 0 3px rgb(220 38 38 / 16%);
```
Rules: `:focus-visible` never uses crimson/red; `[aria-invalid="true"]` keeps the red border even
when focused (red ring replaces blue); `aria-invalid` is set only after submit or blur-with-value
failure and is cleared on the next valid change (already the pattern at
`AccountOnboardingPanel.tsx:377-382`). Brand crimson stays for primary buttons and active nav only.
Owner approval needed because E1 recorded the crimson focus ring as an approved choice (D1).

---

## 8. System-wide error handling (P0)

### 8.1 Findings
- **Observed bug root cause:** onboarding renders *all* messages — success, info and server errors
  such as "No matching active student record was found…" (`onboarding.py:403-408`) — in one unstyled
  `<p role="status">` above the form (`AccountOnboardingPanel.tsx:292-299`), not next to "Send
  verification code" (`:388-392`), with `role="status"` (polite) for errors. Turnstile is reset after
  the failure, so the second click fails differently.
- **19 bare `<p role="alert">` renders plus 9 colour-only ones** (28 total) (list from the sweep):
  `RoomSlotChecker.tsx:116`, `AcademicCalendarEditor.tsx:153`, `AcademicFixtureImport.tsx:200`,
  `AccountProfilePage.tsx:113`, `AnnouncementsPage.tsx:154`, `ClassroomRequestsPage.tsx:346,545,546`,
  `ConnectedUpdatesPage.tsx:67,115`, `CurriculumSelection.tsx:50`, `IssueTriagePanel.tsx:112`,
  `PublicationPanel.tsx:290`, `ScheduledRooms.tsx:21`, `SchedulingDraftPages.tsx:129,518,624`,
  `TeacherIssueReportPage.tsx:110`, `TimetableValidation.tsx:47`, plus colour-only classes
  `.academic-field-error` (`AcademicRecordEditor.tsx:110,331`, `LockedAssignmentsEditor.tsx:210`,
  `SchedulingRulesPage.tsx:174`), `.scheduler-error` (`AcademicStudentRosterPage.tsx:263`,
  `BuildingsPage.tsx:330`, `PeriodLifecycleControls.tsx:74,91`, `RosterImportDialog.tsx:106`).
  Status messages as bare `<p role="status">`: `AccountAdministrationPanel.tsx:88`,
  `PublishedRoomAvailability.tsx:84`.
- Good existing patterns: `Alert`/`InlineError` (20 files), `.connected-entrance__alert`
  (`InstitutionalEntrance.tsx:625-626`), `Button loading` prop, `institutionalRequest` plain-language
  network/timeout copy and "No change was confirmed" for mutations.
- Missing: no status-specific copy for 429 (with Retry-After), 409 stale revision, 401 expired
  session (re-sign-in action), offline (`navigator.onLine`), Turnstile failure; errors never
  scrolled/focused into view on mobile.

### 8.2 Single pattern (lazy, ≤ ~1.5 KB, lives with existing `components/ui`)
- `<AlertBanner tone title message actions? details? focusOnMount?>` — bordered, icon, `role="alert"`
  for danger (assertive) / `role="status"` otherwise; when `focusOnMount`, `tabIndex=-1` + focus +
  `scrollIntoView({block:'nearest'})`. Placed **immediately above the submit button** of the form
  that produced it.
- `<FieldError id>` — icon + text under the field, wired via `aria-describedby` + `aria-invalid`.
- `describeFailure(error)` → `{title, message, action}` mapping: offline, timeout/cold start
  ("The service is starting; this can take up to a minute" + Retry), 401 (Sign in again), 403,
  404, 409 (`academic_version_conflict`/`academic_input_changed`/stale revision → "Reload latest"),
  422 (field mapping), 429 (countdown), 5xx, Turnstile.
- Buttons: every mutation uses `loading` + `disabled` while in flight (already common); a lint-style
  test asserts no `<p role="alert">` remains outside the primitives.

---

## 9. Verification & onboarding recovery UX (P1)
On the verify-email step (`AccountOnboardingPanel.tsx:308-343`) add, beside the address:
"Not in your inbox? Check **Spam/Junk** and search for ‘ClassSync’." Resend success → a success
`AlertBanner` with the time sent and the cooldown. Escape hatch: "Wrong email? **Sign out and use
another email**" (calls existing `session.signOut()`, returns to `/auth/signup` with the email field
empty). Editing the email in place (Firebase `verifyBeforeUpdateEmail`) is optional and needs a
decision (D3). Because the Gateway cannot confirm delivery synchronously, copy must say
"We asked our mail service to send…" unless F3 makes delivery synchronous (D3).

---

## 10. CdM 6-subject compliance audit

### 10.1 PWA — **FAIL (partial)**
| Requirement | State | Evidence |
| --- | --- | --- |
| `manifest.webmanifest` linked | Present | `apps/web/public/manifest.webmanifest`, `index.html` `<link rel="manifest">` |
| Icons 192/512 | Present, `purpose: any` only; **no maskable icon** | manifest `icons` |
| `theme_color` | **Stale Soft Rouge `#872E49`** vs current `#991B2E` | manifest `:7` |
| `id`, `scope`, `description`, screenshots | Missing (installability prompts on Chrome desktop/Android need richer manifest for the install UI) | manifest |
| Service worker registration | **Missing** — no `serviceWorker.register`, no SW file | sweep of `src`, `vite.config.ts` |
| Offline fallback | **Missing** | — |
| Installability | UNVERIFIED (never tested in Lighthouse/DevTools) | — |
Plan (F4): hand-written `public/sw.js` (no Workbox dependency) caching the app shell and hashed
assets (cache-first), navigation network-first with `/offline.html` fallback, **never caching
`/api/v1/*`** (authorised data must not persist on shared devices), versioned by release SHA, with
registration in a lazy idle callback (~0.4 KB in entry). Decision D5.

### 10.2 FastAPI & OpenAPI — PARTIAL
- FastAPI apps: gateway, academic, scheduling, notification, each with title/version; Gateway adds a
  custom OpenAPI with `FirebaseBearer` scheme (`gateway/app/openapi.py`). `/docs` uses the FastAPI
  default (enabled) — reachable on the Render origin; **not** through Vercel (only `/api/v1/*` is
  rewritten). Whether to expose `/docs` in production is decision D7.
- CRUD coverage: 149 route decorators (academic 25; gateway 28 main + 18 onboarding + 8 coursework + 6 registration + 4 announcements; scheduling 27 main + 18
  publication+7 requests+3 issues, notification 5). Structured error envelope
  `{error:{code,message,requestId}}` via Gateway handlers (`main.py:216,252`, 500 handler `:195-202`),
  and `test_public_error_envelopes.py` exists.
- Postman: `docs/api/ClassSync.postman_collection.json` (68 named items) + environment.
- UNVERIFIED in F0: local startup, `/docs` render, Postman run.

### 10.3 Database & persistence — PARTIAL (strong locally)
- PostgreSQL via Alembic `0001`–`0030` in `packages/persistence/classync_persistence/migrations`;
  forced RLS appears across migrations (≥30 revision files reference RLS); room-occupancy projection,
  audit triggers, facility issues etc. Disposable-PostgreSQL runtime tests exist (STATUS/TRACEABILITY).
- Architecture is **Neon PostgreSQL + Firebase Auth, not Firestore** (Firestore only optional per
  `AGENTS.md`; `docs/production/firestore-authority.md`). Whether the ADBMS rubric *requires* a
  Firebase database product is unverified — the rubric is not in the repo (D8).
- Missing deliverables: generated **ERD** and **Data Dictionary** (tables, columns, types,
  constraints, RLS policies, indexes) — plan: a local script that introspects a disposable
  migrated PostgreSQL and emits Markdown + Mermaid ERD (no Neon contact).

### 10.4 Security & secrets — PARTIAL
- `.env*.example` files contain placeholders only (`.env.example`, `.env.gateway.example`,
  `.env.notification.example`, etc.); no real secrets observed in the lines read. A full secret scan
  (e.g. `gitleaks`) was not run (open).
- Server-side RBAC: `request_principal`/membership checks per service; Turnstile server checks;
  rate limits (`limit_email_trigger`, `limit_student_login`); test suites `test_request_authorization.py`,
  `test_authorization_lifecycle.py`, `test_token_verification.py`, `test_turnstile.py`, RLS runtime tests.
- **Logging:** services log with `extra={...}` but no formatter/`dictConfig` was found; Python's
  default formatter omits `extra`, so reason codes (`failure_type`, `reason_code`) never appear in
  Render logs. Plan: a small JSON formatter with an allow-list of fields and redaction (F3).
- Gemini key in URL query (§5.1). Missing web security headers on Vercel (§6.4).

### 10.5 Documentation & evidence pack plan (no fabricated scores)
| Deliverable | Source in repo | Gap |
| --- | --- | --- |
| Ch.1 Introduction/objectives | `README.md`, `docs/architecture.md` | Needs title-aligned AI scope statement |
| Ch.2 Related systems/literature | — | Owner-authored |
| Ch.3 Methodology / design | `docs/architecture.md`, `docs/hci/*`, ROADMAP | Consolidate |
| Ch.4 Results / features | TRACEABILITY, screenshots (to capture) | Screenshot set per role |
| Ch.5 Testing | 90 web + 98 Python test files, CI, QUALITY_GATES | Fresh counts at freeze |
| Ch.6 Conclusion | — | Owner-authored |
| App A RTM | `docs/autonomy/TRACEABILITY.md` | Reformat to requirement × subject |
| App B ERD / C Data Dictionary | migrations | Generate (10.3) |
| App D API docs | OpenAPI + `docs/api/README.md` | Export static `openapi.json` |
| App E Postman evidence | collection + env | Run log against local stack, screenshots |
| App F Security evidence | `docs/security.md`, `docs/audit/SECURITY_AUDIT.md`, tests | Add header/CSP evidence, audit outputs |
| App G HCI evaluation plan | `docs/hci/*` | **Plan + instrument only** (SUS/task script); scores only after a real session |
| App H User manual | — | Per-role guide from §4 lifecycle |
| App I Deployment guide | `docs/defense/RUNBOOK.md`, `docs/production/*`, `render.yaml` | Consolidate |

Subject mapping (to be reconciled with actual rubrics): Information Management → ERD/dictionary,
data integrity, reports; Information Assurance & Security → RBAC/RLS, Turnstile, OTP, headers,
secrets, logging; HCI → §2/§7/§8 fixes, WCAG checks, evaluation plan; Integrative Programming &
Technologies 2 → FastAPI services, Gateway proxying, Firebase/Resend/Gemini/Turnstile integrations,
OpenAPI/Postman; ADBMS → PostgreSQL constraints, RLS, migrations, transactions, projection view;
Application Development → React PWA, three role workflows, tests/CI.

---

## 11. Defect register

| ID | Pri | Area | Defect | Location |
| --- | --- | --- | --- | --- |
| F-01 | P0 | Loading | False "No schedule available yet" on every mount (`periodUnlisted` while periods pending) | `lib/use-schedule-workspace.ts:259-268`; `StudentHome.tsx:205-215`; `StudentSchedule.tsx:261-266` |
| F-02 | P0 | Loading | No client cache; all reads refetch and reset on route change despite mounted QueryClient | `main.tsx:10-12`; 124 `useEffect`s |
| F-03 | P0 | Auth/HCI | Claim errors shown as unstyled polite status far above submit; Turnstile reset causes second-click failure | `AccountOnboardingPanel.tsx:292-299, 196-197, 388-392` |
| F-04 | P0 | HCI | Focus ring crimson = reads as error | `tokens.css:61-62`; `styles.css:115-122,452-455`; `institutional-entrance.css:169-170` |
| F-05 | P0 | HCI | 28 bare/colour-only error renders; mutation errors far from submit | §8.1 list |
| F-06 | P0 | AI | AI never runs on CdM-scale drafts (>120 cap) | `scheduling/app/main.py:350-356` |
| F-07 | P1 | Email | Verification email failures silent; UI claims success | `gateway/app/onboarding.py:142-182, 312-327`; `AccountOnboardingPanel.tsx:333-336` |
| F-08 | P1 | Email | Spam signals in template (no link in text part, "click here") | `notification/app/email_templates.py:30,33` |
| F-09 | P1 | Onboarding | No spam hint, no wrong-email escape, no resend confirmation banner | `AccountOnboardingPanel.tsx:308-343` |
| F-10 | P1 | Reliability | 10 s read timeout < Render cold start; no waking state on data reads | `institutional-api.ts:56`; `transient.ts` |
| F-11 | P1 | Security | No CSP/HSTS/XFO on web app | `vercel.json` |
| F-12 | P1 | Security | Gemini key in URL query string | `scheduling/app/advisor.py:95` |
| F-13 | P1 | Ops | Log `extra` reason codes dropped by default formatter | services `logger.*(extra=...)` |
| F-14 | P1 | PWA | No service worker / offline fallback; stale theme colour; no maskable icon | `public/manifest.webmanifest` |
| F-15 | P1 | Auth | Turnstile: no Retry, no error code, no load timeout, not a true singleton | `auth/TurnstileWidget.tsx:56-86` |
| F-16 | P1 | Admin | Publication workflow and term setup hidden in `<details>`; 3 overlapping scheduling entries | `PublicationPanel.tsx:35`; `AcademicPeriodSetup.tsx:161`; route-config |
| F-17 | P1 | Admin | No UI handling of `academic_input_changed` (enrollments in input hash) | `publication_rules.py:75-81`; `scheduling.py:267,438` |
| F-18 | P1 | AI UX | Assignment `<select>` of all assignments; no proof-of-AI metadata; full reload on apply | `SchedulingDraftPages.tsx:498,505-528` |
| F-19 | P2 | Student | Duplicate view control; Export hidden until load | `StudentSchedule.tsx:76-85,117-124,141-150` |
| F-20 | P2 | Nav | Sidebar groups remount on each navigation | `AppShell.tsx:257` |
| F-21 | P2 | IA | Duplicate `/student/calendar`, `/teacher/calendar`; teacher `find-room` titled "Room Directory" | route-config `:98,219,240` |
| F-22 | P2 | Teacher | Context hidden behind "Change context" | `RoleScheduleWorkspace.tsx:196` |
| F-23 | P2 | Admin | "Create announcement" hidden in disclosure | `AnnouncementsPage.tsx:158` |
| F-24 | P2 | AI | Candidate search biased to earliest slots | `scheduling/app/main.py:362-410` |
| F-25 | P2 | Auth | Email sign-in Turnstile client-only; sign-up has none | `InstitutionalEntrance.tsx`; `account-actions.ts:109-113` |
| F-26 | P2 | Email | Email cooldown per-process memory | `onboarding.py:185-200` |
| F-27 | P2 | Teacher | "demonstration decisions" copy may surface in institutional mode | `TeacherRequestOverview.tsx:24` |
| F-28 | P2 | Perf | 115.8 KB global CSS loaded eagerly | `dist/assets/index-*.css`, `main.tsx` imports |

---

## 12. Phase F slices

| Slice | Scope | Defects | Main-entry impact (87,712 B now) |
| --- | --- | --- | --- |
| **F1 — Trust & feedback foundation** | Focus/error token split; `AlertBanner`/`FieldError`/`describeFailure`; onboarding claim error next to submit with focus/scroll, Turnstile not reset on non-Turnstile errors; verify-email spam hint, resend banner, "Sign out & use another email"; Turnstile Retry/error code/timeout/singleton; convert the 28 bare renders | F-03, F-04, F-05, F-09, F-15 | +0.3–1.0 KB (tokens are CSS; primitives lazy; onboarding is already a lazy/entrance path — verify) |
| **F2 — Data layer & workspace polish** | `useQuery` hooks + state machine; fix `periodUnlisted`; parallel prefetch; waking state + 20 s read timeout; clear cache on sign-out; idle route prefetch; Student/Teacher control cleanup (duplicate view select, Export always present, Change context → CommandBar, calendar route redirects, sidebar key) | F-01, F-02, F-10, F-19–F-22, F-27 | +0–1.5 KB (React Query already in `ui-vendor`) |
| **F3 — Admin lifecycle & AI** | `/admin/setup` stage rail 0–7, gating, promoted publication/term sections, `academic_input_changed` recovery card; AI diagnostic + neighborhood advisor (cap removed, header-based key, budgets, metadata), searchable picker, client-side apply; email deliverability (text link, template, startup checks, synchronous-or-honest copy), JSON log formatter | F-06, F-07, F-08, F-12, F-13, F-16–F-18, F-23, F-24, F-26 | ≈0 (all Admin pages lazy); backend changes have no bundle effect |
| **F4 — Compliance & evidence** | Vercel security headers + CSP; PWA SW/offline/manifest; ERD/data-dictionary generator; OpenAPI export; Postman run evidence; RTM by subject; HCI evaluation plan; user manual & deployment guide | F-11, F-14, F-28 (CSS split if needed), §10 | +0.3–0.5 KB (SW registration) |

Expected main entry after F1–F4: ~89–92 KB, inside the 98,000 B soft stop. Each slice re-runs
`npm run lint`, `typecheck`, `test:web`, `build`, `check_bundle_budget.mjs`, relevant `pytest`
suites and a rendered sweep at 360/390/768/1024/1440 px, and records evidence in STATUS.md.

Acceptance cases to write first (examples):
- F1: focusing a valid field never shows a red/crimson border (computed-style test); unmatched
  student number renders an `AlertBanner` adjacent to the submit button and moves focus to it; a
  second submit is possible without redoing Turnstile when the first failure was not a Turnstile failure.
- F2: with a delayed periods response, Student Home never renders "No schedule available yet"
  before both queries settle; navigating Home → Schedule → Home renders cached data synchronously;
  sign-out clears the cache.
- F3: a 247-offering synthetic draft returns AI-ranked options (mocked Gemini) within budget; a
  stale-input publish shows the recovery card; Generate is disabled with linked blockers.
- F4: production headers present in `vercel.json` test; SW never caches `/api/v1/*`; offline
  navigation shows `/offline.html`.

---

## 13. Decisions required before F1 code

| ID | Decision | Recommendation |
| --- | --- | --- |
| D1 | Replace the E1-approved crimson focus ring with cobalt `#1E40AF` (red only for `aria-invalid`) | Approve |
| D2 | Turnstile scope: keep client-only check on email sign-in/sign-up, or move email sign-in behind a Gateway endpoint / enable Firebase App Check (hosted setting, owner-applied) | Keep for F1; decide App Check separately |
| D3 | Verification email: keep async 202 with honest copy, or make send synchronous so the UI reports real delivery failure; allow in-place email change (`verifyBeforeUpdateEmail`) or only sign-out escape | Synchronous send for verify/resend (short timeout), sign-out escape only |
| D4 | Should roster/enrollment changes after a draft invalidate publication (current behaviour) or be excluded from the input hash for student-overlap-free changes | Keep invalidation; add recovery UX |
| D5 | PWA service worker scope: shell + offline page only, no API caching | Approve |
| D6 | Authorise an owner-run live Gemini smoke test after F3 (not run by the assistant) | Approve as owner step |
| D7 | Expose FastAPI `/docs` in production or only locally/staging (serve exported OpenAPI as evidence) | Local/staging only + exported JSON |
| D8 | Provide the CdM Technical Documentation Guide and the six rubrics so §10 can be reconciled; confirm whether a Firebase database product is mandatory | Required input |
| D9 | Approve the APPROVALS.md entry for Phase F (local code/tests/docs only, no commit/push/deploy/live services) and which slice to start | F1 first |

## 14. Open / unverified after F0
Not run in F0: any test, build, budget check, browser render, live email, Turnstile widget, Gemini,
Render cold start, Lighthouse PWA audit, secret scan, Postman run. DNS (SPF/DKIM/DMARC) and Resend
domain status cannot be determined from the repository. Screen-reader and physical-device checks
remain open from Phase E.

## 15. Corrections found while implementing F1 (29 November 2026)
- There were 31 bare or colour-only error renders, not 28: `EmailActionPage.tsx` (two) and
  `RegistrationScannerPage.tsx` (one) were missed.
- The F1 acceptance example "a second submit is possible without redoing Turnstile" is wrong. A token
  is consumed by server verification, so the widget must be renewed after any sent request; F1 now
  says so in the error message.
- D1–D9 are decided; see `APPROVALS.md`, 29 November 2026.
