# Daybound

Booking app (Calendly replacement) for one-person businesses and small teams, built on the open source project Punctual (MIT, `upstream` remote = https://github.com/CCCrafts/punctual). Keep Punctual's copyright line in `LICENSE`.

## Docs
Scope, progress and handoffs live in `dev-docs/`, following the `project-docs-structure` skill (`YYYY_MM_DD-STATUS-ptN-Name.md`). Supporting files per part go in `dev-docs/evidence/ptN-Name/`. Read `dev-docs/lessons.md` before working here. Feature worktrees go in `/Users/abm/CascadeProjects/daybound.co-worktrees/ptN-Name`.

## Run
- `npm run dev` → http://localhost:8787. Emails are not sent locally: read them, including the sign-in link, at http://localhost:8787/dev/inbox.
- `npm run migrate:local` sets up the local database; `npm run typecheck` and `npm test` must pass before a commit, and in `cli/` too (`cd cli && npm ci && npm run typecheck && npm test && npm run build`) — GitHub CI runs both.

## Deploy — local → GitHub → Cloudflare, never skip GitHub
Behrad's rule (17.12.2026): every Cloudflare deploy (production `--env production` and staging `--env staging`) goes out from a commit that is already pushed to GitHub (`origin`). Order, every time:
1. Commit locally; `npm run typecheck` and `npm test` pass.
2. `git push origin <branch>` — main for production; the feature branch for staging.
3. Check `git status` is clean and `git rev-parse HEAD` equals `git rev-parse origin/<branch>`. If not, stop: do not deploy.
4. Apply remote D1 migrations, then `npx wrangler deploy --env <env>`.
Never deploy from uncommitted or unpushed code. Behrad's "go" for a deploy covers the push; list once what goes out (GitHub commits + live changes). The repo is public: run the secret scan before the push. Our GitHub login cannot push `.github/workflows/` files.

## Where the look lives
`src/http/styles.ts` (tokens `--pu-*`), `src/http/pages/booking.ts` (guest page), `src/http/pages/dashboard.ts`, `src/core/email-templates.ts`, `assets/`.
