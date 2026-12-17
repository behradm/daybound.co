/**
 * The few Stripe API calls Daybound makes, over plain `fetch` (pt9).
 *
 * No SDK: Daybound needs seven calls and one signature check, all of them
 * form-encoded POSTs or GETs, so a dependency would add far more code than
 * it saves. The API version is pinned, so a change of the account's default
 * version in the Stripe dashboard cannot change the shape of what comes back.
 *
 * Every function throws `StripeError` on a non-2xx answer; callers decide
 * whether that is a 500 (webhook: Stripe retries) or a friendly page.
 */

export const STRIPE_API_VERSION = '2026-11-18.endive'
const API = 'https://api.stripe.com/v1'

export class StripeError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    message: string,
  ) {
    super(message)
    this.name = 'StripeError'
  }
}

/** `cancellation_details.comment` prefix of every subscription Daybound itself cancelled now. */
export const DAYBOUND_CANCEL_COMMENT = 'daybound:'

/** The parts of a Stripe Subscription Daybound reads. Times are unix SECONDS, as Stripe sends them. */
export interface StripeSubscription {
  id: string
  status: string
  customer: string
  /** When the subscription was created: the moment the contract was made (unix seconds). */
  created?: number
  /** When the subscription started (unix seconds); differs from `created` only when backdated. */
  start_date?: number
  cancel_at_period_end: boolean
  cancel_at: number | null
  trial_end: number | null
  /** When it was cancelled: for an end set ahead, the time of the request, not the end (unix seconds). */
  canceled_at?: number | null
  /** When it actually ended (unix seconds). */
  ended_at?: number | null
  /** `comment` starts with "daybound:" when Daybound ended it itself (`cancelSubscription`). */
  cancellation_details?: { comment?: string | null; reason?: string | null } | null
  metadata: Record<string, string>
  items: {
    data: Array<{
      id: string
      quantity: number | null
      current_period_start?: number
      current_period_end?: number
      price: {
        id: string
        unit_amount: number | null
        currency: string
        recurring: { interval: string; interval_count?: number } | null
        lookup_key?: string | null
      }
    }>
  }
}

export interface StripeCheckoutSession {
  id: string
  url: string | null
  /** For `ui_mode: 'elements'`: handed to Stripe.js on Daybound's own payment page. */
  client_secret?: string | null
  ui_mode?: string
  amount_total?: number | null
  currency?: string | null
  expires_at?: number
  client_reference_id: string | null
  customer: string | null
  subscription: string | null
  status: string | null
  mode: string
}

export interface CheckoutInput {
  priceId: string
  quantity: number
  userId: string
  email: string
  /** Re-use the Stripe customer from an earlier subscription, so invoices stay in one place. */
  customerId?: string | null
  /** Where Stripe.js sends the customer after the order (`{CHECKOUT_SESSION_ID}` is filled in by Stripe). */
  returnUrl: string
  trialDays: number
}

/** The parts of a Stripe Price Daybound shows on its payment page. */
export interface StripePrice {
  id: string
  unit_amount: number | null
  currency: string
  recurring: { interval: string; interval_count?: number } | null
  tax_behavior?: string | null
}

/** What a withdrawal refunded: the total, and the credit notes that carry it (one per paid invoice). */
export interface RefundResult {
  refundedMinor: number
  currency: string | null
  creditNotes: string[]
}

/** A paid invoice of a subscription, as `listPaidInvoices` returns it. */
export interface PaidInvoice {
  id: string
  amount_paid: number
  currency: string
  /** e.g. subscription_create, subscription_cycle (a new period), subscription_update (a proration). */
  billing_reason: string | null
  created: number
  /**
   * The service period the invoice paid for (unix seconds), from its
   * subscription line: the ORIGINAL paid-through date, which a later
   * `cancel_at` does not shorten (Stripe shortens only the subscription's
   * `current_period_end`). Null when the invoice has no subscription line.
   */
  period_start: number | null
  period_end: number | null
}

export interface StripeApi {
  /** The active price for a lookup key, or for a `price_…` id; null when there is none. */
  getPrice(idOrLookupKey: string): Promise<StripePrice | null>
  createCheckoutSession(input: CheckoutInput): Promise<StripeCheckoutSession>
  getCheckoutSession(id: string): Promise<StripeCheckoutSession>
  getSubscription(id: string): Promise<StripeSubscription>
  /** Set the quantity of the subscription's (only) item. */
  setQuantity(subscriptionId: string, itemId: string, quantity: number): Promise<StripeSubscription>
  /**
   * Cancel now (the account was deleted, a consumer withdrew, a duplicate).
   * `why` goes to `cancellation_details.comment` as "daybound:<why>" in the
   * same call: the webhook knows the end was Daybound's own.
   */
  cancelSubscription(subscriptionId: string, why: string): Promise<StripeSubscription>
  /**
   * End the subscription later: at the end of the paid period, or at a
   * given moment (unix seconds) after it, without prorating. Stripe refuses
   * both `cancel_at_period_end` and `cancel_at` in one call, so it is one or
   * the other.
   */
  /**
   * `mark`: written in the same call to `metadata.daybound_cancel` — the
   * `cancel_at` (unix seconds) Daybound's own cancellation set, so the
   * webhook can tell it apart from one made in the Stripe Dashboard.
   */
  scheduleCancel(subscriptionId: string, at: 'period_end' | number, mark?: string): Promise<StripeSubscription>
  /**
   * Undo a scheduled end (`cancel_at_period_end` and a `cancel_at` are each
   * cleared on their own) and clear `metadata.daybound_cancel`, so a later
   * end set outside Daybound for the same date is not taken for Daybound's.
   * Stripe then restores the period end a `cancel_at` had shortened
   * (checked in test mode 17.12.2026).
   */
  resume(subscription: Pick<StripeSubscription, 'id' | 'cancel_at_period_end' | 'cancel_at'>): Promise<StripeSubscription>
  /**
   * Refund every paid invoice of a subscription in full, each through a
   * credit note (so the VAT on the invoice is corrected too, not only the
   * money). `idempotencyKey` makes a retry refund nothing twice.
   */
  refundSubscription(subscriptionId: string, idempotencyKey: string, memo?: string): Promise<RefundResult>
  /**
   * Every subscription Daybound made for one account, any customer, any
   * status (Stripe Search on `metadata['daybound_user_id']`; results can be
   * up to a minute behind, so callers re-read before acting).
   */
  subscriptionsOfAccount(userId: string): Promise<StripeSubscription[]>
  /** The subscription's paid invoices, newest first (up to 100). */
  listPaidInvoices(subscriptionId: string): Promise<PaidInvoice[]>
  createPortalSession(input: { customerId: string; returnUrl: string; configuration?: string; flow?: 'payment_method_update' }): Promise<{ url: string }>
}

/**
 * Stripe's form encoding: nested objects as `a[b][c]=v`, arrays as `a[0]=v`.
 * `undefined` and `null` are skipped.
 */
export function formEncode(params: Record<string, unknown>): string {
  const out = new URLSearchParams()
  const walk = (prefix: string, value: unknown): void => {
    if (value === undefined || value === null) return
    if (Array.isArray(value)) {
      value.forEach((v, i) => walk(`${prefix}[${i}]`, v))
    } else if (typeof value === 'object') {
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) walk(prefix ? `${prefix}[${k}]` : k, v)
    } else {
      out.append(prefix, String(value))
    }
  }
  walk('', params)
  return out.toString()
}

export function createStripeApi(opts: { secretKey: string; fetch?: typeof fetch }): StripeApi {
  const doFetch = opts.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init))

  async function call<T>(method: 'GET' | 'POST' | 'DELETE', path: string, params?: Record<string, unknown>, idempotencyKey?: string): Promise<T> {
    const body = params && method !== 'GET' ? formEncode(params) : undefined
    const query = params && method === 'GET' ? `?${formEncode(params)}` : ''
    const res = await doFetch(`${API}${path}${query}`, {
      method,
      headers: {
        authorization: `Bearer ${opts.secretKey}`,
        'stripe-version': STRIPE_API_VERSION,
        ...(body !== undefined ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
        ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
      },
      ...(body !== undefined ? { body } : {}),
    })
    const json = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } }
    if (!res.ok) {
      // Stripe's message never contains the key; still, keep it short.
      throw new StripeError(res.status, json.error?.code ?? null, `Stripe ${method} ${path} failed (${res.status}): ${json.error?.message ?? 'no message'}`)
    }
    return json as T
  }

  return {
    async getPrice(idOrLookupKey) {
      if (idOrLookupKey.startsWith('price_')) return call<StripePrice>('GET', `/prices/${encodeURIComponent(idOrLookupKey)}`)
      const list = await call<{ data: StripePrice[] }>('GET', '/prices', {
        lookup_keys: [idOrLookupKey],
        active: true,
      })
      return list.data[0] ?? null
    },

    async createCheckoutSession(i) {
      return call<StripeCheckoutSession>('POST', '/checkout/sessions', {
        mode: 'subscription',
        // Daybound's own payment page with Stripe.js (§ 312j BGB): Stripe's
        // hosted page cannot carry the "order with obligation to pay"
        // button. The number of people is chosen on Daybound's plan page and
        // shown above the button, so it is fixed here.
        ui_mode: 'elements',
        line_items: [{ price: i.priceId, quantity: i.quantity }],
        // Card always: the trial ends in an automatic charge (owner's decision).
        payment_method_collection: 'always',
        automatic_tax: { enabled: true },
        billing_address_collection: 'required',
        client_reference_id: i.userId,
        ...(i.customerId
          ? { customer: i.customerId, customer_update: { address: 'auto' } }
          : { customer_email: i.email }),
        subscription_data: {
          // The free trial is once per account: a returning customer gets
          // trialDays 0 and is charged at checkout.
          ...(i.trialDays > 0
            ? {
                trial_period_days: i.trialDays,
                // Should a card ever be missing at the end of the trial,
                // cancel rather than leave an unpaid subscription running.
                trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
              }
            : {}),
          metadata: { daybound_user_id: i.userId },
        },
        metadata: { daybound_user_id: i.userId },
        return_url: i.returnUrl,
      })
    },

    async getCheckoutSession(id) {
      return call<StripeCheckoutSession>('GET', `/checkout/sessions/${encodeURIComponent(id)}`)
    },

    async getSubscription(id) {
      return call<StripeSubscription>('GET', `/subscriptions/${encodeURIComponent(id)}`)
    },

    async setQuantity(subscriptionId, itemId, quantity) {
      return call<StripeSubscription>('POST', `/subscriptions/${encodeURIComponent(subscriptionId)}`, {
        items: [{ id: itemId, quantity }],
      })
    },

    async cancelSubscription(subscriptionId, why) {
      return call<StripeSubscription>('DELETE', `/subscriptions/${encodeURIComponent(subscriptionId)}`, {
        cancellation_details: { comment: `${DAYBOUND_CANCEL_COMMENT}${why}` },
      })
    },

    async scheduleCancel(subscriptionId, at, mark) {
      return call<StripeSubscription>('POST', `/subscriptions/${encodeURIComponent(subscriptionId)}`, {
        ...(at === 'period_end' ? { cancel_at_period_end: true } : { cancel_at: at, proration_behavior: 'none' }),
        ...(mark ? { metadata: { daybound_cancel: mark } } : {}),
      })
    },

    async resume(sub) {
      return call<StripeSubscription>(
        'POST',
        `/subscriptions/${encodeURIComponent(sub.id)}`,
        { ...(sub.cancel_at_period_end ? { cancel_at_period_end: false } : { cancel_at: '' }), metadata: { daybound_cancel: '' } },
      )
    },

    async refundSubscription(subscriptionId, idempotencyKey, memo = 'Withdrawal from the contract') {
      const out: RefundResult = { refundedMinor: 0, currency: null, creditNotes: [] }
      const invoices = await call<{ data: Array<{ id: string; amount_paid: number; currency: string }> }>('GET', '/invoices', {
        subscription: subscriptionId,
        status: 'paid',
        limit: 100,
      })
      for (const inv of invoices.data) {
        if (!(inv.amount_paid > 0)) continue
        const note = await call<{ id: string; total: number }>(
          'POST',
          '/credit_notes',
          { invoice: inv.id, amount: inv.amount_paid, refund_amount: inv.amount_paid, reason: 'order_change', memo },
          `${idempotencyKey}:${inv.id}`,
        )
        out.refundedMinor += inv.amount_paid
        out.currency = inv.currency
        out.creditNotes.push(note.id)
      }
      return out
    },

    async subscriptionsOfAccount(userId) {
      if (!/^[A-Za-z0-9_-]+$/.test(userId)) throw new Error('unexpected account id for a Stripe search')
      const out: StripeSubscription[] = []
      let page: string | undefined
      for (let i = 0; i < 10; i++) {
        const r = await call<{ data: StripeSubscription[]; has_more: boolean; next_page: string | null }>('GET', '/subscriptions/search', {
          query: `metadata['daybound_user_id']:'${userId}'`,
          limit: 100,
          ...(page ? { page } : {}),
        })
        out.push(...r.data)
        if (!r.has_more || !r.next_page) break
        page = r.next_page
      }
      return out
    },

    async listPaidInvoices(subscriptionId) {
      type Line = { period?: { start?: number; end?: number }; parent?: { type?: string } | null }
      const invoices = await call<{ data: Array<Omit<PaidInvoice, 'period_start' | 'period_end'> & { lines?: { data?: Line[] } }> }>('GET', '/invoices', {
        subscription: subscriptionId,
        status: 'paid',
        limit: 100,
      })
      return invoices.data.map((i) => {
        // The subscription line carries the period paid for (a proration line ends there too).
        const lines = (i.lines?.data ?? []).filter((l) => l.parent?.type === 'subscription_item_details' && l.period?.end)
        const line = lines.sort((a, b) => (b.period!.end ?? 0) - (a.period!.end ?? 0))[0]
        return {
          id: i.id,
          amount_paid: i.amount_paid,
          currency: i.currency,
          billing_reason: i.billing_reason ?? null,
          created: i.created,
          period_start: line?.period?.start ?? null,
          period_end: line?.period?.end ?? null,
        }
      })
    },

    async createPortalSession(i) {
      return call<{ url: string }>('POST', '/billing_portal/sessions', {
        customer: i.customerId,
        return_url: i.returnUrl,
        ...(i.configuration ? { configuration: i.configuration } : {}),
        ...(i.flow ? { flow_data: { type: i.flow } } : {}),
      })
    },
  }
}
