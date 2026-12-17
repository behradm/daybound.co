---
date_created: 2026-12-16
date_edited: 2026-12-17T12:00
last_session_id: d0df318f-936f-4d2a-a830-bbd0730ed0ca
status: PROGRESS
series: daybound-booking-app
part: 6
lineage: ["DBA"]
progress:
  start_line: 67
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Walkthrough done and merged. Open: admin logo on every team page (fix assigned 17.12.2026).
executive_summary: >
  Check every Daybound function end to end on the merged version before it goes live,
  then connect Google Calendar and Microsoft so calendars can be tested too.
problem: >
  Parts 1–5 were built and tested separately; together they have only passed automated
  tests. Calendar connections cannot be tested without Google and Microsoft app keys.
evidence: >
  main 6d58e1f: typecheck 0, npm test 1388/1388, cli 43 + build. No GOOGLE_* or
  MICROSOFT_* values in .dev.vars. Meeting location types today: google_meet,
  custom_link, phone, in_person (src/core/domain/types.ts:145) — no Teams link.
solutions: >
  PROGRESS → agent walkthrough in Playwright (desktop + iPhone 15 profile), fixes with
  tests on feat/pt6-DBA_Prelaunch_QA; then Google/Microsoft keys; then go live.
related_files:
  - dev-docs/2026_12_17-PROGRESS-pt8-DBA_Passkey_Sign_In.md
  - dev-docs/2026_12_16-READY4QA-pt1-Daybound_Booking_App.md
  - dev-docs/2026_12_16-READY4QA-pt2-DBA_Looks_And_Embeds.md
  - dev-docs/2026_12_16-READY4QA-pt3-DBA_Homepage.md
  - dev-docs/2026_12_16-READY4QA-pt4-DBA_MCP_Settings_And_Bookings.md
  - dev-docs/2026_12_16-READY4QA-pt5-DBA_App.md
claude_plans: []
tags: [dev-docs, qa, launch]
---

# pt6: DBA_Prelaunch_QA

> Check every Daybound function end to end on the merged version before it goes live, then connect Google Calendar and Microsoft so calendars can be tested too.

## Scope

**Objective:** "go through the app make sure all the functions working. next steps i'd like to push it live and test it on prod." and "we need to connect google calendar and microsoft teams. to be able to test the app … test the app and make sure functions can be checked now checked." (Behrad, 16.12.2026)

**In scope:** every function testable without Google/Microsoft keys; bug fixes with tests; then Google and Microsoft calendar connect once keys exist.
**Not in scope:** new features.
**Done when:** walkthrough table all pass or fixed; calendar connects tested with real keys.

## Context

pt3 (homepage) and pt5 (dashboard redesign) came from origin/feat/pt3-DBA_Homepage (2eabf3a) and origin/feat/pt5-DBA_App (0e301ab, eb6a801), merged into local main 16.12.2026 with pt2 + pt4; conflicts in booking.ts, dashboard-routes.ts, dashboard.ts resolved (pt5 versions, pt4's Connected apps list re-added).

### Evidence

- To come: `dev-docs/evidence/pt6-DBA_Prelaunch_QA/2026_12_16-Walkthrough.md`.

### Decisions

| Decision | By | Why |
|---|---|---|
| Merge the design branches back to local, check every function, then go live | Behrad, 16.12.2026 | quoted in Scope |

**Open:** Microsoft — Daybound connects Outlook / Microsoft 365 calendars, but has no "Microsoft Teams link" meeting location (only Google Meet, own link, phone, in person). Asked Behrad.

## Progress

### 2026-12-17 — Claude

- **State:** proposed (fix assigned)
- **Changed:** Behrad: "add a pt for the bug. it's small you can add it to one of the pts". Walkthrough finding 9 (the admin "Company logo" heads every team booking page, labelled "Daybound"; on the hosted service the operator's logo would show on every customer's team page) is fixed here, in worktree pt6-DBA_Prelaunch_QA.
- **Proof:** dev-docs/evidence/pt6-DBA_Prelaunch_QA/2026_12_16-Walkthrough.md line 36 and row "Company logo upload".
- **Owner:** Claude (agent)
- **Blocker:** none
- **Next:** fix, tests, merge into local main.

### 2026-12-16 — Claude (23:00)

- **State:** walkthrough done; fixes merged into local main (not pushed)
- **Changed:** walkthrough (148 checks: 141 pass, 2 failed and fixed in f6ee6ce, 4 need Google/Microsoft keys) merged; design session's origin/feat/pt7-DBA_Homepage_Features (9390234) merged into main.
- **Proof:** typecheck 0; core 907/907; cli 43 + build. Workers: 3 failures in test/workers/homepage.test.ts after the pt7 merge (legacy /features page) — fix delegated, not yet done.
- **Owner:** Behrad + Claude, 17.12.2026
- **Blocker:** keys and decisions below
- **Next — list for 17.12.2026 (Behrad: "tomorrow: heavylifting including calendar integration"):**
  1. Google Calendar: Behrad creates the Google Cloud OAuth client; test connect, busy times, Meet links.
  2. Microsoft: Behrad creates the Entra app; test Outlook connect and Teams links; decide the "Google Meet" label rename.
  3. Pricing on launch: "free during early access" or build billing (walkthrough finding 1).
  4. Email sending: sending domain + provider key; replace the placeholder sender address.
  5. Go live: Cloudflare account, daybound.co domain, database/storage, secrets, first deploy.
  6. Start Google verification and Microsoft publisher verification.
  7. Product calls: max-per-day per meeting type; 10 bookings/hour per network; CSV export.
  8. Bug to fix: admin logo on every team page (hosted service).
  9. Test a real Claude / ChatGPT connection on the live site.
  10. Push main to GitHub (list exactly what goes out first).

### 2026-12-16 — Claude

- **State:** in progress
- **Changed:** design branches merged into local main (6d58e1f, not pushed); walkthrough agent started in worktree pt6-DBA_Prelaunch_QA.
- **Proof:** typecheck 0; npm test 1388/1388; cli 43 + build on 6d58e1f.
- **Owner:** Claude
- **Blocker:** Google and Microsoft app keys (Behrad)
- **Next:** walkthrough report.

## Lessons

None yet.
