---
date_created: 2026-12-22
date_edited: 2026-12-22T22:53
last_session_id: ec2e6e40-fdf7-4158-972e-21d0cd0596f2
status: SCOPE
series: daybound-booking-app
part: 21
lineage: ["DBA"]
progress:
  start_line: 100
  start_heading: "## Progress"
  updated_by: Claude
  summary: >
    Parked by Behrad until there is demand for the product. Nothing bought or built.
    First step when it starts: ask SSL.com if 1 certificate may seal contracts for all Daybound customers.
executive_summary: >
  Signed contracts carry a digital seal. Today Daybound makes its own, so PDF readers call the sealer
  "unknown". This part swaps it for a seal Adobe trusts, once there is demand for the product.
problem: >
  A client who opens a signed contract in Adobe Reader may see a message like "signer's identity is
  unknown". The seal still shows if the file was changed, but the message can look worrying.
evidence: >
  SSL.com and Google price pages and the installed LibPDF code, read on 22.12.2026. No account opened,
  no purchase, no test.
solutions: >
  Recommended by Claude: an SSL.com organization certificate ($299 a year) used through its online
  service eSigner (from $15 a month). Alternative: the same certificate with its key kept at Google.
related_files:
  - dev-docs/2026_12_22-READY4QA-pt22-DBA_Note_Taker.md
  - dev-docs/2026_12_22-PROGRESS-pt17-DBA_Signing.md
  - dev-docs/2026_12_22-SCOPE-pt16-DBA_Signing_And_Note_Taker.md
  - dev-docs/2026_12_16-READY4QA-pt1-Daybound_Booking_App.md
  - dev-docs/lessons.md
claude_plans: []
tags: [dev-docs, signing, seal, certificate, adobe]
---

# pt21: DBA_Trusted_Contract_Seal

> Signed contracts carry a digital seal. Today Daybound makes its own, so PDF readers call the sealer "unknown". This part swaps it for a seal Adobe trusts, once there is demand for the product.

## Scope

**Objective:** a signed Daybound contract opens in Adobe Reader without the "unknown" message.

**Starts when:** there is demand for the product (Behrad, 22.12.2026). No number was set.

**In scope:** buy the certificate, connect Daybound to the service that holds it, and use it for every newly sealed PDF.

**Not in scope:** qualified signatures (signing version 2, see pt16), and resealing contracts that are already finished.

**Done when:** a contract sealed on staging, then on production, shows as trusted in Adobe Reader.

## Context

The seal is like an ID card for Daybound. We print our own today. A company Adobe trusts would check the business and issue one that Adobe recognises.

### Options

Prices read on 22.12.2026. Check them again before buying.

| | SSL.com with eSigner (recommended) | SSL.com with the key at Google | GlobalSign online service |
|---|---|---|---|
| Certificate | $299 a year | $299 a year | Quote only |
| Service | $15 a month for 240 seals; $63.75 for 1,200; $131.25 for 3,600; $187.50 for 12,000 | About $1 to $2.50 a month for the Google key. 1,000 seals a year included; +$180 for 2,000, +$300 for 5,000, +$500 for 10,000 | Quote only |
| Extra fee | None found | Key check: $75 on 2 SSL.com pages, $1,500 on another | Not known |
| First year, smallest plan | **About $479** | About $390 to $405 with the $75 fee | Not known |
| Setup | 1 company | SSL.com plus a Google Cloud account | Not known |

**Seals per contract:** 1 for each document, plus 1 for the signing certificate PDF. A contract with 1 document uses 2, so 240 seals cover about 120 contracts a month.

**Why eSigner:** fewest parts to set up, public prices, and SSL.com says it seals automatically through an API.

### Evidence
- [SSL.com organization certificate](https://www.ssl.com/products/document-trust/document-signing/ov/): price, "Adobe AATL member", $75 Google fee.
- [SSL.com eSigner for documents](https://www.ssl.com/products/document-trust/signing-service/): monthly plans, automatic sealing through the "CSC standard API", 30 free days for new certificates, $1,500 Google fee.
- [SSL.com with Google, Amazon or Azure](https://www.ssl.com/guide/supported-cloud-hsms-document-signing-ev-code-signing/): yearly seal limits, $75 Google fee.
- [Google key prices](https://cloud.google.com/kms/pricing).
- [Price comparison of Adobe-trusted certificates](https://onesign.sg/blog/industry-news/document-signing-aatl-certificate-prices): GlobalSign's online service is quote only; the key must sit on secure hardware.
- Code: `applySeal` in `src/core/signing/pdf.ts` (pt17 worktree) is the only place that seals. It takes a P12 file. LibPDF 0.5.4 accepts any `Signer`, and ships one for Google (`GoogleKmsSigner`).

### Decisions
**Behrad, 22.12.2026:**
- Version 1 of signing launches with Daybound's own seal.
- The trusted seal comes as soon as there is demand for the product.

**Open:**
1. May 1 Daybound certificate seal contracts for all Daybound customers? SSL.com's pages do not say. Ask before paying.
2. Which provider. SSL.com with eSigner is Claude's recommendation, not yet chosen by Behrad.
3. Can eSigner sign only the file's fingerprint, so the contract itself never leaves Daybound? Not stated on the pages read. If not, SSL.com would receive customers' contracts.
4. How eSigner logs in without a person entering a code. Not stated on the pages read.
5. Does LibPDF's Google signer run on Cloudflare Workers? Not tested. Only matters for the Google option.

### Steps when it starts
1. Get answers to open points 1, 3 and 4 from SSL.com.
2. Behrad picks the provider and buys the certificate. SSL.com checks the business.
3. Write a signer for the chosen service and use it in `applySeal`. Keep the P12 file as the option for people who host Daybound themselves.
4. Seal on staging, open the PDF in Adobe Reader, then go live.

## Progress

### 2026-12-22 — Claude

- **State:** proposed
- **Changed:** prices and options researched, part created.
- **Proof:** the pages and code under Evidence. Nothing bought, built or tested.
- **Owner:** Behrad
- **Blocker:** none; parked until there is demand
- **Next:** ask SSL.com open point 1 when demand shows

## Lessons

See `dev-docs/lessons.md` (Adobe-trusted certificates do not come as a file).
