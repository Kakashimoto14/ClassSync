# Workspace elevation (Pass H1): heuristic and UX-law traceability

Scope: shared tokens, typography, motion, confirmation, contact links and the pre-warm applied to
the Admin, Teacher and Student workspaces (2 December 2026, branch
`feature/workspace-ui-ux-elevation`, based on `main` after PR #2). This records what changed and
what was observed. It is not a usability study: no users were tested, and no SUS or satisfaction
result exists for these screens.

Evidence key: **T** automated test, **R** observed in a local rendered build, **D** design intent only.

## What changed

| Change | Where | Evidence |
| --- | --- | --- |
| Workspace palette moved onto the landing system: porcelain canvas `#FAF8F8`, white surfaces, warm hairline `#EBE0DE`, charcoal ink `#18181B`, Soft Rouge `#991B2E` unchanged | `tokens.css` | T (values, 4.5:1 contrast of all three inks on all three surfaces), R |
| Display face (Bricolage Grotesque) on workspace titles; mono (JetBrains Mono) with tabular figures on room and course codes, times and counts; Inter unchanged for body text | `workspace-elevation.css`, `Code` class on schedule components | T (rules), R |
| Focus rings stay cobalt; a test scans every stylesheet and fails if a focus rule uses the brand red | `phase-h1-styles.test.ts` | T |
| Native `window.confirm` replaced by one in-page dialog that states the consequence, offers Cancel first, closes on Escape, returns focus, and uses the danger button only for deletes (5 call sites) | `ConfirmDialog.tsx`, Academic records, Student roster, Buildings | T (not rendered; see limits) |
| Email shown as a safe `mailto:` link with one-click Copy and an announced "copied" message; values that are not one plain address are never linked | `CopyValue.tsx`, Account profile, Student roster (link only) | T |
| One shared "Pause motion" choice, remembered, applied to every screen; also set from Account settings | `motion-preference.ts`, `main.tsx`, `workspace-elevation.css` | T |
| Route and menu reveals of 150–220 ms, opacity and transform only, never fully transparent, off under reduced motion and Pause motion | `workspace-elevation.css`, `tokens.css` | T (rules) |
| Skeleton shimmer as a transformed overlay on an unchanged box (no layout shift) | `workspace-elevation.css` | T (rule), D (no CLS measurement) |
| Sidebar group labels and the top-bar search raised to the 36 px pointer floor (44 px on touch by token) | `workspace-elevation.css` | R (found at 28 px and 34 px, 0 under 36 px after) |
| Query cache keeps tabs for 15 minutes so a revisit paints at once and refreshes behind | `main.tsx` | D (not timed) |
| `GET /api/v1/health/ping`: unauthenticated, constant `{"status":"ok"}`, no database connection | `services/gateway/app/main.py` | T (any engine use fails the test) |
| One silent, once-per-session wake-up from the overview and sign-in; replaces an unthrottled health probe | `lib/prewarm.ts` | T |

## Nielsen heuristics

| Heuristic | Applied by | Evidence |
| --- | --- | --- |
| H1 Visibility of status | Copy confirms instantly in a live region; skeleton shimmer shows loading in place | T |
| H2 Real-world language | Confirmations name the record and the consequence ("This cannot be undone") | T |
| H3 User control and freedom | Cancel and Escape on every confirmation, "Keep restriction"; Pause motion | T |
| H4 Consistency and standards | One palette and type system with the landing page; one confirmation pattern instead of browser dialogs | T, R |
| H5 Error prevention | Impact stated before the action; a second action started while the dialog is open is ignored; mail links reject anything that could add fields | T |
| H6 Recognition over recall | Codes and times in a distinct tabular face so rooms and slots are recognised at a glance | R |
| H7 Flexibility and efficiency | Pre-warm before sign-in; longer cache for revisits; tab prefetch from Pass G3 (unchanged) | T (pre-warm) |
| H8 Aesthetic and minimalist design | Warm hairlines and shadows replace cool grey; one solid action per screen (from G1–G3, unchanged) | R |
| H9 Recognise and recover from errors | Existing screens give plain language and a Retry button; observed unchanged in the sandbox build | R |
| H10 Help and documentation | Not changed in this pass | n/a |

## UX laws

| Law | Applied by | Evidence |
| --- | --- | --- |
| Fitts | 36 px floor on sidebar labels and search (44 px on touch); Copy is 44 px on touch | R (36 px), D (44 px not rendered) |
| Hick | Not reduced in this pass: no workflow was restructured | n/a |
| Jakob | A standard modal dialog with Cancel and Confirm instead of an unstyled browser box; `mailto:` links | T |
| Miller | Not changed in this pass | n/a |
| Doherty | Pre-warm, 15-minute cache, layout-matched shimmer. Timing was not measured | D |
| Tesler | Not changed in this pass | n/a |
| Aesthetic-Usability | Shared palette, display face and elevation across all three roles | R |
| Peak-End | "Copied" confirmation; calm in-page confirmations | T |
| Von Restorff | Danger styling only on destructive confirmations; red reserved for errors and deletes | T |
| Serial Position | In the dialog the safe choice comes first and the confirming action last | T |

## Rendered checks (observed only)

Method: local development server in read-only presentation mode (synthetic sample data) and in
sandbox mode (no API), driven in the built-in browser; same-origin frames at 1440, 768, 390 and
360 px; each screen measured for page overflow, elements past the viewport edge, clipped text and
interactive elements under 36 px.

- **Populated, presentation mode:** Student (Home, Schedule, Rooms, Find a Room), Teacher
  (Dashboard, Schedule, Change requests, Find a Room), Administrator (Dashboard, Schedule
  Generation, Conflicts, Academic Setup, Rooms, Room Availability, Reports, Utilization), at all
  four widths: 64 loads, **0 page-level horizontal overflow, 0 clipped visible text, 0 targets
  under 36 px** after the search fix.
- **Week grid at 768 px:** the table is 800 px wide and scrolls inside its own bordered region
  (Saturday and Sunday need a sideways scroll). Left as designed; the grid is a keyboard-navigable
  `role="grid"`.
- **Sandbox, no API:** Administrator (7 screens) and Teacher and Student (4 each) at the same
  widths showed their error states with a Retry action and no overflow.
- Screenshots were taken of the Administrator dashboard (1440), Find a Room (1440) and Student
  Home (390).

## Limits to state in the manuscript

- **Not rendered in this pass:** the landing page and sign-in (unchanged apart from the pre-warm
  call), the new confirmation dialog, the Copy control, the Account settings Pause motion switch,
  dark mode, 200% zoom, and populated connected views (Conflict Center results, Setup stages) that
  need a live API. The sample-data views above are not the connected screens.
- **44 px touch targets** come from the existing `pointer: coarse` token; the frame sweep cannot
  emulate a coarse pointer, so 44 px was not measured.
- **Reduced motion and Pause motion** are verified by stylesheet tests, not by watching a browser
  with the setting on.
- **Not measured:** navigation time against the 400 ms target, layout shift, and render counts. No
  duplicate-fetch audit of every page was done.
- **Pre-warm:** tested against a mocked `fetch`; no live Render or Neon call was made, so the
  compute saving is expected, not observed. The route has no database code path, and the test fails
  if one is added.
- **Not done from the brief:** no click-count reduction in conflict resolution, change requests or
  room lookup; no per-page declutter beyond the shared tokens; no new dropdown or popover
  component (selects keep the Pass G1 treatment). Fonts are the landing's bundled faces; Plus
  Jakarta Sans was not added.
- Screen readers and physical devices were not used.

---

# Workspace redesign v2, Pass 1 (Administrator): structural primitives and screens

Scope: new shared workspace primitives and a structural rebuild of the Administrator screens
(2 December 2026, branch `feature/workspace-redesign-v2`, from `main` at the PR #3 merge `024f239`).
Teacher and Student workspaces are Pass 2 and are not changed here, except where they share a
component. This is not a usability study: no users were tested and no SUS or satisfaction result
exists.

Evidence key as above: **T** automated test, **R** observed in a local rendered harness, **D** design
intent only. The rendered harness used synthetic data and a stubbed API (details under "Limits").

## Primitives (all in `apps/web/src/components/workspace/`, loaded only with lazy pages)

| Primitive | What it does | Evidence |
| --- | --- | --- |
| `WorkspaceSelect` | Select-only combobox with a floating listbox: Arrow, Home, End, type-ahead, Enter, Space; Escape closes only the menu, so a drawer around it stays open; checkmark on the chosen option; fixed positioning that flips upward when there is no room | T (open, choose, keys, disabled-skip, type-ahead, Escape inside a drawer), R (opens inside the conflict and request flows without clipping) |
| `SlideOverDrawer` | Right-side panel (480 px, 640 px for editors, full width on phones), sticky footer with Cancel first and one solid action last; Escape, backdrop, close icon and Cancel all leave without changes | T (focus, four exits, footer order, read-only variant), R (1440, 1280, 768, 390) |
| `FilterChips` | One chip per active filter naming its value, each removable, "Clear all", a polite result count | T, R |
| `MetricStrip` | At most four figures in one hairline strip; linked figures are links; attention is a dot, not only colour | T (cap at four, links) |
| `StatusPill` | Dot plus text label; the dot is hidden from assistive technology | T |
| `useToast` | Polite status confirmation after a change, dismissible, clears itself | T (fake timers), R (after applying a conflict move) |
| `QuickJump` | Ctrl+K or "/" opens a palette over the pages the role may open; type to filter, arrows, Enter, Escape; marks the current page; says what to try when nothing matches | T (filter, keys, empty, current page, shortcut guards), R (opened with Ctrl+K at 1280) |
| `WorkspaceHeader`, `EmptyPanel`, `ErrorPanel` | One page header with the single solid action last; empty states that say what belongs there; errors with a fix sentence and a one-click Retry | T, R |
| Table treatment (`.ws-table`, and `.data-table` refinements) | Sticky uppercase column heads, tabular mono codes and times, hairline rows; rows become labelled cards under 768 px | T (stylesheet), R (the requests table was 620 px wide at 390 px because of a legacy `min-width`; fixed and re-measured at 0 overflow) |

## Shell

| Change | Evidence |
| --- | --- |
| Sidebar token 240 px to 256 px; collapses to a 64 px rail, choice remembered; labels stay in the accessibility tree, tooltips from `data-tip` on hover or focus | T (attribute, storage, labels), R (256 px at 1440, 64 px after collapsing; tooltips not seen) |
| Active item: 8% Soft Rouge wash plus the 3 px bar | T (token and rule) |
| Top bar 56 px; one search trigger replaces the Administrator menu and the Teacher and Student search box; icon-only 44 px on phones | T, R (56 px measured) |
| Hover and focus on a sidebar link now also fetch that page's code chunk (`lib/route-chunks.ts`), beside the existing data prefetch | D (no timing measured) |
| Main entry | 96,247 bytes (was 96,507; budget 98,000). The palette is a lazy chunk and the old search markup left the entry. |

## Administrator screens: before and after

| Screen | Before | After |
| --- | --- | --- |
| Dashboard (`/admin/dashboard`) | Institutional mode opened the guided Academic Setup page; the overview existed only in sandbox and preview | One overview in every mode: period select, Refresh and one solid action in the header; four-figure strip; 8/4 split with an Action queue (blockers, unvalidated draft, pending requests) opened in a drawer, and a side column with publication, setup journey and three links. Academic Setup keeps its stages at `/admin/academic` |
| Conflict Center | Pick a draft, press Validate, read a list, press AI, read prose | Validates on open; strip; filter bar (type select, search, chips, Clear all); conflicts table; Resolve opens a drawer with the classes involved, Find fixes per class, radio options with before and after, Apply; the new draft is re-checked in place and a verified banner and toast close the loop |
| Change Requests | A stack of full cards, each with its own note box and buttons | Status select with counts, search, chips, table; Review opens a drawer with the live conflict check, a required note, Approve (a confirmation states the impact first) and Decline (its own confirmation). `?review=<id>` opens it from the dashboard |
| Rooms | Card grid | Strip, building and search filters with chips, table with seats and classes this week, drawer with details and the classes in the room; the time checker stays above |
| Academic Setup records | Opening Add or Edit replaced the whole list with a long form | The list stays; the editor opens in a wide drawer with the save button in the footer; Institute, Program, Year, Section and Status are `WorkspaceSelect`s with chips and Clear all |
| Reports | Four tiles then up to eight stacked tables | Strip and period select in the header; tables grouped under Rooms, Faculty, Programs and sections |
| Saved drafts | List of cards | Table with status pills, tabular counts and a Retry panel |
| Published timetable filters | Native selects | Institute and Program use `WorkspaceSelect` with chips |

## Nielsen heuristics

| H | Applied by | Evidence |
| --- | --- | --- |
| H1 status | Skeletons kept; busy buttons; "Checking constraints…" on the check; toast and verified banner after a move | T, R |
| H2 real-world words | Conflict types read "Room overlap"; session identifiers replaced by subject, section, time and room; queue items are sentences | T (no identifiers in the conflict table) |
| H3 control | Escape, Cancel, backdrop and the icon exit every drawer; Clear all on every filter bar | T |
| H4 consistency | Same header, table, drawer and footer order on each rebuilt screen | R |
| H5 error prevention | Note required before Approve or Decline; Approve disabled while the live check reports a conflict; Approve and Decline open a confirmation that states the impact and puts the safe choice first; Apply disabled until a move is chosen | T |
| H6 recognition | Visible option lists, chips, classes and rooms inside rows, move before and after beside the conflict | T, R |
| H7 efficiency | Ctrl+K and "/" quick jump; link-intent chunk fetch | T (palette), D (fetch) |
| H8 minimalism | Duplicate readiness card, setup tiles and four-link footer removed from the dashboard | R |
| H9 recovery | Error panels with a fix sentence and Retry on the dashboard, conflicts, requests, reports and drafts; a failed advisor call retries in the drawer; an unconfirmed validation is never shown as clear | T |
| H10 help | Empty states say what belongs there and the next step; helper lines under the note field and in the drawers | T (text), D (wording not reviewed by users) |

## UX laws

| Law | Applied by | Evidence |
| --- | --- | --- |
| Fitts | Controls use `--control-h` (36 px pointer, 44 px coarse); footer links raised to the floor; primary actions sit in the header or the drawer footer | R (0 controls under 44 px at 390 px; 0 under 36 px at 768, 1280 and 1440, on the screens and drawers listed below), T (stylesheet floors) |
| Hick | Strips capped at four; progressive disclosure in drawers; Reports grouped into three views | T (cap), D (sidebar group sizes not audited or changed) |
| Jakob | 256 px collapsible sidebar, 56 px header with search and account on the right, right-side drawers | T, R |
| Miller | Reports and conflicts chunked into a strip, a filter bar and one table | D |
| Doherty | Opacity and transform only, 150 to 220 ms, off under reduced motion and Pause motion; chunk fetch on intent | T (stylesheet), D (no interaction timing) |
| Tesler | Conflict details, advisor suggestions and the apply step sit in one drawer | R |
| Aesthetic-usability | Flat white cards, one hairline, 12 px outer radius, mono tabular figures | T (stylesheet), R |
| Peak-end | After Apply: drawer closes, toast "Move applied", re-check, verified banner | R, T |
| Von Restorff | One solid action in each header and in each drawer footer; the Find fixes buttons are secondary | T (one `.button--primary` in the Conflict Center and in its drawer), R |
| Serial position | Sidebar order is the existing one (Dashboard, Schedule Generation, Conflicts first; account at the bottom); not reordered | D |

## Observed in the render harness (synthetic data, stubbed API, Pause motion on)

- 1440 px: dashboard (sidebar 256 px, top bar 56 px, 36 px nav items, one solid action, no overflow).
- 1280 px: Conflict Center, its resolve drawer and apply flow, Saved drafts with the rail collapsed,
  the Ctrl+K palette.
- 768 px: Rooms, Reports, dashboard with the blocker drawer.
- 390 px: dashboard, Conflict Center, Requests with its review drawer, Rooms, Reports, Saved drafts.

No page overflow, no control under its floor and no clipped menu on any of these.

## Limits to state in the manuscript

- **Harness, not production:** the temporary harness answered API calls from invented data and was
  removed after the check. Every figure shown was synthetic. The presentation build's frozen sample
  was not rendered, so "populated Presentation Mode" was not literally checked.
- **Not rendered:** the Academic Setup editor drawer and its filter bar, the published-timetable
  filters, the rail's hover tooltips, the Sandbox and Presentation overview, dark mode, 200% zoom.
- **Touch targets:** 44 px was measured at 390 px, where the harness reports a coarse pointer. At
  768 px it reported a fine pointer, so the 36 px floor applied.
- **Motion:** the checks ran with Pause motion on; reduced-motion behaviour is verified by
  stylesheet tests only.
- **Behaviour change to confirm:** `/admin/dashboard` now shows the overview in institutional mode;
  the guided stages moved to `/admin/academic` (three links updated). The queue's request items and
  the `?review=` link exist only in institutional mode.
- **Teacher and Student** screens that share `DataTable`, the shell search and the rail changed in
  appearance only; their own redesign is Pass 2.
- Screen readers and physical devices were not used. No click counts were timed.

---

# Workspace redesign v2, Pass 2: Teacher, Student and sidebar audit

Scope: Teacher and Student workspaces, the shared session drawer, the notifications feed and a
sidebar audit, on `feature/workspace-redesign-v2` after Pass 1 (`f9b2850`). The owner confirmed the
Pass 1 routing change (`/admin/dashboard` as the overview, guided stages under `/admin/academic`).
This is not a usability study. Evidence key as above: **T** automated test, **R** observed in a local
rendered harness (synthetic data, stubbed API, Pause motion on, removed afterwards), **D** intent only.

## Sidebar audit (all three roles)

| Finding | Evidence |
| --- | --- |
| Every group has five items or fewer today (largest: Administrator Scheduling with five, before the four primary links are lifted out; the sidebar shows fewer) | T (test per role) |
| The first four links are the frequent ones: Administrator Dashboard, Schedule Generation, Conflicts (Requests follows); Teacher Dashboard, My Schedule, Rooms, Change Requests; Student Home, Schedule, Rooms, Alerts | T |
| Account, profile and sign-out sit at the bottom of every role's sidebar | R |
| Collapsed 64 px rail: every link carries its own label as a tooltip on hover; "Rooms" tooltip read back from the rendered page and seen in a zoomed capture | R (one link inspected; keyboard-focus tooltip not checked) |
| No route or order was changed: the existing order already met the brief | T |

## What changed

| Area | Before | After |
| --- | --- | --- |
| Session details (every role) | Centred modal with three buttons | Slide-over drawer: time, room, section, instructor; one solid action (Teacher: Request room change, prefilled; others: Open Room Details); Report room issue and an instructor email with Copy when the feed supplies one |
| Teacher dashboard | Hero, remaining-today list, a requests link | Header, three-figure strip (classes today, teaching hours this week, pending requests), 8/4 grid: spotlight and timeline left, requests queue with an inspect drawer right |
| Teacher schedule | Week grid or agenda, no filters | Section and Room filters with chips and Clear all above the existing Week grid / Agenda switch (phones already open on the agenda) |
| Teacher requests | Stack of cards | Status select with counts, search, chips, table with status pills, read-only drawer with the Administrator's note |
| Teacher rooms | Card grid and building chips | The same directory as the Administrator: strip, building and search filters, table, drawer |
| Student home | Hero, day list, updates panel | A three-figure strip (classes today, next room, schedule updates) above the existing 8/4 layout |
| Student rooms | Search, categories, building chips | Active-filter chips and Clear all added |
| Notifications (Student and Teacher feeds) | Single list | All / Unread switch with counts, a text "New" pill, Mark read, Mark all read, remembered on this device |

## Nielsen heuristics

| H | Applied by | Evidence |
| --- | --- | --- |
| H1 | Unread pill and counts; skeletons and busy states kept | T, R |
| H2 | Requests read "Awaiting review", "Not approved"; no record identifiers in rows | T |
| H3 | Escape, Close and backdrop leave every drawer; Clear all on every new filter bar | T |
| H4 | Same header, strip, table and drawer as the Administrator screens | R |
| H5 | The Teacher drawer offers decisions to no one: no approve, decline or edit control exists in it | T |
| H6 | Section, room and status visible in rows; filters named in chips | T, R |
| H7 | Ctrl+K and "/" from Pass 1 on every role | T |
| H8 | The Teacher dashboard drops the old requests card in favour of one queue | R |
| H9 | Failed request load shows a fix sentence and Retry while the timetable stays | T |
| H10 | Empty states name the next step (pick a class to change; caught up) | T |

## UX laws

| Law | Applied by | Evidence |
| --- | --- | --- |
| Fitts | 0 controls under 44 px at 390 px; 0 under 36 px at 1440, 1280, 768, on 11 screens including their drawers where opened | R |
| Hick | Strips capped at three; progressive disclosure in drawers | T |
| Jakob | Same shell and right-side drawers as the Administrator | R |
| Miller | Three figures; queue shows pending first, then three decisions | T |
| Doherty | Opacity and transform only; link-intent chunk fetch from Pass 1 | T (stylesheet), D |
| Tesler | Request a change from the class drawer with the class prefilled | T (link), R |
| Aesthetic-usability | Flat cards, hairlines, mono times and codes | R |
| Peak-end | Mark all read leads to "all caught up" | T |
| Von Restorff | One solid action in the Teacher drawer and in the hero | T |
| Serial position | Frequent links first, account at the bottom, tested per role | T |

## Observed in the render harness

Teacher: dashboard, schedule, change requests, find a room, notifications. Student: home, schedule,
rooms, notifications. Administrator (Pass 1 gaps): Academic Setup subjects list with its filter bar
and the editor drawer (640 px, Cancel and Save record in the footer), the published-timetable page, the
rail tooltip. Widths 1440 (screens inspected), 1280, 768 and 390 px (all 11 screens swept, including
horizontal overflow and clipped content): no overflow, nothing clipped.

Defects found and fixed in this pass: the hero class title, breadcrumb links and section-heading
links were under the pointer floor; "Clear all" on Rooms kept only the last filter (each clear
rebuilt the query string from stale parameters), which also affected Pass 1's Administrator Rooms.

## Limits to state in the manuscript

- **Harness data is invented.** Nothing here was seen against the live service, and the notification
  and curriculum calls were not stubbed, so those panels showed their error state with Retry.
- **Not done from the brief:** Create-request in a drawer and withdraw-with-confirmation. The
  request form remains its own page, and no API exists to withdraw a request, so none was invented.
  The Student rooms page still opens room pages rather than a drawer. The Student schedule and the
  Teacher week grid are unchanged apart from the shared drawer and filters. The Teacher
  "classes this week" column in Rooms counts the Teacher's own classes.
- **Instructor contact** appears only if the timetable feed carries an email; today it does not.
- **Unread state** is kept in this browser only; it is not shared between devices.
- Reduced-motion behaviour, interaction timing, layout shift, dark mode, 200% zoom, screen readers
  and physical devices were not checked.

## Follow-up (PR #4): shared term, student states, saved drafts

Recorded in `docs/autonomy/STATUS.md` (2 December 2026, "PR #4 follow-up"): one Active Academic Period across Administrator screens (T: store, workspace read, Saved Drafts, Conflicts), differentiated student empty and error states (T: three states, five statuses, offline), Saved Drafts as a filterable table with an inspect drawer (T), breadcrumb shrink rule (T stylesheet; not rendered). Heuristics H1, H3, H5, H6, H9 and the Serial position, Hick and Von Restorff laws are applied as in the earlier tables; nothing in this follow-up was observed in a browser.
