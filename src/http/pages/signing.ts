/**
 * Contract pages: the signer's, the public check, and the host's three (list,
 * editor, contract). The PDF itself is drawn in the browser by pdf.js
 * (assets/daybound/contract-pdf.js), from the exact bytes that get sealed.
 */

import { appIcon } from './dashboard-icons.js'
import type { DashboardChrome } from './dashboard.js'
import type { TemplateLink } from '../../ports.js'
import { csrfField, dashboardShell as frame } from './dashboard.js'
import { avatarHtml, logoHtml, errorPage, escapeHtml, shellFoot, shellHead } from './booking.js'
import type { Team, User } from '../../core/domain/types.js'
import { formatInZone } from '../../core/time/zone.js'
import {
  DELETE_AFTER_CHOICES, FIELD_KINDS, MAX_DOCUMENTS, MAX_FIELDS, MAX_RECIPIENTS, UPLOAD_KEEP_CHOICES, acts, consentText, currentTurn, deleteAfterText, maxChars,
  type Contract, type ContractDocument, type ContractEvent, type ContractRule, type ContractStatus, type DeletionRule, type FullContract, type Recipient, type SignerUpload,
} from '../../core/domain/signing.js'

/** Data for a page's script. `<` escaped, so no text can close the tag. */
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
  notice?: string
  error?: string
}

/** The zip button; with `start`, it presses itself once. */
const downloadAll = (href: string, start?: boolean) =>
  `<p><a class="pu-btn" href="${href}" data-download-all>Download all (zip)</a></p>${start ? '<script type="module" src="/daybound/contract-download.js"></script>' : ''}`

const guestHead = (title: string, brandName: string) => shellHead({ title, brandName }) + CSS

export function signMessagePage(d: { brandName: string; title: string; text: string }): string {
  return guestHead(d.title, d.brandName) + errorPage(d.title, d.text) + shellFoot()
}

const from = (d: SignPageData) => {
  const logo = d.sender.bookingLogoKey
  const ink = d.sender.bookingAccent
  const colour = ink && /^#[0-9a-f]{6}$/i.test(ink) ? `<style>.sg-from{--sender-ink:${ink}}</style>` : ''
  const name = d.sender.name.trim() || d.sender.email
  return `${colour}<div class="sg-from">${logo ? logoHtml({ key: logo, name, size: 40, alt: '' }) : avatarHtml({ key: d.sender.avatarKey, name, size: 40, alt: '' })}<p><strong>${escapeHtml(name)}</strong><span>${escapeHtml(d.sender.company || d.sender.email)}</span></p></div>`
}

export function signCodePage(d: SignPageData & { sent: boolean }): string {
  const path = `/s/${d.token}/code${d.download ? '?download=1' : ''}`
  const byEmail = d.me.auth === 'email'
  const input = byEmail
    ? '<input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required autofocus>'
    : '<input id="code" name="code" type="password" autocomplete="off" maxlength="40" required autofocus>'
  const error = d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : ''
  return (
    guestHead(d.full.contract.title, d.brandName) +
    `<section class="pu-card sg-small">${from(d)}
  <h1>${escapeHtml(d.full.contract.title)}</h1>
  ${byEmail && !d.sent
    ? `<p>To open this, get a one-time code at the address the email was sent to.</p>${error}
  <form method="post" action="${path}"><input type="hidden" name="send" value="1"><button class="pu-btn" type="submit">Email me a code</button></form>`
    : `<form method="post" action="${path}">
    <label for="code">${byEmail ? 'Code from the email' : 'Access code'}</label>
    ${input}
    ${byEmail ? '' : '<p class="pu-help">The sender gave you this code, by phone or message.</p>'}
    ${error}
    <button class="pu-btn" type="submit">Open</button>
  </form>${byEmail ? `<form method="post" action="${path}"><input type="hidden" name="send" value="1"><button class="sg-link" type="submit">Send a new code</button></form>` : ''}`}
</section>` +
    shellFoot()
  )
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
  const files = contract.uploads.filter((u) => u.recipientId === d.me.id).map((u) => u.label)
  return (
    guestHead(contract.title, d.brandName) +
    `<div class="sg" data-sign>
<header class="sg-bar">${from(d)}
  <p class="sg-progress" role="status" data-progress></p>
  <button class="pu-btn" type="button" data-next>${mine.length ? 'Start' : 'Go to the end'}</button>
</header>
<div class="sg-intro">
  <h1>${escapeHtml(contract.title)}</h1>
  ${contract.message ? `<p class="sg-message">${escapeHtml(contract.message)}</p>` : ''}
  ${contract.expiresAt ? `<p class="pu-muted">${approver ? 'Approve' : 'Sign'} by ${escapeHtml(formatInZone(contract.expiresAt, d.sender.tz, { day: 'numeric', month: 'long', year: 'numeric' }))}</p>` : ''}
</div>
<div class="sg-docs" data-docs></div>
<noscript><p class="pu-err">Turn on JavaScript to read and sign this document.</p></noscript>
<section class="pu-card sg-end" data-end>
  <h2>${approver ? 'Approve' : 'Finish'}</h2>
  ${files.length ? `<p>Next, you will be asked for: ${escapeHtml(files.join(', '))}.</p>` : ''}
  <label class="pu-check"><input type="checkbox" data-consent> ${escapeHtml(consentText(d.full, d.me))}</label>
  <p class="pu-err" role="alert" data-error hidden></p>
  <button class="pu-btn" type="button" data-finish>${approver ? 'Approve' : 'Sign'}</button>
  <details class="sg-decline"><summary>I do not want to ${approver ? 'approve' : 'sign'}</summary>
    <form method="post" action="/s/${d.token}/decline">
      <label for="reason">Reason (optional). ${escapeHtml(d.sender.name.trim() || 'The sender')} will see it.</label>
      <textarea id="reason" name="reason" rows="3" maxlength="500"></textarea>
      <button class="pu-btn pu-btn-danger" type="submit">Decline</button>
    </form>
  </details>
</section>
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
    <p class="pu-help" data-pad-help></p>
    <label class="pu-check"><input type="checkbox" data-remember> Remember on this device</label>
    <div class="sg-actions"><button class="pu-btn pu-btn-ghost" type="button" data-clear>Clear</button><button class="pu-btn pu-btn-ghost" value="cancel">Cancel</button><button class="pu-btn" type="button" data-use>Use</button></div>
  </form>
</dialog>
${island('sg-data', {
  token: d.token, name: d.me.name, email: d.me.email, approver, fields: mine, others,
  documents: documents.map((x) => ({ id: x.id, name: x.name, pages: x.pages, url: `/s/${d.token}/file/${x.id}` })),
})}
<script type="module" src="/daybound/contract-sign.js"></script>
</div>` +
    shellFoot()
  )
}

export function signDonePage(d: SignPageData): string {
  const { contract, documents, recipients } = d.full
  const complete = contract.status === 'completed'
  const asked = contract.uploads.filter((u) => u.recipientId === d.me.id)
  const missing = asked.filter(u => u.required && !d.uploads.some(s => s.requestId === u.id && s.recipientId === d.me.id)).length
  const sender = d.sender.name.trim() || 'The sender'
  const left = recipients.filter((r) => acts(r) && r.status !== 'done')
  const heading = complete ? 'Signed by everyone' : d.me.role === 'approver' ? 'Approved, thank you' : 'Signed, thank you'
  const status = complete
    ? `Download your copy and keep it.${d.deletesAt ? ` It is deleted here on ${formatInZone(d.deletesAt, d.sender.tz, { day: 'numeric', month: 'long', year: 'numeric' })}.` : ''}`
    : left.length
      ? `You will get the finished copy by email when ${left.length === 1 ? '1 more person has' : `${left.length} more people have`} acted.`
      : 'The finished copy is being made. You will get it by email in a few minutes.'
  return (
    guestHead(contract.title, d.brandName) +
    `<div class="sg-done">
<section class="pu-card">${from(d)}
  <h1>${heading}</h1>
  ${missing ? `<p class="ct-note">Your signature is saved. <a href="#files-needed">Upload ${missing === 1 ? '1 required file' : `${missing} required files`}</a> to finish.</p>` : ''}
  <p>${escapeHtml(contract.title)}. ${status}</p>
  ${complete
    ? `<ul class="sg-files">${documents.map((x) => `<li><a href="/s/${d.token}/file/${x.id}">${appIcon('contracts', 20)}<span>${escapeHtml(x.name)}</span><small>PDF</small></a></li>`).join('')}
    <li><a href="/s/${d.token}/certificate">${appIcon('admin', 20)}<span>Signing certificate</span><small>PDF</small></a></li></ul>
    ${downloadAll(`/s/${d.token}/download`, d.download)}`
    : ''}
</section>
${asked.length
  ? `<section class="pu-card" id="files-needed"><h2>${sender === 'The sender' ? 'The sender' : escapeHtml(sender)} also needs</h2>
  ${d.notice ? `<p class="pu-notice" role="status">${escapeHtml(d.notice)}</p>` : ''}${d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : ''}
  ${asked.map((u) => {
    const got = d.uploads.find((s) => s.requestId === u.id && s.recipientId === d.me.id)
    const gone = got?.deletedAt != null
    return `<form class="sg-ask" method="post" enctype="multipart/form-data" action="/s/${d.token}/upload">
    <input type="hidden" name="request" value="${escapeHtml(u.id)}">
    <label for="f-${escapeHtml(u.id)}">${got ? appIcon('tick', 18) : ''}${escapeHtml(u.label)}${u.required ? '' : ' (optional)'}</label>
    ${got ? `<p class="pu-help">${gone ? 'Received, and deleted since as planned.' : 'Received. Choose another file to replace it.'}</p>` : ''}
    <input id="f-${escapeHtml(u.id)}" type="file" name="file" accept="application/pdf,image/jpeg,image/png" required>
    <button class="pu-btn${got ? ' pu-btn-ghost' : ''}" type="submit">${got ? 'Replace' : 'Upload'}</button>
  </form>`
  }).join('')}
  <p class="pu-help">PDF, JPG or PNG, up to 10 MB. Only ${escapeHtml(sender)} can open it. It is deleted automatically after ${contract.uploadKeepDays} days.</p></section>`
  : ''}
${contract.paymentUrl && d.me.role === 'signer'
  ? `<section class="pu-card"><h2>Payment</h2><p>${escapeHtml(sender)} asks you to pay through ${/paypal/i.test(new URL(contract.paymentUrl).hostname) ? 'PayPal' : 'Stripe'}.</p>
  <a class="pu-btn" href="${escapeHtml(contract.paymentUrl)}" target="_blank" rel="noopener noreferrer">Pay now</a></section>`
  : ''}
</div>` +
    shellFoot()
  )
}

export function checkPage(d: { brandName: string }): string {
  return (
    guestHead('Check a signed PDF', d.brandName) +
    `<section class="pu-card sg-small" data-check>
  <h1>Check a signed PDF</h1>
  <p>Choose a PDF signed with ${escapeHtml(d.brandName)} to see if it is the original, unchanged copy. The file stays on your device.</p>
  <label for="check">Signed PDF or certificate</label>
  <input id="check" type="file" accept="application/pdf">
  <div role="status" data-result></div>
  <noscript><p class="pu-err">Turn on JavaScript to check a file.</p></noscript>
</section>
<script type="module" src="/daybound/contract-check.js"></script>` +
    shellFoot()
  )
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
      <label class="pu-check" data-order><input type="checkbox" data-k="ordered"${c.ordered ? ' checked' : ''}> Set signing order</label>
    </div>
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

export function contractPage(d: ContractPageData): string {
  const { contract: c, documents, recipients } = d.full
  const path = `/dashboard/contracts/${c.id}`
  const tz = d.user.tz
  const turn = new Set(currentTurn(c, recipients).map((r) => r.id))
  const post = (action: string, body: string) => `<form method="post" action="${path}/${action}">${csrfField(d.csrf)}<input type="hidden" name="revision" value="${c.revision}">${body}</form>`
  const state = (r: Recipient) =>
    r.role === 'copy' ? 'Gets a copy' : r.status === 'done' ? `${r.role === 'approver' ? 'Approved' : 'Signed'} ${when(r.doneAt!, tz)}` : r.status === 'declined' ? 'Declined'
      : c.status !== 'sent' ? 'Did not act' : !turn.has(r.id) ? 'Waits for the others' : r.viewedAt ? `Opened ${when(r.viewedAt, tz)}` : r.notifiedAt ? `Emailed ${when(r.notifiedAt, tz)}` : 'Email on its way'
  const asked = c.uploads.map((u) => ({ u, who: recipients.find((r) => r.id === u.recipientId), got: d.uploads.find((s) => s.requestId === u.id && s.recipientId === u.recipientId) }))
  const mine = [...turn].map((id) => recipients.find((r) => r.id === id)!).find((r) => r.email === d.user.email.toLowerCase())
  const waiting = c.status === 'sent' || (c.status === 'completed' && asked.some((a) => a.u.required && !a.got))
  return dashboardShell(
    d, c.title,
    `${CSS}<section class="ct-one">
<p class="pu-muted"><a href="/dashboard/contracts">&larr; Contracts</a></p>
<header><h1>${escapeHtml(c.title)}</h1>${contractStatus(c)}</header>
${c.bookingId ? `<p><a href="/dashboard/bookings/${encodeURIComponent(c.bookingId)}#contract">View booking</a></p>` : ''}
${c.status === 'completed' && waiting ? '<p class="ct-note">Signed by everyone. Required files are still outstanding.</p>' : ''}
${d.notice ? `<p class="pu-notice" role="status">${escapeHtml(d.notice)}</p>` : ''}${d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : ''}
${c.reason ? `<p class="ct-note">${escapeHtml(c.reason)}</p>` : ''}
${c.status === 'scheduled' ? `<div class="ct-note ct-line"><span>Goes out ${escapeHtml(when(c.sendAt!, tz))}</span>${post('unschedule', '<button class="pu-btn pu-btn-ghost">Back to draft</button>')}</div>` : ''}
${mine ? `<div class="ct-note ct-line"><span>It is your turn to ${mine.role === 'approver' ? 'approve' : 'sign'}.</span><a class="pu-btn" href="${path}/mine">Open</a></div>` : ''}
<div class="ct-cols"><div>
  <section class="pu-card"><h2>People</h2><ul class="ct-people">${recipients.map((r) => `<li><div><strong>${escapeHtml(r.name)}</strong><small>${escapeHtml(r.email)}</small></div><span>${escapeHtml(state(r))}</span>
    ${c.status === 'sent' && r.status !== 'done'
      ? `<details><summary>Correct</summary>${post('correct', `<input type="hidden" name="person" value="${r.id}"><label>Name<input name="name" maxlength="100" required value="${escapeHtml(r.name)}"></label><label>Email<input name="email" type="email" maxlength="254" required value="${escapeHtml(r.email)}"></label><p class="pu-help">The old link stops working and a new one is emailed.</p><button class="pu-btn">Save and send again</button>`)}</details>`
      : ''}</li>`).join('')}</ul>
    ${waiting ? post('remind', '<button class="pu-btn pu-btn-ghost">Send a reminder now</button>') : ''}
  </section>
  ${asked.length
    ? `<section class="pu-card"><h2>Files from signers</h2><ul class="sg-files">${asked.map(({ u, who, got }) => {
        const label = `<span>${escapeHtml(u.label)}<small>${escapeHtml(who?.name ?? '')}</small></span>`
        if (!got) return `<li><div>${appIcon('availability', 20)}${label}<small>Not yet</small></div></li>`
        if (got.deletedAt) return `<li><div>${appIcon('trash', 20)}${label}<small>Deleted ${escapeHtml(when(got.deletedAt, tz))}</small></div></li>`
        return `<li><a href="${path}/uploads/${got.id}">${appIcon('tick', 20)}${label}<small>${bytesText(got.size)}, deleted ${escapeHtml(when(got.deleteAt, tz))}</small></a></li>`
      }).join('')}</ul></section>`
    : ''}
  <section class="pu-card"><h2>What happened</h2><ol class="ct-trail">${d.events.map((e) => `<li><time>${escapeHtml(when(e.at, tz))}</time><span>${DID[e.kind] ?? e.kind} ${escapeHtml(['created', 'sent', 'scheduled', 'completed', 'expired', 'upload_deleted'].includes(e.kind) ? '' : e.actor)}${e.detail ? `<small>${escapeHtml(e.detail)}</small>` : ''}</span></li>`).join('')}</ol></section>
</div><div>
  <section class="pu-card"><h2>Files</h2><ul class="sg-files">${documents.map((x) => `<li><a href="${path}/file/${x.id}?download=1">${appIcon('contracts', 20)}<span>${escapeHtml(x.name)}<small>${c.status === 'completed' ? 'Sealed copy' : c.status === 'sealing' ? 'The sealed copy is being made' : 'As sent, not signed yet'}, ${pageCount(x)}</small></span></a></li>`).join('')}
    ${c.certificateKey ? `<li><a href="${path}/certificate">${appIcon('admin', 20)}<span>Signing certificate<small>Who signed, when and how</small></span></a></li>` : ''}</ul>
    ${c.status === 'completed' ? downloadAll(`${path}/download`, d.download) : ''}
    ${c.status === 'completed' ? '<p class="pu-help">Anyone can check a sealed file at <a href="/s/check">the check page</a>.</p>' : ''}
  </section>
  <section class="pu-card ct-actions"><h2>More</h2>
    ${post('copy', '<input type="hidden" name="kind" value="contract"><button class="pu-btn pu-btn-ghost">Copy to a new draft</button>')}
    ${post('copy', '<input type="hidden" name="kind" value="template"><button class="pu-btn pu-btn-ghost">Save as a template</button>')}
    ${d.deletesAt ? `<p class="pu-help">Deletes itself on ${escapeHtml(formatInZone(d.deletesAt, tz, { day: 'numeric', month: 'long', year: 'numeric' }))}. <a href="/dashboard/contracts#deletion">Change</a></p>` : ''}
    ${c.bookingId ? `<p><a href="/dashboard/bookings/${encodeURIComponent(c.bookingId)}">Open the meeting</a></p>` : ''}
    ${c.status === 'sent' || c.status === 'scheduled' ? `<details><summary>Cancel this contract</summary>${post('void', '<label>Reason, for the people you sent it to<textarea name="reason" rows="2" maxlength="500"></textarea></label><button class="pu-btn pu-btn-danger">Cancel contract</button>')}</details>` : ''}
    ${!['sent', 'sealing'].includes(c.status) ? `<details><summary>Delete</summary>${post('delete', `<p class="pu-help">This deletes the files too${c.status === 'completed' ? ', for everyone. Download the sealed copy and certificate first' : ''}. It cannot be undone.</p><button class="pu-btn pu-btn-danger">Delete</button>`)}</details>` : ''}
  </section>
</div></div></section>`,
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

