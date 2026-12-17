#!/usr/bin/env node
/**
 * One-off Stripe setup for Daybound payments (pt9). Run by hand; safe to run
 * again — every step finds what an earlier run made before creating anything.
 *
 *   set -a; . ~/.daybound-stripe-test.env; set +a
 *   node scripts/stripe-setup.mjs [--base-url https://daybound.co] [--live]
 *
 * Makes, in the account the key belongs to:
 *   1. the product "Daybound" (id daybound_person, SaaS tax code)
 *   2. two per-person prices, VAT included (tax_behavior=inclusive):
 *        daybound_person_monthly  €4.00 every month
 *        daybound_person_yearly   €36.00 every year
 *      A price whose amount or terms differ is replaced by a new price that
 *      takes over the lookup key (Stripe prices cannot be edited).
 *   3. a Customer Portal configuration (metadata daybound=portal-v1): card
 *      changes, invoices, address/email. No cancel button: customers cancel
 *      through Daybound's own flow only.
 *
 * Refuses a live key (sk_live_/rk_live_) unless --live is given.
 * Prints ids only — never the key.
 */

const API = 'https://api.stripe.com/v1'
const STRIPE_VERSION = '2026-11-18.endive'
const PRODUCT_ID = 'daybound_person'
const PRICES = [
  { lookupKey: 'daybound_person_monthly', amount: 400, interval: 'month', nickname: 'Per person, monthly (VAT incl.)' },
  { lookupKey: 'daybound_person_yearly', amount: 3600, interval: 'year', nickname: 'Per person, yearly (VAT incl.)' },
]
const PORTAL_TAG = 'portal-v1'

const args = process.argv.slice(2)
const live = args.includes('--live')
const baseArg = args.indexOf('--base-url')
const baseUrl = (baseArg >= 0 ? args[baseArg + 1] : process.env.BASE_URL || 'https://daybound.co').replace(/\/$/, '')

const key = (process.env.STRIPE_SECRET_KEY || '').trim()
if (!key) {
  console.error('STRIPE_SECRET_KEY is not set.')
  process.exit(1)
}
const isLiveKey = /^(sk|rk)_live_/.test(key)
if (isLiveKey && !live) {
  console.error('This is a LIVE key. Re-run with --live if you really mean to set up live mode.')
  process.exit(1)
}

function encode(params, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue
    const name = prefix ? `${prefix}[${k}]` : k
    if (Array.isArray(v)) v.forEach((item, i) => (typeof item === 'object' ? encode(item, `${name}[${i}]`, out) : out.append(`${name}[${i}]`, String(item))))
    else if (typeof v === 'object') encode(v, name, out)
    else out.append(name, String(v))
  }
  return out
}

async function stripe(method, path, params) {
  const body = params && method !== 'GET' ? encode(params).toString() : undefined
  const query = params && method === 'GET' ? `?${encode(params)}` : ''
  const res = await fetch(`${API}${path}${query}`, {
    method,
    headers: {
      authorization: `Bearer ${key}`,
      'stripe-version': STRIPE_VERSION,
      ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
    },
    body,
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(`${method} ${path} → ${res.status}: ${json.error?.message ?? 'no message'}`)
    err.status = res.status
    throw err
  }
  return json
}

async function ensureProduct() {
  try {
    const p = await stripe('GET', `/products/${PRODUCT_ID}`)
    console.log(`product   ${p.id} (found)`)
    return p.id
  } catch (err) {
    if (err.status !== 404) throw err
  }
  const p = await stripe('POST', '/products', {
    id: PRODUCT_ID,
    name: 'Daybound',
    description: 'Daybound booking pages, per person',
    tax_code: 'txcd_10103001', // Software as a service (SaaS) – business use
    metadata: { daybound: 'person' },
  })
  console.log(`product   ${p.id} (created)`)
  return p.id
}

async function ensurePrice(productId, spec) {
  const found = await stripe('GET', '/prices', { lookup_keys: [spec.lookupKey], limit: 1 })
  const current = found.data[0]
  const matches =
    current &&
    current.active &&
    current.product === productId &&
    current.currency === 'eur' &&
    current.unit_amount === spec.amount &&
    current.tax_behavior === 'inclusive' &&
    current.recurring?.interval === spec.interval &&
    (current.recurring?.interval_count ?? 1) === 1
  if (matches) {
    console.log(`price     ${current.id} ${spec.lookupKey} (found)`)
    return current.id
  }
  const p = await stripe('POST', '/prices', {
    product: productId,
    currency: 'eur',
    unit_amount: spec.amount,
    tax_behavior: 'inclusive',
    recurring: { interval: spec.interval, interval_count: 1, usage_type: 'licensed' },
    lookup_key: spec.lookupKey,
    transfer_lookup_key: current ? true : undefined,
    nickname: spec.nickname,
    metadata: { daybound: spec.lookupKey },
  })
  console.log(`price     ${p.id} ${spec.lookupKey} (${current ? `created, replaces ${current.id}` : 'created'})`)
  return p.id
}

async function ensurePortal() {
  const params = {
    business_profile: {
      headline: 'Manage your Daybound plan',
      privacy_policy_url: `${baseUrl}/privacy`,
      terms_of_service_url: `${baseUrl}/terms`,
    },
    default_return_url: `${baseUrl}/dashboard/settings/billing`,
    features: {
      payment_method_update: { enabled: true },
      invoice_history: { enabled: true },
      customer_update: { enabled: true, allowed_updates: ['email', 'address', 'name'] },
      // No cancelling here: customers cancel only through Daybound's own flow
      // (/cancel-contract or Settings → Billing → Cancel plan), which applies
      // the terms' rules (one-month notice on a renewed yearly plan, refunds).
      subscription_cancel: { enabled: false },
      subscription_update: { enabled: false },
    },
    metadata: { daybound: PORTAL_TAG },
  }
  let mine = null
  let startingAfter
  for (;;) {
    const page = await stripe('GET', '/billing_portal/configurations', { limit: 100, ...(startingAfter ? { starting_after: startingAfter } : {}) })
    mine = page.data.find((c) => c.metadata?.daybound === PORTAL_TAG) ?? null
    if (mine || !page.has_more) break
    startingAfter = page.data[page.data.length - 1].id
  }
  if (mine) {
    const updated = await stripe('POST', `/billing_portal/configurations/${mine.id}`, params)
    console.log(`portal    ${updated.id} (found, settings refreshed)`)
    return updated.id
  }
  const created = await stripe('POST', '/billing_portal/configurations', params)
  console.log(`portal    ${created.id} (created)`)
  return created.id
}

console.log(`Stripe ${isLiveKey ? 'LIVE' : 'test'} mode, return URLs on ${baseUrl}`)
const productId = await ensureProduct()
for (const spec of PRICES) await ensurePrice(productId, spec)
const portalId = await ensurePortal()
console.log('')
console.log('Done. Prices are found by lookup key, so no price setting is needed.')
console.log(`Set STRIPE_PORTAL_CONFIGURATION = "${portalId}" (a var, not secret).`)
