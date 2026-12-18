---
date_created: 2026-12-18
date_edited: 2026-12-18
last_session_id: 38968831-ee46-40e1-a233-52ccc0d3cee0
status: PROGRESS
series: daybound-booking-app
part: 13
lineage: ["DBA"]
progress:
  start_line: 48
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Sign-in fixes; four-step onboarding (you, brand, calendar, website) with brand import,
    brand-tinted backgrounds, edit-on-hover preview and a success page. Pushed to the branch on 18 Dec (not merged); dashboard top nav next.
executive_summary: >
  UX fixes for the app (not the landing page). Sign-in page realigned. Accounts not yet onboarded get
  a four-step onboarding beside a live booking-page preview that reads their brand from their website
  and can be edited by hovering over it, ending on a page with their link and embed code.
problem: >
  New hosts landed on an empty dashboard and had to find profile and appearance settings themselves.
  The sign-in form was centred apart from the logo, and the clock panel took more than half the page.
evidence: >
  Jarek's screenshots on 18 December: sign-in alignment, the clock's expand button, the clock width,
  the form width, and Settings → Profile as the list of fields onboarding should ask first.
solutions: >
  50/50 sign-in with the form on the logo's edge. /dashboard/welcome until finished or skipped:
  photo, name, role, about → website (brand) → Google/Outlook → floating button / pop-up / inline / link
  → /dashboard/welcome/done with the link and code.
related_files:
  - dev-docs/2026_12_17-PROGRESS-pt10-DBA_Sign_In.md
  - dev-docs/2026_12_17-PROGRESS-pt11-DBA_Booking_Studio.md
claude_plans: []
tags: [dev-docs, onboarding, sign-in, appearance, brand]
---

# pt13 — App UX fixes

## Scope
App screens, not the landing page. Sign-in first, then onboarding. Advanced configuration
(availability, calendars, event types, profile-card styles) stays in Settings, not onboarding.

## Decisions
- Onboarding lives at `/dashboard/welcome`, which picks up the `/dashboard/*` upload cap and session handling. Every sign-in goes there while `users.onboarded_at` is NULL — existing accounts included, once (Jarek: "existing account no[t seeing it]"). Finish or "Skip for now" sets it.
- One form, one save at the end. Connecting a calendar saves first (without `onboarded_at`), goes through `/auth/:p/start?purpose=calendar&then=welcome` and comes back to step 3; `then` rides in the OAuth state cookie as a fixed word, never a URL. Images are stored when chosen (`/dashboard/welcome/image`, photo or logo) but the account only points at them on save, after the key is checked against storage.
- Backgrounds: no flat brand colour (Jarek: use the backgrounds we have, in the brand's colour). A website gives a ready-made look — Sweep for light sites, Aurora for dark — with its artwork recoloured in the brand colour (`core/domain/art-tint.ts`, stored as `booking_tint`, migration 0030). Grey for brands without a colour. Picking a look in Settings clears the tint.
- After the link is read the step does not move on: the preview changes and a snackbar says to hover over the preview to edit. Editable parts: name, role/company, about, photo, logo, meeting name and description, brand colour (calendar), font/corners (time slots), background (outside the card or the cover). The preview's card is inert and lets the pointer through (so guests' links never work in it), so the part under the pointer is found by position, not by the event's target.
- The meeting shown is the host's first live meeting type (else their first); onboarding renames/describes it on save. A host with none gets one (30 min, Google Meet, slug from its name), so the booking link works from the start.
- Company name comes from the site (og:site_name / title / domain), so the link is the only thing to type. The description is prefilled with a short default.
- Fonts: the site's family is mapped to the nearest of our 9 self-hosted fonts (`closestFont`), never loaded from the company's CDN, so guests' IPs never reach a font host (GDPR).
- Corners became a real setting (migration 0029 `booking_corners`, users + teams: sharp / soft / round). It is also in Settings → Appearance ("Font, corners & welcome"), so it can be changed later.
- The preview is the real `lookPreviewPage` with draft params, in two iframes that cross-fade, not a hand-drawn mock.

## Progress
### 2026-12-18 — Claude
- Sign-in: 50/50 columns, form aligned to the logo, wider side margin, form max 480px, clock expand button hidden on desktop (kept on phones, where it is the only way to the clock designs).
- Onboarding page, routes, brand reader (`core/domain/brand-import.ts`, pure, 45 tests), network fetcher (`http/brand-fetch.ts`), shared look rules (`core/domain/onboarding.ts`), worker tests (`test/workers/onboarding.test.ts`).
- Checked against stripe, airbnb, mailchimp, notion, figma, shopify, calendly, linear. Colours and corners mostly right. Sites that draw their logo as inline SVG fall back to the apple-touch-icon.
- typecheck + `npm test` green (90 files, 1779 tests). `cli/` suite not run: nothing under `cli/` or `wrangler.toml` changed.
- Round 2 (Jarek's review): confirm-page title smaller with the email broken before the @; light/dark Style setting (migration 0030 `booking_scheme`); `onboarded_at`; link-only brand step; Desktop / Mobile / On your website preview.
- Round 4: hover editing by position (it only reached the background before); meeting name/description editable; black edit outline (white on dark pages); floating-label inputs, tighter spacing; placement options in rows; success page: green check, link as a white card (Open + Copy link), code as a dark HTML block an attribute per line with the embed builder's install advice (now exported as `EMBED_INSTALL_ADVICE`), Go to dashboard as the main button; placement rows are one longer title each; "On your website" only on the last step. typecheck + `npm test` green (91 files, 1823 tests).
- Round 3: four steps; outlined inputs; Skip beside Continue; calendar step (Google Calendar, Outlook; disabled with a note when the deployment has no credentials, as locally); website step that switches the preview to a sketch of the host's site; success page; tinted backgrounds; edit on hover. typecheck + `npm test` green (91 files, 1815 tests).

## Open questions
- Should existing accounts with an empty profile be nudged to `/dashboard/welcome` (e.g. from the dashboard's "Get set up" list)?
- Corners in Appearance is a plain select; the fonts there are chips. Match them?
- Settings → Appearance has no control for the tint; choosing any look there resets it. Add one if hosts ask.

## Gotchas
- Migration 0030 was extended after it was applied to the local DB; the `booking_tint` columns were added locally with `wrangler d1 execute punctual --local`. A fresh `migrate:local` (or remote) applies the whole file.
- `assets/daybound/booking.css` (pt11) hard-codes its own radii, so `--pu-radius` alone does not reach the slots or the card. It now reads `--pu-corner`, `--pu-corner-lg` and `--pu-corner-card`, with today's values as fallbacks. Set those, not only `--pu-radius`.
- `siteUrl` refuses IP literals, single-label and private names, and non-standard ports, on every redirect hop too. Workers cannot resolve DNS, so a public name that points at 127.0.0.1 is not caught; in production the Workers network cannot reach private addresses anyway.
- Brand logos: `<img>` alt text often describes photos "shaped like our logo". Only class, id, file name or a short alt count, and outside the header the image must also carry the site's name.

## Conversations
Read one as conversation only: `python3 ~/.claude/skills/project-docs-structure/digest.py <id>`

- 2026-12-18 · sign-in layout fixes; onboarding with brand import, corners, style, tinted backgrounds, calendar + website steps, edit on hover, success page · `claude --resume 38968831-ee46-40e1-a233-52ccc0d3cee0`
