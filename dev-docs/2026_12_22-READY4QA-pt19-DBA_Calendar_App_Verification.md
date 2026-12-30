---
date_created: 2026-12-22
date_edited: 2026-12-30T23:08
last_session_id: d0df318f-936f-4d2a-a830-bbd0730ed0ca
status: READY4QA
series: daybound-booking-app
part: 19
lineage: ["DBA"]
progress:
  start_line: 90
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Both approvals are in: Google on 29.12.2026, Microsoft on 30.12.2026.
    Outlook connects live. Open: Outlook busy-time check and Behrad's sign-off.
executive_summary: >
  Get Google and Microsoft to verify Daybound, so people connecting a calendar
  see no "unverified app" warning and the 100-user Google cap goes away.
problem: >
  Both calendar apps work but are unverified.
evidence: >
  pt6 (both apps registered and tested 17.12.2026); Google and Microsoft documentation read 22.12.2026.
solutions: >
  READY4QA — both approvals are in and Outlook connects live. To verify: a busy Outlook event
  blocks that time on the booking page.
  Google: domain proof, branding check, video, scope texts, submission.
  Microsoft: partner account for Bonanza Design GmbH, publisher domain, verified publisher.
related_files:
  - dev-docs/2026_12_16-PROGRESS-pt6-DBA_Prelaunch_QA.md
  - dev-docs/lessons.md
claude_plans: []
tags: [dev-docs, daybound, calendars]
---
# pt19: Calendar App Verification

> Get Google and Microsoft to verify Daybound, so people connecting a calendar see no "unverified app" warning.

## Scope

### Google, in order

1. Search Console: verify `daybound.co` with a Google account that is an owner or editor of the `Daybound` Cloud project.
2. Google Cloud, project `Daybound`, Audience: publish the app (Testing → In production).
3. Branding: run "Verify branding", then "Publish branding". Data access can only be submitted once branding is published.
4. Record the video, upload to YouTube as Unlisted.
5. Data access / Verification Center: paste the texts below and the video link, submit.

### Text for each permission

**calendar.freebusy**

> Daybound is a booking page. When a guest opens a host's booking page, we query free/busy for the calendars the host chose, so that times when the host is busy are not offered. We receive only busy intervals, not event details. Results are cached for at most 60 seconds and are not stored in our database. This is the narrowest scope that returns busy times.

**calendar.events**

> When a guest books, Daybound creates the meeting in the calendar the host chose, with the guest as attendee and, if the host picked it, a Google Meet link. When the booking is rescheduled or cancelled, Daybound updates or deletes that same event. We touch only events Daybound created. calendar.freebusy and the read-only scopes cannot create events. calendar.events.owned is not sufficient, because hosts can choose a shared calendar they can write to but do not own.

**calendar.calendarlist.readonly**

> After connecting, the host sees a list of their calendars and chooses which ones to check for conflicts and which one receives new bookings. We also use the identifier of a followed Google public-holiday calendar to find the host's country, so public holidays can be closed on the booking page. We read the list only and never change it. calendar.freebusy does not return the list of calendars.

### Video shots (English, one take, about 3 minutes)

1. Open `https://daybound.co` with the address bar visible, then sign in and open Calendars.
2. Click "Connect Google Calendar". On Google's consent screen, show the app name "Daybound" and the full address bar, so the `client_id` can be read. Show all 3 permissions, then allow.
3. Calendar list: back on Calendars, show the calendars to check, the calendar for new bookings, and the public holidays country.
4. Free/busy: in Google Calendar, show an event marked Busy. Open the booking page and show that time is not offered.
5. Events: book a time as a guest. Show the event in Google Calendar. Reschedule it, show it moved. Cancel it, show it is gone.
6. Disconnect the calendar on the Calendars page.

Record in a Google account without private events.

### Microsoft, after Google

Requirements from Microsoft's documentation: a verified Microsoft AI Cloud Partner Program account (partner global account) for Bonanza Design GmbH; the directory holding the app linked to that account; a publisher domain that is not `*.onmicrosoft.com`; the email domain used in partner verification matching the publisher domain or a domain verified in the directory; a work account with multifactor sign-in, not a personal Microsoft account.

## Context

### Evidence

- https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification
- https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification
- https://github.com/microsoftdocs/entra-docs/blob/main/docs/identity-platform/publisher-verification-overview.md
- No Search Console record in the DNS of daybound.co on 22.12.2026.

### Decisions

- 22.12.2026, Behrad: do both, Google first.

## Progress

### 2026-12-31 — Claude (Outlook connected live)

- **State:** Google and Microsoft verified; Outlook connected live
- **Proof:** Behrad's screenshots: verified badge with the company name in Entra, and Outlook "Connected" in Daybound. Behrad tested Google with a booking for the review video, before the approval.
- **Not tested:** whether a busy Outlook event blocks a time on the booking page.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad's sign-off; close the Microsoft support request.

### 2026-12-30 — Claude (Microsoft publisher verified)

- **State:** Google verified; Microsoft publisher verified; live connections not yet tested
- **Changed:** Behrad retried the Partner ID in the evening, in a new private window with the new password, and Microsoft accepted it. No code change.
- **Proof:** Entra message "The publisher of this application has been successfully verified."
- **Learned:** the same step was refused right after the password change and accepted later that day. This fits an account risk rating that needed time to clear, but Microsoft never confirmed the cause.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** connect an Outlook calendar and a Google calendar on daybound.co and make a test booking. Then close the Microsoft support request.

### 2026-12-30 — Claude (Partner ID refusal: hidden error found)

- **State:** Google verified; Microsoft company and both domains verified; app badge still open
- **Changed:** Behrad changed the work account's password after a two-step sign-in and signed in again. No code change.
- **Proof:** The portal's "temporary problem" text hides a 400 answer from Microsoft Graph `setVerifiedPublisher` (browser developer tools, Network tab, Response): "You are unable to add a verified publisher to this application. Please contact your administrator for assistance." The error code is empty. The wording nearly matches `UserUnableToAddPublisher` in Microsoft's troubleshooting guide, which means the signed-in user is rated "at risk". Likely, not proven; the trigger is unknown.
- **Ruled out:** partner roles (Global admin, Account admin, partner admin), directory link in Partner Center, two-step sign-in, publisher domain.
- **Owner:** Behrad
- **Blocker:** Microsoft's risk rating may need time to clear.
- **Next:** retry once on 31.12.2026, VPN off. If refused again, send the exact error, time and request ID to the open support request. Then test with an Outlook calendar.

### 2026-12-29 — Claude (Microsoft domains verified, Partner ID step fails)

- **State:** Google verified; Microsoft company and both domains verified; app badge still open
- **Changed:** Behrad set the app's publisher domain to daybound.co and verified bonanza.design as a custom domain in the Microsoft directory (one TXT record in Cloudflare; MX unchanged, not made primary).
- **Proof:** Entra shows daybound.co as publisher domain and "Successfully verified domain name bonanza.design".
- **Owner:** Behrad
- **Blocker:** "Verify and save" with the PartnerGlobal ID answers "There's a temporary problem with the service", twice, the second time after opening the app again as Global Administrator. Cause unknown; the company approval was only hours old.
- **Next:** retry once on 30.12.2026. If it fails again: check that the directory is listed under Partner Center, Tenants, and that the user has an admin role there, then add it to the open support request. Never use the PartnerLocation ID. Then test with an Outlook calendar.

### 2026-12-29 — Claude (Microsoft company verified, publisher-domain file live)

- **State:** Google verified; Microsoft company verified; app badge still open
- **Changed:** `/.well-known/microsoft-identity-association.json` names the deployment's own Microsoft app (commit 7558b01, `src/http/router.ts`), live in production version 36360ac7. Reviewed by Claude only, no Codex review.
- **Proof:** Partner Center shows contact, identity, business and overall Verified. Typecheck clean, 1,985 tests in 100 files and 43 `cli/` tests pass; the live file returns 200 `application/json` with the app id. For some minutes after the deploy it alternated between 200 and 404 while the old version drained.
- **Requirement:** the partner contact's email domain must match the app's publisher domain or be a DNS-verified custom domain in the Microsoft directory. The contact uses bonanza.design and the publisher domain is daybound.co, so bonanza.design likely has to be added to the directory (one TXT record).
- **Owner:** Behrad
- **Blocker:** none
- **Next:** app, Branding & properties, publisher domain daybound.co, Verify and save; then custom domain, Partner ID, Outlook test.

### 2026-12-29 — Claude (Microsoft enrolment accepted, verification running)

- **State:** Google verified; Microsoft company verification in progress
- **Changed:** Behrad retried the enrolment with the VPN off and it was accepted. The VPN is the likely cause of block 715-123160, not proven. The last page showed "Something went wrong", but Legal info then showed Pending, so the submission counted.
- **Submitted:** the court register letter as business document. No domain document: the registrar's records do not name the company.
- **Proof:** Partner Center, Verification status, 29.12.2026: contact Verified, identity In progress, business "In Progress - Microsoft Action", "No further actions are needed from you at this time".
- **Owner:** Microsoft
- **Blocker:** none
- **Next:** once verified: host `/.well-known/microsoft-identity-association.json`, set the publisher domain, add the Partner ID to the app, test with an Outlook calendar. If Microsoft asks for domain proof, first add the company to the domain's owner record.

### 2026-12-29 — Claude (Microsoft support request opened)

- **State:** Google verified; Microsoft waiting for support
- **Changed:** Behrad opened a support request in the Azure portal (Billing, "Add or update VAT, tax id, PO number or profile information", Basic plan, severity C), asking for the case to be routed to the Partner Center enrolment team.
- **Route that worked:** https://aka.ms/azure-support, signed in with the work account. 0800 589 2332 and 069 380 789 508 did not connect from Behrad's phone.
- **Proof:** Microsoft's confirmation email of 29.12.2026; the request number is in that email.
- **Owner:** Microsoft
- **Blocker:** Microsoft's automatic trust check
- **Next:** read Microsoft's email reply and answer it. Do not retry the enrolment.

### 2026-12-29 — Claude (Google approved)

- **State:** Google verified; Microsoft blocked
- **Google:** approval email of 29.12.2026 for project 349558933751, scope calendar.events, the only sensitive one. New sensitive scopes or changes to the consent screen need a new request.
- **Microsoft:** Behrad retried the enrolment on 28.12.2026, blocked again. Billing account status at that time not confirmed.
- **Proof:** Google's email in the verification thread, following our reply of 28.12.2026.
- **Owner:** Behrad
- **Blocker:** Microsoft's automatic trust check
- **Next:** phone 0800 808 8014 or 0800 808 8015, get a case number. Do not retry the enrolment.

### 2026-12-28 — Claude (Google's first answer)

- **State:** implemented, tested on staging; production follows from the same commit
- **Correction:** the final Google submission was missed on 22.12.2026 and sent on 26.12.2026.
- **Google asked (28.12.2026):** data protection measures in the privacy policy, plus a statement and list of AI/ML services. Nothing was raised about the video, permissions or branding.
- **Changed:** privacy policy: "How we protect your calendar data" and "Artificial intelligence". Policy and DPA now name Resend (Plus Five Five, Inc.) as email sender; both still said Cloudflare. Plain http on our own host now redirects to https; before, http pages were served without a redirect.
- **AI facts:** Daybound calls no AI service. Two indirect cases are disclosed: Resend's subprocessor TypeSafe checks a sample of outgoing emails for spam (no storage, no training, per resend.com/security), and an assistant a host connects over MCP sees bookings, settings and free times.
- **Proof:** 1,983 tests, typecheck clean, Codex FAIL in round 1 (false "no AI provider" claim), PASS in round 2; redirect and texts checked on staging.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** resubmit in the Google console, then reply to Google's email.

### 2026-12-26 — Claude (Microsoft account review)

- **State:** waiting for Microsoft
- **Changed:** billing account email verified (behrad@bonanza.design), registration number HRB240659 added. The account then went "Under Review" (usually up to 2 days). Tax ID not added; the fields are locked during the review.
- **Support:** the Microsoft 365 admin assistant did not open a case.
- **Next:** when the status is Active, click Enroll once. If the review fails, try the VAT number as registration number, or phone 0800 808 8014 / 0800 808 8015.

### 2026-12-22 — Claude (Microsoft partner enrolment blocked)

- **State:** blocked by Microsoft
- **Changed:** work account created in the app's directory. Enrolment in the Microsoft AI Cloud Partner Program was refused by the automatic trust check: reference 715-123160, correlation ID d14230fa-5300-4177-8b23-1ad1e1a783c7, no reason given.
- **Support is circular:** the Partner Center ticket form requires a workspace, and the list is empty until enrolment succeeds. The public support form and the marketplace support link lead back to the same place. Six public Microsoft threads with this code show no confirmed fix. Do not keep retrying the enrolment.
- **Owner:** Behrad
- **Blocker:** a manual review by Microsoft
- **Next:** try Help & support in the Microsoft 365 admin centre; otherwise leave the badge for later.

### 2026-12-22 — Claude (Google submitted, Microsoft started)

- **State:** submitted, as reported by Behrad; Google's answer is pending
- **Changed:** domain verified, app published, branding verified. All 3 permissions added under Data access; only calendar.events is sensitive and needs approval. Demo video: https://youtu.be/AcujqlFYqrM (Unlisted). It shows creating and rescheduling an event, not cancelling.
- **Microsoft:** the app was registered with a personal Microsoft account, which publisher verification does not accept. Behrad creates a work account (Global Administrator) in the same directory. Try the existing registration first; register again only if Microsoft refuses it.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** work account, then partner program enrolment, then publisher domain and Partner ID.

### 2026-12-22 — Claude

- **State:** deployed (privacy page)
- **Changed:** the privacy page now says the calendar list is also used to find the host's country from a followed Google public-holiday calendar, and what is stored.
- **Proof:** src/adapters/holiday-detection.ts, table `holiday_settings`; 1,974 tests.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** verify `daybound.co` in Search Console.

## Lessons

See dev-docs/lessons.md, 28.12.2026.
