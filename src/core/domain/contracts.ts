/**
 * German/EU consumer-law rules for paid plans (pt9, Behrad 17.12.2026,
 * option A). Pure — no D1, no fetch. The pages are in
 * http/pages/contracts.ts, the processing in adapters/contract-service.ts.
 *
 *   § 312j BGB  the order button says the order costs money
 *   § 312f BGB  a confirmation of the contract, with the terms and the
 *               withdrawal instructions, on a durable medium (the email itself)
 *   § 312k BGB  a "cancel contracts here" button, reachable without signing in
 *   § 356a BGB  a "withdraw from contract here" button (EU, since 19.06.2026)
 *
 * Button wording, one rule for all of them: the English wording is the label
 * (the contract language is English), and the German statutory wording
 * follows it in brackets on the same button or link, so a German reader and
 * a court see the words the law names.
 */

import { localDateString, localTimeToInstant, parseLocalDate } from '../time/zone.js'

/** The time zone receipts are stated in: the seller's, Bonanza Design GmbH in Germany. */
export const LEGAL_TIME_ZONE = 'Europe/Berlin'

export const WITHDRAWAL_DAYS = 14

/** Which version of /terms a customer accepted. Bump with every change to the terms text. */
export const TERMS_VERSION = '2026-12-17'

export const CANCEL_PATH = '/cancel-contract'
export const WITHDRAW_PATH = '/withdraw-contract'

export const BUTTONS = {
  order: { en: 'Order with obligation to pay', de: 'Zahlungspflichtig bestellen' },
  cancelLink: { en: 'Cancel contracts here', de: 'Verträge hier kündigen' },
  cancelConfirm: { en: 'Cancel now', de: 'Jetzt kündigen' },
  withdrawLink: { en: 'Withdraw from contract here', de: 'Vertrag hier widerrufen' },
  withdrawConfirm: { en: 'Confirm withdrawal', de: 'Widerruf bestätigen' },
} as const

export type DeclarationKind = 'cancel' | 'withdraw'
export type CancelType = 'ordinary' | 'extraordinary'

/** What happened with a declaration. Stored in contract_declarations.outcome. */
export type DeclarationOutcome =
  | 'received' //            stored, not yet processed
  | 'scheduled' //           cancellation: the plan ends at `endsAt` (Stripe set)
  | 'already_scheduled' //   the plan was already set to end; nothing changed
  | 'withdrawn' //           withdrawal in time: ended now, payments refunded
  | 'late_withdrawal' //     withdrawal after 14 days: treated as an ordinary cancellation
  | 'manual' //              no plan found for the address, or a step failed: forwarded to support

/** A declaration as the person typed it. */
export interface DeclarationInput {
  kind: DeclarationKind
  name: string
  email: string
  contract: string
  cancelType: CancelType | null
  reason: string | null
  /** 'earliest' or a YYYY-MM-DD day. Cancellations only. */
  wishedEnd: string | null
}

export interface Declaration extends DeclarationInput {
  id: string
  receivedAt: number
  matchedUserId: string | null
  subscriptionId: string | null
  outcome: DeclarationOutcome
  endsAt: number | null
  refundedMinor: number | null
}

const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/

function field(form: { get(name: string): unknown }, name: string, max: number): string {
  const v = form.get(name)
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

/**
 * Read and check a cancellation or withdrawal form. Only what is needed to
 * identify the person and the contract is required (§ 312k (2) BGB): name,
 * email and the contract. A reason is asked only for an extraordinary
 * cancellation, and even then it is not required to be long.
 */
export function parseDeclarationForm(
  kind: DeclarationKind,
  form: { get(name: string): unknown },
  todayInBerlin: string,
): { ok: true; input: DeclarationInput } | { ok: false; errors: Record<string, string>; input: DeclarationInput } {
  const errors: Record<string, string> = {}
  const name = field(form, 'name', 200)
  const email = field(form, 'email', 254).toLowerCase()
  const contract = field(form, 'contract', 200)
  let cancelType: CancelType | null = null
  let reason: string | null = null
  let wishedEnd: string | null = null

  if (!name) errors['name'] = 'Please enter your name.'
  if (!EMAIL_RE.test(email)) errors['email'] = 'Please enter the email address of your account.'
  if (!contract) errors['contract'] = 'Please say which contract you mean.'

  if (kind === 'cancel') {
    const t = field(form, 'cancel_type', 20)
    cancelType = t === 'extraordinary' ? 'extraordinary' : 'ordinary'
    reason = field(form, 'reason', 2000) || null
    if (cancelType === 'extraordinary' && !reason) errors['reason'] = 'Please give the reason for the extraordinary cancellation.'
    const when = field(form, 'end', 20)
    if (when === 'date') {
      const day = field(form, 'end_date', 10)
      if (!parseLocalDate(day)) errors['end_date'] = 'Please pick a date, or choose "as early as possible".'
      else if (day < todayInBerlin) errors['end_date'] = 'Please pick today or a later date.'
      wishedEnd = day || null
    } else {
      wishedEnd = 'earliest'
    }
  }
  const input: DeclarationInput = { kind, name, email, contract, cancelType, reason, wishedEnd }
  return Object.keys(errors).length ? { ok: false, errors, input } : { ok: true, input }
}

/** A day (YYYY-MM-DD) plus `days`, as a day. */
export function addDays(day: string, days: number): string {
  const p = parseLocalDate(day)!
  return new Date(Date.UTC(p.year, p.month - 1, p.day + days)).toISOString().slice(0, 10)
}

/** The first moment of the day after `day` in Berlin: the end of `day`. */
export function endOfDayBerlin(day: string): number {
  return localTimeToInstant(addDays(day, 1), 0, LEGAL_TIME_ZONE)
}

/**
 * When the 14-day withdrawal period ends for a contract made at `madeAt`:
 * the end of the 14th day after the day the contract was made (§ 355 (2),
 * § 187 (1) BGB), in Berlin time.
 */
export function withdrawalDeadline(madeAt: number): number {
  return endOfDayBerlin(addDays(localDateString(madeAt, LEGAL_TIME_ZONE), WITHDRAWAL_DAYS))
}

export function withinWithdrawalPeriod(madeAt: number, now: number): boolean {
  return now < withdrawalDeadline(madeAt)
}

/** "17 December 2026, 16:05:12 CET" in Berlin time — the receipt's date and time. */
export function formatReceived(epochMs: number): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: LEGAL_TIME_ZONE,
    timeZoneName: 'short',
  }).format(epochMs)
}

/** "31 December 2026" in Berlin time. */
export function formatLegalDay(epochMs: number): string {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: LEGAL_TIME_ZONE }).format(epochMs)
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘',
  rdquo: '”', ldquo: '“', rarr: '→', larr: '←', hellip: '…', euro: '€', middot: '·',
}

/**
 * HTML → readable plain text for the text part of an email: block ends
 * become line breaks, list items get a dash, links keep their address.
 */
export function htmlToText(html: string): string {
  return html
    .replace(/<a\s[^>]*href="(?:mailto:)?([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, text: string) => {
      const t = text.replace(/<[^>]+>/g, '').trim()
      return t === href || href.startsWith('/') || href.startsWith('#') ? t : `${t} (${href})`
    })
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h1|h2|h3|ul|ol|li|section|article|div|tr)>/gi, '\n')
    .replace(/<(h1|h2|h3)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&([a-z0-9#]+);/gi, (m, name: string) => ENTITIES[name.toLowerCase()] ?? m)
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// ---------------------------------------------------------------------------
// Emails
// ---------------------------------------------------------------------------

export interface Seller {
  brandName: string
  operator: string
  address: string[]
  supportEmail: string
  baseUrl: string
}

export interface Email {
  subject: string
  text: string
  html: string
}

/** One email from a heading-less list of HTML blocks; the text part is derived from the same blocks. */
function email(subject: string, blocks: string[]): Email {
  const html = `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f1d1a;max-width:42rem">
${blocks.join('\n')}
</body></html>`
  return { subject, html, text: htmlToText(blocks.join('\n')) }
}

function sellerLine(s: Seller): string {
  return `${esc(s.operator)}${s.address.length ? `, ${s.address.map(esc).join(', ')}` : ''}, ${esc(s.supportEmail)}`
}

function declarationRows(d: Declaration): string {
  const rows: Array<[string, string]> = [
    ['Received', formatReceived(d.receivedAt)],
    ['Name', d.name],
    ['Email', d.email],
    ['Contract', d.contract],
  ]
  if (d.kind === 'cancel') {
    rows.push(['Type', d.cancelType === 'extraordinary' ? 'Extraordinary cancellation (for good cause)' : 'Ordinary cancellation'])
    if (d.reason) rows.push(['Reason', d.reason])
    rows.push(['Wished end', d.wishedEnd && d.wishedEnd !== 'earliest' ? formatLegalDay(endOfDayBerlin(d.wishedEnd) - 1) : 'As early as possible'])
  }
  rows.push(['Reference', d.id])
  return `<ul>${rows.map(([k, v]) => `<li>${esc(k)}: ${esc(v)}</li>`).join('')}</ul>`
}

/** What the receipt says about the end of the contract, by outcome. */
function endParagraphs(d: Declaration, s: Seller, ctx: { trial: boolean; deadline?: number | null; refundText?: string | null }): string[] {
  const end = d.endsAt ? formatLegalDay(d.endsAt) : null
  switch (d.outcome) {
    case 'scheduled':
    case 'already_scheduled': {
      const first = ctx.trial
        ? `<p><strong>Your contract ends on ${esc(end!)}</strong>, when your free trial ends. You will not be charged.</p>`
        : `<p><strong>Your contract ends on ${esc(end!)}.</strong> Everything keeps working until then, and you will not be charged after that.</p>`
      const extra =
        d.kind === 'cancel' && d.cancelType === 'extraordinary'
          ? [`<p>You asked for an extraordinary cancellation. We will check your reason and reply within 14 days. If we agree, your contract ends earlier and we refund what you paid for the time after that. Either way it ends no later than ${esc(end!)}.</p>`]
          : []
      return [first, ...extra]
    }
    case 'withdrawn':
      return [
        `<p><strong>Your contract has ended today</strong> because you withdrew from it within the 14-day withdrawal period.</p>`,
        `<p>${esc(ctx.refundText ?? 'You had not paid anything yet, so there is nothing to refund.')}</p>`,
      ]
    case 'late_withdrawal':
      return [
        `<p>The 14-day withdrawal period for this contract ended on ${esc(ctx.deadline ? formatReceived(ctx.deadline - 1000) : 'an earlier date')}, so you can no longer withdraw from it.</p>`,
        `<p>We have treated your declaration as an ordinary cancellation instead: <strong>your contract ends on ${esc(end ?? 'the last day of the period you have paid for')}.</strong> Everything keeps working until then, and you will not be charged after that.</p>`,
      ]
    default:
      return [
        `<p>We could not match this to a plan automatically, so a person on our team will check it and email you the date your contract ends within 2 working days. Your declaration is valid from the moment we received it, stated above.</p>`,
        `<p>Questions: ${esc(s.supportEmail)}</p>`,
      ]
  }
}

/** The immediate confirmation to the address given in the form (§ 312k (4), § 356a BGB). */
export function receiptEmail(d: Declaration, s: Seller, ctx: { trial: boolean; deadline?: number | null; refundText?: string | null }): Email {
  const what = d.kind === 'cancel' ? 'cancellation' : 'withdrawal'
  return email(`We received your ${what} — ${s.brandName}`, [
    `<p>${d.name ? `Hi ${esc(d.name)},` : 'Hi,'}</p>`,
    `<p>We received your ${what} on <strong>${esc(formatReceived(d.receivedAt))}</strong>. This email confirms what you sent us. Please keep it.</p>`,
    `<p><strong>What you sent us</strong></p>`,
    declarationRows(d),
    `<p><strong>When your contract ends</strong></p>`,
    ...endParagraphs(d, s, ctx),
    `<p>— ${esc(s.brandName)} · ${sellerLine(s)}</p>`,
  ])
}

/** To the account's own address when a matched plan was changed: what happened and how to undo it. */
export function ownerNoticeEmail(d: Declaration, s: Seller, ctx: { trial: boolean }): Email {
  const billing = `${s.baseUrl.replace(/\/$/, '')}/dashboard/settings/billing`
  const via = d.kind === 'cancel' ? `${s.baseUrl.replace(/\/$/, '')}${CANCEL_PATH}` : `${s.baseUrl.replace(/\/$/, '')}${WITHDRAW_PATH}`
  const end = d.endsAt ? formatLegalDay(d.endsAt) : null
  const blocks = [`<p>Hi,</p>`]
  if (d.outcome === 'withdrawn') {
    blocks.push(
      `<p>A withdrawal from your ${esc(s.brandName)} plan was sent through ${esc(via)} on ${esc(formatReceived(d.receivedAt))}, so <strong>your plan has ended</strong>.</p>`,
      `<p>If this was not you, reply to this email or write to ${esc(s.supportEmail)} and we will set your plan up again.</p>`,
    )
  } else {
    blocks.push(
      `<p>A cancellation of your ${esc(s.brandName)} plan was sent through ${esc(via)} on ${esc(formatReceived(d.receivedAt))}. Your plan is now set to <strong>end on ${esc(end ?? 'the last day of the period you have paid for')}</strong>${ctx.trial ? ', when your free trial ends; you will not be charged' : ''}.</p>`,
      `<p><strong>Changed your mind, or was this not you?</strong> Sign in and choose <strong>Keep my plan</strong> on your billing page before that day: <a href="${esc(billing)}">${esc(billing)}</a></p>`,
    )
  }
  blocks.push(`<p>— ${esc(s.brandName)}</p>`)
  return email(d.outcome === 'withdrawn' ? `Your ${s.brandName} plan has ended` : `Your ${s.brandName} plan ends on ${end ?? 'the end of this period'}`, blocks)
}

/** To SUPPORT_EMAIL: a declaration a person must handle (or should know about). */
export function supportForwardEmail(d: Declaration, _s: Seller, why: string): Email {
  const what = d.kind === 'cancel' ? 'Cancellation' : 'Withdrawal'
  return email(`${what} to handle by hand: ${d.email} (${d.id})`, [
    `<p>${esc(what)} received through the website on ${esc(formatReceived(d.receivedAt))}.</p>`,
    `<p><strong>Why this needs a person:</strong> ${esc(why)}</p>`,
    declarationRows(d),
    `<p>Outcome so far: ${esc(d.outcome)}${d.endsAt ? `, ends ${esc(formatLegalDay(d.endsAt))}` : ''}${d.subscriptionId ? `, Stripe subscription ${esc(d.subscriptionId)}` : ''}.</p>`,
    `<p>The customer already got a receipt saying a person replies within 2 working days with the end date.</p>`,
  ])
}

// ---------------------------------------------------------------------------
// The order confirmation (§ 312f BGB)
// ---------------------------------------------------------------------------

export interface OrderSummary {
  orderedAt: number
  period: 'monthly' | 'yearly'
  seats: number
  /** Per person and period, VAT included, minor units. */
  unitAmount: number
  currency: string
  trialEnd: number | null
  reference: string
}

function money(minor: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-IE', { style: 'currency', currency: currency.toUpperCase() }).format(minor / 100)
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency.toUpperCase()}`
  }
}

/** The lines shown above the order button and repeated in the confirmation. */
export function orderLines(o: Omit<OrderSummary, 'orderedAt' | 'reference' | 'trialEnd'> & { firstCharge: number | null; cancelUrl: string }): string[] {
  const per = o.period === 'yearly' ? 'year' : 'month'
  const people = o.seats === 1 ? '1 person' : `${o.seats} people`
  const total = money(o.unitAmount * o.seats, o.currency)
  return [
    `Plan: ${o.period === 'yearly' ? 'Yearly' : 'Monthly'}`,
    `People: ${people}`,
    `Price: ${total} a ${per} (${money(o.unitAmount, o.currency)} per person a ${per}), VAT included`,
    o.firstCharge
      ? `${WITHDRAWAL_DAYS}-day free trial, first charge of ${total} on ${formatLegalDay(o.firstCharge)}`
      : `No free trial: the first ${total} is charged today`,
    `Renews automatically every ${per} until you cancel`,
    `Cancel any time under Settings → Billing, or at ${o.cancelUrl}; it takes effect at the end of the period you have paid for`,
  ]
}

/**
 * The confirmation of the contract on a durable medium: the order, the full
 * terms and the withdrawal instructions with the model form IN the email —
 * a link alone is not a durable medium. `termsHtml` and `withdrawalHtml`
 * come from http/pages/legal.ts, the same text /terms shows.
 */
export function orderConfirmationEmail(o: OrderSummary, s: Seller, termsHtml: string, withdrawalHtml: string, name: string): Email {
  const base = s.baseUrl.replace(/\/$/, '')
  const lines = orderLines({ ...o, firstCharge: o.trialEnd, cancelUrl: `${base}${CANCEL_PATH}` })
  return email(`Your ${s.brandName} order — confirmation and terms`, [
    `<p>${name.trim() ? `Hi ${esc(name.trim())},` : 'Hi,'}</p>`,
    `<p>Thank you for your order. This email confirms your contract with ${sellerLine(s)}. Please keep it: it contains the terms you agreed to and your right of withdrawal.</p>`,
    `<p><strong>Your order</strong></p>`,
    `<ul>${[`Ordered on: ${formatReceived(o.orderedAt)}`, ...lines, `Reference: ${o.reference}`].map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`,
    `<p>To withdraw, you can also use <a href="${esc(base + WITHDRAW_PATH)}">${esc(base + WITHDRAW_PATH)}</a> (&ldquo;${esc(BUTTONS.withdrawLink.en)}&rdquo;). To cancel: <a href="${esc(base + CANCEL_PATH)}">${esc(base + CANCEL_PATH)}</a>.</p>`,
    `<hr>`,
    `<h2 style="font-size:18px">Your right of withdrawal</h2>`,
    withdrawalHtml,
    `<hr>`,
    `<h2 style="font-size:18px">Terms of service (as accepted with this order)</h2>`,
    termsHtml,
  ])
}
