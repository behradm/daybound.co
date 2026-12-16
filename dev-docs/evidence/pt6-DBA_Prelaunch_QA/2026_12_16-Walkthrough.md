# Pre-launch walkthrough — 16.12.2026

Source: hands-on walkthrough of merged main (6d58e1f: pt1 + pt2 + pt3 + pt4 + pt5) on branch `feat/pt6-DBA_Prelaunch_QA`. Local `wrangler dev` on port 8788 with its own state (`--persist-to .wrangler/qa-state`, migrations 0001–0022), Playwright 1.66 driving installed Chrome at desktop 1280×900 and the iPhone 15 profile, browser zone Europe/London. REST, MCP and OAuth calls were made with curl. Test identities only: Maya Okafor / test@example.com, teammate@example.com, throwaway@example.com, guest…@example.com. No Google or Microsoft keys.
Part: `dev-docs/2026_12_16-PROGRESS-pt6-DBA_Prelaunch_QA.md` (scoped on main in b6decf1; this branch starts at 6d58e1f, so that doc is not on it).

## Result

| Result | Count |
|---|---|
| Pass | 141 |
| Failed, then fixed on this branch | 2 |
| Needs Google / Microsoft keys | 4 |
| Product question (no change made) | 1 |
| Open failures | 0 |

A "check" is one table row. Some rows cover desktop and phone separately.

## Fixes on this branch

| Commit | What was wrong | Fix | Test |
|---|---|---|---|
| f6ee6ce | A date override on a day that does not exist (`2026-02-30`) was saved from the Availability box and the REST API. It matches no calendar day, so the host's "day off" silently never applied. The MCP tool already refused it. | `parseOverrides` and the REST overrides schema now use `parseLocalDate`, like the MCP tool. | `test/core/dashboard-availability-editor.test.ts`, `test/workers/api.test.ts` (both fail on the old code). Re-checked in the browser, REST and MCP. |
| f6ee6ce | The custom-questions help said "label, type, required?, options", which reads as comma-separated. The parser splits on `\|`, so a line typed with commas became one optional text question. | Help now says the parts are split by `\|` and names the types. | `test/core/dashboard-event-type-form.test.ts` |
| fac84fa | Dev tool only: `/dev/inbox` showed email text but dropped attachments, so the booking `.ics` files could not be checked locally. | The console sender keeps attachments for the local inbox; the inbox offers each as a download link (base64-only `data:` URL, escaped filename). The local-inbox gate is unchanged. | `test/core/local-inbox.test.ts` |

## Product questions (not changed)

1. Pricing says Solo €3/mo, Team €6/mo and a "14-day trial without a card"; "Start 14-day trial" goes to `/login`. There is no billing or trial code in `src`, so nobody is ever charged or limited.
2. Emails show the placeholder "Questions: you@your-domain.example". It comes from `wrangler.toml` (`SUPPORT_EMAIL`, and `FROM_EMAIL = "scheduling@your-domain.example"`); both must be set before launch.
3. "Max per day" counts all of the host's bookings that day, across every meeting type, not only that type.
4. With no name set, the dashboard greets "Hello, test." (the email's first part).
5. An embed's `theme=dark` has no visible effect when the host uses a ready-made look (carried over from pt2).
6. Booking pages open in the zone Cloudflare guesses from the guest's network, not the browser's zone. A guest on a VPN first sees another zone; the zone picker fixes it. Poll pages list times in the browser's zone, but their "the meeting is set" line uses the network zone.
7. No CSV export of bookings. The only export is the full JSON "Download my data" file.
8. Abuse limit: 10 bookings per IP address per hour (`src/http/router.ts:610`). Many guests booking from one office network would hit it. During this walkthrough it blocked team bookings until a test IP header was sent.
9. The admin "Company logo" heads every team booking page, labelled with the instance brand name ("Daybound"). On the hosted service the operator's logo would appear on every customer's team page.
10. After a guest confirms a reschedule, they land back on the manage page showing the new time, with no "rescheduled" message.

## Not covered

- Anything that needs Google or Microsoft keys: calendar connect, Google/Microsoft sign-in, real Meet/Teams links, conflict checks against real calendars (rows marked "needs keys").
- Real email delivery: all mail was read from `/dev/inbox`.
- The Insights view counts: they need `INSIGHTS_API_TOKEN`; the page says so and shows booking counts.

## Suites after the fixes

- `npm run typecheck`: passes.
- `npm test`: 79 files, 1392 tests pass (1388 before + 4 new).
- `cli`: `npm ci && npm run typecheck && npm test && npm run build` pass, 43 tests.

## Every check

### 1. Homepage, pricing, 404

| Function | How tested | Result | Screenshot / file | What we saw |
|---|---|---|---|---|
| Homepage loads (desktop) | GET / , full-page screenshot, JS errors collected | **pass** | `2026_12_16-Home_Full_desktop.png` | status=200 errors=0 |
| Every homepage link (15 unique) | fetched each internal and external link; checked each #anchor has a target | **pass** | — | / #embeds #how #pricing #compare #faq /login https://calendly.com/pricing https://calendly.com/help/embed-options-overview https://timetuna.com/ https://timetuna.com/docs/embed /docs /calendly-alternative /privacy /terms |
| Hero booking demo: pick day and time, then Change time | clicked Fri 18, then 1:30 pm, then Change time | **pass** | `2026_12_16-Home_Demo_Picked_desktop.png` | confirm step shown=true |
| Background swatches (5) | clicked each swatch, read aria-pressed | **pass** | `2026_12_16-Home_Demo_Swatch_Minimal_desktop.png` | Motion:true Photo:true Video:true Graphic:true Minimal:true |
| Embed style demo buttons (5) | clicked each style in #embeds; screenshot each | **pass** | Home_Embeds_<style>_desktop.png | Corner panel:true Inline:true Button:true Text link:true Floating button:true |
| Pause background motion | clicked the pause button, read its label/class | **pass** | — | before Pause background/motion running after Play background/motion |
| Full screen preview opens and closes | clicked Full screen preview (dialog.cinema open), then Escape | **pass** | `2026_12_16-Home_Fullscreen_Preview_desktop.png` | open=true closed=true |
| FAQ and How-it-works items (7) | clicked each summary; How-it-works is an exclusive accordion (name=db-setup, item 01 open by default), so each click opens one and closes the other | **pass** | — | all 7 open on click; the 6/7 count was the accordion closing the previous item |
| Pricing and compare sections | read the sections, followed their links in the link check | **pass** | `2026_12_16-Home_Pricing_desktop.png`, `2026_12_16-Home_Compare_desktop.png` | Simple pricing Both plans include every feature. Try it for 14 days without a card. Solo For one person €3 / month €36 billed yearly Start 14-day trial Team For up to 6 people €6 / month €72 billed ye |
| No JS errors after all clicks (desktop) | pageerror + console.error listeners | **pass** | — |  |
| Homepage loads (phone) | GET / , full-page screenshot, JS errors collected | **pass** | `2026_12_16-Home_Full_phone.png` | status=200 errors=0 |
| Phone menu toggle | iPhone 15: tapped the menu button | **pass** | `2026_12_16-Home_Menu_phone.png` | aria-expanded=true visible nav links=8 |
| No sideways scroll on phone | scrollWidth - innerWidth | **pass** | — | 0 |
| No JS errors (phone) | listeners | **pass** | — |  |
| 404 page | GET unknown host, unknown event, unknown dashboard and docs paths | **pass** | `2026_12_16-Page_404_desktop.png` | /no-such-host=404 /no-such-host/no-such-event=404 /dashboard/nope=404 /docs/nope=404 |

### 2. Sign up, sign in, sign out

| Function | How tested | Result | Screenshot / file | What we saw |
|---|---|---|---|---|
| Google sign-in button on /login | looked for a Google/Microsoft button without keys | **needs keys** | `2026_12_16-Login_desktop.png` | no Google/Microsoft button shown when keys are missing |
| Sign up by email link (new account) | /login with test@example.com, opened the link from /dev/inbox, confirmed | **pass** | `2026_12_16-Login_Link_Sent_desktop.png`, `2026_12_16-Signup_First_Dashboard_desktop.png` | sent page: daybound: Check your inbox If that address can sign in, a link is on its way. It works once and expires in 15 minutes. R \| landed http://localhost:8788/dashboard |
| A used sign-in link cannot be used again | opened the same link again and confirmed | **pass** | — | daybound: Sign in or create an account No password. Enter your email and we send a link that works once — the same link creates your account if you are new. Ema |
| Sign out | clicked Sign out, then opened /dashboard | **pass** | — | after sign out /dashboard went to http://localhost:8788/login |
| Sign in again (existing account) | same flow for the existing address | **pass** | — | http://localhost:8788/dashboard |

### 3 + 6. Profile and Settings (4 sections, look, uploads, fonts, welcome text)

| Function | How tested | Result | Screenshot / file | What we saw |
|---|---|---|---|---|
| 4 Settings sections switch (Profile, Appearance, Notifications, Account) | clicked each tab; the section is visible | **pass** | Settings_Tab_<section>_desktop.png | profile:true appearance:true notifications:true account:true |
| Name, position, company, company link | saved the profile form, then read the public page | **pass** | — | Email is not configured — no one is receiving confirmations. |
| Photo upload | chose a 256x256 PNG | **pass** | — | Email is not configured — no one is receiving confirmations. imgs=5 |
| Change booking link (slug) | reserved/invalid values, then maya-okafor; read old and new URLs | **pass** | `2026_12_16-Settings_Slug_Saved_desktop.png` | dashboard: refused; Bad Slug!: refused; calendly-alternative: refused \| /test=404 /maya-okafor=200 |
| Timezone (set on the default schedule) | set America/New_York, read the dashboard; tried an invalid zone; set back to Europe/London | **pass** | — | America/New_York (GMT-5) Daybound Da \| invalid refused=true |
| Morning digest hour | set 7:00, reloaded | **pass** | — | value=7 |
| Notifications: Slack channel added (no test sent) | chose Slack, a dummy hooks.slack.com URL, all 4 events, saved; did not press Send test | **pass** | `2026_12_16-Settings_Notifications_Saved_desktop.png` | Email is not configured — no one is receiving confirmations. |
| Look picker: all 11 tiles | clicked every tile; each saves (aria-pressed) and the public page still answers 200 | **pass** | — | fold:true:200 sweep:true:200 sawtooth:true:200 bands:true:200 ribbon:true:200 zigzag:true:200 sunrise:true:200 midnight:true:200 prism:true:200 steps:true:200 none:true:200 |
| Accent colour | set #e4572e and saved | **pass** | — | Email is not configured — no one is receiving confirmations. |
| Image upload | chose bg.jpg in Settings → Appearance; checked the public booking page markup | **pass** | — | Notifications Account Background image updated. \| on public page=true |
| Video upload | chose testsrc.mp4 in Settings → Appearance; checked the public booking page markup | **pass** | — | Notifications Account Background video updated. \| on public page=true |
| Logo upload | chose logo.png in Settings → Appearance; checked the public booking page markup | **pass** | — | e Appearance Notifications Account Logo updated. \| on public page=true |
| Fonts (9) and welcome text | saved each font with a headline and note; read the public page | **pass** | — | space:true bricolage:true unbounded:true fraunces:true syne:true instrument:true sora:true mono:true inter:true |
| Settings on phone | iPhone 15, Appearance tab; sideways overflow | **pass** | `2026_12_16-Settings_Appearance_phone.png` | overflow=0 |
| No JS errors in Settings | pageerror listener | **pass** | — |  |

### 4. Meeting types

| Function | How tested | Result | Screenshot / file | What we saw |
|---|---|---|---|---|
| Create with every location type (Google Meet, custom link, phone, in person) | created 4 types via New event type; opened each public page | **pass** | — | loc-meet:true:true loc-link:true:true loc-phone:true:true loc-office:true:true |
| Validation: duration not a multiple of 5 | created with 7 minutes; the form did not save (stayed on New event type) | **pass** | — |  Description When and how long Duration (minutes) A multiple of 5 |
| Custom questions (text required, select, textarea) | 3 questions in the pipe format; booking form shows them; required one enforced; booking with answers succeeds | **pass** | `2026_12_16-Type_Questions_Form_desktop.png` | q_company:INPUT:true q_topic:SELECT:false q_agenda:TEXTAREA:false \| missing required refused=true |
| Limits: minimum notice 2 days, bookable 7 days ahead, 1 per day | read the bookable days; booked one, re-read that day | **pass** | — | days=2026-12-22,2026-12-23 \| after 1 booking on 2026-12-22: 16 -> 0 slots \| note: the cap counts ALL of the host's bookings that day, not only this type (21 Dec was closed by a Design review booking); see product questions |
| Edit (title and duration) | renamed Link chat to Video chat, 60 min; read the public page | **pass** | — |  |
| Hide (untick Visible) | unticked, saved; public page and /maya-okafor list | **pass** | — | /loc-phone=404 listed=false |
| Delete | pressed Delete on the edit page; public page | **pass** | `2026_12_16-Types_List_desktop.png` | /loc-office=404 |
| Google Meet location without Google connected | booked a Google Meet type with no calendar connected | **needs keys** | — | Confirmed You're booked Meet chat with Maya Okafor When Wednesday, December 23 at 9:00 AM Europe/London A calendar invit |
| Buffers 30 min before and after, 30 min interval | booked 12:00 on 2026-12-24; expected 11:00–1:00 PM gone and 10:30 AM and 1:30 PM kept | **pass** | — | before: 9:30 AM,10:00 AM,10:30 AM,11:00 AM,11:30 AM,12:00 PM,12:30 PM,1:00 PM,1:30 PM,2:00 PM,2:30 PM,3:00 PM,3:30 PM,4:00 PM \| after: 9:30 AM,10:00 AM,10:30 AM,1:30 PM,2:00 PM,2:30 PM,3:00 PM,3:30 PM,4:00 PM |
| Custom questions help text | read the help under the questions box against the parser | **fail → fixed** | — | help said 'label, type, required?, options' (reads as commas); parser splits on \|. A comma line became one optional text question. Copy fixed in f6ee6ce with a test |

### 5. Working hours

| Function | How tested | Result | Screenshot / file | What we saw |
|---|---|---|---|---|
| Day off (date override with no time) | 2026-12-28 on its own line; read that day on /maya-okafor/intro | **pass** | `2026_12_16-Hours_Schedule_Edit_desktop.png` | 16 -> 0 slots |
| Date override with hours | 2026-12-29 10:00-12:00 | **pass** | — | 16 slots -> 10:00 AM,10:30 AM,11:00 AM,11:30 AM |
| Turn a weekday on (Saturday 10:00–14:00) | ticked Saturday, set the range; read Sat 2 Jan 2027 | **pass** | — | 10:00 AM,10:30 AM,11:00 AM,11:30 AM,12:00 PM,12:30 PM,1:00 PM,1:30 PM |
| Two ranges in a day (lunch break) | Monday 09:00–12:00 and 13:00–17:00; read Mon 4 Jan 2027 | **pass** | — | ranges=2 9:00 AM,9:30 AM,10:00 AM,10:30 AM,11:00 AM,11:30 AM,1:00 PM,1:30 PM,2:00 PM,2:30 PM,3:00 PM,3:30 PM,4:00 PM,4:30 PM |
| Invalid override refused | entered 2026-02-30, then 14:00-10:00, then "hello" | **fail → fixed** | — | before fix: 2026-02-30 was saved as a day off that matches no day. Fixed in f6ee6ce (parseOverrides + REST use parseLocalDate). Re-checked in the browser: all 3 refused with "Use lines like 2026-12-24 10:00-14:00", stored overrides unchanged |
| Second schedule assigned to one meeting type | created "Evenings" (Mon–Fri 18:00–20:00), picked it on Design review; read Tue 5 Jan 2027 | **pass** | — | assigned: =Default \| sch_TndMo7K6lrGtni2u=Working hours (default) \| sch_-YWv1Lzpae13aDXt=Evenings \| slots 6:00 PM,6:45 PM |

### 7. Public booking as a guest, emails and .ics

| Function | How tested | Result | Screenshot / file | What we saw |
|---|---|---|---|---|
| Book as a guest (desktop) | /maya-okafor/intro: last open day, first time, name and email, Confirm | **pass** | Booking_1_Calendar_desktop.png … Booking_4_Booked_desktop.png | Thursday, December 31 at 9:30 AM |
| Confirmation email + .ics (guest and host) | /dev/inbox (now shows attachments, see fix); decoded invite.ics | **pass** | `2026_12_16-Booking_Confirm_invite.ics` | guest: "Confirmed: Intro call with Maya Okafor — Dec 31, 2026, 9:30 AM (GMT+0)" host: "New booking: Intro call with Sam Guest — Dec 31, 2026, 9:30 AM (GMT+0)" \| METHOD=REQUEST DTSTART=20261231T093000Z SEQUENCE=0 ORGANIZER=mailto:test@example.com host .ics=1 |
| Reschedule as a guest | opened the manage link from the confirmation email, picked the last time, confirmed | **pass** | `2026_12_16-Booking_5_Manage_desktop.png`, `2026_12_16-Booking_6_Reschedule_Confirm_desktop.png`, `2026_12_16-Booking_7_Rescheduled_desktop.png` | booking moved 9:30 AM -> 4:30 PM on 31 Dec (page and both emails agree). Note: after confirming, the guest lands back on the manage page showing the new time, with no "rescheduled" message (product question) |
| Reschedule email + .ics | /dev/inbox newest to the guest and host | **pass** | `2026_12_16-Booking_Reschedule_invite.ics` | guest: "Rescheduled: Intro call — Dec 31, 2026, 4:30 PM (GMT+0)" host: "Rescheduled: Intro call — Dec 31, 2026, 4:30 PM (GMT+0)" \| UID same=true DTSTART 20261231T093000Z -> 20261231T163000Z SEQUENCE=1 METHOD=REQUEST |
| Cancel as a guest | opened the manage link from the reschedule email, Cancel booking | **pass** | `2026_12_16-Booking_8_Cancelled_desktop.png` | Booking cancelled The time has been released and the host has been notified. Scheduling by daybound: |
| Cancellation email + .ics | /dev/inbox newest to the guest and host | **pass** | `2026_12_16-Booking_Cancel_invite.ics` | guest: "Cancelled: Intro call — Dec 31, 2026, 4:30 PM (GMT+0)" host: "Cancelled: Intro call — Dec 31, 2026, 4:30 PM (GMT+0)" \| METHOD=CANCEL UID same=true STATUS=CANCELLED |
| Old manage link after reschedule and cancel | opened the first manage link again | **pass** | — | This link is not valid The link is no longer valid. Links expire, and rescheduling replaces the ones sent before it. The most recent confirm |
| Book as a guest (phone) | /maya-okafor/intro: last open day, first time, name and email, Confirm | **pass** | Booking_1_Calendar_phone.png … Booking_4_Booked_phone.png | Thursday, December 31 at 9:30 AM |
| Booking pages fit the phone | sideways overflow on the booked page | **pass** | — | 0 |

### 8. All-meeting-types page and every embed style

| Function | How tested | Result | Screenshot / file | What we saw |
|---|---|---|---|---|
| Inline embed (desktop) | test page section 1: iframe from embed.js, data-theme=dark, height follows content | **pass** | `2026_12_16-Embed_Inline_desktop.png` | theme=dark days=12 iframeH=880 contentH=880 |
| Pop-up button (desktop) | clicked it on the cross-origin test page; booking page opened in a dialog; Escape closed it | **pass** | `2026_12_16-Embed_Popup_Button_desktop.png` | {"w":1000,"h":760,"vw":1280,"vh":900,"modal":"true"} closed=true |
| Focus returns after closing (desktop) | after Escape on the pop-up button dialog | **pass** | — | active=dbd-b |
| Pop-up text link (desktop) | clicked it on the cross-origin test page; booking page opened in a dialog; Escape closed it | **pass** | `2026_12_16-Embed_Popup_Text_desktop.png` | {"w":1000,"h":760,"vw":1280,"vh":900,"modal":"true"} closed=true |
| Floating badge (desktop) | clicked it on the cross-origin test page; booking page opened in a dialog; Escape closed it | **pass** | `2026_12_16-Embed_Badge_desktop.png` | {"w":1000,"h":760,"vw":1280,"vh":900,"modal":"true"} closed=true |
| Plain iframe, no script (desktop) | test page section 6: <iframe src=...?embed=1&theme=light> | **pass** | `2026_12_16-Embed_Plain_Iframe_desktop.png` | {"theme":"light","days":12} |
| Launcher teaser with look + welcome text (desktop) | clicked the round launcher; panel shows the view=panel teaser | **pass** | `2026_12_16-Embed_Launcher_1_Teaser_desktop.png` | {"url":"?embed=1&tz=Europe%2FLondon&view=panel","welcome":true,"video":true} panel={"w":400,"h":680,"vw":1280,"vh":900} |
| Launcher times step (desktop) | See available times, then picked a day | **pass** | `2026_12_16-Embed_Launcher_2_Times_desktop.png` | slots=16 |
| Launcher booking completes (desktop) | confirm form filled with Sam Guest / guest8 or guest9@example.com and submitted inside the panel; events read from the page log | **pass** | `2026_12_16-Embed_Launcher_3_Confirm_desktop.png`, `2026_12_16-Embed_Launcher_4_Booked_desktop.png` | /maya-okafor/intro/confirm \| events=teaser_viewed,page_viewed,time_selected,booked \| Confirmed You're booked Intro call with Maya Okafor When Friday, December 18 at 9:00 AM Eu |
| /:slug all-meeting-types page in launcher (desktop) | test page with &launcher=/maya-okafor; panel lists the visible types; clicked the first | **pass** | `2026_12_16-Embed_Launcher_Profile_All_Types_desktop.png`, `2026_12_16-Embed_Launcher_Profile_Picked_desktop.png` | lists the 6 visible types (Intro call, Meet chat, Video chat, Design review, Limited, Buffered); hidden "Phone chat" and deleted "Office chat" absent; first opens /maya-okafor/intro in the panel. (The pt2 script expected exactly 2 types.) |
| /:slug page in a pop-up fires profile_viewed (desktop) | Daybound.open({url: base+"/maya-okafor"}) on the test page | **pass** | `2026_12_16-Embed_Popup_Profile_All_Types_desktop.png` | 22:17:50  daybound:profile_viewed  http://localhost:8788/maya-okafor?embed=1&tz=Europe%2FLondon |
| Inline embed (phone) | test page section 1: iframe from embed.js, data-theme=dark, height follows content | **pass** | `2026_12_16-Embed_Inline_phone.png` | theme=dark days=12 iframeH=1079 contentH=1079 |
| Pop-up button (phone) | clicked it on the cross-origin test page; booking page opened in a dialog, full screen on phone; Escape closed it | **pass** | `2026_12_16-Embed_Popup_Button_phone.png` | {"w":393,"h":659,"vw":393,"vh":659,"modal":"true"} closed=true |
| Focus returns after closing (phone) | after Escape on the pop-up button dialog | **pass** | — | active=dbd-b |
| Pop-up text link (phone) | clicked it on the cross-origin test page; booking page opened in a dialog, full screen on phone; Escape closed it | **pass** | `2026_12_16-Embed_Popup_Text_phone.png` | {"w":393,"h":659,"vw":393,"vh":659,"modal":"true"} closed=true |
| Floating badge (phone) | clicked it on the cross-origin test page; booking page opened in a dialog, full screen on phone; Escape closed it | **pass** | `2026_12_16-Embed_Badge_phone.png` | {"w":393,"h":659,"vw":393,"vh":659,"modal":"true"} closed=true |
| Plain iframe, no script (phone) | test page section 6: <iframe src=...?embed=1&theme=light> | **pass** | `2026_12_16-Embed_Plain_Iframe_phone.png` | {"theme":"light","days":12} |
| Launcher teaser with look + welcome text (phone) | clicked the round launcher; panel shows the view=panel teaser, full screen | **pass** | `2026_12_16-Embed_Launcher_1_Teaser_phone.png` | {"url":"?embed=1&tz=Europe%2FLondon&view=panel","welcome":true,"video":true} panel={"w":393,"h":659,"vw":393,"vh":659} |
| Launcher times step (phone) | See available times, then picked a day | **pass** | `2026_12_16-Embed_Launcher_2_Times_phone.png` | slots=8 |
| Launcher booking completes (phone) | confirm form filled with Sam Guest / guest8 or guest9@example.com and submitted inside the panel; events read from the page log | **pass** | `2026_12_16-Embed_Launcher_3_Confirm_phone.png`, `2026_12_16-Embed_Launcher_4_Booked_phone.png` | /maya-okafor/intro/confirm \| events=teaser_viewed,page_viewed,time_selected,booked \| Confirmed You're booked Intro call with Maya Okafor When Saturday, December 19 at 10:00 AM |
| /:slug all-meeting-types page in launcher (phone) | test page with &launcher=/maya-okafor; panel lists the visible types; clicked the first | **pass** | `2026_12_16-Embed_Launcher_Profile_All_Types_phone.png`, `2026_12_16-Embed_Launcher_Profile_Picked_phone.png` | lists the 6 visible types (Intro call, Meet chat, Video chat, Design review, Limited, Buffered); hidden "Phone chat" and deleted "Office chat" absent; first opens /maya-okafor/intro in the panel. (The pt2 script expected exactly 2 types.) |
| /:slug page in a pop-up fires profile_viewed (phone) | Daybound.open({url: base+"/maya-okafor"}) on the test page | **pass** | `2026_12_16-Embed_Popup_Profile_All_Types_phone.png` | 22:18:04  daybound:profile_viewed  http://localhost:8788/maya-okafor?embed=1&tz=Europe%2FLondon |

### 8. Dashboard embed pages

| Function | How tested | Result | Screenshot / file | What we saw |
|---|---|---|---|---|
| Dashboard embed page, one event type: preview updates (desktop) | opened /dashboard/event-types/:id/embed, picked the Launcher style; code and preview iframe both changed, launcher shown in the preview | **pass** | `2026_12_16-Embed_Dashboard_Embed_Event_Type_desktop.png` | styles=inline,button,text,badge,launcher,iframe src: /dashboard/event-types/evt_wcMwJoliLI7jRQrp/embed/preview? -> /dashboard/event-types/evt_wcMwJoliLI7jRQrp/embed/preview?style=launcher&text=Book+a+meeting&color=%230e7c4c&text_color=auto&position=right&height=700&theme=auto&accent=%230e7c4c&bg=%23fafaf7 |
| Copy code works, one event type (desktop) | clicked Copy code, read the clipboard back | **pass** | — | clipboard==textarea:true button="Copied" code=<script src="http://localhost:8788/embed.js" data-url="http://localhost:8788/maya-okafor/intro" data-style="launcher" data-text="Book a meet |
| Dashboard embed page, all meeting types: preview updates (desktop) | opened /dashboard/embed, picked the Launcher style; code and preview iframe both changed, launcher shown in the preview | **pass** | `2026_12_16-Embed_Dashboard_Embed_All_Types_desktop.png` | styles=inline,button,text,badge,launcher,iframe src: /dashboard/embed/preview? -> /dashboard/embed/preview?style=launcher&text=Book+a+meeting&color=%230e7c4c&text_color=auto&position=right&height=700&theme=auto&accent=%230e7c4c&bg=%23fafaf7 |
| Copy code works, all meeting types (desktop) | clicked Copy code, read the clipboard back | **pass** | — | clipboard==textarea:true button="Copied" code=<script src="http://localhost:8788/embed.js" data-url="http://localhost:8788/maya-okafor" data-style="launcher" data-text="Book a meeting" d |
| Dashboard embed page, one event type: preview updates (phone) | opened /dashboard/event-types/:id/embed, picked the Launcher style; code and preview iframe both changed, launcher shown in the preview | **pass** | `2026_12_16-Embed_Dashboard_Embed_Event_Type_phone.png` | styles=inline,button,text,badge,launcher,iframe src: /dashboard/event-types/evt_wcMwJoliLI7jRQrp/embed/preview? -> /dashboard/event-types/evt_wcMwJoliLI7jRQrp/embed/preview?style=launcher&text=Book+a+meeting&color=%230e7c4c&text_color=auto&position=right&height=700&theme=auto&accent=%230e7c4c&bg=%23fafaf7 |
| Copy code works, one event type (phone) | clicked Copy code, read the clipboard back | **pass** | — | clipboard==textarea:true button="Copied" code=<script src="http://localhost:8788/embed.js" data-url="http://localhost:8788/maya-okafor/intro" data-style="launcher" data-text="Book a meet |
| Dashboard embed page, all meeting types: preview updates (phone) | opened /dashboard/embed, picked the Launcher style; code and preview iframe both changed, launcher shown in the preview | **pass** | `2026_12_16-Embed_Dashboard_Embed_All_Types_phone.png` | styles=inline,button,text,badge,launcher,iframe src: /dashboard/embed/preview? -> /dashboard/embed/preview?style=launcher&text=Book+a+meeting&color=%230e7c4c&text_color=auto&position=right&height=700&theme=auto&accent=%230e7c4c&bg=%23fafaf7 |
| Copy code works, all meeting types (phone) | clicked Copy code, read the clipboard back | **pass** | — | clipboard==textarea:true button="Copied" code=<script src="http://localhost:8788/embed.js" data-url="http://localhost:8788/maya-okafor" data-style="launcher" data-text="Book a meeting" d |

### 9. Teams

| Function | How tested | Result | Screenshot / file | What we saw |
|---|---|---|---|---|
| Create a team | Teams → name "Okafor Studio Team", slug okafor-team | **pass** | — | /dashboard/teams/team_oo6I-f-az-WG1KtP |
| Invite by email | invited teammate@example.com; read /dev/inbox | **pass** | `2026_12_16-Teams_Invited_desktop.png` | page:  Invitation sent to teammate@example. \| email: "Maya Okafor invited you to Okafor Studio Team on Daybound" links: http://localhost:8788/dashboard/invite?token=VfLZrMYdOXidwhzY0KvZ_Em9PjReyaOMyrLPrIgcaBM |
| Accept the invite (new account) | opened the invite link, signed up by email link, accepted | **pass** | `2026_12_16-Teams_Invite_Landing_desktop.png`, `2026_12_16-Teams_Invite_Signed_In_desktop.png` | landing: daybound: You have a team invitation Sign in with the email address this invitation was sent to — or \| after: Skip to content daybound Dashboard menu Workspace Overview Bookings Availability Polls Insights Manage Calendars Teams API keys Settings T teammate Signed in as teammate@example.com Sign out Email is  |
| Teammate shows as a member | Teams page as Maya | **pass** | — |  |
| Create round-robin and collective team types | New event type, owner = team | **pass** | — | team-intro:true:hostInputs=0 \| team-review:true:hostInputs=0 |
| Round-robin booking | booked Team intro twice as different guests; read who hosts each | **pass** | `2026_12_16-Teams_RoundRobin_Page_desktop.png`, `2026_12_16-Teams_RoundRobin_Booked_desktop.png` | Teammate Test @ Wednesday, December 30 at 9:00 AM \| Maya Okafor @ Wednesday, December 30 at 10:00 AM (alternated) \| first try hit "Too many bookings": the abuse limit is 10 bookings per IP per hour (router.ts:610) and every local test booking shares one IP; rerun with a test cf-connecting-ip header |
| Collective booking | booked Team review; read the hosts on the booked page | **pass** | `2026_12_16-Teams_Collective_Booked_desktop.png` | Confirmed You're booked Team review with Maya Okafor and Teammate Test When Tuesday, December 29 at 10:00 AM Europe/London A calendar invitation is on its way to your inbox. Reschedule or cancel Sched \| first try hit "Too many bookings": the abuse limit is 10 bookings per IP per hour (router.ts:610) and every local test booking shares one IP; rerun with a test cf-connecting-ip header |
| Team bookings in the teammate's dashboard | signed in as teammate@example.com, Bookings | **pass** | `2026_12_16-Teams_Teammate_Bookings_desktop.png` | Team review with Maya Okafor Confirmed Dec 30 9:00 AM Wednesday Sam Guest Team intro Confir \| first try hit "Too many bookings": the abuse limit is 10 bookings per IP per hour (router.ts:610) and every local test booking shares one IP; rerun with a test cf-connecting-ip header |

### 10. Bookings list, data export, account delete

| Function | How tested | Result | Screenshot / file | What we saw |
|---|---|---|---|---|
| Bookings list, Upcoming / Past / Cancelled (desktop) | Dashboard → Bookings, each tab | **pass** | `2026_12_16-Bookings_List_desktop.png`, `2026_12_16-Bookings_Cancelled_desktop.png` | upcoming rows=12 tabs Past:true Cancelled:true overflow=0 |
| Bookings list, Upcoming / Past / Cancelled (phone) | Dashboard → Bookings, each tab | **pass** | `2026_12_16-Bookings_List_phone.png` | upcoming rows=12 tabs Past:true Cancelled:true overflow=0 |
| Data export (download my data) | Settings → Account → Download my data -> /dashboard/settings/export | **pass** | `2026_12_16-Account_Export.json` | file daybound-maya-okafor-2026-12-16.json keys: format,exportedAt,profile,schedules,eventTypes,bookings,teams,calendarConnections,apiKeys,webhooks,notificationChannels,teamInvitations,polls \| bookings=14 \| secret-looking fields: false |
| CSV export of bookings | searched the dashboard and src for CSV | **product question** | — | no CSV export exists; the only export is the full JSON file above (product question) |
| Delete account refuses a wrong confirmation | throwaway2@example.com typed wrong@example.com | **pass** | `2026_12_16-Account_Delete_Wrong_Confirm_desktop.png` | red error under the field: "Type throwaway2@example.com exactly to confirm. Nothing was deleted."; still signed in (/dashboard 200) |
| Delete account (throwaway account with an upcoming booking) | throwaway@example.com: profile, Quick chat type, guest booking, then Settings → Account → typed the email → delete | **pass** | `2026_12_16-Account_Delete_Confirm_desktop.png`, `2026_12_16-Account_Deleted_desktop.png` | after: Your account was deleted Your Daybound account and its data are gone. Thank you for using Daybound. Back to the home pag \| guest email: "Cancelled: Quick chat — Dec 31, 2026, 9:00 AM (GMT+0)" \| /throwaway/quick=404 \| /dashboard -> http://localhost:8788/login |

### 11. API keys, REST, MCP, OAuth

| Function | How tested | Result | Screenshot / file | What we saw |
|---|---|---|---|---|
| Create an API key | API keys → name, default scopes → Create | **pass** | `2026_12_16-ApiKeys_Create_desktop.png`, `2026_12_16-ApiKeys_Created_desktop.png` | key shown once, prefix pk_; fields: name:text: scopes:checkbox:read:checked scopes:checkbox:write:checked |
| REST refuses a missing or wrong key | curl GET /api/v1/event-types with no key, then a made-up key | **pass** | `2026_12_16-Api_Curl_Log.txt` | no key=401, wrong key=401 |
| REST list event types | curl GET /api/v1/event-types | **pass** | `2026_12_16-Api_Curl_Log.txt` | 200, 9 types: intro, loc-meet, loc-link, loc-phone, design-review, limited, buffered, team-intro, team-review |
| REST read availability | curl GET /api/v1/availability | **pass** | `2026_12_16-Api_Curl_Log.txt` | 200 tz=Europe/London overrides=2 |
| REST refuses an override on a day that does not exist | curl PUT /api/v1/availability with overrides date 2026-02-30 (nothing saved) | **pass** | `2026_12_16-Api_Curl_Log.txt` | 400 {"type": "urn:punctual:problem:invalid-request", "title": "Invalid request", "status": 400, "detail": "The request body did not validate.", "errors": [{"field": "overrides.0.date", "message": "not a r |
| REST list open slots | curl GET /api/v1/slots for intro, 4-5 Jan 2027 | **pass** | `2026_12_16-Api_Curl_Log.txt` | 200, 30 slots, first {"start": {"iso": "2027-01-04T09:00:00.000Z", "epochMs": 1799053200000}, "end": {"iso": "2027-01-04T09:30:00.000Z", "epochMs": 1799055000000}, "localDate": "2027-01-04", "localTime": "09:00 AM", "eligibleHostIds": ["usr_DE8ftRrziTZEGq-k"]} |
| REST create a booking | curl POST /api/v1/bookings (guest20@example.com, first slot) | **pass** | `2026_12_16-Api_Curl_Log.txt` | 201 id=69b1f93f-936b-4e2e-877d-51c9e9fa40ca status=confirmed |
| REST list bookings | curl GET /api/v1/bookings | **pass** | `2026_12_16-Api_Curl_Log.txt` | 200, 13 bookings, new one listed=True |
| REST reschedule a booking | curl POST /api/v1/bookings/:id/reschedule to the third slot | **pass** | `2026_12_16-Api_Curl_Log.txt` | 201 Created: a new booking at 10:00 replaces the old one (the API models a reschedule as a new booking); 201 new id=6fa89929-4067-4085-b714-976ea17c9295 start={'iso': '2027-01-04T10:00:00.000Z', 'epochMs': 1799056800000} |
| REST cancel a booking | curl POST /api/v1/bookings/:id/cancel | **pass** | `2026_12_16-Api_Curl_Log.txt` | 200 status=cancelled |
| REST create and delete an event type | curl POST /api/v1/event-types then DELETE it | **pass** | `2026_12_16-Api_Curl_Log.txt` | create=201 delete=204 |
| MCP initialize + tools/list (API key) | curl POST /mcp initialize, then tools/list | **pass** | `2026_12_16-Mcp_Curl_Log.txt` | initialize 200 server={"name": "daybound", "title": "Daybound scheduling", "version": "0.1.0"}; tools/list 200: 18 tools: list_event_types, get_available_slots, create_booking, reschedule_booking, cancel_booking, list_bookings, get_booking, get_event_type, create_event_type, update_event_type, list_schedules, update_schedule, set_date_override, remove_date_override, get_booking_look, update_booking_look, get_profi… |
| MCP read call: list_event_types (API key) | curl tools/call list_event_types | **pass** | `2026_12_16-Mcp_Curl_Log.txt` | 200 {"content": [{"type": "text", "text": "{\n  \"host\": {\n    \"name\": \"Maya Okafor\",\n    \"timezone\": \"Europe/London\"\n  },\n  \"eventTypes\": [\n    {\n      \"id\": \"evt_wcMwJoliLI7jRQrp\",\ |
| MCP write call: set_date_override (API key) | curl tools/call set_date_override 2027-01-15 as a day off (and 2027-02-30, which must be refused) | **pass** | `2026_12_16-Mcp_Curl_Log.txt` | 200 {"content": [{"type": "text", "text": "{\n  \"updated\": true,\n  \"schedule\": {\n    \"scheduleId\": \"sch_TndMo7K6lrGtni2u\",\n    \"name\": \"Working hours\",\n    \"isDefault\": true,\n    \"time \| 2027-02-30 refused=True |
| Revoke an API key; it stops working | API keys → Revoke (browser confirm, and the no-script confirm page) for both QA keys; then the same key on REST and MCP | **pass** | `2026_12_16-ApiKeys_Revoke_Confirm_desktop.png`, `2026_12_16-ApiKeys_Revoked_desktop.png` | after revoke: REST GET /api/v1/event-types=401, MCP tools/list=401 |
| Register a client (dynamic registration) | curl POST /oauth/register | **pass** | `2026_12_16-OAuth_Curl_Log.txt` | HTTP 201 client_id=dbc_TscxpZCi7Q0SEkU52VAhwQ |
| Consent screen | opened /oauth/authorize (PKCE S256, scope read write) signed in as Maya | **pass** | `2026_12_16-OAuth_Consent_desktop.png`, `2026_12_16-OAuth_Consent_phone.png` | Connect QA Test Agent to Daybound? Signed in as test@example.com. After you choose, you go back to 127.0.0.1:8799. Access Read and change — see your bookings and settings, book, move and cancel meetings, and change meeting types, working hours, your booking page look and profile Read only — see your bookings, meeting types, work \| phone overflow=0 |
| Authorize redirects back with a code | clicked the allow button | **pass** | `2026_12_16-OAuth_Curl_Log.txt` | redirect to http://127.0.0.1:8799/callback with code, state matches=true, iss=http://localhost:8788 |
| Exchange the code for a token | curl POST /oauth/token | **pass** | `2026_12_16-OAuth_Curl_Log.txt` | HTTP 200 token_type=Bearer scope=read write expires_in=3600 refresh=true |
| A used code is refused | curl POST /oauth/token with the same code again | **pass** | `2026_12_16-OAuth_Curl_Log.txt` | HTTP 400 |
| MCP initialize + tools/list (OAuth token) | curl POST /mcp initialize, then tools/list | **pass** | `2026_12_16-Mcp_Curl_Log.txt` | initialize 200 server={"name": "daybound", "title": "Daybound scheduling", "version": "0.1.0"}; tools/list 200: 18 tools: list_event_types, get_available_slots, create_booking, reschedule_booking, cancel_booking, list_bookings, get_booking, get_event_type, create_event_type, update_event_type, list_schedules, update_schedule, set_date_override, remove_date_override, get_booking_look, update_booking_look, get_profi… |
| MCP read call: list_event_types (OAuth token) | curl tools/call list_event_types | **pass** | `2026_12_16-Mcp_Curl_Log.txt` | 200 {"content": [{"type": "text", "text": "{\n  \"host\": {\n    \"name\": \"Maya Okafor\",\n    \"timezone\": \"Europe/London\"\n  },\n  \"eventTypes\": [\n    {\n      \"id\": \"evt_wcMwJoliLI7jRQrp\",\ |
| MCP write call: set_date_override (OAuth token) | curl tools/call set_date_override 2027-01-18 as a day off (and 2027-02-30, which must be refused) | **pass** | `2026_12_16-Mcp_Curl_Log.txt` | 200 {"content": [{"type": "text", "text": "{\n  \"updated\": true,\n  \"schedule\": {\n    \"scheduleId\": \"sch_TndMo7K6lrGtni2u\",\n    \"name\": \"Working hours\",\n    \"isDefault\": true,\n    \"time \| 2027-02-30 refused=True |
| Connected app listed, then Disconnect | Dashboard → API keys → Connected apps → Disconnect | **pass** | `2026_12_16-OAuth_Connected_App_desktop.png`, `2026_12_16-OAuth_Disconnected_desktop.png` | listed before=true, after=false \| confirm: "Disconnect QA Test Agent? It stops working at once." |
| Token stops working after Disconnect | curl /mcp with the old access token, and the refresh token | **pass** | `2026_12_16-OAuth_Curl_Log.txt` | /mcp=401, refresh grant=400 |

### 12. Admin pages

| Function | How tested | Result | Screenshot / file | What we saw |
|---|---|---|---|---|
| Sign-ups Closed | Admin → Closed → Save; then /login as newcomer@example.com and as existing teammate@example.com | **pass** | `2026_12_16-Admin_desktop.png` | saved:  Sign-up policy saved. \| newcomer mailed=false page: "daybound: Check your inbox If that address can sign in, a link is on its way. It works onc" \| existing mailed=true |
| Sign-ups Allowlist | Allowlist "@example.org, invited@example.com"; /login as someone@example.org and stranger@example.net | **pass** | — | someone@example.org mailed=true \| stranger@example.net mailed=false |
| Sign-ups Open (restored) | Admin → Open → Save; /login as opennew@example.com | **pass** | — | mailed=true |
| Company logo upload (uploads on file pick) | Admin → Upload logo (600x200 PNG); team booking page /okafor-team/team-intro | **pass** | `2026_12_16-Admin_Logo_Uploaded_desktop.png` | "Company logo updated."; stored in instance_settings; /okafor-team/team-intro header now shows it (circle, 56px) labelled with the instance brand name "Daybound". (First check looked for "logo" in the img tag and missed it.) |
| Homepage: this instance | Admin → Homepage → this instance, title, intro, 2 booking links → Save; open / signed out | **pass** | `2026_12_16-Admin_Instance_Homepage_desktop.png` | modes landing,index* \| / shows: Okafor Studio Okafor Studio Book a call with the studio. Maya Okafor Design lead, Okafor Studio Buffered 30 min Design review 45 min Walk through your design to |
| Homepage: back to the Daybound landing | Admin → Homepage → first option → Save; open / | **pass** | — | / shows: daybound Embeds How it works Pricing Compare FAQs Log in Try Daybound Scheduling, as personal as you are. Design your bo |
| Make a user admin, then remove it | Admin → user list → teammate: Make admin, then back; teammate opens /dashboard/admin each time | **pass** | — | teammate before: /dashboard/admin -> redirected to /dashboard; after "Make admin": opens /dashboard/admin (Admin in the menu); after "Remove admin": redirected to /dashboard again. (First check compared status codes, which are 200 after the redirect.) |

### Extra: Polls (poll 1, no yes/no ticked)

| Function | How tested | Result | Screenshot / file | What we saw |
|---|---|---|---|---|
| Create a poll | Polls → New poll: Intro call, 11–12 Jan 2027, Show my free times, ticked 3 times → Create | **pass** | `2026_12_16-Poll_New_desktop.png`, `2026_12_16-Poll_Created_desktop.png` | offered times=27 link=http://localhost:8788/p/ngBSUpTwlvvmqCIE \| Polls Insights Manage Calendars Teams API keys Settings Admin Maya Okafor Signed in as test@example.com Sign out Email is not configured — no one is receiving c |
| Guest answers the poll with an email code (desktop) | opened the poll link, ticked 2, name + email, submitted, typed the 6-digit code from /dev/inbox | **pass** | `2026_12_16-Poll_Guest_desktop.png`, `2026_12_16-Poll_Guest_Done_desktop.png` | code email "097727 is your code for Studio kickoff", fields code:text → Maya Okafor · Okafor Studio is finding a time for Studio kickoff 30 min Google Meet Saved, thank you. You will get an invitation when the time is chosen. You can change your answers here until then. T |
| Guest answers the poll with an email code (phone) | opened the poll link, ticked 1, name + email, submitted, typed the 6-digit code from /dev/inbox | **pass** | `2026_12_16-Poll_Guest_phone.png` | code email "031918 is your code for Studio kickoff", fields code:text → Maya Okafor · Okafor Studio is finding a time for Studio kickoff 30 min Google Meet Saved, thank you. You will get an invitation when the time is chosen. You can change your answers here until then. T |
| Host sees the votes | reloaded the poll in the dashboard | **pass** | `2026_12_16-Poll_Results_desktop.png` | Studio kickoff 30 min · Google Meet · 3 times · times in Europe/London Collecting answers 2 of 2 answered Times MONDAY, JANUARY 11 10:30 AM 11:00 AM 0 yes Best 11:00 AM 11:30 AM 0 yes 11:30 AM 12:00 PM 0 yes People Importance is yours alone (this run did not tick yes/maybe/no, so every time shows 0 yes; see the second poll) |
| Host picks a time; voters are booked/emailed | pressed the first pick button | **pass** | `2026_12_16-Poll_Picked_desktop.png` | Studio kickoff 30 min · Google Meet · 3 times · times in Europe/London Booked 2 of 2 answered Booked Monday, January 11, 10:30 AM Open the booking to move or cancel it for everyone. Times MONDAY, JANU \| /dev/inbox: "Confirmed: Studio kickoff with Maya Okafor — Jan 11, 2027, 10:30 AM (GMT+0)" to guest30 and guest31, each with invite.ics; host got "New booking: Studio kickoff with Sam Guest and 1 other" |

### Extra: Polls (poll 2, yes/no answers)

| Function | How tested | Result | Screenshot / file | What we saw |
|---|---|---|---|---|
| Create a poll | Polls → New poll: Intro call, 11–12 Jan 2027, Show my free times, ticked 3 times → Create | **pass** | `2026_12_16-Poll2_New_desktop.png`, `2026_12_16-Poll2_Created_desktop.png` | offered times=29 link=http://localhost:8788/p/dUA7ABRQqivGMnsm \| Polls Insights Manage Calendars Teams API keys Settings Admin Maya Okafor Signed in as test@example.com Sign out Email is not configured — no one is receiving c |
| Guest answers the poll with an email code (desktop) | opened the poll link, ticked 2, name + email, submitted, typed the 6-digit code from /dev/inbox | **pass** | `2026_12_16-Poll2_Guest_desktop.png`, `2026_12_16-Poll_Guest_Done_desktop.png` | code email "071305 is your code for Studio review", fields code:text → Maya Okafor · Okafor Studio is finding a time for Studio review 30 min Google Meet Saved, thank you. You will get an invitation when the time is chosen. You can change your answers here until then. Ti |
| Guest answers the poll with an email code (phone) | opened the poll link, ticked 1, name + email, submitted, typed the 6-digit code from /dev/inbox | **pass** | `2026_12_16-Poll2_Guest_phone.png` | code email "610922 is your code for Studio review", fields code:text → Maya Okafor · Okafor Studio is finding a time for Studio review 30 min Google Meet Saved, thank you. You will get an invitation when the time is chosen. You can change your answers here until then. Ti |
| Host sees the votes | reloaded the poll in the dashboard | **pass** | `2026_12_16-Poll2_Results_desktop.png` | Studio review 30 min · Google Meet · 3 times · times in Europe/London Collecting answers 2 of 2 answered Times WEDNESDAY, JANUARY 13 10:30 AM 11:00 AM 2 yes Best SG AG 11:00 AM 11:30 AM 1 yes SG 11:30 AM 12:00 PM 0 yes People Importance is  |
| Host picks a time; voters are booked/emailed | pressed the first pick button | **pass** | `2026_12_16-Poll2_Picked_desktop.png` | Studio review 30 min · Google Meet · 3 times · times in Europe/London Booked 2 of 2 answered Booked Wednesday, January 13, 10:30 AM Open the booking to move or cancel it for everyone. Times WEDNESDAY, \| /dev/inbox (a few seconds later, sent through the queue): "Confirmed: Studio review with Maya Okafor — Jan 13, 2027, 10:30 AM (GMT+0)" to guest34 and guest35; host: "New booking: Studio review with Sam Guest and 1… |

### 13. Needs Google / Microsoft keys

| Function | How tested | Result | Screenshot / file | What we saw |
|---|---|---|---|---|
| Connect Google / Microsoft calendar | Dashboard → Calendars without provider keys | **needs keys** | `2026_12_16-Calendars_No_Keys_desktop.png` | no connect buttons shown; page says: "This deployment has no Google or Microsoft credentials yet…"; bookings still work. Buttons found: none |
| Provider start links fail gracefully | opened /auth/{google,microsoft}/start?purpose={calendar,identity} directly | **needs keys** | `2026_12_16-Google_Start_No_Keys_desktop.png` | google/calendar=400 "Google is not configured on this deployment." \| microsoft/calendar=400 "Microsoft is not configured on this deployment." \| google/identity=400 "Google is not configured on this deployment." \| microsoft/identity=400 "Microsoft is not configured on this deployment." |
