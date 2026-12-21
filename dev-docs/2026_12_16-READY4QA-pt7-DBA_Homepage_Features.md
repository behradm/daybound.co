---
date_created: 2026-12-16
date_edited: 2026-12-17T12:00
last_session_id: d0df318f-936f-4d2a-a830-bbd0730ed0ca
status: READY4QA
series: daybound-booking-app
part: 7
lineage: ["DBA"]
progress:
  start_line: 56
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Merged into local main and all tests pass (1427/1427). Not pushed, not deployed.
    Next: Behrad QA on localhost.
executive_summary: >
  Let visitors try the key scheduling features, starting with MCP, and find
  the rest on one searchable page.
problem: >
  A long list of 36 cards pushed the FAQ out of reach and made individual features hard to find.
evidence: >
  The original pt7 inventory maps the shipped capabilities to code and tests.
solutions: >
  A single homepage preview with five tabs and a separate directory with linked headings.
related_files:
  - dev-docs/2026_12_16-READY4QA-pt3-DBA_Homepage.md
  - dev-docs/2026_12_16-READY4QA-pt2-DBA_Looks_And_Embeds.md
  - dev-docs/2026_12_16-READY4QA-pt4-DBA_MCP_Settings_And_Bookings.md
  - dev-docs/2026_12_16-PROGRESS-pt6-DBA_Prelaunch_QA.md
  - dev-docs/2026_12_17-SCOPE-pt9-DBA_Stripe_Payments_And_Trial.md
  - dev-docs/2026_12_21-PROGRESS-pt14-DBA_Public_Holidays_And_Calendar_Sync.md
claude_plans: []
tags: [dev-docs, homepage, features]
---

# pt7: DBA_Homepage_Features

> Show five interactive examples between the comparison and FAQs. List all 36 features on one page.

## Scope

The homepage highlights scheduling through MCP, availability, team scheduling, group polls and reminders.
The full list lives at `/features`. Keep the booking flow and guest profiles intact.

## Context

### Evidence

- Layout reference: scratchpad only, not committed (another product's page).

### Decisions

| Decision | By | Why |
|---|---|---|
| Features section between pricing and FAQ, built by an Opus agent | Behrad, 16.12.2026 | quoted in Scope |
| The agent breaks down the feature set (content, claims checked); graphics minimal with placeholders; the design agent completes the visuals later on this feature branch | Behrad, 16.12.2026 | "don't spend so much on graphic. reason i pulled you in this to break down the feature set properly. i ask the design agent to complete. in a feature branch much better" |

## Progress

### 2026-12-17 — Claude

- **State:** merged into local main (not pushed, not deployed)
- **Changed:** origin/feat/pt7-DBA_Homepage_Features (9390234) merged; 3 workers tests that leaked a changed address between tests fixed (6ab466c, merged as 1aaae85). Renamed to READY4QA.
- **Proof:** on main 1aaae85: typecheck 0; npm test 1427/1427 (core 907, workers 520 incl. the database tests); cli 43 pass + build.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad's QA on http://localhost:8787

### 2026-12-16 — Codex

- **State** — Pushed [9390234](https://github.com/behradm/daybound.co/commit/93902347bdb0fe91e65fe84bab8b719489d16cc1) to `feat/pt7-DBA_Homepage_Features`. No merge to main or deployment.
- **Changed** — GitHub commit 85ee866 combines the published homepage and dashboard. Commit c204f2f adds the existing MCP and OAuth dependencies. The final 17-file change includes the pt7 inventory and redesign. The local equivalent c89b263 builds on 7bf2054. Project notes and screenshots stayed local.
- **Proof** — Verified all three GitHub trees and file lists. The published code matches the local checkout outside dev-docs. Both typechecks, CLI build, 904 core tests, 43 CLI tests and 24 SQLite fallback checks passed.
- **Blocker** — The Workers test runner could not listen on 127.0.0.1 (EPERM).
- **Next** — Local main already contains the dependencies. Apply only 9390234 when integrating onto that base, then run the Workers suite.

### 2026-12-16 — Codex

- **State** — Local design ready for review, based on the pt7 inventory at 7bf2054. No push or deployment.
- **Changed** — Replaced the cards and earlier duplicate highlights with one interactive section. The searchable directory uses seven chapter links and individual feature links. Existing bookable profiles named `features` keep their URLs. On those installations the directory uses `/features?catalog=1`.
- **Proof** — Both typechecks, CLI build, 904 core tests and 43 CLI tests passed. The six homepage and 18 embed route tests passed using Node SQLite with temporary Cloudflare stubs. Both pages fit at 21 browser widths from 320 to 1680 pixels. Checked the five tabs, keyboard navigation, sample requests, breaks, host rotation, voting, search and category links.
- **Owner** — Codex
- **Blocker** — The Workers test runner could not listen on 127.0.0.1 (EPERM). Verify Workers and D1 before release.
- **Next** — Review the [homepage](http://localhost:8787/dist/pt7/#features) and [directory](http://localhost:8787/dist/pt7/features). The static preview uses the main checkout’s ignored `assets/dist/pt7` directory and should be excluded from deployments.

### 2026-12-16 — Claude

- **State:** in progress
- **Changed:** agent started in worktree pt7-DBA_Homepage_Features.
- **Proof:** none yet
- **Owner:** Claude
- **Blocker:** none
- **Next:** review the agent's section.

### Local handoff

The original pt7 checkout is outside the writable project. The design is in `.claude/worktrees/pt7-DBA_Homepage_Features` under the main project root. The matching patch `.claude/worktrees/pt7-design.patch` applies to the original branch at 7bf2054. Use only one copy. The two checkouts have separate Git metadata.

## Lessons

None yet.
