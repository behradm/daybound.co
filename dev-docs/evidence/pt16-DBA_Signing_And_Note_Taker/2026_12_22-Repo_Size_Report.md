Source: GitHub REST API and source archives read 22.12.2026 (repositories listed below); Cloudflare, Google, Vexa and Recall.ai public pages read the same day; a local test described under "Test". Starting shortlist: `dev-docs/evidence/pt1-Daybound_Booking_App/2026_12_16-Open_Source_Repo_Check.md`.
Part: [pt16 Signing And Note Taker](../../2026_12_22-SCOPE-pt16-DBA_Signing_And_Note_Taker.md)

# Signing and note taker: which open source project is easier to bring into Daybound

**Answer: signing (the DocuSign alternative) is easier. Size M, against L to XL for every note taker project.**

The deciding reason: signing is web pages, a database, file storage and email, which Daybound already has. The note taker projects are either programs installed on each person's computer, or groups of servers that send a robot into the call. Daybound has neither.

## What the sizes mean

| Size | Meaning |
|---|---|
| S | A change inside what Daybound already has |
| M | One new feature area, on Daybound's current hosting and login |
| L | One new feature area plus a second system to run or connect |
| XL | Several new systems, or a separate app for each operating system |

Sizes are a judgement from reading the code, not a measured build time.

## What Daybound has to build on

- One Cloudflare Worker (TypeScript), a D1 database, R2 file storage, a task queue and a 5-minute timer (`wrangler.toml`).
- Email sign-in, passkeys, teams, email sending, webhooks, an API and a connection for AI assistants.
- Google Meet links created with the booking (`src/adapters/google/provider.ts`).
- No PDF handling, no audio handling.

## Leg 2: signing

| Project | Stars | Licence | Built with | Size to bring in | Finding |
|---|---|---|---|---|---|
| **nyllon-software/SignuDoc** | 4,375 | MIT (read) | TypeScript, Next.js, Postgres | **M** as a source to rebuild from; **L** as it is | Best fit |
| docusealco/docuseal | 19,391 | AGPL-3.0 | Ruby | L | Changed code offered online must be shared; different language |
| documenso/documenso | 16,169 | AGPL-3.0 | TypeScript | L | Same licence condition |
| OpenSignLabs/OpenSign | 7,463 | Not recognised by GitHub | JavaScript | Not sized | Licence file not read |
| **LibPDF-js/core** (a part, not an app) | 1,869 | MIT (read) | TypeScript | S | Seals PDFs. Made by Documenso, used there in production; labelled beta |

### SignuDoc in detail

- **It does:** up to 25 signers with an order, 9 field types, typed or drawn signatures, reminders, deadlines, templates, decline, void, an audit trail, a sealed PDF, a certificate and a public check page.
- **It doesn't:** Word files, more than 1 document per envelope, signing pages in languages other than English.
- **Size:** about 94,000 lines without tests, 30 database tables. Most of it is outside a first version: single sign-on, backups, bulk sending, SOC 2, Part 11.
- **Why not simply plug it in:** it needs Node.js 24 and Postgres; Daybound runs on Cloudflare with D1. It brings its own accounts, teams, email and design, so customers would have 2 logins and 2 looks.
- **Correction to the 16.12.2026 note "one organisation per install":** each document belongs to a user, and `HOSTED_MODE=1` opens sign-up to anyone. But settings are 1 row for the whole install (`app_settings`), so each customer cannot have their own name and logo.
- **What carries over:** the data model (`envelopes`, `signers`, `fields`, `audit_events`), signing order, the audit trail, certificate layout and the legal wording to adapt. MIT requires keeping its copyright notice.

### Test: can Daybound's hosting seal a PDF?

This was the main technical risk, so it was tested. A small Worker (`2026_12_22-Seal_Test_Worker.mjs`) used `@libpdf/core` 0.5.4 to open a PDF, write a name on the last page and seal it. It ran on the local Cloudflare runtime with Daybound's compatibility date.

| Check | Result |
|---|---|
| Generated 5-page and 50-page PDFs | Sealed. The 5-page file verified with OpenSSL, the 50-page file with `pdfsig` ("Signature is Valid", "Total document signed") |
| 40 sample PDFs from the LibPDF and SignuDoc repositories | 33 sealed and valid, 7 failed |
| The 7 failures | All are encrypted or password samples, by file name. No password was supplied |
| Slowest | 1.1 seconds, a 3.3 MB file |
| Added code | 417 KB compressed |

Not covered: the live Cloudflare service, customers' real contracts, and how the page looks after stamping. The samples are mostly LibPDF's own.

### Signing, first version

1. Upload a PDF and place fields (signature, name, date, text).
2. Send a private link to each signer by email.
3. Signer agrees, types or draws a signature, finishes.
4. Everyone gets the sealed PDF and a certificate with the audit trail.
5. Reminders, decline and void.

Reused from Daybound: login, teams, branding, email, file storage, timer, webhooks. New: PDF viewer with field placement, signer page, sealing, certificate, audit trail.

### Legal level

SignuDoc describes its signatures as simple electronic signatures under the EU rules (eIDAS): a court cannot refuse them only because they are electronic, but you may need to show who signed. Documents that legally need a stronger form need an advanced or qualified signature from an outside provider. Not checked with a lawyer.

## Leg 3: note taker

| Project | Stars | Licence | How it works | Size to bring in | Finding |
|---|---|---|---|---|---|
| Vexa-ai/vexa | 3,106 | Apache-2.0 (read) | A robot joins Meet, Teams and Zoom | **XL** self-hosted; **L** through its paid service | Closest to a web product |
| screenappai/meeting-bot | 198 | MIT (read) | A robot joins and records | L | Recording only: no transcript or notes. 1 meeting at a time. Last change 28.08.2026 |
| suitenumerique/meet (LaSuite Meet) | 2,544 | MIT | Its own video call rooms | XL | Replaces Zoom and Meet instead of joining them. Transcription is beta |
| FrigadeHQ/yogurt | 5,186 | MIT (read) | Desktop app, no robot | L | TypeScript. Name and logo are trademarks and must be replaced |
| fastrepl/anarlog | 12,847 | MIT (GitHub label) | Desktop app, no robot | XL | Rust |
| Zackriya-Solutions/meetily | 33,623 | MIT (GitHub label) | Desktop app, no robot | XL | Mostly Rust. Sources conflict on speaker names: the GitHub description lists them, the README sells them in PRO |
| m-bain/whisperX (a part, not an app) | 27,044 | BSD-2-Clause | Speech to text with speakers | L | Needs its own server; Cloudflare offers speech to text already |

### Why these are bigger

- **Robot in the call (Vexa):** the self-hosted setup defines about 30 services and needs Docker plus a speech-to-text service. Each call runs its own container. None of it fits inside Daybound's Worker.
- **Desktop apps (Yogurt, anarlog, Meetily):** a separate product to package, sign and update for Mac, Windows and Linux. They keep notes on the person's computer, so linking them to a Daybound booking is extra work.
- **Own video rooms (LaSuite Meet):** Django, Postgres, Redis, LiveKit, a WhisperX server and LaSuite Docs. Guests would have to leave Zoom and Meet.

### Ways to get notes without taking in a whole project

| Way | Size | Works for | Limits |
|---|---|---|---|
| Read Google Meet's own transcript after the call, then summarise | M | Hosts with a Google Workspace edition that has transcripts | Google Meet only. Transcription must be on. Needs 1 more Google permission (`meetings.space.readonly`, labelled "Sensitive") and its verification. Google deletes transcript entries after 30 days |
| Host uploads or records audio, Cloudflare turns it into text, then summarise | M | Any call | The host has to do something each time. Speaker names not covered |
| Paid robot service (Vexa or Recall.ai) | L | Meet, Teams, Zoom | An outside company handles the audio. Vexa lists $0.50 an hour with transcription; Recall.ai $0.50 plus $0.15 |
| Daybound's own video room on Cloudflare RealtimeKit | L | Calls held inside Daybound | Guests leave Zoom and Meet. Transcription per participant is included in the product |

None of these 4 was tested. Cloudflare lists speech to text (whisper-large-v3-turbo) at about $0.0005 a minute.

## Side by side

| | Signing | Note taker |
|---|---|---|
| Best project | SignuDoc, rebuilt on Daybound, with LibPDF for sealing | Vexa |
| Size | **M** | **XL** self-hosted, **L** through its paid service |
| Runs on Daybound's hosting | Yes, sealing tested locally | No |
| New outside company needed | No | Yes, unless self-hosted |
| New permission from customers | No | Google permission, or a robot in their call |
| Main risk | Getting the evidence and legal wording right | Recording consent, and robots being kept out of calls |

## Recommendation

1. Signing next: rebuild SignuDoc's core flow inside Daybound, sealed with LibPDF.
2. Note taker after it, starting with one of the M routes instead of a whole project.

## Not verified

- No candidate app was installed or run. Findings come from their code, docs and licence files.
- Whether Daybound's Cloudflare account is on the paid Workers plan. Sealing needs it: the free plan allows 10 ms of computing per request.
- The exact Google Workspace editions with transcripts. Google's help page says "all Workspace editions" except the student licence.
