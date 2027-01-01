Source: Behrad's test of signing on staging (https://staging.daybound.co) on 01.01.2027, plus a read of the code on this branch.
Part: dev-docs/2026_12_22-PROGRESS-pt17-DBA_Signing.md (on branch `main`)

# UX brief: signing on staging, from the email to the signed copy, plus page transitions

**Branch:** `ux-pt17-DBA_Signing`. It starts from commit `4d0bab3` of `feat/pt17-DBA_Signing`, which is exactly what runs on staging.

**For:** the UX designer. This first commit holds only this brief. No code is changed yet.

## The job

A person who gets a contract from a Daybound customer goes through 1 email and 3 to 4 pages. That whole route still has the look of Punctual, the open source project Daybound is built on: green buttons, a dark green page, a typewriter-style name with a green colon. It must look like Daybound.

**Done when:** every email and page listed below uses Daybound's identity, in light and dark, on a phone and on a computer, and findings 1 to 6 are solved.

## What Behrad found (01.01.2027)

1. **The route from the email to signing uses the open source project's green.** Seen in the email "Please sign" (green "Read and sign" button, `daybound:` in typewriter letters with a green colon) and on the pages after it (dark green background, green avatar).
2. **After uploading a file there is only a "Replace" button.** The page "Signed, thank you" asks the signer for a file. Once the file is uploaded, the only button left is "Replace". There should be a clear way to finish, so the signer knows they are done and can leave.

## What the code shows

### The emails

All emails, for booking and for signing, are drawn by 1 shared frame in `src/core/email-templates.ts`. Its colours and fonts are Punctual's:

| What | Where | Value today |
|---|---|---|
| Button and link colour | `MERIDIAN`, line 79 | `#0E7C4C` (green) |
| Text colour | `INK`, line 74 | `#0F1512` (green-black) |
| Page and box colours | `PAPER`, `PAPER_DIM`, `LINE`, lines 76 to 78 | green-tinted greys |
| The name at the top | line 258 | typewriter font (`MONO`), lower case, with a coloured `:` after it |

The 6 signing emails are in `src/core/signing-emails.ts`:

| Email | Function |
|---|---|
| "Please sign" / "Please approve", and the reminder | `signRequestEmail` |
| The one-time code | `signCodeEmail` |
| "Signed by everyone", with the finished copy | `completedEmail` |
| Reminder to upload a missing file | `filesReminderEmail` |
| Cancelled, declined or deadline passed | `closedEmail` |
| Notes to the sender | `hostNoteEmail` |

**Careful:** the frame is shared with the booking emails, and booking is live for paying customers. A change to the frame changes those emails too. Decide with Behrad whether the booking emails change in the same step.

### The pages

All signer pages are in `src/http/pages/signing.ts`, in the part marked "Signer". Their styles are in `assets/daybound/contracts.css` (classes starting with `sg-`) and their behaviour in `assets/daybound/contract-sign.js`.

| Page | Address | Function |
|---|---|---|
| Enter the access code or the emailed code | `/s/:token/code` | `signCodePage` |
| Read, fill in and sign | `/s/:token` | `signPage` |
| "Signed, thank you" / "Signed by everyone", file upload, payment link | `/s/:token` after signing | `signDonePage` |
| Messages: link not valid, cancelled, deadline passed | `/s/:token` | `signMessagePage` |
| Public check of a signed PDF | see `checkPage` | `checkPage` |

Why they look like Punctual: they are built with the shared guest frame `shellHead` from `src/http/pages/booking.ts`, which uses the base colours in `src/http/styles.ts` (tokens named `--pu-*`). Those base colours are still Punctual's green set, including the dark theme (`#17201B`). The dashboard looks like Daybound only because `assets/daybound/dashboard.css` replaces those tokens; the signer pages do not load such a replacement.

Daybound's identity to match: ink `#181815`, paper `#faf9f6`, violet `#6943ed` for focus, as used in `assets/daybound/dashboard.css` and `assets/daybound/home.css`.

### The "Replace" problem

In `signDonePage` (`src/http/pages/signing.ts`), each requested file is its own small form. Before an upload the button says "Upload"; after it says "Replace" and nothing else is offered. The text above it reads "Received. Choose another file to replace it." A signer who has uploaded everything sees a file field and a "Replace" button as the main thing on the page, which reads as "you still have something to do".

To design: what a finished signer sees. For example: the file shown as received with its name, "Replace" as a small secondary action, and a clear end state ("You are done. You can close this page.").

## Second round from Behrad (01.01.2027)

### 3. Double-check of the green: it is the open source project's, not the host's own colour

Behrad asked to double-check, because his event type button is green too. Checked:

- A host can set their own colour (`bookingAccent`). On staging no account has one set (4 of 4 accounts are empty). So every green on staging is the default.
- The signing emails never pass a host colour to the email frame (`src/core/signing-emails.ts` has no `accent`). The button falls back to `MERIDIAN` `#0E7C4C` in `src/core/email-templates.ts`.
- The default greens and the dark green theme come from `src/http/styles.ts`: `--pu-green-fill:#0E7C4C`, dark theme `--pu-paper:#0F1512`, `--pu-paper-dim:#17201B`, `--pu-green-800:#3ED486`.

Conclusion: finding 1 stands. The overall look of the signing route belongs to the open source project.

### 4. The booking page jumps instead of moving smoothly

Seen by Behrad on the guest booking page (dark theme, `staging.daybound.co/<host>/<meeting>`):

| Action | What happens today | Wanted |
|---|---|---|
| Click a meeting type on the overview | The page jumps to the meeting | A transition |
| Pick a date | The page jumps, loads, and shows pixelation for a moment | A transition, no pixelation |
| Click "All meetings" to go back | The page jumps | A transition |

What the code shows: each of these is a plain link that loads a whole new page (`src/http/pages/booking.ts`: the day links at line 657, the time links at line 732, "All meetings" at line 515). Nothing on the booking page animates between steps. The cause of the pixelation is not found yet; the first suspect is the cover image at the top left being loaded again on every step.

**Careful:** the booking page is live for paying customers, and this branch is 17 commits behind `main`. Check the same files on `main` before changing them, or the change will clash.

### 5. The "Embed" button on each meeting type also needs a smooth transition

Going from a meeting type to its embed page ("Choose a style": Inline, Pop-up button, Pop-up text link, Floating button, Chat-style launcher, Plain iframe) must move smoothly too, like point 4.

Where: the links are in `src/http/pages/dashboard.ts` (lines 725 and 1167), the page is `src/http/pages/embed-builder.ts` with `assets/daybound/embed-builder.js`. Choosing a style reloads the whole page (`location.assign`, line 94 of that script).

Also on this page: the 6 small style drawings are green, and the default button colour offered is `#0e7c4c` (lines 181 and 216 of `embed-builder.ts`). Same green as finding 1.

### 6. The contract's detail page does not look like a signed contract

Page: `/dashboard/contracts/:id`, function `contractPage` in `src/http/pages/signing.ts`. Today it is 5 grey boxes of text: People, Files from signers, What happened, Files, More.

Behrad: "nothing looks like a sign". Wanted:

- **A preview of the signed documents** on the page: the pages of the PDF, with the signatures visible. Today there is only a file name to download.
- **A livelier page.** It should feel like a finished, signed contract, not a settings list.

What exists to build on: the sealed PDF is served at `/dashboard/contracts/:id/file/:documentId`, and the page sizes of every document are already stored (`pages_json`). The contract editor (`assets/daybound/contract-editor.js`) already draws PDF pages in the browser.

## Also worth a look (found by Claude while reading the code, not raised by Behrad)

- The sender's own accent colour and logo are used at the top of the signer pages (`from()` in `src/http/pages/signing.ts`). Keep that: the signer should recognise who sent the contract.
- The wording of the row "Then send" in the email means "after signing, please upload this file". It is easy to misread.
- The payment card on the "Signed" page ("Pay now") shares the page with the upload card. Decide the order and weight of the 2.

## Do not change

- The sentence the signer agrees to when signing, and any other legal wording. A lawyer still has to read it.
- What happens when someone signs, declines, uploads or pays. This brief is about look and flow, not about the rules behind them.
- The sealed PDF and the signing certificate.

## How to work on it

1. `npm install`, `npm run migrate:local`, `npm run dev`, then open http://localhost:8787.
2. Emails are not sent locally. Read them, with their links, at http://localhost:8787/dev/inbox.
3. Send yourself a contract from http://localhost:8787/dashboard/contracts and follow the email.
4. Before every commit: `npm run typecheck` and `npm test` must pass.
5. Staging runs `feat/pt17-DBA_Signing`, not this branch. Ask Behrad when this branch should go to staging.
