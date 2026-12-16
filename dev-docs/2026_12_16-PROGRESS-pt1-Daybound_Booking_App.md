---
date_created: 2026-12-16
date_edited: 2026-12-16T15:55
last_session_id: d0df318f-936f-4d2a-a830-bbd0730ed0ca
status: PROGRESS
series: daybound-booking-app
part: 1
lineage: []
progress:
  start_line: 145
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Punctual (MIT) cloned into /Users/abm/CascadeProjects/daybound.co and running on
    http://localhost:8787. Verified locally: sign-up, a meeting type, a guest booking and
    its 2 emails (written to the terminal, not sent); 968/968 tests and typecheck pass.
    Nothing committed upstream, no GitHub repo, nothing online. Next: Behrad's design work.
executive_summary: >
  Daybound is a booking app (a Calendly replacement) for one-person businesses and small
  teams, built over Christmas 2026 on the open source project Punctual. This part gets it
  running locally and covers the Christmas version: Behrad's own design, then a free launch
  to the first 100 users.
problem: >
  Behrad wants to stop paying for Calendly and offer a better-looking booking tool to
  everyone. Building scheduling from zero is slow; a reliable, commercially free (MIT)
  base removes most of that work.
evidence: >
  GitHub check of booking, signing and call projects (licences read from LICENSE files),
  Punctual code read at upstream 379d67d, 968/968 tests passing, and a full local booking
  loop on localhost:8787. See dev-docs/evidence/pt1-Daybound_Booking_App/.
solutions: >
  PROGRESS → Base chosen: CCCrafts/punctual (MIT, v0.3.0). Local install done and verified.
  Next steps in order: Behrad's design (booking page, video backgrounds), team invites by
  email, per-customer colours, then hosting on Cloudflare + email provider + Google
  verification for a free launch to the first 100 users. Payments, calls, notes and signing
  are out of this part.
related_files:
  - dev-docs/evidence/pt1-Daybound_Booking_App/2026_12_16-Open_Source_Repo_Check.md
  - dev-docs/lessons.md
  - /Users/abm/CascadeProjects/claude_brain/dev-docs/evidence/what_to_build/README.md
claude_plans: []
tags: [dev-docs, booking, calendly-alternative, punctual, christmas-2026]
---

# pt1: Daybound_Booking_App

> Daybound is a booking app (a Calendly replacement) for one-person businesses and small teams, built over Christmas 2026 on the open source project Punctual. This part gets it running locally and covers the Christmas version: Behrad's own design, then a free launch to the first 100 users.

## Scope

**Objective:** a booking app one-person businesses and small teams enjoy using, with Behrad's design, live for a first group of users.

**In scope (in order):**
1. ✅ Run Punctual on Behrad's Mac (localhost:8787) and prove a full booking works.
2. Behrad's design: guest booking page, dashboard look, video backgrounds (the TimeTuna idea, 359 points on Product Hunt).
3. Team invites by email: today a teammate must already have an account and is added without accepting.
4. Each customer's own colours and background (today only logos are per team/event).
5. Go online: Cloudflare hosting, a real email provider, Google OAuth app, start Google verification early.
6. Free launch to the first 100 users (Google's limit until verification passes).

**Out of scope for pt1:** payments, video calls and notes (LaSuite Meet), signing (SignuDoc), separate locked spaces per company, mobile apps.

### Version 1 — what we launch and what we don't

Behrad, 16.12.2026: "want to keep the first version" — version 1 stays small. Read by Claude as: ship what Punctual already does well, with Behrad's design on top; build nothing big before launch.

| Launching in version 1 | Status |
|---|---|
| Sign up with email, own booking link per person | ✅ in Punctual |
| Google and Microsoft calendar connection | ✅ in Punctual (Google capped at 100 users until verified) |
| Meeting types, booking, rescheduling, cancelling, reminders | ✅ in Punctual |
| Small teams: shared and rotating bookings | ✅ in Punctual (teammate must already have an account) |
| Booking emails to guest and host | ✅ in Punctual, needs an email provider when online |
| Behrad's design, video backgrounds | To build |
| Daybound name and logo everywhere (no "punctual" footer) | To build |
| Team invites by email (teammate accepts before joining) | To build |
| Each customer's own colours and background | To build |

| Not in version 1 | Why |
|---|---|
| Payments | Behrad: "Payments later" order; free launch |
| Video calls and notes | Behrad: booking first |
| Signing (DocuSign replacement) | Behrad: booking first |
| Separate locked spaces per company | Not needed for one-person businesses and small teams |
| Mobile apps | Web page works on phones |

**Decided by Behrad, 16.12.2026:** team invites by email (scope item 3) and each customer's own colours and background (scope item 4) are in version 1 ("v1").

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

**Open items (assumed, not confirmed by Behrad):**
- Product name "Daybound" taken from the folder name `daybound.co`.
- GitHub: `origin` = https://github.com/behradm/daybound.co (public), created by Behrad.
- Hosting on Cloudflare (Punctual is built for it); account and domain not chosen.

**Risks:**
- Google verification for calendar access takes weeks; until then max 100 users and an "unverified app" warning.
- Punctual is pre-1.0 (v0.3.0); its interfaces may change.
- Punctual's maker sells a hosted version: Daybound competes with it on the same engine.
- MIT requires keeping Punctual's copyright line (Sergey Bulaev) in `LICENSE`.

## Progress

### 2026-12-16 — Claude (sign-in fix, GitHub)

- **State:** implemented and tested locally; push to GitHub blocked (login lacks the `workflow` permission needed for Punctual's `.github/workflows/ci.yml`)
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
