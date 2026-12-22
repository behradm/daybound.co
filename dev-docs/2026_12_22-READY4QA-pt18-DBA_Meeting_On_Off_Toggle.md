---
date_created: 2026-12-22
date_edited: 2026-12-22T13:00
last_session_id: d0df318f-936f-4d2a-a830-bbd0730ed0ca
status: READY4QA
series: daybound-booking-app
part: 18
lineage: ["DBA"]
progress:
  start_line: 43
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    On/off switch per meeting on the overview, plus 2 save fixes in the
    Personalise redesign (pt16). Tested locally in Chrome; awaiting Behrad's check.
executive_summary: >
  Each meeting on the overview has a switch that shows it to guests or hides it,
  so the meeting's own page no longer has to be opened for that.
problem: >
  Hiding a meeting meant opening its editor and saving.
evidence: >
  Behrad's request with a screenshot of the overview, 22.12.2026.
solutions: >
  POST /dashboard/event-types/:id/visible sets only `active`. The overview posts it
  in the background and redraws that card alone.
related_files:
  - dev-docs/2026_12_21-PROGRESS-pt16-DBA_Onboarding_Floating_Panel.md
claude_plans: []
tags: [dev-docs, daybound, overview]
---
# pt18: Meeting On Off Toggle

> Each meeting on the overview has a switch that shows it to guests or hides it.

## Scope

A switch on every meeting card the person may edit. Off: hidden from the profile, and its link answers 404. Existing bookings stay. Team members who cannot edit a meeting see no switch.

## Context

Same setting as "Visible on the booking page" in the editor. Merged together with Jarek's pull request 2.

## Progress

### 2026-12-22 — Claude (row order)

- **Changed:** on the overview, the bookings and Insights row now sits above the event types, on Behrad's request.
- **Proof:** 1,974 tests; seen in Chrome on a local copy.

### 2026-12-22 — Claude

- **State:** implemented, tested
- **Changed:** the switch; and 2 bugs Codex found in the pt16 Personalise page: edits typed while a save was running were marked saved and lost, and an avatar picked again after saving another pointed at a deleted image, which blocked every later save.
- **Proof:** 1,974 tests; the switch and both fixes were exercised in Chrome on a local copy.
- **Not checked:** phone width.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad tries the switch and Personalise.

## Lessons

None new.
