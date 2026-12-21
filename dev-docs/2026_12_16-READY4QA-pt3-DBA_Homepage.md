---
date_created: 2026-12-16
date_edited: 2026-12-17T12:00
status: READY4QA
series: daybound-booking-app
part: 3
lineage: ["DBA"]
progress:
  start_line: 72
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Merged into local main and all tests pass (1427/1427). Not pushed, not deployed.
    Next: Behrad QA on localhost.
executive_summary: >
  Introduce Daybound through a booking page visitors can try.
problem: >
  The default homepage sells the upstream project to developers. People who want
  a booking link need to see the guest experience and find their way to sign-up.
evidence: >
  The previous landingPage() on main 78e8f5c led with Cloudflare and GitHub.
  Behrad supplied a poster reference and requested the homepage separately from pt2.
solutions: >
  Show full-screen photo, video and graphic styles, five interactive embed
  formats and both annual plans. Compare with Calendly and TimeTuna.
  Keep the real demo separate and respect the instance sign-up policy.
related_files:
  - dev-docs/2026_12_16-READY4QA-pt5-DBA_App.md
  - dev-docs/2026_12_16-READY4QA-pt4-DBA_MCP_Settings_And_Bookings.md
  - dev-docs/2026_12_16-READY4QA-pt1-Daybound_Booking_App.md
  - dev-docs/2026_12_16-READY4QA-pt2-DBA_Looks_And_Embeds.md
  - dev-docs/lessons.md
  - dev-docs/2026_12_17-SCOPE-pt9-DBA_Stripe_Payments_And_Trial.md
  - dev-docs/2026_12_21-PROGRESS-pt13-DBA_Public_Holidays_And_Calendar_Sync.md
claude_plans: []
tags: [dev-docs, daybound, homepage, design]
---

# pt3: DBA_Homepage

> Introduce Daybound through a booking page visitors can try.

## Scope

Build the public marketing homepage at `/` for solo businesses and small teams.
Visitors should understand the product, try a guest interaction and reach sign-up
on phone and desktop. Preserve the admin-selected directory, the real demo when
configured, analytics consent settings and legal links. No dashboard or booking edits.

## Context

### Evidence

Pt1 established the booking flow. Pt2 covers the actual looks and embeds.
The marketing page shares helpers with documentation and the comparison page.

### Decisions

- Behrad requested a separate Daybound homepage using the supplied graphic direction.
  Keep the third-party poster reference outside the repo.
- Behrad approved “Scheduling, as personal as you are.”, the interactive
  styles and embed demos, and a comparison with Calendly and TimeTuna.
- Behrad set Solo at €3/month (€36/year) and Team at €6/month (€72/year
  for up to six people), billed annually. Both include all features and a
  14-day trial. This replaces the earlier plan for a free first cohort.
- Codex chose Bloom Studio as a fictional host, generated the architectural
  photo and rendered the ribbon and sunset videos. The five demo treatments
  illustrate customisation. The ten ready-made designs belong to pt2.
- Competitor figures checked on 16 December 2026 against
  [Calendly](https://calendly.com/pricing) and [TimeTuna](https://timetuna.com/).
  The table keeps the published currencies and names the paid plans used.
  An unverified feature gets a dash. Recheck prices before publication.

## Progress

### 2026-12-17 — Claude

- **State:** merged into local main (not pushed, not deployed)
- **Changed:** Branch feat/pt3-DBA_Homepage (2eabf3a) merged into local main. Renamed to READY4QA.
- **Proof:** on main 1aaae85: typecheck 0; npm test 1427/1427 (core 907, workers 520 incl. the database tests); cli 43 pass + build.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad's QA on http://localhost:8787

### 2026-12-16 — Codex

- **State:** Pushed to feat/pt3-DBA_Homepage. No merge or deployment.
- **Changed:** Published only the 26 homepage files on remote main 84d07ee. Kept the five local documentation commits and the unprocessed photo out of this branch.
- **Proof:** GitHub commit 2eabf3ae60ac67d78b31c7e25cf55ce241e2a433 has the same tree as the isolated local build. Verified the remote head and 23 additions plus 3 edits. Both typechecks, 774 core tests, 43 CLI tests, CLI build and 17 route checks passed.
- **Owner:** Codex
- **Blocker:** Local main still shows the homepage changes because its Git metadata is read-only. Workers tests require a local socket.
- **Next:** Check the Workers suite and integrate with the app branch before release.

### 2026-12-16 — Codex

- **State:** Revised site ready for local review. No commit, push or deployment.
- **Changed:** Full-screen demo with five styles, two silent loops and a sample
  website with five ways to open the calendar. Selected styling carries into
  the site. Added Solo and Team pricing and a sourced comparison. Removed
  the upstream free-forever pitch from the Calendly comparison route.
- **Proof:** Browser checks passed at 18 widths from 320 to 1920px. Verified
  video playback, full-screen state, all five embed flows, sign-up navigation
  and the comparison link. No browser errors. Both typechecks, 774 core tests,
  43 CLI tests, CLI build and 17 in-process route checks passed.
- **Owner:** Codex
- **Blocker:** Workers tests still fail to start because this environment
  refuses the local listener (EPERM). Git metadata remains read-only.
- **Next:** Verify alongside pt2 before publishing. Trial links lead to /login.
  Plan selection, billing, trial expiry and the six-person cap are not enforced
  by this homepage. Run the Workers suite in a socket-enabled environment.

### 2026-12-16 — Codex

- **State:** Implemented locally on main, uncommitted and unpublished.
- **Changed:** Replaced the upstream homepage with a Daybound booking preview,
  five original backgrounds including a 10-second video, setup walkthrough,
  features, FAQs and sign-up links. The sample uses local dates and never sends
  a booking request. The artwork and new mark are homepage proposals, independent
  of pt2. Kept the admin directory, configured live demo and shared docs layout.
- **Proof:** Both typechecks, 772 core tests, 43 CLI tests and the CLI build passed.
  An in-process router check passed 17 requests including seven sign-up settings.
  Checked 11 viewport widths from 320 to 1680px. Verified switching all five
  backgrounds with the chosen time intact, video controls, mobile menu, week
  changes, setup steps, FAQ and the link to /login. No browser errors observed.
- **Owner:** Codex
- **Blocker:** Git could not create the worktree in this sandbox. The full
  Workers suite could not listen on 127.0.0.1 (EPERM).
- **Next:** Review the homepage and run npm test where local sockets are available
  before committing. Coordinate shared router and documentation edits with pt2.

### 2026-12-16 — Codex

- **State:** proposed
- **Changed:** Scoped the homepage separately from the concurrent pt2 work.
- **Proof:** Read both parts, the homepage route and landing page tests at 78e8f5c.
- **Owner:** Codex
- **Blocker:** Git metadata is read-only here, preventing creation of the feature worktree.
- **Next:** Implement locally in dedicated homepage files and check both layouts.

## Lessons

See dev-docs/lessons.md on clipping artwork and constraining the embed preview on tablets.
