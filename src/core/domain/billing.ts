/**
 * Paid accounts (pt9): who may use Daybound, who pays for whom, and the
 * Stripe webhook signature check. Pure — no D1, no fetch. The adapters
 * (adapters/billing-service.ts, adapters/stripe.ts, adapters/d1/billing.ts)
 * do the reading and writing; http/billing-routes.ts does the pages.
 *
 * The rules, decided by the owner on 17.12.2026 (dev-docs pt9):
 *   - one per-person price per period (€4 a month, or €36 a year), VAT included;
 *   - 14-day trial, card taken at checkout, charged automatically after;
 *   - a failed payment keeps everything working while Stripe retries; only a
 *     subscription Stripe has finally cancelled stops bookings;
 *   - the addresses in BILLING_EXEMPT_EMAILS are free forever and never gated.
 *
 * Who counts as a paid person (pt9's own choice, reported as an open item):
 * a subscriber pays for themself plus every other person in the teams they
 * manage (role owner or admin). Those people are "covered" and need no plan
 * of their own. Exempt people are never counted.
 */

/** Stripe subscription statuses that keep an account working. `past_due` included: the owner chose "keep working with a banner" while Stripe retries. */
export const ENTITLED_STATUSES: ReadonlySet<string> = new Set(['trialing', 'active', 'past_due'])

export const TRIAL_DAYS = 14

/** Default Stripe lookup keys for the two per-person prices (scripts/stripe-setup.mjs creates them). */
export const DEFAULT_PRICE_LOOKUP_KEYS = {
  monthly: 'daybound_person_monthly',
  yearly: 'daybound_person_yearly',
} as const

export type BillingPeriod = 'monthly' | 'yearly'

export function isBillingPeriod(value: unknown): value is BillingPeriod {
  return value === 'monthly' || value === 'yearly'
}

/** Operator settings, read once from the environment (src/index.ts). */
export interface BillingSettings {
  /** BILLING_ENABLED is on AND a Stripe key is configured. Off = the site behaves as before pt9. */
  enabled: boolean
  /** BILLING_EXEMPT_EMAILS, trimmed and lowercased. */
  exemptEmails: ReadonlySet<string>
  /** STRIPE_WEBHOOK_SECRET (whsec_…). Without it the webhook route refuses everything. */
  webhookSecret?: string
  /** A price id (price_…) or a lookup key, per period. */
  prices: Record<BillingPeriod, string>
  /** A portal configuration id (bpc_…); unset = the account's default portal settings. */
  portalConfiguration?: string
  /** STRIPE_PUBLISHABLE_KEY (pk_…), for Stripe.js on Daybound's own payment page. Without it the page says payments are not set up. */
  publishableKey?: string
}

/** "1", "true", "on", "yes" (any case) switch it on; anything else, or unset, is off. */
export function parseSwitch(value: string | undefined | null): boolean {
  return ['1', 'true', 'on', 'yes'].includes((value ?? '').trim().toLowerCase())
}

/** A comma (or whitespace) separated list of addresses → a set of lowercased addresses. */
export function parseEmailList(value: string | undefined | null): Set<string> {
  return new Set(
    (value ?? '')
      .split(/[\s,;]+/)
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.includes('@')),
  )
}

export function isExempt(settings: Pick<BillingSettings, 'exemptEmails'>, email: string): boolean {
  return settings.exemptEmails.has(email.trim().toLowerCase())
}

/** What Daybound stores per account (migration 0024, table billing_accounts). Times in epoch ms. */
export interface BillingRecord {
  userId: string
  customerId: string | null
  subscriptionId: string | null
  /** Stripe's subscription status, or 'none' before the first checkout. */
  status: string
  period: BillingPeriod | null
  /** The subscription's quantity: how many people are paid for. */
  seats: number
  trialEnd: number | null
  cancelAtPeriodEnd: boolean
  currentPeriodEnd: number | null
  updatedAt: number
}

export function isEntitledStatus(status: string | null | undefined): boolean {
  return ENTITLED_STATUSES.has(status ?? '')
}

/**
 * Where an account stands, in the order it is decided:
 *   off      — billing is switched off: everything works, as before pt9
 *   exempt   — on the free-forever list
 *   paying   — its own subscription is trialing, active or past due
 *   covered  — in a team managed by someone who is paying
 *   none     — needs to choose a plan (never subscribed, or Stripe cancelled it)
 */
export type BillingStanding =
  | { kind: 'off' }
  | { kind: 'exempt' }
  | { kind: 'paying'; record: BillingRecord }
  | { kind: 'covered'; by: { name: string; email: string; teamName: string } }
  | { kind: 'none'; record: BillingRecord | null }

/** May this account use the dashboard and take bookings? */
export function isEntitled(standing: BillingStanding): boolean {
  return standing.kind !== 'none'
}

/**
 * The number of people a subscriber pays for: themself plus every other
 * member of the teams they manage, counted once each, minus exempt people,
 * and never fewer than one (the subscriber always counts, even when exempt
 * people make up the rest).
 */
export function seatCount(
  subscriber: { userId: string },
  people: Array<{ userId: string; email: string }>,
  settings: Pick<BillingSettings, 'exemptEmails'>,
): number {
  const ids = new Set<string>()
  for (const p of people) {
    if (p.userId === subscriber.userId) continue
    if (isExempt(settings, p.email)) continue
    ids.add(p.userId)
  }
  return ids.size + 1
}

// ---------------------------------------------------------------------------
// Money and dates, as the customer reads them
// ---------------------------------------------------------------------------

/** 800, 'eur' → "€8.00". */
export function formatMoney(amountMinor: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-IE', { style: 'currency', currency: currency.toUpperCase() }).format(amountMinor / 100)
  } catch {
    return `${(amountMinor / 100).toFixed(2)} ${currency.toUpperCase()}`
  }
}

/** A day in the person's own time zone, e.g. "31 December 2026". */
export function formatDay(epochMs: number, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone }).format(epochMs)
  } catch {
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(epochMs)
  }
}

export function statusLabel(status: string, cancelAtPeriodEnd = false): string {
  if (cancelAtPeriodEnd && isEntitledStatus(status)) return 'Ends at the close of this period'
  switch (status) {
    case 'trialing':
      return 'Free trial'
    case 'active':
      return 'Active'
    case 'past_due':
      return 'Payment failed — please update your card'
    case 'canceled':
      return 'Cancelled'
    case 'unpaid':
      return 'Unpaid'
    case 'incomplete':
      return 'Waiting for payment'
    case 'incomplete_expired':
      return 'Checkout not completed'
    case 'paused':
      return 'Paused'
    default:
      return 'No plan'
  }
}

export function periodLabel(period: BillingPeriod | null): string {
  return period === 'yearly' ? 'Yearly' : period === 'monthly' ? 'Monthly' : '—'
}

// ---------------------------------------------------------------------------
// The trial-ending reminder (sent from customer.subscription.trial_will_end)
// ---------------------------------------------------------------------------

export interface TrialReminderInput {
  brandName: string
  name: string
  trialEnd: number
  timeZone: string
  /** What the first charge will be, VAT included, in minor units. */
  amountMinor: number
  currency: string
  period: BillingPeriod | null
  seats: number
  manageUrl: string
}

/**
 * Plain and short, as the owner asked: when the trial ends, what will be
 * charged, and where to change or cancel. HTML is the same text, escaped.
 */
export function trialEndingEmail(d: TrialReminderInput): { subject: string; text: string; html: string } {
  const day = formatDay(d.trialEnd, d.timeZone)
  const amount = formatMoney(d.amountMinor, d.currency)
  const every = d.period === 'yearly' ? 'a year' : 'a month'
  const people = d.seats === 1 ? '1 person' : `${d.seats} people`
  const greeting = d.name.trim() ? `Hi ${d.name.trim()},` : 'Hi,'
  const lines = [
    greeting,
    '',
    `Your ${d.brandName} free trial ends on ${day}.`,
    `After that we will charge your card ${amount} ${every} automatically (${people}, VAT included).`,
    '',
    `To change your card, the number of people or to cancel, go to ${d.manageUrl}`,
    '',
    `— ${d.brandName}`,
  ]
  const text = lines.join('\n')
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const html = `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f1d1a">
<p>${esc(greeting)}</p>
<p>Your ${esc(d.brandName)} free trial ends on <strong>${esc(day)}</strong>.<br>
After that we will charge your card <strong>${esc(amount)}</strong> ${every} automatically (${esc(people)}, VAT included).</p>
<p>To change your card, the number of people or to cancel, go to <a href="${esc(d.manageUrl)}">Settings &rarr; Billing</a>.</p>
<p>— ${esc(d.brandName)}</p>
</body></html>`
  return { subject: `Your ${d.brandName} trial ends on ${day}`, text, html }
}

// ---------------------------------------------------------------------------
// Stripe-Signature (docs.stripe.com/webhooks, "Verify webhook signatures manually")
// ---------------------------------------------------------------------------

/** Five minutes, Stripe's own default tolerance. */
export const SIGNATURE_TOLERANCE_SECONDS = 300

export type SignatureCheck = { ok: true } | { ok: false; reason: 'missing' | 'malformed' | 'stale' | 'mismatch' }

/**
 * Check a Stripe-Signature header against the raw request body.
 *
 * The header is `t=<unix seconds>,v1=<hex>[,v1=<hex>…]` plus entries we
 * ignore (v0, secret, destination, payload — only `t` and `v1` count, which
 * is what stops a downgrade). The signed text is `<t>.<raw body>`, HMAC-SHA256
 * with the endpoint secret. Any one v1 may match (Stripe sends two while a
 * secret is being rolled). The timestamp must be within the tolerance either
 * side of now, so a captured request cannot be replayed later.
 */
export async function verifyStripeSignature(
  rawBody: string,
  header: string | null | undefined,
  secret: string,
  nowMs: number,
  toleranceSeconds = SIGNATURE_TOLERANCE_SECONDS,
): Promise<SignatureCheck> {
  if (!header || !secret) return { ok: false, reason: 'missing' }
  let timestamp: number | null = null
  const signatures: string[] = []
  for (const part of header.split(',')) {
    const at = part.indexOf('=')
    if (at <= 0) continue
    const key = part.slice(0, at).trim()
    const value = part.slice(at + 1).trim()
    if (key === 't') timestamp = /^\d{1,12}$/.test(value) ? Number(value) : null
    else if (key === 'v1' && /^[0-9a-f]{64}$/i.test(value)) signatures.push(value.toLowerCase())
  }
  if (timestamp === null || signatures.length === 0) return { ok: false, reason: 'malformed' }
  if (Math.abs(nowMs / 1000 - timestamp) > toleranceSeconds) return { ok: false, reason: 'stale' }

  const expected = await hmacSha256Hex(secret, `${timestamp}.${rawBody}`)
  for (const candidate of signatures) {
    if (constantTimeEqualHex(candidate, expected)) return { ok: true }
  }
  return { ok: false, reason: 'mismatch' }
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)))
  let hex = ''
  for (const b of mac) hex += b.toString(16).padStart(2, '0')
  return hex
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
