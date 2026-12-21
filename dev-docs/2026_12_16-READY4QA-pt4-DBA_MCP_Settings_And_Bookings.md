---
date_created: 2026-12-16
date_edited: 2026-12-16T21:30
last_session_id: d0df318f-936f-4d2a-a830-bbd0730ed0ca
status: READY4QA
series: daybound-booking-app
part: 4
lineage: ["DBA"]
progress:
  start_line: 82
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Merged into main locally at f9a11a8 on 16.12.2026 (with pt2); not pushed, not deployed.
    Codex PASS round 3. Next: Behrad's QA; a real Claude/ChatGPT connection needs Daybound online.
executive_summary: >
  Let a customer connect Daybound to an AI assistant (Claude, ChatGPT and others) from day
  one, so the assistant can see all their bookings and change their settings for them.
problem: >
  Daybound already has an MCP server, but it only lists meeting types, finds free times,
  and books, moves or cancels a booking. It cannot list the customer's bookings or change
  any setting, and it only connects with a pasted API key.
evidence: >
  src/http/mcp/server.ts on main: 5 tools (list_event_types, get_available_slots,
  create_booking, reschedule_booking, cancel_booking), authority = the API key's read/write
  scopes (src/http/api/rest.ts:58-67), keys issued at /dashboard/api-keys.
solutions: >
  READY4QA → Shipped to local main f9a11a8 (not pushed): 13 new MCP tools (bookings visibility,
  meeting types, working hours and days off, booking look, profile) + OAuth 2.1 sign-in for
  Claude and ChatGPT connectors, Connected apps with Disconnect. Commits 3cb9a81, 5735c96,
  8ae610f, 1fd78a0, 5f655e5. How to test: localhost:8787/docs/mcp for setup; create a key at
  Dashboard → API keys and add http://localhost:8787/mcp to Claude Code or Claude Desktop with
  that key; ask it to list your bookings and change a meeting type. A Claude.ai / ChatGPT
  connector needs Daybound online over https.
related_files:
  - dev-docs/2026_12_16-READY4QA-pt5-DBA_App.md
  - dev-docs/2026_12_16-READY4QA-pt1-Daybound_Booking_App.md
  - dev-docs/2026_12_16-READY4QA-pt2-DBA_Looks_And_Embeds.md
  - dev-docs/2026_12_16-READY4QA-pt3-DBA_Homepage.md
  - dev-docs/transcripts/2026_12_16-READY4QA-pt4-DBA_MCP_Settings_And_Bookings-transcrpt.md
  - dev-docs/evidence/pt4-DBA_MCP_Settings_And_Bookings/2026_12_16-MCP_Local_Calls.md
  - dev-docs/2026_12_17-SCOPE-pt9-DBA_Stripe_Payments_And_Trial.md
  - dev-docs/2026_12_21-PROGRESS-pt13-DBA_Public_Holidays_And_Calendar_Sync.md
claude_plans:
  - ~/.claude/plans/daybound-pt4-mcp-review.md
tags: [dev-docs, mcp, ai, bookings, settings]
---

# pt4: DBA_MCP_Settings_And_Bookings

> Let a customer connect Daybound to an AI assistant (Claude, ChatGPT and others) from day one, so the assistant can see all their bookings and change their settings for them.

## Scope

**Objective:** "a mcp hooked up to it from day on so you can change setting and have visibility over all your bookings" (Behrad, 16.12.2026).

**In scope:**
1. **See bookings:** list upcoming and past bookings (own and team), search by guest, date or meeting type, and read one booking in full (guest answers, status, meeting link).
2. **Change settings:** meeting types (create, edit, switch on/off), working hours and days off, booking page look (the 10 pt2 looks, colours, welcome text), profile basics.
3. **Connect from day one:** works with an API key today; plus sign-in by link for AI apps that need it (Claude and ChatGPT connectors), if the current MCP standard requires that.
4. **Safety:** the assistant can never do more than the customer could in the dashboard; read-only keys stay read-only; nothing destructive (account delete, removing teammates) through the assistant.
5. A docs page update at `/docs/mcp`, and tests for every tool.

**Not in scope:** payments; account delete or data export through the assistant.

**Done when:** each tool works against localhost with a real key, tests and typecheck and the cli suite pass, Codex reviews it.

## Context

The MCP server already exists from Punctual (`src/http/mcp/server.ts`, mounted at `/mcp`). This part extends it. It is branched from the pt2 merge because the look settings come from pt2.

### Evidence

- `dev-docs/evidence/pt4-DBA_MCP_Settings_And_Bookings/2026_12_16-MCP_Local_Calls.md` (on the pt4 branch): one local request/response per tool family, secrets removed.

### Decisions

| Decision | By | Why |
|---|---|---|
| MCP with settings changes and visibility over all bookings, from day one; new part; an agent builds it | Behrad, 16.12.2026 | "i want a mcp hooked up to it from day on so you can change setting and have visibility over all your bookings. new pt. send an agent to build." |

**Open — Claude's reading, not yet confirmed by Behrad:** "you" = the customer's AI assistant acting for the customer; no destructive account actions through it.

## Progress

### 2026-12-16 — Claude (21:30)

- **State:** merged into local main (not pushed, not deployed)
- **Changed:** merged into main with pt2 by fast-forward to f9a11a8; migration 0022 applied locally; pt4 worktree and branch removed.
- **Proof:** see pt2 entry: combined branch 1367/1367 + cli; main with homepage edits 1379/1379.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad's QA.


### 2026-12-16 — Claude (21:10)

- **State:** tested (not merged, not deployed)
- **Changed:** build-mcp commits 3cb9a81 (13 new tools: list_bookings, get_booking, get_event_type, create/update_event_type, list_schedules, update_schedule, set/remove_date_override, get/update_booking_look, get/update_profile; /docs/mcp), 5735c96 (OAuth 2.1 sign-in for Claude and ChatGPT: metadata, registration, consent, PKCE, 1 h access / 30-day rotating refresh, hashed tokens, Connected apps with Disconnect), 8ae610f (local evidence), 1fd78a0 (Codex notes: replay of any old refresh token ends the grant; OAuth reads from primary; get_booking shows every saved answer), 5f655e5 (pk_ key checks read from primary).
- **Proof:** builder: typecheck; npm test 1365/1365 (79 files); cli 43 + build. Codex PASS rounds 1–3 (transcript). Not offered through MCP: any delete, key management, host changes, uploads, schedule create/delete.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad's OK to merge into main. Unverified: a real Claude.ai / ChatGPT connection (needs Daybound online over https).

### 2026-12-16 — Claude

- **State:** in progress
- **Changed:** pt4 scoped and build agent started in `/Users/abm/CascadeProjects/daybound.co-worktrees/pt4-DBA_MCP_Settings_And_Bookings` (branch `feat/pt4-DBA_MCP_Settings_And_Bookings`, from pt2 merge d486583).
- **Proof:** existing MCP server read on main (see `evidence`).
- **Owner:** Claude
- **Blocker:** none
- **Next:** review the agent's work, then Codex review.

## Lessons

None yet.
