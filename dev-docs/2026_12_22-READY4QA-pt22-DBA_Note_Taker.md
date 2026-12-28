---
date_created: 2026-12-22
date_edited: 2026-12-28T22:10
last_session_id: ec2e6e40-fdf7-4158-972e-21d0cd0596f2
status: READY4QA
series: daybound-booking-app
part: 22
lineage: ["DBA"]
progress:
  start_line: 215
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    The first build is on Behrad's Mac at /Applications/Daybound.app, renamed from Yogurt to Daybound with Daybound's
    logo, and pushed to the private GitHub repo behradm/daybound-desktop. Recording that starts by itself, "Did your
    meeting end?" with a 30-second countdown, and a language step in the first run. Tested with automated tests only;
    Codex passed the first build for a trial hand-over and has not seen the rename. No real call was recorded yet.
    Next: Behrad runs the checklist under Progress on real calls.
executive_summary: >
  The note taker is the third leg of Daybound: a desktop app that notices a meeting, writes the notes with open
  models and keeps them on the person's computer. Yogurt is its starting point, improved with rules taken from anarlog.
problem: >
  Daybound books the meeting and can send the contract, but nothing records what was said in between.
evidence: >
  6 desktop projects compared in code on 28.12.2026 (pt22 evidence). 7 projects and 4 other routes compared
  on 22.12.2026 (pt16), first shortlist on 16.12.2026 (pt1). None was run.
solutions: >
  Built on 28.12.2026 in /Users/abm/CascadeProjects/daybound-desktop (branch feat/pt22-DBA_Note_Taker, on top of Yogurt
  202b36f; local commits d804e03f and a9c75d81; pushed as 1 first commit 019f72d to the private GitHub repo
  behradm/daybound-desktop, branch main): the anarlog rules 1 to 6, the "Record calendar meetings by itself" switch,
  the language step in the first run, a Mac build that never updates itself (app/scripts/daybound-mac.sh), and the
  rename of the whole app to Daybound. Installed at /Applications/Daybound.app. How to test: the checklist in the
  Progress entry "2026-12-28 (build)". Not connected to Daybound. Not on Cloudflare.
related_files:
  - dev-docs/evidence/pt22-DBA_Note_Taker/2026_12_28-Desktop_App_Comparison.md
  - dev-docs/2026_12_22-SCOPE-pt16-DBA_Signing_And_Note_Taker.md
  - dev-docs/evidence/pt16-DBA_Signing_And_Note_Taker/2026_12_22-Repo_Size_Report.md
  - dev-docs/evidence/pt1-Daybound_Booking_App/2026_12_16-Open_Source_Repo_Check.md
  - dev-docs/2026_12_22-PROGRESS-pt17-DBA_Signing.md
  - dev-docs/2026_12_22-SCOPE-pt21-DBA_Trusted_Contract_Seal.md
  - dev-docs/2026_12_16-READY4QA-pt1-Daybound_Booking_App.md
  - dev-docs/2026_12_16-READY4QA-pt4-DBA_MCP_Settings_And_Bookings.md
  - dev-docs/lessons.md
  - dev-docs/transcripts/2026_12_22-READY4QA-pt22-DBA_Note_Taker-transcrpt.md
claude_plans: []                           # searched ~/.claude/plans on 28.12.2026, none match
tags: [dev-docs, note-taker, desktop-app, transcription, open-source]
---

# pt22: DBA_Note_Taker

> The note taker is the third leg of Daybound: a desktop app that notices a meeting, writes the notes with open models and keeps them on the person's computer. Yogurt is its starting point, improved with rules taken from anarlog.

## Scope

**Objective:** improve Yogurt with the rules taken from anarlog, and let Behrad use that version in real meetings.

**In scope:** our own copy of Yogurt on the Mac, the rules under "Taken from anarlog", a language step in the onboarding that picks the right speech model, daily use by Behrad from the first week of January.

**Not in scope yet:** Windows (comes after the Mac version is out), the connection to Daybound's cloud, moving documents to the computer, prices.

**Done when:** the improved version runs on Behrad's Mac, and Behrad has used it in real meetings and judged it.

### The long-term picture (Behrad, 28.12.2026)

Daybound becomes a cockpit on the person's computer: 1 app for calendar, notes and documents.

| | Where it lives | When |
|---|---|---|
| Calendar booking | Our cloud, also run from the app | Now |
| Notes | The person's computer, with the option to push them to our cloud | First part of the app |
| Documents | Move to the person's computer | After the note taker |

- **Triggering:** whenever there is a meeting, the app detects it. How far a project is on this is a criterion for picking it.
- **Open models:** 1 or a few good ones, chosen by the person and downloaded with the app.
- **AI connection (MCP):** connects to the notes on the computer. If the person connects a cloud AI, the notes it reads still go to that company.
- **Language:** one we can work with right away. Daybound is TypeScript.

### The base

| Project | Role | Why |
|---|---|---|
| **Yogurt** | Our starting point | Built for meeting notes, TypeScript, smallest code, local AI connection, downloads open models |
| **OpenWhispr** | Second choice | Same kind of technology and more mature, but about 4 times the code, dictation first, and tied to its own cloud |
| **anarlog** | Example for triggering | Furthest at starting by itself, but in Rust, so Daybound's screens would have to be rebuilt |

**Taken from anarlog (Behrad, 28.12.2026), rewritten in our own code:**
- Start by itself at the time of a meeting with a call link.
- Skip meetings the person declined or has not accepted, and those every other guest declined.
- A 5-second countdown before recording, with cancel.
- Wait until the microphone has been in use for 15 seconds, and ignore apps such as Voice Memos.
- Wait when the previous call is still running.
- "Did your meeting end?" with a 30-second countdown before stopping.
- Optional: a recording notice in the call's chat. anarlog has this on Mac and Linux, not Windows.

**What Yogurt lacks:** starting without a click, voices remembered between meetings, direct Google and Microsoft calendars on Windows.

**Its risks:** 7 weeks old, 2 main authors, and open reports of recordings that do not stop.

### Speech models and languages

Behrad, 28.12.2026: the language belongs in the onboarding, and the models must cover the most languages properly. Behrad's own meetings are in English.

What Yogurt's code already has (`app/src/main/asr/routes.ts`, `app/src/shared/spoken.ts`, `catalog/catalog.json`):

| Model | Download | Languages it is the first choice for |
|---|---|---|
| Cohere Transcribe 2 Nano (Apache-2.0) | 528 MB | 14: English, Spanish, German, French, Italian, Portuguese, Dutch, Polish, Greek, Japanese, Korean, Chinese, Arabic, Vietnamese |
| Parakeet TDT 0.6B v3 (CC BY 4.0) | 669 MB | 16: Bulgarian, Croatian, Czech, Danish, Estonian, Finnish, Hungarian, Latvian, Lithuanian, Maltese, Romanian, Slovak, Slovenian, Swedish, Russian, Ukrainian |
| Whisper large-v3-turbo (MIT), or a smaller Whisper on slower computers | 574 MB | The rest of the 99 languages in the app's list |

- **The gap:** Yogurt's first-run screens don't ask for the meeting language. It starts on English only, and the person has to change it in Settings or on the note. There is also a "Multi-language" choice, where Whisper hears which language it is.
- **To build (Behrad, 28.12.2026):** a language step in the onboarding. The person picks the language of their meetings, and the app picks the right speech model for it and downloads it. The person doesn't have to choose a speech model.
- **Proposed by Claude, not confirmed:** use the table above to pick the model. The step preselects the computer's language and offers "Multi-language" for people who switch.
- **Not checked:** how good each language is. The code only cites 1 result, on 200 English clips: 6.2% of words wrong with Cohere, 7.0% with Parakeet. The project says smaller Whisper models make more mistakes, especially outside English.

### Connection to Daybound's cloud (proposed by Claude, not confirmed)

Not in the first build (Behrad, 28.12.2026). The steps below are for later.

1. The person clicks "Connect Daybound" in the app and approves in the browser. Daybound already has a sign-in for outside apps (`src/http/oauth-routes.ts`).
2. The app fetches upcoming bookings (`GET /api/v1/bookings` exists).
3. The app links a note to a booking by call link and time, and asks when it isn't sure.
4. With the push option on, the app sends the summary, the full transcript and what the person typed. Daybound shows them on the booking.

To build in Daybound: receiving, storing, showing and deleting notes.

### Earlier routes, compared on 22.12.2026

These were compared before Behrad chose a desktop app. They stay here for reference.

Sizes: M is 1 new feature area on Daybound's current hosting. L also needs a second system to run or connect. XL is several new systems.

| Route | Size | Works for | Limits |
|---|---|---|---|
| **A. Host records or uploads audio.** Cloudflare turns it into text, then it is summarised | M | Any call | The host has to do something each time. Speaker names not covered |
| **B. Read Google Meet's own transcript** after the call, then summarise | M | Hosts whose Google Workspace edition has transcripts | Google Meet only. Transcription must be on. Needs 1 more Google permission and its verification. Google deletes transcript entries after 30 days |
| **C. Paid robot service** that joins the call (Vexa or Recall.ai) | L | Meet, Teams, Zoom | An outside company handles the audio. Vexa lists $0.50 an hour with transcription, Recall.ai $0.50 plus $0.15 |
| **D. Daybound's own video room** on Cloudflare RealtimeKit | L | Calls held inside Daybound | Guests leave Zoom and Meet |

Claude's earlier recommendation, route A, no longer applies. Vexa (route C) was checked again on 22.12.2026: 1 person writes nearly all of it, and users have reported its robot being refused by Google Meet since 12.11.2026.

### Whole projects, as sized on 22.12.2026

| Project | How it works | Size | Why not |
|---|---|---|---|
| Vexa (Apache-2.0) | A robot joins Meet, Teams and Zoom | XL self-hosted | About 30 services, and 1 container per call. Closest to a web product; its paid service is route C |
| meeting-bot (MIT) | A robot joins and records | L | Recording only, 1 meeting at a time |
| LaSuite Meet (MIT) | Its own video rooms | XL | Replaces Zoom and Meet instead of joining them |
| Yogurt (MIT) | Desktop app, no robot | L | A separate app to package and update |
| anarlog (MIT label) | Desktop app, no robot | XL | Same, written in Rust |
| Meetily (MIT label) | Desktop app, no robot | XL | Same, mostly Rust |
| whisperX (BSD-2-Clause) | Speech to text with speakers | L | Needs its own server |

## Context

Behrad, 22.12.2026: "my vision for daybound is a tool suite has three legs: calendar booking, note taker, docusign alternative."

Booking came first (pt1), signing second (pt17). Both research rounds looked at signing and notes together, so the note taker research sits in the folders of pt1 and pt16. It is linked here, not copied.

### Evidence

- [Desktop App Comparison](evidence/pt22-DBA_Note_Taker/2026_12_28-Desktop_App_Comparison.md): 6 desktop projects, how Yogurt notices a call, what to learn from anarlog.
- [Repo Size Report](evidence/pt16-DBA_Signing_And_Note_Taker/2026_12_22-Repo_Size_Report.md), section "Leg 3: note taker": every project, the 4 routes, and what was not verified.
- [Open Source Repo Check](evidence/pt1-Daybound_Booking_App/2026_12_16-Open_Source_Repo_Check.md), section "Calls and notes": the first shortlist.
- [pt16](2026_12_22-SCOPE-pt16-DBA_Signing_And_Note_Taker.md): how the 2 legs compare.

### Decisions

| Decision | By |
|---|---|
| The note taker is 1 of Daybound's 3 legs | Behrad, 22.12.2026 |
| It gets its own part | Behrad, 22.12.2026 |
| Notes live on the person's computer, with the option to push them to our cloud | Behrad, 28.12.2026 |
| Documents may follow to the computer, after the note taker | Behrad, 28.12.2026 |
| Improve Yogurt with the anarlog rules, then use that version. Replaces "start by testing Yogurt" as it is | Behrad, 28.12.2026 |
| Behrad is the first user, in day-to-day meetings from the first week of January | Behrad, 28.12.2026 |
| When a note on the computer belongs to a Daybound booking, the app matches them | Behrad, 28.12.2026 |
| Notes go to our cloud when the person has turned on the option to push them | Behrad, 28.12.2026 |
| A push includes the summary, the full transcript and what the person typed | Behrad, 28.12.2026 |
| The audio never leaves the computer | Behrad, 28.12.2026 |
| Windows comes after the Mac version is out | Behrad, 28.12.2026 |
| The launch needs both approvals, Google and Microsoft. Daybound can't offer Google only (approvals: pt19) | Behrad, 28.12.2026 |
| The first build does not connect to Daybound. It works on its own on the Mac; the connection comes later | Behrad, 28.12.2026 |
| The onboarding has a language step, and the app picks the right speech model from the language chosen | Behrad, 28.12.2026 |
| The speech models must cover the most languages properly | Behrad, 28.12.2026 |
| Windows is a priority: the app must recognise meetings and bookings from Google and Microsoft calendars there | Behrad, 28.12.2026 |

**Open, Behrad's call:**
1. Which modules to launch with, and when. Behrad isn't ready to decide this. Claude's proposal was booking and signing first, if the approvals come before the note taker is ready.
2. The price for all 3 together. Behrad isn't ready to decide this. $9.99 was an example.
3. Whether the optional recording notice in the call's chat is in this version.

**Assumed by Claude, not confirmed:**
- On a Mac, calendars Daybound doesn't know (such as iCloud) still give a note its title and guests, without a booking link.

**Chosen by Claude in the first build (28.12.2026), not confirmed by Behrad:**
1. "Record calendar meetings by itself" is its own switch in Settings, on by default.
2. Joined early: the app waits for the meeting's start time before the countdown. It starts up to 5 minutes after the start time; later than that, the call gets the "Take notes?" card.
3. A meeting where the calendar doesn't say whether Behrad accepted is not started by itself. Its call gets the "Take notes?" card.
4. A recording started by hand is only asked "Did your meeting end?", with no countdown, unless its call window is gone.
5. The language step preselects the computer's language and offers "Several languages".
6. The app keeps Yogurt's name, icon and data folder (`~/Library/Application Support/Yogurt`). Fine for Behrad alone; a version for others needs its own (Yogurt's `TRADEMARKS.md`).
7. The Mac build is signed without an Apple certificate. After every new build, macOS asks for the microphone and the other permissions again.

**Text notes for Behrad's text batch:**
- The language step says "The speech model that reads this language best is picked for you and downloaded now." "Best" is not proven (see "Not checked" under Speech models and languages).

**Not checked yet:**
- None of the projects was run, so note quality is unknown. The January test answers this for Yogurt.
- Yogurt's name, logo and icons can't be used in a version given to others (its `TRADEMARKS.md`). Ours needs its own.
- How much work it is to fit Daybound's pages into Yogurt.
- Recording and consent rules, for example in Germany.
- **Windows calendars through Daybound's Google permission conflict with the running Google review (pt19).** Google was told "We touch only events Daybound created". Don't build this before the approval; after it, the permission text and privacy policy must change first, and Google may review again.

## Progress

### 2026-12-28 (evening, rename) — Claude

- **State:** implemented and tested with automated tests; installed on Behrad's Mac; committed locally and pushed to GitHub; **not on Cloudflare; not verified on a real call; not reviewed by Codex**
- **Asked by Behrad (28.12.2026):** "change the logo from youghurt and use ours?", "change the name mate", "no trace of yogurt", and commits "only local and remote. not cloudflare".
- **Changed, in `/Users/abm/CascadeProjects/daybound-desktop`:**
  - The app is named Daybound everywhere: app name, app id `co.daybound.app`, data folder, database `daybound.db`, helper programs, settings names (`DAYBOUND_…`), 31 languages, the iPhone app folder, the integrations. 873 files rewritten and 36 files and folders renamed by `dev-docs/evidence/pt22-DBA_Note_Taker/2026_12_28-Rename_Script.py`, then hand edits.
  - Daybound's mark replaces the old logo in every picture: app icon, menu bar icons, 13 icon variants, the name lockup in the app (mark plus the word "Daybound" as text), iPhone pictures.
  - Every outside address now sits under `daybound.co` (`daybound.co`, `share-api.daybound.co`, `daybound.co/desktop/releases`) or our GitHub repo. None of these pages exist yet, so the links to sharing, "what's new", terms and updates lead nowhere for now.
  - The upstream company's name, its Apple signing ids, its trademark file, the 12 translated READMEs and its marketing pictures are gone. Its copyright line stays in the 3 `LICENSE` files and ships inside the app (`licenses/app-base-MIT.txt`): the MIT licence requires that line.
- **Where it is:** local commits `d804e03f` (first build and logo) and `a9c75d81` (rename) on branch `feat/pt22-DBA_Note_Taker`. Pushed to the new **private** GitHub repo `https://github.com/behradm/daybound-desktop`, branch `main`, as 1 first commit `019f72d` with no earlier history, so the old name is not in the pushed repo. GitHub's automatic builds are switched off there. The local branch keeps the upstream history for later updates from upstream. Nothing went to Cloudflare.
- **On Behrad's Mac:** `/Applications/Yogurt.app`, its settings file and its keychain item "Yogurt Safe Storage" are deleted. Its data folder was moved to `~/Library/Application Support/Daybound` (the 236 MB speech model is kept; there were 0 meetings). `/Applications/Daybound.app` is installed and running. The Mac asks once for the new keychain item "Daybound Safe Storage".
- **Proof:**
  - Old name: 0 files in the repo hold it (any case), 0 files in the built app hold it (searched every file, binaries included), 0 hits in a code search of the pushed repo.
  - Type check clean. Unit tests: 8312 passed, 1 failed, 5 skipped in the full run; the 1 (`test/asrServer.test.ts`) is a timeout that hit a different test on the next run and passed on the third.
  - End-to-end tests, full run: 467 passed, 4 failed. 2 (`permissions.spec.ts:199` and `:227`) are the same 2 that fail on unchanged upstream code. `widget.spec.ts:169` failed because the new mark sat half a pixel off; the mark was moved and the test passes. `cleanshotStyle.spec.ts:6` fails only in the full run and passes alone, as before. After the last fix only 4 files were rerun (40 of 40 passed), not the full set.
- **Claude's own choices, not confirmed by Behrad:** the name "Daybound" for the desktop app (same as the product); the repo name `daybound-desktop` and that it is private; a dark icon tile with a light mark; the addresses under `daybound.co`; the purple accent colour inside the app is still upstream's.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad runs the checklist in the entry below on real calls.

### 2026-12-28 (build) — Claude

- **State:** implemented and tested with automated tests; installed on Behrad's Mac; **not verified on a real call**
- **Go from Behrad (28.12.2026):** "yes go ahead and build it", then a Codex review of the build until it passes.
- **Changed, in `/Users/abm/CascadeProjects/daybound-desktop` (branch `feat/pt22-DBA_Note_Taker`, nothing committed):**
  - Recording starts by itself (`app/src/main/autoStart.ts`): a calendar meeting with a call link and another guest, accepted by Behrad or organised by him, not declined by every other guest; 1 call app on the microphone for 15 seconds; not a call left over from before; then a 5-second countdown with Cancel.
  - "Did your meeting end?" with a 30-second countdown before any recording is stopped by itself (`app/src/main/watch.ts`). The call coming back, "Keep going" and "Close" cancel it.
  - A language step after the welcome in the first run. The app picks and downloads the speech model for that language.
  - A switch in Settings: "Record calendar meetings by itself".
  - `app/scripts/daybound-mac.sh` builds the Mac app. It never updates itself, so upstream Yogurt cannot replace it.
- **Not built:** the recording notice in the call's chat (open item 3), the connection to Daybound, Windows, an own name and icon.
- **Proof:**
  - Typecheck: no errors. Unit tests: 460 files and 8313 tests passed, 5 skipped.
  - End-to-end tests in test mode: 468 passed, 3 failed. 2 of the 3 (`permissions.spec.ts:199` and `:227`) fail the same way on unchanged Yogurt on this Mac. The third (`cleanshotStyle.spec.ts:6`) fails only in the full run and passes alone.
  - The Mac app was built and started for 15 seconds with a throwaway profile: it stayed up with no errors.
  - Codex review: 3 rounds, verbatim `VERDICT: PASS` in round 3, **for a trial hand-over only** (transcript in `related_files`).
- **Codex feedback taken:** every automatic stop now goes through the 30-second countdown (my first version stopped at once on a certain hang-up); the Mac app was rebuilt after that fix.
- **Codex feedback overruled:** "real-meeting proof is missing" as a blocker for the hand-over. The scope makes that test Behrad's own, after he gets the build. Codex agreed; it stays required before DONE.
- **Owner:** Behrad
- **Blocker:** none
- **Next, Behrad's checklist on real calls (the app is now at `/Applications/Daybound.app`):**
  1. First run: the language step shows, and the speech model for English downloads.
  2. Allow microphone, system audio and calendar when macOS asks.
  3. An accepted calendar meeting with a call link: about 15 seconds after joining, the 5-second countdown shows and the recording starts. Cancel on another meeting: nothing records.
  4. A declined or unanswered meeting: no countdown.
  5. Hang up: "Did your meeting end?" counts down 30 seconds, then the recording stops.
  6. The note has audio, a transcript and a summary.


### 2026-12-28 (afternoon) — Claude

- **State:** proposed; the setup was started and then stopped at Behrad's request
- **Decided by Behrad:** improve Yogurt with the anarlog rules and use that version, instead of installing Yogurt as it is.
- **Changed:** Yogurt's code (`202b36f`) is in `/Users/abm/CascadeProjects/daybound-desktop`, branch `feat/pt22-DBA_Note_Taker`, with no changes of ours. CMake, a build tool, is installed.
- **Proof:** folder and branch checked. The app has not been built or run.
- **Owner:** Claude
- **Also decided by Behrad:** Windows after the Mac; launch needs Google and Microsoft approval; the onboarding asks for the meeting language, and the app picks the speech model from it.
- **Blocker:** no coding until Behrad says go
- **Next:** get our copy running on the Mac, then add the anarlog rules and the language step.

### 2026-12-28 — Claude

- **State:** proposed
- **Changed:** direction set to a desktop app. 6 projects compared in code, and Yogurt chosen as the first to test. Decisions added on matching notes to bookings, pushing notes to the cloud, and Windows calendars.
- **Proof:** the Desktop App Comparison under Evidence. Nothing was run.
- **Owner:** Claude sets up the test, Behrad joins the calls
- **Blocker:** none
- **Next:** run Yogurt on real Google Meet, Zoom and Teams calls. Check that it notices the call, stops at the end, and how good the notes are.

### 2026-12-22 — Claude

- **State:** proposed
- **Changed:** created this part from the research in pt1 and pt16. No new research was done.
- **Proof:** the 2 reports under Evidence.
- **Owner:** Behrad
- **Blocker:** none
- **Next:** Behrad picks the route.

## Lessons

See `dev-docs/lessons.md`: 2026-12-28, rebuild the packaged app after every source fix before a review or hand-over; 2026-12-28, Yogurt's tests run hidden, where nothing starts by itself; 2026-12-28, a README's paid feature can have a free local twin in the code; 2026-12-22, size a repository by where it runs.
