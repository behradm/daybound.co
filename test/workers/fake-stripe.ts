/**
 * A fake Stripe for the Workers tests (pt9): subscriptions and Checkout
 * Sessions in memory, every call recorded. Shared by billing.test.ts and
 * consumer-law.test.ts.
 */

import type { CheckoutInput, PaidInvoice, RefundResult, StripeApi, StripeCheckoutSession, StripePrice, StripeSubscription } from '../../src/adapters/stripe.js'

const DAY = 86_400_000

export class FakeStripe implements StripeApi {
  subs = new Map<string, StripeSubscription>()
  sessions = new Map<string, StripeCheckoutSession>()
  /** Paid amount per subscription, refunded by `refundSubscription`. */
  paid = new Map<string, number>()
  /** Paid invoices per subscription, newest first, for `listPaidInvoices`. */
  invoices = new Map<string, PaidInvoice[]>()
  calls: Array<{ fn: string; args: unknown }> = []
  failNextGet = false
  failRefund = false
  private sessionSeq = 0

  constructor(private readonly now: () => number) {}

  sub(
    id: string,
    o: { user?: string; status: string; qty?: number; interval?: 'month' | 'year'; trialEnd?: number | null; cancelAtPeriodEnd?: boolean; customer?: string; created?: number; periodStart?: number; periodEnd?: number },
  ): StripeSubscription {
    const s: StripeSubscription = {
      id,
      status: o.status,
      customer: o.customer ?? `cus_${id}`,
      created: o.created ?? Math.floor(this.now() / 1000),
      cancel_at_period_end: o.cancelAtPeriodEnd ?? false,
      cancel_at: null,
      trial_end: o.trialEnd === undefined ? null : o.trialEnd,
      metadata: o.user ? { daybound_user_id: o.user } : {},
      items: {
        data: [
          {
            id: `si_${id}`,
            quantity: o.qty ?? 1,
            ...(o.periodStart ? { current_period_start: o.periodStart } : {}),
            current_period_end: o.periodEnd ?? Math.floor((this.now() + 30 * DAY) / 1000),
            price: {
              id: o.interval === 'year' ? 'price_yearly' : 'price_monthly',
              unit_amount: o.interval === 'year' ? 3600 : 400,
              currency: 'eur',
              recurring: { interval: o.interval ?? 'month' },
            },
          },
        ],
      },
    }
    if (s.cancel_at_period_end) s.cancel_at = s.items.data[0]!.current_period_end ?? null
    this.subs.set(id, s)
    return s
  }

  async getPrice(key: string): Promise<StripePrice | null> {
    this.calls.push({ fn: 'getPrice', args: key })
    if (key === 'daybound_person_monthly') return { id: 'price_monthly', unit_amount: 400, currency: 'eur', recurring: { interval: 'month' }, tax_behavior: 'inclusive' }
    if (key === 'daybound_person_yearly') return { id: 'price_yearly', unit_amount: 3600, currency: 'eur', recurring: { interval: 'year' }, tax_behavior: 'inclusive' }
    return null
  }
  async createCheckoutSession(input: CheckoutInput) {
    this.calls.push({ fn: 'createCheckoutSession', args: input })
    const id = `cs_test_${++this.sessionSeq}`
    const s: StripeCheckoutSession = {
      id,
      url: null,
      client_secret: `${id}_secret_abc`,
      ui_mode: 'elements',
      client_reference_id: input.userId,
      customer: null,
      subscription: null,
      status: 'open',
      mode: 'subscription',
    }
    this.sessions.set(id, s)
    return s
  }
  async getCheckoutSession(id: string) {
    this.calls.push({ fn: 'getCheckoutSession', args: id })
    const s = this.sessions.get(id)
    if (!s) throw new Error('no such session')
    return structuredClone(s)
  }
  async getSubscription(id: string) {
    this.calls.push({ fn: 'getSubscription', args: id })
    if (this.failNextGet) {
      this.failNextGet = false
      throw new Error('Stripe is down')
    }
    const s = this.subs.get(id)
    if (!s) throw new Error(`no such subscription ${id}`)
    return structuredClone(s)
  }
  async setQuantity(subscriptionId: string, itemId: string, quantity: number) {
    this.calls.push({ fn: 'setQuantity', args: { subscriptionId, itemId, quantity } })
    const s = this.subs.get(subscriptionId)!
    s.items.data[0]!.quantity = quantity
    return structuredClone(s)
  }
  async cancelSubscription(subscriptionId: string, why: string) {
    this.calls.push({ fn: 'cancelSubscription', args: subscriptionId })
    const s = this.subs.get(subscriptionId)!
    s.status = 'canceled'
    s.canceled_at = s.ended_at = Math.floor(this.now() / 1000)
    s.cancel_at = null
    s.cancel_at_period_end = false
    s.cancellation_details = { comment: `daybound:${why}`, reason: 'cancellation_requested' }
    return structuredClone(s)
  }
  /** Original period ends a `cancel_at` shortened, restored on resume (as Stripe does; seen in test mode 17.12.2026). */
  private shortened = new Map<string, number>()
  async scheduleCancel(subscriptionId: string, at: 'period_end' | number, mark?: string) {
    this.calls.push({ fn: 'scheduleCancel', args: { subscriptionId, at } })
    const s = this.subs.get(subscriptionId)!
    if (mark) s.metadata = { ...s.metadata, daybound_cancel: mark }
    const item = s.items.data[0]!
    if (at === 'period_end') {
      s.cancel_at_period_end = true
      s.cancel_at = item.current_period_end ?? null
    } else {
      s.cancel_at_period_end = false
      s.cancel_at = at
      // Stripe: a cancel_at before the period end shortens the period.
      if (item.current_period_end && at < item.current_period_end) {
        if (!this.shortened.has(s.id)) this.shortened.set(s.id, item.current_period_end)
        item.current_period_end = at
      }
    }
    return structuredClone(s)
  }
  async resume(sub: Pick<StripeSubscription, 'id' | 'cancel_at_period_end' | 'cancel_at'>) {
    this.calls.push({ fn: 'resume', args: sub.id })
    const s = this.subs.get(sub.id)!
    s.cancel_at_period_end = false
    s.cancel_at = null
    const { daybound_cancel: _mark, ...rest } = s.metadata
    s.metadata = rest
    const original = this.shortened.get(s.id)
    if (original) s.items.data[0]!.current_period_end = original
    this.shortened.delete(s.id)
    return structuredClone(s)
  }
  async refundSubscription(subscriptionId: string, idempotencyKey: string): Promise<RefundResult> {
    this.calls.push({ fn: 'refundSubscription', args: { subscriptionId, idempotencyKey } })
    if (this.failRefund) throw new Error('refund failed')
    const amount = this.paid.get(subscriptionId) ?? 0
    return { refundedMinor: amount, currency: amount ? 'eur' : null, creditNotes: amount ? ['cn_1'] : [] }
  }
  async subscriptionsOfAccount(userId: string): Promise<StripeSubscription[]> {
    this.calls.push({ fn: 'subscriptionsOfAccount', args: userId })
    return [...this.subs.values()].filter((s) => s.metadata?.['daybound_user_id'] === userId).map((s) => structuredClone(s))
  }
  async listPaidInvoices(subscriptionId: string): Promise<PaidInvoice[]> {
    this.calls.push({ fn: 'listPaidInvoices', args: subscriptionId })
    return structuredClone(this.invoices.get(subscriptionId) ?? [])
  }
  async createPortalSession(input: { customerId: string; returnUrl: string; configuration?: string; flow?: string }) {
    this.calls.push({ fn: 'createPortalSession', args: input })
    return { url: `https://billing.stripe.test/p/session/${input.customerId}` }
  }
  count(fn: string) {
    return this.calls.filter((c) => c.fn === fn).length
  }
  last(fn: string) {
    return [...this.calls].reverse().find((c) => c.fn === fn)?.args as Record<string, unknown> | undefined
  }
}
