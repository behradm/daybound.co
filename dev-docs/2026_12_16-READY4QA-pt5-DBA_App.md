---
date_created: 2026-12-16
date_edited: 2026-12-17T12:00
status: READY4QA
series: daybound-booking-app
part: 5
lineage: ["DBA"]
progress:
  start_line: 56
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Merged into local main and all tests pass (1427/1427). Not pushed, not deployed.
    Next: Behrad QA on localhost.
executive_summary: >
  Give the host dashboard the homepage’s visual identity and a dedicated place for navigation.
problem: >
  Up to ten links share the header with the brand and sign-out. Hosts have to scroll to see upcoming bookings.
evidence: >
  Git worktree list on 16.12.2026 showed the combined pt2 checkout, its two
  component checkouts and pt4. None was dedicated to the next app work.
solutions: >
  Group the links in a responsive sidebar and bring booking links and the agenda together on the overview.
related_files:
  - dev-docs/2026_12_16-READY4QA-pt2-DBA_Looks_And_Embeds.md
  - dev-docs/2026_12_16-READY4QA-pt3-DBA_Homepage.md
  - dev-docs/2026_12_16-READY4QA-pt4-DBA_MCP_Settings_And_Bookings.md
  - dev-docs/2026_12_16-READY4QA-pt1-Daybound_Booking_App.md
  - dev-docs/lessons.md
  - dev-docs/2026_12_17-SCOPE-pt9-DBA_Stripe_Payments_And_Trial.md
  - dev-docs/2026_12_21-PROGRESS-pt14-DBA_Public_Holidays_And_Calendar_Sync.md
claude_plans: []
tags: [dev-docs, daybound, app]
---

# pt5: DBA_App

> Give the host dashboard the homepage’s visual identity and a dedicated place for navigation.

## Scope

Redesign the signed-in dashboard using the Daybound artwork, typography and controls from pt3.
Keep the pt2 booking and embed flows, permission checks, no-script navigation and form behaviour.
Leave the pt2 and pt4 checkouts alone. Keep the canonical project notes in the main checkout.

## Context

### Evidence

Pt2 combines booking page looks and embeds. Pt3 owns the marketing pages.
Pt4 owns the MCP settings and bookings work.

### Decisions

- Behrad chose a separate app worktree based on pt2 on 16.12.2026.
- Use only the committed pt2 baseline. Preserve changes in all other checkouts.

## Progress

### 2026-12-17 — Claude

- **State:** merged into local main (not pushed, not deployed)
- **Changed:** Branch feat/pt5-DBA_App (eb6a801) merged into local main as 6d58e1f; pt4 Connected apps re-added to the redesigned API keys page. Renamed to READY4QA.
- **Proof:** on main 1aaae85: typecheck 0; npm test 1427/1427 (core 907, workers 520 incl. the database tests); cli 43 pass + build.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad's QA on http://localhost:8787

### 2026-12-16 — Codex

- **State:** Pushed to [feat/pt5-DBA_App](https://github.com/behradm/daybound.co/commit/eb6a8012cca689d5e6e25f676f8b001c270f9691). No merge or deployment.
- **Changed:** GitHub main was at 84d07ee. The GitHub API published the 55 pt2 dependency
  files as 0e301ab, then the 23 app files as eb6a801. Local Git could not reach GitHub.
  The local pt5 worktree retains commit 228244c on 5dac5cb with the original pt2 history.
- **Proof:** Verified both GitHub trees against local Git excluding dev-docs, then checked
  the remote branch head and both file lists. Both typechecks, 861 core tests, 43 CLI
  tests, CLI build and whitespace checks passed.
- **Owner:** Codex
- **Blocker:** Workers could not listen on 127.0.0.1 (EPERM).
- **Next:** For integration onto a branch that already includes pt2, apply only the app
  commit once. Run the Workers suite against D1 before release.

### 2026-12-16 — Codex

- **State:** Settings redesigned locally in pt5. Uncommitted and unpublished.
- **Changed:** Split the long form into Profile, Appearance, Notifications and
  Account. Each section has a direct link. Profile shows the guest-facing
  identity and the booking link. Appearance keeps the desktop or phone preview
  alongside five expandable groups. Moved the morning email into a separate
  form so profile saves leave its hour unchanged. Validation reopens the
  affected section. Link changes and account deletion keep their warnings.
- **Proof:** Typecheck, 861 core tests and 211 in-memory requests passed
  (84 settings requests, 127 wider dashboard requests). Checked layouts
  from 320 to 1440 pixels, browser Back, draft retention, direct links,
  phone preview, chat service switching and invalid link and video responses.
- **Owner:** Codex
- **Blocker:** The Workers test runner could not listen on 127.0.0.1 (EPERM).
  The in-memory checks used fake storage.
- **Next:** Review http://localhost:8787/dist/pt5/settings with sample data
  and form submissions disabled. Run the new digest persistence test and
  the rest of the Workers suite against D1 before release.

### 2026-12-16 — Codex

- **State:** Implemented in the pt5 worktree. Local, uncommitted and unpublished.
- **Changed:** Replaced the host navigation strip with a grouped sidebar and
  a mobile menu. Added original sunrise artwork, the host’s local date, a link
  to their published page and event links with copy and secondary actions.
  The overview links to the pt2 appearance panel and embed builder. The agenda
  and booking list share the same host-local date treatment. Light is the default.
  A footer toggle saves the dark theme on this browser. Guest pages keep their own looks.
- **Proof:** Both typechecks, 858 core tests, 43 CLI tests, CLI build, Git whitespace
  check and 127 in-memory HTTP requests with 1,101 assertions passed. The in-memory
  checks covered access by role, session expiry, CSRF and logout. Checked the
  overview at 18 browser widths from 320 to 1680 pixels. Tested the mobile menu,
  disclosures, Escape, copy feedback, theme persistence and onboarding.
- **Owner:** Codex
- **Blocker:** The environment refused the loopback listener for Wrangler and the
  Workers suite (EPERM). No live D1 test. The chat could not attach to this worktree.
- **Next:** Review the local sample at http://localhost:8787/dist/pt5/ while the
  original dev server runs. The 53 static samples in the main checkout’s ignored
  assets/dist/pt5 use fictional data and block form submissions. Exclude those
  files from any local deployment. Test against D1 in pt5 before publishing.


### 2026-12-16 — Codex

- **State:** In progress on feat/pt5-DBA_App.
- **Changed:** Created .claude/worktrees/pt5-DBA_App from the combined pt2 branch and installed dependencies in both packages.
- **Proof:** Verified HEAD 5dac5cbbb29f952b48ce58d0790a12e60d4925f1, typecheck and all 853 baseline core tests.
- **Owner:** Codex
- **Blocker:** Main Git metadata and the sibling location were read-only. This checkout uses .claude/worktrees/daybound.git and local-source for the original repo. The chat could not attach automatically.
- **Next:** Work directly in pt5, replace the horizontal navigation and verify the host experience across screen sizes.

### 2026-12-16 — Codex

- **State:** Scoped.
- **Changed:** Allocated pt5 and linked it to the other four parts.
- **Proof:** Checked the worktree list and branch heads.
- **Owner:** Codex
- **Blocker:** The main checkout's Git metadata is read-only in this session.
- **Next:** Create the app worktree and verify that it starts at the same commit as pt2.

## Lessons

See dev-docs/lessons.md.
