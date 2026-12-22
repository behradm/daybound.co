---
date_created: 2026-12-18
date_edited: 2026-12-21
last_session_id: 14449a1f-8e9e-41ad-b245-f65a2022b736
status: PROGRESS
series: daybound-booking-app
part: 13
lineage: ["DBA"]
progress:
  start_line: 71
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Sign-in fixes; four-step onboarding (you, brand, calendar, website) with brand import,
    brand-tinted backgrounds, edit-on-hover preview and a success page; dashboard with a bottom dock,
    overview (link card, event cards, bookings beside Insights), Personalise, availability in rows,
    save bar and one type scale. Committed on the branch through b38a3ef (origin has up to a8afc44; not merged).
    Second audit of 21 Dec fixed in the working tree, uncommitted.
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
- Dashboard navigation is a dock floating at the bottom (Overview, Availability, Polls | Personalise); the top bar holds only the logo and the profile menu (Calendars, Teams, API keys, Settings, Admin, Sign out). Bookings and Insights are no longer pages: the overview's bookings have Upcoming / Past / Cancelled tabs, grouped by day, 5 per page, and Insights sits beside them in a box of the same height (hidden for a member with no event types). `/dashboard/bookings` and `/dashboard/insights` redirect there, keeping view, period and scope; booking detail pages stay at `/dashboard/bookings/:id`.
- Overview: "Hello" with the date and time zone, the booking link card (solid fill, Copy link, New event type), then the event types as cards without a background (a single one is drawn wide, `db-event-solo`), then bookings beside Insights. A meeting card's artwork is its booking page in miniature (`core/domain/event-thumb.ts`: the host's photo, else colour, else tinted artwork, behind a small card in the look's colours; team meetings get a Daybound print, since the overview does not load team looks), with its place and length. Insights is three numbers, one per row, with an "All events" menu (`?event=`) once there are two or more event types; no chart. The whole-page embed builder stays at `/dashboard/embed` (from each meeting's Embed and the end of onboarding).
- Personalise (`/dashboard/personalise`, the last item of the dock): every part of the booking page in a list on the left, one open at a time, beside the onboarding preview; clicking a part of the preview opens it in the list. Same save rules as onboarding (`readDraft` in onboarding-routes.ts); it renames the shown meeting but never creates one, and never touches `onboarded_at`. Photos, videos, headline and note stay in Settings → Appearance. The preview, hover editing and image upload are shared with onboarding in `assets/daybound/look-preview.js` (onboarding.js is now a module).
- Availability list: "New schedule" is a button by the heading that makes "New schedule" (a copy of the default's hours) and opens its editor, where it is renamed; `/new` takes no name. Default is a switch on each card; the default's is fixed (there is always one), so turning another on is how it moves. Hours are drawn on the editor's 06:00–22:00 axis in the landing page's lavender/violet, no outlines.
- Personalise has no Cancel: leaving by a link with unsaved changes opens a dialog (Discard / Save changes, which saves and goes to the dashboard via `then=dashboard`); closing the tab falls back to the browser's own prompt.
- Long editors (event type, schedule) save from a dark pill along the bottom that rises once the form differs from how it loaded (`assets/daybound/save-bar.js`, `saveBar` in dashboard.ts); already up for a new event type or a draft sent back. Save carries the number of changed fields (a day's times count as one). Cancel reloads the saved page. Without scripts the bar is always there.
- A save comes back to the editor and says so in a snack in the same place (`.db-snack`, fades by itself): event type edits redirect to `?saved=1`, the schedule save re-renders. Creating an event type still lands on the overview. The schedule list's confirmations (make default, duplicate, delete) are snacks too.
- Personalise uses the same bar and snack, centred under its list: `saveBar`/`snack` are exported from dashboard.ts, their styles live in `assets/daybound/save-bar.css` (linked per page, with fallbacks for Personalise's own tokens). Cancel there skips the "Save your changes?" dialog.
- Personalise edits in place like onboarding: clicking a part of the preview opens onboarding's box for it (`editors()` templates, `editorPopover` in look-preview.js, shared by onboarding.js and personalise.js), writing to the list's own fields. Its back link is the editors' (chevron, 14px, "Dashboard").
- End of onboarding: one title, "You’re all set, here’s your booking link", no label under it, and no install hint under the code — so it no longer links to the embed builder.
- Editors are detail pages: no top bar (`shellTop(..., { detail: true })`), a back link instead. Personalise already had its own.
- The schedule editor's Default switch is a field of its form: saving with it on hands the default over (and moves `users.tz`), as the list's switch does at once.
- Every app page, editors included, is one 1040px width aligned with the top bar, with the big title, cards as filled boxes without outlines, and no page intros. Pages fade in (`transitions.css`, only with motion allowed); tabs, Insights filters, schedule actions and team-event schedules update in place (`data-swap` regions, `swap` in dashboard.js), and keyed cards (`data-key`) slide to their new place.
- Type scale for app screens: 12, 14, 16, 18, 20, 24, 32, 48px, plus the big page title: 56 (40 on phones); editor titles 48. Box and card headings 24. Miniature previews (thumbnail card, container-query sizes, the font sample) are left as drawn.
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
- Round 5 (dashboard, uncommitted): top bar and profile menu; bookings tabs and paging on the overview (`core/domain/paging.ts`, `offset` on `listForHostByStatus`); Insights moved onto the overview. typecheck + `npm test` green (92 files, 1828 tests).
- Round 7 (uncommitted): every dashboard page is the overview's width (1250px, aligned with the top bar; the editor's and Polls' own caps removed); overview boxes filled, no outline, more padding; timezone beside the date; meetings as rows; Insights note gone; availability list reworked (button, switch, icons, taller chart); Personalise groups in panels with icons, animated rows, back arrow, leave dialog. Every dashboard form now uses onboarding's outlined field with a floating label: CSS only (dashboard.css "Fields, as on onboarding"), labels pulled over the field that follows them, `placeholder=" "` where a field had none; guest pages, sign-in and onboarding untouched. typecheck + `npm test` green (94 files, 1858 tests).
- Audit (21 Dec, uncommitted): the bonanza-studios `/audit` checklist run on the whole branch, then fixed. Blocker: `resolveVars` in brand-import expanded nested CSS variables exponentially (1 KB → 32 MB), now once per variable with size caps, and the HTML/CSS scans are linear. Also: overview reads run in parallel and Analytics Engine has a 3 s deadline; the website field no longer overwrites newer typing; a touch swipe no longer switches an availability day on; double Continue no longer skips a step; calendar note only when no provider is set up; colour, look-field and new-meeting code shared; onboarding.js/personalise.js share brand logic via look-preview.js; Standard accent is #0E7C4C; dead CSS/icons removed; CHANGELOG entry; `.gitleaks.toml` allowlists the known fake keys (both scans clean). Left: merging the dashboard/onboarding floating-label CSS, onboarding.css vs sign-in.css base, keyboard access to the preview editors, the unused `teams.booking_tint`. typecheck + `npm test` green (94 files, 1872 tests).
- Round 8 (21 Dec, uncommitted, Jarek's review): event editor's visibility switch and Embed beside the title, Save/Cancel in a bottom bar on change; overview meeting cards outlined and clickable as a whole, + buttons whose label slides out on hover (also New schedule), booking link as a pill, light Personalise button with a gradient burst, boxes equal height, no line under the bookings tabs; availability cards filled like the overview boxes with the switch at the top and the week drawn in rows as in the editor; schedule editor without its card, name and timezone side by side, Default switch beside the title, hint and overrides text removed, save bar; Personalise and onboarding popovers use the `.ob-q` floating-label field (selects too); the preview's edit outline and tag are white on dark pages; font sizes snapped to the scale. Then: save bar dark and compact with a change count, success snack, an open day's times in one line joined to its track, "Make default" on a schedule that isn't, its switch centred. Then: snack on make default, Delete with an icon, schedule editor without the zone note and with "Date overrides" as the field's label, overview date under the title and New event type beside the booking link, Personalise 60px wider with bare section icons, an info icon centred on the title, the shared save bar and snack. Then: Personalise back link and preview popovers, end-of-onboarding title and hint, header pills 40px like the + button. typecheck + `npm test` green (94 files, 1882 tests). Not checked at a real phone width.
- Round 9 (21 Dec, uncommitted): Insights without the "By event type" table. An "All events" menu beside the period picks one event type (`?event=`, kept by the period and scope links; shown only with two or more), and its numbers replace the totals; views are then read for that event type alone. Each number has an icon. typecheck + `npm test` green (94 files, 1882 tests).
- Round 10 (21 Dec, b38a3ef): the overview's look on every app page: one 1040px width, filled cards, one font family, page intros cut; overview with day-grouped bookings, 5 per page, beside an Insights box of three rows and no chart; availability cards with icon-only actions, a new default slides to the top; Polls row cards and violet results; Teams rows; Settings tabs beside the title. Pages fade in (transitions.css), and tabs, filters and schedule actions update in place (`data-swap`).
- Audit 2 (21 Dec, uncommitted): the new project `/audit` skill (`.claude/skills/audit/SKILL.md`) run on the whole branch, then every finding fixed. Onboarding and Personalise no longer refuse a save when the first meeting's saved name or description is longer than their caps (REST allows 200/5000): only an edit is checked. The onboarding image upload has a limit (30 an hour) and a save deletes the photo or logo it replaces. In-place updates keep only the latest answer and fall back to a normal submit when offline; the "Saved" snack shows under reduced motion. Overview reads and the two Analytics Engine queries run together; the unused per-day Insights series is gone. Settings' sticky card and preview no longer leave room for the old sticky tabs. Font sizes snapped to the scale. Onboarding's preview can be edited by keyboard (buttons shown on focus; the box is named for its part and gives focus back). The floating-label field CSS lives once in `fields.css`; repeated CSS, constants and editor wiring shared; three new inline handlers became `data-autosubmit`/`data-when`. Not changed: migration 0030 (staging state unknown), dark mode, the REST/MCP limits. typecheck + `npm test` green (94 files, 1888 tests). Phone widths not checked in a browser.
- Round 6 (uncommitted): overview without the banner, 50/50 boxes, thumbnail meeting cards with tags; Personalise page; availability week view and slider editor (separate agent).
- Round 3: four steps; outlined inputs; Skip beside Continue; calendar step (Google Calendar, Outlook; disabled with a note when the deployment has no credentials, as locally); website step that switches the preview to a sketch of the host's site; success page; tinted backgrounds; edit on hover. typecheck + `npm test` green (91 files, 1815 tests).

## Open questions
- Fold Settings → Appearance into Personalise (photos/videos, headline, note, light/dark)?
- Where should the whole-page embed live now that the overview link is gone?
- "Rows … no outline for cards" (round 7) was read as the availability rows and blocks; the schedule cards themselves keep their outline.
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

- 2026-12-21 · /audit skill brought from the other repos and run on the branch, then every finding fixed · `claude --resume 14449a1f-8e9e-41ad-b245-f65a2022b736`
- 2026-12-21 · branch audit and fixes (brand-import memory blow-up, overview speed, onboarding and availability bugs, shared code) · `claude --resume 38968831-ee46-40e1-a233-52ccc0d3cee0`
- 2026-12-18 · dashboard: top bar, bookings + insights on the overview, thumbnail cards, Personalise, availability week view · `claude --resume 38968831-ee46-40e1-a233-52ccc0d3cee0`
- 2026-12-18 · sign-in layout fixes; onboarding with brand import, corners, style, tinted backgrounds, calendar + website steps, edit on hover, success page · `claude --resume 38968831-ee46-40e1-a233-52ccc0d3cee0`
