Source: GitHub REST API searches and repository reads, run 16.12.2026 from the claude_brain session d0df318f-936f-4d2a-a830-bbd0730ed0ca (same API and read-only token as the GitHub Breakouts lane, `hermes-channels/trend_radar/lib/github_api.py`). Product Hunt research behind the idea: `/Users/abm/CascadeProjects/claude_brain/dev-docs/evidence/what_to_build/`.
Part: [pt1 Daybound Booking App](../../2026_12_16-PROGRESS-pt1-Daybound_Booking_App.md)

# Open source repo check — booking, signing, calls

Numbers as GitHub returned them on 16.12.2026. Licence read from each repo's own LICENSE file where marked "read"; otherwise GitHub's licence label.

## Booking (Calendly replacement)

| Repo | Stars | Licence | Notes |
|---|---|---|---|
| CCCrafts/punctual | 144 | MIT (read) | Chosen. v0.3.0, pre-1.0. Google + Microsoft calendars, teams (round-robin, collective), reminders, logos, REST API, webhooks, embed, MCP server. Open sign-up on one install. 968 tests pass. Maker states a separate paid hosted version exists. |
| dennisklappe/CloudMeet | 574 | MIT | One admin login only (`ADMIN_EMAIL`). |
| nateherkai/snagtime | 423 | MIT (read) | Workspaces + Stripe in test mode only; live Stripe keys rejected by design. |
| Calnode/calnode | 170 | Apache-2.0 (read) | Go + SQLite; has a TRADEMARK.md. |
| calcom/cal.diy | 50,894 | MIT | Free edition of Cal.com; its README recommends "personal, non-production use"; teams removed. |

## Signing (DocuSign replacement) — later, not in pt1

| Repo | Stars | Licence | Notes |
|---|---|---|---|
| nyllon-software/SignuDoc | 4,256 | MIT (read) | Up to 25 signers, templates, reminders, branding, PAdES-sealed PDF. One organisation per install. |
| docusealco/docuseal | 19,349 | AGPL-3.0 | Changed code offered online must be shared. Logo/white-label is Pro. |
| documenso/documenso | 16,118 | AGPL-3.0 | Same condition. |

## Calls and notes — later, not in pt1

| Repo | Stars | Licence | Notes |
|---|---|---|---|
| suitenumerique/meet (LaSuite Meet) | 2,540 | MIT (read) | French government; on LiveKit. Transcription + summary in beta. |
| livekit/livekit | 22,716 | Apache-2.0 | Video engine under LaSuite Meet. |
| Zackriya-Solutions/meetily | 33,527 | MIT (read) | Local note taker, no bot; speaker identification is Pro. |
| Vexa-ai/vexa | 3,088 | Apache-2.0 (read) | Bot joins Meet, Teams, Zoom. |
| m-bain/whisperX | 26,864 | BSD-2-Clause | Speech to text with speakers. |

## Punctual gap check for one-person businesses and small teams

Read from the code at upstream commit 379d67d (05.12.2026):

- Open sign-up, own link per person: present (`SIGNUPS` setting, `slug_claims` table).
- Teams: any user can create one (`POST /dashboard/teams`); adding a member needs an existing account (`'No user with that email on this instance'`, `src/http/dashboard-routes.ts`) and adds them without an invite to accept.
- Branding: team logo, event-type logo, one install-wide company logo and `BRAND_NAME`; no per-customer colours or backgrounds.
- Payments: none.
- Google calendar scopes `calendar.freebusy`, `calendar.events`, `calendar.calendarlist.readonly` (`src/adapters/oauth.ts`) — sensitive; `docs/self-hosting.md` says verification "takes weeks" and the unverified app is capped at 100 users.
