# Lessons Learned — Daybound
> Entries dated ≤ 2026-12-16 are compressed one-liners; full narratives in dev-docs/lessons-archive.md.

### 2026-12-16 — Local sign-in link is printed in the dev terminal, not emailed
With no RESEND_API_KEY, BREVO_API_KEY or `[[send_email]]` binding, every email (sign-in, confirmations) is logged by `npm run dev`; the sign-in link is `/auth/callback?token=…`, valid once for 15 minutes.

### 2026-12-16 — Booking confirm URL takes start in epoch milliseconds
`/<user>/<event>/confirm?start=` expects epoch ms plus `tz`; an ISO time returns 404. Scripted booking tests must use `start.epochMs` from `/api/v1/slots`.
