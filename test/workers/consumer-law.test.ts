/**
 * German/EU consumer-law features of paid plans (pt9), under the real
 * Workers runtime and migrations (0025 included), with Stripe faked:
 *
 *   1. § 312j BGB  Daybound's own payment page: the order button's words,
 *                  the summary right above it, the required terms box
 *   2. § 312f BGB  the order confirmation email, once, with terms + withdrawal form
 *   3. § 312k BGB  "Cancel contracts here", through the inbox: the form (the
 *                  address only) changes nothing; the link goes to that inbox
 *                  (or a "no plan found" email); the link is single-use and
 *                  expires; "Keep my plan" closes it; only the button acts
 *   4. § 356a BGB  "Withdraw from contract here": within / after 14 days
 *   5. billing off → no links, no pages
 */

import { env } from 'cloudflare:test'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { buildRouter } from '../../src/http/router.js'
import { createD1Repositories } from '../../src/adapters/d1/repositories.js'
import { createD1BillingStore } from '../../src/adapters/d1/billing.js'
import { createD1ContractStore } from '../../src/adapters/d1/contracts.js'
import { createR2BlobStorage } from '../../src/adapters/storage/r2-blob.js'
import { createWebCrypto } from '../../src/adapters/crypto/webcrypto.js'
import { createSlotService } from '../../src/engine.js'
import type { BillingPort } from '../../src/adapters/billing-service.js'
import type { StripeSubscription } from '../../src/adapters/stripe.js'
import { hmacSha256Hex, parseEmailList, type BillingSettings } from '../../src/core/domain/billing.js'
import { addMonths, endOfDayBerlin, partRefund, withdrawalDeadline } from '../../src/core/domain/contracts.js'
import { formatMoney } from '../../src/core/domain/billing.js'
import { SESSION_ABSOLUTE_TTL_MS, SESSION_COOKIE_NAME, SESSION_TTL_MS } from '../../src/core/domain/auth-service.js'
import { createFakeEmailSender, createFakeRateLimiter, fakeConfig } from '../../src/testing/fakes.js'
import type { BlobCache, CalendarProviders, EnginePorts, HostCoordinator, QueuePort } from '../../src/ports.js'
import { FakeStripe } from './fake-stripe.js'
import { deliverPending, MAX_ATTEMPTS } from '../../src/adapters/outbox.js'
import { alertUnfinished } from '../../src/adapters/contract-service.js'
import { runScheduledTasks } from '../../src/adapters/scheduled.js'

const db = env.DB
const BASE = 'https://punctual.test'
const SUPPORT = 'help@punctual.test'
const SECRET = 'whsec_test_consumer_law'
const DAY = 86_400_000
let clock = Date.now()

const crypto_ = createWebCrypto({
  keys: { 1: 'dGVzdC1lbmNyeXB0aW9uLWtleS0zMi1ieXRlcy0hISE=' },
  currentVersion: 1,
  signingKey: 'dGVzdC1zaWduaW5nLWtleS0zMi1ieXRlcy1sb25nLi4=',
})

const stripe = new FakeStripe(() => clock)
const emails = createFakeEmailSender()
const settings = (enabled: boolean): BillingSettings => ({
  enabled,
  exemptEmails: parseEmailList('cl-free@example.test'),
  webhookSecret: SECRET,
  prices: { monthly: 'daybound_person_monthly', yearly: 'daybound_person_yearly' },
  publishableKey: 'pk_test_daybound',
})
const port = (enabled: boolean): BillingPort => ({ settings: settings(enabled), store: createD1BillingStore(db), contracts: createD1ContractStore(db), stripe })

function portsWith(billing: BillingPort | undefined): EnginePorts {
  const calendars: CalendarProviders = { get() { throw new Error('test: no calendar provider') }, available: () => [] }
  const blobCache: BlobCache = { async get() { return null }, async put() {} }
  const queue: QueuePort = { async send() {}, async sendBatch() {} }
  const coordinator = new Proxy({} as HostCoordinator, {
    get(_t, prop) {
      return () => {
        throw new Error(`test: coordinator.${String(prop)} is not stubbed`)
      }
    },
  })
  return {
    repositories: (scope) => createD1Repositories(db, scope),
    calendars,
    oauth: { forProvider: () => null, redirectUri: (name, purpose) => `${BASE}/auth/${name}/callback?purpose=${purpose}` },
    email: emails,
    crypto: crypto_,
    cache: { async get() { return null }, async put() {}, async putUntil() {}, async delete() {} },
    blobCache,
    blobStorage: createR2BlobStorage(env.AVATARS),
    clock: { now: () => clock },
    queue,
    coordinator,
    rateLimiter: createFakeRateLimiter(),
    ...(billing ? { billing } : {}),
    config: fakeConfig({ baseUrl: BASE, brandName: 'Daybound', legalOperator: 'Bonanza Design GmbH' }),
  }
}

const onPorts = portsWith(port(true))
const on = buildRouter(onPorts, createSlotService(onPorts))
const offPorts = portsWith(undefined)
const off = buildRouter(offPorts, createSlotService(offPorts))
const switchedOffPorts = portsWith(port(false))
const switchedOff = buildRouter(switchedOffPorts, createSlotService(switchedOffPorts))
type App = typeof on

let ipSeq = 0
/** A fresh network per request unless one is given: the per-network limit has its own test. */
const nextIp = () => `198.51.100.${++ipSeq % 250}`

async function get(app: App, path: string, cookie?: string): Promise<Response> {
  return app.fetch(new Request(`${BASE}${path}`, { headers: { 'cf-connecting-ip': nextIp(), ...(cookie ? { cookie } : {}) } }))
}
async function post(app: App, path: string, body: Record<string, string>, opts: { cookie?: string; ip?: string } = {}): Promise<Response> {
  const form = new FormData()
  for (const [k, v] of Object.entries(body)) form.append(k, v)
  return app.fetch(
    new Request(`${BASE}${path}`, {
      method: 'POST',
      body: form,
      headers: { 'cf-connecting-ip': opts.ip ?? nextIp(), ...(opts.cookie ? { cookie: opts.cookie } : {}) },
    }),
  )
}
async function as(userId: string): Promise<{ cookie: string; csrf: string }> {
  const token = crypto_.randomToken(32)
  const idHash = await crypto_.hash(token)
  await db
    .prepare('INSERT INTO sessions (id_hash,user_id,expires_at,absolute_expires_at,bookmark,created_at) VALUES (?,?,?,?,?,?)')
    .bind(idHash, userId, clock + SESSION_TTL_MS, clock + SESSION_ABSOLUTE_TTL_MS, null, clock)
    .run()
  return { cookie: `${SESSION_COOKIE_NAME}=${token}`, csrf: await crypto_.hash(`csrf|${idHash}`) }
}
let eventSeq = 0
async function webhook(app: App, type: string, object: Record<string, unknown>, previous?: Record<string, unknown>, id = `evt_cl_${++eventSeq}`): Promise<Response> {
  const body = JSON.stringify({ id, type, data: { object, ...(previous ? { previous_attributes: previous } : {}) } })
  const t = Math.floor(clock / 1000)
  const sig = `t=${t},v1=${await hmacSha256Hex(SECRET, `${t}.${body}`)}`
  return app.fetch(new Request(`${BASE}/webhooks/stripe`, { method: 'POST', body, headers: { 'content-type': 'application/json', 'stripe-signature': sig } }))
}
async function setRow(userId: string, sub: StripeSubscription) {
  const item = sub.items.data[0]!
  await db
    .prepare(
      `INSERT OR REPLACE INTO billing_accounts (user_id, stripe_customer_id, stripe_subscription_id, status, period, seats, trial_end, cancel_at_period_end, current_period_end, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
    )
    .bind(userId, sub.customer, sub.id, sub.status, item.price.recurring?.interval === 'year' ? 'yearly' : 'monthly', item.quantity, sub.trial_end ? sub.trial_end * 1000 : null, sub.cancel_at_period_end ? 1 : 0, (item.current_period_end ?? 0) * 1000, clock)
    .run()
}
/** The hidden form token from a freshly loaded form. */
async function tokenFor(app: App, path: string): Promise<string> {
  const html = await (await get(app, path)).text()
  return /name="token" value="([^"]+)"/.exec(html)?.[1] ?? ''
}
type ContractPath = '/cancel-contract' | '/withdraw-contract'
const mailsTo = (addr: string, from: number) => emails.sent.slice(from).filter((m) => m.to === addr)
/** Step 1: send the address; returns the page and the link from that inbox's email (null when no link came). */
async function requestLink(path: ContractPath, email: string, ip?: string): Promise<{ res: Response; link: string | null }> {
  const from = emails.sent.length
  const res = await post(on, path, { token: await tokenFor(on, path), email }, ip ? { ip } : {})
  const mail = mailsTo(email.trim().toLowerCase(), from).at(-1)
  const m = mail ? /confirm\?t=([^\s"&<)]+)/.exec(mail.text) : null
  return { res, link: m ? decodeURIComponent(m[1]!) : null }
}
/** The confirm link in the newest email to `addr` since `from`. */
const linkIn = (addr: string, from: number) => decodeURIComponent(/confirm\?t=([^\s"&<)]+)/.exec(mailsTo(addr, from).at(-1)!.text)![1]!)
/** Step 2: the button on the confirmation page the link opens. */
async function confirm(path: ContractPath, link: string, fields: Record<string, string> = {}): Promise<Response> {
  return post(on, `${path}/confirm`, { t: link, contract: 'Daybound plan', ...fields })
}
/** Both steps, for a matched address. */
async function declare(path: ContractPath, email: string, fields: Record<string, string> = {}): Promise<Response> {
  const { link } = await requestLink(path, email)
  expect(link, `link for ${email}`).toBeTruthy()
  return confirm(path, link!, fields)
}
/** The end of the period an invoice paid for (its line), in ms. */
const paidThrough = (sub: string, invoice: string) => stripe.invoices.get(sub)!.find((i) => i.id === invoice)!.period_end! * 1000
/** Make the email provider fail until the returned function is called. */
function emailDown(): () => void {
  const send = emails.send
  emails.send = async () => {
    throw new Error('email provider down')
  }
  return () => {
    emails.send = send
  }
}
const pendingEmail = (id: string) => db.prepare('SELECT * FROM pending_emails WHERE id = ?').bind(id).first<Record<string, unknown>>()
/** The cron's email work (the whole cron runs in the last test of the outbox block). */
const cron = async () => {
  await alertUnfinished(onPorts, onPorts.billing!, clock)
  await deliverPending(onPorts, onPorts.billing!, clock)
}
const count = async (table: string) => (await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n
const stripeWrites = () => stripe.count('scheduleCancel') + stripe.count('cancelSubscription') + stripe.count('refundSubscription')

// People
const BUYER = { id: 'usr_cl_buyer', email: 'cl-buyer@example.test', name: 'Bea Buyer', slug: 'cl-buyer' }
const BUYER2 = { id: 'usr_cl_buyer2', email: 'cl-buyer2@example.test', name: 'Ben Buyer', slug: 'cl-buyer2' }
const RETURNING = { id: 'usr_cl_back', email: 'cl-back@example.test', name: 'Rex Returning', slug: 'cl-back' }
const TRIALER = { id: 'usr_cl_trial', email: 'cl-trial@example.test', name: 'Tom Trial', slug: 'cl-trial' }
const WD_TRIAL = { id: 'usr_cl_wdt', email: 'cl-wdt@example.test', name: 'Wanda Withdraw', slug: 'cl-wdt' }
const WD_PAID = { id: 'usr_cl_wdp', email: 'cl-wdp@example.test', name: 'Paul Paid', slug: 'cl-wdp' }
const WD_LATE = { id: 'usr_cl_wdl', email: 'cl-wdl@example.test', name: 'Lia Late', slug: 'cl-wdl' }
const DATED = { id: 'usr_cl_dated', email: 'cl-dated@example.test', name: 'Dora Dated', slug: 'cl-dated' }
const EXTRA = { id: 'usr_cl_extra', email: 'cl-extra@example.test', name: 'Ed Extra', slug: 'cl-extra' }
const NOPLAN = { id: 'usr_cl_noplan', email: 'cl-noplan@example.test', name: 'Nils Noplan', slug: 'cl-noplan' }
const WD_EDGE = { id: 'usr_cl_wde', email: 'cl-wde@example.test', name: 'Erin Edge', slug: 'cl-wde' }
const KEEPER = { id: 'usr_cl_keep', email: 'cl-keep@example.test', name: 'Kim Keep', slug: 'cl-keep' }
const RENEWED = { id: 'usr_cl_ren', email: 'cl-ren@example.test', name: 'Rita Renewed', slug: 'cl-ren' }
const RENEWED_WISH = { id: 'usr_cl_renw', email: 'cl-renw@example.test', name: 'Will Wish', slug: 'cl-renw' }
const FIRST_YEAR = { id: 'usr_cl_y1', email: 'cl-y1@example.test', name: 'Yara Year', slug: 'cl-y1' }
const SEATS_ONLY = { id: 'usr_cl_seat', email: 'cl-seat@example.test', name: 'Sid Seats', slug: 'cl-seat' }
const PORTAL = { id: 'usr_cl_portal', email: 'cl-portal@example.test', name: 'Pia Portal', slug: 'cl-portal' }
const PORTAL_Y1 = { id: 'usr_cl_portal1', email: 'cl-portal1@example.test', name: 'Paz First', slug: 'cl-portal1' }
const RESUMED = { id: 'usr_cl_resumed', email: 'cl-resumed@example.test', name: 'Rob Resumed', slug: 'cl-resumed' }
const AGAIN = { id: 'usr_cl_again', email: 'cl-again@example.test', name: 'Ada Again', slug: 'cl-again' }
const MONTHLY_OUT = { id: 'usr_cl_mout', email: 'cl-mout@example.test', name: 'Mo Monthly', slug: 'cl-mout' }
const OWN_BUTTON = { id: 'usr_cl_own', email: 'cl-own@example.test', name: 'Oli Own', slug: 'cl-own' }
const FREE = { id: 'usr_cl_free', email: 'cl-free@example.test', name: 'Free', slug: 'cl-free' }

beforeAll(async () => {
  const user = 'INSERT INTO users (id,email,name,tz,slug,role,created_at) VALUES (?,?,?,?,?,?,?)'
  const et = `INSERT INTO event_types (id,owner_user_id,owner_team_id,scheduling_type,slug,title,duration_minutes,created_at) VALUES (?,?,?,?,?,?,?,?)`
  await db.batch([
    ...[BUYER, BUYER2, RETURNING, TRIALER, WD_TRIAL, WD_PAID, WD_LATE, WD_EDGE, KEEPER, RENEWED, RENEWED_WISH, FIRST_YEAR, SEATS_ONLY, PORTAL, PORTAL_Y1, RESUMED, AGAIN, MONTHLY_OUT, OWN_BUTTON, DATED, EXTRA, NOPLAN, FREE].map((u) =>
      db.prepare(user).bind(u.id, u.email, u.name, 'Europe/Berlin', u.slug, 'member', clock),
    ),
    db.prepare(et).bind('et_cl_free', FREE.id, null, 'personal', 'chat', 'Chat', 30, clock),
  ])
  const trialEnd = (days: number) => Math.floor((clock + days * DAY) / 1000)
  await setRow(RETURNING.id, stripe.sub('sub_cl_back', { user: RETURNING.id, status: 'canceled', customer: 'cus_cl_back' }))
  await setRow(TRIALER.id, stripe.sub('sub_cl_trial', { user: TRIALER.id, status: 'trialing', trialEnd: trialEnd(10), periodEnd: trialEnd(10), created: Math.floor((clock - 4 * DAY) / 1000) }))
  await setRow(WD_TRIAL.id, stripe.sub('sub_cl_wdt', { user: WD_TRIAL.id, status: 'trialing', trialEnd: trialEnd(12), periodEnd: trialEnd(12), created: Math.floor((clock - 2 * DAY) / 1000) }))
  await setRow(WD_PAID.id, stripe.sub('sub_cl_wdp', { user: WD_PAID.id, status: 'active', qty: 2, created: Math.floor((clock - 3 * DAY) / 1000) }))
  stripe.paid.set('sub_cl_wdp', 800)
  await setRow(WD_LATE.id, stripe.sub('sub_cl_wdl', { user: WD_LATE.id, status: 'active', created: Math.floor((clock - 20 * DAY) / 1000) }))
  await setRow(WD_EDGE.id, stripe.sub('sub_cl_wde', { user: WD_EDGE.id, status: 'active', created: Math.floor((clock - 13 * DAY) / 1000) }))
  await setRow(KEEPER.id, stripe.sub('sub_cl_keep', { user: KEEPER.id, status: 'active' }))
  // Yearly plans: two renewed (current year started 35 days ago, paid by a renewal invoice), one in its first
  // year, one whose period moved without a renewal payment (only a seat-change invoice).
  const sec = (days: number) => Math.floor((clock + days * DAY) / 1000)
  const yearly = (id: string, user: string, qty: number, created: number, start: number) =>
    stripe.sub(id, { user, status: 'active', interval: 'year', qty, created: sec(created), periodStart: sec(start), periodEnd: sec(start + 365) })
  /** A paid invoice; its line's service period is [start, start + days). */
  const inv = (id: string, amount: number, reason: string, start: number, days = 365, created = start) => ({
    id, amount_paid: amount, currency: 'eur', billing_reason: reason, created: sec(created), period_start: sec(start), period_end: sec(start + days),
  })
  await setRow(RENEWED.id, yearly('sub_cl_ren', RENEWED.id, 2, -400, -35))
  stripe.invoices.set('sub_cl_ren', [
    inv('in_ren_seat', 600, 'subscription_update', -10, 355),
    inv('in_ren_cycle', 7200, 'subscription_cycle', -35),
    inv('in_ren_first', 7200, 'subscription_create', -400),
  ])
  await setRow(RENEWED_WISH.id, yearly('sub_cl_renw', RENEWED_WISH.id, 1, -400, -35))
  stripe.invoices.set('sub_cl_renw', [inv('in_renw_cycle', 3600, 'subscription_cycle', -35)])
  await setRow(FIRST_YEAR.id, yearly('sub_cl_y1', FIRST_YEAR.id, 1, -35, -35))
  stripe.invoices.set('sub_cl_y1', [inv('in_y1_first', 3600, 'subscription_create', -35)])
  await setRow(SEATS_ONLY.id, yearly('sub_cl_seat', SEATS_ONLY.id, 1, -100, -20))
  stripe.invoices.set('sub_cl_seat', [inv('in_seat_upd', 900, 'subscription_update', -20)])
  await setRow(PORTAL.id, yearly('sub_cl_portal', PORTAL.id, 1, -400, -35))
  stripe.invoices.set('sub_cl_portal', [inv('in_portal_cycle', 3600, 'subscription_cycle', -35)])
  await setRow(PORTAL_Y1.id, yearly('sub_cl_portal1', PORTAL_Y1.id, 1, -35, -35))
  stripe.invoices.set('sub_cl_portal1', [inv('in_portal1_first', 3600, 'subscription_create', -35)])
  await setRow(RESUMED.id, yearly('sub_cl_resumed', RESUMED.id, 1, -400, -35))
  stripe.invoices.set('sub_cl_resumed', [inv('in_resumed_cycle', 3600, 'subscription_cycle', -35)])
  await setRow(AGAIN.id, yearly('sub_cl_again', AGAIN.id, 1, -400, -35))
  stripe.invoices.set('sub_cl_again', [inv('in_again_cycle', 3600, 'subscription_cycle', -35)])
  await setRow(MONTHLY_OUT.id, stripe.sub('sub_cl_mout', { user: MONTHLY_OUT.id, status: 'active', qty: 1, periodStart: sec(-10), periodEnd: sec(20) }))
  stripe.invoices.set('sub_cl_mout', [inv('in_mout', 400, 'subscription_cycle', -10, 30)])
  await setRow(OWN_BUTTON.id, stripe.sub('sub_cl_own', { user: OWN_BUTTON.id, status: 'active' }))
  await setRow(DATED.id, stripe.sub('sub_cl_dated', { user: DATED.id, status: 'active', periodEnd: trialEnd(5) }))
  await setRow(EXTRA.id, stripe.sub('sub_cl_extra', { user: EXTRA.id, status: 'active' }))
})

beforeEach(() => {
  clock = Date.now()
})

// ===========================================================================

describe('billing off: no links, no pages (the site as before)', () => {
  for (const [label, app] of [['no Stripe', off], ['BILLING_ENABLED off', switchedOff]] as const) {
    it(`${label}: no footer links; /cancel-contract and /withdraw-contract do not exist`, async () => {
      for (const path of ['/', '/terms', '/docs', '/cl-free/chat']) {
        const html = await (await get(app, path)).text()
        expect(html, path).toContain('href="/imprint"')
        expect(html, path).not.toContain('data-consumer-link')
      }
      const who = await as(FREE.id)
      expect(await (await get(app, '/dashboard', who.cookie)).text()).not.toContain('Cancel contracts here')
      const from = emails.sent.length
      for (const path of ['/cancel-contract', '/withdraw-contract']) {
        expect((await get(app, path)).status, path).toBe(404)
        expect((await post(app, path, { email: BUYER.email })).status, path).toBe(404)
        expect((await get(app, `${path}/confirm?t=req_x.y`)).status, path).toBe(404)
        expect((await post(app, `${path}/confirm`, { t: 'req_x.y', name: 'X', contract: 'x' })).status, path).toBe(404)
        expect((await post(app, `${path}/keep`, { t: 'req_x.y' })).status, path).toBe(404)
      }
      expect(emails.sent.length).toBe(from)
      expect(await count('contract_requests')).toBe(0)
      expect(await count('contract_declarations')).toBe(0)
    })
  }
})

describe('the footer links, with billing on', () => {
  it('"Cancel contracts here" and "Withdraw from contract here" are in the footer of every public and dashboard page', async () => {
    const who = await as(FREE.id)
    for (const [path, cookie] of [['/', undefined], ['/products/booking', undefined], ['/pricing', undefined], ['/docs', undefined], ['/calendly-alternative', undefined], ['/terms', undefined], ['/privacy', undefined], ['/cl-free/chat', undefined], ['/dashboard', who.cookie], ['/dashboard/settings', who.cookie]] as const) {
      const html = await (await get(on, path, cookie)).text()
      expect(html, path).toMatch(/<a href="\/cancel-contract"[^>]*data-consumer-link>Cancel contracts here <span lang="de">\(Verträge hier kündigen\)<\/span><\/a>/)
      expect(html, path).toMatch(/<a href="\/withdraw-contract"[^>]*data-consumer-link>Withdraw from contract here <span lang="de">\(Vertrag hier widerrufen\)<\/span><\/a>/)
      expect(html.match(/data-consumer-link/g)?.length, path).toBe(2)
    }
  })

  it('not on a booking page embedded in a customer\'s own website', async () => {
    expect(await (await get(on, '/cl-free/chat?embed=1')).text()).not.toContain('data-consumer-link')
  })
})

// ===========================================================================
// 1. § 312j BGB — the payment page
// ===========================================================================

describe('§ 312j: Daybound\'s own payment page', () => {
  let payPath = ''

  it('the plan page starts the order and opens the payment page', async () => {
    const who = await as(BUYER.id)
    const res = await post(on, '/dashboard/billing/checkout', { csrf: who.csrf, period: 'yearly', people: '3' }, { cookie: who.cookie })
    expect(res.status).toBe(303)
    payPath = res.headers.get('location') ?? ''
    expect(payPath).toMatch(/^\/dashboard\/billing\/pay\?session=cs_test_\d+$/)
    const row = await db.prepare('SELECT * FROM billing_orders WHERE user_id = ?').bind(BUYER.id).first<Record<string, unknown>>()
    expect(row).toMatchObject({ period: 'yearly', seats: 3, unit_amount: 3600, currency: 'eur', trial_days: 14, terms_accepted_at: null })
  })

  it('the button says the order costs money, and the summary, the renewal, how to cancel and the terms box sit right above it', async () => {
    const who = await as(BUYER.id)
    const res = await get(on, payPath, who.cookie)
    expect(res.status).toBe(200)
    const html = await res.text()
    const button = /<button[^>]*data-order-button>([\s\S]*?)<\/button>/.exec(html)
    expect(button?.[1]).toBe('Order with obligation to pay <span lang="de">(Zahlungspflichtig bestellen)</span>')
    expect(button?.[0]).toContain('type="submit"')
    const firstCharge = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Berlin' }).format(clock + 14 * DAY)
    for (const line of [
      'Plan: Yearly',
      'People: 3 people',
      'Price: €108.00 a year (€36.00 per person a year), VAT included',
      `14-day free trial, first charge of €108.00 on ${firstCharge}`,
      'Renews automatically every year until you cancel',
      `${BASE}/cancel-contract`,
    ]) {
      expect(html).toContain(line)
    }
    // Order on the page: Stripe's fields, then the summary, then the terms box, then the button.
    const at = (s: string) => html.indexOf(s)
    expect(at('id="db-pay-element"')).toBeLessThan(at('data-order-summary'))
    expect(at('data-order-summary')).toBeLessThan(at('id="db-pay-terms"'))
    expect(at('id="db-pay-terms"')).toBeLessThan(at('data-order-button'))
    const box = /<label class="pu-check"[^>]*>([\s\S]*?)<\/label>/.exec(html.slice(at('data-order-summary')))?.[1] ?? ''
    expect(box).toMatch(/<input type="checkbox" id="db-pay-terms"[^>]*required/)
    expect(box).toContain('href="/terms"')
    expect(box).toContain('href="/privacy"')
    // Stripe.js and the client secret for this session; no-store; Stripe allowed by the page's own report-only policy.
    expect(html).toContain('<script src="https://js.stripe.com/endive/stripe.js"></script>')
    expect(html).toContain('data-publishable-key="pk_test_daybound"')
    expect(html).toMatch(/data-client-secret="cs_test_\d+_secret_abc"/)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('content-security-policy-report-only')).toContain('https://js.stripe.com')
    expect(res.headers.get('content-security-policy-report-only')).toContain('frame-src https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com')
    expect(res.headers.get('content-security-policy')).toBe("frame-ancestors 'none'")
    // Every other page keeps the site's policy, without Stripe.
    expect((await get(on, '/dashboard/settings', who.cookie)).headers.get('content-security-policy-report-only')).not.toContain('stripe')
  })

  it('another account cannot open someone else\'s payment page', async () => {
    const other = await as(NOPLAN.id)
    expect((await get(on, payPath, other.cookie)).headers.get('location')).toBe('/dashboard/billing/plan')
  })

  it('the terms box is required: no tick, no consent; the tick is recorded with the terms version', async () => {
    const who = await as(BUYER.id)
    const session = payPath.split('=')[1]!
    expect((await post(on, '/dashboard/billing/consent', { session, terms: 'accepted' }, { cookie: who.cookie })).status).toBe(403)
    expect((await post(on, '/dashboard/billing/consent', { csrf: who.csrf, session }, { cookie: who.cookie })).status).toBe(400)
    const other = await as(NOPLAN.id)
    expect((await post(on, '/dashboard/billing/consent', { csrf: other.csrf, session, terms: 'accepted' }, { cookie: other.cookie })).status).toBe(404)
    let row = await db.prepare('SELECT terms_accepted_at FROM billing_orders WHERE checkout_session_id = ?').bind(session).first<Record<string, unknown>>()
    expect(row?.['terms_accepted_at']).toBeNull()
    const ok = await post(on, '/dashboard/billing/consent', { csrf: who.csrf, session, terms: 'accepted' }, { cookie: who.cookie })
    expect(ok.status).toBe(200)
    row = await db.prepare('SELECT terms_accepted_at, terms_version FROM billing_orders WHERE checkout_session_id = ?').bind(session).first<Record<string, unknown>>()
    expect(row).toMatchObject({ terms_accepted_at: clock, terms_version: '2026-12-17' })
  })

  it('a returning customer sees no trial: the first charge is today', async () => {
    const who = await as(RETURNING.id)
    const res = await post(on, '/dashboard/billing/checkout', { csrf: who.csrf, period: 'monthly', people: '1' }, { cookie: who.cookie })
    const html = await (await get(on, res.headers.get('location')!, who.cookie)).text()
    expect(html).toContain('No free trial: the first €4.00 is charged today')
    expect(html).not.toContain('free trial, first charge')
  })

  it('without the publishable key the plan page says payments are not set up, and nothing is ordered', async () => {
    const p = portsWith({ ...port(true), settings: { ...settings(true), publishableKey: undefined } as BillingSettings })
    const app = buildRouter(p, createSlotService(p))
    const who = await as(NOPLAN.id)
    const before = stripe.count('createCheckoutSession')
    const res = await post(app, '/dashboard/billing/checkout', { csrf: who.csrf, period: 'monthly', people: '1' }, { cookie: who.cookie })
    expect(res.status).toBe(503)
    expect(stripe.count('createCheckoutSession')).toBe(before)
  })
})

// ===========================================================================
// 2. § 312f BGB — the order confirmation
// ===========================================================================

describe('§ 312f: the order confirmation email', () => {
  async function finishedOrder(user: typeof BUYER, subId: string): Promise<string> {
    const who = await as(user.id)
    const res = await post(on, '/dashboard/billing/checkout', { csrf: who.csrf, period: 'monthly', people: '2' }, { cookie: who.cookie })
    const session = res.headers.get('location')!.split('=')[1]!
    await post(on, '/dashboard/billing/consent', { csrf: who.csrf, session, terms: 'accepted' }, { cookie: who.cookie })
    stripe.sub(subId, { user: user.id, status: 'trialing', qty: 2, trialEnd: Math.floor((clock + 14 * DAY) / 1000) })
    const s = stripe.sessions.get(session)!
    s.status = 'complete'
    s.subscription = subId
    return session
  }

  it('webhook first: sent once, with the order, the full terms and the withdrawal instructions and model form in the email itself', async () => {
    const session = await finishedOrder(BUYER, 'sub_cl_buyer')
    const from = emails.sent.length
    expect((await webhook(on, 'checkout.session.completed', { id: session, mode: 'subscription', subscription: 'sub_cl_buyer', client_reference_id: BUYER.id })).status).toBe(200)
    // The customer comes back from the payment page afterwards: no second email.
    const who = await as(BUYER.id)
    expect((await get(on, `/dashboard/billing/done?session_id=${session}`, who.cookie)).headers.get('location')).toBe('/dashboard?started=1')
    // And a replayed webhook with a new event id: still no second email.
    await webhook(on, 'checkout.session.completed', { id: session, mode: 'subscription', subscription: 'sub_cl_buyer', client_reference_id: BUYER.id })
    const mails = mailsTo(BUYER.email, from)
    expect(mails).toHaveLength(1)
    const m = mails[0]!
    expect(m.subject).toBe('Your Daybound order — confirmation and terms')
    for (const part of [m.text, m.html]) {
      expect(part).toContain('Plan: Monthly')
      expect(part).toContain('People: 2 people')
      expect(part).toContain('€8.00 a month')
      expect(part).toContain('14-day free trial, first charge of €8.00 on')
      expect(part).toContain('Reference: sub_cl_buyer')
      expect(part).toContain('Bonanza Design GmbH')
      expect(part).toContain('Withdrawal instructions')
      expect(part).toContain('You have the right to withdraw from')
      expect(part).toContain('Model withdrawal form')
      expect(part).toContain('I/We (*) hereby give notice that I/We (*) withdraw')
      expect(part).toContain('Terms of service')
      expect(part).toContain('Plans and prices')
      expect(part).toContain('Liability')
      expect(part).toContain(`${BASE}/withdraw-contract`)
    }
    expect(m.text).not.toMatch(/<[a-z]+[ >]/)
  })

  it('return first: the return from the payment page sends it, the later webhook does not', async () => {
    const session = await finishedOrder(BUYER2, 'sub_cl_buyer2')
    const from = emails.sent.length
    const who = await as(BUYER2.id)
    await get(on, `/dashboard/billing/done?session_id=${session}`, who.cookie)
    expect(mailsTo(BUYER2.email, from)).toHaveLength(1)
    await webhook(on, 'checkout.session.completed', { id: session, mode: 'subscription', subscription: 'sub_cl_buyer2', client_reference_id: BUYER2.id })
    expect(mailsTo(BUYER2.email, from)).toHaveLength(1)
  })
})

// ===========================================================================
// 3. § 312k BGB — cancel contracts here, through the inbox
// ===========================================================================

describe('§ 312k: cancel contracts here', () => {
  it('the first form is reachable signed out and asks only for the address', async () => {
    const res = await get(on, '/cancel-contract')
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('name="email"')
    for (const f of ['name="name"', 'name="contract"', 'name="cancel_type"', 'Jetzt kündigen']) expect(html).not.toContain(f)
    expect(html).not.toContain('action="/login"')
  })

  it('the form alone changes nothing: the link goes to that inbox, the page is the same for every address', async () => {
    const writes = stripeWrites()
    const decls = await count('contract_declarations')
    const from = emails.sent.length
    const matched = await requestLink('/cancel-contract', 'CL-Extra@Example.test')
    const unknown = await requestLink('/cancel-contract', 'nobody-here@example.test')
    const noplan = await requestLink('/cancel-contract', NOPLAN.email)
    // No account enumeration: the three pages are byte-identical.
    const pages = await Promise.all([matched, unknown, noplan].map((r) => r.res.text()))
    expect(matched.res.status).toBe(200)
    expect(pages[0]).toContain('Check your inbox')
    expect(pages[0]).toContain('We sent a link to confirm.')
    expect(pages[1]).toBe(pages[0])
    expect(pages[2]).toBe(pages[0])
    // Nothing happened to any plan, and no declaration exists yet.
    expect(stripeWrites()).toBe(writes)
    expect(await count('contract_declarations')).toBe(decls)
    // The matched address got the link, and nobody else did.
    expect(matched.link).toMatch(/^req_/)
    const mail = mailsTo(EXTRA.email, from)
    expect(mail).toHaveLength(1)
    expect(mail[0]!.subject).toContain('Confirm cancellation')
    expect(mail[0]!.text).toContain('Nothing has changed yet.')
    expect(mail[0]!.text).toContain('Keep my plan')
    expect(mail[0]!.text).toContain('&keep=1')
    expect(mail[0]!.text).toMatch(/The link works once, until \d+ \w+ \d{4}/)
    expect(mailsTo(SUPPORT, from)).toHaveLength(0)
    const req = await db.prepare('SELECT * FROM contract_requests WHERE email = ? ORDER BY requested_at DESC').bind(EXTRA.email).first<Record<string, unknown>>()
    expect(req).toMatchObject({ kind: 'cancel', status: 'pending', matched_user_id: EXTRA.id, requested_at: clock, expires_at: clock + 7 * DAY })
    // Only the hash of the link's secret is stored.
    expect(String(req?.['token_hash'])).not.toContain(matched.link!.split('.')[1]!)
  })

  it('an address without an account or plan gets "no plan found" and how to reach support; nothing else', async () => {
    const from = emails.sent.length
    const unknown = await requestLink('/cancel-contract', 'stranger@example.test')
    const noplan = await requestLink('/cancel-contract', NOPLAN.email)
    expect(unknown.link).toBeNull()
    expect(noplan.link).toBeNull()
    for (const addr of ['stranger@example.test', NOPLAN.email]) {
      const m = mailsTo(addr, from)
      expect(m).toHaveLength(1)
      expect(m[0]!.subject).toBe('No Daybound plan found for this address')
      expect(m[0]!.text).toContain('nothing was changed')
      expect(m[0]!.text).toContain(SUPPORT)
    }
    expect(mailsTo(SUPPORT, from)).toHaveLength(0)
    const row = await db.prepare("SELECT status, matched_user_id FROM contract_requests WHERE email = 'stranger@example.test'").first<Record<string, unknown>>()
    expect(row).toEqual({ status: 'no_plan', matched_user_id: null })
  })

  it('the link opens the confirmation page with the legal fields and "Cancel now"; opening it changes nothing', async () => {
    const { link } = await requestLink('/cancel-contract', TRIALER.email)
    const writes = stripeWrites()
    const res = await get(on, `/cancel-contract/confirm?t=${encodeURIComponent(link!)}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    const html = await res.text()
    for (const f of ['name="name"', 'name="contract"', 'name="cancel_type" value="ordinary"', 'name="cancel_type" value="extraordinary"', 'name="reason"', 'name="end" value="earliest"', 'name="end_date"']) {
      expect(html).toContain(f)
    }
    expect(html).toContain(TRIALER.email)
    expect(html).not.toContain('name="email"')
    expect(html).toContain('Cancel now <span lang="de">(Jetzt kündigen)</span></button>')
    expect(html).toContain('data-keep-button')
    expect(stripeWrites()).toBe(writes)
  })

  it('confirm acts: the plan is set to end in Stripe (read back first), the receipt with the way back, both steps stored', async () => {
    const { link } = await requestLink('/cancel-contract', TRIALER.email)
    const from = emails.sent.length
    const res = await confirm('/cancel-contract', link!, { name: 'Tom Trial', cancel_type: 'ordinary', end: 'earliest' })
    expect(res.status).toBe(200)
    const page = await res.text()
    expect(page).toContain('Your cancellation has been received')
    expect(page).toContain('cl-trial@example.test')
    expect(stripe.last('scheduleCancel')).toEqual({ subscriptionId: 'sub_cl_trial', at: 'period_end' })
    const reqId = link!.split('.')[0]!
    const row = await db.prepare('SELECT * FROM contract_declarations WHERE request_id = ?').bind(reqId).first<Record<string, unknown>>()
    expect(row).toMatchObject({ kind: 'cancel', email: TRIALER.email, outcome: 'scheduled', matched_user_id: TRIALER.id, subscription_id: 'sub_cl_trial', cancel_type: 'ordinary', wished_end: 'earliest', received_at: clock })
    const req = await db.prepare('SELECT status, decided_at, declaration_id FROM contract_requests WHERE id = ?').bind(reqId).first<Record<string, unknown>>()
    expect(req).toEqual({ status: 'confirmed', decided_at: clock, declaration_id: row?.['id'] })
    const mails = mailsTo(TRIALER.email, from)
    expect(mails).toHaveLength(1) // the receipt only: the separate owner notice is gone
    expect(mails[0]!.subject).toMatch(/^We received your cancellation/)
    expect(mails[0]!.text).toContain('We received your cancellation on')
    expect(mails[0]!.text).toMatch(/Your contract ends on \d+ \w+ \d{4}/)
    expect(mails[0]!.text).toContain('You will not be charged')
    expect(mails[0]!.text).toContain('Keep my plan')
    expect(mails[0]!.text).toContain(`${BASE}/dashboard/settings/billing`)
    expect(mailsTo(SUPPORT, from)).toHaveLength(0)
    expect((await db.prepare('SELECT cancel_at_period_end FROM billing_accounts WHERE user_id = ?').bind(TRIALER.id).first<Record<string, unknown>>())?.['cancel_at_period_end']).toBe(1)
  })

  it('the owner can undo it: "Keep my plan" on the billing page resumes the plan in Stripe', async () => {
    const who = await as(TRIALER.id)
    const page = await (await get(on, '/dashboard/settings/billing', who.cookie)).text()
    expect(page).toContain('Keep my plan')
    expect((await post(on, '/dashboard/billing/resume', {}, { cookie: who.cookie })).status).toBe(403)
    const res = await post(on, '/dashboard/billing/resume', { csrf: who.csrf }, { cookie: who.cookie })
    expect(res.headers.get('location')).toBe('/dashboard/settings/billing?resumed=1')
    expect(stripe.last('resume')).toBe('sub_cl_trial')
    const after = await (await get(on, '/dashboard/settings/billing?resumed=1', who.cookie)).text()
    expect(after).toContain('Your plan carries on')
    expect(after).not.toContain('Keep my plan')
  })

  it('the link is single-use: a second press, or the other form\'s path, does nothing', async () => {
    const { link } = await requestLink('/cancel-contract', EXTRA.email)
    expect((await post(on, '/withdraw-contract/confirm', { t: link!, name: 'Ed', contract: 'x' })).status).toBe(400)
    const writes = stripeWrites()
    expect((await confirm('/cancel-contract', link!, { name: 'Ed', end: 'earliest' })).status).toBe(200)
    expect(stripeWrites()).toBe(writes + 1)
    const again = await confirm('/cancel-contract', link!, { name: 'Ed', end: 'earliest' })
    expect(again.status).toBe(400)
    expect(await again.text()).toContain('This link no longer works')
    expect((await get(on, `/cancel-contract/confirm?t=${encodeURIComponent(link!)}`)).status).toBe(400)
    expect(stripeWrites()).toBe(writes + 1)
    // A wrong secret for a real request is refused too.
    const other = await requestLink('/cancel-contract', DATED.email)
    expect((await confirm('/cancel-contract', `${other.link!.split('.')[0]}.wrong`, { name: 'X', end: 'earliest' })).status).toBe(400)
  })

  it('the link expires after 7 days', async () => {
    const { link } = await requestLink('/cancel-contract', DATED.email)
    const writes = stripeWrites()
    clock += 7 * DAY - 1000
    expect((await get(on, `/cancel-contract/confirm?t=${encodeURIComponent(link!)}`)).status).toBe(200)
    clock += 1000
    expect((await get(on, `/cancel-contract/confirm?t=${encodeURIComponent(link!)}`)).status).toBe(400)
    expect((await confirm('/cancel-contract', link!, { name: 'Dora', end: 'earliest' })).status).toBe(400)
    expect((await post(on, '/cancel-contract/keep', { t: link! })).status).toBe(400)
    expect(stripeWrites()).toBe(writes)
    const req = await db.prepare('SELECT status FROM contract_requests WHERE id = ?').bind(link!.split('.')[0]).first<Record<string, unknown>>()
    expect(req?.['status']).toBe('pending')
  })

  it('"Keep my plan" from the email: opening the link changes nothing; the button closes the request; the link is then dead', async () => {
    const { link } = await requestLink('/cancel-contract', KEEPER.email)
    const writes = stripeWrites()
    const from = emails.sent.length
    const opened = await get(on, `/cancel-contract/confirm?t=${encodeURIComponent(link!)}&keep=1`)
    expect(opened.status).toBe(200)
    expect(await opened.text()).toContain('data-keep-button')
    const reqId = link!.split('.')[0]!
    expect((await db.prepare('SELECT status FROM contract_requests WHERE id = ?').bind(reqId).first<Record<string, unknown>>())?.['status']).toBe('pending')
    const kept = await post(on, '/cancel-contract/keep', { t: link! })
    expect(kept.status).toBe(200)
    expect(await kept.text()).toContain('Nothing has changed')
    expect(await db.prepare('SELECT status, decided_at, declaration_id FROM contract_requests WHERE id = ?').bind(reqId).first<Record<string, unknown>>()).toEqual({ status: 'kept', decided_at: clock, declaration_id: null })
    expect((await confirm('/cancel-contract', link!, { name: 'Kim', end: 'earliest' })).status).toBe(400)
    expect((await post(on, '/cancel-contract/keep', { t: link! })).status).toBe(400)
    expect(stripeWrites()).toBe(writes)
    expect(emails.sent.length).toBe(from)
    expect(await db.prepare('SELECT COUNT(*) AS n FROM contract_declarations WHERE request_id = ?').bind(reqId).first<{ n: number }>()).toEqual({ n: 0 })
  })

  it('an extraordinary cancellation needs a reason (the link stays usable); with one, the plan is set to end and support checks the reason', async () => {
    stripe.subs.get('sub_cl_extra')!.cancel_at_period_end = false
    stripe.subs.get('sub_cl_extra')!.cancel_at = null
    const { link } = await requestLink('/cancel-contract', EXTRA.email)
    const bad = await confirm('/cancel-contract', link!, { name: 'Ed', cancel_type: 'extraordinary', end: 'earliest' })
    expect(bad.status).toBe(400)
    expect(await bad.text()).toContain('Please give the reason')
    const from = emails.sent.length
    const res = await confirm('/cancel-contract', link!, { name: 'Ed', cancel_type: 'extraordinary', reason: 'The service was down for a week.', end: 'earliest' })
    expect(res.status).toBe(200)
    expect(mailsTo(EXTRA.email, from).find((m) => m.subject.startsWith('We received'))!.text).toContain('extraordinary cancellation')
    const fwd = mailsTo(SUPPORT, from)
    expect(fwd).toHaveLength(1)
    expect(fwd[0]!.text).toContain('The service was down for a week.')
  })

  it('a wished end after the paid period ends the plan on that day, without prorating', async () => {
    const day = new Date(clock + 40 * DAY).toISOString().slice(0, 10)
    await declare('/cancel-contract', DATED.email, { name: 'Dora', end: 'date', end_date: day })
    const at = stripe.last('scheduleCancel') as { subscriptionId: string; at: number }
    expect(at.subscriptionId).toBe('sub_cl_dated')
    expect(typeof at.at).toBe('number')
    expect(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(at.at * 1000 - 1000)).toBe(day)
  })

  it('a first form that was not loaded from this site is refused: nothing stored, nothing sent', async () => {
    const before = await count('contract_requests')
    const from = emails.sent.length
    expect((await post(on, '/cancel-contract', { token: `${clock}.forged`, email: EXTRA.email })).status).toBe(400)
    expect((await post(on, '/cancel-contract', { email: EXTRA.email })).status).toBe(400)
    expect(await count('contract_requests')).toBe(before)
    expect(emails.sent.length).toBe(from)
  })

  it('rate-limited by network (10 an hour) and by the address named (3 an hour), without a sign-in', async () => {
    const ip = '203.0.113.77'
    const statuses: number[] = []
    for (let i = 0; i < 11; i++) statuses.push((await requestLink('/cancel-contract', `flood-${i}@example.test`, ip)).res.status)
    expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true)
    expect(statuses[10]).toBe(429)
    const from = emails.sent.length
    const per: number[] = []
    for (let i = 0; i < 4; i++) per.push((await requestLink('/cancel-contract', 'target@example.test')).res.status)
    expect(per).toEqual([200, 200, 200, 429])
    expect(mailsTo('target@example.test', from)).toHaveLength(3)
  })
})

// ===========================================================================
// 4. § 356a BGB — withdraw from contract here
// ===========================================================================

describe('§ 356a: withdraw from contract here', () => {
  it('the first form asks only for the address; the link opens the page with "Confirm withdrawal"', async () => {
    const form = await (await get(on, '/withdraw-contract')).text()
    expect(form).toContain('name="email"')
    expect(form).not.toContain('Widerruf bestätigen')
    const { link } = await requestLink('/withdraw-contract', WD_TRIAL.email)
    const mail = emails.sent.at(-1)!
    expect(mail.subject).toContain('Confirm withdrawal')
    const html = await (await get(on, `/withdraw-contract/confirm?t=${encodeURIComponent(link!)}`)).text()
    expect(html).toContain('Confirm withdrawal <span lang="de">(Widerruf bestätigen)</span></button>')
    expect(html).not.toContain('name="cancel_type"')
  })

  it('within 14 days, during the trial: the plan ends now, nothing to refund (€0), one receipt', async () => {
    const { link } = await requestLink('/withdraw-contract', WD_TRIAL.email)
    const from = emails.sent.length
    const res = await confirm('/withdraw-contract', link!, { name: 'Wanda' })
    expect(await res.text()).toContain('Your withdrawal has been received')
    expect(stripe.last('cancelSubscription')).toBe('sub_cl_wdt')
    expect(stripe.last('refundSubscription')).toMatchObject({ subscriptionId: 'sub_cl_wdt' })
    const row = await db.prepare('SELECT * FROM contract_declarations WHERE email = ?').bind(WD_TRIAL.email).first<Record<string, unknown>>()
    expect(row).toMatchObject({ kind: 'withdraw', outcome: 'withdrawn', refunded_minor: 0, ends_at: clock, request_id: link!.split('.')[0] })
    const mails = mailsTo(WD_TRIAL.email, from)
    expect(mails).toHaveLength(1) // the receipt; the separate owner notice is gone
    const receipt = mails.find((m) => m.subject.startsWith('We received your withdrawal'))!
    expect(receipt.text).toContain('Your contract has ended today')
    expect(receipt.text).toContain('nothing to refund')
    expect(receipt.text).not.toContain('Keep my plan')
    expect((await db.prepare('SELECT status FROM billing_accounts WHERE user_id = ?').bind(WD_TRIAL.id).first<Record<string, unknown>>())?.['status']).toBe('canceled')
  })

  it('within 14 days, after a payment: ended now and the payment refunded', async () => {
    const from = emails.sent.length
    await declare('/withdraw-contract', WD_PAID.email, { name: 'Paul' })
    expect(stripe.last('refundSubscription')).toEqual({ subscriptionId: 'sub_cl_wdp', idempotencyKey: expect.stringMatching(/^daybound-withdrawal:decl_/) })
    const receipt = mailsTo(WD_PAID.email, from).find((m) => m.subject.startsWith('We received'))!
    expect(receipt.text).toContain('We have refunded €8.00')
    expect((await db.prepare('SELECT refunded_minor FROM contract_declarations WHERE email = ?').bind(WD_PAID.email).first<Record<string, unknown>>())?.['refunded_minor']).toBe(800)
  })

  it('asked within 14 days but confirmed after: still in time (the request counts, not the click)', async () => {
    const { link } = await requestLink('/withdraw-contract', WD_EDGE.email) // order 13 days ago
    clock += 2 * DAY // the email is opened on day 15
    await confirm('/withdraw-contract', link!, { name: 'Erin' })
    expect(stripe.last('cancelSubscription')).toBe('sub_cl_wde')
    const row = await db.prepare('SELECT outcome FROM contract_declarations WHERE email = ?').bind(WD_EDGE.email).first<Record<string, unknown>>()
    expect(row?.['outcome']).toBe('withdrawn')
  })

  it('after 14 days: receipt confirmed, the period has passed, treated as an ordinary cancellation', async () => {
    const cancels = stripe.count('cancelSubscription')
    const from = emails.sent.length
    await declare('/withdraw-contract', WD_LATE.email, { name: 'Lia' })
    expect(stripe.count('cancelSubscription')).toBe(cancels)
    expect(stripe.last('scheduleCancel')).toEqual({ subscriptionId: 'sub_cl_wdl', at: 'period_end' })
    const row = await db.prepare('SELECT outcome FROM contract_declarations WHERE email = ?').bind(WD_LATE.email).first<Record<string, unknown>>()
    expect(row?.['outcome']).toBe('late_withdrawal')
    const receipt = mailsTo(WD_LATE.email, from).find((m) => m.subject.startsWith('We received your withdrawal'))!
    expect(receipt.text).toContain('withdrawal period for this contract ended on')
    expect(receipt.text).toContain('ordinary cancellation')
    expect(receipt.text).toMatch(/your contract ends on \d+ \w+ \d{4}/)
    expect(receipt.text).toContain('Keep my plan')
  })

  it('the 14 days end at the end of the 14th day after the order, Berlin time', () => {
    const made = Date.UTC(2026, 11, 17, 10, 0) // 17 Dec 2026, 11:00 in Berlin
    expect(new Date(withdrawalDeadline(made)).toISOString()).toBe('2026-12-31T23:00:00.000Z') // 1 Jan 2027 00:00 CET
  })
})

// ===========================================================================
// Renewed yearly plans: one month's notice, the unused part refunded by hand
// ===========================================================================

describe('a yearly plan that has renewed: one month\'s notice, the unused part refunded by hand', () => {
  it('the refund is whole and partial months × a twelfth of the yearly price', () => {
    const r = partRefund({ invoiceId: 'in_x', invoicePaidMinor: 3600, currency: 'eur', seats: 1, unitMinor: 3600, endsAt: Date.UTC(2027, 0, 17), periodEnd: Date.UTC(2027, 4, 31) })
    expect(r).toMatchObject({ wholeMonths: 4, partialDays: 14, partialMonthDays: 31, yearlyMinor: 3600, monthlyMinor: 300 })
    expect(r.refundMinor).toBe(Math.round(300 * (4 + 14 / 31))) // €13.35
  })

  it('ends one month after the confirmed cancellation; support gets the amount with the calculation and the invoice; the customer is told', async () => {
    const from = emails.sent.length
    const res = await declare('/cancel-contract', RENEWED.email, { name: 'Rita', cancel_type: 'ordinary', end: 'earliest' })
    expect(res.status).toBe(200)
    const at = Math.floor(addMonths(clock, 1) / 1000)
    expect(stripe.last('scheduleCancel')).toEqual({ subscriptionId: 'sub_cl_ren', at })
    // The paid year's end from its invoice: Stripe shortens the subscription's own period end to the cancel date.
    const periodEnd = paidThrough('sub_cl_ren', 'in_ren_cycle')
    expect(stripe.subs.get('sub_cl_ren')!.items.data[0]!.current_period_end).toBe(at)
    const expected = partRefund({ invoiceId: 'in_ren_cycle', invoicePaidMinor: 7200, currency: 'eur', seats: 2, unitMinor: 3600, endsAt: at * 1000, periodEnd })
    expect(expected.refundMinor).toBeGreaterThan(0)
    const amount = formatMoney(expected.refundMinor, 'eur')
    const support = mailsTo(SUPPORT, from)
    expect(support).toHaveLength(1)
    expect(support[0]!.subject).toBe(`Refund by hand: ${amount} to ${RENEWED.email} (${(await db.prepare('SELECT id FROM contract_declarations WHERE email = ?').bind(RENEWED.email).first<{ id: string }>())!.id})`)
    for (const line of ['in_ren_cycle', '2 people × €36.00 a year = €72.00 a year', '€6.00 a month', `= ${amount}`, 'Keep my plan']) {
      expect(support[0]!.text).toContain(line)
    }
    const receipt = mailsTo(RENEWED.email, from).find((m) => m.subject.startsWith('We received'))!
    expect(receipt.text).toContain('ends one month after your cancellation')
    expect(receipt.text).toContain(`We will refund the unused part, ${amount}, to the card you paid with`)
    // Nothing is refunded automatically.
    expect(stripe.calls.some((c) => c.fn === 'refundSubscription' && (c.args as { subscriptionId: string }).subscriptionId === 'sub_cl_ren')).toBe(false)
  })

  it('a later wished day within the paid year is kept; the refund counts from that day', async () => {
    const day = new Date(clock + 100 * DAY).toISOString().slice(0, 10)
    const from = emails.sent.length
    await declare('/cancel-contract', RENEWED_WISH.email, { name: 'Will', end: 'date', end_date: day })
    expect(stripe.last('scheduleCancel')).toEqual({ subscriptionId: 'sub_cl_renw', at: Math.floor(endOfDayBerlin(day) / 1000) })
    expect(mailsTo(SUPPORT, from)[0]!.subject).toMatch(/^Refund by hand: /)
  })

  it('in its first year, or when the period moved without a renewal payment: the end of the paid period, nothing to refund', async () => {
    for (const [who, sub] of [[FIRST_YEAR, 'sub_cl_y1'], [SEATS_ONLY, 'sub_cl_seat']] as const) {
      const from = emails.sent.length
      await declare('/cancel-contract', who.email, { name: who.name, end: 'earliest' })
      expect(stripe.last('scheduleCancel'), who.email).toEqual({ subscriptionId: sub, at: 'period_end' })
      expect(mailsTo(SUPPORT, from), who.email).toHaveLength(0)
      expect(mailsTo(who.email, from).find((m) => m.subject.startsWith('We received'))!.text).not.toContain('refund the unused part')
    }
  })
})

describe('one way to cancel: Daybound\'s own flow, also from Settings → Billing', () => {
  it('Settings → Billing has "Cancel plan"; it sends the inbox link to the account\'s own address, and only the link\'s button acts', async () => {
    const who = await as(OWN_BUTTON.id)
    const page = await (await get(on, '/dashboard/settings/billing', who.cookie)).text()
    expect(page).toContain('action="/dashboard/billing/cancel"')
    expect(page).toContain('Cancel plan')
    expect(page).not.toMatch(/cancel,? on Stripe/i)
    expect(page).not.toContain('name="email"') // nothing to type
    const writes = stripeWrites()
    const sent = emails.sent.length
    const res = await post(on, '/dashboard/billing/cancel', { csrf: who.csrf }, { cookie: who.cookie })
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/dashboard/settings/billing?cancel=sent')
    expect(await (await get(on, res.headers.get('location')!, who.cookie)).text()).toContain(`Check your inbox: we have sent a link to ${OWN_BUTTON.email}`)
    const link = linkIn(OWN_BUTTON.email, sent)
    expect(link).toMatch(/^req_/)
    expect(emails.sent.slice(sent).every((m) => m.to === OWN_BUTTON.email)).toBe(true)
    const confirmPage = await (await get(on, `/cancel-contract/confirm?t=${encodeURIComponent(link)}`)).text()
    expect(confirmPage).toContain('Cancel now')
    expect(stripeWrites()).toBe(writes) // the button and the link change nothing
    const from = emails.sent.length
    const done = await confirm('/cancel-contract', link, { name: OWN_BUTTON.name, end: 'earliest' })
    expect(done.status).toBe(200)
    expect(stripe.last('scheduleCancel')).toEqual({ subscriptionId: 'sub_cl_own', at: 'period_end' })
    expect(mailsTo(OWN_BUTTON.email, from).some((m) => m.subject.startsWith('We received'))).toBe(true)
    // Ending now: the page offers "Keep my plan" instead.
    const after = await (await get(on, '/dashboard/settings/billing', who.cookie)).text()
    expect(after).toContain('Keep my plan')
    expect(after).not.toContain('action="/dashboard/billing/cancel"')
  })

  it('"Cancel plan" needs the session\'s CSRF token, and an account without a plan of its own gets no link', async () => {
    const who = await as(OWN_BUTTON.id)
    expect((await post(on, '/dashboard/billing/cancel', { csrf: 'nope' }, { cookie: who.cookie })).status).toBe(403)
    const free = await as(FREE.id)
    const res = await post(on, '/dashboard/billing/cancel', { csrf: free.csrf }, { cookie: free.cookie })
    expect(res.headers.get('location')).toBe('/dashboard/settings/billing')
  })

  it('cancel → keep → cancel: each cancellation gets fresh notice, a fresh calculation from the paid year, and fresh emails', async () => {
    const periodEnd = paidThrough('sub_cl_again', 'in_again_cycle')
    const who = await as(AGAIN.id)
    const cancelOnce = async () => {
      const sent = emails.sent.length
      await post(on, '/dashboard/billing/cancel', { csrf: who.csrf }, { cookie: who.cookie })
      const link = linkIn(AGAIN.email, sent)
      const from = emails.sent.length
      expect((await confirm('/cancel-contract', link, { name: AGAIN.name, end: 'earliest' })).status).toBe(200)
      return from
    }
    const first = await cancelOnce()
    const at1 = Math.floor(addMonths(clock, 1) / 1000)
    expect(stripe.last('scheduleCancel')).toEqual({ subscriptionId: 'sub_cl_again', at: at1 })
    const refund1 = partRefund({ invoiceId: 'in_again_cycle', invoicePaidMinor: 3600, currency: 'eur', seats: 1, unitMinor: 3600, endsAt: at1 * 1000, periodEnd })
    expect(mailsTo(SUPPORT, first).map((m) => m.subject)).toEqual([expect.stringMatching(new RegExp(`^Refund by hand: ${formatMoney(refund1.refundMinor, 'eur').replace('.', '\\.')} to `))])

    // Keep my plan: Stripe's period end comes back, the mark is cleared.
    expect((await post(on, '/dashboard/billing/resume', { csrf: who.csrf }, { cookie: who.cookie })).status).toBe(303)
    expect(stripe.subs.get('sub_cl_again')!.cancel_at).toBeNull()
    expect(stripe.subs.get('sub_cl_again')!.metadata['daybound_cancel']).toBeUndefined()

    clock += 10 * DAY
    const second = await cancelOnce()
    const at2 = Math.floor(addMonths(clock, 1) / 1000)
    expect(stripe.last('scheduleCancel')).toEqual({ subscriptionId: 'sub_cl_again', at: at2 })
    const refund2 = partRefund({ invoiceId: 'in_again_cycle', invoicePaidMinor: 3600, currency: 'eur', seats: 1, unitMinor: 3600, endsAt: at2 * 1000, periodEnd })
    expect(refund2.refundMinor).toBeLessThan(refund1.refundMinor)
    const support = mailsTo(SUPPORT, second)
    expect(support).toHaveLength(1)
    expect(support[0]!.subject).toContain(formatMoney(refund2.refundMinor, 'eur'))
    expect(mailsTo(AGAIN.email, second).find((m) => m.subject.startsWith('We received'))!.text).toContain(`We will refund the unused part, ${formatMoney(refund2.refundMinor, 'eur')}`)
    const rows = await db.prepare(`SELECT outcome, ends_at FROM contract_declarations WHERE email = ? ORDER BY received_at`).bind(AGAIN.email).all()
    expect(rows.results).toEqual([
      { outcome: 'scheduled', ends_at: at1 * 1000 },
      { outcome: 'scheduled', ends_at: at2 * 1000 },
    ])
  })
})

describe('a plan ended outside Daybound: support is alerted, nothing is changed', () => {
  /** What the Stripe Dashboard does to a subscription, and the event it sends. */
  const setEnd = (id: string, at: number | null) => {
    const sub = stripe.subs.get(id)!
    const before = { cancel_at: sub.cancel_at }
    sub.cancel_at = at
    sub.cancel_at_period_end = false
    if (at && at < sub.items.data[0]!.current_period_end!) sub.items.data[0]!.current_period_end = at // Stripe shortens the period
    return { object: structuredClone(sub) as unknown as Record<string, unknown>, before }
  }
  const alerts = (from: number) => mailsTo(SUPPORT, from).filter((m) => m.subject.startsWith('Plan ended outside Daybound'))

  it('a date set in the Dashboard: no Stripe change; support gets the refund worked out from the ORIGINAL paid-through date', async () => {
    const periodEnd = paidThrough('sub_cl_portal', 'in_portal_cycle')
    const at = Math.floor((clock + 20 * DAY) / 1000)
    const { object, before } = setEnd('sub_cl_portal', at)
    const writes = stripeWrites()
    const from = emails.sent.length
    expect((await webhook(on, 'customer.subscription.updated', object, before, 'evt_out_1')).status).toBe(200)
    expect(stripeWrites()).toBe(writes)
    expect(stripe.subs.get('sub_cl_portal')!.cancel_at).toBe(at)
    const expected = partRefund({ invoiceId: 'in_portal_cycle', invoicePaidMinor: 3600, currency: 'eur', seats: 1, unitMinor: 3600, endsAt: at * 1000, periodEnd })
    const amount = formatMoney(expected.refundMinor, 'eur')
    const mail = alerts(from)
    expect(mail).toHaveLength(1)
    expect(mail[0]!.subject).toBe(`Plan ended outside Daybound — check refund: ${amount} (${PORTAL.email})`)
    for (const line of ['Daybound changed nothing', 'in_portal_cycle', 'sub_cl_portal', 'evt_out_1', `= ${amount}`, 'one month after the cancellation']) expect(mail[0]!.text).toContain(line)
    expect(mailsTo(PORTAL.email, from)).toHaveLength(0) // nothing goes to the customer from here
    expect(await pendingEmail('outside:sub_cl_portal:evt_out_1')).toMatchObject({ kind: 'outside_end', attempts: 1 })
    expect((await pendingEmail('outside:sub_cl_portal:evt_out_1'))!['sent_at']).not.toBeNull()
    // The same event again, or a change that did not touch the end: nothing more.
    await webhook(on, 'customer.subscription.updated', object, before, 'evt_out_1')
    await webhook(on, 'customer.subscription.updated', object, { items: {} })
    expect(alerts(from)).toHaveLength(1)
  })

  it('cancelled at once in the Dashboard (a first-year plan): an alert with the unused part; a monthly plan too', async () => {
    const from = emails.sent.length
    const sub = stripe.subs.get('sub_cl_portal1')!
    Object.assign(sub, { status: 'canceled', canceled_at: Math.floor(clock / 1000), ended_at: Math.floor(clock / 1000), cancellation_details: { comment: null, reason: 'cancellation_requested' } })
    await webhook(on, 'customer.subscription.deleted', structuredClone(sub) as unknown as Record<string, unknown>)
    const expected = partRefund({ invoiceId: 'in_portal1_first', invoicePaidMinor: 3600, currency: 'eur', seats: 1, unitMinor: 3600, endsAt: Math.floor(clock / 1000) * 1000, periodEnd: paidThrough('sub_cl_portal1', 'in_portal1_first') })
    const mail = alerts(from)
    expect(mail).toHaveLength(1)
    expect(mail[0]!.subject).toBe(`Plan ended outside Daybound — check refund: ${formatMoney(expected.refundMinor, 'eur')} (${PORTAL_Y1.email})`)
    expect(mail[0]!.text).toContain('cancelled at once')
    expect(mail[0]!.text).not.toContain('one month after the cancellation') // not renewed

    const m = stripe.subs.get('sub_cl_mout')!
    Object.assign(m, { status: 'canceled', canceled_at: Math.floor(clock / 1000), ended_at: Math.floor(clock / 1000), cancellation_details: { comment: null, reason: 'cancellation_requested' } })
    await webhook(on, 'customer.subscription.deleted', structuredClone(m) as unknown as Record<string, unknown>)
    const monthly = alerts(from).find((x) => x.subject.includes(MONTHLY_OUT.email))!
    const total = Math.round((paidThrough('sub_cl_mout', 'in_mout') - stripe.invoices.get('sub_cl_mout')![0]!.period_start! * 1000) / DAY)
    const unused = Math.round((paidThrough('sub_cl_mout', 'in_mout') - Math.floor(clock / 1000) * 1000) / DAY)
    expect(monthly.subject).toContain(formatMoney(Math.round((400 * unused) / total), 'eur'))
    expect(monthly.text).toContain(`${unused} of ${total} days are unused`)
  })

  it('another product in the same Stripe account: its subscriptions ending never alert and are not stored', async () => {
    const from = emails.sent.length
    const other = { ...structuredClone(stripe.subs.get('sub_cl_portal')!), id: 'sub_other_product', customer: 'cus_other_product', metadata: {}, cancel_at: null }
    stripe.subs.set(other.id, other)
    const { object, before } = setEnd(other.id, Math.floor((clock + 20 * DAY) / 1000))
    expect((await webhook(on, 'customer.subscription.updated', object, before, 'evt_other_set')).status).toBe(200)
    const t = Math.floor(clock / 1000)
    Object.assign(other, { status: 'canceled', canceled_at: t, ended_at: t, cancellation_details: { comment: null, reason: 'cancellation_requested' } })
    expect((await webhook(on, 'customer.subscription.deleted', structuredClone(other) as unknown as Record<string, unknown>, undefined, 'evt_other_del')).status).toBe(200)
    expect(alerts(from)).toHaveLength(0)
    expect(await pendingEmail('outside:sub_other_product:evt_other_set')).toBeNull()
    expect(await pendingEmail('outside:sub_other_product:evt_other_del')).toBeNull()
    stripe.subs.delete(other.id)
  })

  it('cancel → keep → cancel outside Daybound: a fresh alert each time it is set to end', async () => {
    const from = emails.sent.length
    const a = setEnd('sub_cl_resumed', Math.floor((clock + 40 * DAY) / 1000))
    await webhook(on, 'customer.subscription.updated', a.object, a.before)
    const b = setEnd('sub_cl_resumed', null)
    stripe.subs.get('sub_cl_resumed')!.items.data[0]!.current_period_end = paidThrough('sub_cl_resumed', 'in_resumed_cycle') / 1000
    await webhook(on, 'customer.subscription.updated', b.object, b.before)
    expect(alerts(from)).toHaveLength(1)
    const c = setEnd('sub_cl_resumed', Math.floor((clock + 60 * DAY) / 1000))
    await webhook(on, 'customer.subscription.updated', c.object, c.before)
    const mail = alerts(from)
    expect(mail).toHaveLength(2)
    expect(mail[0]!.subject).not.toBe(mail[1]!.subject) // a later end: less to refund
  })

  it('Daybound\'s own ends never alert: its cancel form (the mark), a withdrawal or duplicate (the comment), a date it set being reached, or non-payment', async () => {
    const from = emails.sent.length
    // The cancel form wrote cancel_at and the mark in one call; the event shows both.
    stripe.subs.get('sub_cl_renw')!.cancel_at = null
    await declare('/cancel-contract', RENEWED_WISH.email, { name: 'Will', end: 'earliest' })
    const own = stripe.subs.get('sub_cl_renw')!
    expect(own.metadata['daybound_cancel']).toBe(String(own.cancel_at))
    await webhook(on, 'customer.subscription.updated', structuredClone(own) as unknown as Record<string, unknown>, { cancel_at: null })
    const t = Math.floor(clock / 1000)
    const ended = (o: Partial<StripeSubscription>) => webhook(on, 'customer.subscription.deleted', { ...structuredClone(own), status: 'canceled', ...o } as unknown as Record<string, unknown>)
    await ended({ canceled_at: t, ended_at: t, cancellation_details: { comment: 'daybound:withdrawal', reason: 'cancellation_requested' } })
    await ended({ canceled_at: t - 30 * 86_400, ended_at: t, cancellation_details: { comment: null, reason: 'cancellation_requested' } })
    await ended({ canceled_at: t, ended_at: t, cancellation_details: { comment: null, reason: 'payment_failed' } })
    // Its own date reached only 20 minutes after it was set (or run late by Stripe): still its own, by the mark.
    const date = Number(own.metadata['daybound_cancel'])
    await ended({ canceled_at: date - 20 * 60, ended_at: date, cancellation_details: { comment: null, reason: 'cancellation_requested' } })
    await ended({ canceled_at: date + 600, ended_at: date + 600, cancellation_details: { comment: null, reason: 'cancellation_requested' } })
    expect(alerts(from)).toHaveLength(0)
    // Ended BEFORE Daybound's date, by someone else: an alert.
    await ended({ canceled_at: t, ended_at: t, cancellation_details: { comment: null, reason: 'cancellation_requested' } })
    expect(alerts(from)).toHaveLength(1)
  })
})

describe('emails that must not be lost: stored first, sent by the cron when sending fails', () => {
  it('an alert whose email fails stays pending and the 5-minute cron sends it once', async () => {
    const restore = emailDown()
    const at = Math.floor((clock + 50 * DAY) / 1000)
    const sub = stripe.subs.get('sub_cl_portal')!
    sub.cancel_at = at
    try {
      expect((await webhook(on, 'customer.subscription.updated', structuredClone(sub) as unknown as Record<string, unknown>, { cancel_at: null }, 'evt_out_down')).status).toBe(200)
    } finally {
      restore()
    }
    const row = await pendingEmail('outside:sub_cl_portal:evt_out_down')
    expect(row).toMatchObject({ sent_at: null, gave_up_at: null, attempts: 1, last_error: 'email provider down', claimed_at: null })
    const from = emails.sent.length
    await cron()
    expect(emails.sent.slice(from).filter((m) => m.subject.startsWith('Plan ended outside Daybound'))).toHaveLength(1)
    expect((await pendingEmail('outside:sub_cl_portal:evt_out_down'))!['sent_at']).not.toBeNull()
    await cron()
    expect(emails.sent.slice(from).filter((m) => m.subject.startsWith('Plan ended outside Daybound'))).toHaveLength(1)
  })

  it('a cancellation whose emails fail: the receipt and the refund note are kept and sent by the cron', async () => {
    stripe.subs.get('sub_cl_ren')!.cancel_at = null
    stripe.subs.get('sub_cl_ren')!.cancel_at_period_end = false
    const { link } = await requestLink('/cancel-contract', RENEWED.email)
    const restore = emailDown()
    try {
      expect((await confirm('/cancel-contract', link!, { name: 'Rita', end: 'earliest' })).status).toBe(200)
    } finally {
      restore()
    }
    const decl = (await db.prepare(`SELECT id, outcome FROM contract_declarations WHERE email = ? ORDER BY received_at DESC`).bind(RENEWED.email).first<{ id: string; outcome: string }>())!
    expect(decl.outcome).toBe('scheduled')
    for (const kind of ['receipt', 'refund']) expect((await pendingEmail(`${decl.id}:${kind}`))!['sent_at'], kind).toBeNull()
    const from = emails.sent.length
    await cron()
    expect(mailsTo(RENEWED.email, from).filter((m) => m.subject.startsWith('We received'))).toHaveLength(1)
    expect(mailsTo(SUPPORT, from).filter((m) => m.subject.startsWith('Refund by hand'))).toHaveLength(1)
  })

  it('gives up after a day of tries, with a log line, and keeps the row', async () => {
    await db
      .prepare(`INSERT INTO pending_emails (id, kind, to_address, subject, text_body, html_body, created_at, attempts) VALUES ('test:giveup', 'test', ?, 'S', 'T', 'H', ?, ?)`)
      .bind(SUPPORT, clock, MAX_ATTEMPTS - 1)
      .run()
    const errors: string[] = []
    const log = console.error
    console.error = (...a: unknown[]) => void errors.push(String(a[0]))
    const restore = emailDown()
    try {
      await cron()
    } finally {
      restore()
      console.error = log
    }
    expect(await pendingEmail('test:giveup')).toMatchObject({ attempts: MAX_ATTEMPTS, sent_at: null })
    expect((await pendingEmail('test:giveup'))!['gave_up_at']).not.toBeNull()
    expect(errors.some((e) => e.includes('test:giveup') && e.includes('GAVE UP'))).toBe(true)
    const from = emails.sent.length
    await cron()
    expect(emails.sent.slice(from).some((m) => m.subject === 'S')).toBe(false)
  })

  it('a cancellation stopped mid-way (still "received" 15 minutes on) is reported to support, once', async () => {
    await db
      .prepare(`INSERT INTO contract_declarations (id, kind, received_at, name, email, contract, outcome) VALUES ('decl_stuck', 'cancel', ?, 'Stu', 'stu@example.test', 'Daybound plan', 'received')`)
      .bind(clock - 20 * 60_000)
      .run()
    const from = emails.sent.length
    await runScheduledTasks(onPorts, clock)
    await runScheduledTasks(onPorts, clock)
    const mail = mailsTo(SUPPORT, from).filter((m) => m.subject.startsWith('Cancellation not finished automatically'))
    expect(mail).toHaveLength(1)
    expect(mail[0]!.subject).toContain('decl_stuck')
  })
})

describe('the terms describe what was built', () => {
  it('order steps, button wording, the cancel and withdraw pages, Keep my plan', async () => {
    const html = await (await get(on, '/terms')).text()
    expect(html).toContain('&ldquo;Order with obligation to pay&rdquo; (&ldquo;Zahlungspflichtig bestellen&rdquo;)')
    expect(html).toContain(`${BASE}/cancel-contract`)
    expect(html).toContain(`${BASE}/withdraw-contract`)
    expect(html).toContain('Keep my plan')
    expect(html).toContain('we send a link to that inbox (it works once, for 7 days)')
    expect(html).toContain('open the link we send to that inbox (it works once, for 7 days)')
    expect(html).toContain('Nothing changes before you press that button.')
    expect(html).toContain('these terms in full and the withdrawal instructions')
    // One way to cancel: Daybound's page (or Settings → Billing → Cancel plan), never Stripe's portal.
    expect(html).toContain('&ldquo;Cancel plan&rdquo; under Settings &rarr; Billing sends the same link to your account&rsquo;s address')
    expect(html).toContain('is only for your card and your invoices; you cannot cancel there')
    expect(html).not.toContain('including under Manage billing')
    expect(html).toContain('one month&rsquo;s notice; we then refund the part of the year you have paid for but not used')
  })
})
