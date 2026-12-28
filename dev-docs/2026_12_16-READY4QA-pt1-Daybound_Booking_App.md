---
date_created: 2026-12-16
date_edited: 2026-12-16
last_session_id: d0df318f-936f-4d2a-a830-bbd0730ed0ca
status: READY4QA
series: daybound-booking-app
part: 1
lineage: []
progress:
  start_line: 186
  start_heading: "## Progress"
  updated_by: Codex
  summary: >
    Version 1 except Behrad's design is built, on main (84d07ee) and GitHub (CI green), running
    on localhost:8787, awaiting Behrad's QA. Not online. The design work (ready-made looks,
    video background, embed styles) moved to pt2 (DBA_Looks_And_Embeds).
    The pt3 annual plans and 14-day trial replace the initial free launch proposal.
executive_summary: >
  Daybound is a booking app (a Calendly replacement) for one-person businesses and small
  teams, built over Christmas 2026 on the open source project Punctual. This part gets it
  running locally and covers the Christmas version: Behrad's own design, then an initial
  rollout with the paid plans in pt3.
problem: >
  Behrad wants to stop paying for Calendly and offer a better-looking booking tool to
  everyone. Building scheduling from zero is slow; a reliable, commercially free (MIT)
  base removes most of that work.
evidence: >
  GitHub check of booking, signing and call projects (licences read from LICENSE files),
  Punctual code read at upstream 379d67d, 968/968 tests passing, and a full local booking
  loop on localhost:8787. See dev-docs/evidence/pt1-Daybound_Booking_App/.
solutions: >
  READY4QA → Shipped on main 84d07ee (GitHub behradm/daybound.co, CI green): Punctual base
  renamed Daybound, team invites (accept required, leave team), per-customer accent,
  background colour and photo, security review fixes, account delete and data export, 3 Codex
  review fixes (b140151, 0651c04, a889fd3). Tests: 1173 + 43 cli pass. How to QA on
  localhost:8787 — 1) sign up by email (link at /dev/inbox), 2) connect Google calendar,
  3) create a meeting type and book it as a guest in a private window, 4) reschedule and
  cancel it, 5) create a team, invite a second email, accept, book a team meeting, leave the
  team, 6) Settings → Booking page look: set colours and a photo, check the booking page,
  7) Settings → Your data: download, then delete the second account. Design work is pt2.
related_files:
  - dev-docs/2026_12_22-READY4QA-pt22-DBA_Note_Taker.md
  - dev-docs/2026_12_22-SCOPE-pt21-DBA_Trusted_Contract_Seal.md
  - dev-docs/2026_12_22-PROGRESS-pt17-DBA_Signing.md
  - dev-docs/2026_12_16-READY4QA-pt5-DBA_App.md
  - dev-docs/2026_12_16-READY4QA-pt4-DBA_MCP_Settings_And_Bookings.md
  - dev-docs/2026_12_16-READY4QA-pt3-DBA_Homepage.md
  - dev-docs/evidence/pt1-Daybound_Booking_App/2026_12_16-Open_Source_Repo_Check.md
  - dev-docs/evidence/pt1-Daybound_Booking_App/2026_12_16-Security_Review.md
  - dev-docs/lessons.md
  - dev-docs/transcripts/2026_12_16-PROGRESS-pt1-Daybound_Booking_App-transcrpt.md
  - dev-docs/2026_12_16-READY4QA-pt2-DBA_Looks_And_Embeds.md
  - /Users/abm/CascadeProjects/claude_brain/dev-docs/evidence/what_to_build/README.md
  - dev-docs/2026_12_17-SCOPE-pt9-DBA_Stripe_Payments_And_Trial.md
  - dev-docs/2026_12_21-PROGRESS-pt14-DBA_Public_Holidays_And_Calendar_Sync.md
  - dev-docs/2026_12_22-SCOPE-pt16-DBA_Signing_And_Note_Taker.md
claude_plans:
  - ~/.claude/plans/daybound-pt1-build-review.md
tags: [dev-docs, booking, calendly-alternative, punctual, christmas-2026]
---

# pt1: Daybound_Booking_App

> Daybound is a booking app (a Calendly replacement) for one-person businesses and small teams, built over Christmas 2026 on the open source project Punctual. This part gets it running locally and covers the Christmas version: Behrad's own design, then an initial rollout with the paid plans in pt3.

## Scope

**Objective:** a booking app one-person businesses and small teams enjoy using, with Behrad's design, live for a first group of users.

**In scope (in order):**
1. ✅ Run Punctual on Behrad's Mac (localhost:8787) and prove a full booking works.
2. Behrad's design: guest booking page, dashboard look, video backgrounds (the TimeTuna idea, 359 points on Product Hunt).
3. Team invites by email: today a teammate must already have an account and is added without accepting.
4. Each customer's own colours and background (today only logos are per team/event).
5. Go online: Cloudflare hosting, a real email provider, Google OAuth app, start Google verification early.
6. Launch with a 14-day trial and annual plans (pt3). The Google verification limit is separate from pricing.

**Out of scope for pt1:** payments, video calls and notes (LaSuite Meet), signing (SignuDoc), separate locked spaces per company, mobile apps.

### Version 1 — what we launch and what we don't

Behrad, 16.12.2026: "want to keep the first version" — version 1 stays small. Read by Claude as: ship what Punctual already does well, with Behrad's design on top; build nothing big before launch.

| Launching in version 1 | Status |
|---|---|
| Sign up with email, own booking link per person | ✅ in Punctual |
| Google and Microsoft calendar connection | ✅ in Punctual (Google capped at 100 users until verified) |
| Meeting types, booking, rescheduling, cancelling, reminders | ✅ in Punctual |
| Small teams: shared and rotating bookings | ✅ in Punctual |
| Booking emails to guest and host | ✅ in Punctual, needs an email provider when online |
| Behrad's design, video backgrounds | To build (Behrad) |
| Daybound name everywhere (no "punctual" footer) | ✅ built; logo comes with Behrad's design |
| Team invites by email (teammate accepts before joining), leave team | ✅ built |
| Each customer's own colours and background | ✅ built (accent, background colour, background photo) |
| Delete my account, export my data | ✅ built (Settings → Your data); Microsoft access must be removed by the user, Google is revoked |
| Security fixes from the 16.12.2026 review | ✅ built (see evidence `2026_12_16-Security_Review.md`) |

| Not in version 1 | Why |
|---|---|
| Taking payments for meetings | Deferred. The Daybound subscription prices are in pt3. |
| Video calls and notes | Behrad: booking first |
| Signing (DocuSign replacement) | Behrad: booking first |
| Separate locked spaces per company | Not needed for one-person businesses and small teams |
| Mobile apps | Web page works on phones |

**Decided by Behrad, 16.12.2026:** team invites by email (scope item 3) and each customer's own colours and background (scope item 4) are in version 1 ("v1").

**Decided by Behrad, 16.12.2026:** account delete and data export are in version 1 ("build delete and export in v1"). No Clerk: Punctual's own sign-in stays ("no then").

### Before going online (settings Behrad sets)

1. `ADMIN_EMAIL` = Behrad's address, before the first deploy (otherwise the first sign-up becomes admin).
2. `ENCRYPTION_KEY_V1` and `SIGNING_KEY` as secrets, each from `openssl rand -base64 32` (the app refuses the public dev keys and any key that isn't 32 bytes).
3. `BASE_URL` = the real https address. Never set `LOCAL_INBOX` online.
4. An email provider (Resend, Brevo or Cloudflare Email) — without one no email is sent.
5. Google OAuth app (calendar; verification takes weeks, 100-user cap until then). Microsoft sign-in only if the Entra app adds the optional ID-token claims `email` and `xms_edov`.
6. Run the database migrations online (0019 team invites, 0020 booking colours; account delete/export needed none).
8. Privacy page: say how long deleted data stays in database backups (not stated; Cloudflare D1 retention not verified).
7. The landing page (`/`) still carries Punctual's self-hosting pitch ("self-host for $0"); rewrite it in the design step before launch.

**Done when:** a stranger can sign up, connect Google Calendar, share a Daybound link styled by Behrad's design, and a guest can book, reschedule and cancel, with real emails arriving.

## Context

Picked on 16.12.2026 after the Product Hunt research in claude_brain (`dev-docs/evidence/what_to_build/`). Behrad ruled out the AI visibility tracker and viral ideas, chose business tools, and named Calendly and DocuSign as the tools he wants to replace, booking first "because deal with less legality". He asked for a commercially free licence "so everyone can use it", and for one-person businesses or small teams.

### How to run it locally

```bash
cd /Users/abm/CascadeProjects/daybound.co
npm run dev            # http://localhost:8787
```

- **Sign in:** enter any email at /login, then open http://localhost:8787/dev/inbox and click the link. No email is sent locally. The inbox is emptied when the dev server restarts.
- **First account is admin** (Admin page: sign-up policy, company logo).
- **Local name:** `.dev.vars` sets `BRAND_NAME=Daybound` (gitignored, local only).
- **Fresh database:** local data lives in `.wrangler/`; `npm run migrate:local` sets up the tables.
- Checks: `npm run typecheck`, `npm test`.

### Where the design lives

| What | File |
|---|---|
| Colours, fonts, spacing (`--pu-*` tokens) | `src/http/styles.ts` |
| Guest booking page | `src/http/pages/booking.ts` |
| Host dashboard | `src/http/pages/dashboard.ts` |
| Public landing and home | `src/http/pages/landing.ts`, `src/http/pages/home.ts` |
| Emails | `src/core/email-templates.ts` |
| Logos, fonts, social images | `assets/brand/`, `assets/fonts/`, `assets/og/` |
| Token reference page | `docs/semantic-tokens.html` |

### Evidence

- `dev-docs/evidence/pt1-Daybound_Booking_App/2026_12_16-Open_Source_Repo_Check.md` — booking, signing and call repos compared; Punctual gap check for solo and small-team use.
- Local run 16.12.2026: `/health` 200 (`emailDelivery: console`); signed up `test@daybound.local`; created "Intro call" (30 min) through the API; booked 17.12.2026 10:00 GMT as a guest through the public page `/test/intro`; booking `confirmed`; 2 emails logged ("Confirmed: …" to the guest, "New booking: …" to the host).
- `npm test`: 56 files, 968 tests passed. `npm run typecheck`: clean.

### Decisions

| Decision | By | Why |
|---|---|---|
| Booking first; calls, notes, signing later | Behrad | "it's a headache. let's have christmas fun" |
| Audience: one-person businesses and small teams | Behrad | His stated target |
| Base: CCCrafts/punctual | Claude, on Behrad's MIT requirement | MIT; teams, calendars and reminders already built; 968 tests |
| Repo at `/Users/abm/CascadeProjects/daybound.co`, worktrees in `/Users/abm/CascadeProjects/daybound.co-worktrees/` | Claude | Behrad created and named this folder |
| Upstream kept as git remote `upstream` | Claude | Pull Punctual fixes later |
| Team invites by email and per-customer colours are in version 1 | Behrad, 16.12.2026 | "v1" |
| Account delete and data export in version 1 | Behrad, 16.12.2026 | "build delete and export in v1" |
| No Clerk; keep Punctual's own sign-in | Behrad, 16.12.2026 | "no then" |
| Rate limiter stays open if it fails (availability over strictness) | Claude | security review finding 24 |
| Engineering choices by the build agents (invite expiry 7 days, invite limits 50/team, 3/hour per address; booking limits 3/hour per guest email, 30/hour per event type, 60/hour per user via API; 10 webhooks per user) | Claude | in `src/http/abuse-limits.ts` and config `rateLimits`, changeable |

**Open items (assumed, not confirmed by Behrad):**
- Product name "Daybound" taken from the folder name `daybound.co`.
- GitHub: `origin` = https://github.com/behradm/daybound.co (public), created by Behrad.
- Hosting on Cloudflare (Punctual is built for it); account and domain not chosen.

**Risks:**
- Google verification for calendar access takes weeks; until then max 100 users and an "unverified app" warning.
- Punctual is pre-1.0 (v0.3.0); its interfaces may change.
- Punctual's maker sells a hosted version: Daybound competes with it on the same engine.
- MIT requires keeping Punctual's copyright line (Sergey Bulaev) in `LICENSE`.
- Security leftovers (see evidence): no script Content-Security-Policy yet; share-image library satori has an open low advisory (newer versions break under Cloudflare); one network can still lock one address out of email sign-in for an hour.
- Old Punctual names remain in internal identifiers that users don't see (webhook header `x-punctual-*`, Worker name `punctual` in `wrangler.toml`, test fixtures).

## Progress

### 2026-12-16 — Codex

- **State:** Booking app still ready for QA. Launch pricing changed.
- **Changed:** Replaced the free launch proposal with the two pt3 annual plans.
- **Proof:** Behrad approved a 14-day trial, €36/year Solo and €72/year Team for up to six people.
- **Owner:** Codex
- **Blocker:** Subscription billing is not implemented.
- **Next:** See pt3 for the local pricing page and remaining launch work.

### 2026-12-16 — Claude (ready for QA)

- **State:** merged and pushed (main 84d07ee, CI green); running on localhost; not deployed; not yet QA'd.
- **Changed:** Behrad: "mark as pt1 as for qa". Status PROGRESS → READY4QA; QA steps in `solutions`. The design row of version 1 (ready-made looks, video background, embed styles) continues in pt2 `dev-docs/2026_12_16-READY4QA-pt2-DBA_Looks_And_Embeds.md`.
- **Proof:** see the Codex build review entry below.
- **Owner:** Behrad (QA)
- **Blocker:** none
- **Next:** Behrad runs the QA steps in `solutions`.

### 2026-12-16 — Claude (Codex build review)

- **State:** merged to main (fast-forward to a889fd3) and pushed to GitHub; running on localhost; not deployed.
- **Changed:** Behrad asked "let codex review the build based on /dual-plan". Codex reviewed version 1 (all but the design) in 3 rounds. Round 1 FAIL (3 major), round 2 FAIL (1 new major), round 3 PASS. Fixes: b140151 (a member can always leave a team, even when marked required host; an admin's Remove still respects the mark), 0651c04 (account delete moves shared calendar events to the next host; deleting the last member cancels every upcoming booking of the deleted team with the usual emails), a889fd3 (same calendar release after a host handover). Codex feedback overruled: none. Behrad approved the merge and push ("go ahead, merge and push").
- **Proof:** on main a889fd3: `npm run typecheck` exit 0; `npm test` 70 files / 1173 passed; `cli/` typecheck + 43 tests + build passed. Codex verdicts verbatim in `dev-docs/transcripts/2026_12_16-PROGRESS-pt1-Daybound_Booking_App-transcrpt.md`.
- **Owner:** Behrad (design)
- **Blocker:** none
- **Next:** Behrad's design. Still unproven: a real Google or Microsoft calendar failing during a delete, and a delete interrupted halfway (tests use simulated calendars).

### 2026-12-16 — Claude (version 1 build and security review)

- **State:** implemented and tested on branch `feat/pt1-Daybound_Booking_App` (worktree `/Users/abm/CascadeProjects/daybound.co-worktrees/pt1-Daybound_Booking_App`); not merged to main, not pushed, not deployed.
- **Changed:** Behrad asked "get it to my design … make sure in the code no security hole". No design file exists, so read as: build version 1 up to his design. 4 security review agents read the whole engine; build agents (one worktree each) added team invites with consent + leave team, per-customer colours/background (migration 0020), sign-in fixes, platform fixes (limits, headers, packages); invites migration 0019. Claude: locked `/dev/inbox` (`LOCAL_INBOX=1` + local request), poll-hold fix, safe meeting links, Daybound name on pages and footer, merged all branches and resolved 1 import conflict.
- **Proof:** before account delete/export: `npm test` 67 files, 1151 tests passed; `npm run typecheck` clean (both run by Claude on the merged branch, commit 996145e). Findings and fixes: `dev-docs/evidence/pt1-Daybound_Booking_App/2026_12_16-Security_Review.md`.
- **Owner:** Claude (merge account delete/export, merge to main, push), then Behrad (design)
- **Blocker:** none
- **Next:** done 16.12.2026 — account delete/export merged (agent resolved 2 conflicts, commits 4845b08, 977c39a); Claude reran `npm test` 69 files / 1167 passed, typecheck clean; merged to main, pushed, localhost restarted.

### 2026-12-16 — Claude (sign-in fix, GitHub)

- **State:** implemented, tested locally, pushed to GitHub main (first push blocked until Behrad granted the `workflow` permission, 16.12.2026)
- **Changed:** Behrad's sign-in with his own email "doesn't work": the link only went to the dev terminal. Added a local inbox: `src/adapters/email/local-inbox.ts`, page `src/http/pages/local-inbox.ts`, route `/dev/inbox` in `src/http/router.ts`, link on the "Check your inbox" page. Only on for no email provider + `http://localhost`/`127.0.0.1`; 404 anywhere else. Commit 4ae9080 (branch `feat/pt1-Daybound_Booking_App`, fast-forwarded into main). Added `origin` remote. Version 1 launch list added to Scope.
- **Proof:** `npm test` 57 files, 975 tests passed (7 new in `test/core/local-inbox.test.ts`); typecheck clean.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** push to GitHub once Behrad approves the `workflow` permission; then Behrad's design direction.

### 2026-12-16 — Claude

- **State:** implemented and tested locally (not deployed)
- **Changed:** cloned `CCCrafts/punctual` (287 commits, head 379d67d) into `/Users/abm/CascadeProjects/daybound.co`; remote renamed to `upstream`; `npm ci`; local database migrated (18 migrations); dev server on localhost:8787; `.dev.vars` brand name set to Daybound; this doc, the evidence file, `lessons.md` and `CLAUDE.md` added.
- **Proof:** see Evidence above (booking loop, 968/968 tests, typecheck).
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad's design direction for the guest booking page.

## Lessons

- Local sign-in link and booking-page URL quirks: see `dev-docs/lessons.md` (16.12.2026 entries).
