---
date_created: 2026-12-22
date_edited: 2026-12-22T15:00
last_session_id: d0df318f-936f-4d2a-a830-bbd0730ed0ca
status: READY4QA
series: daybound-booking-app
part: 20
lineage: ["DBA"]
progress:
  start_line: 53
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Page-to-page fade removed and calendar lists loaded together. The original
    8-second blank was not reproduced, so Behrad's check on the live site decides.
executive_summary: >
  Dashboard pages sometimes went white for seconds after opening. The browser's
  page-to-page fade is the likely cause and is gone.
problem: >
  Header, footer and dock visible, content area white for seconds, on /dashboard and /dashboard/connections.
evidence: >
  Behrad's screenshot and screen recording, 22.12.2026; local Chrome runs below.
solutions: >
  Removed `@view-transition { navigation: auto }` and its rules from transitions.css.
  /dashboard/connections asks all connected accounts for their calendars at the same time.
related_files:
  - dev-docs/2026_12_21-PROGRESS-pt16-DBA_Onboarding_Floating_Panel.md
claude_plans: []
tags: [dev-docs, daybound, performance]
---
# pt20: Blank Dashboard Loads

> Dashboard pages sometimes went white for seconds after opening. The browser's page-to-page fade is the likely cause and is gone.

## Scope

Find and fix the white content area. The content's own fade-in stays.

## Context

### Evidence

- Recording: /dashboard arrives and is readable for about 0.5 seconds, then the content area is white for about 8 seconds and returns on the first scroll. So the server had already delivered the page.
- The page-to-page fade came in 47bce42 on 22.12.2026.
- Local Chrome 159, page changes with a blank over 120 ms: current code 20 of 120; without the `main` fade-in 22 of 120; without the page-to-page fade 0 of 120.
- Not proven: the local blanks lasted 0.5 to 1 second and only on /dashboard/connections. The 8-second one was not reproduced.
- Separate: /dashboard/connections asked each connected account for its calendars one after another. Found by reading the code, not timed.

### Decisions

- Remove the page-to-page fade instead of tuning it: it is decoration, and removing it was the only change that brought the blanks to 0.

## Progress

### 2026-12-22 — Claude

- **State:** deployed
- **Changed:** assets/daybound/transitions.css, src/http/dashboard-routes.ts, 2 new tests.
- **Proof:** typecheck clean, 1,977 tests, both new tests fail on the old code. Codex PASS in round 1: "mitigation, not a proven fix for the unreproduced 8 s blank".
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad uses the live dashboard and says whether white pages still appear.

## Lessons

None new.
