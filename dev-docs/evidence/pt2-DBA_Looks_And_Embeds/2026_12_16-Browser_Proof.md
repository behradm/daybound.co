Source: Playwright 1.66.0 driving installed Google Chrome (channel `chrome`, headless; it plays H.264) against `wrangler dev` on http://localhost:8788 (merged branch `feat/pt2-DBA_Looks_And_Embeds`, from d486583) and the cross-origin test page `embed-test-page.html` on http://localhost:8790. Desktop = 1280x900. Phone = Playwright's `iPhone 15` device profile (393x659, touch, mobile user agent, device scale 3). Run on 16.12.2026, 20:33–20:43 London.
Part: dev-docs/2026_12_16-PROGRESS-pt2-DBA_Looks_And_Embeds.md

# Browser proof: looks, video background and every embed style

Test data: a local host "Maya Okafor" (test@example.com, slug `maya-okafor`) with 2 event types, Intro call and Design review. Guests: Maya Okafor / test@example.com (desktop) and phone-test@example.com (phone). The test video is ffmpeg's `testsrc` pattern: 5 s, 1280x720, H.264, no audio, 74 KB. Every booking-page URL in a screenshot pins the guest timezone to Europe/London.

Every row was checked by reading the page (DOM state, computed styles, `<video>` state, clipboard, network requests), not only by looking at the screenshot.

## Looks

| # | Check | How | Result | Screenshot |
|---|---|---|---|---|
| L1 | Picker: Sunrise (light) | Clicked the tile in Settings → Booking page look. The tile shows `aria-pressed=true`. The preview iframe and the public `/maya-okafor/intro` have the same backdrop, body colours and heading font (Instrument Serif). | PASS | `2026_12_16-Browser_Look_Picker_sunrise_desktop.png`, `2026_12_16-Browser_Look_Booking_sunrise_desktop.png` |
| L2 | Picker: Midnight (dark) | Same as L1. Body background rgb(14,14,19), text rgb(246,246,242), IBM Plex Mono. Preview and real page are equal. | PASS | `2026_12_16-Browser_Look_Picker_midnight_desktop.png`, `2026_12_16-Browser_Look_Booking_midnight_desktop.png` |
| L3 | Picker: Ribbon | Same as L1. Bricolage Grotesque; preview and real page are equal. | PASS | `2026_12_16-Browser_Look_Picker_ribbon_desktop.png`, `2026_12_16-Browser_Look_Booking_ribbon_desktop.png` |
| L4 | The 3 looks really differ | Compared colours and heading font across L1–L3: 3 distinct results. The art also differs in the screenshots. | PASS | (L1–L3) |
| L5 | Live preview before saving | Typed a headline. The preview iframe `src` gained `?headline=…` and showed the text. | PASS | `2026_12_16-Browser_Look_Live_Headline_desktop.png` |
| L6 | Unsaved text stays off the real page | GET `/maya-okafor/intro` after typing, before Save: the headline was absent. | PASS | – |
| L7 | Saving reaches the real page | Saved headline and note, then GET `/maya-okafor/intro`: both present. | PASS | – |
| L8 | Picker on phone: Midnight | Tapped the tile on the phone, switched the preview to Phone, then opened the public page. Preview and page colours/font are equal. | PASS | `2026_12_16-Browser_Look_Picker_midnight_phone.png`, `2026_12_16-Browser_Look_Booking_midnight_phone.png` |
| L9 | Picker on phone: Sunrise | Same as L8. | PASS | `2026_12_16-Browser_Look_Picker_sunrise_phone.png`, `2026_12_16-Browser_Look_Booking_sunrise_phone.png` |

## Video background

| # | Check | How | Result | Screenshot |
|---|---|---|---|---|
| V1 | Upload in Settings → Booking page look | Chose the MP4 with the Upload video button. The page said "Background video updated." | PASS | `2026_12_16-Browser_Video_Uploaded_Settings_desktop.png` |
| V2 | Plays on the booking page, desktop | Read the `<video>` after 2.5 s: class `pu-on`, `paused=false`, `currentTime=2.5`, 1280x720, src `/avatars/…-v.mp4`. Chrome's default autoplay policy (no override flag). | PASS | `2026_12_16-Browser_Video_Booking_Page_desktop.png` |
| V3 | Plays on the booking page, phone | Same as V2 on the iPhone profile. | PASS | `2026_12_16-Browser_Video_Booking_Page_phone.png` |
| V4 | Plays inside the launcher panel, desktop | Clicked the launcher on the :8790 test page, then read the `<video>` inside the cross-origin panel iframe: playing, `currentTime=2.5`. The welcome text is shown. | PASS | `2026_12_16-Browser_Video_Launcher_Panel_desktop.png` |
| V5 | Plays inside the launcher panel, phone | Same as V4. The panel is full screen (393x659). | PASS | `2026_12_16-Browser_Video_Launcher_Panel_phone.png` |
| V6 | No video under prefers-reduced-motion, desktop | Context with `reducedMotion: reduce` (the media query matches). No `<video>` element, and 0 requests for the video file. | PASS | `2026_12_16-Browser_Video_Reduced_Motion_desktop.png` |
| V7 | No video under prefers-reduced-motion, phone | Same as V6. | PASS | `2026_12_16-Browser_Video_Reduced_Motion_phone.png` |
| V8 | No video in the launcher under reduced motion | Same contexts as V6/V7, with the launcher panel opened: no `<video>`, 0 video requests, on desktop and phone. | PASS | – |

## Embed styles on the cross-origin test page

The page is http://localhost:8790/embed-test-page.html?base=http://localhost:8788&page=/maya-okafor/intro&tz=Europe/London. Each row ran on desktop and on phone.

| # | Check | How | Desktop | Phone | Screenshots |
|---|---|---|---|---|---|
| E1 | Inline | The iframe from `embed.js` has `data-theme=dark`, shows 11 bookable days, and its height follows the content (desktop 847 = 847; phone 1012 = 1012). | PASS | PASS | `2026_12_16-Browser_Embed_Inline_<desktop\|phone>.png` |
| E2 | Pop-up button | Clicked it: a dialog with `aria-modal=true` showed the booking page (1000x760 on desktop, full screen 393x659 on phone). Escape closed it and focus returned to the button. | PASS | PASS | `2026_12_16-Browser_Embed_Popup_Button_<desktop\|phone>.png` |
| E3 | Pop-up text link | Same as E2. | PASS | PASS | `2026_12_16-Browser_Embed_Popup_Text_<desktop\|phone>.png` |
| E4 | Floating badge (bottom left) | Same as E2. | PASS | PASS | `2026_12_16-Browser_Embed_Badge_<desktop\|phone>.png` |
| E5 | Launcher: teaser | Clicked the round launcher: the panel loads `?view=panel`, with the look, the welcome text and the video. The panel is 400x680 on desktop and full screen on phone. | PASS | PASS | `2026_12_16-Browser_Launcher_1_Teaser_<desktop\|phone>.png` |
| E6 | Launcher: times | "See available times", then picked a day: 15–16 open slots. | PASS | PASS | `2026_12_16-Browser_Launcher_2_Times_<desktop\|phone>.png` |
| E7 | Launcher: booking completes | Picked a slot, filled name and email, submitted inside the panel: "Confirmed · You're booked · Intro call with Maya Okafor". The page log shows `teaser_viewed`, `page_viewed`, `time_selected`, `booked`. | PASS | PASS (see note 1) | `2026_12_16-Browser_Launcher_3_Confirm_<desktop\|phone>.png`, `2026_12_16-Browser_Launcher_4_Booked_<desktop\|phone>.png` |
| E8 | Plain iframe (no script) | `<iframe src=…?embed=1&theme=light>`: `data-theme=light`, 11 bookable days. | PASS | PASS | `2026_12_16-Browser_Embed_Plain_Iframe_<desktop\|phone>.png` (see note 2) |
| E9 | `/:slug` all-meeting-types page in the launcher | Test page with `&launcher=/maya-okafor`: the panel shows `/maya-okafor` listing exactly "Intro call" and "Design review". It fires `teaser_viewed`, because in the panel this page is the teaser (profile.ts:113). Clicking the first type opened `/maya-okafor/intro?…&embed=1` in the panel. | PASS | PASS | `2026_12_16-Browser_Launcher_Profile_All_Types_<desktop\|phone>.png`, `2026_12_16-Browser_Launcher_Profile_Picked_<desktop\|phone>.png` |
| E10 | `/:slug` page in a pop-up | `Daybound.open({url: base + "/maya-okafor"})` fires `daybound:profile_viewed`. | PASS | PASS | `2026_12_16-Browser_Popup_Profile_All_Types_<desktop\|phone>.png` |

## Dashboard embed pages

| # | Check | How | Desktop | Phone | Screenshots |
|---|---|---|---|---|---|
| D1 | `/dashboard/event-types/:id/embed`: preview updates | Picked the Launcher style. The code changed to `data-style="launcher"`, the preview iframe `src` changed to `…/preview?style=launcher&…`, and the launcher button appeared inside the preview. | PASS | PASS | `2026_12_16-Browser_Dashboard_Embed_Event_Type_<desktop\|phone>.png` |
| D2 | `/dashboard/event-types/:id/embed`: Copy code | Clicked Copy code, then read the clipboard back: identical to the code box, and the button reads "Copied". The URL is `…/maya-okafor/intro`. | PASS | PASS | – |
| D3 | `/dashboard/embed`: preview updates | Same as D1. | PASS | PASS | `2026_12_16-Browser_Dashboard_Embed_All_Types_<desktop\|phone>.png` |
| D4 | `/dashboard/embed`: Copy code | Same as D2. The URL is `…/maya-okafor`. | PASS | PASS | – |

## Notes

1. **Phone booking (E7) rate limit.** The first full run made 4 bookings in a row with test@example.com. The 4th (phone) was refused with "Too many bookings". That is the per-guest-email limit (3 an hour, `BOOKING_GUEST_EMAIL_LIMIT`) working as built. The phone run was repeated with phone-test@example.com and passed.
2. **Plain iframe on phone (E8).** The first element screenshot came out blank, although the DOM check passed. It was retaken as a viewport screenshot after scrolling to the iframe. That retake ran after L9, so it shows the Sunrise look.
3. **Inline `theme=dark` with a ready-made look (E1).** The iframe gets `data-theme=dark`. A ready-made look sets the same colours for light and dark (look-render.ts:266–269), so the card stays in the look's own colours. The look wins over the embed's theme option. This is how it was built, not a failure, but it is a product question.
4. **Test page changes** (`embed-test-page.html`):
   - `&launcher=/<slug>` points the launcher at a `/:slug` page.
   - `&tz=<zone>` pins the plain iframe's guest timezone.
   - `profile_viewed` is now listed in the event log.
   - The script styles already send the browser's own timezone.

## Not covered here

- A real iPhone or Safari/WebKit engine. The phone rows use Chrome with the iPhone 15 device profile.
- The team version of the look picker and of `/dashboard/embed`. The test host is on no team.
