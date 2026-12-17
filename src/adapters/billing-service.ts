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
  seatCount,
  trialEndingEmail,
  type BillingRecord,
  type BillingSettings,
} from '../core/domain/billing.js'
import { hostGate, standingFor } from '../core/domain/bookable.js'
import { resolveHosts } from '../core/domain/hosts.js'
import type { EventType, User } from '../core/domain/types.js'
import type { EnginePorts, Repositories } from '../ports.js'
import type { BillingStore } from './d1/billing.js'
import type { ContractStore } from './d1/contracts.js'
import type { StripeApi, StripeSubscription } from './stripe.js'
import { deliver, deliverPending, queueEmail } from './outbox.js'

export interface BillingPort {
  settings: BillingSettings
  store: BillingStore
  /** Orders, terms consent, and cancellation/withdrawal declarations (migration 0025). */
  contracts: ContractStore
  stripe: StripeApi
}

const DAY = 86_400_000

type Person = { id: string; email: string }

// `standingFor` and `hostGate` live in core/domain/bookable.ts, so the core
// (host changes on a booking) applies the same rule; re-exported here.
export { hostGate, standingFor } from '../core/domain/bookable.js'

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
 * One account never pays twice (pt9):
 *   - when a second subscription of the account is working while the stored
 *     one still is too (both re-read from Stripe), all but the OLDEST are
 *     refunded and cancelled at once and support is emailed (`keepOldest`);
 *   - the write is a compare-and-set on the stored subscription id
 *     (`upsertIf`): two syncs running at the same moment cannot both "see
 *     nothing" and overwrite each other — the loser reads again and finds
 *     the other subscription;
 *   - and the cron sweep (`sweepDuplicates`) re-checks every account that
 *     ordered recently, straight from Stripe, whatever race happened.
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
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await billing.store.get(userId)
    const other = existing?.subscriptionId && existing.subscriptionId !== sub.id && isEntitledStatus(existing.status) ? existing : null
    if (other && !isEntitledStatus(sub.status)) return { userId, subscription: sub, record: other, written: false }
    let target = sub
    if (other) {
      const otherSub = await billing.stripe.getSubscription(other.subscriptionId!)
      if (isEntitledStatus(otherSub.status)) target = await keepOldest(billing, userId, [sub, otherSub], ports)
    }
    const record = recordFromSubscription(target, userId, now)
    if (await billing.store.upsertIf(record, existing?.subscriptionId ?? null)) {
      return { userId, subscription: target, record, written: target.id === sub.id }
    }
    // Another writer changed the account between our read and write: read again.
  }
  throw new Error(`[daybound] could not record subscription ${sub.id} for ${userId}: the account kept changing`)
}

/** What the duplicate guard needs to tell support. */
export type AlertPorts = Pick<EnginePorts, 'email' | 'config' | 'repositories' | 'clock'>

/** Oldest first: `created`, then the id. */
function byAge(a: StripeSubscription, b: StripeSubscription): number {
  return (a.created ?? 0) - (b.created ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

/**
 * Several working subscriptions for one account: keep the OLDEST, refund
 * and cancel every other one now. Each is re-read first; refund before
 * cancel, with a fixed idempotency key per subscription — a cancel that
 * fails throws, the caller (webhook or cron) tries again, and the repeated
 * refund returns the same credit notes instead of paying out twice. A
 * refund that fails is left to a person (support is told); the cancel
 * still happens. Each duplicate is recorded in D1 BEFORE its refund and
 * cancel (`recordDuplicate`), so an interrupted run — even after Stripe
 * already shows it cancelled — is finished by the cron, support's note
 * included. Returns the survivor.
 */
export async function keepOldest(
  billing: BillingPort,
  userId: string,
  subs: StripeSubscription[],
  ports: AlertPorts | undefined,
): Promise<StripeSubscription> {
  const sorted = [...new Map(subs.map((x) => [x.id, x])).values()].sort(byAge)
  const survivor = sorted[0]!
  for (const candidate of sorted.slice(1)) {
    const loser = await billing.stripe.getSubscription(candidate.id)
    if (!isEntitledStatus(loser.status)) continue
    // The obligation first, before anything irreversible: whatever fails from
    // here on, a retry or the cron (`settleDuplicates`) finds it and finishes.
    await billing.store.recordDuplicate({ subscriptionId: loser.id, userId, keptSubscriptionId: survivor.id }, ports?.clock.now() ?? Date.now())
    await settleDuplicate(billing, loser.id, ports)
  }
  return survivor
}

/**
 * Finish one recorded duplicate, from wherever it stopped: refund it (the
 * idempotency key makes a repeat refund nothing twice) and cancel it, then
 * store support's note in the outbox, which sends it. A failed refund is
 * not retried: the note tells support to refund by hand. Without `ports`
 * (no email) it stops before the note; the cron finishes it. Throws on a
 * failure that must be retried.
 */
async function settleDuplicate(billing: BillingPort, subscriptionId: string, ports: AlertPorts | undefined): Promise<void> {
  let row = await billing.store.duplicate(subscriptionId)
  if (!row || row.state === 'notified') return
  const now = () => ports?.clock.now() ?? Date.now()
  if (row.state === 'pending') {
    let outcome: string
    try {
      const r = await billing.stripe.refundSubscription(subscriptionId, `daybound-duplicate:${subscriptionId}`, 'Duplicate subscription: only one plan per account')
      outcome = r.refundedMinor > 0 ? `refunded ${formatMoney(r.refundedMinor, r.currency ?? 'eur')} (credit notes ${r.creditNotes.join(', ')})` : 'nothing had been charged, nothing to refund'
    } catch (err) {
      console.error(`[daybound] duplicate subscription ${subscriptionId}: refund failed`, err)
      outcome = `THE AUTOMATIC REFUND FAILED — refund every paid invoice of ${subscriptionId} by hand`
    }
    try {
      await billing.stripe.cancelSubscription(subscriptionId, 'duplicate')
    } catch (err) {
      // Cancelled already (an earlier try, or a concurrent run) is fine; anything else is retried.
      if (isEntitledStatus((await billing.stripe.getSubscription(subscriptionId)).status)) throw err
    }
    console.warn(`[daybound] account ${row.userId}: kept ${row.keptSubscriptionId}, cancelled duplicate ${subscriptionId}; ${outcome}`)
    await billing.store.settleDuplicate(subscriptionId, outcome, now())
    row = { ...row, state: 'settled', outcome }
  }
  if (!ports) return
  const user = await ports.repositories({ consistency: 'bookmark' }).users.byId(row.userId).catch(() => null)
  const text = [
    `Account ${user?.email ?? row.userId} (${row.userId}) had two working Daybound subscriptions at once (e.g. two payment pages confirmed).`,
    `Kept: ${row.keptSubscriptionId} (the oldest).`,
    `Cancelled now: ${subscriptionId}; ${row.outcome ?? 'see Stripe'}.`,
    'Nothing else to do unless a refund failed. If the customer asks, they keep one plan.',
  ].join('\n')
  const id = `duplicate:${subscriptionId}`
  await queueEmail(ports, billing, {
    id,
    kind: 'duplicate_subscription',
    to: ports.config.supportEmail,
    content: {
      subject: `Duplicate subscription cancelled: ${user?.email ?? row.userId} (${subscriptionId})`,
      text,
      html: `<pre style="font-family:inherit;white-space:pre-wrap">${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>`,
    },
  })
  await billing.store.duplicateNotified(subscriptionId, now())
  await deliver(ports, billing, id)
}

/** The cron: finish every duplicate a run left unfinished (refund, cancel, or support's note). */
export async function settleDuplicates(ports: EnginePorts, billing: BillingPort): Promise<void> {
  for (const id of await billing.store.openDuplicates(50)) {
    await settleDuplicate(billing, id, ports).catch((err) => console.error(`[daybound] duplicate subscription ${id}: could not be finished; next run retries`, err))
  }
}

/**
 * The safety net (every cron tick): for each account that opened a
 * Checkout Session in the last 7 days — Checkout is the only way Daybound
 * makes a subscription — list ALL its subscriptions in Stripe, across
 * customers (two tabs make two customers), and keep only the oldest
 * working one. Independent of webhooks and of D1: whatever race or lost
 * event happened, the account ends up paying for one plan. Idempotent.
 */
export async function sweepDuplicates(ports: EnginePorts, billing: BillingPort, now: number): Promise<void> {
  for (const userId of await billing.contracts.accountsWithOrdersSince(now - 7 * DAY)) {
    try {
      const working = (await billing.stripe.subscriptionsOfAccount(userId)).filter((x) => isEntitledStatus(x.status))
      if (working.length < 2) continue
      const survivor = await keepOldest(billing, userId, working, ports)
      await syncSubscription(billing, survivor.id, now, userId, ports)
    } catch (err) {
      console.error(`[daybound] duplicate sweep failed for ${userId}`, err)
    }
  }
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
  /** `previous_attributes`: on an `*.updated` event, the fields that changed, with their old values. */
  data: { object: Record<string, unknown>; previous_attributes?: Record<string, unknown> }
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
        await billing.stripe.cancelSubscription(record.subscriptionId!, 'account_deleted')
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
  await sweepDuplicates(ports, billing, now)
  await billing.store.pruneEvents(now - 30 * DAY)
  await settleDuplicates(ports, billing)
  // Cancellation, refund and alert emails that could not go out yet (outbox.ts).
  await deliverPending(ports, billing, now)
}

async function setSeats(billing: BillingPort, record: BillingRecord, want: number, now: number): Promise<void> {
  const sub = await billing.stripe.getSubscription(record.subscriptionId!)
  const item = sub.items?.data?.[0]
  if (!item) return
  if (item.quantity !== want) await billing.stripe.setQuantity(sub.id, item.id, want)
  await billing.store.setSeats(record.userId, want, now)
}
