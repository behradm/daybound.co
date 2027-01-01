/**
 * Contract pages: the signer's, the public check, and the host's three (list,
 * editor, contract). The PDF itself is drawn in the browser by pdf.js
 * (assets/daybound/contract-pdf.js), from the exact bytes that get sealed.
 */

import { appIcon } from './dashboard-icons.js'
import type { DashboardChrome } from './dashboard.js'
import type { TemplateLink } from '../../ports.js'
import { csrfField, dashboardShell as frame } from './dashboard.js'
import { avatarHtml, logoHtml, escapeHtml } from './booking.js'
import type { Team, User } from '../../core/domain/types.js'
import { formatInZone } from '../../core/time/zone.js'
import {
  DELETE_AFTER_CHOICES, FIELD_KINDS, MAX_DOCUMENTS, MAX_FIELDS, MAX_RECIPIENTS, UPLOAD_KEEP_CHOICES, acts, consentText, currentTurn, deleteAfterText, maxChars,
  type Contract, type ContractDocument, type ContractEvent, type ContractRule, type ContractStatus, type DeletionRule, type FullContract, type Recipient, type SignerUpload, type UploadRequest,
} from '../../core/domain/signing.js'

/** Data for a page's script. `<` escaped, so no text can close the tag. */
/** Arrived from the "signed by everyone" email: presses the zip button once. */
const AUTO_DOWNLOAD = '<script type="module" src="/daybound/contract-download.js"></script>'

const island = (id: string, value: unknown) => `<script type="application/json" id="${id}">${JSON.stringify(value).replace(/</g, '\\u003c')}</script>`
const CSS = '<link rel="stylesheet" href="/daybound/contracts.css">'
const when = (t: number, tz: string) => formatInZone(t, tz, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const bytesText = (n: number) => (n < 1_000_000 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1_000_000).toFixed(1)} MB`)
const pageCount = (d: ContractDocument) => `${d.pages.length} ${d.pages.length === 1 ? 'page' : 'pages'}`

// ---------------------------------------------------------------------------
// Signer
// ---------------------------------------------------------------------------

export interface SignPageData {
  brandName: string
  full: FullContract
  me: Recipient
  sender: User
  token: string
  uploads: SignerUpload[]
  /** When a finished contract deletes itself. */
  deletesAt?: number | null
  /** Opened from the "signed by everyone" email. */
  download?: boolean
  uploadErrorId?: string
  error?: string
}

// A small, isolated frame for a private document. No calendar scripts, guest
// scheduling attribution, dashboard session assumptions or extra font loads.
function guestHead(title: string, brandName: string, actions = '') {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#faf9f6" media="(prefers-color-scheme:light)">
<meta name="theme-color" content="#171715" media="(prefers-color-scheme:dark)">
<title>${escapeHtml(title)} · ${escapeHtml(brandName)}</title>
<link rel="icon" href="/daybound/mark.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/inter-variable.woff2" as="font" type="font/woff2" crossorigin>
${CSS}
<link rel="stylesheet" href="/daybound/signer.css">
</head>
<body${actions ? ' data-sign' : ''}>
<header class="sg-bar">
  <div><a class="sg-brand" href="/" target="_blank" rel="noopener noreferrer"><img src="/daybound/mark.svg" width="28" height="26" alt="">${escapeHtml(brandName.toLowerCase())}</a>
  ${actions || `<span class="sg-product">${appIcon('contracts', 19)} Contract signing</span>`}</div>
</header>`
}

const guestFoot = `<footer><a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy</a><a href="/imprint" target="_blank" rel="noopener noreferrer">Imprint</a></footer>
</body></html>`

// The same folded ribbon as the Daybound homepage. The paper mark is decorative.
function artwork(symbol: 'tick' | 'keys' | 'info' | 'admin' | 'edit') {
  return `<div class="sg-art" aria-hidden="true"><div class="sg-sheet">
    <svg viewBox="0 0 102 124" fill="none">
      <path stroke="#181815" stroke-width="5" d="M16 20h29"/>
      <path stroke="#e0dfdd" stroke-width="4" d="M16 37h70M16 47h64M16 57h48"/>
      <path stroke="#cccac6" d="M16 102h70"/>
      <path class="sg-flourish" pathLength="1" d="M14 95Q49 83 47 69C45 59 17 118 40 92S45 94 49 92s8-11 8-6 3 4 7 1 5-4 5-1 5 2 15-3" stroke="#181815" stroke-width="2.5" stroke-linecap="round"/>
    </svg>
    <span>${appIcon(symbol, 26)}</span></div></div>`
}

export function signMessagePage(d: { brandName: string; title: string; text: string }): string {
  return guestHead(d.title, d.brandName) + `<main class="sg-gate">
    ${artwork('info')}<section><h1>${escapeHtml(d.title)}</h1><p>${escapeHtml(d.text)}</p></section>
  </main>` + guestFoot
}

const from = (d: SignPageData) => {
  const logo = d.sender.bookingLogoKey
  const ink = d.sender.bookingAccent
  const colour = ink && /^#[0-9a-f]{6}$/i.test(ink) ? ` style="--sender-ink:${ink}"` : ''
  const name = d.sender.name.trim() || d.sender.email
  const subtitle = d.sender.company || (d.sender.name.trim() ? d.sender.email : '')
  const avatar = { name, size: 42, alt: '' }
  return `<div class="sg-from"${colour}>
    ${logo ? logoHtml({ ...avatar, key: logo }) : avatarHtml({ ...avatar, key: d.sender.avatarKey })}
    <div><strong>${escapeHtml(name)}</strong>${subtitle ? `<span>${escapeHtml(subtitle)}</span>` : ''}</div>
  </div>`
}

export function signCodePage(d: SignPageData & { sent: boolean }): string {
  const path = `/s/${d.token}/code${d.download ? '?download=1' : ''}`
  const byEmail = d.me.auth === 'email'
  const input = byEmail
    ? '<input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required autofocus>'
    : '<input id="code" name="code" type="password" autocomplete="off" maxlength="40" required autofocus>'
  const error = d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : ''
  const send = (again = false) => `<form method="post" action="${path}"><input type="hidden" name="send" value="1">
    <button class="${again ? 'sg-link' : 'pu-btn'}" type="submit">${again ? 'Send a new code' : 'Email me a code'}</button></form>`
  return guestHead(d.full.contract.title, d.brandName) + `<main class="sg-gate">
    ${artwork('keys')}
    <section>
      ${from(d)}
      <h1>${escapeHtml(d.full.contract.title)}</h1>
      ${byEmail && !d.sent
        ? `<p>We’ll send a one-time code to the email address that received this invitation.</p>${error}${send()}`
        : `<form method="post" action="${path}">
          <label for="code">${byEmail ? 'Code from the email' : 'Access code'}</label>
          ${input}
          <p class="pu-help">${byEmail ? 'Enter the six digits we sent you.' : 'The sender gave you this code, by phone or message.'}</p>
          ${error}
          <button class="pu-btn" type="submit">Open document ${appIcon('next', 16)}</button>
        </form>${byEmail ? send(true) : ''}`}
    </section>
  </main>` + guestFoot
}

export function signPage(d: SignPageData): string {
  const { contract, documents } = d.full
  const approver = d.me.role === 'approver'
  const pages = new Map(documents.map((x) => [x.id, x.pages]))
  const mine = contract.fields
    .filter((f) => f.recipientId === d.me.id)
    .map((f) => ({ ...f, ...(f.kind === 'text' || f.kind === 'number' ? { max: maxChars(f, pages.get(f.documentId)![f.page]!) } : {}) }))
  // Everything else that ends up in the sealed copy: filled in already, or marked with who will do it.
  const others = contract.fields.filter((f) => f.recipientId !== d.me.id).map((f) => {
    const who = d.full.recipients.find((r) => r.id === f.recipientId)!
    const mark = f.kind === 'signature' || f.kind === 'initials'
    return {
      documentId: f.documentId, page: f.page, x: f.x, y: f.y, w: f.w, h: f.h, kind: f.kind, label: f.label, who: who.name,
      ...(who.status !== 'done' ? {} : mark ? { image: `/s/${d.token}/mark/${who.id}/${f.kind}` } : { value: who.values[f.id] ?? '' }),
    }
  })
  const files = contract.uploads.filter(u => u.recipientId === d.me.id)
  const required = files.filter(u => u.required)
  const progress = `<div class="sg-tracker">
    <span class="sg-progress" role="status" data-progress></span>
    <progress aria-label="Required fields" data-meter hidden></progress>
    <button class="pu-btn" type="button" data-next>${mine.length ? 'Start' : 'Review'}</button>
  </div>`
  return (
    guestHead(contract.title, d.brandName, progress) +
    `<main class="sg">
<aside class="sg-intro">
  ${artwork('edit')}
  <div class="sg-summary">
    ${from(d)}
    <h1>${escapeHtml(contract.title)}</h1>
    ${required.length ? fileSteps(approver, 'sign', required.length) : ''}
    ${contract.message ? `<p class="sg-message">${escapeHtml(contract.message)}</p>` : ''}
    ${contract.expiresAt ? `<p class="sg-deadline">${appIcon('bookings', 17)}${approver ? 'Approve' : 'Sign'} by ${escapeHtml(formatInZone(contract.expiresAt, d.sender.tz, { day: 'numeric', month: 'long', year: 'numeric' }))}</p>` : ''}
  </div>
  ${documents.length > 1 ? `<nav aria-label="Documents" class="sg-index">${documents.map((x, i) =>
    `<a href="#sg-doc-${i}">${appIcon('contracts')}<span>${escapeHtml(x.name)}<small>${pageCount(x)}</small></span>${appIcon('next', 15)}</a>`).join('')}</nav>` : ''}
</aside>
<div class="sg-reader">
<div class="sg-tools">
  <span>${appIcon('contracts')}${documents.length === 1 ? pageCount(documents[0]!) : `${documents.length} documents`}</span>
  <button type="button" aria-pressed="false" data-zoom>${appIcon('expand', 16)}<span>Enlarge</span></button>
</div>
<div class="sg-docs" data-docs></div>
<noscript><p class="pu-err">Turn on JavaScript to read and sign this document.</p></noscript>
<section class="sg-end" data-end>
  <h2>${approver ? 'Review and approve' : 'Review and sign'}</h2>
  ${files.length ? `<div class="sg-after"><strong>After ${approver ? 'approval' : 'signing'}</strong>
    <p>${escapeHtml(d.sender.name.trim() || 'The sender')} requested ${files.length === 1 ? 'this file' : 'these files'}.</p>
    <ul>${files.map(u => `<li>${escapeHtml(u.label)}${u.required ? '' : ' (optional)'}</li>`).join('')}</ul></div>` : ''}
  <label class="pu-check"><input type="checkbox" data-consent> ${escapeHtml(consentText(d.full, d.me))}</label>
  <p class="pu-err" role="alert" data-error hidden></p>
  <button class="pu-btn" type="button" data-finish>${appIcon(approver ? 'tick' : 'edit')}${approver ? 'Approve' : 'Sign'}</button>
  <details class="sg-decline"><summary>I do not want to ${approver ? 'approve' : 'sign'}</summary>
    <form method="post" action="/s/${d.token}/decline">
      <label for="reason">Reason (optional). ${escapeHtml(d.sender.name.trim() || 'The sender')} will see it.</label>
      <textarea id="reason" name="reason" rows="3" maxlength="500"></textarea>
      <button class="pu-btn pu-btn-danger" type="submit">Decline</button>
    </form>
  </details>
</section>
</div>
<dialog class="sg-pad" data-pad aria-labelledby="sg-pad-title">
  <form method="dialog">
    <h2 id="sg-pad-title">Your signature</h2>
    <div class="sg-tabs" role="group" aria-label="How to sign">
      <button type="button" data-mode="typed" aria-pressed="true">Type</button>
      <button type="button" data-mode="drawn" aria-pressed="false">Draw</button>
      <button type="button" data-mode="uploaded" aria-pressed="false">Upload</button>
    </div>
    <div data-panel="typed"><label for="sg-typed" data-typed-label>Your name</label><input id="sg-typed" maxlength="60" autocomplete="off"></div>
    <div data-panel="uploaded" hidden><label for="sg-image">A photo or scan of your signature</label><input id="sg-image" type="file" accept="image/png,image/jpeg,image/webp"></div>
    <canvas width="900" height="300" data-canvas aria-label="Preview"></canvas>
    <p class="pu-help" role="status" data-pad-help></p>
    <label class="pu-check"><input type="checkbox" data-remember> Remember on this device</label>
    <div class="sg-actions"><button class="pu-btn pu-btn-ghost" type="button" data-clear>Clear</button><button class="pu-btn pu-btn-ghost" value="cancel">Cancel</button><button class="pu-btn" type="button" data-use>Use signature</button></div>
  </form>
</dialog>
${island('sg-data', {
  token: d.token, name: d.me.name, email: d.me.email, approver, fields: mine, others,
  documents: documents.map((x) => ({ id: x.id, name: x.name, pages: x.pages, url: `/s/${d.token}/file/${x.id}` })),
})}
<script type="module" src="/daybound/contract-sign.js"></script>
</main>` + guestFoot
  )
}

/** Show only steps assigned to this person. The document can be sealed while
 * their file is still missing, or others can still be signing after they finish. */
function fileSteps(approver: boolean, stage: 'sign' | 'upload' | 'sent', count: number) {
  const first = approver ? 'Approve' : 'Sign'
  const noun = count === 1 ? 'file' : 'files'
  const tick = appIcon('tick', 15)
  return `<ol class="sg-steps" aria-label="Your progress">
    <li${stage === 'sign' ? ' aria-current="step"' : ' class="is-saved"'}><span>${stage === 'sign' ? '1' : tick}</span>${stage === 'sign' ? first : approver ? 'Approval saved' : 'Signature saved'}</li>
    <li${stage === 'upload' ? ' aria-current="step"' : stage === 'sent' ? ' class="is-saved"' : ''}><span>${stage === 'sent' ? tick : '2'}</span>${stage === 'sent' ? count === 1 ? 'File uploaded' : 'Files uploaded' : `Upload ${noun}`}</li>
  </ol>`
}

function requestRow(d: SignPageData, request: UploadRequest, received: SignerUpload | undefined, last: boolean) {
  const label = escapeHtml(request.label)
  const id = escapeHtml(request.id)
  const retry = d.uploadErrorId === request.id
  const button = received ? 'Replace file' : last ? 'Send file &amp; finish' : 'Send file'
  const description = request.description
    ? `<p class="sg-description" id="why-${id}">${escapeHtml(request.description)}</p>` : ''
  const form = `<form class="sg-ask" method="post" enctype="multipart/form-data" action="/s/${d.token}/upload">
    ${description}
    <input type="hidden" name="request" value="${id}">
    <label class="sg-drop">
      <input type="file" aria-label="${received ? 'Replace' : 'Choose file for'} ${label}"${description ? ` aria-describedby="why-${id}"` : ''} name="file" accept="application/pdf,image/jpeg,image/png" required>
      <span class="sg-pick" hidden>${appIcon('upload', 23)}<span><b>Choose a file</b><span class="sg-drag"> or drop it here</span></span><small>PDF, JPG or PNG · Up to 10 MB</small></span>
      <span class="sg-selection" hidden>${appIcon('contracts', 24)}<span><b data-filename></b><small data-size></small></span><u>Change</u></span>
    </label>
    <p class="pu-err" role="alert"${retry ? '' : ' hidden'}>${retry ? escapeHtml(d.error ?? '') : ''}</p>
    <div class="sg-submit"><button type="reset" hidden>Remove</button><button type="submit" class="pu-btn">${button}${appIcon('upload', 17)}</button></div>
  </form>`
  return `<div class="sg-item">
    <h2>${label}${request.required ? '' : ' <small>Optional</small>'}</h2>
    ${received ? `<div class="sg-received">${appIcon('tick')}<span>${received.deletedAt != null
      ? 'Received and deleted as scheduled.'
      : `Received · ${escapeHtml(received.fileName)} · ${bytesText(received.size)}`}</span></div>
      <details${retry ? ' open' : ''}><summary aria-label="Replace ${label}">Replace</summary>${form}</details>` : form}
  </div>`
}

function fileHandoff(d: SignPageData, requests: UploadRequest[], copies: string, pay: string, status: string) {
  const name = escapeHtml(d.sender.name.trim() || 'the sender')
  const received = new Map(d.uploads.filter(u => u.recipientId === d.me.id).map(u => [u.requestId, u]))
  const sent = requests.filter(u => received.has(u.id))
  const pending = requests.filter(u => !received.has(u.id))
  const required = pending.filter(u => u.required)
  const optional = pending.filter(u => !u.required)
  const total = requests.filter(u => u.required).length
  const missing = required.length
  const heading = d.error && !missing ? 'Try uploading again'
    : missing ? `Upload ${missing} required ${missing === 1 ? 'file' : 'files'}`
    : 'You can close this page now.'
  const summary = missing
    ? `Send ${missing === 1 ? 'this file' : 'these files, one at a time,'} to ${name} to finish your part.`
    : sent.length ? `${name} received your ${sent.length === 1 ? 'file' : 'files'}.`
    : `Your ${d.me.role === 'approver' ? 'approval' : 'signature'} is saved. The ${optional.length === 1 ? 'file below is' : 'files below are'} optional.`
  return `<main class="sg-handoff">
    <div class="sg-task">
      ${total ? fileSteps(d.me.role === 'approver', missing ? 'upload' : 'sent', missing ? total : sent.length) : ''}
      <h1>${heading}</h1>
      ${!d.error ? `<p class="sg-instruction" role="status">${summary}</p>` : !d.uploadErrorId ? `<p role="alert" class="pu-err">${escapeHtml(d.error)}</p>` : ''}
      ${required.map(u => requestRow(d, u, undefined, missing === 1)).join('')}
      ${sent.map(u => requestRow(d, u, received.get(u.id), false)).join('')}
      ${optional.map(u => requestRow(d, u, undefined, false)).join('')}
      <p class="sg-privacy">${appIcon('admin', 17)}<span>Only ${name} can open ${requests.length === 1 ? 'your file' : 'your files'}. Daybound deletes ${requests.length === 1 ? 'it' : 'them'} after ${d.full.contract.uploadKeepDays} days.</span></p>
      ${pay}
    </div>
    <aside class="sg-context" aria-label="About the document">
      ${artwork('tick')}
      <h2>${escapeHtml(d.full.contract.title)}</h2>
      ${from(d)}
      ${copies || `<p class="sg-waiting">${status}</p>`}
    </aside>
  </main><script type="module" src="/daybound/contract-upload.js"></script>`
}

function signedCopies(d: SignPageData) {
  const { documents } = d.full
  const file = (route: string, label: string, info: string, certificate = false) =>
    `<a class="sg-file" href="/s/${d.token}/${route}" download>
      ${appIcon(certificate ? 'admin' : 'contracts', 21)}
      <span>${escapeHtml(label)}<small>${info}</small></span>
      <b>${appIcon('download', 16)} Download</b>
    </a>`
  return `<section class="sg-copies">
    <h2>Your signed ${documents.length === 1 ? 'copy' : 'copies'}</h2>
    <p id="sg-contents">${documents.length === 1 ? 'One signed PDF' : `${documents.length} signed PDFs`} and the signing certificate.${d.deletesAt
      ? ` It is deleted here on ${escapeHtml(formatInZone(d.deletesAt, d.sender.tz, { day: 'numeric', month: 'long', year: 'numeric' }))}.` : ''}</p>
    <a class="pu-btn" href="/s/${d.token}/download.zip" download data-download-all aria-describedby="sg-contents">${appIcon('download', 20)} Download all (.zip)</a>
    ${documents.map(x => file(`file/${x.id}`, x.name, `PDF · ${pageCount(x)}`)).join('')}
    ${file('certificate', 'Signing certificate', 'PDF', true)}
    ${d.download ? AUTO_DOWNLOAD : ''}
  </section>`
}

export function signDonePage(d: SignPageData): string {
  const { contract, recipients } = d.full
  const complete = contract.status === 'completed'
  const requests = contract.uploads.filter(u => u.recipientId === d.me.id)
  const left = recipients.filter(r => acts(r) && r.status !== 'done')
  const approved = d.me.role === 'approver'
  const heading = complete ? 'Signed by everyone' : approved ? 'Approved, thank you' : 'Signed, thank you'
  const status = left.length
    ? 'We’ll email you the signed copy once everyone has finished.'
    : 'We’re preparing the signed copy. You’ll get it by email in a few minutes.'
  const pay = contract.paymentUrl && d.me.role === 'signer'
    ? `<section><h2>Payment</h2><p>${escapeHtml(d.sender.name.trim() || 'The sender')} asks you to pay through ${/paypal/i.test(new URL(contract.paymentUrl).hostname) ? 'PayPal' : 'Stripe'}.</p>
      <a class="pu-btn" href="${escapeHtml(contract.paymentUrl)}" target="_blank" rel="noopener noreferrer">Pay now ${appIcon('preview', 16)}</a></section>`
    : ''
  const next = pay ? 'Your signature is saved. Payment is handled separately.' : 'You’re done. You can close this page.'
  const copies = complete && contract.certificateKey && d.full.documents.length && d.full.documents.every(x => x.sealedKey) ? signedCopies(d) : ''
  if (requests.length) return guestHead(contract.title, d.brandName) + fileHandoff(d, requests, copies, pay, complete ? 'Signed by everyone' : status) + guestFoot
  return guestHead(contract.title, d.brandName) + `<main class="sg-done">
    <div class="sg-receipt">
      ${artwork('tick')}
      <h1>${heading}</h1>
      <p class="sg-subject">${escapeHtml(contract.title)}</p>
      ${from(d)}
      <p class="sg-next" role="status">${next}</p>
      ${complete ? '' : `<p>${status}</p>`}
    </div>
    ${copies || pay ? `<div class="sg-extras">${pay}${copies}</div>` : ''}
  </main>` + guestFoot
}

export function checkPage(d: { brandName: string }): string {
  return guestHead('Check a signed PDF', d.brandName) + `<main class="sg-gate" data-check>
    ${artwork('admin')}
    <section>
      <h1>Check a signed PDF</h1>
      <p>Choose a PDF signed with ${escapeHtml(d.brandName)} to see if it is the original, unchanged copy. The file stays on your device.</p>
      <label for="check">Signed PDF or certificate</label>
      <input id="check" type="file" accept="application/pdf">
      <div role="status" data-result></div>
      <noscript><p class="pu-err">Turn on JavaScript to check a file.</p></noscript>
    </section>
  </main>
  <script type="module" src="/daybound/contract-check.js"></script>` + guestFoot
}

// ---------------------------------------------------------------------------
// Host
// ---------------------------------------------------------------------------

const dashboardShell = (d: DashboardChrome, title: string, body: string, layout: { overview?: boolean; detail?: boolean } = {}) =>
  frame.top(d, title, 'contracts', layout) + body + frame.bottom(d.brandName)

const STATUS_WORDS: Record<ContractStatus, string> = {
  draft: 'Draft', scheduled: 'Scheduled', sent: 'Waiting', sealing: 'Finishing', completed: 'Signed', declined: 'Declined', voided: 'Cancelled', expired: 'Deadline passed',
}
export const contractStatus = (c: Pick<Contract, 'status'>) => `<span class="ct-state" data-state="${c.status}">${STATUS_WORDS[c.status]}</span>`

export interface ContractSummary {
  contract: Contract
  people: Array<Pick<Recipient, 'name' | 'email' | 'role' | 'status'>>
  missingFiles?: boolean
  uses?: number
}

/** Use the exact same status and next action in the library and on Overview. */
export function contractProgress(item: ContractSummary, user: User) {
  const { contract: c, people } = item
  const acting = people.filter(p => p.role !== 'copy')
  const waiting = acting.filter(p => p.status !== 'done' && p.status !== 'declined')
  const turn = c.ordered ? waiting.slice(0, 1) : waiting
  const me = c.status === 'sent' && turn.find(p => p.email.toLowerCase() === user.email.toLowerCase())
  const files = c.status === 'completed' && item.missingFiles
  const failed = c.status === 'draft' && c.reason
  const names = (c.status === 'sent' ? turn : people).map(p => p.name || p.email).filter(Boolean).join(', ')
  const label = me ? (me.role === 'approver' ? 'Review now' : 'Sign now') : failed ? 'Not sent' : files ? 'Files due' : STATUS_WORDS[c.status]
  const detail = me ? 'Your turn' : failed ? c.reason : files ? 'Signed · Waiting for files' :
    c.status === 'scheduled' && c.sendAt ? when(c.sendAt, user.tz) :
    c.status === 'sent' && acting.length > 1 ? `${acting.length - waiting.length} of ${acting.length} done` : ''
  const state = me ? 'mine' : failed ? 'failed' : files ? 'files' : c.status
  const pill = `<span class="ct-state" data-state="${state}">${label}</span>`
  return { state, detail, names, pill, action: !!(me || failed), link: `/dashboard/contracts/${c.id}${me ? '/mine' : ''}` }
}

export interface ContractListData extends DashboardChrome {
  tab: 'contract' | 'template'
  items: ContractSummary[]
  eventDraft?: string
  uploadOnly?: boolean
  ready: boolean
  /** Templates of teammates, and this user's teams. Only on the templates tab. */
  links?: TemplateLink[]
  shared?: Array<ContractListData['items'][number] & { owner: string; team: string }>
  teams?: Array<Pick<Team, 'id' | 'name'>>
  rule?: DeletionRule | null
  /** Contracts the rule deletes on the first day it works. */
  soon?: { at: number; count: number } | null
  error?: string
  notice?: string
}

function linkedEvents(links: TemplateLink[]): string {
  if (!links.length) return ''
  const event = (link: TemplateLink) => `<a href="/dashboard/event-types/${encodeURIComponent(link.eventId)}#contract">
    ${appIcon('bookings', 16)}<span>${escapeHtml(link.title)}</span><small>${link.timing === 'booked' ? 'On booking' : 'After meeting'}</small>
  </a>`
  return `<div class="ct-linked" role="group" aria-label="Connected event types">${links.slice(0, 2).map(event).join('')}
    ${links.length > 2 ? `<details><summary>${links.length - 2} more<span class="pu-sr"> connected event types</span></summary>${links.slice(2).map(event).join('')}</details>` : ''}</div>`
}

export function contractsPage(d: ContractListData): string {
  const template = d.tab === 'template'
  const upload = (primary: boolean) => `<form class="ct-upload" method="post" enctype="multipart/form-data" action="/dashboard/contracts${d.eventDraft ? `?eventDraft=${escapeHtml(d.eventDraft)}` : d.uploadOnly ? '?new=1' : ''}">
  ${csrfField(d.csrf)}<input type="hidden" name="kind" value="${d.tab}">
  ${d.eventDraft ? `<input type="hidden" name="eventDraft" value="${escapeHtml(d.eventDraft)}">` : ''}
  <label class="pu-btn${primary ? '' : ' pu-btn-ghost'}">${appIcon('plus', 18)}${d.uploadOnly ? 'Choose PDF' : template ? 'New template' : 'New contract'}<input class="pu-sr" type="file" name="file" accept="application/pdf" required data-submit></label>
  <noscript><button class="pu-btn" type="submit">Upload</button></noscript>
</form>`
  const scripts = `<script type="module" src="/daybound/contracts.js"></script>${d.eventDraft ? '<script type="module" src="/daybound/event-draft.js"></script>' : ''}`
  const title = template ? 'New template' : 'New contract'
  const art = `<div class="ct-paper" aria-hidden="true">${appIcon('contracts', 48)}</div>`
  if (d.uploadOnly) return dashboardShell(d, title, `${CSS}<section class="ct-home">
    ${d.eventDraft ? '<a data-event-cancel href="/dashboard">← Back to event</a>' : `<a href="/dashboard/contracts${template ? '?tab=templates' : ''}">← ${template ? 'Templates' : 'Contracts'}</a>`}
    <div class="ct-empty">${art}<h1>${title}</h1>
    <p>${template ? 'Start with a PDF. Add a booking guest and place their signature where it belongs.' : 'Start with a PDF. Choose who signs, place their fields and review before sending.'}</p>
    ${d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : ''}
    ${upload(true)}<p class="pu-help">PDF up to 10 MB · You can add more files later.</p>
    ${!template ? '<a href="/dashboard/contracts?tab=templates">Start from a template</a>' : d.eventDraft ? '<p class="pu-help">Return to your event after review. Nothing is sent now.</p>' : ''}
    </div></section>${scripts}`, { overview: true })
  const byTemplate = new Map<string, TemplateLink[]>()
  for (const link of d.links ?? []) {
    const events = byTemplate.get(link.templateId) ?? []
    events.push(link)
    byTemplate.set(link.templateId, events)
  }
  const row = (item: ContractSummary, from = '') => {
    const { contract: c, uses } = item
    const { state, names, detail, pill } = contractProgress(item, d.user)
    const team = d.teams?.find(t => t.id === c.teamId)?.name
    const links = byTemplate.get(c.id) ?? []
    // Usage includes private meetings on teammates' calendars. Never show their names.
    const count = Math.max(uses ?? 0, links.length)
    const usage = count ? `Connected to ${count} event type${count === 1 ? '' : 's'}` : 'Not connected'
    const recipients = template ? item.people.map(p => p.name || p.email || 'Booking guest').join(', ') : names
    const sub = [from || (team && `Shared with ${team}`), recipients || 'No recipients yet',
      template ? usage : detail, !template && c.bookingId ? 'From booking' : ''].filter(Boolean).join(' · ')
    const group = template ? `${count ? 'live' : 'own'}${from ? ' team' : ''}` : state
    const title = `<a href="/dashboard/contracts/${c.id}"><span class="ct-row-icon">${appIcon('contracts', 20)}</span><span><strong>${escapeHtml(c.title)}</strong><small>${escapeHtml(sub)}</small></span>${template ? '' : pill}</a>`
    if (!template) return `<li data-filter="${group}">${title}</li>`
    return `<li data-filter="${group}"><div class="ct-template">${title}${linkedEvents(links)}</div>
    <div class="ct-use"><form action="/dashboard/contracts/${c.id}/copy" method="post">${csrfField(d.csrf)}<input type="hidden" name="revision" value="${c.revision}"><input type="hidden" name="kind" value="contract"><button class="pu-btn pu-btn-ghost">Use template</button></form>
    <a class="pu-btn pu-btn-ghost" href="/dashboard/event-types?template=${c.id}">${appIcon('bookings', 16)}${links.length ? 'Connect another' : 'Connect to event'}</a></div></li>`
  }
  const filters = template ? [['live','Connected'],['own','Unconnected'],['team','From teammates']] :
    [['mine failed','Needs you'],['sent','Waiting'],['scheduled','Scheduled'],['completed files','Signed'],['draft','Drafts'],['declined expired voided','Closed']]
  const search = template ? 'Search templates, recipients or events' : 'Search by title or recipient'
  const tools = `<div class="ct-tools" hidden data-filters>
    <div class="ct-search">${appIcon('search', 18)}<input type="search" aria-label="${search}" placeholder="${search}"></div>
    <select aria-label="Filter ${template ? 'templates' : 'contracts'}"><option value="">All ${template ? 'templates' : 'contracts'}</option>${filters.map(([v, name]) => `<option value="${v}">${name}</option>`).join('')}</select>
    </div><p data-no-results hidden role="status">No matches. <button class="sg-link" type="button">Clear filters</button></p>`
  const shared = d.shared ?? []
  const any = d.items.length + shared.length > 0
  return dashboardShell(
    d, template ? 'Contract templates' : 'Contracts',
    `${CSS}<section class="ct-home">
<header><h1>Contracts</h1>${any ? upload(true) : ''}</header>
<nav class="ct-tabs" aria-label="Contracts"><a href="/dashboard/contracts"${template ? '' : ' aria-current="page"'}>Contracts</a><a href="/dashboard/contracts?tab=templates"${template ? ' aria-current="page"' : ''}>Templates</a></nav>
${d.ready ? '' : '<p class="pu-callout">Signing is not set up on this server yet: the seal certificate is missing. You can prepare contracts, but not send them.</p>'}
${d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : ''}${d.notice ? `<p class="pu-notice" role="status">${escapeHtml(d.notice)}</p>` : ''}
${any
  ? `${tools}<ul class="ct-list ct-library">${d.items.map((i) => row(i)).join('')}${shared.map((i) => row(i, `From ${i.owner}, ${i.team}`)).join('')}</ul>`
  : `<div class="ct-empty">${art}<h2>${template ? 'Reuse the same contract' : 'Get a contract signed'}</h2>
  <p>${template ? 'Set up an NDA or agreement once. Send it again in a minute, or let a meeting type send it for you.' : 'Upload a PDF, place the fields and send it. Everyone gets a sealed copy.'}</p>${upload(true)}<p class="pu-help">PDF, up to 10 MB</p></div>`}
${!template && (d.items.length || d.rule?.days) ? deletionForm(d) : ''}
</section>${scripts}`,
    { overview: true },
  )
}

function deletionForm(d: ContractListData): string {
  const rule = d.rule ?? null
  const count = d.soon?.count ?? 0
  return `<details class="ct-rule" id="deletion"${d.notice === 'Saved.' ? ' open' : ''}><summary>${appIcon('trash', 18)}<span>Delete finished contracts<small>${rule?.days ? `After ${deleteAfterText(rule.days)}` : 'Never'}</small></span></summary>
  <form method="post" action="/dashboard/contracts/deletion">${csrfField(d.csrf)}
  <label for="ct-days">Delete them after</label>
  <select id="ct-days" name="days"><option value="never">Never</option>${DELETE_AFTER_CHOICES.map((n) => `<option value="${n}"${rule?.days === n ? ' selected' : ''}>${deleteAfterText(n)}</option>`).join('')}</select>
  <p class="pu-help">Counted from the day a contract was signed by everyone, declined, cancelled or ran out. The signed PDFs go too, for you and the signers, cannot be brought back, and are no longer recognised by the check page. After a change nothing is deleted for 7 days.</p>
  ${count ? `<p class="ct-note">${count === 1 ? '1 contract' : `${count} contracts`} will be deleted on ${escapeHtml(formatInZone(d.soon!.at, d.user.tz, { day: 'numeric', month: 'long', year: 'numeric' }))}.</p>` : ''}
  <button class="pu-btn" type="submit">Save</button></form></details>`
}

export interface ContractEditorData extends DashboardChrome {
  full: FullContract
  ready: boolean
  usedBy: number
  bookingLabel?: string
  review?: boolean
  reviewIssues?: string[]
  connection?: {
    eventId: string
    title: string
    timing: 'booked' | 'after'
    revision: string
    replacing: boolean
    created: boolean
  }
  /** The teams a template can be shared with. */
  teams: Array<Pick<Team, 'id' | 'name'>>
}

export function contractEditorPage(d: ContractEditorData): string {
  const { contract: c, documents, recipients } = d.full
  const template = c.kind === 'template'
  const path = `/dashboard/contracts/${c.id}`
  const choice = (value: string | number, label: string, on: boolean) => `<option value="${value}"${on ? ' selected' : ''}>${label}</option>`
  const days = (options: number[], value: number | null, label: (n: number) => string) =>
    [...new Set(value ? [...options, value] : options)].sort((a, b) => a - b).map((n) => choice(n, label(n), n === value)).join('')
  const review = template ? 'Review template' : 'Review &amp; send'
  const event = d.connection
  const step = (key: string, title: string, index: number) =>
    `<button type="button" data-go="${key}"${index === 1 ? ' aria-current="step"' : ''}><span>${index}</span>${title}</button>`
  const heading = (key: string, title: string) => `<h1 tabindex="-1" data-heading="${key}">${title}</h1>`
  const revision = `<input type="hidden" name="revision" value="${c.revision}">`
  return dashboardShell(
    d, c.title,
    `${CSS}<link rel="stylesheet" href="/daybound/contract-editor.css">
<div class="ce" data-editor data-step="prepare">
<header class="ce-head">
  <a class="ce-exit" href="/dashboard/contracts${template ? '?tab=templates' : ''}" data-exit>${appIcon('back', 18)}<span>${template ? 'Templates' : 'Contracts'}</span></a>
  <nav aria-label="${template ? 'Template' : 'Contract'} steps">${step('prepare', 'Prepare', 1)}${step('place', 'Place fields', 2)}${step('review', review, 3)}</nav>
  <span class="ce-status" role="status" data-saved>Saved</span>
</header>
<div role="alert" data-problems class="pu-callout" hidden></div>
<noscript><p class="pu-callout">Turn on JavaScript to edit this ${template ? 'template' : 'contract'}.</p></noscript>
<div data-work>
<section data-stage="prepare" class="ce-layout">
  <div>
    ${heading('prepare', template ? 'Prepare template' : 'Prepare contract')}
    ${d.bookingLabel ? `<p class="ce-sub">For ${escapeHtml(d.bookingLabel)}</p>` : ''}
    ${c.reason ? `<p class="ct-note">${escapeHtml(c.reason)}</p>` : ''}
    <label for="ce-title">${template ? 'Template' : 'Contract'} title</label>
    <input id="ce-title" maxlength="150" value="${escapeHtml(c.title)}" data-k="title" required>
    <div class="ce-section-title"><h2>Documents</h2>
      <label class="ct-add" data-add-doc>${appIcon('plus', 16)}Add PDF<input class="pu-sr" type="file" accept="application/pdf"></label>
    </div>
    <ul class="ce-docs" data-doc-list></ul>
    <div class="ce-section-title"><h2>Recipients</h2>
      <fieldset class="ce-order" data-order hidden>
        <legend class="pu-sr">Signing order</legend>
        <label><input class="pu-sr" type="radio" name="signing-order" value="all" data-parallel${c.ordered ? '' : ' checked'}><span>${appIcon('teams', 16)}All at once</span></label>
        <label><input class="pu-sr" type="radio" name="signing-order" value="ordered" data-sequential${c.ordered ? ' checked' : ''}><span><svg width="18" height="16" viewBox="0 0 20 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="3" cy="8" r="2"/><path d="M5 8h8m-3-3 3 3-3 3"/><circle cx="17" cy="8" r="2"/></svg>In order</span></label>
      </fieldset>
    </div>
    <p class="ce-order-hint" data-order-hint aria-live="polite" hidden></p>
    <div data-people></div>
    <div data-undo role="status" hidden></div>
    <button class="ct-add" type="button" data-add-person>${appIcon('plus', 16)}Add recipient</button>
    <details class="ce-more" data-request-settings>
      <summary><span>Request files after signing<small data-request-summary></small></span>${appIcon('next', 16)}</summary>
      <p class="pu-help">After each person signs or approves, they’ll see a prompt to upload the files you assign to them. Only the sender can open the uploads.</p>
      <div data-uploads></div>
      <button class="ct-add" type="button" data-add-upload>${appIcon('plus', 16)}Request a file</button>
      <div data-retention hidden>
        <p class="pu-help">PDF, JPG or PNG, up to 10 MB each. You can track missing required files separately. Signatures are saved even if a file is missing.</p>
        <label for="ce-keep">Delete uploaded files after</label>
        <select id="ce-keep" data-k="uploadKeepDays">${UPLOAD_KEEP_CHOICES.map((n) => choice(n, `${n} days`, c.uploadKeepDays === n)).join('')}</select>
        <p class="pu-help">Daybound deletes each file automatically, counting from the day it’s uploaded. The signed PDF stays separate.</p>
      </div>
    </details>
    ${template && d.teams.length
      ? `<details class="ce-more"${c.teamId ? ' open' : ''}><summary>Share template with a team${appIcon('next', 16)}</summary>
      <select aria-label="Who can use this template" data-share>${choice('', 'Only me', !d.teams.some((t) => t.id === c.teamId))}${d.teams.map((t) => choice(escapeHtml(t.id), `Everyone in ${escapeHtml(t.name)}`, t.id === c.teamId)).join('')}</select>
      <p class="pu-help">Teammates can open it, send it and connect it to event types. Only you can change it.</p>
    </details>` : ''}
    <details class="ce-more ce-delete"><summary>Delete this ${template ? 'template' : 'draft'}${appIcon('next', 16)}</summary>
      <form method="post" action="${path}/delete" data-delete>${csrfField(d.csrf)}${revision}<p>This permanently removes the ${template ? 'template' : 'draft'} and its PDFs.</p><button class="pu-btn pu-btn-danger" type="submit">Delete permanently</button></form>
    </details>
  </div>
  <aside class="ce-summary">
    <h2>${template ? 'Template setup' : 'Contract setup'}</h2>
    <ul data-checks></ul>
    <p class="pu-help">Each signer needs a signature field. Approvers can review without signing. Copy recipients get the finished PDF.</p>
    <button class="pu-btn" type="button" data-go="place">Place fields ${appIcon('next', 16)}</button>
  </aside>
</section>
<section data-stage="place" class="ce-canvas" hidden>
  <div class="ce-tools">
    <div class="ce-section-title">
      ${heading('place', 'Place fields')}
      <button class="pu-btn" type="button" data-go="review">${review} ${appIcon('next', 16)}</button>
    </div>
    <nav class="ce-jump" aria-label="Documents" hidden data-jump>
      <h2>Documents</h2>
      <div data-doc-links></div>
    </nav>
    <div class="ce-assign">
      <label for="ce-for">Assign to</label><select id="ce-for" data-for></select>
    </div>
    <div class="ce-kinds" data-kinds></div>
    <p class="pu-help" role="status" data-hint>Choose a field, then tap the PDF to place it.</p>
    <div data-field hidden></div>
    <div data-unfinished class="ce-unfinished" hidden></div>
    <div class="ce-by-person"><h2>Fields by recipient</h2><ul data-progress></ul></div>
  </div>
  <div class="ce-paper">
    <div data-docs></div>
  </div>
</section>
<section data-stage="review" class="ce-layout" hidden>
  <div>
    ${heading('review', review)}
    <p class="ce-sub" data-summary></p>
    ${event ? `<section class="ce-event" aria-labelledby="ce-event-title">
      <div class="ce-event-row">
        <span aria-hidden="true">${appIcon('bookings', 20)}</span>
        <div><small>${event.created ? 'Event type created' : 'Selected event type'}</small><h2 id="ce-event-title">${escapeHtml(event.title)}</h2></div>
        <button type="button" class="sg-link" data-change-event>Change</button>
      </div>
      <label for="ce-timing">Send the contract</label>
      <select id="ce-timing" aria-describedby="ce-when">
        ${choice('booked', 'Right after booking', event.timing === 'booked')}
        ${choice('after', 'When the meeting ends', event.timing === 'after')}
      </select>
      <p class="pu-help" id="ce-when" aria-live="polite" data-when></p>
      ${event.replacing ? '<p class="pu-callout">Connecting will replace the contract currently linked to this event type.</p>' : ''}
    </section>` : ''}
    <div class="ce-section-title"><h2>Recipients</h2><button class="sg-link" type="button" data-go="prepare">Edit recipients</button></div>
    <p class="pu-help" data-sequence></p>
    <ul class="ce-recipients" data-reviewed></ul>
    <div class="ce-section-title"><h2>Delivery</h2></div>
    <label for="ce-message">Message in the email <span class="db-optional">(optional)</span></label>
    <textarea id="ce-message" rows="3" maxlength="1000" data-k="message" placeholder="Add a note for your recipients">${escapeHtml(c.message)}</textarea>
    <div class="ce-pair">
      <label>Deadline<select data-k="deadlineDays">${choice('', 'None', !c.deadlineDays)}${days([3, 7, 14, 30, 60, 90], c.deadlineDays, (n) => `${n} day${n === 1 ? '' : 's'} after sending`)}</select></label>
      <label>Reminders<select data-k="remindDays">${choice('', 'Never', !c.remindDays)}${days([1, 2, 3, 5, 7], c.remindDays, (n) => n === 1 ? 'Every day' : `Every ${n} days`)}</select></label>
    </div>
    <details class="ce-more"${c.paymentUrl ? ' open' : ''}><summary>Payment after signing${appIcon('next', 16)}</summary>
      <label for="ce-pay">Payment link</label><input id="ce-pay" type="url" maxlength="1000" placeholder="https://buy.stripe.com/…" value="${escapeHtml(c.paymentUrl)}" data-k="paymentUrl">
      <p class="pu-help">Use a Stripe or PayPal link. Signers get a Pay now button after signing. Daybound cannot see if they paid.</p>
    </details>
    <p class="pu-help">This uses a simple electronic signature. Check whether your agreement requires a stronger signature or paper.</p>
  </div>
  <aside class="ce-summary">
    <h2 data-ready></h2>
    <ul data-issues></ul>
    <ul class="ce-review-docs">${documents.map((doc) => `<li>${appIcon('contracts', 18)}<span>${escapeHtml(doc.name)}</span><small>${pageCount(doc)}</small></li>`).join('')}</ul>
    <button class="sg-link" type="button" data-go="place">Review fields</button>
    ${d.ready ? '' : '<p class="pu-callout">Sending is unavailable until your server has a seal certificate. You can still prepare drafts.</p>'}
    ${template ? `<p class="pu-help" data-connect-info></p>
    <button type="button" class="pu-btn" data-connect disabled>${event ? event.replacing ? 'Replace &amp; finish' : 'Connect &amp; finish' : 'Connect to event type'}</button>
    ${event ? '<button type="button" class="pu-btn pu-btn-ghost" data-skip-event>Finish without connecting</button>' : `<form method="post" action="${path}/copy" data-copy>${csrfField(d.csrf)}${revision}<input type="hidden" name="kind" value="contract"><button class="pu-btn pu-btn-ghost" data-flush disabled>Use template</button></form>
    <p class="pu-help">Use template creates a draft for a one-time send. No email goes out yet.</p>`}`
      : `<button class="pu-btn" type="button" data-send disabled>Send now</button>
    <button class="pu-btn pu-btn-ghost" type="button" data-later disabled>Send later</button>`}
  </aside>
</section>
</div>
<dialog class="ce-dialog" data-later-dialog aria-labelledby="ce-schedule"><form method="dialog"><h2 id="ce-schedule">Send later</h2><label for="ce-at">Date and time (your local time)</label><input id="ce-at" type="datetime-local" required>
  <div class="sg-actions"><button class="pu-btn pu-btn-ghost" value="cancel" formnovalidate>Cancel</button><button class="pu-btn" type="submit" value="schedule" data-later-ok>Schedule</button></div></form></dialog>
<dialog class="ce-dialog" data-confirm aria-labelledby="ce-confirm-title">
  <form method="dialog"><h2 id="ce-confirm-title"></h2><p data-consequence></p>
    <label data-transfer>Assigned items<select></select></label>
    <div class="sg-actions"><button class="pu-btn pu-btn-ghost" value="cancel" autofocus formnovalidate>Cancel</button><button class="pu-btn" value="change" data-confirm-change>Change</button></div>
  </form>
</dialog>
${island('ce-data', {
  id: c.id, path, csrf: d.csrf, template, ready: d.ready, revision: c.revision, kinds: FIELD_KINDS, limits: { people: MAX_RECIPIENTS, fields: MAX_FIELDS, documents: MAX_DOCUMENTS },
  review: d.review, reviewIssues: d.reviewIssues,
  connection: event && { eventId: event.eventId, revision: event.revision },
  me: { name: d.user.name.trim(), email: d.user.email },
  recipients: recipients.map((r) => ({ id: r.id, role: r.role, name: r.name, email: r.email, auth: r.auth, hasCode: r.accessHash !== null })),
  fields: c.fields, uploads: c.uploads,
  documents: documents.map((x) => ({ id: x.id, name: x.name, pages: x.pages, url: `${path}/file/${x.id}` })),
})}
<script type="module" src="/daybound/contract-editor.js"></script>
</div>`,
    { detail: true },
  )
}

export interface ContractPageData extends DashboardChrome {
  full: FullContract
  events: ContractEvent[]
  uploads: SignerUpload[]
  deletesAt: number | null
  download?: boolean
  notice?: string
  error?: string
}

const DID: Record<ContractEvent['kind'], string> = {
  created: 'Created', scheduled: 'Scheduled for', sent: 'Sent', notified: 'Link emailed to', viewed: 'Opened by', code_sent: 'Code emailed to', code_ok: 'Code entered by', signed: 'Signed by',
  approved: 'Approved by', declined: 'Declined by', corrected: 'Details corrected', reminded: 'Reminder emailed', uploaded: 'File uploaded by', upload_opened: 'Uploaded file opened by',
  upload_deleted: 'Uploaded file deleted', completed: 'Completed', voided: 'Cancelled by', expired: 'Deadline passed',
}

/** Render downloads as ordinary, named links. The viewer enhances these same private files. */
function contractDocuments(d: ContractPageData, path: string) {
  const { contract: c, documents } = d.full
  const completed = c.status === 'completed'
  const signatures = completed ? c.fields.filter(f => f.kind === 'signature' && documents.some(doc => doc.id === f.documentId && doc.sealedKey)) : []
  const files = documents.map(doc => {
    const marks = signatures.filter(f => f.documentId === doc.id).sort((a, b) => a.page - b.page || a.y - b.y)
    return { id: doc.id, name: doc.name, url: `${path}/file/${doc.id}`, pages: doc.pages, start: marks[0]?.page ?? 0 }
  })
  const first = Math.max(0, files.findIndex(file => signatures.some(f => f.documentId === file.id)))
  const preview = files[first]
  const download = (href: string, label: string) => `<a class="pu-btn pu-btn-ghost" href="${href}" download aria-label="Download ${escapeHtml(label)}">${appIcon('download')} Download</a>`
  const count = (doc: ContractDocument) => `${completed && doc.sealedKey ? 'Sealed copy' : c.status === 'sealing' ? 'Sealing in progress' : c.status === 'scheduled' ? 'Scheduled copy' : 'As sent, not signed yet'} · ${pageCount(doc)}`
  const downloads = `<section class="cd-downloads">
    <h2>Documents</h2>
    <ul>${files.map((file, i) => `<li>
      <a class="cd-file" href="${file.url}#page=${file.start + 1}" data-preview="${i}" aria-label="Preview ${escapeHtml(file.name)}">
        ${appIcon('contracts', 22)}<span>${escapeHtml(file.name)}<small>${count(documents[i]!)}</small></span>
      </a>
      ${download(file.url + '?download=1', file.name + ' PDF')}
    </li>`).join('')}
    ${c.certificateKey ? `<li>
      <div class="cd-file">${appIcon('admin', 22)}<span>Signing certificate<small>Who signed, when and how</small></span></div>
      ${download(path + '/certificate', 'signing certificate')}
    </li>` : ''}</ul>
    ${completed ? '<a class="cd-check" href="/s/check">Check a sealed PDF' + appIcon('next', 14) + '</a>' : ''}
  </section>`
  const uploads = c.uploads.length ? `<section class="cd-uploads"><h2>Files from signers</h2><ul>${c.uploads.map(request => {
    const who = d.full.recipients.find(r => r.id === request.recipientId)
    const got = d.uploads.find(u => u.requestId === request.id && u.recipientId === request.recipientId)
    const info = !got ? 'Not yet' : got.deletedAt ? `Deleted ${when(got.deletedAt, d.user.tz)}` : `${bytesText(got.size)} · Deletes ${when(got.deleteAt, d.user.tz)}`
    return `<li><div class="cd-file">${appIcon(!got ? 'availability' : got.deletedAt ? 'trash' : 'tick', 20)}<span>${escapeHtml(request.label)}<small>${escapeHtml(who?.name ?? '')}</small>${request.description ? `<small>${escapeHtml(request.description)}</small>` : ''}<small>${escapeHtml(info)}</small></span></div>
      ${got && !got.deletedAt ? download(`${path}/uploads/${got.id}`, request.label) : ''}</li>`
  }).join('')}</ul></section>` : ''
  const reader = preview ? `<section class="cd-reader" aria-label="Document preview" tabindex="-1">
    <div class="cd-bar">
      <span class="cd-name" data-name>${escapeHtml(preview.name)}</span>
      <div class="cd-pager" hidden>
        <button type="button" data-prev aria-label="Previous page">${appIcon('next')}</button>
        <span data-page role="status" aria-atomic="true"></span>
        <button type="button" data-next aria-label="Next page">${appIcon('next')}</button>
      </div>
      <a data-open href="${preview.url}#page=${preview.start + 1}" target="_blank" rel="noopener" title="Open PDF in a new tab" aria-label="Open PDF in a new tab">${appIcon('expand')}</a>
    </div>
    <div class="cd-stage">
      <a class="pu-btn" href="${preview.url}#page=${preview.start + 1}" data-open-fallback>Open PDF ${appIcon('preview')}</a>
      <div data-sheets hidden></div>
    </div>
    ${island('cd-data', { files, first })}
    <script type="module" src="/daybound/contract-detail.js"></script>
  </section>` : ''
  return { reader, downloads, uploads, signatures }
}

function contractActivity(d: ContractPageData) {
  const list = (events: ContractEvent[]) => `<ol>${events.map(e => {
    const actor = ['created', 'sent', 'scheduled', 'completed', 'expired', 'upload_deleted'].includes(e.kind) ? '' : e.actor
    return `<li data-event="${escapeHtml(e.kind)}"><span>${escapeHtml(DID[e.kind] ?? e.kind)} ${escapeHtml(actor)}</span>
      ${e.detail ? `<small>${escapeHtml(e.detail)}</small>` : ''}
      <time datetime="${new Date(e.at).toISOString()}">${escapeHtml(when(e.at, d.user.tz))}</time></li>`
  }).join('')}</ol>`
  const recent = [...d.events].reverse()
  return `<section class="cd-activity">
    <h2>Activity</h2>${list(recent.slice(0, 4))}
    ${recent.length > 4 ? `<details><summary>Earlier activity (${recent.length - 4}) ${appIcon('next', 15)}</summary>${list(recent.slice(4))}</details>` : ''}
  </section>`
}

const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`

export function contractPage(d: ContractPageData): string {
  const { contract: c, documents, recipients } = d.full
  const path = `/dashboard/contracts/${c.id}`
  const tz = d.user.tz
  const turn = new Set(currentTurn(c, recipients).map((r) => r.id))
  const post = (action: string, body: string) => `<form method="post" action="${path}/${action}">${csrfField(d.csrf)}<input type="hidden" name="revision" value="${c.revision}">${body}</form>`
  const state = (r: Recipient) =>
    r.status === 'done' ? `${r.role === 'approver' ? 'Approved' : 'Signed'} ${when(r.doneAt!, tz)}` : r.status === 'declined' ? 'Declined'
      : c.status === 'scheduled' ? 'Scheduled' : c.status !== 'sent' ? 'Did not act' : !turn.has(r.id) ? 'Waits for the others' : r.viewedAt ? `Opened ${when(r.viewedAt, tz)}` : r.notifiedAt ? `Emailed ${when(r.notifiedAt, tz)}` : 'Email on its way'
  const mine = recipients.find(r => turn.has(r.id) && r.email === d.user.email.toLowerCase())
  const completed = c.status === 'completed'
  const missing = completed && c.uploads.some(u => u.required && !d.uploads.some(s => s.requestId === u.id && s.recipientId === u.recipientId))
  const { reader, downloads, uploads, signatures } = contractDocuments(d, path)
  const hasBundle = completed && c.certificateKey && documents.length > 0 && documents.every(doc => doc.sealedKey)
  const inOrder = c.ordered ? recipients.filter(acts).sort((a, b) => a.position - b.position).map(r => r.id) : []
  const role = (r: Recipient) => {
    if (r.role === 'copy') return 'Gets a copy'
    const word = r.role === 'approver' ? 'Approves' : 'Signs'
    return inOrder.length > 1 ? `${word} · ${ordinal(inOrder.indexOf(r.id) + 1)} of ${inOrder.length}` : word
  }
  const people = recipients.map(r => {
    const mark = r.status === 'done' && signatures.find(f => f.recipientId === r.id)
    const doc = mark ? documents.findIndex(doc => doc.id === mark.documentId) : -1
    const initials = r.name.split(/\s+/).filter(Boolean).slice(0, 2).map(n => Array.from(n)[0]).join('')
    return `<li>
      <span class="cd-avatar" aria-hidden="true">${escapeHtml(initials)}${r.status === 'done' ? appIcon('tick', 16) : ''}</span>
      <div><strong>${escapeHtml(r.name)}</strong> <span class="cd-role">${role(r)}</span><small>${escapeHtml(r.email)}</small>
        ${r.role === 'copy' ? '' : `<span class="cd-state">${escapeHtml(state(r))}</span>`}
        ${mark && doc >= 0 ? `<a href="${path}/file/${mark.documentId}#page=${mark.page + 1}" data-preview="${doc}" data-mark="${[mark.page, mark.x, mark.y, mark.w, mark.h].join(',')}">Show signature${appIcon('preview', 14)}</a>` : ''}
      </div>
      ${c.status === 'sent' && r.status !== 'done'
        ? `<details><summary>Correct</summary>${post('correct', `<input type="hidden" name="person" value="${r.id}"><label><span>Name</span><input name="name" maxlength="100" required value="${escapeHtml(r.name)}"></label><label><span>Email</span><input name="email" type="email" maxlength="254" required value="${escapeHtml(r.email)}"></label><p class="pu-help">The old link stops working and a new one is emailed.</p><button class="pu-btn">Save and send again</button>`)}</details>`
        : ''}</li>`
  }).join('')
  return dashboardShell(
    d, c.title,
    `${CSS}<link rel="stylesheet" href="/daybound/contract-detail.css">
<section class="cd-detail">
  <div class="cd-top"><a href="/dashboard/contracts">${appIcon('back')} Contracts</a>
  ${c.bookingId ? `<a href="/dashboard/bookings/${encodeURIComponent(c.bookingId)}#contract">${appIcon('bookings')} View booking</a>` : ''}</div>
  <header>
    <div>
      <h1>${escapeHtml(c.title)}</h1>
      <div class="cd-meta">
        ${completed ? `<span class="cd-complete">${appIcon('tick', 20)} Signed by everyone</span>` : contractStatus(c)}
        ${c.finishedAt ? `<time datetime="${new Date(c.finishedAt).toISOString()}">${escapeHtml(when(c.finishedAt, tz))}</time>` : ''}
        ${c.status === 'sent' && c.expiresAt ? `<span>Deadline ${escapeHtml(when(c.expiresAt, tz))}</span>` : ''}
      </div>
    </div>
    ${hasBundle ? `<div class="cd-bundle">
      <a class="pu-btn" href="${path}/download.zip" download data-download-all aria-describedby="cd-contents">${appIcon('download', 20)} Download all (.zip)</a>
      <small id="cd-contents">${documents.length === 1 ? 'One signed PDF' : `${documents.length} signed PDFs`} and the signing certificate</small>
    </div>${d.download ? AUTO_DOWNLOAD : ''}` : ''}
  </header>
  ${d.notice ? `<p class="pu-notice" role="status">${escapeHtml(d.notice)}</p>` : ''}${d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : ''}
  ${missing ? '<p class="ct-note">Required files are still outstanding.</p>' : ''}
  ${c.reason ? `<p class="ct-note">${escapeHtml(c.reason)}</p>` : ''}
  ${c.status === 'scheduled' ? `<div class="ct-note ct-line"><span>Goes out ${escapeHtml(when(c.sendAt!, tz))}</span>${post('unschedule', '<button class="pu-btn pu-btn-ghost">Back to draft</button>')}</div>` : ''}
  ${mine ? `<div class="ct-note ct-line"><span>It is your turn to ${mine.role === 'approver' ? 'approve' : 'sign'}.</span><a class="pu-btn" href="${path}/mine">Open</a></div>` : ''}
  <div class="cd-layout">
    ${reader}
    <div class="cd-info">
      ${downloads}
      <section class="cd-people"><h2>People</h2><ul>${people}</ul>
        ${c.status === 'sent' || missing ? post('remind', '<button class="pu-btn pu-btn-ghost">Send a reminder now</button>') : ''}
      </section>
      ${uploads}
      ${contractActivity(d)}
      <section class="cd-manage">
        ${d.deletesAt ? `<p class="pu-help">Deletes itself on ${escapeHtml(formatInZone(d.deletesAt, tz, { day: 'numeric', month: 'long', year: 'numeric' }))}. <a href="/dashboard/contracts#deletion">Change</a></p>` : ''}
        <details><summary>Manage contract ${appIcon('next')}</summary>
          ${post('copy', '<input type="hidden" name="kind" value="contract"><button class="pu-btn pu-btn-ghost">Copy to a new draft</button>')}
          ${post('copy', '<input type="hidden" name="kind" value="template"><button class="pu-btn pu-btn-ghost">Save as a template</button>')}
          ${c.status === 'sent' || c.status === 'scheduled' ? `<details><summary>Cancel this contract</summary>${post('void', '<label><span>Reason, for the people you sent it to</span><textarea name="reason" rows="2" maxlength="500"></textarea></label><button class="pu-btn pu-btn-danger">Cancel contract</button>')}</details>` : ''}
          ${!['sent', 'sealing'].includes(c.status) ? `<details><summary>Delete</summary>${post('delete', `<p class="pu-help">This deletes the files too${completed ? ', for everyone. Download the sealed copy and certificate first' : ''}. It cannot be undone.</p><button class="pu-btn pu-btn-danger">Delete</button>`)}</details>` : ''}
        </details>
      </section>
    </div>
  </div>
</section>`,
  )
}

/** Editing a connected template creates a new draft. Live events keep their reviewed version. */
type LiveTemplate = { count: number; links: TemplateLink[]; teams: Team[] }
export function sharedTemplatePage(d: DashboardChrome & { full: FullContract } & ({ owner: string; live?: never } | { live: LiveTemplate; owner?: never })): string {
  const { contract: c, documents, recipients } = d.full
  const path = `/dashboard/contracts/${c.id}`
  const copy = (kind: string, label: string, quiet = '') => `<form method="post" action="${path}/copy">${csrfField(d.csrf)}<input type="hidden" name="revision" value="${c.revision}"><input type="hidden" name="kind" value="${kind}"><button class="pu-btn${quiet}">${label}</button></form>`
  const live = d.live
  const sharing = live?.teams.length ? `<section class="pu-card"><h2>Share template</h2>
    <form method="post" action="${path}/share">${csrfField(d.csrf)}<input type="hidden" name="live" value="1">
    <select name="team" aria-label="Share template with"><option value="">Only me</option>${live.teams.map(t => `<option value="${escapeHtml(t.id)}"${t.id === c.teamId ? ' selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}</select>
    ${c.teamId ? '<p class="pu-help">Removing access stops teammates from using this template for automatic sends.</p>' : ''}
    <button class="pu-btn pu-btn-ghost">Save sharing</button></form></section>` : ''
  const role = { signer: 'Signs', approver: 'Approves', copy: 'Gets a copy' }
  return dashboardShell(
    d, c.title,
    `${CSS}<section class="ct-one">
<p class="pu-muted"><a href="/dashboard/contracts?tab=templates">&larr; Templates</a></p>
<header><h1>${escapeHtml(c.title)}</h1></header>
${live ? `<div class="ct-note"><strong>Live on ${live.count} event type${live.count === 1 ? '' : 's'}</strong>
<p>Edit a copy, then connect it to replace this version. Until then, bookings keep using this template.</p>
${live.links.map(t => `<p><a href="/dashboard/event-types/${encodeURIComponent(t.eventId)}#contract">${escapeHtml(t.title)}</a> · ${t.timing === 'booked' ? 'On booking' : 'After meeting'}</p>`).join('')}</div>` :
`<p>${escapeHtml(d.owner)} shares this template with you.</p>`}
<div class="ct-cols"><div>
  <section class="pu-card"><h2>People</h2><ul class="ct-people">${recipients.map((r) => `<li><div><strong>${escapeHtml(r.name || 'Filled in when used')}</strong><small>${escapeHtml(r.email)}</small></div><span>${role[r.role]}</span></li>`).join('')}</ul></section>
  <section class="pu-card"><h2>Files</h2><ul class="sg-files">${documents.map((x) => `<li><a href="${path}/file/${x.id}?download=1">${appIcon('contracts', 20)}<span>${escapeHtml(x.name)}<small>${pageCount(x)}</small></span></a></li>`).join('')}</ul></section>
</div><div>
  <section class="pu-card ct-actions"><h2>Use it</h2>${copy('contract', 'Use template')}
  <a class="pu-btn pu-btn-ghost" href="/dashboard/event-types?template=${c.id}">Connect to event</a>
  ${copy('template', live ? 'Edit a copy' : 'Save my own copy', ' pu-btn-ghost')}</section>${sharing}
</div></div></section>`,
  )
}

// ---------------------------------------------------------------------------
// In other pages: a meeting type's rule, a booking's contract
// ---------------------------------------------------------------------------

export interface EventContractData {
  templates: Array<{ id: string; title: string; problem: string | null; shared: boolean; revision: number; guestRole?: Recipient['role'] }>
  rule: ContractRule | null
  /** The rule belongs to a teammate. Keep their template private. */
  others: boolean
  ready: boolean
  enabled: boolean
  selected: string
  timing: ContractRule['timing']
  dirty: boolean
  error?: string
  saved?: boolean
}

export function eventContractRow(d: EventContractData): string {
  const chosen = d.templates.find(t => t.id === d.selected)
  const keeping = d.others && d.selected === 'keep'
  const guestAction = (role?: Recipient['role']) => role === 'copy' ? 'The guest gets the finished PDF by email once everyone has signed. Other recipients sign.' :
    role === 'approver' ? 'The guest gets an email to review and approve the contract. Other recipients sign.' :
    'The guest gets an email to sign. Their name and email come from the booking.'
  const summary = !d.enabled ? 'Email guests a document to sign' : keeping ? 'On, set up by a teammate' :
    chosen ? `Sends ${escapeHtml(chosen.title)} ${d.timing === 'after' ? 'after the meeting' : 'right after booking'}` : 'Choose a template to get started'
  const options = d.templates.map(t => `<option value="${escapeHtml(t.id)}"${t.id === d.selected ? ' selected' : ''}
        data-title="${escapeHtml(t.title)}" data-problem="${escapeHtml(t.problem ?? '')}" data-action="${guestAction(t.guestRole)}"${t.shared ? ' data-shared' : ''}>${escapeHtml(t.title)} · ${t.problem ? 'Needs setup' : 'Ready'}${t.shared ? ' · Shared' : ''}</option>`)
  return `<section class="ev-row ev-contract" id="contract" aria-labelledby="contract-title">
  <input type="hidden" name="contractSettings" value="1">
  <label class="pu-switch" for="sendContract">
    ${appIcon('contracts', 20)}
    <span><span id="contract-title">Send contract</span><small data-contract-summary>${summary}</small></span>
    <input class="pu-switch-input" id="sendContract" name="sendContract" type="checkbox" value="1" aria-labelledby="contract-title" aria-controls="contract-config"${d.enabled ? ' checked' : ''}>
    <span class="pu-switch-track" aria-hidden="true"><span class="pu-switch-thumb"></span></span>
  </label>
  ${d.error ? `<p class="pu-err" data-contract-error role="alert">${escapeHtml(d.error)}</p>` : ''}
  ${d.saved ? '<p class="pu-notice" role="status">Saved.</p>' : ''}
  <fieldset id="contract-config">
    <legend>Contract settings</legend>
    ${d.ready ? '' : '<p class="ev-example">You can prepare a template here. Sending needs a signing certificate on this server.</p>'}
    ${d.dirty && chosen ? `<p class="ev-contract-ready">${appIcon('info', 16)}${d.rule && (d.others || d.rule.templateId !== chosen.id) ? 'Saving will replace the current contract for this event type.' : 'Save this event type to connect your template.'}</p>` : ''}
    <div>
      <label for="ct-template">Template</label>
      <select id="ct-template" name="template" aria-describedby="ct-readiness">
        <option value="">${d.templates.length || d.others ? 'Choose a template' : 'No templates yet'}</option>
        ${d.others ? `<option value="keep"${keeping ? ' selected' : ''}>Your teammate&rsquo;s template</option>` : ''}
        ${options.join('')}
      </select>
      <p class="pu-help" id="ct-readiness" aria-live="polite">${chosen?.problem ? escapeHtml(chosen.problem) : chosen ? guestAction(chosen.guestRole) : !d.templates.length && !keeping ? 'Start with a PDF, like an NDA. Add a signature field for the booking guest.' : 'The guest’s name and email come from the booking.'}</p>
      <div class="ev-contract-actions">
        <a href="/dashboard/contracts?tab=templates&amp;new=1" target="_blank" rel="noopener" data-new-template>${appIcon('plus', 16)}Create template</a>
        <a href="${chosen ? `/dashboard/contracts/${encodeURIComponent(chosen.id)}` : '/dashboard/contracts?tab=templates'}" target="_blank" rel="noopener" data-edit-template${chosen ? '' : ' hidden'}>View template</a>
      </div>
    </div>
    <div>
      <label for="ct-timing">Send it</label>
      <select id="ct-timing" name="timing">
        <option value="booked"${d.timing === 'booked' ? ' selected' : ''}>Right after booking</option>
        <option value="after"${d.timing === 'after' ? ' selected' : ''}>When the meeting ends</option>
      </select>
      <p class="pu-help" data-when="booked">Only new bookings get this contract.</p>
      <p class="pu-help" data-when="after">This includes existing bookings that haven’t ended yet. You can stop a send on the individual booking.</p>
    </div>
  </fieldset>
</section>`
}

export interface BookingContractData {
  /** What is planned for this meeting, when a rule covers it and nothing has happened yet. */
  planned: { timing: 'booked' | 'after' } | null
  send: { status: 'sending' | 'sent' | 'stopped' | 'failed'; reason: string } | null
  contracts: Contract[]
  templates?: Array<{ id: string; title: string; shared: boolean }>
  changed?: boolean
}

export function bookingContractSection(d: BookingContractData, path: string, csrf: string): string {
  if (!d.planned && !d.send && !d.contracts.length && !d.templates) return ''
  const prepare = !d.templates ? '' : !d.templates.length ?
    '<p class="pu-help">Use a template with a booking guest to prepare a contract for this meeting.</p><a class="pu-btn pu-btn-ghost" href="/dashboard/contracts?tab=templates">View templates</a>' :
    `<form class="ct-prepare" method="post" action="${path}/contract">${csrfField(csrf)}
      <input type="hidden" name="do" value="draft"><label>Template<select name="template" required>
      ${d.templates.length > 1 ? '<option value="">Choose a template</option>' : ''}
      ${d.templates.map(t => `<option value="${t.id}">${escapeHtml(t.title)}${t.shared ? ' · Shared' : ''}</option>`).join('')}</select></label>
      <p class="pu-help">We’ll fill in your guest’s details. Review the draft before sending.</p>
      <button class="pu-btn pu-btn-ghost">Prepare contract</button></form>`
  const button = (what: string, label: string) => `<form method="post" action="${path}/contract">${csrfField(csrf)}<input type="hidden" name="do" value="${what}"><button class="pu-btn pu-btn-ghost" type="submit">${label}</button></form>`
  const note =
    d.send?.status === 'stopped' ? `<p>No contract goes out for this meeting. ${escapeHtml(d.send.reason)}</p>${button('resume', 'Send it after all')}`
      : d.send?.status === 'failed' ? `<p class="pu-err">The contract was not sent. ${escapeHtml(d.send.reason)}</p>${button('resume', 'Try again')}`
        : d.send?.status === 'sending' ? '<p>The contract is on its way.</p>'
          : d.planned ? `<p>The contract goes out ${d.planned.timing === 'after' ? 'when the meeting ends' : 'in a few minutes'}.</p>${button('stop', 'Do not send it')}` : ''
  return `<section class="pu-card" id="contract"><h2>Contract</h2>${CSS}
  ${d.changed ? '<p class="pu-err">That template or booking changed. Review the available options.</p>' : ''}${prepare}
  ${d.send?.status === 'sent' && !d.contracts.length ? '<p>A contract was sent for this meeting.</p>' : ''}${d.contracts.length ? `<ul class="sg-files">${d.contracts.map((c) => `<li><a href="/dashboard/contracts/${c.id}">${appIcon('contracts', 20)}<span>${escapeHtml(c.title)}</span>${contractStatus(c)}</a></li>`).join('')}</ul>` : ''}${note}
</section>`
}

