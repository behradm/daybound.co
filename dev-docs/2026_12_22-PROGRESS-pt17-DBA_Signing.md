---
date_created: 2026-12-22
date_edited: 2026-12-28T13:26
last_session_id: ec2e6e40-fdf7-4158-972e-21d0cd0596f2
status: PROGRESS
series: daybound-booking-app
part: 17
lineage: ["DBA"]
progress:
  start_line: 93
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    The build branch, the design branch and the newest main are combined on feat/pt17-DBA_Signing. All tests pass.
    The combined version is only on this Mac: not pushed, not on staging, not live. Staging stays free for the
    calendar (Behrad, 28.12.2026). Next: Behrad tries the combined version on localhost.
executive_summary: >
  Daybound can send contracts: upload a PDF, place the fields, send it, people sign, everyone gets
  a sealed copy. A meeting type can send one by itself after the meeting and ask for an ID next.
problem: >
  Daybound only books meetings. Its users still need DocuSign for the NDA that follows an intro call.
evidence: >
  Scope and research in pt16. Build checked by tests on the real database engine and by walking
  the whole flow in a browser.
solutions: >
  Built inside Daybound on its own database, storage, queue and scheduled job, with LibPDF for the seal.
related_files:
  - dev-docs/2026_12_22-READY4QA-pt22-DBA_Note_Taker.md
  - dev-docs/2026_12_22-SCOPE-pt21-DBA_Trusted_Contract_Seal.md
  - dev-docs/2026_12_22-SCOPE-pt16-DBA_Signing_And_Note_Taker.md
  - dev-docs/2026_12_16-READY4QA-pt4-DBA_MCP_Settings_And_Bookings.md
  - dev-docs/2026_12_17-PROGRESS-pt12-DBA_Polls.md
  - dev-docs/2026_12_16-READY4QA-pt1-Daybound_Booking_App.md
  - dev-docs/transcripts/2026_12_22-PROGRESS-pt17-DBA_Signing-transcrpt.md
  - dev-docs/lessons.md
claude_plans: []
tags: [dev-docs, signing, contracts, mcp]
---

# pt17: DBA_Signing

> Daybound can send contracts: upload a PDF, place the fields, send it, people sign, everyone gets a sealed copy. A meeting type can send one by itself after the meeting and ask for an ID next.

## Scope

**Objective:** version 1 of Daybound's signing leg, as agreed by Behrad on 22.12.2026 (split in pt16).

**In version 1:**
- Upload PDFs (up to 5 in 1 contract), place 10 kinds of fields, send now or later.
- Signers, approvers and people who only get a copy; in order or all at once.
- Templates, reminders, deadline, decline with a reason, cancel, correct a signer.
- Type, draw or upload a signature. Optional access code or emailed one-time code.
- Sealed PDF, signing certificate, history, public check page.
- Files asked from a signer after signing, private and deleted automatically.
- Meeting type sends a contract right after booking or when the meeting ends; stop it for 1 meeting.
- Pasted Stripe or PayPal payment link.
- Contracts in the MCP connection, 3 webhook events, account export and deletion.
- Added on 22.12.2026 at Behrad's request: templates shared with a team, contracts through the plain API, automatic deletion of finished contracts.

**Not in version 1 (Behrad):** signing languages, Word files, web forms, built-in Stripe, bulk sending, signing inside another website, qualified signatures. Big-company parts are out for now.

**Done when:** Codex passes the build, Behrad has tried it, and it is live.

## Context

Worktree: `/Users/abm/CascadeProjects/daybound.co-worktrees/pt17-DBA_Signing`, branch `feat/pt17-DBA_Signing`.

### Evidence
- Code: `src/core/domain/signing.ts`, `src/core/signing/`, `src/adapters/signing.ts`, `src/adapters/d1/signing.ts`, `src/http/signing-routes.ts`, `src/http/contracts-dashboard.ts`, `src/http/pages/signing.ts`, `src/http/mcp/tools-signing.ts`, `assets/daybound/contract-*.js`, `migrations/0032_signing.sql`.
- Tests: `test/core/signing.test.ts`, `test/core/signing-pdf.test.ts`, `test/workers/signing.test.ts`, `test/workers/signing-mcp.test.ts`.

### Decisions
Behrad's decisions are in pt16. **Assumed by Claude, not confirmed:**
1. The page is called "Contracts".
2. Uploaded files are deleted after 30 days unless the sender picks 7, 90 or 365.
3. The automatic contract goes out up to 5 minutes after the booking or the meeting's end.
4. A returning guest gets the contract again for each new booking.
5. (Now decided, see below.)
6. Names and answers: Latin, Greek and Cyrillic letters only.
7. At most 60 contracts sent per hour per account.
8. Only the owner changes a shared template. Teammates can open, send and copy it, as long as both are in the team.
9. The plain API sends contracts from templates only; fields are placed in the dashboard.
10. Automatic deletion is 1 rule for the whole account, off unless switched on: 90 days, 1, 2, 3, 6 or 10 years. It covers signed, declined, cancelled and expired contracts. After a change nothing is deleted for 7 days.

**Decided by Behrad, 22.12.2026:** version 1 launches with Daybound's own seal, which PDF readers call "unknown". A seal Adobe trusts comes when there is demand (pt21). It needs extra work: such certificates do not come as a file, so they do not fit today's setting.

**Needed before it goes live (none done yet):**
1. Seal real contracts on staging and compare how the pages look.
2. Confirm the Cloudflare account is on the paid Workers plan.
3. A lawyer reads the legal wording, including the sentence people agree to when signing.
4. Create the seal certificate for each environment (`scripts/make-seal-cert.sh`) and set its 2 secrets.

## Progress

### 2026-12-28 — Claude

- **State:** tested (locally)
- **Decided by Behrad:** combine the signing branches, but keep them off staging for now, so staging stays free for calendar changes. The live site keeps only the calendar for now.
- **Changed:** `feat/pt17-DBA_Signing_Design` and `origin/main` (`bdef77b`) are merged into `feat/pt17-DBA_Signing` at `4d0bab3`, without conflicts. Not pushed.
- **Proof:** 2066 of 2066 tests pass, typecheck and `cli/` checks clean. The combined version was not walked in a browser.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad tries it on localhost.

### 2026-12-22 (night) — Claude

- **State:** tested (locally), running on http://localhost:8787
- **Decided by Behrad:** no staging for now; staging stays free for launching the booking app. He looks at signing on localhost.
- **Changed:** the build and a merge with main (`1e374b9`) are committed on `feat/pt17-DBA_Signing` and pushed to GitHub on Behrad's go. Contracts now sits in the new bottom menu with its own icon.
- **Proof:** 2028 of 2028 tests pass, typecheck and `cli/` checks clean, team sharing and the deletion setting walked in a browser. Staging was only read; nothing was deployed.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad tries it on localhost.

### 2026-12-22 (evening) — Claude

- **State:** tested (locally)
- **Changed:** the 3 added features are built in the same worktree: `migrations/0033_signing_teams_and_deletion.sql`, `src/http/api/contracts.ts`, plus the signing files above.
- **Proof:** 2000 of 2000 tests pass, typecheck clean, `cli/` checks pass. Sharing and the deletion setting walked in a browser on this Mac; the API and the deletion itself are covered by tests only.
- **Codex:** round 4 PASS, no open issues. Codex read the tests but did not run them.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad tries it. Then commit, bring in the newer main, and do the 4 checks under "Needed before it goes live".

### 2026-12-22 — Claude

- **State:** tested (locally)
- **Changed:** version 1 built in the worktree. Codex reviewed it in 3 rounds: 6 issues, 5 fixed, 1 settled by moving the staging check to before launch. Last verdict: PASS.
- **Proof:** 1995 of 1995 tests pass, typecheck clean, the whole flow walked in a browser on this Mac. Review log: `dev-docs/transcripts/2026_12_22-PROGRESS-pt17-DBA_Signing-transcrpt.md`. Codex read the database tests but could not run them.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad tries it. Then commit, bring in the newer main (pt15), and do the 4 checks under "Needed before it goes live".

Also changed for the whole app: `wrangler.toml` now shrinks the code on deploy (`minify`), which keeps it under the free plan's 3 MB (2.8 MB).

## Lessons

See `dev-docs/lessons.md`.
