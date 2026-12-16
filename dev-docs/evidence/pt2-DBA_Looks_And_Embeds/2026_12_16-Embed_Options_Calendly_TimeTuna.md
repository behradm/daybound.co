Source: Calendly help centre (calendly.com/help), Calendly developer docs (developer.calendly.com) and timetuna.com, read on 16.12.2026 by a research agent (WebFetch, no sign-in, no forms, no personal data sent).
Part: dev-docs/2026_12_16-SCOPE-pt2-DBA_Looks_And_Embeds.md

# Embed options — Calendly and TimeTuna (16.12.2026)

## Every option found, with its source

| Product | Option | What it does (their words, short) | Source URL |
|---|---|---|---|
| Calendly | Inline embed | "Displays your scheduling page directly within your website." | https://calendly.com/help/embed-options-overview |
| Calendly | Pop-up text | "Opens your scheduling page in a pop-up when a link is clicked." | https://calendly.com/help/embed-options-overview |
| Calendly | Pop-up widget (floating button) | "Adds a floating button to your page that opens a pop-up when selected." Default position bottom-right. | https://calendly.com/help/embed-options-overview , https://calendly.com/help/how-to-customize-your-embed |
| Calendly | Landing page vs single event | Landing page embed "shows all active personal or team event types"; booking page embed shows "just one event type". | https://calendly.com/help/how-to-add-calendly-to-your-website |
| Calendly | Programmatic open | `Calendly.initPopupWidget({url: myLink});`, also from an onclick handler. | https://developer.calendly.com/docs/api-guides/how-to-display-the-scheduling-page-for-users-of-your-app , https://developer.calendly.com/api-docs/overview/embedding/recipes |
| Calendly | Programmatic inline | `Calendly.initInlineWidget` with `url`, `parentElement`, `prefill`, `utm`; `data-auto-load="false"` stops auto-loading. | https://developer.calendly.com/api-docs/overview/embedding |
| Calendly | Programmatic floating button | `Calendly.initBadgeWidget({ url, text, color, textColor, branding: true })` | https://developer.calendly.com/docs/api-guides/how-to-display-the-scheduling-page-for-users-of-your-app |
| Calendly | Button text and colours (paid plans) | `background_color`, `text_color`, `primary_color` (button and link colour), `button_text` (pop-up only). Button label flips black/white for contrast. | https://calendly.com/help/how-to-customize-your-embed |
| Calendly | Widget position | CSS override moves the pop-up widget left or centre. | https://calendly.com/help/how-to-customize-your-embed |
| Calendly | Hide event details | "Hide Event Details" (inline and pop-up): hides photo, name, duration, location, description. URL `?hide_event_type_details=1`, `?hide_landing_page_details=1`. | https://calendly.com/help/how-to-customize-your-embed |
| Calendly | Hide cookie banner | "Hide Cookie Banner" checkbox or `?hide_gdpr_banner=1`. | https://calendly.com/help/how-to-customize-your-embed |
| Calendly | Prefill | `prefill` object: name (or firstName/lastName), email, custom answers a1–a10. Guests: "does not cover guest handling". | https://calendly.com/help/how-to-pre-fill-invitee-information-in-an-embed |
| Calendly | UTM pass-through | `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `salesforce_uuid`; via `data-url`, `utm` object, page-URL helper, or separate embeds. "Keep each UTM value under 255 characters." | https://calendly.com/help/how-to-source-track-your-calendly-embed-with-utm-parameters |
| Calendly | Auto-resize | Inline only: `resize: true` / `data-resize="true"`; one auto-resizing embed per page. | https://calendly.com/help/advanced-calendly-embed-for-developers |
| Calendly | Page events (postMessage) | `calendly.profile_page_viewed`, `calendly.event_type_viewed`, `calendly.date_and_time_selected`, `calendly.event_scheduled`, `calendly.page_height`; shape `{event, payload}`; listener checks `e.origin === "https://calendly.com"`. | https://developer.calendly.com/api-docs/overview/embedding/notifying-the-parent-window |
| Calendly | Plain iframe | For site builders without JavaScript; cannot prefill, track, auto-resize, or hide picture/banner. | https://calendly.com/help/how-to-embed-calendly-with-an-iframe |
| Calendly | Layout and sizing | Width tiers ≥1100px, 650–1100px, <650px; mobile container ≥320px. | https://calendly.com/help/how-to-control-your-embed-layout-and-sizing |
| Calendly | React | `InlineWidget`, `PopupText`, `PopupButton`, `PopupWidget` (url, styles, utm, prefill). | https://calendly.com/help/how-to-embed-calendly-in-a-react-app |
| Calendly | Platform guides | Wix, Unbounce, Squarespace, Shopify, Weebly, Webflow, WordPress, Google Sites, Joomla (paste the embed code; no WordPress plugin). | https://calendly.com/help/embed-options-overview , https://calendly.com/help/how-to-add-calendly-to-a-wordpress-site , https://calendly.com/help/how-to-add-calendly-to-a-wix-site |
| Calendly | In email | "You can't embed your scheduler directly into an email." Link, button or image link only. | https://calendly.com/help/how-to-add-calendly-to-an-email-or-email-template |
| TimeTuna | Iframe embed | "Put your booking page in an iframe on any website with a single line of HTML." `embed=true`; ≥700px tall on desktop, ≥320px wide on mobile. | https://timetuna.com/docs/embed |
| TimeTuna | Embed URL parameters | `embed` (compact layout, no outer padding/navigation), `theme` (`light`/`dark`), `background` (`false` on a coloured site), `translucent` (frosted glass). | https://timetuna.com/docs/embed |
| TimeTuna | Public booking link | "timetuna.com/your-slug", copied from the page editor for signatures or bios. | https://timetuna.com/docs/booking-pages , https://timetuna.com/docs/getting-started |
| TimeTuna | "Embed in your website" (Free plan) | "Drop your booking page into any site with an embed that keeps your design and flow intact." Names no inline/popup/floating format. | https://timetuna.com |
| TimeTuna | Custom domain | Own domain for the booking page. | https://timetuna.com/docs/booking-pages |

## Attempted, not reachable or no information (16.12.2026)

- https://help.calendly.com/hc/en-us/articles/223147027-Embed-options-overview — 301 to calendly.com/help/embed-options-overview (followed, read).
- https://developer.calendly.com/docs/advanced-calendly-embed-for-developers — 404; same content at https://calendly.com/help/advanced-calendly-embed-for-developers.
- https://developer.calendly.com/embed-options — 404.
- `closePopupWidget` — not found on any official Calendly page read. Not confirmed.
- `pageSettings` JS object (`hideEventTypeDetails`, `primaryColor`) — not in official docs read; only URL parameters are documented.
- https://timetuna.com/embed , /help , /faq , /pricing — 404.
- TimeTuna popup, floating button, inline script widget — no official page names them; the only documented method is an iframe.
- TimeTuna "Video and YouTube backgrounds" — seen on the homepage under Custom Branding; not documented as an embed feature.

## What Daybound builds from this

| Option | Daybound | How |
|---|---|---|
| Inline embed + auto-resize | Built (existed, extended) | `data-style="inline"` (default) |
| Pop-up text link | Built | `data-style="text"`, or `data-daybound-open` on any link |
| Pop-up button (in page) | Built | `data-style="button"` (React's `PopupButton` equivalent) |
| Floating pop-up widget, bottom corner | Built | `data-style="badge"`, `data-position="left"` |
| Intercom-style launcher with panel | Built (Daybound only) | `data-style="launcher"`; teaser with the host's look first |
| Plain iframe, no script | Built | dashboard "Plain iframe" style; `?embed=1&theme=` like TimeTuna |
| Programmatic open/close | Built | `Daybound.open({...})`, `Daybound.close()` |
| Button text and colours, position | Built | `data-text`, `data-color`, `data-text-color`, `data-position` |
| Page colours (primary, background) | Built | `data-accent`, `data-background` → `accent=`, `bg=` (hex only) |
| Text colour | Skipped | Daybound picks a readable text colour from the accent itself (booking-look.ts); a free text colour can make text unreadable |
| Theme light/dark | Built | `data-theme` → `theme=` (it was passed before but the page ignored it) |
| Hide event details | Built | `data-hide-details` → `hide_details=1` (time zone picker stays) |
| Hide cookie banner | Skipped | Daybound shows no cookie banner (the booking page sets no cookie) |
| Prefill name, email, answers | Built | `data-name`, `data-email`, `Daybound.open({prefill})` → `name=`, `email=`, `q_<id>=` |
| UTM pass-through | Built | `data-utm-*`, plus the host page's own `utm_*` copied automatically |
| Page events | Built | `window` events `daybound:profile_viewed`, `daybound:teaser_viewed`, `daybound:page_viewed`, `daybound:time_selected`, `daybound:booked` |
| Landing page (all event types) | Built (added 16.12.2026 on Behrad's "build it") | New public page `/:slug` lists a host's or a team's active meeting types; every embed style can target it; in the launcher it is the teaser; dashboard → Event types → "Embed all on your website" |
| `salesforce_uuid` | Skipped | No Salesforce integration in Daybound |
| `translucent` / `background=false` (TimeTuna) | Skipped | Belongs to the looks build (backgrounds); the embed passes the host's look as is |
| React components, platform guides, email | Skipped | Not product code; the one snippet works in any site builder that takes HTML |
