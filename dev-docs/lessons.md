# Lessons Learned — Daybound
> Entries dated ≤ 2026-12-16 are compressed one-liners; full narratives in dev-docs/lessons-archive.md.

### 2026-12-31 — A shared Stripe account sends every product's events to every webhook
Daybound's Stripe account also serves other products, so act only on subscriptions tied to a Daybound account (`daybound_user_id` metadata or `billing_accounts`); `alertOutsideEnd` would have emailed support about foreign cancellations.

### 2026-12-31 — Stripe will not add a second German VAT registration by hand while one runs
The dashboard greys out "Domestic" until the current one ends; the API (`POST /v1/tax/registrations`) accepts one with a future `active_from`, so the change has no gap.

### 2026-12-30 — Microsoft's "temporary problem" can hide a real refusal
Entra showed "temporary problem" for the Partner ID step while `setVerifiedPublisher` answered 400; read the reply in the browser's Network tab first. A password change and some hours later it was accepted (pt19).

### 2026-12-28 — Switching a provider changes the privacy policy and DPA too
Email moved to Resend while `legal.ts` still named Cloudflare as sender. When a provider changes, update `/privacy` and `/dpa` in the same commit, and read the provider's own AI and subprocessor page before writing "no AI".

### 2026-12-28 — A renamed Electron app cannot open what the old name encrypted
Moving `~/Library/Application Support/<old>` keeps models and notes, but files sealed with the old "<name> Safe Storage" keychain key (here `companion.json`) stay locked; delete them so the app makes new ones.

### 2026-12-28 — A whole-word rename also breaks sorted lists, hashes and escaped hosts
After the rename script, 4 unit tests failed: a list sorted by the old name, a UUID hashed from the app id, and `yogurt\.so` inside test regexes that the plain rule missed; the `pnpm-lock.yaml` patch hash changed too.

### 2026-12-28 — Rebuild the packaged app after every source fix
A fix in source is not in the app until it is rebuilt: Codex found the old stop-at-once code inside `Yogurt.app/Contents/Resources/app.asar` after `watch.ts` was fixed; check the fix by grepping the extracted `out/main/index.js`. (dev-docs/2026_12_22-READY4QA-pt22-DBA_Note_Taker.md)

### 2026-12-28 — Yogurt's tests run hidden, where nothing starts by itself
Playwright sets `YOGURT_BACKGROUND=1`, and `notReady()` then returns `background`; a test of automatic recording needs `YOGURT_FAKE_AUTO_START=1`, and `__fake__.advance(ms)` only runs 1 watcher tick. (daybound-desktop `app/e2e/daybound.spec.ts`)

### 2026-12-28 — electron-builder's `AppIcon.icon` needs a working Xcode `actool`
On a Mac where `actool --version` fails ("try xcodebuild -runFirstLaunch"), packaging stops; pointing `mac.icon` at `build/icon.icns` in the build config avoids it. (daybound-desktop `app/scripts/daybound-mac.sh`)

### 2026-12-28 — A README's paid feature can have a free local twin in the code
OpenWhispr's README lists its AI connection as paid cloud only, and it was ruled down for that; the code also has a free local access point (`cliBridge.js`). Search the code before rejecting a project over a missing feature (pt22).

### 2026-12-22 — Adobe-trusted certificates do not come as a file
Their key must sit on secure hardware or in the provider's online service, so one cannot be pasted in as a P12 secret like a self-made one. Plan a connection to the provider and count seals: plans are priced per seal (pt21).

### 2026-12-22 — A signer must see everything that ends up in the sealed copy
The signing page first showed only the signer's own fields over the original PDF, while the sealed file held everyone's answers. Show what others filled in, mark their open fields, and store the exact sentence agreed to (pt17, `consentText`).

### 2026-12-22 — Files in R2 need a cleanup list written in the same D1 transaction
Deleting rows first and files after leaves a private file behind forever if the run stops in between. D1 triggers on the owning tables write to `sign_trash`, files are listed there before they are stored, and the 5-minute job deletes what no row uses (pt17).

### 2026-12-22 — PayPal through Stripe is closed to platforms like Daybound
Stripe's PayPal page says it is not available to platforms that enable other businesses to accept payments directly, and has no direct charges. PayPal's own multiparty API returns 401 without partner approval. Check a payment method's Connect limits before promising it (pt16).

### 2026-12-22 — Size a repository by where it runs, not by stars or licence
The 16.12.2026 shortlist ranked signing and note taker projects by stars and licence, but fit came down to runtime: SignuDoc needs Postgres and Node, Vexa about 30 containers, Meetily is a desktop app. Check that against Daybound's Worker and D1 first, then test the riskiest piece in local workerd (pt16: `@libpdf/core` sealing).

### 2026-12-21 — A form that sends saved values back must not hold them to a stricter cap
Onboarding and Personalise send the first meeting's name and description back on every save and checked them against 120/2,000 characters, while REST accepts 200/5,000; a meeting made through the API blocked every save. Check only what the person changed (`welcomeMeeting` compares with the saved meeting, CRLF and LF alike), or use one cap everywhere.

### 2026-12-21 — A dark ready-made look sets color-scheme, not data-theme
The preview's edit outline turned white only for `data-theme=dark` or a dark system, so on Aurora it stayed black on a dark page. Ready-made looks pin `color-scheme: dark` in their tokens (look-render.ts) and never set `data-theme`. Decide light or dark from what is drawn (the body's computed text colour, `darkPage` in look-preview.js), not from one of the ways a page can get dark.

### 2026-12-18 — On touch screens Chrome moves a tap onto a nearby button
The availability editor's × sat next to a range's end handle; under real touch input Chrome moved taps on the handle onto the ×, so dragging the end deleted the range. The × is now hidden on touch screens. Test drag handles with `Input.dispatchTouchEvent` (the headless runner's touch drag step), not only with the mouse.

### 2026-12-18 — booking.css has its own radii; a look token alone does not reach them
Onboarding's "Round" corners set `--pu-radius` to 22px, yet the preview's time slots stayed at 10px: pt11's `assets/daybound/booking.css` hard-codes slot, list and card radii. They now read `--pu-corner`, `--pu-corner-lg` and `--pu-corner-card` (today's values as fallbacks). Check a look change with `getComputedStyle` on a real slot, not only the token's value.

### 2026-12-17 — Push to GitHub before every Cloudflare deploy; never deploy unpushed code
`wrangler deploy` sends local files straight to Cloudflare, so daybound.co ran merged pt9–pt12 code while origin/main was still 84d07ee, 89 commits behind, and the only copy of the live code was on one laptop. Order is local commit → `git push origin` → check HEAD equals origin → migrate → deploy (CLAUDE.md "Deploy").

### 2026-12-17 — Stripe stores a period-end cancel as cancel_at too; undo only the one that was set
Probed in test mode (pt9): `cancel_at_period_end=true` also fills `cancel_at`, and one update with both `cancel_at_period_end` and `cancel_at` is refused ("pass in only one"). So "Keep my plan" sends `cancel_at_period_end=false` when that flag is set, else `cancel_at=` (empty). Probe a Stripe write against a throwaway test subscription before relying on a combination of fields.

### 2026-12-17 — A production-env preview reads .dev.vars.production, not .dev.vars
`npx wrangler dev --env production` loaded only `.dev.vars.production` (pt9 Stripe preview). Put local overrides there, including `BASE_URL=http://localhost:<port>` (or the public-dev-key guard refuses to boot) and `EMAIL_PROVIDER=console`; the sign-in link is then in the dev terminal log, not at /dev/inbox.

### 2026-12-16 — Check section links beneath sticky navigation
The old #appearance scroll margin pushed the Settings tabs under the mobile header. Keep scroll offsets on the shared section selector and check both a direct link and an in-page click at phone width.

### 2026-12-16 — Keep circles independent of stretching dashboard artwork
In the pt5 welcome banner, a stretched SVG turned the sun into an oval on tablets. Draw the sun as a circular CSS radial gradient behind the landscape and fade the sky into the paper at its left edge.

### 2026-12-16 — Constrain responsive previews with a minimum height
Set `width: 100%` alongside `aspect-ratio` on the homepage embed demo. Its 526px minimum height produced a 1052px-wide preview on 768px tablets. Check document width at intermediate breakpoints as well as phone and desktop sizes.

### 2026-12-16 — Clip oversized artwork around focusable controls
Use `overflow: clip` on the homepage `.poster`. With `overflow: hidden`, focusing background swatches scrolled the poster by 46px and exposed its base colour. Check `scrollTop` after switching backgrounds.

### 2026-12-16 — MCP tool argument errors are results, not protocol errors
Bad tool arguments came back as JSON-RPC -32602; the MCP spec (2025-11-25 on) wants a tool result with `isError: true` so the model can fix the call. Every refusal a model could fix is now `isError` naming the field; JSON-RPC errors are only for an unknown tool, bad JSON-RPC, auth and scope (test/workers/api.test.ts, mcp-tools.test.ts).

### 2026-12-16 — Test that every embed option changes the page, not just the URL
`/embed.js` sent `theme=dark` for months while the booking page never read it. Each option the script puts on the iframe URL now has a workers test that checks the rendered page (test/workers/embeds.test.ts).

### 2026-12-16 — A guard that blanks output needs a test that it stays silent on our own content
`renderBookingLook` drops its CSS if it contains `<` or `>`; the looks' art used the `>` child selector, so all 10 looks rendered as an unstyled page while typecheck passed. Assert the output is non-empty for every built-in look, and look at a real render before calling a design done.

### 2026-12-16 — Run the cli/ suite too: root `npm test` skips it
GitHub CI also runs `npm ci && npm run typecheck && npm test && npm run build` in `cli/`; a `wrangler.toml` change (BRAND_NAME) passed 1167 root tests and failed `cli/test/init.test.ts` on GitHub.

### 2026-12-16 — Gate dev-only pages on an explicit opt-in, never on BASE_URL
`src/index.ts` falls back to `BASE_URL=http://localhost:8787` when unset, so a deploy missing it looked "local" and `/dev/inbox` (sign-in links) would have gone live. Require `LOCAL_INBOX=1` plus a loopback request host.

### 2026-12-16 — Never match accounts on Microsoft's email claim; require xms_edov
Through the `/common` endpoint anyone's own Entra tenant can assert any `email`; Microsoft says never use it for authorization. Microsoft sign-in now needs `xms_edov === true` (optional claim on the app registration) or it is refused.

### 2026-12-16 — Keep GLOB/LIKE patterns in D1 CHECK constraints short
D1 accepted a 61-character GLOB in the migration, then refused every write with "LIKE or GLOB pattern too complex" (migration 0020 booking colours).

### 2026-12-16 — Read local sign-in links at /dev/inbox, never ask a designer for the terminal
"Check your inbox" with no email provider sent nothing; Behrad's own-email sign-in looked broken. `/dev/inbox` (console sender + localhost origin only) shows them; keep it 404 on any public origin or anyone can sign in as anyone.

### 2026-12-16 — Local sign-in link is printed in the dev terminal, not emailed
With no RESEND_API_KEY, BREVO_API_KEY or `[[send_email]]` binding, every email (sign-in, confirmations) is logged by `npm run dev`; the sign-in link is `/auth/callback?token=…`, valid once for 15 minutes.

### 2026-12-16 — Booking confirm URL takes start in epoch milliseconds
`/<user>/<event>/confirm?start=` expects epoch ms plus `tz`; an ISO time returns 404. Scripted booking tests must use `start.epochMs` from `/api/v1/slots`.
