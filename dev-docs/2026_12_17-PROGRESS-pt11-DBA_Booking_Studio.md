---
date_created: 2026-12-17
date_edited: 2026-12-17
last_session_id: 6b2305df-49e0-83eb-ad7f-73c0a711c074
status: PROGRESS
series: daybound-booking-app
part: 11
lineage: ["DBA"]
progress:
  start_line: 55
  start_heading: "## Progress"
  updated_by: Codex
  summary: >
    Pushed 7f6bfab to GitHub on feat/pt11-DBA_Booking_Studio. No merge or deployment.
executive_summary: >
  A guest can see the host, compare meetings and pick a time on the same page.
  Hosts can preview a booking design, create an event and choose how to embed it.
problem: >
  The old event form front-loaded scheduling rules. Embeds came with little visual guidance.
  A host could not add a bio or choose the layout of their booking card.
evidence: >
  Behrad shared eight screenshots of events, embeds, profile and appearance on 17 December.
solutions: >
  Put event essentials first. Show each embed style in context and offer installation help.
  Share identity rendering across pages and preserve personal presentation choices.
related_files:
  - dev-docs/2026_12_16-READY4QA-pt1-Daybound_Booking_App.md
  - dev-docs/2026_12_16-READY4QA-pt2-DBA_Looks_And_Embeds.md
  - dev-docs/2026_12_16-READY4QA-pt3-DBA_Homepage.md
  - dev-docs/2026_12_16-READY4QA-pt4-DBA_MCP_Settings_And_Bookings.md
  - dev-docs/2026_12_16-READY4QA-pt5-DBA_App.md
  - dev-docs/2026_12_16-PROGRESS-pt6-DBA_Prelaunch_QA.md
  - dev-docs/2026_12_16-READY4QA-pt7-DBA_Homepage_Features.md
  - dev-docs/2026_12_17-PROGRESS-pt8-DBA_Passkey_Sign_In.md
  - dev-docs/2026_12_17-SCOPE-pt9-DBA_Stripe_Payments_And_Trial.md
  - dev-docs/2026_12_17-PROGRESS-pt10-DBA_Sign_In.md
claude_plans: []
tags: [dev-docs, booking, appearance, events, embeds]
---

# pt11 DBA_Booking_Studio

## Scope

- [Event editor](http://localhost:8791/dashboard/event-types/new) with a live summary, duration presets, scheduling rules and a question builder.
- [Embed editor](http://localhost:8791/dashboard/embed) with six illustrated options, interactive previews, installation guidance and generated code. Preview bookings use the connected calendar.
- [Profile](http://localhost:8791/dashboard/settings#profile) with a short description, five layouts and five photo shapes. Studio and Folio include cover artwork.
- [Appearance](http://localhost:8791/dashboard/settings#appearance) with 20 themes, colour pairs, hex input, font samples, 10 photos and five original video loops. Photos are listed in [the source record](evidence/pt11-DBA_Booking_Studio/photos.md).
- [Guest demo](http://localhost:8791/nina) with three local meeting types. Sign into the dashboard with `studio@example.com` through the [local inbox](http://localhost:8791/dev/inbox). No email leaves the development server.

## Context

Branch `feat/pt11-DBA_Booking_Studio` is in `.claude/worktrees/pt11-DBA_Booking_Studio` in the separate local repository `.claude/worktrees/daybound.git`. Its parent is local main `a21641a`. Part 10 remains a separate change. The alternative handoff patch `.claude/worktrees/pt11-design.patch` passes `git apply --check` against that base.

## Progress

### 2026-12-17 — Claude (merge into main + asset decision)

- **State:** merged into local main (6dfc27d pt10, cd1dbd9 pt11, 26b83ff migrations renumbered to 0026/0027); not pushed, not deployed.
- **Proof:** tsc OK; Tests 1563 passed on main; 1676 passed on the pt9 branch with main merged in (0d5ff2d).
- **Decision (Behrad, 17.12.2026):** the 5 background videos and the `alpenglow` sign-in background are Bonanza's own and may be published in the public repository — "publish them. it's ours". The 10 library photos carry an Unsplash licence record.
- **Housekeeping:** `generated_images/` added to .gitignore (local AI source images, never committed).
- **Owner:** Claude
- **Blocker:** none
- **Next:** live database update (0026, 0027) before the deploy; then deploy with Behrad's go.

- 17 December. Pushed [feat/pt11-DBA_Booking_Studio](https://github.com/behradm/daybound.co/tree/feat/pt11-DBA_Booking_Studio) and verified that the remote branch points to `7f6bfab`. Remote `main` stayed at `84d07ee`.
- 17 December. Committed locally as `7f6bfab`. App typecheck and 1,561 tests passed. CLI typecheck, 43 tests and build passed.
- Checked guest, event, embed and settings layouts on desktop and phone. Verified styling and profile changes persist, previews update, times open confirmation and Back restores the selected meeting. No live booking was submitted.
- Applied migrations `0026_profile_cards.sql` and `0027_booking_media.sql` locally. Apply pending D1 migrations before deploying the worker. Renumbered from 0025/0026 on merge to main, because part 9 already uses 0024_billing and 0025_consumer_contracts.
- Personalisation controls also work with the existing upload routes. Selecting library art leaves original uploads intact. Clearing the library choice restores an upload, if present. Uploads and deletes save separately from the design draft.

## Lessons

Keep a meeting’s native link as the fallback for availability. Size the inline embed preview for desktop before scaling it into the editor. On phones, keep the active section below the preview when a long preceding panel closes.
