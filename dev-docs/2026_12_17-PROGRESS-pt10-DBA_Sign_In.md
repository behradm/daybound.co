---
date_created: 2026-12-17
date_edited: 2026-12-17
last_session_id: 6b2305df-49e0-83eb-ad7f-73c0a711c074
status: PROGRESS
series: daybound-booking-app
part: 10
lineage: ["DBA"]
progress:
  start_line: 52
  start_heading: "## Progress"
  updated_by: Codex
  summary: >
    Pushed a89a99e to GitHub on feat/pt10-DBA_Sign_In. No merge or deployment.
executive_summary: >
  Personalise the sign-in page with a live local clock, five backgrounds, four clock faces and a private photo preview.
problem: >
  The old login card gave no sense of the visual choices available on Daybound booking pages.
evidence: >
  Behrad shared the existing sign-in page on 17 December and asked for more room for self-expression.
solutions: >
  Use a shared responsive layout for email, passkeys, reauthentication, the inbox notice and link confirmation.
  The clock expands independently. Browser preferences hold only built-in design choices.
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
  - dev-docs/2026_12_17-PROGRESS-pt11-DBA_Booking_Studio.md
  - dev-docs/2026_12_21-PROGRESS-pt14-DBA_Public_Holidays_And_Calendar_Sync.md
claude_plans: []
tags: [dev-docs, sign-in, personalisation]
---

# pt10 DBA_Sign_In

## Scope

Keep sign-in quick. Let people change their clock without entering an email or loading account data.
The sign-in routes, passkey scripts, one-time link protections and signup policy stay intact.

## Context

The local checkout of main at `a21641a` includes the pt8 security changes and the first pt9 pricing change.
The worktree is `.claude/worktrees/pt10-DBA_Sign_In` on `feat/pt10-DBA_Sign_In` in the separate local repo `.claude/worktrees/daybound.git`.
Its commit `a89a99e` is one commit ahead of that main. The alternative handoff patch `.claude/worktrees/pt10-design.patch` passes `git apply --check` against that base.

## Progress

- 17 December. Pushed [feat/pt10-DBA_Sign_In](https://github.com/behradm/daybound.co/tree/feat/pt10-DBA_Sign_In) and verified that the remote branch points to `a89a99e`. Remote `main` stayed at `84d07ee`.
- 17 December. Built and committed locally. App typecheck and all 1,527 tests passed. CLI typecheck, 43 tests and build passed.
- Checked phone, tablet and desktop layouts, clock controls, Escape, persistence and the local inbox notice.
- Tested PNG decoding, scaling and clearing the input in Chrome with a generated in-memory file. The browser extension could not automate the native file chooser. A real device passkey was outside this visual review.
- Review at [local sign-in](http://localhost:8790/login). This isolated development server allows new addresses at example.com. Try `you@example.com` and open the [local inbox](http://localhost:8790/dev/inbox). No email leaves the machine.
- On a phone, expand the artwork to change it. Select a photo and switch to another print or leave. Only the built-in choices should survive.

## Lessons

Keep private artwork outside every form. Clear the canvas on page exit so going back on a shared browser restores the previous print.
