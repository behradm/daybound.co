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
 * The public forms work through the inbox (Behrad 17.12.2026: "you insert
 * your email, you go to your inbox, confirm or keep"): the first form asks
 * only for an address and changes nothing; a single-use link goes to that
 * address; the link opens the confirmation page with the legal fields and
 * the button, and only that button acts.
 *
 * Button wording, one rule for all of them: the English wording is the label
 * (the contract language is English), and the German statutory wording
 * follows it in brackets on the same button or link, so a German reader and
 * a court see the words the law names.
 */

import { localDateString, localTimeToInstant, parseLocalDate } from '../time/zone.js'
import { formatMoney } from './billing.js'

/** The time zone receipts are stated in: the seller's, Bonanza Design GmbH in Germany. */
export const LEGAL_TIME_ZONE = 'Europe/Berlin'

export const WITHDRAWAL_DAYS = 14

/** Which version of /terms a customer accepted. Bump with every change to the terms text. */
export const TERMS_VERSION = '2026-12-17'

/** How long the emailed confirmation link works. A week: long enough for a holiday inbox, short enough not to linger. */
export const REQUEST_TTL_DAYS = 7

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
  /** The inbox request whose link led to this declaration. */
  requestId: string | null
  receivedAt: number
  matchedUserId: string | null
  subscriptionId: string | null
  outcome: DeclarationOutcome
  endsAt: number | null
  refundedMinor: number | null
}

const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/

/** Step 1: only the address. Lowercased; null when it is not an address. */
export function parseRequestEmail(form: { get(name: string): unknown }): string | null {
  const v = form.get('email')
  const email = typeof v === 'string' ? v.trim().slice(0, 254).toLowerCase() : ''
  return EMAIL_RE.test(email) ? email : null
}

function field(form: { get(name: string): unknown }, name: string, max: number): string {
  const v = form.get(name)
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

/**
 * Read and check the confirmation page (§ 312k (2) BGB): name, the contract,
 * and for a cancellation its type (with a reason when extraordinary) and the
 * wished end. The address is not a field: it is the one the link was sent
 * to, so it is passed in.
 */
export function parseDeclarationForm(
  kind: DeclarationKind,
  form: { get(name: string): unknown },
  todayInBerlin: string,
  email: string,
): { ok: true; input: DeclarationInput } | { ok: false; errors: Record<string, string>; input: DeclarationInput } {
  const errors: Record<string, string> = {}
  const name = field(form, 'name', 200)
  const contract = field(form, 'contract', 200)
  let cancelType: CancelType | null = null
  let reason: string | null = null
  let wishedEnd: string | null = null

  if (!name) errors['name'] = 'Please enter your name.'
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
// Renewed yearly plans: one month's notice, the unused part refunded by hand
// (terms; § 309 No. 9 BGB; Behrad 17.12.2026: refunds "hand")
// ---------------------------------------------------------------------------

/** `ms` moved by `n` calendar months (UTC), the day clamped to the month's last day. */
export function addMonths(ms: number, n: number): number {
  const d = new Date(ms)
  const y = d.getUTCFullYear()
  const m = d.getUTCMonth() + n
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return Date.UTC(y, m, Math.min(d.getUTCDate(), last), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds())
}

/** What a person must refund by hand, and how it was worked out. */
export interface PartRefund {
  invoiceId: string
  invoicePaidMinor: number
  currency: string
  seats: number
  /** Per person and year, VAT included. */
  unitMinor: number
  yearlyMinor: number
  monthlyMinor: number
  /** When the plan now ends, and when the paid year would have. */
  endsAt: number
  periodEnd: number
  wholeMonths: number
  /** The part of the last, broken month left unused: days of that month. */
  partialDays: number
  partialMonthDays: number
  /** wholeMonths + partialDays / partialMonthDays. */
  months: number
  refundMinor: number
}

/**
 * The unused part of a renewed yearly plan: whole months from the end to
 * the end of the paid year, plus the rest of a month counted in days, times
 * a twelfth of the plan's yearly price. Rounded to the cent.
 */
export function partRefund(o: { invoiceId: string; invoicePaidMinor: number; currency: string; seats: number; unitMinor: number; endsAt: number; periodEnd: number }): PartRefund {
  const yearlyMinor = o.unitMinor * o.seats
  const monthlyMinor = yearlyMinor / 12
  let cursor = o.endsAt
  let wholeMonths = 0
  while (addMonths(cursor, 1) <= o.periodEnd) {
    cursor = addMonths(cursor, 1)
    wholeMonths++
  }
  const DAY = 86_400_000
  const partialMonthDays = Math.round((addMonths(cursor, 1) - cursor) / DAY)
  const partialDays = Math.round((o.periodEnd - cursor) / DAY)
  const months = wholeMonths + (partialMonthDays ? partialDays / partialMonthDays : 0)
  return {
    ...o,
    yearlyMinor,
    monthlyMinor: Math.round(monthlyMinor),
    wholeMonths,
    partialDays,
    partialMonthDays,
    months,
    refundMinor: Math.round(monthlyMinor * months),
  }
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
type ReceiptContext = { trial: boolean; deadline?: number | null; refundText?: string | null; partRefund?: PartRefund | null }

function endParagraphs(d: Declaration, s: Seller, ctx: ReceiptContext): string[] {
  const end = d.endsAt ? formatLegalDay(d.endsAt) : null
  const part = ctx.partRefund
    ? [
        `<p>Your yearly plan has already renewed, so it ends one month after your cancellation, not at the end of the year you paid for. <strong>We will refund the unused part, ${esc(formatMoney(ctx.partRefund.refundMinor, ctx.partRefund.currency))}, to the card you paid with</strong>, after your plan has ended.</p>`,
      ]
    : []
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
      return [first, ...part, ...extra]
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
        ...part,
      ]
    default:
      return [
        `<p>We could not match this to a plan automatically, so a person on our team will check it and email you the date your contract ends within 2 working days. Your declaration is valid from the moment we received it, stated above.</p>`,
        `<p>Questions: ${esc(s.supportEmail)}</p>`,
      ]
  }
}

/**
 * The immediate confirmation (§ 312k (4), § 356a BGB), to the address the
 * link went to — the account's own. When the plan is set to end later, it
 * also says how to keep it after all.
 */
export function receiptEmail(d: Declaration, s: Seller, ctx: ReceiptContext): Email {
  const what = d.kind === 'cancel' ? 'cancellation' : 'withdrawal'
  const billing = `${s.baseUrl.replace(/\/$/, '')}/dashboard/settings/billing`
  const undo =
    d.outcome === 'scheduled' || d.outcome === 'already_scheduled' || d.outcome === 'late_withdrawal'
      ? [`<p><strong>Changed your mind?</strong> Sign in and choose <strong>Keep my plan</strong> on your billing page before that day: <a href="${esc(billing)}">${esc(billing)}</a></p>`]
      : []
  return email(`We received your ${what} — ${s.brandName}`, [
    `<p>${d.name ? `Hi ${esc(d.name)},` : 'Hi,'}</p>`,
    `<p>We received your ${what} on <strong>${esc(formatReceived(d.receivedAt))}</strong>. This email confirms what you sent us. Please keep it.</p>`,
    `<p><strong>What you sent us</strong></p>`,
    declarationRows(d),
    `<p><strong>When your contract ends</strong></p>`,
    ...endParagraphs(d, s, ctx),
    ...undo,
    `<p>— ${esc(s.brandName)} · ${sellerLine(s)}</p>`,
  ])
}

/**
 * Step 1's email, when the address has a plan: nothing has changed yet; one
 * link to confirm (it opens the confirmation page with the button), one to
 * keep the plan. Both open a page first, so a mail scanner that follows
 * links cannot decide anything.
 */
export function requestLinkEmail(
  kind: DeclarationKind,
  s: Seller,
  links: { confirm: string; keep: string },
  requestedAt: number,
  expiresAt: number,
): Email {
  const what = kind === 'cancel' ? 'cancel' : 'withdraw from'
  const confirm = kind === 'cancel' ? 'Confirm cancellation' : 'Confirm withdrawal'
  const btn = (href: string, label: string, primary: boolean) =>
    `<a href="${esc(href)}" style="display:inline-block;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold;${primary ? 'background:#0E7C4C;color:#ffffff' : 'border:1px solid #0E7C4C;color:#0E7C4C'}">${esc(label)}</a>`
  return email(`${confirm} — ${s.brandName}`, [
    `<p>Hi,</p>`,
    `<p>On ${esc(formatReceived(requestedAt))} someone asked on our website to ${what} the ${esc(s.brandName)} plan of this address. <strong>Nothing has changed yet.</strong></p>`,
    `<p>${btn(links.confirm, confirm, true)}</p>`,
    `<p>${confirm}: <a href="${esc(links.confirm)}">${esc(links.confirm)}</a></p>`,
    `<p>${btn(links.keep, 'Keep my plan', false)}</p>`,
    `<p>Keep my plan: <a href="${esc(links.keep)}">${esc(links.keep)}</a></p>`,
    `<p>The link works once, until ${esc(formatReceived(expiresAt))}. If this was not you, you can ignore this email: your plan simply carries on.</p>`,
    `<p>— ${esc(s.brandName)} · ${sellerLine(s)}</p>`,
  ])
}

/** Step 1's email, when the address has no plan: say so, and where to turn. Nothing else happens. */
export function noPlanEmail(kind: DeclarationKind, s: Seller, address: string, requestedAt: number): Email {
  const what = kind === 'cancel' ? 'cancel' : 'withdraw from'
  return email(`No ${s.brandName} plan found for this address`, [
    `<p>Hi,</p>`,
    `<p>On ${esc(formatReceived(requestedAt))} someone asked on our website to ${what} a ${esc(s.brandName)} plan for ${esc(address)}. We found no plan for this address, so nothing was changed.</p>`,
    `<p>If your plan is under another email address, send the form again with that address. If you need help, write to <a href="mailto:${esc(s.supportEmail)}">${esc(s.supportEmail)}</a>.</p>`,
    `<p>If this was not you, you can ignore this email.</p>`,
    `<p>— ${esc(s.brandName)} · ${sellerLine(s)}</p>`,
  ])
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

/** To SUPPORT_EMAIL: a renewed yearly plan was cancelled — refund the unused part by hand. */
/** The calculation of a `PartRefund`, one plain line each (escaped where shown). */
export function partRefundLines(r: PartRefund): string[] {
  const money = (minor: number) => formatMoney(minor, r.currency)
  return [
    `Plan: ${r.seats} ${r.seats === 1 ? 'person' : 'people'} × ${money(r.unitMinor)} a year = ${money(r.yearlyMinor)} a year, so ${money(r.monthlyMinor)} a month (a twelfth).`,
    `Plan ends: ${formatReceived(r.endsAt)}. Paid year would have ended: ${formatReceived(r.periodEnd)}.`,
    `Unused: ${r.wholeMonths} whole ${r.wholeMonths === 1 ? 'month' : 'months'} + ${r.partialDays} of ${r.partialMonthDays} days of a month = ${r.months.toFixed(4)} months.`,
    `Refund: ${money(r.yearlyMinor)} ÷ 12 × ${r.months.toFixed(4)} = ${money(r.refundMinor)}.`,
    `Stripe invoice of this year: ${r.invoiceId}, paid ${money(r.invoicePaidMinor)}.`,
  ]
}

const list = (lines: string[]) => `<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('\n')}</ul>`

export function partRefundEmail(d: Declaration, r: PartRefund): Email {
  const money = (minor: number) => formatMoney(minor, r.currency)
  return email(`Refund by hand: ${money(r.refundMinor)} to ${d.email} (${d.id})`, [
    `<p>A renewed yearly plan was cancelled on ${esc(formatReceived(d.receivedAt))}. By our terms it ends with one month's notice, and the unused part of the paid year is refunded. <strong>Refund ${esc(money(r.refundMinor))} by hand in Stripe</strong> (a credit note on invoice ${esc(r.invoiceId)}).</p>`,
    `<p><strong>Calculation</strong></p>`,
    list([...partRefundLines(r), ...(d.subscriptionId ? [`Subscription: ${d.subscriptionId}.`] : [])]),
    `<p>Refund once the plan has ended on ${esc(formatLegalDay(r.endsAt))}. Before you do, check it really ended: if the customer chose &ldquo;Keep my plan&rdquo; in the meantime, nothing is refunded. The customer's confirmation email already says this amount will be refunded to their card after the plan ends.</p>`,
    declarationRows(d),
  ])
}

/** A paid period, from the Stripe invoice that paid for it. */
export interface PaidPeriod {
  invoiceId: string
  amountPaidMinor: number
  currency: string
  periodStart: number
  /** The original paid-through date (an end set later does not move it). */
  periodEnd: number
}

/**
 * The paid time a plan ending at `endsAt` leaves unused, as an amount and
 * its calculation. A yearly plan: `partRefund` (whole months + days, a
 * twelfth of the yearly price each), the rule the terms use. A monthly
 * plan: the unused days' share of what the invoice paid. Zero when nothing
 * paid runs past the end.
 */
export function unusedRefund(
  paid: PaidPeriod | null,
  endsAt: number,
  plan: { interval: string | null; seats: number; unitMinor: number | null },
): { refundMinor: number; currency: string; lines: string[] } | null {
  if (!paid) return null
  const money = (minor: number) => formatMoney(minor, paid.currency)
  if (endsAt >= paid.periodEnd || paid.amountPaidMinor <= 0) {
    return { refundMinor: 0, currency: paid.currency, lines: [`Paid up to ${formatReceived(paid.periodEnd)} (invoice ${paid.invoiceId}); the plan ends ${formatReceived(endsAt)}: nothing paid is left unused.`] }
  }
  if (plan.interval === 'year' && plan.unitMinor != null) {
    const r = partRefund({ invoiceId: paid.invoiceId, invoicePaidMinor: paid.amountPaidMinor, currency: paid.currency, seats: plan.seats, unitMinor: plan.unitMinor, endsAt, periodEnd: paid.periodEnd })
    return { refundMinor: r.refundMinor, currency: paid.currency, lines: partRefundLines(r) }
  }
  const DAY = 86_400_000
  const total = Math.max(1, Math.round((paid.periodEnd - paid.periodStart) / DAY))
  const unused = Math.min(total, Math.round((paid.periodEnd - endsAt) / DAY))
  const refundMinor = Math.round((paid.amountPaidMinor * unused) / total)
  return {
    refundMinor,
    currency: paid.currency,
    lines: [
      `Paid ${money(paid.amountPaidMinor)} on invoice ${paid.invoiceId} for ${formatReceived(paid.periodStart)} to ${formatReceived(paid.periodEnd)} (${total} days).`,
      `Plan ends: ${formatReceived(endsAt)}, so ${unused} of ${total} days are unused.`,
      `Refund: ${money(paid.amountPaidMinor)} × ${unused} / ${total} = ${money(refundMinor)}.`,
    ],
  }
}

/** A plan Daybound did not end itself was set to end, or ended, in Stripe (pt9). */
export interface OutsideEnd {
  subscriptionId: string
  eventId: string
  customer: { name: string; email: string } | null
  /** 'set': an end date was set; 'now': it was cancelled at once. */
  how: 'set' | 'now'
  endsAt: number
  observedAt: number
  renewedYearly: boolean
  paid: PaidPeriod | null
  refund: { refundMinor: number; currency: string; lines: string[] } | null
}

/** To support: check the refund by hand. Daybound changed nothing. */
export function outsideEndEmail(o: OutsideEnd): Email {
  const who = o.customer ? o.customer.email : `subscription ${o.subscriptionId}`
  const amount = o.refund ? formatMoney(o.refund.refundMinor, o.refund.currency) : 'unknown'
  return email(`Plan ended outside Daybound — check refund: ${amount} (${who})`, [
    `<p>The Daybound plan of ${esc(o.customer ? `${o.customer.name} <${o.customer.email}>` : 'an unknown account')} was ${o.how === 'now' ? 'cancelled at once' : 'set to end'} in Stripe, not through Daybound's cancel form (Stripe Dashboard, the API, or an old customer-portal page). Seen ${esc(formatReceived(o.observedAt))}; the plan ${o.how === 'now' ? 'ended' : 'ends'} ${esc(formatReceived(o.endsAt))}.</p>`,
    `<p><strong>Daybound changed nothing.</strong> Check whether money must go back, and refund it by hand in Stripe (a credit note on the invoice below).</p>`,
    `<p><strong>Unused paid time: ${esc(amount)}</strong></p>`,
    o.refund ? list(o.refund.lines) : '<p>No paid invoice with a service period was found: work it out in Stripe.</p>',
    o.renewedYearly
      ? `<p>This is a yearly plan that has renewed. If the customer asked to cancel, our terms let it end one month after the cancellation, with the unused part of the year refunded.</p>`
      : '',
    list([`Subscription: ${o.subscriptionId}`, `Stripe event: ${o.eventId}`, ...(o.paid ? [`Invoice: ${o.paid.invoiceId}`] : [])]),
  ])
}

/** To support: a confirmed declaration whose processing never finished (a crash between steps). */
export function unfinishedDeclarationEmail(d: Declaration): Email {
  return email(`Cancellation not finished automatically: ${d.email} (${d.id})`, [
    `<p>This ${d.kind === 'withdraw' ? 'withdrawal' : 'cancellation'} was confirmed, but Daybound stopped before it finished. Check the plan in Stripe, finish it by hand, and write to the customer.</p>`,
    declarationRows(d),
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
