---
belongs_to: dev-docs/2026_12_16-READY4QA-pt2-DBA_Looks_And_Embeds.md
plan_file: ~/.claude/plans/daybound-pt2-embeds-review.md
series: daybound-booking-app
date_created: 2026-12-16
status: CONSENSUS
rounds: 3
---

# Codex build review — pt2 embeds half

Behrad, 16.12.2026: "build-embeds done, check the work through codex. same way" (same way = the pt1 dual-plan build review: Codex owns PASS/FAIL, every verdict verbatim, Claude fixes or rebuts until PASS).

Code: branch feat/pt2-DBA_Looks_And_Embeds-Embeds, commits f27a75b + 9227423 on a8e0b38.

## Round 0 — Claude research

- Re-ran on 9227423: `npm run typecheck` exit 0; `npm test` 74 files / 1221 passed.
- Builder's report summarised in the plan file, including its own "not verified" list.
- Codex research and verdict are combined into Round 1 (a build review: the code already exists).

Note: builder added commit eb82d94 (one CSS class pu-status → pu-help on the embed page) at 20:04, after Round 1 launched.

## Round 1 — Codex (verbatim, reviewed HEAD incl. eb82d94)

```
=== CODEX VERDICT — ROUND 1 ===
VERDICT: FAIL
OPEN ISSUES:
  1. [SEV major] An agreed embed option was dropped without a recorded owner decision.
     EVIDENCE: dev-docs/2026_12_16-SCOPE-pt2-DBA_Looks_And_Embeds.md:82 requests every embed way. Research at dev-docs/evidence/pt2-DBA_Looks_And_Embeds/2026_12_16-Embed_Options_Calendly_TimeTuna.md:11 identifies Calendly’s all-meeting-types option; :67 explicitly skips it. src/http/dashboard-routes.ts:828 generates only single-meeting links.
     STATUS: open
     CLOSES WHEN: Behrad explicitly accepts this exclusion, or the missing option is built and verified.
TEXT NOTES: src/http/pages/embed-panel.ts:18 promises booking “takes under a minute” without supporting evidence; wording only.
CHAIN CHECK: 244 tests passed across 12 files. No proven XSS, message-spoofing, session or framing defect found. Embeds use the normal booking path. Real dashboard-browser use, actual phone viewport behaviour, live email delivery and integration with the looks branch remain unverified. Wrangler log writes were denied; tests completed successfully.
=== END VERDICT ===
```

### Claude check of issue 1

- Confirmed: src/http/router.ts has only `/:userSlug/:eventSlug` (+ /confirm) public booking routes; no per-host page listing all meeting types. Research file row "Landing page (all event types) | Skipped".
- This is a product decision (scope), so it goes to Behrad: build the page, or accept the exclusion.

=== CLAUDE RESPONSE — ROUND 1 ===
Issue 1: FIX. Behrad decided "build it" (16.12.2026). build-embeds commit 346691c adds the per-host and per-team "all meeting types" page at `/:slug` (only active=1 types the user or team owns; unknown or empty slug → normal 404), every embed style can target it, dashboard "Embed all on your website" at /dashboard/embed; research row now "Built".
Text note: FIX. Teaser line changed to "See the open times and pick one that suits you."
SCOPE CHANGE FOR ROUND 2: the looks half is now finished too (ce56279, 1532eae, 4d410f1; Behrad approved the looks: "good. with the looks."). Claude merged looks + embeds into feat/pt2-DBA_Looks_And_Embeds at d486583, resolving conflicts in router.ts, booking.ts, security-headers.ts, lessons.md, and set welcome text on the launcher teaser and the meeting-types page. Round 2 reviews the whole merged pt2.
PROOF on d486583: typecheck exit 0; npm test 77 files / 1322 passed; cli 43 passed + build.
=== END RESPONSE ===

## Round 2 — Codex (verbatim, reviewed d486583)

```
=== CODEX VERDICT — ROUND 2 ===
VERDICT: FAIL
OPEN ISSUES:
  1. [SEV major] An agreed embed option was dropped without a recorded owner decision.
     EVIDENCE: src/http/pages/profile.ts:32 filters by owner and active status; src/http/dashboard-routes.ts:927 provides all-meeting-types embeds. Relevant tests pass.
     STATUS: resolved-by-fix
     CLOSES WHEN: Closed by 346691c, preserved in d486583.

  2. [SEV major] Logo, font and welcome-text controls were built while their scope decision remained open.
     EVIDENCE: Main dev-docs/2026_12_16-READY4QA-pt2-DBA_Looks_And_Embeds.md:90 explicitly says Behrad has not confirmed them; src/http/look-routes.ts:208 and :225 implement them.
     STATUS: open
     CLOSES WHEN: Behrad confirms these additions, or they are removed from this build.

  3. [SEV major] Required browser proof is missing.
     EVIDENCE: Main dev-docs/2026_12_16-READY4QA-pt2-DBA_Looks_And_Embeds.md:67 requires desktop and phone embed checks. /Users/abm/.claude/plans/daybound-pt2-embeds-review.md:35 confirms real video playback, picker interaction, dashboard embeds and a real phone viewport remain unverified.
     STATUS: open
     CLOSES WHEN: Recorded browser checks prove video playback, picker updates and every embed style work on desktop and phone after the merge.

TEXT NOTES: Previous teaser wording fixed; no new text findings.

CHAIN CHECK: 195 tests passed across 10 files. Reviewed ownership, injection, migration, Range responses, shared-file cleanup, deletion/export and merge behaviour; no proven security or data-loss defect found. NOTE: logo uploads without Content-Length lack a streaming body cap (src/http/look-routes.ts:226); no real failure verified. Browser proof remains outstanding.
=== END VERDICT ===
```

Behrad, 16.12.2026, on round 2 issue 2: "yes part 2" — own logo, font choice and welcome text confirmed in pt2. Recorded in the pt2 doc Decisions.

=== CLAUDE RESPONSE — ROUND 2 ===
Issue 1: resolved-by-fix per Codex round 2; no change.
Issue 2: Behrad decided 16.12.2026: "yes part 2" — own logo, font choice and welcome text are in pt2. Recorded in the pt2 doc Decisions (line 90).
Issue 3: FIX. build-embeds commit 5dac5cb on the merged branch: browser proof with Playwright 1.66 driving installed Chrome; phone = iPhone 15 device profile (393x659, touch, mobile user agent). Evidence: dev-docs/evidence/pt2-DBA_Looks_And_Embeds/2026_12_16-Browser_Proof.md + 2026_12_16-Browser_*.png screenshots. Covers video playing on the booking page and in the cross-origin launcher (desktop + phone), reduced motion = no video and 0 video requests, look picker preview vs saved page (3 looks), every embed style desktop + phone, /:slug in launcher and popup, both dashboard embed pages incl. Copy code. Not covered: real Safari/WebKit; team versions of the look picker and /dashboard/embed (test host on no team).
Chain-check note (logo upload without Content-Length): FIX in 5dac5cb — capUndeclaredBody in src/http/look-routes.ts now caps all 6 image upload routes and the video route; 2 new tests in test/workers/looks.test.ts (the 64 MB no-length test fails on the old code).
PROOF on 5dac5cb (builder-reported): typecheck clean; npm test 1324/1324 in 77 files; cli 43/43 + build.
=== END RESPONSE ===

## Round 3 — Codex (verbatim, reviewed 5dac5cb)

```
=== CODEX VERDICT — ROUND 3 ===
VERDICT: PASS
OPEN ISSUES:
  1. [SEV major] An agreed embed option was dropped without a recorded owner decision.
     EVIDENCE: src/http/pages/profile.ts:31; src/http/dashboard-routes.ts:919; embed tests pass.
     STATUS: resolved-by-fix
     CLOSES WHEN: Closed by 346691c; preserved in 5dac5cb.

  2. [SEV major] Logo, font and welcome-text controls were built while their scope decision remained open.
     EVIDENCE: Main scope doc:91 and transcript:78 record Behrad’s “yes part 2”.
     STATUS: resolved-by-rebuttal
     CLOSES WHEN: Closed by the recorded owner decision.

  3. [SEV major] Required browser proof is missing.
     EVIDENCE: dev-docs/evidence/pt2-DBA_Looks_And_Embeds/2026_12_16-Browser_Proof.md:14–61 records picker interaction, video playback, every embed style and dashboard checks on desktop and phone-sized Chrome; 11 screenshots inspected.
     STATUS: resolved-by-fix
     CLOSES WHEN: Closed by the recorded browser checks and supporting screenshots.

TEXT NOTES: None.

CHAIN CHECK: 416 tests passed across 16 files, including all 42 looks tests; typecheck passed. Upload cap verified; no proven regression found. Working tree clean. Screenshot caveat: the Midnight pair shows different backgrounds, so it does not prove the claimed background equality. Safari, physical phones, team browser flows and live email delivery remain unverified.
=== END VERDICT ===
```
