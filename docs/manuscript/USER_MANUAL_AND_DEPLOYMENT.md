# User manual and installation guide

Appendix G (user manual) and Appendix H (installation and deployment). Written from the code on
the F4 working tree. Screen steps were not re-run against a live system for this document; walk
through each one while capturing Appendix A screenshots and correct anything that differs.

# Appendix G: User manual

## G.1 Everyone

**Open and install.** Open the ClassSync web address in a current browser. Chrome and Edge offer
**Install app** in the address bar or menu; on iPhone use **Share → Add to Home Screen**.
Installation has not been tested on devices yet: `[CAPTURE LIVE EVIDENCE]`.

**Offline.** Without a connection ClassSync shows "You are offline". Reconnect and choose **Try
again**. Schedules are not stored for offline viewing.

**Sign in.** Use your e-mail and password, **Continue with Google**, or (students) your student
number and portal password. **Forgot password?** sends a reset link.

**New accounts.** Create the account, then open the verification link sent by e-mail. Check
Spam or Junk. The verification screen can resend it, or sign out to use another address. A
verified account still has no university access until it is linked to a record.

**More than one role.** Choose the workspace you need; the server checks each request against
your current membership.

## G.2 Administrator: the 0 to 7 lifecycle

The **Dashboard** (`/admin/dashboard`) shows every stage as Done, Needs attention or Locked.
Choose the academic period at the top. "n required" marks records still missing information, and
each readiness blocker opens the record to fix.

| Stage | Title | What to do | Where |
| --- | --- | --- | --- |
| 0 | Academic year and term | Create the period and save its term calendar | Dashboard |
| 1 | Campus and rooms | Verify capacity, type and condition of schedulable rooms | Rooms and resources, Buildings, Room directory |
| 2 | Academic catalog | Complete programs, subjects, sections and faculty | Academic Setup |
| 3 | Offerings and enrollments | Add subject offerings and the student roster | Subject Offerings, Students |
| 4 | Rules and constraints | Save teaching windows and institutional rules | Scheduling Constraints, Institutional rules |
| 5 | Generate and AI review | When ready, **Generate schedule**, save the draft, review the AI advice | Schedule Generation, Saved Drafts |
| 6 | Review and publish | Check effective dates, review, then **Confirm publication** | Saved draft |
| 7 | Live operations | Room requests, issue reports, revisions, announcements, reports, audit logs | Linked from the stage |

**AI review.** Each result is labelled **AI-Analyzed** or **Deterministic Fallback**. A suggested
move shows before and after, and applying it saves a new draft. The independent validator, not
the AI, decides what is allowed. Nothing is published by applying a suggestion.

**Stale inputs.** If academic data changed after a draft was made, publication is blocked.
Choose the offered regenerate action, then review again.

**Students.** `/admin/students`: filter by year, section or status; add, edit, remove, change many
statuses, or import a CSV (preview first, then commit).

**Accounts.** Review student claims, create one-use faculty invitations and revoke access. These
actions require a sign-in within the last 10 minutes.

**Room requests.** The pending card checks conflicts. Add a note, then **Approve and publish
change** or **Decline request**. Only the Administrator who owns the published timetable can
approve a change to it.

**Facility issues.** In **Requests → Issue reports**, start work, add a room restriction if the
room must close, and resolve or dismiss with a note.

**Deleting records.** Academic Setup asks you to confirm. A record that others still reference
cannot be deleted: update or remove those first. Archived periods are read-only.

## G.3 Teacher

1. **Dashboard** shows the next class and quick actions.
2. **My Teaching Schedule** shows day, week or month. **Export .ics** downloads the visible range
   as a one-time copy; it does not update later.
3. **Rooms** lists rooms and shows occupancy for a chosen time.
4. **Request room change** from a published class: pick an available room and give a reason.
   Occupied rooms cannot be chosen. Follow it under **Classroom Change Requests**.
5. **Report Issue** sends a room or equipment problem; **Submit report** and follow its status.
6. **Notifications** and **Announcements** show decisions, class changes and notices. A decision
   may also arrive by e-mail.

## G.4 Student

1. First time: verify your student record (e-mailed code), or follow the registration-form
   scanner where your university uses it, then create your portal password.
2. **Home** shows the next class, with **Find room** and **Export .ics**.
3. **My Schedule** shows published classes by day, week or month.
4. **Rooms** shows your classrooms and the room directory; check availability for a time slot.
5. **Notifications** lists changed classes; **Announcements** lists notices for students.
6. **Profile** shows your account.

# Appendix H: Installation and deployment guide

## H.1 Prerequisites

| Tool | Version | Note |
| --- | --- | --- |
| Node.js | 22.x | npm workspaces |
| Python | 3.12 | CI and containers use 3.12 |
| PostgreSQL server binaries | 18 used locally | Needed by database tests and the dictionary generator |
| Firebase project | Authentication enabled | Only for real sign-in |

## H.2 Install

Run from the repository root in PowerShell.

```powershell
npm ci
```

```powershell
py -3.12 -m venv .venv
```

```powershell
.venv\Scripts\python.exe -m pip install pip==26.2.2 ruff pytest==9.0.3
```

The service requirement files use paths relative to their own folder:

```powershell
foreach ($service in "gateway","academic","scheduling","notification","persistence") { Push-Location "services\$service"; ..\..\.venv\Scripts\python.exe -m pip install -r requirements.txt; Pop-Location }
```

Copy `.env.example` to `.env` and `apps/web/.env.example` to `apps/web/.env.local`, then fill in
your own values. Never commit either file.

## H.3 Run locally

**One command** (local sandbox with synthetic data, web on `http://127.0.0.1:5173/`):

```powershell
npm run dev
```

**Gateway by itself** (Chapter 3.6.1):

```powershell
$env:CLASSSYNC_ENV = "development"
```

```powershell
.venv\Scripts\python.exe -m uvicorn services.gateway.app.main:app --reload
```

Then open `http://127.0.0.1:8000/docs`. The other services start the same way on their own ports:
`services.academic.app.main:app` (8001), `services.scheduling.app.main:app` (8002) and
`services.notification.app.main:app` (8003).

**About `uvicorn main:app --reload`.** The guide shows this form. In this repository each service
is a Python package with relative imports, so running it inside `services/gateway/app` fails with
`ImportError: attempted relative import with no known parent package` (observed in the F4
session). The module path above is the equivalent. Tell the instructor and show both.

Observed locally in the F4 session, Gateway only, no database or Firebase credentials:

```text
INFO:     Application startup complete.
INFO:     "GET /health HTTP/1.1" 200 OK
INFO:     "GET /docs HTTP/1.1" 200 OK
INFO:     "GET /api/v1/auth/me HTTP/1.1" 401 Unauthorized
```

`[CAPTURE LIVE EVIDENCE]` Start the command above in a terminal, capture the startup lines, then
capture `/docs` in the browser with the address bar visible.

## H.4 Checks

```powershell
npm run lint
```

```powershell
npm run typecheck
```

```powershell
npm run test:web
```

```powershell
npm run build
```

```powershell
node scripts/check_bundle_budget.mjs
```

```powershell
.venv\Scripts\python.exe -m pytest
```

Regenerate the evidence after changing a migration or a route:

```powershell
.venv\Scripts\python.exe scripts\generate_database_docs.py
```

```powershell
.venv\Scripts\python.exe scripts\export_openapi.py
```

## H.5 Cloud configuration

Order for a first deployment: Neon, Firebase, Render, Vercel. Each step is an owner action; none
was performed while writing this guide.

### Neon (PostgreSQL)

1. Create the project and take a branch or restore point before every migration.
2. Use a non-superuser, non-`BYPASSRLS` migration owner and a separate runtime role.
3. Apply Alembic migrations with `classync_persistence.schema.migrate`; follow
   `docs/defense/RUNBOOK.md` section 0a. Services never migrate at startup.
4. Connection URLs must use verified TLS (`*_DATABASE_TRANSPORT=verify-full`).
5. Table grants for the runtime role are not defined by the migrations. Academic record deletion
   needs `DELETE` on `classsync_academic.records`. Check it with this read-only query; it must
   return `true`:

```sql
SELECT has_table_privilege('classsync_app', 'classsync_academic.records', 'DELETE');
```

### Firebase Authentication

1. Enable the e-mail/password and Google providers.
2. Add the web application's domain to **Authorized domains**.
3. The web `VITE_FIREBASE_PROJECT_ID` and the backend `FIREBASE_PROJECT_ID` must name the same
   project.
4. Keep the service-account JSON only in the Render secret store.

### Render (API)

`render.yaml` builds `Dockerfile` as one container (`CLASSSYNC_SERVICE=all`): the Gateway is
public; Academic, Scheduling and Notification listen on loopback. Auto-deploy is off. Health check:
`/health`. Set every `sync: false` variable in the dashboard, including the database URLs, tenant,
Firebase credentials and mail keys. For OTP and Turnstile also set `TURNSTILE_SECRET_KEY`,
`OTP_HMAC_SECRET`, `NOTIFICATION_SERVICE_TOKEN` and `FIREBASE_WEB_API_KEY`, which `render.yaml`
does not list.

### Vercel (web)

1. `vercel.json` runs `npm ci` and `npm run build` and serves `apps/web/dist`.
2. It rewrites `/api/v1/*` to `https://classsync-o3u3.onrender.com`. If the API address changes,
   update the rewrite **and** `connect-src` in the Content-Security-Policy (a test checks they
   match).
3. Set `VITE_API_BASE_URL=/api/v1`, the `VITE_FIREBASE_*` values, `VITE_TURNSTILE_SITE_KEY` and,
   for the connected application, `CLASSSYNC_BUILD_TARGET=connected`.

### Security headers and what to check after deploying

`vercel.json` sends Content-Security-Policy, Strict-Transport-Security,
`X-Content-Type-Options`, `X-Frame-Options`, Referrer-Policy and Permissions-Policy. They have
not been verified on a deployment. Before relying on a release, with the browser console open:

1. Sign in with e-mail, with Google (popup, and the redirect fallback) and with a student number.
2. Complete a Turnstile check and a password reset.
3. Confirm there are no `Content-Security-Policy` violation messages.
4. Run `curl -I https://<your-web-address>/` and capture the headers.
5. In DevTools → Application, confirm the manifest, the service worker and that Cache Storage holds
   no `/api/` entry.

`scripts/hosting_plan.py` generates a separate `vercel.connected.json` for the older Cloud Run
profile with its own, smaller header set. Do not use it to replace `vercel.json` without copying
these headers.

`frame-src` allows `https://*.firebaseapp.com`. Narrow it to your exact Firebase auth domain once
confirmed. If you use a custom auth domain, add it, or Google sign-in will be blocked.

**Rollback.** Restore the previous Vercel deployment and Render image. A service worker updates
itself after open tabs close. Database downgrades are refused once dependent history exists;
restore the Neon branch instead.

## H.6 Logging

Each service writes one JSON object per line with an allow-list of fields; tokens, keys, e-mail
addresses and student numbers are redacted. These lines were produced by the real formatter with
synthetic input:

```json
{"level": "WARNING", "logger": "services.gateway.app.turnstile", "event": "turnstile_token_rejected", "reason_code": "turnstile_failed"}
{"level": "WARNING", "logger": "services.gateway.app.turnstile", "event": "verification_email_failed", "reason_code": "email_provider_error", "failure_type": "TimeoutError", "failure_message": "send to [redacted] with Bearer [redacted] failed for [redacted]"}
```

The hosted container starts Uvicorn with `--no-access-log`, so successful requests are not logged
by the application there. Show local access logs, or capture Render's request logs if the plan
provides them. `[CAPTURE LIVE EVIDENCE]`

# Appendix I: Repository and project files

Repository: <https://github.com/Kakashimoto14/ClassSync>

| Path | Contents |
| --- | --- |
| `apps/web` | React, TypeScript and Vite Progressive Web Application |
| `services/gateway`, `academic`, `scheduling`, `notification` | FastAPI services |
| `packages/api-contracts`, `persistence`, `shared-types` | Shared contracts and migrations |
| `scripts` | Seeding, provisioning, qualification and documentation generators |
| `docs` | Architecture, evidence and this manuscript pack |
| `README.md` | Project overview |
| `.env.example`, `.env.*.example`, `apps/web/.env.example` | Variable names with empty or placeholder values |
