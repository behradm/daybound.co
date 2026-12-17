---
date_created: 2026-12-17
date_edited: 2026-12-17T15:10
last_session_id: d0df318f-936f-4d2a-a830-bbd0730ed0ca
status: SCOPE
series: daybound-booking-app
part: 9
lineage: ["DBA"]
progress:
  start_line: 91
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Scope opened from Behrad's decisions on 17.12.2026. Nothing built. Next: Behrad answers the open
    questions one at a time (decided: per person, €4 a month or €3 a month billed yearly; failed payment keeps the page working with a banner; Behrad and Jarek free forever; Stripe account = Bonanza Design GmbH; VAT included for everyone. All questions closed; next: Behrad's go to build).
executive_summary: >
  Daybound takes payment through Behrad's Stripe account. A new customer gives card details at sign-up,
  gets 14 days free, is emailed 3 days before the trial ends, and is then charged automatically.
  Until payments are ready, every pricing button leads to a short "coming soon" page.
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
claude_plans: []
tags: [dev-docs, daybound, payments, stripe, trial, pricing]
---

# pt9: DBA_Stripe_Payments_And_Trial

> Daybound takes payment through Behrad's Stripe account. A new customer gives card details at sign-up, gets 14 days free, is emailed 3 days before the trial ends, and is then charged automatically. Until payments are ready, every pricing button leads to a short "coming soon" page.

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

## Lessons
None yet.
