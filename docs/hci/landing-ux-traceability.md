# Public overview and sign-in entry: heuristic and UX-law traceability

Scope: the public overview at `/` for signed-out visitors and the sign-in entry at `/auth/*`
(2 December 2026, visual and motion elevation). This records how each principle was applied by
design. It is not a usability study: no users were tested, and no SUS or satisfaction result exists
for these screens.

Evidence key: **T** automated test, **R** observed in a local rendered build, **D** design intent only.

## Public overview

| Element | Nielsen heuristics | UX laws | Evidence |
| --- | --- | --- | --- |
| Campus-timetable backdrop (weekdays, time rows, travelling check pulses, mouse spotlight) | H2 real-world language, H8 | Jakob, Aesthetic-Usability | R |
| Sticky bar: brand, three section links with the current one marked, Sign in, outlined button | H1 status, H4 consistency | Jakob, Hick, Serial Position, Fitts | T, R |
| Rotating headline naming four overlaps the validator rejects; one full sentence for screen readers | H2, H8, H1 | Von Restorff, Miller, Peak-End | T, R |
| Large crimson "Sign in to ClassSync" with a quieter preview link and registration line | H4, H8, H6 | Von Restorff, Fitts, Hick, Serial Position | T (links), R |
| "Pause motion" toggle, remembered; system reduced-motion setting honoured | H3 control and freedom, H1 | Aesthetic-Usability | T, R (reduced motion: T only) |
| Role tabs with a sliding indicator and arrow, Home and End keys | H6 recognition, H7 efficiency, H4 | Hick, Jakob, Miller | T, R |
| Conflict sample: rooms as rows, scan while analysing, class moves to the free room, badge flips, "Reset sample" | H1, H3, H5 (repeat press ignored) | Doherty, Tesler, Peak-End | T, R |
| Teacher sample with undo; student sample with building filter and live count | H3, H6, H7 | Tesler, Hick, Doherty | T, R |
| "No sign-in required" label, footnote, administrator-review note | H5 error prevention, H2 | Jakob | T, R |
| Card 1: one class per cell; a clash moves to a free room | H2, H1, H8 | Tesler, Aesthetic-Usability | T, R |
| Card 2: identity check, then server role check, then role | H2, H6 | Miller, Jakob | R |
| Card 3: installed app preview with an offline simulation | H9 recognise and recover, H1 | Tesler | T, R |
| Steps 01–03 joined by one line, revealed once on scroll | H2, H6 | Miller, Serial Position, Hick | R |
| Four quick-start questions with rotating chevrons | H10 help and documentation, H4 | Miller | T, R |
| Wine-dark closing card with one action | H8, H4 | Peak-End, Von Restorff, Serial Position | R |
| Skip link, visible focus, page and `motion` library loaded only when needed | H7 | Doherty | R |

## Sign-in entry

| Element | Nielsen heuristics | UX laws | Evidence |
| --- | --- | --- | --- |
| Split screen: unchanged white form on the left, wine-dark panel on the right; form only below 960px | H4, H8 | Jakob, Aesthetic-Usability, Hick | T (form), R |
| "Back to overview" at the top left | H3 | Jakob, Fitts | T, R |
| Panel headline and three-day sample week with course codes and rooms | H2, H6 | Miller, Von Restorff | R |
| "0 Conflicts Verified" and "Firebase Auth • RBAC Protected" inside the labelled illustration | H1, H2 | Peak-End, Tesler | R |
| One sync-light sweep and check pulse, then still; skipped if motion was paused or reduced | H8, H3 | Aesthetic-Usability | T (no looping motion), R |
| Existing field errors and session banners (unchanged) | H9, H5 | Doherty | T (existing suites) |

All ten heuristics (H1–H10) and the ten laws (Fitts, Hick, Jakob, Miller, Doherty, Tesler,
Aesthetic-Usability, Peak-End, Von Restorff, Serial Position) appear above.

## Typography hierarchy

| Role | Face | Where |
| --- | --- | --- |
| Display headlines | Bricolage Grotesque, tracking -0.035em | Overview headings, panel headline, form title |
| Editorial accent | Fraunces italic | "Clearer campus days.", heading accents, "in sync." |
| Body and controls | Inter (unchanged) | Copy, buttons, form fields |
| Rooms, times, codes, step numbers | JetBrains Mono, tabular figures | Samples, backdrop labels, panel week |

All four are served from the application's own origin (OFL-1.1); no font request leaves it.

## Limits to state in the manuscript

- **Illustrations.** Samples, tickets and the sign-in week are not live data. "0 Conflicts Verified"
  describes the illustration, not a current timetable. Do not quote it as a result.
- **Doherty Threshold.** Click feedback and page-load time were not measured in this version. The
  overview now also downloads the `motion` library (about 43 kB gzip) and its fonts.
- **Fitts's Law.** At 390px no overview or sign-in link or button measured under 44px in either
  direction, apart from the hidden-until-focused skip link.
- **Narrow phones.** Below 390px the header drops "Sign in"; "Open Workspace" opens the same page.
- **Offline.** ClassSync does not store schedules for offline viewing. The installed app shows a
  reconnect page when offline.
- **Freshness.** An open published timetable checks for changes about every 30 seconds. This is
  polling, not real-time push.
- **Not checked.** Screen readers, physical devices, 200% zoom, a tool-based contrast audit,
  reduced motion in a real browser and the hosted deployment.
