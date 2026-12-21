---
date_created: 2026-12-17
date_edited: 2026-12-17T12:45
last_session_id: d0df318f-936f-4d2a-a830-bbd0730ed0ca
status: PROGRESS
series: daybound-booking-app
part: 8
lineage: ["DBA"]
progress:
  start_line: 72
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Built, Codex PASS, merged into local main (not pushed). Next: Behrad tries a real Face ID passkey on localhost.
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
  - dev-docs/2026_12_17-SCOPE-pt9-DBA_Stripe_Payments_And_Trial.md
  - dev-docs/2026_12_17-PROGRESS-pt10-DBA_Sign_In.md
  - dev-docs/2026_12_21-PROGRESS-pt13-DBA_Public_Holidays_And_Calendar_Sync.md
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

### 2026-12-17 — Claude (security hardening live)

- **State:** deployed
- **Changed:** fixes from dev-docs/evidence/pt8-DBA_Passkey_Sign_In/2026_12_17-Security_Review.md (commit 95ea0c0, merged 7ee568a): 15-minute recent sign-in for export, account deletion, API key creation and app grants ("Confirm it's you" then back to the action); owner emails on passkey add/remove, API key creation, app approval; "End all access" button (sessions + keys + app grants); passkey tests (renamed origin test, invalid signature, zero counter, concurrent challenge — no bug found); Content-Security-Policy-Report-Only header.
- **Proof:** tsc OK; 1525 tests pass on merged main; production version 27a115a5-8bcb-43f5-b0df-9b5a4c7402de; live /, /coming-soon, /login, /behrad/30-min, /imprint, /privacy, /features 200, /dashboard 302 signed out; report-only policy header present.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad tries "Confirm it's you" (export after 15 min) and the passkey test. Not changed, owner's call: email link alone still signs in. CI .github/workflows/ci.yml uses Node 20 while Wrangler needs 22+ (our GitHub login cannot push workflow files).

### 2026-12-17 — Claude (merge)

- **State:** merged into local main (not pushed, not deployed)
- **Changed:** branch feat/pt8-DBA_Passkey_Sign_In (a6cd7fb, 757bc74, f8ba85e) merged after Codex PASS. Agent's own decisions (not in the spec): adding/removing a passkey needs a sign-in from the last 15 minutes (rename doesn't); max 10 passkeys per account; prompts valid 5 minutes; sign-in tries capped per network (30 prompts, 20 attempts per 10 minutes); old Google/Microsoft sign-in links show "no longer available"; export lists passkey names and dates only. Local database migrated (0023_passkeys).
- **Proof:** typecheck 0; npm test 1473/1473; cli 43 + build; /login on localhost shows "Sign in with passkey" and no Google/Microsoft button. Codex verdict, verbatim:

```
=== CODEX VERDICT — ROUND 1 ===
VERDICT: PASS
OPEN ISSUES:
  None found in the 3-commit diff.
TEXT NOTES: None.
CHAIN CHECK: Typecheck passed; 1473 app tests and 43 CLI tests passed. Migration 0023 preserved all 27 existing tables in an upgrade probe. Real browser/device acceptance and live calendar OAuth remain unverified. Tests lack direct tampered-signature, zero-counter and concurrent-request checks; the “bad signature” test actually checks a wrong origin (test/workers/passkeys.test.ts:367).
=== END VERDICT ===
```
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad tries a real Face ID / Touch ID passkey on http://localhost:8787 (Settings → Account → Passkeys), then READY4QA.

### 2026-12-17 — Claude

- **State:** proposed (build started)
- **Changed:** pt8 scoped; agent sent to worktree pt8-DBA_Passkey_Sign_In.
- **Proof:** this document.
- **Owner:** Claude (agent)
- **Blocker:** none
- **Next:** build, tests, Codex review, merge into local main, Behrad tests on localhost.

## Lessons
