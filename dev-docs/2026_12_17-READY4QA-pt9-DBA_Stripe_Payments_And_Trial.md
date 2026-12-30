---
date_created: 2026-12-17
date_edited: 2026-12-30T23:08
last_session_id: d0df318f-936f-4d2a-a830-bbd0730ed0ca
status: READY4QA
series: daybound-booking-app
part: 9
lineage: ["DBA"]
progress:
  start_line: 120
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Payments are live and sign-ups are open since 31.12.2026. Live test passed:
    trial start and cancellation. Next: check the first real customer and charge.
executive_summary: >
  Daybound takes payment through Behrad's Stripe account. A new customer gives card details at sign-up,
  gets 14 days free, is emailed 3 days before the trial ends, and is then charged automatically.
  Live on daybound.co since 31.12.2026.
problem: >
  The homepage advertises Solo (€3 a month, €36 billed yearly) and Team (€6 a month, €72 billed yearly,
  up to 6 people) with "Start 14-day trial" buttons, but Daybound has no payment code at all and
  sign-up is limited to an allow-list.
evidence: >
  Live homepage pricing section read 17.12.2026 (curl https://daybound.co/). grep for
  stripe/subscription/trial in src: only the homepage copy ("Start 14-day trial" in
  src/http/pages/homepage/content.ts:64 and :74) and src/http/pages/homepage/pricing.ts; no billing
  code. Production SIGNUPS = behrad@bonanza.design, jarek@bonanza.design. Stripe docs (Context7,
  docs.stripe.com/api/events/types): customer.subscription.trial_will_end fires 3 days before a trial
  ends (Dashboard setting "Trial ending events", default 3 days); Stripe's own hosted reminder email
  goes 7 days before; Stripe advises checking subscription status and latest invoice before sending a
  reminder from that event. Terms published 17.12.2026 say the service is free of charge and the
  liability clause relies on that.
solutions: >
  READY4QA — live since 31.12.2026 (payments switched on in bbef142). To verify: the first real charge after a trial,
  the reminder 3 days before, a failed payment, a refund, and a sign-up by a stranger's email.
  SCOPE — Stripe Checkout in subscription mode with a 14-day trial and card collected up front;
  Stripe webhook to Daybound keeps each account's plan and status; on trial_will_end Daybound sends
  its own "your trial ends in 3 days, you will be charged" email; Stripe Customer Portal for card
  changes and cancelling. Interim: pricing buttons and "Start 14-day trial" link to a /coming-soon
  page. Terms get a paid-service section (price, trial, automatic renewal, cancellation, German
  consumer rules for subscriptions) before payments go live.
related_files:
  - dev-docs/2026_12_16-READY4QA-pt1-Daybound_Booking_App.md
  - dev-docs/2026_12_16-READY4QA-pt2-DBA_Looks_And_Embeds.md
  - dev-docs/2026_12_16-READY4QA-pt3-DBA_Homepage.md
  - dev-docs/2026_12_16-READY4QA-pt4-DBA_MCP_Settings_And_Bookings.md
  - dev-docs/2026_12_16-READY4QA-pt5-DBA_App.md
  - dev-docs/2026_12_16-PROGRESS-pt6-DBA_Prelaunch_QA.md
  - dev-docs/2026_12_16-READY4QA-pt7-DBA_Homepage_Features.md
  - dev-docs/2026_12_17-PROGRESS-pt8-DBA_Passkey_Sign_In.md
  - dev-docs/2026_12_21-PROGRESS-pt14-DBA_Public_Holidays_And_Calendar_Sync.md
claude_plans: []
tags: [dev-docs, daybound, payments, stripe, trial, pricing]
---

# pt9: DBA_Stripe_Payments_And_Trial

> Daybound takes payment through Behrad's Stripe account. A new customer gives card details at sign-up, gets 14 days free, is emailed 3 days before the trial ends, and is then charged automatically. Live on daybound.co since 31.12.2026.

## Scope

**In scope**
1. Interim "coming soon" page: every pricing button and every "Start 14-day trial" button goes to it. Ships first, on its own.
2. Stripe connection: Checkout (subscription mode, 14-day trial, card collected at sign-up), webhook endpoint, Customer Portal for card changes and cancelling.
3. Homepage pricing section updated to per-person prices.
4. Each account stores its number of paid people and Stripe status (trialing, active, past due, cancelled).
5. Daybound's own reminder email 3 days before the trial ends, sent from the `customer.subscription.trial_will_end` webhook after checking the subscription status.
6. Automatic charge when the trial ends (Stripe does this).
7. Terms: a paid-service section before payments go live.

**Not in scope (until decided)**
- Coupons, discounts, invoices with custom fields, tax handling beyond Stripe's defaults.

**Acceptance**
- With a Stripe test card: sign up → card taken → trial shows in dashboard → test clock moved to 3 days before end → reminder email arrives → moved past end → first charge succeeds → status active.

## Context

### Evidence
See frontmatter `evidence`.

### Decisions

- 17.12.2026, Behrad: every Cloudflare deploy goes local → GitHub → Cloudflare; never again deploy code that is not on GitHub. Answer: "whenever we push to Cloudflare, first GitHub needs to be updated. Never ever again bypassing GitHub." Written into CLAUDE.md ("Deploy") and dev-docs/lessons.md.

- 17.12.2026, Behrad approved the build agent's 3 choices from the Codex review rounds. Answer: "agree". (1) Saved emails (receipts, refund-by-hand and support notes, outside-end alerts) are retried every 5 minutes for 1 day, then dropped with an error log line. (2) Emailing support@daybound.co stays in the terms as a way to cancel, next to the "Cancel contracts here" link and the "Cancel plan" button (§ 309 No. 13 BGB: a consumer's cancellation in text form cannot be refused anyway). (3) The "Plan ended outside Daybound — check refund" alert is sent even when the refund is €0.00.

- 17.12.2026, Behrad: price changes announced by email at least 30 days ahead ("30 day fine"); yearly consumer plans cancelled after auto-renewal (§ 309 No. 9 BGB, 1 month's notice) are refunded by hand in Stripe, no automation ("hand"). Closes the 2 open assumptions from the paid-service terms.

- 17.12.2026, Behrad: cancel and withdraw forms work by inbox confirmation — "you insert your email, you go to your inbox, confirm or keep. build it like this." Nothing changes on a plan until the account's own inbox confirms. Supersedes the agent's choice that the form alone ends or schedules the end of a plan. (Sign-in stays not required, per § 312k BGB reading; whether the confirm click is allowed is on the lawyer's list.)

- 17.12.2026, Behrad: sell to everyone incl. consumers and build the 4 consumer-law items before go-live (option A): § 312k cancel button, § 312j order button ("zahlungspflichtig bestellen", own payment page), § 356a withdrawal button, § 312f order confirmation email; plus the terms checkbox. Answer: "a". Still unconfirmed (assumptions): 30-day price-change notice; manual pro-rata refund for consumer yearly plans after renewal.

- 17.12.2026, Behrad approved the build agent's 6 remaining choices ("all ok"): (1) the subscriber pays for everyone in the teams they manage, count follows the teams automatically; (2) free forever covers only Behrad and Jarek, not their team members; (3) 1 free trial per account, a returning customer pays from the start; (4) an account that never started a plan takes no bookings; (5) a person added mid-period is charged pro rata (Stripe default); (6) cancelling takes effect at the end of the paid period, no self-service switch between monthly and yearly.

- 17.12.2026, Behrad: polls behind the paywall too. Answer: "yes". Built: the public poll page (/p/:id) shows the calm "not taking bookings" page and refuses votes when the poll's host (or a team meeting type's managers) has no working plan; the host's poll dashboard was already behind the dashboard gate (test proves it). Billing off: unchanged.

- 17.12.2026, Behrad: the API and the AI assistant connection (MCP) are behind the paywall too, not only the dashboard and booking pages. Answer: "both should be behind the paywall. lots of folks these days specially work with mcp". Supersedes the build agent's choice to leave them open. Built: API answers 402 with a link to the plan page; every MCP tool returns a readable "no active plan" message; exempt, paying, past-due and covered accounts unaffected; billing off = nobody refused.
- 17.12.2026, Behrad: payments go through Stripe ("Probably I have a Stripe account, so we can put up the Stripe").
- 17.12.2026, Behrad: card details at sign-up, 14-day trial on Stripe, reminder 3 days before the trial ends, then automatic charge ("we get their payment information. It's 14 days trial on Stripe… 3 days before that your trial ends, you go automatically to paid").
- 17.12.2026, Behrad: monthly billing too, at €4 (Solo) and €8 (Team) a month; yearly stays €36 and €72 (yearly saves 25%). Answer to "€3.50/€7 or €4/€8": "4 and 8."
- 17.12.2026, Behrad: price per person, not per team: €4 per person a month, or €3 per person a month billed yearly (€36 a year). Supersedes the €8 / €72 Team plan above; one Stripe per-seat price per billing period, quantity = number of people. Answer: "per person, €4 monthly and €3 yearly". Homepage pricing section must be updated to match.
- 17.12.2026, Behrad: failed payment after the trial → booking page keeps working, dashboard shows a "please update your card" banner while Stripe retries; bookings stop only if Stripe finally cancels the subscription. Answer: "keep working with a banner".
- 17.12.2026, Behrad: behrad@bonanza.design and jarek@bonanza.design are free forever (no trial, no payment). Answer: "free forever for both of us".
- 17.12.2026, Behrad: payments go to his existing Stripe account, which belongs to Bonanza Design GmbH. Answer: "yes, it's under Bonanza Design GmbH".
- 17.12.2026, Behrad: prices include VAT for every customer (consumer or business); Stripe works out the VAT inside the price and sends the invoices. No business/personal split for now ("this Christmas time, we're doing this for fun… Let's just include VAT for now"). Stripe prices use tax_behavior = inclusive.
- 17.12.2026, Behrad: soft launch, no advertising; for now pricing buttons go to a small "we are working on it" page instead of a sign-up.

### Open questions (Behrad's calls, one at a time)
1. ~~Billing period~~ — decided 17.12.2026: monthly €4 / €8 and yearly €36 / €72.
2. ~~Team plan size~~ — resolved 17.12.2026 by per-person pricing (no team limit).
3. ~~Failed payment~~ — decided 17.12.2026: keep working with a banner until Stripe gives up.
4. ~~Existing accounts~~ — decided 17.12.2026: Behrad and Jarek free forever.
5. ~~Stripe account~~ — decided 17.12.2026: Behrad's existing Stripe account, owned by Bonanza Design GmbH.
6. ~~VAT~~ — decided 17.12.2026: included in the price for everyone; Stripe handles VAT and invoices.

All open questions closed 17.12.2026.

## Progress

### 2026-12-31 — Claude (payments live, sign-ups open)

- **State:** deployed; live sign-up, trial start and cancellation verified once with a real card
- **Changed:** live Stripe product, 2 prices, customer portal and webhook created; `BILLING_ENABLED = "1"` in production; free-forever list set; `SIGNUPS` set to open. Daybound now ignores subscriptions of other products in the same Stripe account (`alertOutsideEnd`, test added).
- **Proof:** 1,986 tests pass. Live test: monthly plan, 14-day trial, 0 euros invoiced, terms and order confirmation recorded, cancelled in Settings, Stripe `cancel_at` equals the trial end, receipt email sent.
- **Decisions (Behrad):** launch with payments; he reported that the lawyer confirmed; sales to private customers in other EU countries are below 10,000 euros a year, so the Stripe registration changes to "small seller" on 31.12.2026 at 23:50 Berlin time.
- **Not tested live:** a real charge after the trial, the 3-day reminder, a failed payment, a refund.
- **Good to know:** the Stripe account is shared with other products and shows the public name "Bonanza Studios" to customers.
- **Owner:** Claude
- **Blocker:** none
- **Next:** check the first real customer sign-up and the first real charge.

### 2026-12-17 — Claude (deploy order rule; live site ahead of GitHub)

- **State:** proposed rule recorded; GitHub not yet updated.
- **Changed:** Today's 2 production deploys (5c81bf52 with pt9–pt11, then 2662cede with pt12 polls merge 2b19cf3) and the staging deploy went straight from this computer to Cloudflare, while origin/main stayed at 84d07ee. Behrad ruled: local → GitHub → Cloudflare, every time. Rule added to CLAUDE.md and lessons.md.
- **Proof:** origin/main 84d07ee; production worker version 2662cede-c84c-48b6-93ac-366868bc683d runs local main 2b19cf3.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** push main (and feat/pt9-DBA_Stripe_Payments_And_Trial, which staging runs) to GitHub so GitHub matches what is live.

### 2026-12-17 — Claude (main deployed to daybound.co, billing off)

- **State:** deployed (production), billing switched off.
- **Changed:** Behrad: "go". pt9 merged into main (fae435a, 1710 tests pass); production D1 migrations 0024–0028 applied (restore bookmark before them: 0000007a-00000000-00005144-cb6adcbd3405e3c0aa8be9a25253a31a); main deployed to worker `daybound`, version 5c81bf52 (previous 27a115a5). Includes the pt10 sign-in and pt11 Booking Studio redesign.
- **Proof:** BILLING_ENABLED "0" in the deploy output; /, /login, /terms, /privacy, /imprint, /coming-soon, /behrad 200; /dashboard 302 (sign-in); /login shows the new design; no "Cancel contracts here" footer and /cancel-contract 404 (inert while billing is off, by design).
- **Owner:** Behrad
- **Blocker:** none
- **Next:** push main to GitHub (not done, needs Behrad's go); Behrad's payment test on staging; go-live steps for billing.

### 2026-12-17 — Claude (Codex review rounds 1–5, test copy redeployed)

- **State:** Codex review PASS (round 5); deployed to staging.daybound.co only.
- **Changed:** Codex review of the whole build (main + pt9). Round 1 FAIL: double subscriptions from 2 payment tabs; renewed-yearly cancellation ignored the 1-month notice; exempt managers opened bookings for unpaid teammates. Fixed in cabdeb9, 95fe5d1, c52318a, 6c7c1e2: compare-and-set plan record + 5-minute reconciler (duplicates refunded and cancelled, recorded before acting); one customer cancellation path (Daybound form / "Cancel plan" button via inbox link; cancel removed from the Stripe portal, config bpc_1UngaDL5qpY9wco0BVMV6OuZ refreshed: cancel False, card True, invoices True); ends from outside Daybound raise a durable support alert with the refund basis; durable email outbox (0028); host entitlement checked at both booking-host write points. Redesign, security and data checks: no findings.
- **Proof:** Tests 1710 passed (re-run by Claude); no Stripe key in commits; Codex round 5 verbatim "VERDICT: PASS". Staging: migrations 0025–0028 applied; STRIPE_PUBLISHABLE_KEY (test, public) set in [env.staging.vars]; deployed; /, /login, /terms, /cancel-contract, /withdraw-contract, /imprint, booking page 200; footer links present; production home 200.
- **Open choices:** the 3 review-round choices were approved by Behrad ("agree", see Decisions).
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad runs the new payment page and the inbox cancel on staging; then go-live steps.

### 2026-12-17 — Claude (Codex round 4: 3 new findings)

- **"Cancel plan" goes through the inbox too** (Behrad's rule): the button sends the same single-use link as the public form to the account's own address (nothing to type), the page says "Check your inbox", nothing changes until the link's confirmation button. Same limit as the form (3 an hour per address). Terms updated. Replaces round 3's skip-the-inbox choice.
- **Duplicate refunds can't lose their note:** each duplicate is recorded in D1 (`duplicate_subscriptions`, migration 0028) BEFORE its refund and cancel — pending → settled (refund result or "refund by hand", cancelled) → notified (note stored in the outbox). The 5-minute cron finishes any unfinished one, even once Stripe shows it cancelled; a recorded refund outcome is never refunded again. Support now gets one note per cancelled duplicate.
- **Daybound's own scheduled end never alerts:** on `customer.subscription.deleted`, an end at or after the date in `metadata.daybound_cancel` is Daybound's (whenever it was set, however late Stripe ran it); an end before that date still alerts.
- Checks: `npx tsc --noEmit -p .` OK; `npm test` → Tests 1710 passed (1710), Test Files 88. Not deployed.

### 2026-12-17 — Claude (Codex round 3: one cancellation path, alerts, durable emails)

- **One way to cancel.** The Stripe customer portal no longer offers cancelling (`scripts/stripe-setup.mjs`: `subscription_cancel: { enabled: false }`; card update and invoices stay). Customers cancel only through Daybound's flow: `/cancel-contract` (inbox link) or the new **Settings → Billing → "Cancel plan"** button, which opens the same § 312k confirmation page (the session stands in for the inbox step). The webhook no longer changes any plan: `handleOutsideCancellation` and its `decl_stripe_*` declarations are removed.
- **Ended outside Daybound → alert only.** Any end Daybound did not make (Stripe Dashboard, API, an old portal page; a date set, or cancelled at once) stores and sends support "Plan ended outside Daybound — check refund: €X", keyed `outside:<subscription>:<Stripe event>` (cancel → keep → cancel = a fresh alert each time). Daybound's own ends are recognised by what it writes in the same Stripe call: `metadata.daybound_cancel` = the date it set (cleared on "Keep my plan"), or `cancellation_details.comment` "daybound:withdrawal|duplicate|account_deleted" on an immediate cancel. Non-payment ends (`payment_failed`/`payment_disputed`) and a previously set date being reached do not alert. The refund basis is the ORIGINAL paid-through date: the paying invoice's own line period (`subscription_cycle`/`subscription_create`), which a later `cancel_at` never shortens (yearly: the terms' months × 1/12 rule; monthly: unused days' share of the invoice).
- **Own flow, cancel → keep → cancel.** The renewed-yearly check and the one-month notice now use the invoice's paid-through date, so each new cancellation gets fresh notice, calculation and emails. Checked in Stripe test mode 17.12.2026: a `cancel_at` before the period end shortens `current_period_end`; removing it restores the original; an empty metadata value removes the key; DELETE stores `cancellation_details.comment`; invoice lists carry the line `period`.
- **Durable emails** (new migration `0028_pending_emails.sql`): declaration receipt, refund-by-hand note, support forward, outside-end alert, duplicate-subscription note, and "cancellation not finished automatically" are stored first (stable id), marked sent only after the provider accepts, retried by the 5-minute cron for a day (288 tries), then given up with an error log line; sent rows deleted after 30 days. A confirmed declaration still 'received' 15 minutes on (stopped mid-way) is reported to support once. Not durable on purpose: the inbox-link email (it carries the link's secret, which is never stored; the customer can ask again) and the § 312f order confirmation (already claim/release + webhook retry).
- **Terms:** cancel via the footer link / page or Settings → Billing → "Cancel plan" (or email support); "Manage billing" is for card and invoices only, no cancelling there; the one-month rule for renewed yearly plans kept. Trial-reminder email link now reads "Settings → Billing".
- **Stripe re-run needed (test mode, portal `bpc_1UngaDL5qpY9wco0BVMV6OuZ`):** `set -a; . ~/.daybound-stripe-test.env; set +a; node scripts/stripe-setup.mjs` (from the worktree; default base URL https://daybound.co matches the existing config).
- Agent's choices, not yet Behrad's: emails retried for one day; emailing support stays a way to cancel in the terms; an outside end alerts even when nothing is left to refund (shows €0.00).
- Checks: `npx tsc --noEmit -p .` OK; `npm test` → Tests 1709 passed (1709), Test Files 88. Not deployed.

### 2026-12-17 — Claude (Codex round 2: the same 3 items, closed at the root)

- **One billable subscription per account, under concurrency.** The account row is now written only by compare-and-set on the stored subscription id (`upsertIf`; the blind `upsert` is removed), so two payment completions at the same moment cannot overwrite each other — the loser reads again, finds the other subscription, and the newer one is refunded + cancelled (`keepOldest`, oldest kept, idempotent per subscription, support emailed). Safety net in the 5-minute cron (`sweepDuplicates`): every account with a Checkout order in the last 7 days is checked straight in Stripe (Search on `metadata['daybound_user_id']`, across customers, because two tabs make two customers); any extra working subscription is refunded + cancelled, the record points at the oldest. Concurrency probe: 5 accounts × 2 simultaneous completions → exactly 1 working each; the probe fails when the compare-and-set is disabled.
- **One cancellation rule.** Chosen: handle it on the webhook, not by removing cancel from the portal — it also catches Stripe Dashboard cancels and older portal configs, needs no Stripe re-setup, and the terms stay true. Any `customer.subscription.updated` that shows a renewed yearly plan set to end (by the portal or the Dashboard) gets the form's rule: ends one month after the cancellation (an earlier end someone set is kept), support gets "Refund by hand: €X", the customer gets the confirmation. Recorded as a declaration (`decl_stripe_<sub>_<period end>`, once per subscription year, finished on Stripe's retry if interrupted). Daybound's own cancels write `metadata.daybound_cancel = cancel_at` in the same Stripe call, so they are not handled twice. Terms line on renewed yearly plans now says it applies however you cancel, including Manage billing. `scripts/stripe-setup.mjs` unchanged; nothing to re-run.
- **Hosts.** The rule moved to `core/domain/bookable.ts` and is enforced where host sets are WRITTEN: `changeBookingHosts` (add / hand-off; new refusal `not_bookable`; removal never checked) and the booking commit in the coordinator (every new booking and every reschedule, from page, API, MCP, poll or dashboard: a required/only host without a plan refuses, a round-robin or optional one is left out). These are the only two writers of a booking's hosts (`replaceHosts`, `createWithLocks`); API and MCP have no host-change endpoint.
- Agent's choices, not yet Behrad's: the duplicate sweep looks back 7 days of Checkout orders; a renewed yearly plan cancelled in the portal is ended one month later even though the customer picked "end of period" there (they are refunded the rest, per the terms); only one outside cancellation per subscription year is handled (cancel → renew in the portal → cancel again in the same year keeps the portal's year-end and sends no refund note).
- Checks: `npx tsc --noEmit -p .` OK; `npm test` → Tests 1700 passed (1700). Not deployed.

### 2026-12-17 — Claude (3 Codex review fixes)

- **Two payment tabs → never two subscriptions.** Checkout and the terms tick (consent) refuse when the account already has a working plan, including one just paid in another tab whose webhook has not arrived (the account's other Checkout Sessions of the last 24 h are read back from Stripe; the paid one is recorded on the spot; the payment page then sends the customer to Billing instead of charging). Backstop in `syncSubscription`: when a second subscription of the same account is working while the stored one is too (both re-read from Stripe), the NEWER one is refunded (credit notes, idempotency key `daybound-duplicate:<sub>`) and cancelled at once, support is emailed, the record keeps the older one; retries and later events change nothing; a failed refund still cancels and tells support to refund by hand.
- **Renewed yearly plans.** An ordinary cancellation (or late withdrawal) of a yearly plan that has renewed at least once now ends one month after the confirmation (or a later wished day), when that is before the paid year ends. "Renewed" = the current yearly period started after the first paid one (trial end or start) AND a paid `subscription_cycle` invoice was created in this period. Support gets "Refund by hand: €X" with the calculation (whole + partial months × a twelfth of the yearly price) and the Stripe invoice id; the customer's confirmation says the unused part (€X) is refunded to their card after the plan ends. No automatic refund.
- **Who may be booked.** A person is bookable only when exempt, paying, or covered by a PAYING manager; exempt covers only that person. One resolver (`resolveHosts` with `hostGate`) used by the public booking page (page, confirm, booking), REST and MCP (slots, booking, reschedule), dashboard and guest reschedule. Round robin offers only bookable people; a collective event is closed when any REQUIRED host is not bookable (optional ones are left out); a page is open when at least one host is bookable. Polls book their host alone, so a poll is open when its host is bookable. A team of only exempt people (Behrad + Jarek) works.
- Agent's choices, not yet Behrad's: refund counted per month (whole months + days of the broken month), from a twelfth of the yearly list price × people, not from the invoice total; support refunds after the plan has ended (the customer can still choose "Keep my plan" until then); the one-month notice runs to the same date next month; a collective meeting whose required host lost their plan cannot be moved (cancelling still works).
- Checks: `npx tsc --noEmit -p .` OK; `npm test` → Tests 1689 passed (1689). Not deployed.

### 2026-12-17 — Claude (inbox-confirmed cancel and withdraw)

- **State:** implemented + tested locally (commit 5f8f326; not deployed)
- **Changed:** form takes only the email and changes nothing; matched address gets a single-use 7-day link (Confirm / Keep my plan), unmatched gets "no plan found" + support; the link opens the § 312k confirmation page with the legal fields and the final button; only that button acts; each step stored in the 0025 tables; owner notice removed; terms updated.
- **Proof:** re-run by Claude: tsc OK, Tests 1638 passed (1638); no Stripe key in commits since 6bf3d41.
- **Open choices (agent's):** link valid 7 days; 14-day withdrawal counted from the first form, not the click; "Keep my plan" opens a page with 1 button (mail scanners open links); if the account lookup fails the link is still sent and the confirm step re-checks.
- **Test publishable key** saved in ~/.daybound-stripe-test.env (STRIPE_PUBLISHABLE_KEY, same account as the test secret key).
- **Owner:** Claude
- **Blocker:** none
- **Next:** after the pt10/pt11 merge into main, merge main into pt9, deploy staging with migration 0025 + publishable key, re-run payment tests; then Codex review of the whole build (Behrad's ask).

### 2026-12-17 — Claude (cancel and withdraw through the inbox)

- Built Behrad's inbox decision for `/cancel-contract` and `/withdraw-contract`: first form = address only, changes nothing, page identical for every address; matched address gets a single-use link (7 days, only its hash stored) with "Confirm …" and "Keep my plan"; no plan → "no plan found" email with the support address; the link opens the § 312k confirmation page (name, contract, ordinary/extraordinary + reason, wished end) and only its button acts; "Keep my plan" closes the request. Each step stored (`contract_requests` in migration 0025, linked to `contract_declarations.request_id`). Owner notice email removed; the receipt now carries the "Keep my plan" way back when the plan ends later. Terms text updated. Rate limits unchanged (on the first form).
- Agent's choices, not yet Behrad's: link lasts 7 days; a withdrawal asked for inside the 14 days counts as in time even if the link is clicked after (the request time counts); the "Keep" link in the email opens a page with one button (mail scanners open links, so a plain link must not act); a failed account lookup still sends a link (the confirm step re-checks and forwards to support).
- Lawyer's list: whether requiring the inbox click is allowed under § 312k / § 356a BGB.
- Checks: `npx tsc --noEmit -p .` OK; `npm test` → Tests 1638 passed (1638). Not deployed.

### 2026-12-17 — Claude (consumer-law items, Opus agent)

- **State:** implemented + tested locally (commit c6fa91e; not deployed anywhere)
- **Changed:** own payment page (Stripe Checkout elements mode) with button "Order with obligation to pay (Zahlungspflichtig bestellen)", pre-button summary and required terms tick box (consent stored); order confirmation email with terms, withdrawal instructions and model form; "Cancel contracts here" and "Withdraw from contract here" in every footer, no sign-in, rate-limited (10/hour per network, 3/hour per email), same page whether or not an account matches, "Keep my plan" undo for the owner; withdrawal within 14 days cancels now and refunds in full; migration 0025_consumer_contracts.sql; terms updated.
- **Proof:** re-run by Claude: tsc OK, Tests 1632 passed (1632); no sk_test/sk_live key in commits since ae1dfbd. Agent: local preview created a Stripe test session (2 people, €0 due, 14-day trial, tax on), not paid.
- **Open choices (agent's, not Behrad's):** English label first with German in brackets; everyone treated as consumer for withdrawal; 100% refund on withdrawal; a later wished end date ends the plan on that date with charge up to that day; extraordinary cancellation set to period end + support review; support reply promise 2 working days (14 days for extraordinary); people count chosen on plan page only; footer links hidden on embedded booking pages; abuse risk: anyone knowing a customer's email can end the plan in the first 14 days (owner emailed, manual restore).
- **For the lawyer:** German wording of the withdraw button; § 312j layout; 14-day deadline counting (end of 14th day, Berlin time); terms say a consumer pays for days used before withdrawing but the code refunds in full — must match; email as durable medium; extraordinary cancellation handling.
- **Owner:** Behrad
- **Blocker:** STRIPE_PUBLISHABLE_KEY not set on staging (payment page shows "Payments are not set up yet" until it is); migration 0025 not applied to staging.
- **Next:** Behrad provides the test publishable key; then Claude applies 0025 + deploys staging and re-runs the payment tests.

### 2026-12-17 — Claude (consumer-law build: order button, order email, cancel and withdraw buttons)

- **State:** implemented + tested locally (not merged, not deployed; all inert while BILLING_ENABLED is off)
- **Changed:** (1) § 312j: Daybound's own payment page `/dashboard/billing/pay` (Stripe Checkout `ui_mode: elements`, Stripe.js `endive`, `assets/daybound/checkout.js`); summary right above the button (plan, people, price incl. VAT per period, trial + first-charge date, renewal, how to cancel), required terms box (links /terms, /privacy; consent stored with terms version in `billing_orders`), button "Order with obligation to pay (Zahlungspflichtig bestellen)". People are chosen on the plan page (no longer adjustable on Stripe's side). Report-only CSP adds the Stripe hosts on that page only. (2) § 312f: order confirmation email, once (webhook or return, whichever first), with order, withdrawal instructions + model form and the full terms in the email. (3) § 312k: `/cancel-contract`, no sign-in, footer link everywhere (not in embedded booking pages); ordinary/extraordinary + reason, wished end; Stripe re-read, end set at period end (or later wished day, no proration); receipt + owner notice with "Keep my plan" (new button on Settings → Billing); unmatched → support. (4) § 356a: `/withdraw-contract`; within 14 days (end of 14th day after the order, Berlin) → cancel now + full refund via credit note; later → ordinary cancellation. (5) Terms: order steps, button wording, cancel/withdraw pages, Keep my plan, confirmation email. Migration `0025_consumer_contracts.sql` (billing_orders, contract_declarations). New var `STRIPE_PUBLISHABLE_KEY`.
- **Proof:** `npx tsc --noEmit -p .` clean; `npm test` → Tests 1632 passed (1632). Local preview (`wrangler dev --env production --port 8792`, test key): sign-in → plan → payment page 200 with the summary, button and Stripe.js; Stripe read-back of the session: `ui_mode elements`, open, qty 2, €0 due, automatic tax on, billing address required, card always, email prefilled; session expired afterwards, no payment made. `/cancel-contract` signed out → receipt page + 2 emails logged. Test-mode probes: cancel_at / cancel_at_period_end / resume combinations, credit-note refund of a paid invoice (test objects deleted).
- **Owner:** Behrad (open items + lawyer review), Claude (merge)
- **Blocker:** STRIPE_PUBLISHABLE_KEY must be set before the payment page works (staging too); lawyer review before go-live.
- **Next:** Behrad's answers to the open items; lawyer review of the button wording, emails and terms.

### 2026-12-17 — Claude (paid-service terms, legal agent)

- **State:** implemented (commit 4fb39ba, not deployed — release only together with BILLING_ENABLED)
- **Changed:** terms: plans and prices, trial, ordering steps, payment and invoices, renewal and cancelling, failed payment, price changes (30-day notice), consumer right of withdrawal + model form, liability rewritten for a paid service, account deletion ends the plan. Privacy: Stripe Payments Europe as recipient, stored plan data, legal bases, invoice retention 8 years. DPA unchanged (Stripe sees only the paying customer, not guests).
- **Proof:** 1603 tests pass.
- **Assumptions for Behrad:** 30-day price-change notice (consumer courts may require active consent); removing a person mid-period credits the next invoice (Stripe default); yearly consumer plans after renewal cancellable monthly with pro-rata refund (§ 309 No. 9 BGB) — manual refund for now; account deletion ends the plan with no refund; Stripe ids kept after deletion (cleanup job needed later).
- **Go-live blockers found (consumer law):** § 312k BGB cancel button (public "Cancel contracts here" link + form + instant confirmation email; Stripe portal does not meet it); § 312j BGB order button (Stripe hosted Checkout has fixed labels only — verified in Stripe docs: submit_type auto/pay/subscribe/book/donate, not settable in elements mode — so a custom "zahlungspflichtig bestellen" button needs Checkout elements mode); EU withdrawal button (§ 356a BGB, since 19.06.2026); contract confirmation email with terms + withdrawal instructions (§ 312f BGB); terms checkbox at checkout (consent_collection.terms_of_service). A lawyer must review before go-live.
- **Owner:** Behrad
- **Next:** Behrad decides whether to build the consumer-law items or sell to businesses only.

### 2026-12-17 — Claude (end-to-end test on the test copy)

- **State:** tested (Stripe test mode, staging.daybound.co)
- **Changed:** new `[env.staging]` in wrangler.toml: Worker daybound-staging at staging.daybound.co, own D1 daybound-staging (migrations 0001–0024 applied), KV daybound-staging-cache, R2 daybound-staging-avatars, queues daybound-staging-tasks(+dlq), BILLING_ENABLED=1, test portal config. Secrets from ~/.daybound-staging-secrets.env (test key only; exempt list = Jarek only so Behrad goes through payment). Stripe test webhook we_1UngxEL5qpY9wco0u2V3etam → /webhooks/stripe, 7 events. (An empty KV namespace "production-CACHE" was created by mistake and deleted at once.)
- **Proof:** (1) Behrad signed up and paid with 4242 → Stripe: trialing, trial end 31.12.2026, qty 1, €4 inclusive, automatic tax on, card on file, missing card → cancel; Daybound stored trialing. (2) Booking page open during trial. (3) trial_will_end: Stripe does not send it when the trial is shortened; a correctly signed trial_will_end for the real subscription returned 200 → reminder email path ran (Behrad to confirm inbox). (4) trial_end=now → invoice 5C14B552-0003 paid €4.00, Daybound active. (5) Stripe's always-failing test card + immediate charge → past_due in Stripe and Daybound, booking page stays open. (8) Seat job: quantity corrected 2→1 within 5 min; adding a team member → 1→2 within 5 min. (7) Portal session opens; card update, cancel at period end, invoice history on. (6) Subscription cancelled → Daybound canceled → booking page and poll page show "Not taking bookings right now". (10) Unsigned webhook → 400; replayed event → "duplicate".
- **Findings:** VAT on the test invoice is €0 with taxability_reason "not_collecting": Stripe test mode has no tax registration. Live mode needs registrations (Germany, EU OSS) or VAT is not collected. The other "pending" webhook on checkout.session.completed is an old WooCommerce endpoint (v2.bonanza.design), not Daybound.
- **Not tested live:** API/MCP 402 and Jarek exemption (automated tests only); past-due banner seen only in automated tests.
- **Owner:** Behrad
- **Blocker:** none
- **Update 17.12.2026:** Behrad confirmed the reminder email arrived (screenshot): subject "Your Daybound (test) trial ends on 19 December 2026", €4.00 a month, 1 person, VAT included, Manage billing link. Test 3 passed.
- **Next:** terms paid-service section, Stripe dashboard settings, go-live.

### 2026-12-17 — Claude (step 1 live)

- **State:** deployed
- **Changed:** homepage per-person prices (Monthly €4, Yearly €3 a month / €36, VAT included), comparison table per person (€36 / €216), all 4 "Start 14-day trial" buttons → new /coming-soon page; Solo/Team wording removed (commit 606e654, fast-forwarded into main).
- **Proof:** 1486 tests pass; production version 906b8807-bdcc-4444-a96d-9b55d9cbe201; live /, /coming-soon, /features, /calendly-alternative, /imprint, /privacy, /login, /behrad/30-min all 200; live homepage has 4 trial buttons pointing to /coming-soon.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** step 2, Stripe connection — needs Stripe test keys from Behrad.

### 2026-12-17 — Claude

- **State:** proposed
- **Changed:** scope doc created from Behrad's decisions.
- **Proof:** see Evidence.
- **Owner:** Behrad
- **Blocker:** open questions above.
- **Next:** Behrad says go to build (coming-soon page first, then Stripe). (Done 17.12.2026: go given; step 1 live.)

### 2026-12-17 — Claude (build, Stripe payments)

- **State:** implemented + tested locally (not merged, not deployed)
- **Changed:** commit c1c54c1 on `feat/pt9-DBA_Stripe_Payments_And_Trial`. Switch `BILLING_ENABLED` (off = site exactly as before). Checkout (subscription, per-person price, people adjustable, 14-day trial once per account, card always, automatic tax, billing address); `POST /webhooks/stripe` (own HMAC check, 5-min tolerance, once per event id, subscription re-read from Stripe); trial reminder email; dashboard plan gate; past-due banner; Settings → Billing + Customer Portal; closed booking page once Stripe cancels; `BILLING_EXEMPT_EMAILS`; seat job in the 5-minute cron; migration `0024_billing.sql`; `scripts/stripe-setup.mjs`; docs rows. Code: `src/core/domain/billing.ts`, `src/adapters/{stripe,billing-service,billing-env}.ts`, `src/adapters/d1/billing.ts`, `src/http/billing-routes.ts`, `src/http/pages/billing.ts`.
- **Proof:** `npx tsc --noEmit -p .` clean; `npm test` → Tests 1546 passed (1546); cli suite 43 passed. Stripe test mode: product `daybound_person`, prices `daybound_person_monthly` (€4, month) and `daybound_person_yearly` (€36, year), both VAT inclusive, portal `bpc_1UngaDL5qpY9wco0BVMV6OuZ`; setup script re-run finds all four. Local preview (`wrangler dev --env production --port 8791`): sign-up → plan page → Stripe returned a `checkout.stripe.com` URL; session read back: subscription mode, card always, billing address required, automatic tax on, 2 people, €0 due today (trial). Portal sessions (plain and "update card") open for a test customer.
- **Seat rule (built, Behrad to confirm):** a subscriber pays for themself + everyone in the teams they manage (owner/admin); those people need no plan; exempt people are not counted; the number follows the teams automatically (cron, within 5 minutes), so the number picked at Checkout is only the starting value.
- **Owner:** Behrad (open items + go-live), Claude (merge after the security worktree lands; migration may be renumbered).
- **Blocker:** terms paid-service section (scope item 7) before going live.
- **Next:** Behrad answers the open items; go-live checklist: live keys, live prices via the setup script with `--live`, webhook endpoint + secret, `BILLING_EXEMPT_EMAILS`, open `SIGNUPS`, Stripe retry/cancel settings, then `BILLING_ENABLED=1`.

## Lessons
- 2026-12-17: a `wrangler dev --env production` preview reads `.dev.vars.production`, not `.dev.vars` (see dev-docs/lessons.md).
