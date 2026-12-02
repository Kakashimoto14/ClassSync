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
