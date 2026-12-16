---
date_created: 2026-12-16
date_edited: 2026-12-16T20:45
last_session_id: d0df318f-936f-4d2a-a830-bbd0730ed0ca
status: PROGRESS
series: daybound-booking-app
part: 4
lineage: ["DBA"]
progress:
  start_line: 74
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Build started 16.12.2026: one agent extends Daybound's MCP server in worktree
    pt4-DBA_MCP_Settings_And_Bookings (branched from the pt2 merge d486583).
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
  PROGRESS → Add booking visibility tools and settings tools to the existing MCP server,
  with the same key scopes; add sign-in for AI apps that connect by link (OAuth) if the
  current MCP standard requires it for Claude and ChatGPT connectors; docs page and tests.
related_files:
  - dev-docs/2026_12_16-READY4QA-pt1-Daybound_Booking_App.md
  - dev-docs/2026_12_16-PROGRESS-pt2-DBA_Looks_And_Embeds.md
  - dev-docs/2026_12_16-PROGRESS-pt3-DBA_Homepage.md
claude_plans: []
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

- No evidence files yet.

### Decisions

| Decision | By | Why |
|---|---|---|
| MCP with settings changes and visibility over all bookings, from day one; new part; an agent builds it | Behrad, 16.12.2026 | "i want a mcp hooked up to it from day on so you can change setting and have visibility over all your bookings. new pt. send an agent to build." |

**Open — Claude's reading, not yet confirmed by Behrad:** "you" = the customer's AI assistant acting for the customer; no destructive account actions through it.

## Progress

### 2026-12-16 — Claude

- **State:** in progress
- **Changed:** pt4 scoped and build agent started in `/Users/abm/CascadeProjects/daybound.co-worktrees/pt4-DBA_MCP_Settings_And_Bookings` (branch `feat/pt4-DBA_MCP_Settings_And_Bookings`, from pt2 merge d486583).
- **Proof:** existing MCP server read on main (see `evidence`).
- **Owner:** Claude
- **Blocker:** none
- **Next:** review the agent's work, then Codex review.

## Lessons

None yet.
