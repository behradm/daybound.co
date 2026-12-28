Source: GitHub code, READMEs, guides, issues and releases, read on 28.12.2026.
Part: [pt22 Note Taker](../../2026_12_22-READY4QA-pt22-DBA_Note_Taker.md)

# Desktop note takers compared

**Nothing here was run.** Everything comes from code, documentation and user reports. Reports are users' claims and were not reproduced.

Versions read: FrigadeHQ/yogurt `202b36f`, OpenWhispr/openwhispr `2de8469`, fastrepl/anarlog `eab9f58`, silverstein/minutes `903ac51`, Muesli-HQ/muesli `e0a7067`, Zackriya-Solutions/meetily `7591fb6`.

## All 6

All are MIT. In anarlog, `enterprise/` has a commercial licence and is excluded.

| Project | Runs on | When a call starts | Open models | AI connection (MCP) |
|---|---|---|---|---|
| Yogurt | Mac (Apple silicon), Windows, Linux | Notices it and asks. Stops by itself | Downloads Gemma 4, Qwen3 or gpt-oss to suit the computer | Local, off by default |
| anarlog | Mac; Windows and Linux beta | Starts at the calendar time (Pro plan), or after a 5-second countdown when an unrecorded note is open | Speech built in. Summaries need Ollama, LM Studio or similar | Local |
| OpenWhispr | Mac, Windows, Linux, iPhone/Android project | Notices it and asks. Stops by itself | Gemma, Qwen, LFM, Llama, gpt-oss, downloaded in the app | Hosted, paid. A free local access point also exists (`src/helpers/cliBridge.js`) |
| Minutes | Mac, Windows; command line on Linux | Can start by itself: Zoom and Teams desktop on Mac only, off by default | Speech built in. Summaries need another AI | Local |
| Muesli | Mac only | Can record calendar meetings by itself | Many | Local |
| Meetily | Mac, Windows, Linux | PRO only | Built in | PRO only |

Left out: Natively (own "personal use" licence), OpenOats and meeting-transcriber (Mac only, smaller).

## Yogurt, OpenWhispr and anarlog

| | Yogurt | OpenWhispr | anarlog |
|---|---|---|---|
| Built for | Meeting notes | Dictation first, meetings added | Meeting notes |
| Language | TypeScript (Electron); small Rust and Swift parts for sound and call detection | JavaScript and TypeScript (Electron) | Rust, own drawn screens (GPUI) |
| Lines of code, rough | 115,000 | 473,000 | 800,000 |
| Repository created | 10.11.2026 | 19.06.2025 | 09.12.2024; app rebuilt as 2.0 around 26.11.2026 |
| GitHub stars | 5,430 | 14,297 | 15,037 |
| Issues open / closed | 89 / 139 | 176 / 1,129 | 3 / 972 |
| Calendars | Mac calendar; private link on Windows and Linux | Google, Microsoft, Apple | Google, Outlook, Apple |
| Main authors | 2 people wrote nearly all of it | Several | 2 main people |

Line counts are not like for like: Yogurt's leaves out its Rust and Swift parts, the others include theirs, and tests inside source files are counted.

## Note-taking: Yogurt and OpenWhispr

| | Yogurt | OpenWhispr |
|---|---|---|
| Summary after the call | Written by itself | A click; automatic is requested (#2561, #3978) |
| Call audio | Saved by default, can be transcribed again | Reports of lost meetings with no audio left (#3527, #4049) |
| Speaker names on calls | Read from the Zoom, Teams or Meet window | Voices told apart |
| Voices remembered between meetings | No | Yes |
| Summary templates | Yes, AI can choose one | Yes |
| Questions across meetings | Yes | Yes |
| On-device transcription | Yes | Yes; 1 user measured it as worse in meetings than in dictation (#2998) |
| Cloud transcription | No | Yes |
| Team spaces, sync | No | Yes, through its own cloud |

## How Yogurt notices a call

`app/src/main/detect.ts`, function `decide`:
1. A known call app is using the microphone (Zoom, Teams, Webex, Slack, Discord, WhatsApp, FaceTime on Mac).
2. A browser counts only if the tab title says Meet, Teams or Zoom, or a calendar event with a call link starts within 10 minutes either way.
3. It then offers to record. Starting without a click is requested, not built (#200).
4. It stops when the call app lets go of the microphone and both sides have been quiet for 1 minute.

Known reports: not stopping after Google Meet (#257), not stopping after FaceTime and WhatsApp on Mac (#380), leaving 1 meeting for another (#287).

## What to learn from anarlog

- `apps/desktop/src/meeting/automation/detect.rs`: 15-second wait before a microphone counts as a call, 10-minute pause between prompts, and a list of apps to ignore.
- `apps/desktop/src/meeting/schedule/auto_start.rs`: starts at the event time, up to 5 minutes late, and holds back when the previous call is still running.

Both files are MIT, so the logic may be reused if their copyright notice is kept.

## Yogurt's conditions

- `TRADEMARKS.md`: our version needs its own name, icon and logo.
- Needs 8 GB of memory, and on a Mac Apple silicon with macOS 14.4 or newer.
