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

/** The parts of a Stripe Subscription Daybound reads. Times are unix SECONDS, as Stripe sends them. */
export interface StripeSubscription {
  id: string
  status: string
  customer: string
  cancel_at_period_end: boolean
  cancel_at: number | null
  trial_end: number | null
  metadata: Record<string, string>
  items: {
    data: Array<{
      id: string
      quantity: number | null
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
  successUrl: string
  cancelUrl: string
  trialDays: number
}

export interface StripeApi {
  /** A price id for a lookup key (or the id itself when given a `price_…`); null when there is none. */
  resolvePrice(idOrLookupKey: string): Promise<string | null>
  createCheckoutSession(input: CheckoutInput): Promise<StripeCheckoutSession>
  getCheckoutSession(id: string): Promise<StripeCheckoutSession>
  getSubscription(id: string): Promise<StripeSubscription>
  /** Set the quantity of the subscription's (only) item. */
  setQuantity(subscriptionId: string, itemId: string, quantity: number): Promise<StripeSubscription>
  /** Cancel now (used when the account itself was deleted). */
  cancelSubscription(subscriptionId: string): Promise<StripeSubscription>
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

  async function call<T>(method: 'GET' | 'POST' | 'DELETE', path: string, params?: Record<string, unknown>): Promise<T> {
    const body = params && method !== 'GET' ? formEncode(params) : undefined
    const query = params && method === 'GET' ? `?${formEncode(params)}` : ''
    const res = await doFetch(`${API}${path}${query}`, {
      method,
      headers: {
        authorization: `Bearer ${opts.secretKey}`,
        'stripe-version': STRIPE_API_VERSION,
        ...(body !== undefined ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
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
    async resolvePrice(idOrLookupKey) {
      if (idOrLookupKey.startsWith('price_')) return idOrLookupKey
      const list = await call<{ data: Array<{ id: string; active: boolean }> }>('GET', '/prices', {
        lookup_keys: [idOrLookupKey],
        active: true,
      })
      return list.data[0]?.id ?? null
    },

    async createCheckoutSession(i) {
      return call<StripeCheckoutSession>('POST', '/checkout/sessions', {
        mode: 'subscription',
        line_items: [
          {
            price: i.priceId,
            quantity: i.quantity,
            adjustable_quantity: { enabled: true, minimum: 1, maximum: 999 },
          },
        ],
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
        success_url: i.successUrl,
        cancel_url: i.cancelUrl,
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

    async cancelSubscription(subscriptionId) {
      return call<StripeSubscription>('DELETE', `/subscriptions/${encodeURIComponent(subscriptionId)}`)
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
