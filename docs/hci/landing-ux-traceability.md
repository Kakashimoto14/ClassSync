# Public overview and sign-in entry: heuristic and UX-law traceability

Scope: the public overview at `/` for signed-out visitors and the sign-in entry at `/auth/*`
(2 December 2026). This records how each principle was applied by design. It is not a usability
study: no users were tested, and no SUS or satisfaction result exists for these screens.

Evidence key: **T** automated test, **R** observed in a rendered build, **D** design intent only.

| Element | Nielsen heuristics | UX laws | Evidence |
| --- | --- | --- | --- |
| Sticky bar: brand, three section links with the current one marked, Sign in, one button | H1 status, H4 consistency | Jakob, Hick, Serial Position, Fitts | T, R |
| Hero headline, one-line purpose, two actions, student registration link | H2 real-world language, H8 minimalist | Von Restorff, Aesthetic-Usability, Fitts | T, R |
| "Pause motion" toggle, remembered; system reduced-motion setting honoured | H3 control and freedom, H1 status | Aesthetic-Usability | T, R (reduced motion: T only) |
| Role tabs with arrow, Home and End keys | H6 recognition over recall, H7 efficiency, H4 | Hick, Jakob, Miller | T, R |
| Conflict sample: immediate "Analyzing", result, "Reset sample" | H1, H3, H5 (repeat press ignored) | Doherty, Tesler, Peak-End | T, R |
| Teacher sample with "Undo sample request" | H3, H2 | Tesler, Fitts | T, R |
| Student sample: building filter with live count | H6, H1, H7 | Hick, Doherty | T, R |
| "No sign-in required" label, footnote, administrator-review note | H5 error prevention, H2 | Jakob | T, R |
| Three feature cards with small interactive visuals | H8, H2 | Miller, Aesthetic-Usability | T, R |
| Offline simulation explaining what happens and what to do | H9 recognise and recover from errors | Tesler | T, R |
| Three numbered steps | H2, H6 | Miller, Hick, Serial Position | R |
| Four quick-start questions | H10 help and documentation | Miller | T, R |
| Closing banner with one action | H8, H4 | Peak-End, Von Restorff, Serial Position | R |
| Sign-in split screen with "Back to overview" | H3, H4 | Jakob, Aesthetic-Usability, Fitts | T, R |
| Existing sign-in field errors and session banners (unchanged) | H9, H5 | Doherty | T (existing suites) |
| Skip link, visible focus, lazy-loaded page | H7 | Doherty | R |

All ten heuristics (H1–H10) and the ten laws (Fitts, Hick, Jakob, Miller, Doherty, Tesler,
Aesthetic-Usability, Peak-End, Von Restorff, Serial Position) appear above.

## Limits to state in the manuscript

- **Doherty Threshold.** Only the response to a click in the sample was measured (about 1 ms to
  update the page, local build). Page-load time was not measured on a real network.
- **Fitts's Law.** At 390px no link or button on the overview measured under 44px in either
  direction, apart from the hidden-until-focused skip link.
- **Offline.** ClassSync does not store schedules for offline viewing. The installed app shows a
  reconnect page when offline. Do not describe it as offline schedule access.
- **Freshness.** An open published timetable checks for changes about every 30 seconds. This is
  polling, not real-time push.
- **Samples.** The role previews are illustrations. They are not live data and do not call the
  scheduling or AI services.
- **Not checked.** Screen readers, physical devices, browser 200% zoom and the hosted deployment.
