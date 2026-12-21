---
date_created: 2026-12-16
date_edited: 2026-12-17T14:30
last_session_id: d0df318f-936f-4d2a-a830-bbd0730ed0ca
status: PROGRESS
series: daybound-booking-app
part: 6
lineage: ["DBA"]
progress:
  start_line: 68
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Walkthrough done and merged. Admin logo leak fixed 17.12.2026: the instance company logo and brand
    no longer head any team page, team list or team social card (committed on the pt6 branch, not merged).
executive_summary: >
  Check every Daybound function end to end on the merged version before it goes live,
  then connect Google Calendar and Microsoft so calendars can be tested too.
problem: >
  Parts 1–5 were built and tested separately; together they have only passed automated
  tests. Calendar connections cannot be tested without Google and Microsoft app keys.
evidence: >
  main 6d58e1f: typecheck 0, npm test 1388/1388, cli 43 + build. No GOOGLE_* or
  MICROSOFT_* values in .dev.vars. Meeting location types today: google_meet,
  custom_link, phone, in_person (src/core/domain/types.ts:145) — no Teams link.
solutions: >
  PROGRESS → agent walkthrough in Playwright (desktop + iPhone 15 profile), fixes with
  tests on feat/pt6-DBA_Prelaunch_QA; then Google/Microsoft keys; then go live.
related_files:
  - dev-docs/2026_12_17-PROGRESS-pt8-DBA_Passkey_Sign_In.md
  - dev-docs/2026_12_16-READY4QA-pt1-Daybound_Booking_App.md
  - dev-docs/2026_12_16-READY4QA-pt2-DBA_Looks_And_Embeds.md
  - dev-docs/2026_12_16-READY4QA-pt3-DBA_Homepage.md
  - dev-docs/2026_12_16-READY4QA-pt4-DBA_MCP_Settings_And_Bookings.md
  - dev-docs/2026_12_16-READY4QA-pt5-DBA_App.md
  - dev-docs/2026_12_17-SCOPE-pt9-DBA_Stripe_Payments_And_Trial.md
  - dev-docs/2026_12_21-PROGRESS-pt14-DBA_Public_Holidays_And_Calendar_Sync.md
claude_plans: []
tags: [dev-docs, qa, launch]
---

# pt6: DBA_Prelaunch_QA

> Check every Daybound function end to end on the merged version before it goes live, then connect Google Calendar and Microsoft so calendars can be tested too.

## Scope

**Objective:** "go through the app make sure all the functions working. next steps i'd like to push it live and test it on prod." and "we need to connect google calendar and microsoft teams. to be able to test the app … test the app and make sure functions can be checked now checked." (Behrad, 16.12.2026)

**In scope:** every function testable without Google/Microsoft keys; bug fixes with tests; then Google and Microsoft calendar connect once keys exist.
**Not in scope:** new features.
**Done when:** walkthrough table all pass or fixed; calendar connects tested with real keys.

## Context

pt3 (homepage) and pt5 (dashboard redesign) came from origin/feat/pt3-DBA_Homepage (2eabf3a) and origin/feat/pt5-DBA_App (0e301ab, eb6a801), merged into local main 16.12.2026 with pt2 + pt4; conflicts in booking.ts, dashboard-routes.ts, dashboard.ts resolved (pt5 versions, pt4's Connected apps list re-added).

### Evidence

- To come: `dev-docs/evidence/pt6-DBA_Prelaunch_QA/2026_12_16-Walkthrough.md`.

### Decisions

| Decision | By | Why |
|---|---|---|
| Merge the design branches back to local, check every function, then go live | Behrad, 16.12.2026 | quoted in Scope |

**Open:** Microsoft — Daybound connects Outlook / Microsoft 365 calendars, but has no "Microsoft Teams link" meeting location (only Google Meet, own link, phone, in person). Asked Behrad.

## Progress

### 2026-12-17 — Claude (legal pages)

- **State:** deployed (worker version 1abbdf68-6389-49ff-8a1e-6bbcea67f8d3), live pages checked
- **Changed:** operator = Bonanza Design GmbH (Behrad, 17.12.2026; details copied from bonanza-studios.com/imprint). New /imprint and /dpa (GDPR Art. 28, host = controller); privacy rewritten (controller, passkeys, uploads, connected apps, page views deleted after 3 months, legal bases, Cloudflare/Google US transfers, right to object, complaint to the Berlin authority); terms: German-law liability clause, DPA bound in, consumer home-law sentence, accepted at account creation; sign-in page "By continuing you agree" notice; booking pages always link Privacy · Imprint and show a privacy notice above Confirm booking. Optional LEGAL_* settings, production values in [env.production.vars]. Commits 283d7ae, d697100 (branch feat/pt6-DBA_Prelaunch_QA, fast-forwarded into main). 1485 tests pass.
- **Proof:** legal-advisor review (agent) → "publish after fixes", all 7 fixes applied; cookie item 8 checked live: no Set-Cookie on booking page or home. Live: /imprint, /privacy, /terms, /dpa, /login, /behrad/30-min all 200; imprint shows HRB 240659 B; booking page links /imprint.
- **Assumed by Claude, not decided by Behrad:** phone on imprint; Berlin courts for business customers; not for under 16; no consumer arbitration; 30-day subprocessor notice and 48-hour breach notice promised in the DPA.
- **Owner:** Behrad
- **Blocker:** none. A German IT lawyer should check the texts before Google verification.
- **Next:** Behrad reads the live pages.

### 2026-12-17 — Claude (Microsoft app)

- **State:** verified — Behrad connected a Microsoft calendar on daybound.co and booked a test: "works" (17.12.2026)
- **Changed:** Entra app `Daybound` registered in Behrad's own directory "Default Directory" (behradbonanza.onmicrosoft.com) — NOT the Service Box or Contour client directories he is a guest in. Account types: Any Entra ID Tenant + Personal Microsoft accounts. Web redirect URIs `https://daybound.co/auth/microsoft/callback/calendar` and `http://localhost:8787/auth/microsoft/callback/calendar`. Delegated Graph permissions Calendars.ReadWrite, offline_access (+ default User.Read). Client secret `Daybound`, 730 days → expires around 17.12.2028; renew before then or Outlook connections stop. Values typed by Behrad into `~/.daybound-production-secrets.env`; first paste had Value and Secret ID swapped, fixed; pair verified with a client-credentials token request (HTTP 200, values never printed); uploaded with `wrangler secret bulk --env production` (8 secrets).
- **Owner:** Behrad
- **Blocker:** none. Publisher verification (Microsoft partner account) still to do before strangers see "unverified" on consent.
- **Next:** Behrad connects an Outlook/Microsoft 365 calendar at Dashboard → Calendars.

### 2026-12-17 — Claude (Google Calendar app)

- **State:** verified — Behrad connected his Google Calendar on daybound.co and booked a test: "done works like a charm" (17.12.2026)
- **Changed:** Behrad created Google Cloud project `Daybound` under behrad@bonanza.design: Google Calendar API enabled; Google Auth Platform branding (app name Daybound, home https://daybound.co, privacy /privacy, terms /terms, authorized domain daybound.co), audience External, test users behrad@ and jarek@bonanza.design; scopes calendar.freebusy, calendar.events, calendar.calendarlist.readonly; Web client `Daybound` with redirect URIs `https://daybound.co/auth/google/callback?purpose=calendar` and `http://localhost:8787/auth/google/callback?purpose=calendar`. Behrad typed the client ID and secret into `~/.daybound-production-secrets.env` himself; `wrangler secret bulk --env production` uploaded them (values never printed).
- **Proof:** `wrangler secret list --env production` shows GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET; /login still shows passkey only.
- **Owner:** Behrad
- **Blocker:** none. App is unverified (warning screen, 100 test users max) until Google verification.
- **Next:** Behrad connects his Google Calendar at Dashboard → Calendars; then Microsoft Entra app; then Google verification (needs daybound.co domain proof in Search Console and a demo video).

### 2026-12-17 — Claude (sign-up list)

- **State:** deployed
- **Decision (Behrad, 17.12.2026):** "whitelist: jarek@bonanza.design as well" → production SIGNUPS = `behrad@bonanza.design,jarek@bonanza.design` (secret updated; local secrets file updated). Jarek is not admin.
- **Proof:** `wrangler secret put SIGNUPS --env production` succeeded; daybound.co/login 200.
- **Next:** Behrad's live test continues.

### 2026-12-17 — Claude (first publish)

- **State:** deployed
- **Changed:** Behrad said "do it champ"; `wrangler deploy --env production --secrets-file ~/.daybound-production-secrets.env` published worker `daybound`, version 48a079af-119d-48a2-9c94-7e62073be996, custom domain daybound.co, cron every 5 minutes, queue producer and consumer; 57 asset files uploaded.
- **Proof:** https://daybound.co `/`, `/login`, `/features`, `/privacy` return 200; `/login` shows "Sign in with passkey" and no Google or Microsoft button; `wrangler secret list --env production` shows ADMIN_EMAIL, ENCRYPTION_KEY_V1, SIGNING_KEY, SIGNUPS. `/pricing` is 404 on both live and localhost (pricing is the homepage `#pricing` section).
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad's live test: email sign-in, add a passkey, create a meeting type, book it, check the emails.

### 2026-12-17 — Claude (publish prep)

- **State:** tested (rehearsal only, nothing published)
- **Decision (Behrad, 17.12.2026):** "admin is behrad@bonanza.design, only me can sign up" → ADMIN_EMAIL and SIGNUPS both = behrad@bonanza.design.
- **Changed:** production keys generated into `~/.daybound-production-secrets.env` (mode 600, outside the repo; ENCRYPTION_KEY_V1, SIGNING_KEY, ADMIN_EMAIL, SIGNUPS) for `wrangler deploy --secrets-file`; remote D1 `daybound` migrated with 0023_passkeys; untracked design snapshot pages moved from `assets/dist/` to `scratch/design-snapshots-assets-dist/` so they are not served publicly (62 public files remain).
- **Proof:** `wrangler deploy --env production --dry-run` lists all bindings and vars; migration list shows 0023 ✅.
- **Owner:** Behrad (go for publish)
- **Blocker:** none
- **Next:** `npx wrangler deploy --env production --secrets-file ~/.daybound-production-secrets.env`, then live test.

### 2026-12-17 — Claude (support email)

- **State:** verified
- **Changed:** Cloudflare Email Routing on daybound.co: destination `behrad@bonanza.design` (verified by Behrad); rules `support@daybound.co` → it (8389bbe1…) and `scheduling@daybound.co` → it (fff9ee00…); catch-all stays off (drop). Gmail "Send mail as" `support@daybound.co` through Cloudflare SMTP (`smtp.mx.cloudflare.net:465`, user `api_token`, account token with Email Sending: Edit, no expiration, created and pasted by Behrad). Behrad enabled "Allow per-user outbound gateways" in the bonanza.design Google Workspace admin to allow it.
- **Decision (Behrad, 17.12.2026):** "forward to behrad@bonanza.design and reply go as support@? yes please" — Agentic Inbox not used.
- **Proof:** `wrangler email routing rules list daybound.co` shows both rules; Gmail's confirmation link to support@ arrived through the forward and Behrad confirmed "success!".
- **Owner:** Behrad
- **Blocker:** none. Cloudflare SMTP sending is in beta (since 08.06.2026).
- **Next:** first production publish — waiting on the admin account email address.

### 2026-12-17 — Claude (logo fix)

- **State:** walkthrough finding 9 fixed and committed on feat/pt6-DBA_Prelaunch_QA (not pushed, not merged).
- **Changed:** Root cause: the booking-page lookup (`bookingPageContext`, src/adapters/d1/repositories.ts) read the instance "Company logo" from instance_settings, and the team branch of the page head (`pageHead`, src/http/pages/booking.ts) showed it with the instance brand name beside it. The same logo also headed the team list page `/:team` (src/http/pages/profile.ts) and the team social card (src/http/og/route.ts); a team that hides its name was renamed to the brand ("Daybound") on the list page heading and in the booking page title. Now: a team page is headed by its event type's own logo only (no label beside it), otherwise no head row; the team's own look (logo, colours) still applies; a hidden-name team shows "Choose a meeting type" / the bare event title, never the brand. The company logo stays only on the operator's own surfaces: the instance home page (index mode) and the Admin page. Emails and personal pages never used it (checked: no logo in src/core/email-templates.ts or src/adapters/notify.ts). Embeds render the same pages, so they are fixed too.
- **Proof:** 6 rewritten tests failed before the fix, pass after (test/core/booking-page.test.ts, test/core/profile-page.test.ts, test/workers/logos.test.ts ×3, test/workers/smoke.test.ts). typecheck 0; npm test 1427/1427 (core 907, workers 520); cli: npm ci, typecheck, 43/43 tests, build OK.
- **Owner:** Claude (agent)
- **Blocker:** none
- **Next:** Behrad QA on /okafor-team/team-intro and /okafor-team with an admin logo uploaded; merge into local main.

### 2026-12-17 — Claude

- **State:** proposed (fix assigned)
- **Changed:** Behrad: "add a pt for the bug. it's small you can add it to one of the pts". Walkthrough finding 9 (the admin "Company logo" heads every team booking page, labelled "Daybound"; on the hosted service the operator's logo would show on every customer's team page) is fixed here, in worktree pt6-DBA_Prelaunch_QA.
- **Proof:** dev-docs/evidence/pt6-DBA_Prelaunch_QA/2026_12_16-Walkthrough.md line 36 and row "Company logo upload".
- **Owner:** Claude (agent)
- **Blocker:** none
- **Next:** fix, tests, merge into local main.

### 2026-12-16 — Claude (23:00)

- **State:** walkthrough done; fixes merged into local main (not pushed)
- **Changed:** walkthrough (148 checks: 141 pass, 2 failed and fixed in f6ee6ce, 4 need Google/Microsoft keys) merged; design session's origin/feat/pt7-DBA_Homepage_Features (9390234) merged into main.
- **Proof:** typecheck 0; core 907/907; cli 43 + build. Workers: 3 failures in test/workers/homepage.test.ts after the pt7 merge (legacy /features page) — fix delegated, not yet done.
- **Owner:** Behrad + Claude, 17.12.2026
- **Blocker:** keys and decisions below
- **Next — list for 17.12.2026 (Behrad: "tomorrow: heavylifting including calendar integration"):**
  1. Google Calendar: Behrad creates the Google Cloud OAuth client; test connect, busy times, Meet links.
  2. Microsoft: Behrad creates the Entra app; test Outlook connect and Teams links; decide the "Google Meet" label rename.
  3. Pricing on launch: "free during early access" or build billing (walkthrough finding 1).
  4. Email sending: sending domain + provider key; replace the placeholder sender address.
  5. Go live: Cloudflare account, daybound.co domain, database/storage, secrets, first deploy.
  6. Start Google verification and Microsoft publisher verification.
  7. Product calls: max-per-day per meeting type; 10 bookings/hour per network; CSV export.
  8. Bug to fix: admin logo on every team page (hosted service).
  9. Test a real Claude / ChatGPT connection on the live site.
  10. Push main to GitHub (list exactly what goes out first).

### 2026-12-16 — Claude

- **State:** in progress
- **Changed:** design branches merged into local main (6d58e1f, not pushed); walkthrough agent started in worktree pt6-DBA_Prelaunch_QA.
- **Proof:** typecheck 0; npm test 1388/1388; cli 43 + build on 6d58e1f.
- **Owner:** Claude
- **Blocker:** Google and Microsoft app keys (Behrad)
- **Next:** walkthrough report.

## Lessons

None yet.
