/**
 * Billing behaviour (pt9): where an account stands, keeping Daybound's copy
 * of each subscription in step with Stripe, the webhook events, the seat
 * count, and the trial-ending reminder.
 *
 * One rule runs through it: Daybound's copy is only ever written from a
 * subscription READ BACK from Stripe's API — never from a webhook body or a
 * form. Event bodies can arrive late and out of order; the API answer is the
 * current truth.
 */

import {
  formatMoney,
  isEntitledStatus,
  isExempt,
  seatCount,
  trialEndingEmail,
  type BillingRecord,
  type BillingSettings,
  type BillingStanding,
} from '../core/domain/billing.js'
import { resolveHosts, type HostGate } from '../core/domain/hosts.js'
import type { EventType, User } from '../core/domain/types.js'
import type { EnginePorts, Repositories } from '../ports.js'
import type { BillingStore } from './d1/billing.js'
import type { ContractStore } from './d1/contracts.js'
import type { StripeApi, StripeSubscription } from './stripe.js'

export interface BillingPort {
  settings: BillingSettings
  store: BillingStore
  /** Orders, terms consent, and cancellation/withdrawal declarations (migration 0025). */
  contracts: ContractStore
  stripe: StripeApi
}

const DAY = 86_400_000

type Person = { id: string; email: string }

/** Where this person stands — see `BillingStanding` in core/domain/billing.ts. */
export async function standingFor(billing: BillingPort | undefined, person: Person): Promise<BillingStanding> {
  if (!billing?.settings.enabled) return { kind: 'off' }
  if (isExempt(billing.settings, person.email)) return { kind: 'exempt' }
  const record = await billing.store.get(person.id)
  if (record && isEntitledStatus(record.status)) return { kind: 'paying', record }
  const payer = await billing.store.coveringPayer(person.id)
  if (payer) return { kind: 'covered', by: { name: payer.name, email: payer.email, teamName: payer.teamName } }
  return { kind: 'none', record }
}

/**
 * Who may be booked (pt9, Behrad's rule): a person who is exempt, pays, or
 * is covered by a PAYING manager of one of their teams. Being exempt covers
 * only that person, never their teammates. `undefined` with billing off:
 * everyone may be booked. Answers are kept for the life of the gate (one
 * request), so a page asking about the same person twice reads D1 once.
 */
export function hostGate(billing: BillingPort | undefined): HostGate | undefined {
  if (!billing?.settings.enabled) return undefined
  const seen = new Map<string, Promise<boolean>>()
  return (user) => {
    let answer = seen.get(user.id)
    if (!answer) {
      answer = standingFor(billing, { id: user.id, email: user.email }).then((s) => s.kind !== 'none')
      seen.set(user.id, answer)
    }
    return answer
  }
}

/**
 * Whether an event type's public page takes bookings: at least one of its
 * hosts may be booked — for a collective event, every required host
 * (`gateHosts`). With billing off, always open.
 */
export async function bookingsOpen(
  billing: BillingPort | undefined,
  repos: Repositories,
  eventType: EventType,
  host: User,
): Promise<boolean> {
  const gate = hostGate(billing)
  if (!gate) return true
  return (await resolveHosts(repos, eventType, host, gate)).length > 0
}

/**
 * Whether this person may use the API and MCP connections (pt9, Behrad
 * 17.12.2026: "both should be behind the paywall"). Same rule as the
 * dashboard: exempt, paying or covered by a team payer. With billing off,
 * always yes.
 */
export async function hasPlan(billing: BillingPort | undefined, person: Person): Promise<boolean> {
  return (await standingFor(billing, person)).kind !== 'none'
}

/** The message an API or MCP caller without a plan sees. */
export function noPlanMessage(baseUrl: string): string {
  return `This Daybound account has no active plan. Choose a plan at ${baseUrl.replace(/\/$/, '')}/dashboard/billing to use the API and AI assistant connections.`
}

/** How many people this subscriber should be paying for right now. */
export async function desiredSeats(billing: BillingPort, subscriber: Person): Promise<number> {
  const people = await billing.store.peopleManagedBy(subscriber.id)
  return seatCount({ userId: subscriber.id }, people, billing.settings)
}

// ---------------------------------------------------------------------------
// Keeping Daybound's copy in step with Stripe
// ---------------------------------------------------------------------------

export function idOf(value: unknown): string | null {
  if (typeof value === 'string' && value) return value
  if (value && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'string') return (value as { id: string }).id
  return null
}

export function recordFromSubscription(sub: StripeSubscription, userId: string, now: number): BillingRecord {
  const item = sub.items?.data?.[0]
  const interval = item?.price?.recurring?.interval
  return {
    userId,
    customerId: idOf(sub.customer),
    subscriptionId: sub.id,
    status: sub.status,
    period: interval === 'year' ? 'yearly' : interval === 'month' ? 'monthly' : null,
    seats: item?.quantity ?? 0,
    trialEnd: sub.trial_end ? sub.trial_end * 1000 : null,
    cancelAtPeriodEnd: sub.cancel_at_period_end === true || sub.cancel_at != null,
    currentPeriodEnd: item?.current_period_end ? item.current_period_end * 1000 : null,
    updatedAt: now,
  }
}

export interface SyncResult {
  userId: string
  subscription: StripeSubscription
  record: BillingRecord
  /** False when an older subscription's event was ignored because a newer one is working. */
  written: boolean
}

/**
 * Read the subscription from Stripe and store it against its account.
 *
 * Which account: the `daybound_user_id` Daybound put on the subscription at
 * checkout, else the account already holding this subscription or customer,
 * else the Checkout Session's reference (`hintUserId`). A late event about
 * an old, finished subscription never overwrites a newer working one.
 *
 * One account never pays twice (pt9): when a second subscription of the
 * same account is working while the stored one still is too — two payment
 * tabs, both confirmed — the NEWER one is refunded and cancelled in Stripe at
 * once, support is emailed, and the record keeps pointing at the older one.
 * Both are re-read from Stripe first; a retry finds the newer one cancelled
 * and changes nothing.
 */
export async function syncSubscription(
  billing: BillingPort,
  subscriptionId: string,
  now: number,
  hintUserId?: string | null,
  ports?: AlertPorts,
): Promise<SyncResult | null> {
  const sub = await billing.stripe.getSubscription(subscriptionId)
  const customerId = idOf(sub.customer)
  const userId =
    sub.metadata?.['daybound_user_id'] ||
    (await billing.store.bySubscription(sub.id))?.userId ||
    hintUserId ||
    (customerId ? (await billing.store.byCustomer(customerId))?.userId : null) ||
    null
  if (!userId) {
    console.warn(`[daybound] Stripe subscription ${sub.id} has no Daybound account; ignored`)
    return null
  }
  const existing = await billing.store.get(userId)
  const other = existing?.subscriptionId && existing.subscriptionId !== sub.id && isEntitledStatus(existing.status) ? existing : null
  if (other && !isEntitledStatus(sub.status)) return { userId, subscription: sub, record: other, written: false }
  if (other) {
    const otherSub = await billing.stripe.getSubscription(other.subscriptionId!)
    if (isEntitledStatus(otherSub.status)) {
      const survivor = await resolveDuplicate(billing, userId, sub, otherSub, ports)
      const record = recordFromSubscription(survivor, userId, now)
      await billing.store.upsert(record)
      return { userId, subscription: survivor, record, written: survivor.id === sub.id }
    }
  }
  const record = recordFromSubscription(sub, userId, now)
  await billing.store.upsert(record)
  return { userId, subscription: sub, record, written: true }
}

/** What the duplicate guard needs to tell support. */
export type AlertPorts = Pick<EnginePorts, 'email' | 'config' | 'repositories'>

/** The newer of two working subscriptions of one account: later `created`, then the larger id. */
function newerOf(a: StripeSubscription, b: StripeSubscription): StripeSubscription {
  const ca = a.created ?? 0
  const cb = b.created ?? 0
  if (ca !== cb) return ca > cb ? a : b
  return a.id > b.id ? a : b
}

/**
 * Two working subscriptions for one account: refund and cancel the newer one
 * now, keep the older. Refund before cancel, with a fixed idempotency key: a
 * cancel that fails throws, Stripe retries the event, and the repeated refund
 * returns the same credit notes instead of paying out twice. A refund that
 * fails is left to a person (support is told); the cancel still happens.
 * Returns the survivor.
 */
async function resolveDuplicate(
  billing: BillingPort,
  userId: string,
  a: StripeSubscription,
  b: StripeSubscription,
  ports: AlertPorts | undefined,
): Promise<StripeSubscription> {
  const loser = newerOf(a, b)
  const survivor = loser.id === a.id ? b : a
  let refund: string
  try {
    const r = await billing.stripe.refundSubscription(loser.id, `daybound-duplicate:${loser.id}`, 'Duplicate subscription: only one plan per account')
    refund = r.refundedMinor > 0 ? `refunded ${formatMoney(r.refundedMinor, r.currency ?? 'eur')} (credit notes ${r.creditNotes.join(', ')})` : 'nothing had been charged, nothing to refund'
  } catch (err) {
    console.error(`[daybound] duplicate subscription ${loser.id}: refund failed`, err)
    refund = `THE AUTOMATIC REFUND FAILED — refund every paid invoice of ${loser.id} by hand`
  }
  await billing.stripe.cancelSubscription(loser.id)
  console.warn(`[daybound] account ${userId} had two working subscriptions: kept ${survivor.id}, cancelled ${loser.id}; ${refund}`)
  if (ports) {
    try {
      const user = await ports.repositories({ consistency: 'bookmark' }).users.byId(userId)
      const text = [
        `Account ${user?.email ?? userId} (${userId}) had two working Daybound subscriptions at once (two payment pages confirmed).`,
        `Kept: ${survivor.id} (the older one).`,
        `Cancelled now: ${loser.id}; ${refund}.`,
        'Nothing else to do unless the refund failed. If the customer asks, they keep one plan.',
      ].join('\n')
      await ports.email.send({
        to: ports.config.supportEmail,
        subject: `Duplicate subscription cancelled: ${user?.email ?? userId}`,
        text,
        html: `<pre style="font-family:inherit;white-space:pre-wrap">${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>`,
      })
    } catch (err) {
      console.error(`[daybound] duplicate subscription ${loser.id}: support email failed`, err)
    }
  }
  return survivor
}

/**
 * Whether this account already has a working plan in Stripe — including one
 * paid a moment ago in another payment tab whose webhook has not arrived
 * yet: the account's other recent Checkout Sessions are read back, and a
 * finished one is recorded on the spot. `except` is the session being paid
 * right now.
 */
export async function alreadySubscribed(billing: BillingPort, userId: string, now: number, ports: AlertPorts, except?: string): Promise<boolean> {
  const record = await billing.store.get(userId)
  if (record?.subscriptionId && isEntitledStatus(record.status)) return true
  for (const id of await billing.contracts.recentOrders(userId, now - DAY)) {
    if (id === except) continue
    const session = await billing.stripe.getCheckoutSession(id)
    const subId = idOf(session.subscription)
    if (session.status !== 'complete' || !subId || session.client_reference_id !== userId) continue
    const result = await syncSubscription(billing, subId, now, userId, ports)
    if (result && isEntitledStatus(result.record.status)) return true
  }
  return false
}

// ---------------------------------------------------------------------------
// Webhook events
// ---------------------------------------------------------------------------

export interface StripeEvent {
  id: string
  type: string
  data: { object: Record<string, unknown> }
}

export const HANDLED_EVENTS = new Set([
  'checkout.session.completed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'customer.subscription.trial_will_end',
  'invoice.payment_failed',
  'invoice.paid',
])

/** The subscription an invoice belongs to, in the current API shape (parent.subscription_details) or the older one. */
export function invoiceSubscriptionId(invoice: Record<string, unknown>): string | null {
  const parent = invoice['parent'] as { subscription_details?: { subscription?: unknown } } | null | undefined
  return idOf(parent?.subscription_details?.subscription) ?? idOf(invoice['subscription'])
}

/** Act on one verified, first-time event. Throws on failure, so the route answers 500 and Stripe retries. */
export async function handleStripeEvent(ports: EnginePorts, billing: BillingPort, event: StripeEvent): Promise<void> {
  const now = ports.clock.now()
  const obj = event.data?.object ?? {}
  switch (event.type) {
    case 'checkout.session.completed': {
      if (obj['mode'] !== 'subscription') return
      const subId = idOf(obj['subscription'])
      if (!subId) return
      const ref = typeof obj['client_reference_id'] === 'string' ? obj['client_reference_id'] : null
      await syncSubscription(billing, subId, now, ref, ports)
      return
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      const subId = idOf(obj['id'])
      if (subId) await syncSubscription(billing, subId, now, null, ports)
      return
    }
    case 'customer.subscription.trial_will_end': {
      const subId = idOf(obj['id'])
      if (!subId) return
      const result = await syncSubscription(billing, subId, now, null, ports)
      if (result) await sendTrialReminder(ports, result)
      return
    }
    case 'invoice.paid':
    case 'invoice.payment_failed': {
      const subId = invoiceSubscriptionId(obj)
      if (subId) await syncSubscription(billing, subId, now, null, ports)
      return
    }
    default:
      return
  }
}

/**
 * The reminder 3 days before the trial ends — only when the subscription,
 * as Stripe has it right now, is still on trial and not set to cancel.
 * Returns whether an email went out.
 */
export async function sendTrialReminder(ports: EnginePorts, result: SyncResult): Promise<boolean> {
  const sub = result.subscription
  const now = ports.clock.now()
  if (sub.status !== 'trialing') return false
  if (sub.cancel_at_period_end || sub.cancel_at != null) return false
  if (!sub.trial_end || sub.trial_end * 1000 <= now) return false
  const user = await ports.repositories({ consistency: 'bookmark' }).users.byId(result.userId)
  if (!user) return false

  const items = sub.items?.data ?? []
  const amountMinor = items.reduce((sum, i) => sum + (i.price?.unit_amount ?? 0) * (i.quantity ?? 1), 0)
  const currency = items[0]?.price?.currency ?? 'eur'
  const content = trialEndingEmail({
    brandName: ports.config.brandName,
    name: user.name,
    trialEnd: sub.trial_end * 1000,
    timeZone: user.tz,
    amountMinor,
    currency,
    period: result.record.period,
    seats: items[0]?.quantity ?? 1,
    manageUrl: `${ports.config.baseUrl.replace(/\/$/, '')}/dashboard/settings/billing`,
  })
  await ports.email.send({ to: user.email, ...(user.name ? { toName: user.name } : {}), ...content })
  return true
}

// ---------------------------------------------------------------------------
// The seat job (every cron tick)
// ---------------------------------------------------------------------------

/**
 * Keep each subscription's quantity equal to the people it covers, and
 * cancel the subscription of an account that was deleted. Cheap when nothing
 * changed: one D1 read per subscriber, and a Stripe call only on a change.
 */
export async function reconcileBilling(ports: EnginePorts, billing: BillingPort, now: number): Promise<void> {
  const repos = ports.repositories({ consistency: 'bookmark' })
  for (const { record, userExists } of await billing.store.listEntitled()) {
    try {
      if (!userExists) {
        await billing.stripe.cancelSubscription(record.subscriptionId!)
        await syncSubscription(billing, record.subscriptionId!, now, record.userId, ports)
        continue
      }
      const user = await repos.users.byId(record.userId)
      if (!user) continue
      const want = await desiredSeats(billing, { id: user.id, email: user.email })
      if (want === record.seats) continue
      await setSeats(billing, record, want, now)
    } catch (err) {
      console.error(`[daybound] billing reconcile failed for ${record.userId}`, err)
    }
  }
  await billing.store.pruneEvents(now - 30 * DAY)
}

async function setSeats(billing: BillingPort, record: BillingRecord, want: number, now: number): Promise<void> {
  const sub = await billing.stripe.getSubscription(record.subscriptionId!)
  const item = sub.items?.data?.[0]
  if (!item) return
  if (item.quantity !== want) await billing.stripe.setQuantity(sub.id, item.id, want)
  await billing.store.setSeats(record.userId, want, now)
}
