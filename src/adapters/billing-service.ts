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
  isEntitledStatus,
  isExempt,
  seatCount,
  trialEndingEmail,
  type BillingRecord,
  type BillingSettings,
  type BillingStanding,
} from '../core/domain/billing.js'
import type { EnginePorts } from '../ports.js'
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
 * Whether a public booking page takes bookings. A personal page follows its
 * host; a team page stays open while any of the team's managers may use
 * Daybound. With billing off, always open.
 */
export async function bookingsOpen(
  billing: BillingPort | undefined,
  host: Person,
  team: { id: string } | null | undefined,
): Promise<boolean> {
  if (!billing?.settings.enabled) return true
  if (team) {
    for (const m of await billing.store.teamManagers(team.id)) {
      if ((await standingFor(billing, { id: m.userId, email: m.email })).kind !== 'none') return true
    }
    return false
  }
  return (await standingFor(billing, host)).kind !== 'none'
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
 */
export async function syncSubscription(
  billing: BillingPort,
  subscriptionId: string,
  now: number,
  hintUserId?: string | null,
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
  const record = recordFromSubscription(sub, userId, now)
  const existing = await billing.store.get(userId)
  const olderLosing =
    existing?.subscriptionId &&
    existing.subscriptionId !== sub.id &&
    isEntitledStatus(existing.status) &&
    !isEntitledStatus(sub.status)
  if (olderLosing) return { userId, subscription: sub, record: existing!, written: false }
  await billing.store.upsert(record)
  return { userId, subscription: sub, record, written: true }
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
      await syncSubscription(billing, subId, now, ref)
      return
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      const subId = idOf(obj['id'])
      if (subId) await syncSubscription(billing, subId, now)
      return
    }
    case 'customer.subscription.trial_will_end': {
      const subId = idOf(obj['id'])
      if (!subId) return
      const result = await syncSubscription(billing, subId, now)
      if (result) await sendTrialReminder(ports, result)
      return
    }
    case 'invoice.paid':
    case 'invoice.payment_failed': {
      const subId = invoiceSubscriptionId(obj)
      if (subId) await syncSubscription(billing, subId, now)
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
        await syncSubscription(billing, record.subscriptionId!, now, record.userId)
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
