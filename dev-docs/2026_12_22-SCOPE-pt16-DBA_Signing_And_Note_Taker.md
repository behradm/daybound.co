---
date_created: 2026-12-22
date_edited: 2026-12-22T22:53
last_session_id: ec2e6e40-fdf7-4158-972e-21d0cd0596f2
status: SCOPE
series: daybound-booking-app
part: 16
lineage: ["DBA"]
progress:
  start_line: 247
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Behrad agreed what goes in version 1 and version 2 of signing and gave the go. The build is its own
    part, pt17. The note taker is pt22.
executive_summary: >
  Daybound grows from a booking app into a suite with 3 legs: calendar booking, a note taker
  and a DocuSign alternative. This part compares the open source projects for the 2 new legs
  and says which is easier to bring in: signing.
problem: >
  Only booking exists. The 16.12.2026 check listed projects for signing and notes by stars and
  licence, without saying how much work each would be inside Daybound.
evidence: >
  Code, docs and licences of the shortlisted projects read on 22.12.2026, plus a local test that
  sealed 33 of 40 sample PDFs on Daybound's kind of hosting. The 7 failures were encrypted or password samples.
solutions: >
  Chosen by Behrad: build signing inside Daybound, with SignuDoc as the blueprint. Recommended by
  Claude: LibPDF for sealing, and a note taker that starts with Google Meet's own transcript or
  uploaded audio (size M) instead of a whole project (L to XL).
related_files:
  - dev-docs/2026_12_22-READY4QA-pt22-DBA_Note_Taker.md
  - dev-docs/2026_12_22-SCOPE-pt21-DBA_Trusted_Contract_Seal.md
  - dev-docs/2026_12_22-PROGRESS-pt17-DBA_Signing.md
  - dev-docs/2026_12_16-PROGRESS-pt6-DBA_Prelaunch_QA.md
  - dev-docs/2026_12_17-PROGRESS-pt8-DBA_Passkey_Sign_In.md
  - dev-docs/2026_12_17-PROGRESS-pt9-DBA_Stripe_Payments_And_Trial.md
  - dev-docs/2026_12_17-PROGRESS-pt10-DBA_Sign_In.md
  - dev-docs/2026_12_17-PROGRESS-pt11-DBA_Booking_Studio.md
  - dev-docs/2026_12_17-PROGRESS-pt12-DBA_Polls.md
  - dev-docs/2026_12_18-PROGRESS-pt13-DBA_App_UX_Fixes.md
  - dev-docs/2026_12_21-PROGRESS-pt14-DBA_Public_Holidays_And_Calendar_Sync.md
  - dev-docs/2026_12_21-PROGRESS-pt15-DBA_Calendars.md
  - dev-docs/2026_12_16-READY4QA-pt1-Daybound_Booking_App.md
  - dev-docs/2026_12_16-READY4QA-pt2-DBA_Looks_And_Embeds.md
  - dev-docs/2026_12_16-READY4QA-pt3-DBA_Homepage.md
  - dev-docs/2026_12_16-READY4QA-pt4-DBA_MCP_Settings_And_Bookings.md
  - dev-docs/2026_12_16-READY4QA-pt5-DBA_App.md
  - dev-docs/2026_12_16-READY4QA-pt7-DBA_Homepage_Features.md
  - dev-docs/evidence/pt1-Daybound_Booking_App/2026_12_16-Open_Source_Repo_Check.md
  - dev-docs/evidence/pt16-DBA_Signing_And_Note_Taker/2026_12_22-Repo_Size_Report.md
  - dev-docs/evidence/pt16-DBA_Signing_And_Note_Taker/2026_12_22-Seal_Test_Worker.mjs
  - dev-docs/lessons.md
claude_plans: []
tags: [dev-docs, suite, signing, note-taker, open-source]
---

# pt16: DBA_Signing_And_Note_Taker

> Daybound grows from a booking app into a suite with 3 legs: calendar booking, a note taker and a DocuSign alternative. This part compares the open source projects for the 2 new legs and says which is easier to bring in: signing.

## Scope

**Objective:** know which of the 2 new legs is easier to add to Daybound, from which project, and how big the work is.

**In scope:** the shortlisted signing and note taker projects, their licences, how they fit Daybound's hosting, and a size for each.

**Not in scope:** building either leg (each build gets its own part), prices, design.

**Done when:** the signing scope and build order are agreed. The build then gets its own part.

### Result

| Leg | Best project | Size | Fits Daybound's hosting |
|---|---|---|---|
| Calendar booking | Punctual | Live | Yes |
| **DocuSign alternative** | SignuDoc, rebuilt inside Daybound, with LibPDF for sealing | **M** | Yes, sealing tested locally |
| Note taker | Vexa | **XL** self-hosted, **L** through its paid service | No |

Size meanings, all projects and limits: [Repo Size Report](evidence/pt16-DBA_Signing_And_Note_Taker/2026_12_22-Repo_Size_Report.md).

### Signing: what gets built (Behrad, 22.12.2026)

Built inside Daybound: 1 login, 1 menu, 1 bill, each customer's own brand.

**A. Everything SignuDoc has**

| Area | Features |
|---|---|
| Sending | Up to 25 signers in order or at the same time, approvers, copy-only recipients, 9 field types, checkbox groups, templates (private or shared with a team), bulk sending from a list, deadlines, reminders, correcting a signer, void, copy to a new draft |
| Signing | No account needed, any device, typed, drawn or uploaded signature, saved signature, decline with a reason, access code or emailed one-time code |
| Proof | Consent record, audit trail, sealed PDF, certificate, public check page |
| Connections | API, webhooks, signing inside another site |
| Data | Retention rules, export and erasure for signers |

Daybound's own login, teams, branding, email and file storage replace SignuDoc's versions.

**B. Added on top**

| Feature | Size | Note |
|---|---|---|
| Schedule a send for later | S | Uses Daybound's 5-minute timer |
| Several documents in 1 envelope | S | Must be in the data model from day 1 |
| Part of our MCP (AI assistant connection) | S | Tools to create, send and check contracts, next to the booking tools |
| Signer uploads a file | S to M | ID, tax form, company document. Private storage |
| Contract linked to a booking | M | Name and email filled in from the booking |
| Workflows | M | See below |
| Signing languages | M | Daybound is almost entirely in English today. Legal wording checked per language |
| Web forms | M | Client's answers go into the contract |
| Word files | M | Needs a Word-to-PDF converter. None tested yet |
| Pay while signing | S with a pasted link | Built-in Stripe comes later, M to L |

**Total size:** the core signing flow is M. A and B together are bigger, L to XL, so it needs to be split into build steps.

#### Workflow that must exist: meeting, NDA, ID

1. A client books an intro meeting.
2. After the meeting, Daybound emails the NDA with their name and email filled in.
3. The client opens 1 link and signs.
4. The next screen asks them to upload their ID.
5. The host gets both. Reminders go out if either is missing.

Proposed by Claude, not confirmed: the host picks per meeting type which document goes out and when (right after booking, or after the meeting), and can stop it after a no-show. Daybound knows the scheduled end of a meeting, not whether it happened. An uploaded ID is a copy, not proof of identity.

#### Payments

- **First version:** the host pastes their own PayPal or Stripe payment link. After signing, the client sees "Pay now". Daybound cannot confirm the payment by itself.
- **Later:** built-in Stripe through Stripe Connect. The host connects a Stripe account to receive the money. The client only sees a normal pay screen.
- **PayPal built in:** Stripe does not offer PayPal to platforms whose users take payments directly, and PayPal's own platform product is for approved partners only. Sources: https://docs.stripe.com/payments/paypal and https://developer.paypal.com/docs/multiparty/get-started/ (read 22.12.2026).

## Context

Behrad, 22.12.2026: "my vision for daybound is a tool suite has three legs: calendar booking, note taker, docusign alternative."

On 16.12.2026 Behrad chose booking first and left signing and notes for later (pt1).

### Evidence

- [Repo Size Report](evidence/pt16-DBA_Signing_And_Note_Taker/2026_12_22-Repo_Size_Report.md): every project, licence, size, the sealing test and what was not verified.
- [Seal Test Worker](evidence/pt16-DBA_Signing_And_Note_Taker/2026_12_22-Seal_Test_Worker.mjs): the test code. It needs a throwaway certificate in `p12.mjs`, which is not saved.
- [Open Source Repo Check](evidence/pt1-Daybound_Booking_App/2026_12_16-Open_Source_Repo_Check.md): the first shortlist.

### SignuDoc assessment (22.12.2026)

**Verdict:** SignuDoc covers everyday signing well, but it is very young. Use it as a blueprint, not as it is.

#### European rules

- Offering simple e-signatures in the EU needs no approval. The main law, eIDAS, has 3 levels: simple, advanced and qualified.
- SignuDoc gives simple signatures by default. A court cannot refuse them only because they are electronic, but you may need to show who signed.
- DocuSign's Personal, Standard and Business Pro plans also list only simple signatures. Advanced and qualified are in its Enhanced plans.
- SignuDoc can offer advanced and qualified signatures through a paid provider (eID Easy, or a provider with a CSC version 2 service). Its docs say this has not been run against the live services.

| Document in Germany | What the law asks for | Source |
|---|---|---|
| Contracts with no required form | Simple is allowed | DocuSign's Germany legality page |
| Fixed-term employment contract (the fixed term) | Written form: ink, or a qualified signature | § 14 (4) TzBfG, § 126 (3) and § 126a BGB |
| Ending a job (dismissal or termination agreement) | Ink only, electronic form excluded | § 623 BGB |
| Personal guarantee (Bürgschaft) | Ink only, electronic form excluded | § 766 BGB |

- GDPR also applies: Daybound would store customers' contracts and signers' data.
- Not checked with a lawyer. The eIDAS text itself could not be loaded on 22.12.2026; the 3 levels come from the European Commission's eSignature page and DocuSign's Germany page.

#### How established it is

| Fact | Value on 22.12.2026 |
|---|---|
| Repository created | 26.03.2026 |
| First version (0.1.0) | 14.11.2026 |
| Newest version in its changelog | 0.9.9, 08.12.2026. Still below 1.0 |
| Stars / copies (forks) | 4,375 / 989 |
| Code changes (commits) | 703 on the main branch |
| Top contributors | `claude` 425, `kropdx` 163, next 25 |
| Issues | 20 open, 105 closed |
| For comparison | DocuSeal 3,333 commits, Documenso 4,285 |

Its changelog says a minor release may change settings or the database until version 1.0.

#### Features compared with DocuSign

| SignuDoc has | SignuDoc does not have |
|---|---|
| Up to 25 signers, in order or at the same time | Word files, or several documents in 1 envelope |
| Templates, deadlines, automatic reminders | Signing pages in other languages (DocuSign: 44) |
| Bulk sending from a list, up to 200 at a time | Payments and web forms |
| Own name, logo and colour | SMS, phone or ID document checks |
| Sealed PDF, certificate, audit trail, public check page | Native phone apps |
| Access code or emailed one-time code | 1,000+ ready integrations |
| API, webhooks, signing inside another site | 24/7 support |

Source: SignuDoc's own comparison in its README, and DocuSign's pricing page.

#### Tech stack

| | SignuDoc | Daybound |
|---|---|---|
| Language | TypeScript | TypeScript |
| Framework | Next.js, React | Hono, pages rendered by the Worker |
| Database | Postgres | Cloudflare D1 |
| Files | Vercel Blob, Azure or disk | Cloudflare R2 |
| Hosting | Vercel, or any Node.js 24 server | Cloudflare Workers |
| Sign-in | Password, or company login (OpenID Connect) | Email link or passkey |

The logic carries over. The screens and database code need rewriting.

#### One access for both

| | 1. Build it into Daybound (chosen by Behrad) | 2. Run SignuDoc separately, with Daybound's login |
|---|---|---|
| For the user | "Documents" sits in the menu next to bookings | A second site that opens with the same login |
| Login, team, bill | Shared | Login shared. Teams and billing would need connecting |
| Brand | Each customer's own | 1 name and logo for the whole install |
| Work | Rewrite the core flow | Less rewriting. Daybound's sign-in server for AI assistants must be extended to OpenID Connect |
| To run | 1 system | 2 systems |

**Why option 1:** only this one gives users a single product. A booking could later send a contract automatically.

### Decisions

| Decision | By |
|---|---|
| Daybound is a suite with 3 legs | Behrad, 22.12.2026 |
| Signing is built inside Daybound, SignuDoc is not run separately | Behrad, 22.12.2026: "build it inside" |
| Signing includes everything SignuDoc has, plus list B above | Behrad, 22.12.2026 |
| The meeting, NDA, ID upload workflow has to exist | Behrad, 22.12.2026: "this workflow needs to exist" |
| Pasted payment links in the first version, built-in Stripe after | Behrad, 22.12.2026: "yes happy with pasted links" |
| Qualified signatures wait for version 2. Version 1 uses simple electronic signatures | Behrad, 22.12.2026: "leave qualified signature out for v2" |
| SignuDoc's 3 big-company parts stay out for now: company single sign-on, the SOC 2 pack, the FDA mode (21 CFR Part 11) | Behrad, 22.12.2026: "yes for now. we're targeting small teams" |
| Version 1 and version 2 are split as below, and the build starts | Behrad, 22.12.2026: "yes start the work in a worktree. build it" |

**Version 1:** upload a PDF, place fields, send, sign, sealed copy; several signers, templates, reminders, deadlines; several documents in 1 envelope; contract linked to a booking; signer uploads a file; schedule a send; pasted payment link; contracts in the MCP connection; SignuDoc's smaller features unless they slow it down.
**Version 2:** signing languages, Word files, web forms, built-in Stripe, bulk sending, signing inside another website, qualified signatures.

**Open, Behrad's call:**
1. When the note taker starts. It now has its own part, pt22.

**Assumed by Claude, not confirmed:**
- The note taker also lives inside Daybound (Behrad confirmed this for signing only).
- Only licences that let Daybound keep its changes private (MIT, Apache, BSD), following the 16.12.2026 request for a commercially free licence.
- Advanced signatures wait for version 2 too, as they use the same outside provider.
- Version 1 warns users that a fixed-term employment contract in Germany cannot be signed with it.

**To check before signing goes live** (Claude's list. It first said "before a signing build"; Behrad then asked for the build in a worktree on 22.12.2026, so these stay open until launch, see pt17):
- The Cloudflare account is on the paid Workers plan.
- Sealing on staging with real contracts, including how the pages look.
- Legal wording with a lawyer, including which documents Daybound should warn about.

## Progress

### 2026-12-22 — Claude (build order agreed)

- **State:** proposed
- **Changed:** recorded the version 1 and version 2 split. The build moved to pt17.
- **Proof:** Behrad's go in this session.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** decide when the note taker starts.

### 2026-12-22 — Claude (signing scope)

- **State:** proposed
- **Changed:** recorded Behrad's decisions: build signing inside Daybound, everything SignuDoc has plus 10 additions, the meeting, NDA, ID workflow, and pasted payment links first. Qualified signatures moved to version 2. SignuDoc's 3 big-company parts left out for now.
- **Proof:** Behrad's messages in this session; Stripe and PayPal docs for the payment limits.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad agrees the build order for version 1.

### 2026-12-22 — Claude (SignuDoc assessment)

- **State:** proposed
- **Changed:** added the SignuDoc assessment: European rules, how established it is, features against DocuSign, tech stack, and 2 ways to give users one access.
- **Proof:** GitHub API, SignuDoc's docs and code, DocuSign's pricing and Germany pages, and the German law texts, read 22.12.2026.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad picks which leg goes first.

### 2026-12-22 — Claude

- **State:** proposed
- **Changed:** investigated and sized the signing and note taker projects; wrote the report.
- **Proof:** code and licence reads, and the local sealing test, in the report. No candidate app was run.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad picks which leg goes first.

## Lessons

See `dev-docs/lessons.md`, 2026-12-22: size a repository by where it runs.
