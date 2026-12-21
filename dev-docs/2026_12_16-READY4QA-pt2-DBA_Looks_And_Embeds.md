---
date_created: 2026-12-16
date_edited: 2026-12-16T21:30
last_session_id: d0df318f-936f-4d2a-a830-bbd0730ed0ca
status: READY4QA
series: daybound-booking-app
part: 2
lineage: ["DBA"]
progress:
  start_line: 97
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Merged into main locally at f9a11a8 on 16.12.2026 (with pt4); not pushed, not deployed.
    Codex build review PASS round 3. Next: Behrad's QA on localhost:8787.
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
  READY4QA → Shipped to local main f9a11a8 (not pushed): 10 looks (Fold, Sweep, Sawtooth, Bands,
  Ribbon, Zigzag, Sunrise, Midnight, Prism, Steps), video background, own logo, font, welcome
  text, look picker; every embed style (inline, popup button, text link, floating badge,
  bottom-right launcher, plain iframe, all-meeting-types page at /:slug) with Copy code in the
  dashboard. Commits: ce56279, 1532eae, 4d410f1 (looks); f27a75b, 9227423, eb82d94, 346691c
  (embeds); d486583 (merge); 5dac5cb (upload cap + browser proof). How to test: sign in at
  localhost:8787/login (link in /dev/inbox) → Settings → Booking page look: pick looks, upload a
  short MP4 → open your booking link; Event types → Embed → copy each style into a test page;
  check the bottom-right launcher on phone size. Not verified: Safari, real phone, team flows.
related_files:
  - dev-docs/2026_12_16-READY4QA-pt5-DBA_App.md
  - dev-docs/2026_12_16-READY4QA-pt4-DBA_MCP_Settings_And_Bookings.md
  - dev-docs/2026_12_16-READY4QA-pt3-DBA_Homepage.md
  - dev-docs/2026_12_16-READY4QA-pt1-Daybound_Booking_App.md
  - dev-docs/lessons.md
  - dev-docs/2026_12_17-SCOPE-pt9-DBA_Stripe_Payments_And_Trial.md
  - dev-docs/2026_12_21-PROGRESS-pt14-DBA_Public_Holidays_And_Calendar_Sync.md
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
| Build the "all my meeting types" page and its embed (Codex round 1 issue 1: Calendly's landing-page embed) | Behrad, 16.12.2026 | "build it" |
| The 10 redrawn looks (Fold, Sweep, Sawtooth, Bands, Ribbon, Zigzag, Sunrise, Midnight, Prism, Steps) approved | Behrad, 16.12.2026 | "good. with the looks." |
| With a ready-made look applied, the embed code's light/dark theme option does not override it; the look keeps its own colours | Behrad, 16.12.2026 | "keep" (asked: keep the look winning, or let the embed's dark theme override it) |
| Looks follow Behrad's reference: vivid blue, cyan, magenta, violet, orange and yellow gradients; bold folded ribbons, curves, zigzag edges and diagonal stripes on an off-white frame | Behrad, 16.12.2026 | "in this color vibe and modern graphic style" (reference image kept outside the public repo: a poster set by another brand, mood only, not copied) |

**Decided by Behrad, 16.12.2026:** own logo, font choice and welcome text are in pt2 ("yes part 2"; closes Codex round 2 issue 2). Video background was already in the version 1 table.

## Progress

### 2026-12-16 — Claude (21:30)

- **State:** merged into local main (not pushed, not deployed)
- **Changed:** pt2 + pt4 merged into main by fast-forward to f9a11a8; migrations 0021 + 0022 applied to the local database; dev server restarted on :8787. Worktrees -Looks, -Embeds and the pt2 merge worktree removed. Decision recorded: a ready-made look wins over the embed's theme ("keep").
- **Proof:** on the combined branch: typecheck 0; npm test 1367/1367; cli 43 + build. On main with the homepage session's unsaved edits: typecheck 0; npm test 1379/1379. Codex PASS round 3 (transcript).
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad's QA on localhost:8787.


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
