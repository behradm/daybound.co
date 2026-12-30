---
last_updated: 2026-12-30T23:08
last_session_id: d0df318f-936f-4d2a-a830-bbd0730ed0ca
---
# Daybound

## Overview
Booking app (Calendly replacement) for one-person businesses and small teams, built on the open source project Punctual (MIT, `upstream` remote = https://github.com/CCCrafts/punctual). Keep Punctual's copyright line in `LICENSE`. Live on daybound.co with payments and open sign-ups since 31.12.2026.

## Key facts
- Stack: Cloudflare Workers, D1, KV, R2, Durable Objects and Queues; TypeScript, Hono, Drizzle, Zod, Stripe, passkeys (`@simplewebauthn`). Sign-in is by email link or passkey only.
- Environments (`wrangler.toml`): production `daybound` = daybound.co (Stripe live mode); staging `daybound-staging` = staging.daybound.co (Stripe test mode).
- Prices: €4 per person monthly or €36 yearly, VAT included, 14-day trial with a card at sign-up. No plan means no bookings.
- Secrets live in Cloudflare (`npx wrangler secret list --env <env>`), with local copies in `~/.daybound-*.env`. Never print them or commit them: the repo is public.
- `SIGNUPS` (secret) decides who may create an account; it is `open` in production. `BILLING_ENABLED` (var) switches payments.
- Calendars: the Google app is verified, and so is the Microsoft publisher (Bonanza Design GmbH). New Google permissions or consent-screen changes need a new review.
- Email goes out through Resend.

## Docs
Scope, progress and handoffs live in `dev-docs/`, following the `project-docs-structure` skill (`YYYY_MM_DD-STATUS-ptN-Name.md`). Supporting files per part go in `dev-docs/evidence/ptN-Name/`. Read `dev-docs/lessons.md` before working here. Feature worktrees go in `/Users/abm/CascadeProjects/daybound.co-worktrees/ptN-Name`.

## Commands
- `npm run dev` → http://localhost:8787. Emails are not sent locally: read them, including the sign-in link, at http://localhost:8787/dev/inbox.
- `npm run migrate:local` sets up the local database; `npm run typecheck` and `npm test` must pass before a commit, and in `cli/` too (`cd cli && npm ci && npm run typecheck && npm test && npm run build`) — GitHub CI runs both.

## Deploy — local → GitHub → Cloudflare, never skip GitHub
Behrad's rule (17.12.2026): every Cloudflare deploy (production `--env production` and staging `--env staging`) goes out from a commit that is already pushed to GitHub (`origin`). Order, every time:
1. Commit locally; `npm run typecheck` and `npm test` pass.
2. `git push origin <branch>` — main for production; the feature branch for staging.
3. Check `git status` is clean and `git rev-parse HEAD` equals `git rev-parse origin/<branch>`. If not, stop: do not deploy.
4. Apply remote D1 migrations, then `npx wrangler deploy --env <env>`.
Never deploy from uncommitted or unpushed code. Behrad's "go" for a deploy covers the push; list once what goes out (GitHub commits + live changes). The repo is public: run the secret scan before the push. Our GitHub login cannot push `.github/workflows/` files.

## Rules and gotchas
- The Stripe account is shared with other products: never edit or delete their keys, webhooks, prices or customers, and act only on Stripe events tied to a Daybound account.
- Customers cancel only through Daybound's own flow, never through the Stripe portal (pt9).
- Changing a provider (email, payments, storage) means updating `/privacy` and `/dpa` in the same commit.
- A preview of the production environment reads `.dev.vars.production`, not `.dev.vars`.
- Right after a deploy the old version still answers some requests for 1 to 2 minutes.

## Where to look
- Look and design: `src/http/styles.ts` (tokens `--pu-*`), `src/http/pages/booking.ts` (guest page), `src/http/pages/dashboard.ts`, `src/core/email-templates.ts`, `assets/`.
- Payments: `src/adapters/billing-service.ts`, `src/adapters/stripe.ts`, `src/adapters/contract-service.ts`, `src/http/billing-routes.ts`; Stripe setup script: `scripts/stripe-setup.mjs`.
- Code layout: `src/core/` engine logic, `src/http/` routes and pages, `src/do/` Durable Objects, `src/adapters/` outside services, `migrations/` database, `cli/` command-line tool.
- Running your own copy: `docs/self-hosting.md`. Lessons: `dev-docs/lessons.md`.

## Active work
- `dev-docs/2026_12_16-READY4QA-pt1-Daybound_Booking_App.md`: Get Daybound running locally and build the Christmas version on top of Punctual.
- `dev-docs/2026_12_16-READY4QA-pt2-DBA_Looks_And_Embeds.md`: 10 ready-made booking page looks, a video background, every way to embed a page and a chat-style corner button.
- `dev-docs/2026_12_16-READY4QA-pt3-DBA_Homepage.md`: Introduce Daybound through a booking page visitors can try.
- `dev-docs/2026_12_16-READY4QA-pt4-DBA_MCP_Settings_And_Bookings.md`: Let customers connect Daybound to an AI assistant to see bookings and change settings.
- `dev-docs/2026_12_16-READY4QA-pt5-DBA_App.md`: Give the host dashboard the homepage's visual identity and a dedicated place for navigation.
- `dev-docs/2026_12_16-PROGRESS-pt6-DBA_Prelaunch_QA.md`: Check every Daybound function end to end, then connect Google Calendar and Microsoft.
- `dev-docs/2026_12_16-READY4QA-pt7-DBA_Homepage_Features.md`: Let visitors try the key scheduling features and find the rest on one searchable page.
- `dev-docs/2026_12_17-PROGRESS-pt8-DBA_Passkey_Sign_In.md`: Sign people in only by email link or passkey.
- `dev-docs/2026_12_17-READY4QA-pt9-DBA_Stripe_Payments_And_Trial.md`: Take payment through Behrad's Stripe account with a 14-day trial, card at sign-up and a reminder 3 days before it ends.
- `dev-docs/2026_12_17-PROGRESS-pt10-DBA_Sign_In.md`: Personalise the sign-in page with a live clock, backgrounds, clock faces and a private photo preview.
- `dev-docs/2026_12_17-PROGRESS-pt11-DBA_Booking_Studio.md`: Let guests see the host, compare meetings and pick a time on one page, and let hosts preview a design and choose an embed.
- `dev-docs/2026_12_18-PROGRESS-pt13-DBA_App_UX_Fixes.md`: Fix the app experience and add a four-step onboarding beside a live booking-page preview.
- `dev-docs/2026_12_21-PROGRESS-pt14-DBA_Public_Holidays_And_Calendar_Sync.md`: Close the booking page on public holidays automatically, using the country from the host's calendar.
- `dev-docs/2026_12_21-PROGRESS-pt16-DBA_Onboarding_Floating_Panel.md`: Give onboarding, sign-in and Personalise one layout with a floating panel over the booking page.
- `dev-docs/2026_12_22-SCOPE-pt16-DBA_Signing_And_Note_Taker.md`: Compare open source projects for contract signing and a note taker as the next 2 parts of Daybound.
- `dev-docs/2026_12_22-PROGRESS-pt17-DBA_Signing.md`: Send contracts: upload a PDF, place fields, collect signatures and give everyone a sealed copy.
- `dev-docs/2026_12_22-READY4QA-pt18-DBA_Meeting_On_Off_Toggle.md`: Show or hide each meeting with a switch on the overview.
- `dev-docs/2026_12_22-READY4QA-pt19-DBA_Calendar_App_Verification.md`: Get Google and Microsoft to verify Daybound, so connecting a calendar shows no warning.
- `dev-docs/2026_12_22-READY4QA-pt20-DBA_Blank_Dashboard_Loads.md`: Stop dashboard pages going white for seconds after opening.
- `dev-docs/2026_12_22-SCOPE-pt21-DBA_Trusted_Contract_Seal.md`: Replace the self-made contract seal with one Adobe trusts, once there is demand.
- `dev-docs/2026_12_22-READY4QA-pt22-DBA_Note_Taker.md`: A desktop note taker that notices a meeting, writes the notes and keeps them on the person's computer.
