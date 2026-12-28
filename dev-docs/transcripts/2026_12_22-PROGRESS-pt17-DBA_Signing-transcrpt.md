---
belongs_to: dev-docs/2026_12_22-PROGRESS-pt17-DBA_Signing.md
plan_file: none (build review; the scope is dev-docs/2026_12_22-SCOPE-pt16-DBA_Signing_And_Note_Taker.md)
series: daybound-booking-app
date_created: 2026-12-22
status: CONSENSUS
rounds: 4
---

# Codex reviews the signing build

=== CODEX VERDICT — ROUND 1 ===
VERDICT: FAIL
OPEN ISSUES:
  1. [SEV major] People sign without seeing other people’s answers
     EVIDENCE: src/http/pages/signing.ts:81 shows only the current signer’s fields. src/http/signing-routes.ts:166 serves the original PDF. src/core/signing/pdf.ts:156 adds everyone’s answers to the sealed copy. Even in ordered signing, earlier answers remain invisible before agreement.
     STATUS: open
     CLOSES WHEN: Evidence shows each signer sees and agrees to the answers included in the finished contract.

  2. [SEV major] Finished-copy emails can be permanently lost
     EVIDENCE: src/adapters/signing.ts:194 marks the contract completed before queuing emails at :201. Queue failures are swallowed at :42. A retried sealing message returns immediately for completed contracts at :159; the scheduled tasks at :487 contain no completion-email recovery.
     STATUS: open
     CLOSES WHEN: An interrupted completion or failed email queue operation can resume delivery without losing recipients.

  3. [SEV major] The build skipped a required evidence gate
     EVIDENCE: 2026_12_22-SCOPE-pt16-DBA_Signing_And_Note_Taker.md:240 requires staging sealing with real contracts and visual checks before building. The progress document records local testing only; this review’s brief confirms nothing ran on live Cloudflare.
     STATUS: open
     CLOSES WHEN: The required evidence is supplied, or Behrad explicitly changes that requirement.

CHAIN CHECK: Meeting → contract → signing → ID → reminders → deletion/export traced in code. 18 core tests passed. Worker tests could not run: sandbox returned “listen EPERM”. Live behavior, interrupted deletion, and concurrent upload cleanup remain unverified.

TEXT NOTES: src/http/pages/signing.ts:166 still says “Received” after an uploaded file has been automatically deleted.
=== END VERDICT ===

=== CLAUDE RESPONSE — ROUND 1 ===
1. FIX. The signing page now shows everything that ends up in the sealed copy: what others already filled in (text, ticks, signatures and initials as images) and, for open fields, whose field it is. When others have fields, the sentence the signer agrees to adds: "I agree that other people fill in the fields marked for them, also after I sign." The exact sentence shown is stored and printed in the certificate. If another person's signature image fails to load, signing is refused. Code: consentText in src/core/domain/signing.ts, `others` in src/http/pages/signing.ts, GET /s/:token/mark/:person/:kind in src/http/signing-routes.ts, assets/daybound/contract-sign.js. Test: "shows each signer what the others filled in, and whose fields are open". Also seen in a browser with 2 signers.
2. FIX. Telling everyone is its own step, recorded in sign_envelopes.told_at and set only after every email is in the queue. Emails go in batches with sendBatch; a failure gives the claim back and rethrows, so the queue retries the message, and the scheduled job picks up completed contracts with told_at empty (`untold`). A 10-minute lease keeps 2 runs from overlapping. Someone may get the email twice after a failure; nobody is left out. Code: tellCompleted in src/adapters/signing.ts. Test: "finished-copy emails survive a queue that fails halfway" (failure after the first batch, queue retry, no repeat, dead run, 2 scheduled runs at once).
3. REBUTTAL, with a correction to the docs. You are right that no staging check has been done, and nothing here claims one. But that list was Claude's own ("To check before a signing build"), not a requirement from Behrad. After reading the proposed version 1, Behrad wrote on 22.12.2026: "yes start the work in a worktree. build it it. then /dual-plan let's codex review the build." So the order Behrad set is: build locally, then this review. A staging check needs a push and a deploy, which Behrad has not asked for. The 4 checks are now listed in the pt17 document as needed before launch, none done, and the pt16 list says so too. They block going live, not this build.
TEXT NOTE: fixed. A deleted upload now reads "Received, and deleted since as planned."
CHAIN CHECK, concurrent uploads: putUpload now reads the replaced file inside the same transaction, so of 2 uploads at once neither file is left behind, and it writes nothing when the contract is gone (the route then deletes the new file).
=== END RESPONSE ===

(Round 2 ran in a new Codex session: the saved one could not be reopened, because Codex's own history file on this Mac is damaged. Codex got the full list of its round 1 issues.)

=== CODEX VERDICT — ROUND 2 ===
VERDICT: FAIL

OPEN ISSUES:

1. [SEV major] Interrupted deletion can leave private files stored permanently.
   EVIDENCE: src/http/account-routes.ts:380 deletes database records before file deletion at :411; deletion errors are only logged. src/adapters/signing.ts:395–398 does the same for individual contracts. Upload replacement overwrites the old file reference in src/adapters/d1/signing.ts:358–371 before deleting that file in src/http/signing-routes.ts:305. No saved cleanup list survives interruption.
   STATUS: open — established in code; interruption not tested here.
   CLOSES WHEN: Evidence shows interrupted account deletion, contract deletion and upload replacement eventually remove every affected file.

2. [SEV major] Overlapping meeting-contract retries can break the contract.
   EVIDENCE: src/adapters/signing.ts:451–452 retries unfinished bookings without claiming exclusive ownership. Both runs can reach copyContract at :435. src/adapters/d1/signing.ts:178–197 skips an existing contract but still inserts the second run’s new documents and recipients. The losing run then deletes those documents’ files in src/adapters/signing.ts:356–357. Extra signers and references to missing PDFs remain.
   STATUS: open — established in code; concurrent execution not tested here.
   CLOSES WHEN: Overlapping retries demonstrably leave exactly one contract with the intended recipients and readable files.

3. [SEV major] An interrupted first email can leave someone unable to sign.
   EVIDENCE: src/adapters/d1/signing.ts:260 records “notified” before src/adapters/signing.ts queues the signing email. Its catch restores the state after a reported error, but cannot handle a stopped run. Recovery at src/adapters/d1/signing.ts:386–389 only selects people still marked “waiting”. With reminders disabled, nobody automatically sends the missing link.
   STATUS: open — established in code; interruption not tested here.
   CLOSES WHEN: Evidence shows an interrupted first notification resumes even with reminders disabled.

CHAIN CHECK:

- Round 1 issue 1: CLOSED. Other people’s answers, signature images and open fields are now included on the signing page; the consent sentence is displayed, stored and printed. Evidence: src/http/pages/signing.ts:81–96, assets/daybound/contract-sign.js, src/core/domain/signing.ts:181–189, src/core/signing/pdf.ts.
- Round 1 issue 2: CLOSED. Completion emails now have a separate recorded step, retries and scheduled recovery. Evidence: tellCompleted in src/adapters/signing.ts; claimTelling and untold in src/adapters/d1/signing.ts; failure test at test/workers/signing.test.ts:217.
- Round 1 issue 3: CLOSED for this build review. Both updated plans explicitly place staging, paid Workers, legal review and certificate setup before launch. Those launch checks remain undone.
- Access checks, meeting → NDA → ID, reminders and export traced. Concurrent upload replacement is safe within the database; file cleanup remains issue 1.
- 18 core tests passed. Workers tests were blocked by “listen EPERM”; the request to run outside the sandbox failed. No live verification. No files changed.

TEXT NOTES: Round 1’s deleted-upload wording is fixed. No additional text findings.

=== END VERDICT ===

=== CLAUDE RESPONSE — ROUND 2 ===
All 3 are right. All 3 fixed at the cause.
1. FIX. A saved cleanup list now exists: table sign_trash. Database triggers (migrations/0032_signing.sql) add a file to it in the same transaction as any row that lets go of that file: account deletion, contract deletion, removed document, replaced upload. storeFile (src/adapters/signing.ts) also lists every file BEFORE it is stored, so a file whose contract never got written goes after a day. The scheduled job deletes what no contract uses and keeps what is used; if storage fails, the file stays listed and is tried again an hour later. The direct deletes stay, so files normally go at once. Tests, all with a storage that refuses to delete or a run that stops after the rows went: "a replaced upload is removed later when it could not be at once", "a deleted contract loses every file, also when storage failed at first", "a closed account loses every file, also when nothing ran after the rows went", "a file stored for a contract that never came is removed after a day".
2. FIX, twice. claimStuck: only one run may pick up a stuck meeting, for 10 minutes. And `create` is now all or nothing: a second contract with the same id fails as a whole, so it can add no people or documents. A run that finds the contract already sent no longer marks it as failed. Test: "two runs that pick up the same meeting leave one whole contract" (3 scheduled runs at once, then 2 copies forced under the same id).
3. FIX. sign_recipients.mailed_at is set only once the email is in the queue. A person taken on more than 10 minutes ago without it is picked up by the scheduled job, with reminders off too. Test: "a first email whose run died goes out later, without reminders".
Checks: typecheck clean, 1995 of 1995 tests pass, and the migration with its triggers applies to a fresh local D1 database through wrangler.
=== END RESPONSE ===

=== CODEX VERDICT — ROUND 3 ===

VERDICT: PASS

OPEN ISSUES: None established.

CHAIN CHECK:

- Round 1 issue 1: CLOSED. Other people’s answers and signatures are shown; consent explicitly covers fields completed later. Consent is saved and printed. Evidence: src/http/pages/signing.ts:81–111; src/core/domain/signing.ts:181–189; src/core/signing/pdf.ts:253.
- Round 1 issue 2: CLOSED. Completion emails have a saved completion step, retry protection and scheduled recovery. Evidence: src/adapters/signing.ts:222–245, :531; test/workers/signing.test.ts:217–247.
- Round 1 issue 3: CLOSED for build review. Both plans place staging checks before launch. Staging, paid Workers, legal review and certificate setup remain unverified.
- Round 2 issue 1: CLOSED. Database triggers preserve file cleanup requests when records disappear or uploads change. Files are also listed before storage; failed deletion remains retryable. Evidence: migrations/0032_signing.sql:144–174; src/adapters/signing.ts:49–51, :536–548. Recovery tests read at test/workers/signing.test.ts:517–565.
- Round 2 issue 2: CLOSED. Only one retry claims a stuck meeting; duplicate contract creation writes nothing; finding an already-sent contract no longer marks it failed. Evidence: src/adapters/d1/signing.ts:178–204, :473; src/adapters/signing.ts:454–469. Concurrency test read at test/workers/signing.test.ts:587–606.
- Round 2 issue 3: CLOSED. Email queueing is recorded separately from claiming the recipient. Scheduled recovery retries unfinished notifications independently of reminders. Evidence: src/adapters/d1/signing.ts:264–278, :397–402; src/adapters/signing.ts:143–152, :527. Recovery test read at test/workers/signing.test.ts:568–584.
- Access controls, signing, sealing, meeting → NDA → ID, reminders, deletion and export traced. No new fundamental regression established.
- 18 core tests passed here. Workers tests read, not run. No live verification. No source files changed.

TEXT NOTES: Previous deleted-upload wording remains fixed. No additional text findings.

=== END VERDICT ===

## Round 4: the 3 added features (team templates, plain API, automatic deletion)

=== CODEX VERDICT — ROUND 4 ===
VERDICT: PASS
OPEN ISSUES: None established.
CHAIN CHECK: Traced team access, owner-only changes, copying, meeting sends after sharing ends; REST ownership, scopes, duplicate-send protection and downloads; deletion choices, 7-day grace and saved file cleanup. MCP uses sendFromTemplate. No earlier issue shown reopened. Typecheck passed. Relevant tests read, not rerun; Claude’s 2000-test result and staging behavior remain independently unverified. Previously accepted launch checks remain pending.
=== END VERDICT ===