---
date_created: 2026-12-21
date_edited: 2026-12-22T00:30
last_session_id: 8e629006-76ee-4021-a78a-4be6a310520c
status: PROGRESS
series: daybound-booking-app
part: 14
lineage: ["DBA"]
progress:
  start_line: 159
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Live on daybound.co since 22.12.2026 (merged via pt15 into main, Codex PASS,
    migrations 0029-0031 applied). Email on staging and production goes through Resend;
    the key is stored in Cloudflare for both. Next: Behrad's sign-off.
executive_summary: >
  Daybound should close the booking page on public holidays without the host doing
  anything. It finds the host's country from their calendar, and the Calendars tab
  gets a switch for it plus a line saying out-of-office events already block time.
problem: >
  Daybound has no idea what a public holiday is. Behrad's page offers times on any
  holiday that falls on one of his working days. On 21.12.2026 he noticed Christmas
  looked open; 25.12 was only closed because it is a Friday, which is outside his
  Monday–Thursday working hours.
evidence: >
  Live page check 21.12.2026 (daybound.co/behrad/30-min, Europe/Berlin): 24.12 has
  14 times, 25.12 none (Friday), 28.12–01.01 none (his Google out-of-office event),
  04.01 open again. No holiday code anywhere in src/ (grep "holiday": only
  src/core/domain/contracts.ts, unrelated). His schedule: Europe/London,
  Monday–Thursday 09:00–17:00, no date overrides.
solutions: >
  SCOPE → Bundle the date-holidays library (offline, every country and region,
  249 KB compressed), detect the country from the calendar, block holidays in the
  slot engine like an all-day closed date override, and add the switch and the
  out-of-office note to the Calendars tab. Calendly gap list below for Behrad to pick from.
related_files:
  - dev-docs/2026_12_16-READY4QA-pt1-Daybound_Booking_App.md
  - dev-docs/2026_12_16-READY4QA-pt2-DBA_Looks_And_Embeds.md
  - dev-docs/2026_12_16-READY4QA-pt3-DBA_Homepage.md
  - dev-docs/2026_12_16-READY4QA-pt4-DBA_MCP_Settings_And_Bookings.md
  - dev-docs/2026_12_16-READY4QA-pt5-DBA_App.md
  - dev-docs/2026_12_16-PROGRESS-pt6-DBA_Prelaunch_QA.md
  - dev-docs/2026_12_16-READY4QA-pt7-DBA_Homepage_Features.md
  - dev-docs/2026_12_17-PROGRESS-pt8-DBA_Passkey_Sign_In.md
  - dev-docs/2026_12_17-PROGRESS-pt9-DBA_Stripe_Payments_And_Trial.md
  - dev-docs/2026_12_17-PROGRESS-pt10-DBA_Sign_In.md
  - dev-docs/2026_12_17-PROGRESS-pt11-DBA_Booking_Studio.md
  - dev-docs/2026_12_17-PROGRESS-pt12-DBA_Polls.md
  - dev-docs/evidence/pt14-DBA_Public_Holidays_And_Calendar_Sync/2026_12_21-Calendly_Calendar_Sync_Features.md
claude_plans: []
tags: [dev-docs, daybound, calendar, holidays, availability]
---

# pt14: DBA_Public_Holidays_And_Calendar_Sync

> Daybound should close the booking page on public holidays without the host doing
> anything. It finds the host's country from their calendar, and the Calendars tab
> gets a switch for it plus a line saying out-of-office events already block time.

## Scope

**In scope**
1. Public holidays close the booking page automatically, per host, by country.
2. The country is read from the host's connected calendar (see detection below), shown on the Calendars tab, and changeable.
3. Calendars tab: a "Public holidays" option (on/off) and a line telling the host that out-of-office events in the calendars they check already block time.
4. Teams and shared event types: each host's own holidays apply to that host only.
5. A view that explains why a time is not offered (Calendly gap 5, added by Behrad 21.12.2026).

**Not in scope**
- Company or team-wide closing days (a separate feature if wanted).
- Changing how out-of-office events are read: they already work (Evidence).

**Done when**
- Behrad's page shows no times on a public holiday of his country that falls on a working day.
- The Calendars tab shows the detected country, the switch, and the out-of-office line.
- Turning the switch off brings holiday times back.

## Context

### How it would work (proposal)

- **Holiday list:** the `date-holidays` library (version 4.0.1), bundled into the worker. No outside service, every country plus regions (German states, England vs Scotland), substitute days included, and it labels each day `public`, `bank`, `observance` and so on. Only `public` days close the page. Tested 21.12.2026: Britain/England 2026 gives 9 days, including 25.12, 26.12 and the 28.12 substitute day; Germany gives 9. Bundled size 1.5 MB, 249 KB compressed — fits a Cloudflare Worker.
- **Country detection, in this order:**
  1. A holiday calendar the host already subscribes to in Google (e.g. `en.german#holiday@group.v.calendar.google.com` = Germany). Daybound already reads the calendar list, so no new permission.
  2. Otherwise the time zone of the host's working hours (Europe/London → United Kingdom). Works for Microsoft too, no new permission.
  3. The host can always change it.
- **Blocking:** a holiday acts like a closed all-day date in the host's own time zone, the same way the existing date overrides close a day.

### Evidence

- Live page check, 21.12.2026, `daybound.co/behrad/30-min`, times in Europe/Berlin:

| Date | Times offered | Why |
|---|---|---|
| 22.12 | 13 | Normal working day, meetings blocked |
| 23.12 | 11 | Normal working day, meetings blocked |
| 24.12 | 14 | No out-of-office in Google Calendar |
| 25.12 | 0 | Friday, outside Monday–Thursday working hours |
| 28.12–01.01 | 0 | Google out-of-office event "OOO", 28.12 00:00 to 02.01 00:00 |
| 04.01 | 12 | Back to normal |

- Production database: Behrad's calendar connection reads `behrad@bonanza.design`, which holds the out-of-office event. His working hours: Europe/London, Monday–Thursday 09:00–17:00, no date overrides.
- Out-of-office already counts:
  - Google: Daybound uses Google's free/busy query (`src/adapters/google/provider.ts`), which returns out-of-office events as busy. Proven by 28.12–01.01 above.
  - Microsoft: `isBusyStatus` in `src/adapters/microsoft/provider.ts` treats everything except `free` and `workingElsewhere` as busy, so out-of-office (`oof`) and tentative block time.
  - Events the host marks **Free** (Google all-day events default to Free) do not block time. The tab note must say this.
- Behrad's Google calendar list (21.12.2026): subscribes to "Holidays in Germany", calendar time zone Europe/Berlin — but his Daybound working hours are Europe/London. Detection step 1 would pick Germany, step 2 the United Kingdom. This is open question 1.
- Permissions today (`src/adapters/oauth.ts`): Google `calendar.freebusy`, `calendar.events`, `calendar.calendarlist.readonly`; Microsoft `offline_access`, `Calendars.ReadWrite`. The proposal needs nothing new.

### Decisions

Behrad, 21.12.2026, verbatim: "yes, close public holidays by country automatically. new pt. we should pull from their calendar which country and count public holidays. also in the calendar tab it needs to tell have an option for publich holidays inclusion, letting them now that we count in all your ooos. check what calendly does when it comes to calendar synchronization and features that we don't do right now"

Recorded from that:
1. Public holidays close the booking page automatically, by country.
2. The country comes from the host's calendar.
3. The Calendars tab gets a public-holiday option and tells the host out-of-office events count.

Behrad, 21.12.2026, verbatim: "add this: Calendly does: A view that explains why a time isn't offered / Daybound today: No — go build it"

4. Gap 5 (a view that explains why a time is not offered) joins this part. Gaps 1, 2, 3, 6, 7, 8 stay out.
5. Build now. Open items 1–6 are built with the proposals below as defaults; each is shown to the host and changeable, and stays open for Behrad to overrule.

Behrad, 21.12.2026, verbatim (new-account order): "We get them to design their calendar. Then we ask them to pick their plan. We make sure there is in the page it says 14 days for free. You can cancel at any time. So we get their payment, then they go in. This way they invest into their calendar. They see how cool it is. Then they see 14-day for free promise, and it's also on the Stripe."

6. With payments on, a new account goes: sign-in → onboarding (all steps; "Skip for now" too) → plan page → Stripe Checkout → dashboard overview. Supersedes the plan-first order found in the merge entry below.
7. The plan page says "14 days free. You can cancel at any time" next to the button, only for accounts that get the trial.

- **Email sender → Resend (Behrad, 21.12.2026).** A Daybound sign-in email to a Gmail address landed in spam; daybound.co already had SPF, DKIM and DMARC, so the likely cause is a brand-new sending domain on Cloudflare's sender. Behrad, verbatim: "switch to Resend". daybound.co verified in Resend 21.12.2026 17:34 (DKIM `resend._domainkey`, CNAME `rsend`, CNAME `send`). Staging switched; production switches only on Behrad's go.

### Open items (my assumptions, not decided)

1. **Which country wins** when the calendar's holiday subscription and the working-hours time zone disagree (Behrad: Germany vs United Kingdom). Proposal: the subscribed holiday calendar first, shown on the tab so the host can fix it.
2. **Regions:** ask for the region (e.g. Bavaria, Scotland) or use national holidays only. Proposal: national by default, region optional.
3. **Default for existing hosts:** switch on for everyone, or only for new hosts. Proposal: on for everyone, since Behrad asked for "automatically".
4. **Which days count:** only official `public` holidays, not observances such as Christmas Eve in Germany. Proposal: public only.
5. **Booking page wording:** a holiday shows as a plain closed day, without naming the holiday. Proposal: plain closed day.
6. **Per-holiday on/off** (Calendly has it): let a host keep working on one holiday. Proposal: yes, a list under the switch.
7. ~~Which Calendly gaps join this part~~ — decided 21.12.2026: gap 5 only.

### Calendly calendar sync — features Daybound lacks

Source: 25 Calendly help articles, fetched 21.12.2026, in `dev-docs/evidence/pt14-DBA_Public_Holidays_And_Calendar_Sync/2026_12_21-Calendly_Calendar_Sync_Features.md`. Each "Daybound today" cell was checked in the code with grep on 21.12.2026.

| # | Calendly does | Daybound today |
|---|---|---|
| 1 | Deleting or declining a booked meeting in Google or Outlook cancels it in Calendly; moving it in Google reschedules it | No. Daybound never listens for calendar changes (no Google watch channel, no Microsoft change subscription in `src/`). The booking stays live in Daybound |
| 2 | "What's considered unavailable?" — host picks whether Tentative, Out of office, Working elsewhere block time (Outlook/Exchange) | Fixed rule: everything except Free and Working elsewhere blocks. No choice |
| 3 | Free/busy rules — per event type, allow bookings over calendar events whose title matches a word (e.g. "Focus") | No |
| 4 | Holidays — 10 countries, picked by hand, each holiday switchable on/off | No holidays (this part adds every country, detected automatically). Per-holiday on/off is open item 6 |
| 5 | Troubleshoot view — shows why a time is not offered (busy event, calendar not reachable) | No |
| 6 | Mutual availability — an invitee who is also a user sees their own calendar next to the host's free times | No |
| 7 | Exchange 2013–2019 servers (on-premises) supported | No. Google and Microsoft 365/Outlook.com only (`CalendarProviderName` in `src/ports.ts`) |
| 8 | Meeting limits per day, week or month | Per day only (`maxPerDay`) |

Not gaps: Calendly also has no email alert when a calendar disconnects, no iCloud, and no stated sync speed. Daybound already shows a broken connection on the Calendars tab.

## Progress

### 2026-12-22 — Claude (Insights visit numbers)

- **State:** deployed (staging + production secrets; no code change)
- **Changed:** `INSIGHTS_API_TOKEN` (Account Analytics: Read) and `CLOUDFLARE_ACCOUNT_ID` set in both environments, so Insights can read page views, "picked a time" and conversion. Source: `/Users/abm/.daybound-secrets.env`. No cookies involved; the privacy policy already describes the counting.
- **Proof:** the token reads both datasets (production, last 30 days: 22 page views, 3 confirm views); the app's own reader was run locally against production data. The signed-in Insights page was not opened.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad checks the Insights page.

### 2026-12-22 — Claude (Resend key, final)

- **State:** deployed (staging + production)
- **Changed:** Creating a new Resend key and deleting the old one broke sign-in emails (Resend 401) on staging, then production. One current key now sits in both environments; both use `EMAIL_PROVIDER = "resend"`. The key's source is `/Users/abm/.daybound-secrets.env` on Behrad's Mac (private, outside the repo). To reload it: `npx wrangler secret bulk /Users/abm/.daybound-secrets.env --env <staging|production>`. Never ask Behrad for it again, and never delete that file or the key in Resend.
- **Proof:** /health shows `"emailDelivery":"resend"` on both; a sign-in email request to behrad@bonanza.design returned 200 on both (versions 728d7913 staging, 8797dc7c production).
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad runs the staging test cases.

### 2026-12-22 — Claude (merged + live)

- **State:** deployed (production)
- **Changed:** `feat/pt15-DBA_Calendars` (4d9073a, contains pt13 Jarek UX + this pt14 + pt15 Calendars/Personalise) fast-forwarded into main after typecheck, 1,949 tests, cli 43 tests, production build dry-run, and Codex verbatim "VERDICT: PASS". Production D1 migrations 0029, 0030, 0031 applied; production deployed (version 312f4475), then redeployed with Resend (version 1426c638). Production email switched to Resend: `RESEND_API_KEY` stored as a Cloudflare secret in BOTH staging and production (persists across deploys; never needs re-entering), `EMAIL_PROVIDER = "resend"` in `[env.production.vars]` (main 7e2e15a).
- **Proof:** daybound.co /health → "emailDelivery":"resend", warnings none; /, /login, /behrad, /behrad/30-min 200; Codex review in scratchpad codex-pt15/review1.md.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad's sign-off on the live site → DONE.

### 2026-12-21 — Claude (email: sign-up list + Resend)

- **State:** deployed (staging)
- **Changed:** (1) No sign-in email reached Behrad's new test addresses: staging only lets listed addresses create an account and silently skips the rest. Staging `SIGNUPS` secret set to `@bonanza.design,behrad.mirafshar@gmail.com`. (2) Email sender on staging moved from Cloudflare to Resend: `RESEND_API_KEY` secret uploaded from a file Behrad filled in (key not seen), `EMAIL_PROVIDER = "resend"` in `[env.staging.vars]` (commit "chore(staging): send email through Resend"), worker version 5d441b2d.
- **Proof:** /health → `"emailDelivery":"resend","warnings":[]`. First send attempt before verification failed with Resend 403 "The daybound.co domain is not verified" (worker log). After verification, a sign-in to behrad.mirafshar@gmail.com returned 200 with no errors in the worker log.
- **Owner:** Behrad
- **Blocker:** none
- **Result:** Behrad, 21.12.2026, after the Resend test email: "works".
- **Next:** production: upload the Resend key to the production environment, set `EMAIL_PROVIDER = "resend"` in `[env.production.vars]`, ship with the pt14 merge on his go.

### 2026-12-21 — Claude (merge review + staging)

- **State:** deployed (staging)
- **Changed:** Codex round 3 (merge with Jarek + trial sign-in) FAIL, 1 major: the signed-out trial page promised 14 free days to returning subscribers → fixed in 5b4e748. Behrad's new-account order built in 1aefb67. Codex round 4 verbatim "VERDICT: PASS". Staging: migrations 0029, 0030 applied (0031 earlier); worker version 548309ff, 2,666 KB compressed.
- **Proof:** scratchpad codex-pt13/review3.md, review4.md; 1,936 tests pass; staging /signup → /login?trial=1 shows "Start your 14-day trial"; /, /login, /behrad 200; dashboard routes redirect to sign-in when signed out.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad tests the new-account path on staging with a fresh address; then merge to main and deploy production on his go.

### 2026-12-21 — Claude (Codex review)

- **State:** tested
- **Changed:** Codex round 1 FAIL (3 major: keep-open lost on off/on, country only found on a tab visit, Qatar mapped to Bahrain) → fixed in 6870d9d → Codex round 2 verbatim "VERDICT: PASS". Part renumbered pt13 → pt14 because Jarek's `feat/pt13-DBA_App_UX_Fixes` (doc dated 18.12.2026) already holds pt13; migration is 0031 because his branch has 0029 and 0030.
- **Proof:** /private/tmp/claude-501/s/013731682987/scratchpad/codex-pt13/review1.md, review2.md; typecheck clean, 1,763 tests pass.
- **Note from Codex (not a fail):** a failed first calendar-country read is marked checked and not retried by the background job; the Calendars page visit and any calendar save still re-detect.
- **Owner:** Claude
- **Blocker:** staging has no Google sign-in keys, so a calendar cannot be connected there; staging tests the holiday rule from the London time zone only.
- **Next:** push, deploy to staging, Behrad tests; then merge Jarek's branch.

### 2026-12-21 — Claude

- **State:** proposed
- **Changed:** scope written; live page, production database and Behrad's Google calendar checked; date-holidays tested and bundle-sized.
- **Proof:** Evidence section above.
- **Owner:** Behrad
- **Blocker:** open item 1 (which country wins)
- **Next:** Behrad answers the open items and picks Calendly gaps; then build in worktree `../daybound.co-worktrees/pt14-DBA_Public_Holidays_And_Calendar_Sync`.

### 2026-12-21 — Claude (build)

- **State:** built, local only (not pushed, not deployed)
- **Changed:** commit `e404694` on `feat/pt14-DBA_Public_Holidays_And_Calendar_Sync`.
  - Public holidays (date-holidays 4.0.1, type `public` only) close a host's dates in the time zone of their working hours. Attached in `resolveSchedule` (src/engine.ts), so the booking page, teams and round-robin, polls, REST, MCP and the booking-time re-check all use it.
  - Migration `0031_holiday_settings.sql` (numbered after Jarek's 0029/0030, no dependency on them): on by default, country, optional region, per-holiday keep-open, detected country. No row means the defaults, so existing hosts are on without a backfill.
  - Country: chosen → followed Google holiday calendar (calendar list already read on the Calendars page; tested id map) → working-hours time zone → none. The card says "Detected from …".
  - Calendars page card "Public holidays and time off" (src/http/pages/holidays.ts, routes in src/http/holiday-routes.ts; one hook in dashboard.ts and dashboard-routes.ts).
  - New page `/dashboard/why-not-offered`: every candidate time of a day with its reason. Reasons come from `hostCandidateBlock`/`dayPlanner` in the slot engine, the same functions `computeSlots` uses; a test checks both give identical offered times.
  - date-holidays 4 needs `Temporal`, which Workers lack (Node has it). Fixed with an Intl time-zone adapter built on the app's own zone code; a Workers test runs every country.
- **Decided by the builder (not in scope, open for Behrad):**
  1. A date override on a holiday wins (the host set those hours on purpose). Calendly does the opposite.
  2. A region applies only to a country picked by hand; a detected country uses national holidays.
  3. Time zones shared by several countries map to the main one (e.g. Europe/Rome → Italy, Europe/Zurich → Switzerland).
  4. The why page covers personal meeting types the host owns; team types also depend on teammates' calendars, which it does not read.
  5. A calendar that cannot be read shows as a warning for the whole day.
- **Proof:** root `npm run typecheck` clean, `npm test` 90 files / 1,755 tests pass (new: 22 core, 17 Workers); cli typecheck clean, 43 tests pass, build OK; `npm run migrate:local` applied 0031. Worker bundle 2,400 → 2,638 KB gzip.
- **Owner:** Behrad
- **Next:** (superseded below) merge Jarek's `feat/pt13-DBA_App_UX_Fixes`, then staging.

### 2026-12-21 — Claude (Codex round 1 fixes)

- **State:** fixed, local only
- **Changed:** commit `6870d9d`.
  1. Switching holidays off and on no longer forgets the days kept open.
  2. The country from a Google holiday calendar is stored when a calendar is connected, reconnected, saved or disconnected, when the Calendars page opens, and once for every existing host by the 5-minute scheduled job (20 hosts per run). The booking page reads only the stored value; a failed calendar list keeps the earlier country.
  3. Time zone → country now comes from the IANA zone list (`scripts/gen-timezone-countries.mjs`). Each zone maps only to its own country; zones of countries the holiday library lacks (42, e.g. Qatar, Kuwait, Jordan) give "no country found" and the host picks.
  4. If the holiday settings or library fail, booking pages show normal times and log the error.
  - Migration 0031 gained `detected_checked_at` (edited in place: 0031 has not left this branch).
- **Proof:** root typecheck clean, 1,763 tests pass (+8: 2 core, 6 Workers); cli typecheck clean, 43 pass, build OK; local D1 re-migrated.

### 2026-12-21 — Claude (merge with Jarek's pt13 + trial sign-in)

- **State:** merged and fixed, local only (not pushed, not deployed)
- **Changed:**
  - `ff46475` merges `origin/feat/pt13-DBA_App_UX_Fixes` (4 commits, dashboard redesign, sign-in layout, onboarding at `/dashboard/welcome`, insights fix, migrations 0029 + 0030). No conflicts: git merged every file on its own; our hooks (holiday card on the Calendars page, holiday routes, detection on connect/save/disconnect, why-not-offered link) are intact.
  - `5b000dc` trial sign-in: "Start 14-day trial" → `/signup` → `/login?trial=1`. Signed out: heading "Start your 14-day trial", the email link creates the account (sign-ups closed: "New accounts are by invitation at the moment"), a card comes next, nothing is charged for 14 days. Signed in: straight to the plan page. The chosen plan stays in its cookie.
- **Proof:** root typecheck clean, 1,932 tests pass (96 files); cli typecheck clean, 43 pass, build OK. Fresh local D1 applies 0029 → 0030 → 0031 in order. Staging dry-run bundle 2,666 KB gzip. Dev server checked with curl after an email sign-in: `/login`, `/dashboard`, `/dashboard/welcome`, Calendars page with the holiday card ("Detected from the time zone of your working hours (Europe/London)"), `/dashboard/why-not-offered` (28.12.2026: 0 of 16, Boxing Day substitute; 29.12: 16 of 16), the public booking page (28.12 closed, 29.12 open), every dashboard link from the overview → 200.
- **Trial path (tested end to end):** button → trial sign-in page → email link → `/dashboard/welcome` → the plan gate sends a host with no plan to `/dashboard/billing/plan` → the homepage's plan is preselected. The trial is not lost.
- **Open for Behrad (found, not changed):** with payments on, a new host meets the plan page BEFORE onboarding (the plan gate blocks `/dashboard/welcome` until there is a plan), and after the card `/dashboard/billing/done` goes to Settings → Billing, not onboarding. Onboarding then only appears at the next sign-in. Which comes first, onboarding or the card, is a product call.
- **Next:** Behrad's call above; push and staging when he says go.

### 2026-12-21 — Claude (new-account order)

- **State:** built, local only (not pushed, not deployed)
- **Changed:** commit `1aefb67`.
  - Plan gate (`src/http/billing-routes.ts`): onboarding pages stay open with no plan until the account finishes or skips onboarding; then the plan page. The onboarding success page (`/dashboard/welcome/done`) is replaced by the plan page while there is no plan, because the booking link it shows is closed until then.
  - Plan page, trial accounts only: "**14 days free.** You can cancel at any time: choose “Cancel plan” in Settings → Billing and confirm in the email we send. Cancel during the 14 free days and nothing is charged." Accounts that had a plan keep "Continue to payment", no free-days promise.
  - Back from Checkout: `/dashboard?started=1`, the overview with the thank-you note (was Settings → Billing).
  - Trial sign-in page: "First you design your booking page, then you pick a plan. Your first plan starts with 14 days free; nothing is charged before they end." Signed in but not onboarded → onboarding first.
  - Unchanged: onboarded hosts, exempt accounts, payments off (production today).
- **Proof:** new Workers tests for the full path (homepage yearly plan still preselected after onboarding), skip path, an account that had a plan, an exempt account, payments off. Root typecheck clean, 1,936 tests pass; cli typecheck clean, 43 pass, build OK.
- **Builder's choice (open for Behrad):** the onboarding success page (booking link + website code) is skipped for a new paying account; after Checkout they land on the overview.

## Lessons

None yet.
