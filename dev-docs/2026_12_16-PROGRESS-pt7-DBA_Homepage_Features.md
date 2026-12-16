---
date_created: 2026-12-16
date_edited: 2026-12-16T22:25
last_session_id: d0df318f-936f-4d2a-a830-bbd0730ed0ca
status: PROGRESS
series: daybound-booking-app
part: 7
lineage: ["DBA"]
progress:
  start_line: 57
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    An Opus agent is adding a features section between pricing and FAQ on the homepage,
    in worktree pt7-DBA_Homepage_Features.
executive_summary: >
  Add a homepage section between pricing and FAQ that explains every Daybound feature in
  illustrated cards, including the newest ones such as the AI assistant connection (MCP).
problem: >
  The homepage does not show the full feature set, including the recent looks, embeds and MCP.
evidence: >
  Behrad's layout reference (numbered illustrated cards in a 3-column grid), kept outside the
  repo because it shows another product.
solutions: >
  PROGRESS → one card per real, shipped feature; claims checked against the code.
related_files:
  - dev-docs/2026_12_16-PROGRESS-pt3-DBA_Homepage.md
  - dev-docs/2026_12_16-READY4QA-pt2-DBA_Looks_And_Embeds.md
  - dev-docs/2026_12_16-READY4QA-pt4-DBA_MCP_Settings_And_Bookings.md
  - dev-docs/2026_12_16-PROGRESS-pt6-DBA_Prelaunch_QA.md
claude_plans: []
tags: [dev-docs, homepage, features]
---

# pt7: DBA_Homepage_Features

> Add a homepage section between pricing and FAQ that explains every Daybound feature in illustrated cards, including the newest ones such as the AI assistant connection (MCP).

## Scope

**Objective:** "between pricing and FAQ, add a section like to explain every feature include the recent ones like mcp" (Behrad, 16.12.2026, with a layout reference image).
**In scope:** one section, one card per shipped feature, small illustration per card, desktop + phone.
**Not in scope:** other homepage changes; claiming features Daybound does not have.

## Context

### Evidence

- Layout reference: scratchpad only, not committed (another product's page).

### Decisions

| Decision | By | Why |
|---|---|---|
| Features section between pricing and FAQ, built by an Opus agent | Behrad, 16.12.2026 | quoted in Scope |
| The agent breaks down the feature set (content, claims checked); graphics minimal with placeholders; the design agent completes the visuals later on this feature branch | Behrad, 16.12.2026 | "don't spend so much on graphic. reason i pulled you in this to break down the feature set properly. i ask the design agent to complete. in a feature branch much better" |

## Progress

### 2026-12-16 — Claude

- **State:** in progress
- **Changed:** agent started in worktree pt7-DBA_Homepage_Features.
- **Proof:** none yet
- **Owner:** Claude
- **Blocker:** none
- **Next:** review the agent's section.

## Lessons

None yet.
