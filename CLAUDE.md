# Daybound

Booking app (Calendly replacement) for one-person businesses and small teams, built on the open source project Punctual (MIT, `upstream` remote = https://github.com/CCCrafts/punctual). Keep Punctual's copyright line in `LICENSE`.

## Docs
Scope, progress and handoffs live in `dev-docs/`, following the `project-docs-structure` skill (`YYYY_MM_DD-STATUS-ptN-Name.md`). Supporting files per part go in `dev-docs/evidence/ptN-Name/`. Read `dev-docs/lessons.md` before working here. Feature worktrees go in `/Users/abm/CascadeProjects/daybound.co-worktrees/ptN-Name`.

## Run
- `npm run dev` → http://localhost:8787. Emails are not sent locally: read them, including the sign-in link, at http://localhost:8787/dev/inbox.
- `npm run migrate:local` sets up the local database; `npm run typecheck` and `npm test` must pass before a commit, and in `cli/` too (`cd cli && npm ci && npm run typecheck && npm test && npm run build`) — GitHub CI runs both.

## Where the look lives
`src/http/styles.ts` (tokens `--pu-*`), `src/http/pages/booking.ts` (guest page), `src/http/pages/dashboard.ts`, `src/core/email-templates.ts`, `assets/`.
