# Daybound release security review

17 December 2026 · local main · 2637035

**Recommendation — hold public signup.** Require recent authentication for sensitive actions and verify the actual release build. These are review recommendations. No compromise or working exploit was demonstrated.

## What customers can use

On this revision, signup starts with an email link. A user can then enroll a passkey. Subsequent login accepts either method. There is no Daybound password. Google and Microsoft calendar connections require a signed-in user. Separately, Daybound can authorize third-party apps such as MCP clients to access account data.

Email remains sufficient for account access even after passkey enrollment. This is passwordless, single-factor access. A recently completed email login meets the existing freshness rule. For enrolled users, prefer passkey confirmation for high-impact changes and design an explicit recovery path with notifications for lost devices. Decide whether email alone should remain sufficient for these changes. Never silently lock out email-only customers.

## Before opening signup

### 1. Require recent authentication for sensitive actions — high priority

A browser session can stay active for 30 days since renewal, up to 90 days total. Passkey addition and removal require a sign-in within 15 minutes. Account deletion checks the typed email and a form token. Export has a rate limit. API key issuance checks the form token and permitted scopes. App consent checks the requested permissions. These controls serve different purposes and do not establish that the account owner is still present. An unattended signed-in device leaves private data, account deletion and ongoing access at risk.

Apply the same server-side 15-minute rule before export, deletion, key issuance and new connected-app grants. Preserve form protections. Require explicit confirmation after reauthentication. Notify the owner of credential changes. Verify that an older session produces no download, deletion, key or grant, and that fresh confirmation works only for the same account.

Evidence — src/core/domain/auth-service.ts lines 17–20, src/http/passkey-routes.ts lines 232, 265 and 327, src/http/account-routes.ts lines 81 and 314, src/http/dashboard-routes.ts line 2541, src/http/oauth-routes.ts lines 377–394. See OWASP Authentication Cheat Sheet, Require Re-authentication for Sensitive Features.

### 2. Verify the release artifact — high priority

Local main was 66 commits ahead of the locally recorded origin/main. Remote and production parity are unknown. The pt8 merge note describes an undeployed merge. Verify the release SHA, D1 migration 0023, production origin, secret bindings and local inbox disabled in staging. Use synthetic accounts. Confirm a real passkey enrolls, signs in and stops working after removal. Confirm email recovery and Google/Microsoft calendar connection and disconnection without provider login. Check that two accounts cannot read or modify each other's calendars, exports, keys or grants. Retain the successful Worker test output against the release SHA.

The test named “bad signature” supplies a different origin (test/workers/passkeys.test.ts lines 367–375). Correct its description and add independent coverage for invalid signatures, synced credentials with zero counters and concurrent challenge consumption. This is a coverage gap. No signature bypass was demonstrated.

## Other priorities

- **Account recovery.** Sign out everywhere clears browser sessions. API keys and authorized apps have separate revocation controls. Explain this in Settings and provide a separate emergency action covering sessions, keys and app grants. Test each independently. See src/core/domain/auth-flows.ts lines 412–416 and src/http/dashboard-routes.ts lines 537, 2601 and 2619.
- **Sensitive URLs.** Login and guest management links carry credentials. Browser cache and referrer protections exist. Observability is enabled in wrangler.toml. Effective production logging and retention are unknown. Verify with synthetic records that edge logs, traces, error reports and analytics omit credentials and full link URLs. No leak was confirmed.
- **Browser protection.** The shared headers limit framing, with public embedding exceptions. They do not restrict script execution. Introduce a report-only script policy, migrate inline scripts to nonces or hashes and enforce after testing sign-in, dashboard and embeds. This is defense in depth. See src/http/security-headers.ts.
- **Build and dependencies.** CI specifies Node 20 while the locked Wrangler requires Node 22 or newer. Align CI and local builds on Node 24. The 16 December review records a deferred Satori advisory. Recheck the release lockfile and document the upgrade or risk decision. No fresh package advisory scan was completed.

## Evidence and limits

TypeScript passed. 937 core tests across 54 files and 43 CLI tests across three files passed on Node 24.22.0. Full suite startup failed when the sandbox denied a local listener on 127.0.0.1 (EPERM) on Node 20 and 24. Earlier pt8 records report 1,473 application tests passing. That result was not reproduced in this review.

Reviewed selected authentication, authorization, account, OAuth, header and configuration controls, existing tests and prior QA notes. No live probing, real customer data access, production settings inspection, device acceptance or independent penetration test. This review does not certify the deployment. No application changes were made.
