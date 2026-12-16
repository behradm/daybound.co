---
belongs_to: dev-docs/2026_12_16-READY4QA-pt4-DBA_MCP_Settings_And_Bookings.md
plan_file: ~/.claude/plans/daybound-pt4-mcp-review.md
series: daybound-booking-app
date_created: 2026-12-16
status: CONSENSUS
rounds: 3
---

# Codex build review — pt4 MCP Settings and Bookings

## Round 0
Build review of build-mcp's commits 3cb9a81, 5735c96, 8ae610f (see plan file). No separate research pass: the build exists; Codex reviews code against scope.

## Round 1 — Codex (verbatim, reviewed 8ae610f)

```
=== CODEX VERDICT — ROUND 1 ===
VERDICT: PASS
OPEN ISSUES: None meeting your real-case threshold.
TEXT NOTES: None.
CHAIN CHECK: 109 targeted tests passed. Checked team boundaries, read-only enforcement, shared validators, keys-only REST, hashed tokens and additive migration. DCR is supported by both [Claude](https://claude.com/docs/connectors/building/authentication) and [ChatGPT](https://developers.openai.com/apps-sdk/build/auth); missing CIMD is not a failure.

Still unverified: actual Claude/ChatGPT connections, live account deletion with OAuth data, and replicated-D1 revocation. Local key evidence covers 10/18 tools.

NOTES ONLY — no observed harmful case:
- Replay detection forgets older refresh tokens after 2 rotations: src/adapters/d1/oauth.ts:120; src/core/domain/oauth.ts:229. Those tokens remain refused, but replay no longer ends the active connection.
- Immediate Disconnect is unproven with read replicas: OAuth authentication uses an unconstrained read session: src/http/mcp/server.ts:424; src/http/mcp/server.ts:350.
- Reading a booking can hide saved answers after their questions change: src/http/mcp/tools-bookings.ts:250; src/core/domain/booking-service.ts:414. The dashboard retains them: src/http/pages/dashboard.ts:3444.
=== END VERDICT ===
```

=== CLAUDE RESPONSE — ROUND 1 ===
Codex returned PASS with 3 notes. Claude's engineering call: FIX all 3 anyway (truth over passing) — sent to build-mcp: (1) replay of any earlier refresh token ends the grant regardless of rotation count; (2) OAuth token/grant lookups on /mcp read from the primary so Disconnect takes effect at once; (3) get_booking shows every saved answer like the dashboard. A delta Round 2 will confirm the fixes.
=== END RESPONSE ===

## Round 2 — Codex (verbatim, reviewed 1fd78a0)

```
=== CODEX VERDICT — ROUND 2 ===
VERDICT: PASS
OPEN ISSUES: None meeting your real-case threshold.
TEXT NOTES: None.
CHAIN CHECK:
- All 3 fixes verified: older-token replay ends the connection (test/workers/oauth.test.ts:446); OAuth authentication uses primary reads (src/http/mcp/server.ts:358); saved answers remain visible (test/workers/mcp-tools.test.ts:298).
- Relevant Vitest run: 112/112 passed across OAuth, MCP tools, API and account tests. Typecheck passed. No regression found in the diff.
- Editing 0022 is safe in the checked state: `git log --all -- migrations/0022*` shows only 5735c96 and 1fd78a0, contained only on pt4. The local database already has the revised schema.
- Remaining NOTE: revoked `pk_` keys can still be accepted from a stale replica: src/http/api/rest.ts:199; src/core/domain/auth-flows.ts:471. This predates pt4; no live replicated case verified.
- Still unassessed: real Claude/ChatGPT connections, live replicated-D1 behaviour and account deletion with populated OAuth history. Full-suite and CLI claims were not rerun.
=== END VERDICT ===
```

=== CLAUDE RESPONSE — ROUND 2 ===
PASS accepted. Codex's remaining note (revoked pk_ keys readable from a stale replica, pre-existing) — Claude's engineering call: FIX in this part; sent to build-mcp (API-key lookup reads from primary for REST and MCP, with a failing-first test). Will be confirmed in a delta round.
=== END RESPONSE ===

## Round 3 — Codex (verbatim, reviewed 5f655e5)

```
=== CODEX VERDICT — ROUND 3 ===
VERDICT: PASS
OPEN ISSUES: None.
TEXT NOTES: None.
CHAIN CHECK: Remaining note resolved in 5f655e5. REST and MCP check keys and users against the primary; handlers retain their original session (src/http/api/rest.ts:205–210; src/adapters/d1/repositories.ts:80). No regression found. Relevant Vitest: 205/205 across 6 files, including the new test; typecheck passed. Still unassessed: live replicated-D1 behaviour, real Claude/ChatGPT connections, and account deletion with populated OAuth history. Full suite and CLI claims not rerun.
=== END VERDICT ===
```
