---
date_created: 2026-12-17
date_edited: 2026-12-17T12:00
last_session_id: d0df318f-936f-4d2a-a830-bbd0730ed0ca
status: PROGRESS
series: daybound-booking-app
part: 8
lineage: ["DBA"]
progress:
  start_line: 70
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Build started 17.12.2026 by an agent in worktree pt8-DBA_Passkey_Sign_In. Not merged.
executive_summary: >
  Daybound signs people in only by email link or passkey (Face ID, fingerprint, device PIN).
  The "Continue with Google / Microsoft" sign-in buttons go; connecting a calendar stays.
problem: >
  Behrad decided sign-in is email and passkey only. Today the sign-in page shows
  "Continue with Google / Microsoft" automatically for every calendar provider that has keys,
  and Daybound has no passkey support at all.
evidence: >
  src/http/pages/dashboard.ts loginPage() renders one identity button per provider from
  ports.calendars.available() (src/http/dashboard-routes.ts:336). grep for webauthn/passkey in
  src, test and docs: no hits (17.12.2026). Cloudflare offers passkeys only as a Cloudflare Access
  (Zero Trust) identity provider for an organisation's own staff, not for a public app's customers
  (cloudflare-docs: cloudflare-one/integrations/identity-providers/passkeys.mdx). SimpleWebAuthn
  server supports Cloudflare Workers (its README).
solutions: >
  Build passkeys into Daybound with @simplewebauthn/server and @simplewebauthn/browser; store
  credentials in D1; remove identity sign-in through Google and Microsoft.
related_files:
  - dev-docs/2026_12_16-READY4QA-pt1-Daybound_Booking_App.md
  - dev-docs/2026_12_16-READY4QA-pt4-DBA_MCP_Settings_And_Bookings.md
  - dev-docs/2026_12_16-READY4QA-pt5-DBA_App.md
  - dev-docs/2026_12_16-PROGRESS-pt6-DBA_Prelaunch_QA.md
claude_plans: []
tags: [dev-docs, sign-in, passkeys, security]
---

# pt8: DBA_Passkey_Sign_In

> Daybound signs people in only by email link or passkey. The Google and Microsoft sign-in buttons go; connecting a calendar stays.

## Scope

In scope:
1. Passkeys: a signed-in user adds, names and removes passkeys in Settings (Account). Sign-in page gets "Sign in with passkey" (and browser autofill of passkeys where supported).
2. Email link stays: first sign-up, new devices, recovery. A passkey never replaces the account's email.
3. Remove identity sign-in through Google and Microsoft: no buttons, `/auth/{google,microsoft}/start?purpose=identity` and the identity callbacks refuse. Calendar connect (`purpose=calendar`) unchanged.
4. Passkeys bound to the site's own address (from BASE_URL): localhost passkeys don't carry over to daybound.co; that is expected.
5. Tests for every new route; docs page and self-hosting guide updated (identity redirect URIs no longer needed).

Out of scope: billing, admin logo bug (pt6), legal pages, deploy.

Acceptance:
- On http://localhost:8787: sign up by email, add a passkey, sign out, sign in with the passkey, remove it.
- No Google/Microsoft sign-in button even with calendar keys set.
- typecheck, full npm test and the cli suite pass. Codex reviews before merge.

## Context

### Evidence
See frontmatter `evidence`.

### Decisions
- 17.12.2026, Behrad: "we do only provide email sign in and pass key".
- 17.12.2026, Behrad: "ok" to building passkeys now as a new pt.

## Progress

### 2026-12-17 — Claude

- **State:** proposed (build started)
- **Changed:** pt8 scoped; agent sent to worktree pt8-DBA_Passkey_Sign_In.
- **Proof:** this document.
- **Owner:** Claude (agent)
- **Blocker:** none
- **Next:** build, tests, Codex review, merge into local main, Behrad tests on localhost.

## Lessons
