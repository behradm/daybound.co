/**
 * Billing rules and the Stripe adapter in plain Node (pt9): the signature
 * check, the free-forever list, the seat count, the reminder text, and the
 * exact parameters Daybound sends to Stripe.
 */

import { describe, expect, it } from 'vitest'
import {
  formatMoney,
  hmacSha256Hex,
  isExempt,
  parseEmailList,
  parseSwitch,
  seatCount,
  trialEndingEmail,
  verifyStripeSignature,
} from '../../src/core/domain/billing.js'
import { createStripeApi, formEncode, STRIPE_API_VERSION } from '../../src/adapters/stripe.js'
import { invoiceSubscriptionId, recordFromSubscription } from '../../src/adapters/billing-service.js'
import { landingPage } from '../../src/http/pages/landing.js'

const SECRET = 'whsec_unit'
const NOW = 1_800_000_000_000

async function header(body: string, opts: { at?: number; secret?: string } = {}) {
  const t = Math.floor((opts.at ?? NOW) / 1000)
  return { t, sig: await hmacSha256Hex(opts.secret ?? SECRET, `${t}.${body}`) }
}

describe('verifyStripeSignature', () => {
  const body = '{"id":"evt_1","type":"invoice.paid"}'

  it('accepts a valid v1 signature, ignoring v0 and other entries', async () => {
    const { t, sig } = await header(body)
    expect(await verifyStripeSignature(body, `t=${t},v0=abc,v1=${sig},secret=whsec_***`, SECRET, NOW)).toEqual({ ok: true })
  })

  it('accepts when any one of several v1 signatures matches (secret being rolled)', async () => {
    const { t, sig } = await header(body)
    const other = await hmacSha256Hex('whsec_old', `${t}.${body}`)
    expect(await verifyStripeSignature(body, `t=${t},v1=${other},v1=${sig}`, SECRET, NOW)).toEqual({ ok: true })
  })

  it('rejects a forged signature (other secret)', async () => {
    const { t, sig } = await header(body, { secret: 'whsec_attacker' })
    expect(await verifyStripeSignature(body, `t=${t},v1=${sig}`, SECRET, NOW)).toEqual({ ok: false, reason: 'mismatch' })
  })

  it('rejects a changed body', async () => {
    const { t, sig } = await header(body)
    expect(await verifyStripeSignature(body.replace('paid', 'payment_failed'), `t=${t},v1=${sig}`, SECRET, NOW)).toMatchObject({ ok: false })
  })

  it('rejects a stale timestamp (> 5 minutes), in the past or the future', async () => {
    for (const at of [NOW - 301_000, NOW + 301_000]) {
      const { t, sig } = await header(body, { at })
      expect(await verifyStripeSignature(body, `t=${t},v1=${sig}`, SECRET, NOW)).toEqual({ ok: false, reason: 'stale' })
    }
    const { t, sig } = await header(body, { at: NOW - 299_000 })
    expect(await verifyStripeSignature(body, `t=${t},v1=${sig}`, SECRET, NOW)).toEqual({ ok: true })
  })

  it('rejects a missing or malformed header, and a v0-only header (downgrade)', async () => {
    const { t, sig } = await header(body)
    expect(await verifyStripeSignature(body, null, SECRET, NOW)).toEqual({ ok: false, reason: 'missing' })
    expect(await verifyStripeSignature(body, 'garbage', SECRET, NOW)).toEqual({ ok: false, reason: 'malformed' })
    expect(await verifyStripeSignature(body, `t=${t},v0=${sig}`, SECRET, NOW)).toEqual({ ok: false, reason: 'malformed' })
    expect(await verifyStripeSignature(body, `v1=${sig}`, SECRET, NOW)).toEqual({ ok: false, reason: 'malformed' })
  })
})

describe('settings', () => {
  it('BILLING_ENABLED is off unless clearly on', () => {
    for (const v of ['1', 'true', 'ON', ' yes ']) expect(parseSwitch(v)).toBe(true)
    for (const v of [undefined, '', '0', 'false', 'off', 'nope']) expect(parseSwitch(v)).toBe(false)
  })

  it('the free-forever list is a comma list, case and spaces ignored', () => {
    const exemptEmails = parseEmailList(' Behrad@Example.test,jarek@example.test ;; not-an-email')
    expect([...exemptEmails]).toEqual(['behrad@example.test', 'jarek@example.test'])
    expect(isExempt({ exemptEmails }, 'BEHRAD@example.test ')).toBe(true)
    expect(isExempt({ exemptEmails }, 'someone@example.test')).toBe(false)
  })
})

describe('seatCount', () => {
  const exemptEmails = parseEmailList('free@example.test')
  it('is the subscriber plus everyone else in their managed teams, each once, minus exempt people', () => {
    const people = [
      { userId: 'a', email: 'a@example.test' },
      { userId: 'b', email: 'b@example.test' },
      { userId: 'b', email: 'b@example.test' },
      { userId: 'f', email: 'free@example.test' },
    ]
    expect(seatCount({ userId: 'a' }, people, { exemptEmails })).toBe(2)
  })
  it('is at least one', () => {
    expect(seatCount({ userId: 'a' }, [], { exemptEmails })).toBe(1)
  })
})

describe('the trial-ending email', () => {
  it('says when, how much including VAT, and where to manage', () => {
    const m = trialEndingEmail({
      brandName: 'Daybound',
      name: 'Ada <b>',
      trialEnd: Date.UTC(2026, 11, 31, 12),
      timeZone: 'Europe/Berlin',
      amountMinor: 3600 * 2,
      currency: 'eur',
      period: 'yearly',
      seats: 2,
      manageUrl: 'https://daybound.test/dashboard/settings/billing',
    })
    expect(m.subject).toBe('Your Daybound trial ends on 31 December 2026')
    expect(m.text).toContain('€72.00 a year automatically (2 people, VAT included)')
    expect(m.text).toContain('https://daybound.test/dashboard/settings/billing')
    expect(m.html).toContain('Ada &lt;b&gt;')
    expect(m.html).not.toContain('<b>,')
  })
  it('formats euros', () => {
    expect(formatMoney(400, 'eur')).toBe('€4.00')
  })
})

describe('the Stripe adapter', () => {
  function recordingFetch(response: unknown = { id: 'cs_1', url: 'https://checkout.stripe.com/x' }) {
    const calls: Array<{ url: string; init: RequestInit }> = []
    const f = (async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return new Response(JSON.stringify(response), { status: 200 })
    }) as unknown as typeof fetch
    return { calls, f }
  }

  it('encodes nested params the way Stripe expects', () => {
    expect(decodeURIComponent(formEncode({ a: { b: [{ c: 1 }] }, d: undefined, e: true }))).toBe('a[b][0][c]=1&e=true')
  })

  it('a new customer: subscription Checkout in elements mode (Daybound\'s own page) with the trial, card always, people, automatic tax, billing address, email and account id', async () => {
    const { calls, f } = recordingFetch()
    const api = createStripeApi({ secretKey: 'sk_test_x', fetch: f })
    await api.createCheckoutSession({ priceId: 'price_m', quantity: 2, userId: 'usr_1', email: 'a@example.test', returnUrl: 'https://d/s?session_id={CHECKOUT_SESSION_ID}', trialDays: 14 })
    const { url, init } = calls[0]!
    expect(url).toBe('https://api.stripe.com/v1/checkout/sessions')
    expect((init.headers as Record<string, string>)['stripe-version']).toBe(STRIPE_API_VERSION)
    expect((init.headers as Record<string, string>)['authorization']).toBe('Bearer sk_test_x')
    const p = new URLSearchParams(String(init.body))
    expect(Object.fromEntries(p)).toMatchObject({
      mode: 'subscription',
      ui_mode: 'elements',
      'line_items[0][price]': 'price_m',
      'line_items[0][quantity]': '2',
      payment_method_collection: 'always',
      'automatic_tax[enabled]': 'true',
      billing_address_collection: 'required',
      client_reference_id: 'usr_1',
      customer_email: 'a@example.test',
      'subscription_data[trial_period_days]': '14',
      'subscription_data[trial_settings][end_behavior][missing_payment_method]': 'cancel',
      'subscription_data[metadata][daybound_user_id]': 'usr_1',
      return_url: 'https://d/s?session_id={CHECKOUT_SESSION_ID}',
    })
    expect(Object.fromEntries(p)).not.toHaveProperty('success_url')
    expect(Object.fromEntries(p)).not.toHaveProperty('line_items[0][adjustable_quantity][enabled]')
  })

  it('a returning customer: their Stripe customer (address kept for tax), no trial', async () => {
    const { calls, f } = recordingFetch()
    const api = createStripeApi({ secretKey: 'sk_test_x', fetch: f })
    await api.createCheckoutSession({ priceId: 'price_y', quantity: 1, userId: 'usr_1', email: 'a@example.test', customerId: 'cus_1', returnUrl: 's', trialDays: 0 })
    const p = Object.fromEntries(new URLSearchParams(String(calls[0]!.init.body)))
    expect(p).toMatchObject({ customer: 'cus_1', 'customer_update[address]': 'auto' })
    expect(p).not.toHaveProperty('customer_email')
    expect(p).not.toHaveProperty('subscription_data[trial_period_days]')
  })

  it('finds a price by lookup key, or reads it by id', async () => {
    const { calls, f } = recordingFetch({ data: [{ id: 'price_found', unit_amount: 400, currency: 'eur', recurring: { interval: 'month' } }] })
    const api = createStripeApi({ secretKey: 'sk_test_x', fetch: f })
    expect(await api.getPrice('daybound_person_monthly')).toMatchObject({ id: 'price_found', unit_amount: 400 })
    expect(decodeURIComponent(calls[0]!.url)).toContain('lookup_keys[0]=daybound_person_monthly')
    await api.getPrice('price_direct')
    expect(calls[1]!.url).toBe('https://api.stripe.com/v1/prices/price_direct')
  })

  it('schedules an end at the period end, or on a later day without prorating; never both in one call', async () => {
    const { calls, f } = recordingFetch({ id: 'sub_1' })
    const api = createStripeApi({ secretKey: 'sk_test_x', fetch: f })
    await api.scheduleCancel('sub_1', 'period_end')
    expect(Object.fromEntries(new URLSearchParams(String(calls[0]!.init.body)))).toEqual({ cancel_at_period_end: 'true' })
    await api.scheduleCancel('sub_1', 1_800_000_000)
    expect(Object.fromEntries(new URLSearchParams(String(calls[1]!.init.body)))).toEqual({ cancel_at: '1800000000', proration_behavior: 'none' })
  })

  it('resumes by clearing whichever end was set (Stripe refuses both at once), and clears Daybound\'s mark', async () => {
    const { calls, f } = recordingFetch({ id: 'sub_1' })
    const api = createStripeApi({ secretKey: 'sk_test_x', fetch: f })
    await api.resume({ id: 'sub_1', cancel_at_period_end: true, cancel_at: 1_800_000_000 })
    expect(Object.fromEntries(new URLSearchParams(String(calls[0]!.init.body)))).toEqual({ cancel_at_period_end: 'false', 'metadata[daybound_cancel]': '' })
    await api.resume({ id: 'sub_1', cancel_at_period_end: false, cancel_at: 1_800_000_000 })
    expect(Object.fromEntries(new URLSearchParams(String(calls[1]!.init.body)))).toEqual({ cancel_at: '', 'metadata[daybound_cancel]': '' })
  })

  it('cancels now with "daybound:<why>" in cancellation_details, so the webhook knows the end was Daybound\'s', async () => {
    const { calls, f } = recordingFetch({ id: 'sub_1' })
    const api = createStripeApi({ secretKey: 'sk_test_x', fetch: f })
    await api.cancelSubscription('sub_1', 'withdrawal')
    expect(calls[0]!.init.method).toBe('DELETE')
    expect(Object.fromEntries(new URLSearchParams(String(calls[0]!.init.body)))).toEqual({ 'cancellation_details[comment]': 'daybound:withdrawal' })
  })

  it('reads the period an invoice paid for from its subscription line (not from the subscription, whose end a cancel date shortens)', async () => {
    const line = (start: number, end: number, type = 'subscription_item_details') => ({ period: { start, end }, parent: { type } })
    const f = (async () =>
      new Response(
        JSON.stringify({
          data: [
            { id: 'in_cycle', amount_paid: 3600, currency: 'eur', billing_reason: 'subscription_cycle', created: 100, lines: { data: [line(100, 3_153_700)] } },
            { id: 'in_manual', amount_paid: 500, currency: 'eur', billing_reason: 'manual', created: 50, lines: { data: [line(50, 50, 'invoice_item_details')] } },
          ],
        }),
      )) as unknown as typeof fetch
    const api = createStripeApi({ secretKey: 'sk_test_x', fetch: f })
    expect(await api.listPaidInvoices('sub_1')).toEqual([
      { id: 'in_cycle', amount_paid: 3600, currency: 'eur', billing_reason: 'subscription_cycle', created: 100, period_start: 100, period_end: 3_153_700 },
      { id: 'in_manual', amount_paid: 500, currency: 'eur', billing_reason: 'manual', created: 50, period_start: null, period_end: null },
    ])
  })

  it('refunds every paid invoice through a credit note, with an idempotency key per invoice', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = []
    const f = (async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      if (url.includes('/invoices')) return new Response(JSON.stringify({ data: [{ id: 'in_1', amount_paid: 800, currency: 'eur' }, { id: 'in_0', amount_paid: 0, currency: 'eur' }] }))
      return new Response(JSON.stringify({ id: 'cn_1', total: 800 }))
    }) as unknown as typeof fetch
    const api = createStripeApi({ secretKey: 'sk_test_x', fetch: f })
    expect(await api.refundSubscription('sub_1', 'daybound-withdrawal:decl_1')).toEqual({ refundedMinor: 800, currency: 'eur', creditNotes: ['cn_1'] })
    expect(decodeURIComponent(calls[0]!.url)).toContain('subscription=sub_1&status=paid')
    expect(calls).toHaveLength(2)
    expect(Object.fromEntries(new URLSearchParams(String(calls[1]!.init.body)))).toMatchObject({ invoice: 'in_1', amount: '800', refund_amount: '800' })
    expect((calls[1]!.init.headers as Record<string, string>)['idempotency-key']).toBe('daybound-withdrawal:decl_1:in_1')
  })

  it('throws on a Stripe error, without the key in the message', async () => {
    const f = (async () => new Response(JSON.stringify({ error: { message: 'No such subscription' } }), { status: 404 })) as unknown as typeof fetch
    const api = createStripeApi({ secretKey: 'sk_test_secret', fetch: f })
    await expect(api.getSubscription('sub_x')).rejects.toThrow(/No such subscription/)
    await expect(api.getSubscription('sub_x')).rejects.not.toThrow(/sk_test/)
  })
})

describe('reading Stripe objects', () => {
  it('an invoice names its subscription in the current or the older shape', () => {
    expect(invoiceSubscriptionId({ parent: { subscription_details: { subscription: 'sub_a' } } })).toBe('sub_a')
    expect(invoiceSubscriptionId({ subscription: 'sub_b' })).toBe('sub_b')
    expect(invoiceSubscriptionId({ subscription: { id: 'sub_c' } })).toBe('sub_c')
    expect(invoiceSubscriptionId({})).toBeNull()
  })

  it('a subscription becomes a record: period, people, trial end in ms, cancelling', () => {
    const r = recordFromSubscription(
      {
        id: 'sub_1',
        status: 'trialing',
        customer: 'cus_1',
        cancel_at_period_end: false,
        cancel_at: 1_900_000_000,
        trial_end: 1_800_000_000,
        metadata: {},
        items: { data: [{ id: 'si_1', quantity: 4, current_period_end: 1_800_000_000, price: { id: 'p', unit_amount: 3600, currency: 'eur', recurring: { interval: 'year' } } }] },
      },
      'usr_1',
      5,
    )
    expect(r).toMatchObject({ userId: 'usr_1', customerId: 'cus_1', status: 'trialing', period: 'yearly', seats: 4, trialEnd: 1_800_000_000_000, cancelAtPeriodEnd: true })
  })
})

describe('the homepage trial buttons', () => {
  const opts = { brandName: 'Daybound', baseUrl: 'https://daybound.test', signupsOpen: true }
  it('go to /coming-soon by default (billing off)', () => {
    const html = landingPage(opts)
    expect(html).not.toContain('/signup')
    expect(html).toContain('href="/coming-soon"')
  })
  it('go to sign-up with the chosen period when billing is on', () => {
    const html = landingPage({ ...opts, trialPath: '/signup' })
    expect(html).toContain('href="/signup?plan=monthly"')
    expect(html).toContain('href="/signup?plan=yearly"')
    expect(html).not.toContain('href="/coming-soon"')
  })
})
