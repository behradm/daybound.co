---
date_created: 2026-12-16
date_edited: 2026-12-16T20:00
last_session_id: d0df318f-936f-4d2a-a830-bbd0730ed0ca
status: PROGRESS
series: daybound-booking-app
part: 2
lineage: ["DBA"]
progress:
  start_line: 88
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Building since 16.12.2026 19:50: a Fable agent builds the looks (branch
    feat/pt2-DBA_Looks_And_Embeds-Looks), a second agent researches and builds the embeds
    (feat/pt2-DBA_Looks_And_Embeds-Embeds). Both merge into feat/pt2-DBA_Looks_And_Embeds.
executive_summary: >
  Make Daybound booking pages look great and easy to put on any website: 10 modern
  ready-made looks, a video background, and every way Calendly and TimeTuna let people
  embed a booking page, plus a chat-style button in the bottom-right corner that opens a
  panel with the customer's design and their available times.
problem: >
  Today a customer can only set 2 colours and a photo, and the only embed is a line of code
  that the dashboard never shows. TimeTuna (Product Hunt number 1 of the day, 18.12.2025,
  "If Calendly had gorgeous video backgrounds") shows looks sell; Calendly offers several
  embed styles that Daybound lacks.
evidence: >
  Code read 16.12.2026 on main 84d07ee: migrations/0020 (accent, background colour, background
  image only), src/core/domain/media.ts (PNG/JPEG/WebP up to 5 MB, no video),
  src/http/embed.ts (one inline iframe embed via /embed.js, no popup, no launcher), no
  "embed" text in src/http/pages/dashboard.ts. TimeTuna row from
  /Users/abm/CascadeProjects/claude_brain/dev-docs/evidence/what_to_build/01_raw_data/sandbox_data/boards_flat.json.
solutions: >
  PROGRESS → Two builds in parallel, merged into feat/pt2-DBA_Looks_And_Embeds:
  (1) Looks, designed by a Fable agent: 10 ready-made looks, video background upload, own
  logo, font choice, welcome text, and a look picker with live preview.
  (2) Embeds: research Calendly's and TimeTuna's embed options, then build inline, popup
  button, popup text link, a bottom-right launcher panel (Intercom style), and a "Copy embed
  code" page in the dashboard.
related_files:
  - dev-docs/2026_12_16-READY4QA-pt1-Daybound_Booking_App.md
  - dev-docs/lessons.md
claude_plans: []
tags: [dev-docs, booking, design, embed, christmas-2026]
---

# pt2: DBA_Looks_And_Embeds

> Make Daybound booking pages look great and easy to put on any website: 10 modern ready-made looks, a video background, and every way Calendly and TimeTuna let people embed a booking page, plus a chat-style button in the bottom-right corner that opens a panel with the customer's design and their available times.

## Scope

**Objective:** a customer picks a striking look in 1 click (or uploads a video), then puts their booking page on their own website in the style they want.

**In scope:**
1. **10 ready-made looks**, "modern, graphicy and cool", designed by a Fable agent. Each look is a full style: colours, background (animated gradient or pattern, made in code, no stock files), font pairing and card style. 1 click applies it; the customer can still change colours afterwards.
2. **Video background:** the customer uploads a short clip; it plays silent and looping behind the booking form.
3. **Own logo, font choice, welcome text** (headline + short note above the times).
4. **Look picker** in Settings → Booking page look, with a live preview; same for teams.
5. **Every embed style Calendly and TimeTuna offer**, found by reading their own help pages first and saved as evidence. Known from Calendly: inline on the page, popup button, popup text link.
6. **Bottom-right launcher, Intercom style:** a round button in the corner of the customer's website; clicking it opens a panel showing the customer's look or video and welcome text; the guest clicks through and sees the available dates and books inside the panel.
7. **"Copy embed code"** in the dashboard: pick a style, see a preview, copy the code.

**Not in scope:** landing page or app (dashboard) redesign — only the booking-page looks plus the controls to set them (Behrad, 16.12.2026: "no landing page or app redesign. jus tthe looks we need for now"); payments, a website builder, stock videos or images we don't own the rights to.

**Done when:** all 10 looks and the video background show on a booking page; each embed style works on a plain test web page on localhost, on desktop and phone sizes; tests, typecheck and the cli suite pass; Codex reviews the build.

## Context

pt1 (`dev-docs/2026_12_16-READY4QA-pt1-Daybound_Booking_App.md`) built version 1 except Behrad's design; its version 1 table already lists "Behrad's design, video backgrounds". This part is that design row.

### Evidence

- No evidence files yet. The embed research goes to `dev-docs/evidence/pt2-DBA_Looks_And_Embeds/`.

### Decisions

| Decision | By | Why |
|---|---|---|
| Copy embed code in the dashboard, plus a popup button style | Behrad, 16.12.2026 | "yes" |
| Bottom-right launcher that opens a panel with the customer's video or design, then the dates | Behrad, 16.12.2026 | "chat widget on the bottom right like intercome" |
| 10 modern ready-made looks, designed with Fable | Behrad, 16.12.2026 | "create 10 modern ready made looks (use fable for it - modern graphicy and cool)" |
| Every embed way Calendly and TimeTuna offer | Behrad, 16.12.2026 | "All calendly and timetuna offers + intercome like widget" |
| pt1 marked for QA | Behrad, 16.12.2026 | "mark as pt1 as for qa" |
| Looks follow Behrad's reference: vivid blue, cyan, magenta, violet, orange and yellow gradients; bold folded ribbons, curves, zigzag edges and diagonal stripes on an off-white frame | Behrad, 16.12.2026 | "in this color vibe and modern graphic style" (reference image kept outside the public repo: a poster set by another brand, mood only, not copied) |

**Open — Claude's reading, not yet confirmed by Behrad:** video background, own logo, font choice and welcome text (the other rows of the options table he pointed at) are included, because the launcher panel shows "the video or their design".

## Progress

<!-- Newest entry first. Print the writer name in every entry. -->

### 2026-12-16 — Claude (build started)

- **State:** in progress
- **Changed:** worktrees `/Users/abm/CascadeProjects/daybound.co-worktrees/pt2-DBA_Looks_And_Embeds` (merge branch), `…-Looks` (Fable agent: 10 looks, video, logo, fonts, welcome text, picker) and `…-Embeds` (agent: Calendly/TimeTuna research, inline, popup button, popup link, bottom-right launcher, copy-code page).
- **Proof:** worktrees created from main a8e0b38.
- **Owner:** Claude
- **Blocker:** none
- **Next:** review both agents' work, merge, test, Codex review.

### 2026-12-16 — Claude

- **State:** proposed
- **Changed:** pt2 scoped from Behrad's request; pt1 marked READY4QA.
- **Proof:** code read on main 84d07ee (see `evidence` in the frontmatter).
- **Owner:** Claude
- **Blocker:** none
- **Next:** worktree `/Users/abm/CascadeProjects/daybound.co-worktrees/pt2-DBA_Looks_And_Embeds`, then the 2 build agents.

## Lessons

None yet.
