---
date_created: 2026-12-21
date_edited: 2026-12-22
last_session_id: 375c624b-a09c-4efd-9b17-4cbfcb409d98
status: PROGRESS
series: daybound-booking-app
part: 16
lineage: ["DBA"]
progress:
  start_line: 88
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Built on feat/pt13-DBA_App_UX_Fixes, then squashed onto main as feat/pt16-DBA_Onboarding_Floating_Panel,
    combined with Behrad's pt15 Personalise and Overview. Tests pass. Left: Jarek's review of the PR, the
    keyboard and reduced-motion pass.
executive_summary: >
  Onboarding, sign-in and Personalise share one layout: the booking page (on sign-in, the artwork and clock)
  fills the screen and the form floats over it in a panel on the left. Onboarding's steps become a checklist
  with a vertical progress rail, the preview zooms to what is being edited, and hosts can pick an avatar
  instead of uploading. Personalise's panel can be hidden to see the page in full.
problem: >
  Onboarding shows its form and the preview side by side at 50/50, with a progress bar and Back. The preview
  is small, the steps are reached in order only, and a host without a photo is left with an initial.
evidence: >
  Design canvas "Daybound onboarding exploration": 10 explorations, then the Combined page Jarek chose on
  21 December, with his review of it (drop zone, clickable profile) applied.
solutions: >
  A floating panel with a checklist and rail over a full-screen preview that zooms per step; avatar picks sent
  through the existing photo upload; the same panel on sign-in and Personalise (which can hide it).
related_files:
  - dev-docs/2026_12_18-PROGRESS-pt13-DBA_App_UX_Fixes.md
  - dev-docs/2026_12_17-PROGRESS-pt10-DBA_Sign_In.md
claude_plans: []
tags: [dev-docs, onboarding, sign-in, personalise]
---

# pt16 — Onboarding, sign-in and Personalise in a floating panel

## Brief
Jarek, 21 Dec: version 2's right side (the booking page fills the screen and zooms to what is edited) with version 7's navigation (every step a row, one open at a time, any order). A vertical progress rail instead of icons: the current step is a filled dot; a finished one turns into a check with a smooth animation. Avatars to pick for hosts who don't upload. Sign-in: the form floats over the artwork. Personalise: the same logic, plus hiding the panel to see the page in full. His review: better dashes on the photo drop zone, a shorter hint that reads as drag and drop, and the profile in the preview clickable on hover while editing that step. "Otherwise look solid."

Design: https://claude.ai/artifact/48BQuXYxEnxFBNmSifeSot#page-combined. The Step 1 board plays the whole flow; the other boards are Step 2–4, Done, Sign in, Personalise and Personalise with the panel hidden. Exact sizes and timings are in the canvas files `project/Onboarding.dc.html`, `SignIn.dc.html`, `Personalise.dc.html` and `BookingPage.dc.html` (read them with the artifact tools).

## Decisions
- Stay close to the canvas and reuse what exists: `.ob-q` fields, `.ob-cal`, `.ob-how`, `.ob-snack`, the save bar and snack, `lookPreview` (preview, hover outline and tag, `partAt`), `editorPopover` and `storeImage`. No new routes, no migration. Copy stays as it is, except the drop zone's hint.
- Panel: left/top/bottom 24px, 480px wide, paper, radius 28, with the canvas's shadow; it scrolls inside. The logo sits in it. The preview frame is the whole page behind it. Under 900px, today's stacked layout stays: there is no phone design.
- Steps are rows in an `<ol>`: the rail, a title button (`aria-expanded`), and the open row's body under it. The titles are today's step headings, except step 1's, which is the host's name ("Your name" while empty). The h1 stays "Let’s set up your booking page". Continue / Finish setup and Skip for now sit at the panel's foot. The ← Back button goes, since the rows replace it.
- The rail dot is upcoming (14px, #cfcec8 outline), current (14px ink with a 6px halo) or done (24px #0e7c4c with a white tick, spring `cubic-bezier(.34,1.56,.64,1)`). The 2px line to the next row fills green in .7s. A step is done when: 1 was visited with a name; 2 read a brand; 3 has a calendar connected; 4 was visited.
- Any row opens at any time. The existing submit check still sends the host to the first invalid step. Without scripts the form stays one long page, as now.
- The preview zooms to the open step: the profile column (step 1), the card (step 2), the calendar with its times (step 3). Step 4 and Done show the website sketch, fitted. Zoom to elements (their box inside the same-origin iframe), not to fixed numbers: the real page is responsive. Fit into the area right of the panel, at most 1.9×, over 1s `cubic-bezier(.65,0,.2,1)`, with no transition under reduced motion. One function in `lookPreview` (e.g. `focus(selector)`), shared by onboarding and Personalise.
- Hover editing stays on the whole preview. Clicking a part whose field is in the panel (photo, name, role, about) opens row 1 and focuses that field; the photo opens the file picker if row 1 is already open. The other parts (logo, meeting, colour, font and corners, background) keep onboarding's popover.
- Photo drop zone: the dashes are an inline SVG `<rect rx="18">` (1.5px, `stroke-dasharray: 7 7`, round caps, #c4c3bc). On hover and drag-over it turns ink on white, and the dashes march on drag-over (not under reduced motion). A 52px avatar with a small ink upload badge. Text: "Add your photo" / "Change your photo", then "Drop it here or browse", with browse underlined. The type and size limits leave the hint; `storeImage` and the server still name them when they refuse a file.
- Jarek's second review (21 Dec) changed: no avatar picks in onboarding (Personalise's Photo keeps them); the drop hint is "Drop it here"; step 2's website field has no label (the title names it) and ready-made looks (`WELCOME_BACKDROPS`) sit under it, in the brand's colour once read, else their own; a done step's title and tick fade to 50%; the Done page has no title over the code, and its link bar is the overview's (wash, ink link, white Copy link); Personalise's rows are wash cards (`--wash: #f1f0eb`), no outline. Onboarding loads with the panel sliding in and the card zooming in to the step. The website sketch loops a pointer opening the pop-up (button and floating button) until it is opened for real. Sign-in lost its intro line, the "or" and the Privacy/Imprint footer; the imprint joined the legal line.
- Avatar picks (Personalise only now) are six 40px circles. The first is the saved photo, or the initial if there is none; picking it puts the saved `avatar_key` back. Then prism, grove, tide, solar and ribbon (`assets/daybound/*.svg`). A pick draws the SVG on a 256px square canvas and sends the blob through the same upload as a dropped file (`storeImage(file, 'photo', csrf)`): no new column, no new render path. The selected one has a ring: 2px paper, then 2px ink. Personalise's Photo part shows the same picks.
- Sign-in: the artwork and clock fill the screen and the form floats in the same panel (496px). The clock and palette sit in the area right of the panel. Phones keep today's layout.
- Personalise uses the same panel and zooms per part: the whole page for the background; the card for colour, font and corners and the logo; the profile for photo, name, organisation and bio; the meeting block for the meeting. A button in the panel's corner hides the panel (`aria-label` "Hide the settings"), and a "Personalise" pill brings it back. The view switcher and save bar centre in the visible area. With the panel hidden, the page fills the screen, unzoomed, and a click on a part brings the panel back open at that part.
- The zoom happens inside the iframe, not on it: the preview's `body` is translated and scaled, and the backdrop (`.pu-look-bg`) and the hover tag are moved out of the body into `<html>`. Scaling the iframe itself showed the frame's edges where the artwork ends; this way the backdrop stays full-bleed and the tag keeps its size. Part boxes are measured from offsets, which ignore the transform.
- Every colour field offers ten ready-made colours and the picker last as a rainbow button for any other (`pages/colour-swatches.ts`, `assets/daybound/swatches.js`): the brand colour in onboarding and Personalise, the look's accent in Settings and on teams, the embed builder's button and link colours. Background fields get ten page colours instead. A swatch sets the picker and fires its `input`, so each page's own handling follows (Jarek, 21 Dec).
- The brand read takes black buttons as a black brand (it used to give no colour, so the standard green), and ignores headings styled only under an attribute (a demo's or a theme's). Checked on daybound.co: it read Fraunces and the pink of a palette illustration before; now black, Inter, round, light.
- `--ob-left` (528px, 0 under 900px and with Personalise's panel hidden) is the one number for how much the panel covers: the preview fits its views, centres its switcher and note, and zooms into the room right of it.

## Merged with main (22 Dec)
Built as pt14 on `feat/pt13-DBA_App_UX_Fixes`; main had meanwhile taken pt14 (public holidays) and pt15 (Behrad's Personalise rows, Calendars, adaptive Overview), so this part is pt16 and goes in as one squashed commit on `feat/pt16-DBA_Onboarding_Floating_Panel`. Where both sides changed the same thing:
- Personalise: Behrad's page (booking-link editor, rows with live samples, the photo, video and artwork gallery, profile card, photo shape) inside our floating panel, with hide/show, in-place save, avatar picks and the zoom per open row. His quick palette and its "Automatic" chip gave way to the ten swatches and the rainbow; clearing the hex field resets the colour. A changed booking link saves the usual way, so the page reloads at its new address. His rows are our wash cards again (Jarek, 22 Dec: pt13's look on main).
- Onboarding: our checklist and rail, with Behrad's step titles ("Make it yours", "Share your booking page"), his photo and video starters under the website, and "Skip setup". His hiding of the calendar step when no provider is set up is left out: the checklist shows the step with its note.
- Overview: Jarek's layout (link card, meetings, bookings beside insights) with Behrad's setup checklist (kept until every step is done, hideable once there is a meeting, "Continue personalising"), his empty-bookings card and each booking's end time. The booking link shows only in the link card.
- Calendars and Settings: Behrad's pages, in the app's filled boxes and pill tabs.

## Plan
One step at a time, each checked in a browser before the next.

| # | Step | Files |
|---|------|-------|
| 1 | Layout: full-screen preview, form in the floating panel; ≤900px unchanged | `assets/daybound/onboarding.css`, `src/http/pages/onboarding.ts` |
| 2 | Checklist rows and rail; remove `.ob-progress` and Back; open/close; done states | `pages/onboarding.ts`, `onboarding.js`, `onboarding.css` |
| 3 | Zoom: `focus()` in `lookPreview`, called per step; `--ob-s` follows the zoom | `assets/daybound/look-preview.js`, `onboarding.js` |
| 4 | Drop zone: SVG dashes, hint, badge, marching on drag-over | `pages/onboarding.ts`, `onboarding.css` |
| 5 | Avatar picks: SVG → canvas → `storeImage`, first pick = saved photo | `pages/onboarding.ts`, `onboarding.js` |
| 6 | Preview clicks on photo/name/role/about → row 1 and its field | `onboarding.js` |
| 7 | Done page in the same panel, site sketch behind | `pages/onboarding.ts` (`welcomeDonePage`), `onboarding.css` |
| 8 | Sign-in panel over the artwork | `src/http/pages/sign-in.ts`, `assets/daybound/sign-in.css` |
| 9 | Personalise: panel, zoom per part, hide/show, avatar picks | `pages/onboarding.ts` (`personalisePage`), `personalise.js`, `onboarding.css` |
| 10 | Tests, then `/audit` | `test/workers/onboarding.test.ts`, the sign-in tests |

Tests: the welcome page renders the four rows with their titles, the avatar picks and the new hint, and no longer renders the progress bar or Back (update the tests that expect them). Check each step at 1440×900, 1280×800 and 390px wide, by keyboard (rows, avatars, drop zone) and under reduced motion. Then run the flow end to end at `/dashboard/welcome`, signing in through `/dev/inbox`. `npm run typecheck` and `npm test` must pass; run `cli/` too only if `wrangler.toml` or `cli/` changes.

## Open questions
- The preview popover's background pick still draws the art in grey without a brand colour (`tintForBackdrop`, pt13), while step 2's looks use their own colours. Make them match?
- Brand read: the background is still always Sweep (light) or Aurora (dark), and a black brand draws it in greys. Choose it from the brand, or keep the art's own colours for a black brand, as the landing does?

## Gotchas
- The outline is sized with `--ob-s` (fit scale × zoom) and the tag with `--ob-f` (fit scale alone, since the tag is not zoomed). The tag hides while the page zooms and comes back on `transitionend`, or it is left where the part was.
- `readDraft` treats an empty `avatar_key` as "keep the saved photo", so a pick can't clear a saved photo. That is why the first pick is the saved photo, not always the initial.
- Picks go through the image upload, which allows 30 an hour per account: each pick's stored image is kept for the page, so clicking back and forth uploads once per art.
- `.ob-seg` is already the corners switch in the popovers; the rail's line is `.ob-line`. Check a new `ob-` class against `onboarding.css` before using it.
- `body.dataset.obEditable` is `''` once set, which is falsy: test it with `'obEditable' in dataset`. Before this part, `mark()` never ran and the preview could be set up twice.
- Personalise's save bar, snack and leave dialog sit outside the panel: inside it, they slid away when the panel was hidden.
- Swatch state follows the picker through document-level `input`, `change` and `click` listeners plus a MutationObserver (editor boxes come from templates), because pages set the picker's value without events (a typed hex, a chosen theme).
- The local dev server lets the browser cache `/daybound/*.css`: after a CSS change, a normal reload can keep the old file.
- `fields.css` hid every `.ob-q` placeholder (the label stands in for it); it now does so only when the field has a label.

## Progress
### 2026-12-22 — Claude, merge
- Squashed the pt13 follow-ups and this part onto main (f4f0b6b) and resolved 14 files as above. `npm run typecheck` and `npm test` pass in the worktree.

### 2026-12-21 — Claude, build
- Built all nine plan steps on the pt13 branch, uncommitted. Checked in Chrome at 1512×862, 1280×800 and 606px wide (Chrome's narrowest): the panel and rail, done ticks and the green line, the zoom per step and per Personalise part, the site sketch beside the panel, preview clicks opening step 1 at the field, an avatar pick stored and shown in the drop zone and the preview, the initial pick restoring the saved key, the Done page, Personalise's hide/show and a click while hidden, backdrops behind the zoom, and sign-in with the clock beside the panel.
- Fixed while checking: the rail line's class clash, the tag left behind by the zoom, the background's tag and popover under the panel, the save bar hidden with the panel.
- Fourth round, same day: the rail's faded done dot is a solid soft green (`--done-soft`), so the line no longer shows through it; the brand read fixes and the colour swatches above. Checked in Chrome on all four colour pickers. 1,895 tests pass.
- Third round, same day: Personalise saves in place (fetch; the bar goes down and the snack comes from the saved page; a refusal or the leave dialog's save posts as before), the edit box closes on a press in the preview (forwarded as a press on the frame) and on Enter, and fades in and out; the first field's label is no longer clipped in an open part; sign-in links transitions.css, so leaving it cross-fades; the preview fades in on first load; a focused field in onboarding's step 1 outlines its part in the preview, kept through re-renders; the overview shows at most three meetings a row, two across the full width (`db-event-pair`).
- Second review, same day: everything in the decision above; the brand tick on first sign-in came from a read another account left in sessionStorage (fixed: a stored read counts only for this form's address); the background's outline drew around the zoomed body (now a frame in the room beside the panel). Tests updated; 1,890 pass.
- Jarek's review: the page itself never sits under the panel, only its background (with no step or part to zoom to, the card is fitted beside the panel; the Done page's preview zooms too). Personalise's rows are cards (white, 1px #e1e0da, 14px corners), like the calendar buttons.
- Tests: the welcome page's rows, hint, picks and no progress bar or Back; Personalise's hide/show and picks. `npm run typecheck` and `npm test` pass.
- Not yet: a keyboard pass, reduced motion, 390px (only in devtools), `/audit`.

### 2026-12-21 — Claude, canvas
- Canvas finished. After Jarek's review: drop zone with SVG dashes that march on drag-over, a shorter hint and an upload badge. The preview's photo, name, role and about outline on hover and, when clicked, open step 1 and focus their field (photo: the file picker). Checked in the browser. No repo code changed.

## Conversations
Read one as conversation only: `python3 ~/.claude/skills/project-docs-structure/digest.py <id>`

- 2026-12-22 · merged onto main as pt16 with Behrad's pt15 Personalise and Overview; PR opened · `claude --resume 375c624b-a09c-4efd-9b17-4cbfcb409d98`
- 2026-12-21 · 10 onboarding explorations; the combined direction (V2 zoom + V7 checklist, rail, avatars, sign-in and Personalise panels); review fixes; this plan; then built it on the pt13 branch (zoom inside the iframe, panel on all three pages) · `claude --resume 375c624b-a09c-4efd-9b17-4cbfcb409d98`
- 2026-12-18 · pt13: today's onboarding, hover editing, Personalise and the save bar that this part reuses · `claude --resume 38968831-ee46-40e1-a233-52ccc0d3cee0`
