Source: 4 read-only code reviews by Claude agents (sec-auth, sec-authz, sec-public, sec-infra) of `main` at 1413b0c, 16.12.2026, claude_brain session d0df318f-936f-4d2a-a830-bbd0730ed0ca. Fixes by agents fix-auth, fix-platform, build-invites and Claude, merged into branch `feat/pt1-Daybound_Booking_App`.
Part: [pt1 Daybound Booking App](../../2026_12_16-PROGRESS-pt1-Daybound_Booking_App.md)

# Security review — 16.12.2026

Scope: the whole engine (Punctual, ~30,000 lines in `src/`) plus Daybound's own additions, read as one shared install where strangers sign up. Code reading only; every fix below has a test, and the fixing agents checked their new tests fail on the old code.

## Findings and status

| # | Severity | Finding | Status | Where fixed |
|---|---|---|---|---|
| 1 | Critical | Any team admin could add any user to their team without consent, then rewrite that person's schedules, read their free/busy and book onto their calendar; the person could not leave | ✅ Fixed: invite + accept replaces direct add; "Leave team" added. A required-host flag no longer blocks leaving: the member's host rows go with them and bookings they already host stay theirs | build-invites e897d80, 14e144b |
| 2 | High (only with Microsoft sign-in) | Microsoft `email` claim trusted → sign in as anyone via own Entra tenant | ✅ Fixed: requires `xms_edov === true` | fix-auth 60c5441 |
| 3 | High (Daybound code) | `/dev/inbox` (sign-in links) could go live on a deploy with no BASE_URL and no email provider (`BASE_URL` falls back to localhost) | ✅ Fixed: needs `LOCAL_INBOX=1` + local request host; emails not kept otherwise | a22f1c1 |
| 4 | Medium | Public booking form accepted a `hold` id → anyone with a poll link could book a held time and wipe the poll's hold | ✅ Fixed: public form ignores holds | f6a8bcd |
| 5 | Medium | First account to sign up becomes instance admin | ✅ Fixed: `ADMIN_EMAIL` setting | fix-auth 60c5441 |
| 6 | Medium | Sign-in email: raw User-Agent text in body; `+tag` and IPv6 bypass limits; lockout by email limit | ✅ Fixed (see note A) | fix-auth, fix-platform |
| 7 | Medium | Booking emails to any address (public form and API at 600/min) | ✅ Fixed: 3/hour per guest email, 30/hour per event type, 60/hour per user via API and MCP | fix-platform |
| 8 | Medium | Unlimited webhooks per user → one booking fans out to N×6 requests | ✅ Fixed: max 10 per user; redirects not followed | fix-platform |
| 9 | Medium | Public dev keys not blocked in production; key length unchecked | ✅ Fixed: refuses to start with dev keys off localhost; keys must be 32 bytes | fix-auth |
| 10 | Medium | Privacy page promises account delete and export; neither exists | ✅ Built (Behrad: "build delete and export in v1") | build-account-data c584663, 977c39a |
| 11 | Medium | Account enumeration via "No user with that email" | ✅ Fixed: same answer and email either way | build-invites |
| 12 | Low | Magic link consumed on GET (link scanners, login CSRF) | ✅ Fixed: GET asks "Sign in as …?", POST signs in, same-browser cookie | fix-auth |
| 13 | Low | No PKCE on Google/Microsoft OAuth | ✅ Fixed: S256 | fix-auth |
| 14 | Low | Session cookie without `__Host-` prefix | ✅ Fixed: `__Host-daybound_session` on https | fix-auth |
| 15 | Low | No "sign out everywhere" | ✅ Fixed: Settings button | fix-auth |
| 16 | Low | No security headers | ✅ Fixed: nosniff, referrer policy, HSTS on https, no framing except booking pages and embed; no-store + no-referrer on guest manage page | fix-platform |
| 17 | Low | Every team member saw per-slot host eligibility via API | ✅ Fixed: managers only | fix-platform |
| 18 | Low | Team admin could move a team event type to their personal account | ✅ Fixed: refused | fix-platform |
| 19 | Low | Failed API auth unlimited (random key prefixes) | ✅ Fixed: 30 failures / 10 min per network | fix-platform |
| 20 | Low | Upload size checked after reading the whole body | ✅ Fixed: >6 MB refused before parsing (see note B) | fix-platform |
| 21 | Low | Conference link used as href without scheme check | ✅ Fixed: http(s) only | f6a8bcd |
| 22 | Low | Packages with advisories: zod (high), hono, satori | ⚠️ zod 4.6.7 + hono 4.13.27 done; satori kept at 0.29.0 (see note C) | fix-platform |
| 23 | Low | `.gitignore` missed `.dev.vars.*` variants | ✅ Fixed | fix-platform |
| 24 | Low | Rate limiter fails open if its Durable Object errors | Kept by choice: availability over strictness | — |
| 25 | Info | Webhook signing secret stored unencrypted; full email text in Workers logs when no email provider | Open, low risk | — |

## Notes

- **A.** One network can still lock one chosen address out of email sign-in for an hour with 5 requests (Google/Microsoft sign-in unaffected); it can no longer lock out many.
- **B.** A chunked upload with no Content-Length skips the early 6 MB check and is stopped by the 5 MB check after parsing.
- **C.** satori 0.33.5 does not load under Cloudflare's runtime (share images fall back to default); 0.66.1 loads but drops the time label from share images. Remaining advisory (SVG escaping) affects only the PNG share image.
- No script Content-Security-Policy: pages use inline scripts; needs its own pass.
- Checked and sound (summary): SQL (no user input concatenated, 19 sites), every `/dashboard/:id` ownership check, API/MCP key hashing and scopes, CSRF on all 48 signed-in POSTs, XSS escaping on every page builder, email header and ICS injection, guest manage tokens, poll codes, encryption (AES-GCM, fresh IV, row-bound), uploads (type by magic bytes, pixel cap, hashed names), no secrets in git history, telemetry off by default.
