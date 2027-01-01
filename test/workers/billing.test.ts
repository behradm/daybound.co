/**
 * Stripe payments (pt9) over HTTP, under the real Workers runtime and the
 * real migrations (0024 included), with Stripe's API replaced by an
 * in-memory fake. Covers: the switch (off = exactly as before), the webhook
 * signature (valid, forged, stale, unsigned), each handled event and the
 * re-read from Stripe, once-per-event-id, the trial reminder and its skips,
 * the plan gate, exempt and covered accounts, the past-due banner, the
 * closed booking page, Checkout and the portal, and the seat job.
 */

import { env } from 'cloudflare:test'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { buildRouter } from '../../src/http/router.js'
import { createD1Repositories } from '../../src/adapters/d1/repositories.js'
import { createD1BillingStore } from '../../src/adapters/d1/billing.js'
import { createR2BlobStorage } from '../../src/adapters/storage/r2-blob.js'
import { createWebCrypto } from '../../src/adapters/crypto/webcrypto.js'
import { createApiKey } from '../../src/core/domain/auth-flows.js'
import { createSlotService } from '../../src/engine.js'
import { hostGate, reconcileBilling, type BillingPort } from '../../src/adapters/billing-service.js'
import { hostsForReschedule, resolveHosts } from '../../src/core/domain/hosts.js'
import type { Booking } from '../../src/core/domain/types.js'
import type { StripeSubscription } from '../../src/adapters/stripe.js'
import { createD1ContractStore } from '../../src/adapters/d1/contracts.js'
import { FakeStripe } from './fake-stripe.js'
import { redeemLink } from './redeem-link.js'
import { hmacSha256Hex, parseEmailList, type BillingSettings } from '../../src/core/domain/billing.js'
import { SESSION_ABSOLUTE_TTL_MS, SESSION_COOKIE_NAME, SESSION_TTL_MS } from '../../src/core/domain/auth-service.js'
import { createFakeEmailSender, createFakeRateLimiter, fakeConfig } from '../../src/testing/fakes.js'
import type { BlobCache, CalendarProviders, EnginePorts, HostCoordinator, QueuePort } from '../../src/ports.js'

const db = env.DB
const BASE = 'https://punctual.test'
const SECRET = 'whsec_test_daybound_secret'
let clock = Date.now()
const DAY = 86_400_000

const crypto_ = createWebCrypto({
  keys: { 1: 'dGVzdC1lbmNyeXB0aW9uLWtleS0zMi1ieXRlcy0hISE=' },
  currentVersion: 1,
  signingKey: 'dGVzdC1zaWduaW5nLWtleS0zMi1ieXRlcy1sb25nLi4=',
})

// ---------------------------------------------------------------------------
// Three deployments of the same code: billing on, billing configured but
// switched off, and no Stripe at all (today's production).
// ---------------------------------------------------------------------------

const stripe = new FakeStripe(() => clock)
const emails = createFakeEmailSender()
const settings = (enabled: boolean): BillingSettings => ({
  enabled,
  exemptEmails: parseEmailList('free@example.test, Second-Free@Example.test'),
  webhookSecret: SECRET,
  prices: { monthly: 'daybound_person_monthly', yearly: 'daybound_person_yearly' },
  portalConfiguration: 'bpc_test_portal',
  publishableKey: 'pk_test_daybound',
})
const billingOn: BillingPort = { settings: settings(true), store: createD1BillingStore(db), contracts: createD1ContractStore(db), stripe }
const billingSwitchedOff: BillingPort = { settings: settings(false), store: createD1BillingStore(db), contracts: createD1ContractStore(db), stripe }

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
    config: fakeConfig({ baseUrl: BASE, brandName: 'Daybound' }),
  }
}

const onPorts = portsWith(billingOn)
const on = buildRouter(onPorts, createSlotService(onPorts))
const offPorts = portsWith(undefined)
const off = buildRouter(offPorts, createSlotService(offPorts))
const switchedOffPorts = portsWith(billingSwitchedOff)
const switchedOff = buildRouter(switchedOffPorts, createSlotService(switchedOffPorts))

type App = typeof on

async function get(app: App, path: string, cookie?: string): Promise<Response> {
  return app.fetch(new Request(`${BASE}${path}`, cookie ? { headers: { cookie } } : {}))
}
async function post(app: App, path: string, body: Record<string, string>, cookie?: string): Promise<Response> {
  const form = new FormData()
  for (const [k, v] of Object.entries(body)) form.append(k, v)
  return app.fetch(new Request(`${BASE}${path}`, { method: 'POST', body: form, ...(cookie ? { headers: { cookie } } : {}) }))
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

async function signed(body: string, opts: { secret?: string; at?: number } = {}): Promise<string> {
  const t = Math.floor((opts.at ?? clock) / 1000)
  return `t=${t},v1=${await hmacSha256Hex(opts.secret ?? SECRET, `${t}.${body}`)},v0=deadbeef`
}

async function webhook(app: App, event: unknown, header?: string | null): Promise<Response> {
  const body = JSON.stringify(event)
  const sig = header === undefined ? await signed(body) : header
  return app.fetch(
    new Request(`${BASE}/webhooks/stripe`, {
      method: 'POST',
      body,
      headers: { 'content-type': 'application/json', ...(sig ? { 'stripe-signature': sig } : {}) },
    }),
  )
}

let eventSeq = 0
const event = (type: string, object: Record<string, unknown>) => ({ id: `evt_test_${++eventSeq}`, type, data: { object } })

async function row(userId: string) {
  return db.prepare('SELECT * FROM billing_accounts WHERE user_id = ?').bind(userId).first<Record<string, unknown>>()
}
async function setRow(userId: string, sub: StripeSubscription) {
  const item = sub.items.data[0]!
  await db
    .prepare(
      `INSERT OR REPLACE INTO billing_accounts (user_id, stripe_customer_id, stripe_subscription_id, status, period, seats, trial_end, cancel_at_period_end, current_period_end, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
    )
    .bind(userId, sub.customer, sub.id, sub.status, item.price.recurring?.interval === 'year' ? 'yearly' : 'monthly', item.quantity, sub.trial_end ? sub.trial_end * 1000 : null, 0, null, clock)
    .run()
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

const FREE = { id: 'usr_bill_free', email: 'free@example.test', name: 'Free Forever', slug: 'bill-free' }
const FREE2 = { id: 'usr_bill_free2', email: 'second-free@example.test', name: 'Also Free', slug: 'bill-free2' }
const NEWBIE = { id: 'usr_bill_new', email: 'new@example.test', name: 'Nina New', slug: 'bill-new' }
const PAYER = { id: 'usr_bill_payer', email: 'payer@example.test', name: 'Paula Payer', slug: 'bill-payer' }
const MEMBER = { id: 'usr_bill_member', email: 'member@example.test', name: 'Mo Member', slug: 'bill-member' }
const LAPSED = { id: 'usr_bill_lapsed', email: 'lapsed@example.test', name: 'Lars Lapsed', slug: 'bill-lapsed' }
const LATE = { id: 'usr_bill_late', email: 'late@example.test', name: 'Lena Late', slug: 'bill-late' }
const TRIAL = { id: 'usr_bill_trial', email: 'trial@example.test', name: 'Tia Trial', slug: 'bill-trial' }
const TEAM = 'team_bill_paid'
const LAPSED_TEAM = 'team_bill_lapsed'

beforeAll(async () => {
  const user = 'INSERT INTO users (id,email,name,tz,slug,role,created_at) VALUES (?,?,?,?,?,?,?)'
  const et = `INSERT INTO event_types (id,owner_user_id,owner_team_id,scheduling_type,slug,title,duration_minutes,created_at) VALUES (?,?,?,?,?,?,?,?)`
  const member = 'INSERT INTO team_members (team_id,user_id,role,rr_weight) VALUES (?,?,?,?)'
  const team = 'INSERT INTO teams (id,name,slug,created_at) VALUES (?,?,?,?)'
  await db.batch([
    ...[FREE, FREE2, NEWBIE, PAYER, MEMBER, LAPSED, LATE, TRIAL].map((u) => db.prepare(user).bind(u.id, u.email, u.name, 'Europe/Berlin', u.slug, 'member', clock)),
    db.prepare(team).bind(TEAM, 'Paid Crew', 'bill-paid-crew', clock),
    db.prepare(team).bind(LAPSED_TEAM, 'Lapsed Crew', 'bill-lapsed-crew', clock),
    db.prepare(member).bind(TEAM, PAYER.id, 'admin', 1),
    db.prepare(member).bind(TEAM, MEMBER.id, 'member', 1),
    db.prepare(member).bind(TEAM, FREE2.id, 'member', 1),
    db.prepare(member).bind(LAPSED_TEAM, LAPSED.id, 'admin', 1),
    db.prepare(member).bind(LAPSED_TEAM, MEMBER.id, 'member', 1),
    db.prepare(et).bind('et_bill_free', FREE.id, null, 'personal', 'chat', 'Chat', 30, clock),
    db.prepare(et).bind('et_bill_lapsed', LAPSED.id, null, 'personal', 'chat', 'Chat', 30, clock),
    db.prepare(et).bind('et_bill_payer', PAYER.id, null, 'personal', 'chat', 'Chat', 30, clock),
    db.prepare(et).bind('et_bill_team', null, TEAM, 'collective', 'crew', 'Crew call', 30, clock),
    db.prepare(et).bind('et_bill_lapsed_team', null, LAPSED_TEAM, 'collective', 'crew', 'Crew call', 30, clock),
  ])
  await setRow(PAYER.id, stripe.sub('sub_payer', { user: PAYER.id, status: 'trialing', qty: 1, trialEnd: Math.floor((clock + 10 * DAY) / 1000) }))
  await setRow(LAPSED.id, stripe.sub('sub_lapsed', { user: LAPSED.id, status: 'canceled', qty: 1 }))
  await setRow(LATE.id, stripe.sub('sub_late', { user: LATE.id, status: 'past_due', qty: 1, customer: 'cus_late' }))
})

beforeEach(() => {
  clock = Date.now()
})

// ===========================================================================

describe('switched off (the default): the site behaves exactly as before', () => {
  for (const [label, app] of [['no Stripe configured', off], ['Stripe configured, BILLING_ENABLED off', switchedOff]] as const) {
    it(`${label}: trial buttons go to /coming-soon, nobody is gated, no booking page closes`, async () => {
      const home = await (await get(app, '/')).text()
      const trials = home.match(/href="[^"]*"[^>]*>Start 14-day trial/g) ?? []
      expect(trials.length).toBeGreaterThan(0)
      for (const t of trials) expect(t).toContain('href="/coming-soon"')
      expect(home).not.toContain('/signup')

      const signup = await get(app, '/signup?plan=monthly')
      expect(signup.status).toBe(302)
      expect(signup.headers.get('location')).toBe('/coming-soon')

      const newbie = await as(NEWBIE.id)
      expect((await get(app, '/dashboard', newbie.cookie)).status).toBe(200)
      const settingsHtml = await (await get(app, '/dashboard/settings', newbie.cookie)).text()
      expect(settingsHtml).not.toContain('data-billing-tab')
      expect((await get(app, '/dashboard/billing/plan', newbie.cookie)).headers.get('location')).toBe('/dashboard')

      const late = await as(LATE.id)
      expect(await (await get(app, '/dashboard', late.cookie)).text()).not.toContain('data-billing-banner')

      const lapsedPage = await (await get(app, '/bill-lapsed/chat')).text()
      expect(lapsedPage).not.toContain('Not taking bookings right now')
    })
  }

  it('with no Stripe at all, the webhook route does not exist', async () => {
    expect((await webhook(off, event('customer.subscription.updated', { id: 'sub_payer' }))).status).toBe(404)
  })
})

describe('the homepage and /signup with billing on', () => {
  it('trial buttons lead into sign-up, keeping the chosen period', async () => {
    const home = await (await get(on, '/')).text()
    expect(home).toContain('href="/signup?plan=monthly"')
    expect(home).toContain('href="/signup?plan=yearly"')
    expect(home).toContain('href="/signup"')
    expect(home).not.toContain('href="/coming-soon"')
  })

  it('/coming-soon, still in search results, forwards to the prices (pt24)', async () => {
    const res = await get(on, '/coming-soon')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/pricing')
  })

  it('/signup remembers the plan and goes to the plan page (sign-in first when needed)', async () => {
    const res = await get(on, '/signup?plan=yearly')
    expect(res.status).toBe(302)
    // pt25: someone who opens /signup directly starts a visit there, and the note goes on to the form.
    expect(res.headers.get('location')).toBe('/login?trial=1&plan=yearly&fp=%2Fsignup&fs=direct')
    expect(res.headers.get('set-cookie')).toContain('daybound_plan=yearly')
    expect((await get(on, '/dashboard/billing/plan?plan=yearly')).headers.get('location')).toBe('/login')
  })

  it('signed out, the sign-in page speaks of the trial; signed in, onboarding first, then the plan (pt14)', async () => {
    const page = await (await get(on, '/login?trial=1&plan=yearly')).text()
    expect(page).toContain('<h1>Start your 14-day trial</h1>')
    expect(page).toContain('It creates your account, or signs you in if you already have one.')
    expect(page).toContain('First you design your booking page, then you pick a plan. Your first plan starts with 14 days free; nothing is charged before they end.')
    expect(page).not.toContain('<h1>Sign in')
    // A plain /login is unchanged.
    expect(await (await get(on, '/login')).text()).not.toContain('Start your 14-day trial')
    // Not onboarded yet: onboarding first.
    const fresh = await as(NEWBIE.id)
    expect((await get(on, '/login?trial=1&plan=yearly', fresh.cookie)).headers.get('location')).toBe('/dashboard/welcome')
    // Onboarded: straight on to the plan.
    await db.prepare('UPDATE users SET onboarded_at = ? WHERE id = ?').bind(clock, TRIAL.id).run()
    const done = await as(TRIAL.id)
    expect((await get(on, '/login?trial=1&plan=yearly', done.cookie)).headers.get('location')).toBe('/dashboard/billing/plan?plan=yearly')
  })

  it('with sign-ups closed the trial page stays honest', async () => {
    const closedPorts = { ...onPorts, config: { ...onPorts.config, signupPolicy: { mode: 'closed' as const } } }
    const closed = buildRouter(closedPorts, createSlotService(closedPorts))
    const page = await (await get(closed, '/login?trial=1')).text()
    expect(page).toContain('Start your 14-day trial')
    expect(page).toContain('New accounts are by invitation at the moment.')
    expect(page).not.toContain('It creates your account')
  })

})

describe('a new account: design the page, then pick the plan, then in (pt14, Behrad 21.12.2026)', () => {
  const profile = { name: 'Nora Newcomer', job_title: 'Founder', company: 'Nora Studio', company_url: '', profile_description: '', accent: '#e4572e', preset: 'dune', tint: '#e4572e' }

  /** "Start 14-day trial" (yearly) to a signed-in browser: the session and plan cookies together. */
  async function signUp(address: string): Promise<{ browser: string; csrf: string; userId: string }> {
    const signup = await get(on, '/signup?plan=yearly')
    const planCookie = (signup.headers.get('set-cookie') ?? '').split(';')[0]!
    expect(planCookie).toBe('daybound_plan=yearly')
    expect(signup.headers.get('location')).toBe('/login?trial=1&plan=yearly&fp=%2Fsignup&fs=direct')
    expect(await (await post(on, '/login', { email: address, tz: 'Europe/Berlin' }, planCookie)).text()).toContain('Check your inbox')
    const mail = emails.sent.filter((m) => m.to === address).at(-1)!
    const token = decodeURIComponent(/\/auth\/callback\?token=([^"\s<&]+)/.exec(mail.text ?? mail.html)![1]!)
    const signedIn = await redeemLink(on, BASE, token)
    // A new account goes to onboarding first.
    expect(signedIn.headers.get('location')).toBe('/dashboard/welcome')
    const session = (signedIn.headers.getSetCookie?.() ?? [signedIn.headers.get('set-cookie') ?? ''])
      .map((c) => c.split(';')[0]!)
      .find((c) => c.startsWith(SESSION_COOKIE_NAME))!
    const browser = `${session}; ${planCookie}`
    const welcome = await get(on, '/dashboard/welcome', browser)
    expect(welcome.status).toBe(200)
    const html = await welcome.text()
    const csrf = /name="csrf" value="([^"]+)"/.exec(html)![1]!
    const userId = (await db.prepare('SELECT id FROM users WHERE email = ?').bind(address).first<{ id: string }>())!.id
    return { browser, csrf, userId }
  }

  const planPreselected = (html: string) => html.includes('<section class="pu-card" data-preferred aria-labelledby="plan-yearly">')

  it('full path: onboarding (all of it, previews included), then the plan with the homepage choice, then Checkout, then the dashboard', async () => {
    const { browser, csrf, userId } = await signUp('nora@example.test')
    // Every onboarding step works before there is a plan.
    expect((await get(on, '/dashboard/welcome/preview', browser)).status).toBe(200)
    expect((await get(on, '/dashboard/welcome/backdrops.css', browser)).status).toBe(200)
    // Before finishing, the rest of the dashboard still waits for the plan.
    expect((await get(on, '/dashboard', browser)).headers.get('location')).toBe('/dashboard/billing/plan')
    // Finish onboarding: the success page is replaced by the plan page.
    const finished = await post(on, '/dashboard/welcome', { csrf, ...profile, how: 'link' }, browser)
    expect(finished.status).toBe(303)
    const next = await get(on, finished.headers.get('location')!, browser)
    expect(next.headers.get('location')).toBe('/dashboard/billing/plan')
    // Onboarding is closed now; the plan page shows the trial promise and the homepage's plan.
    expect((await get(on, '/dashboard/welcome', browser)).headers.get('location')).toBe('/dashboard/billing/plan')
    const plan = await (await get(on, '/dashboard/billing/plan', browser)).text()
    expect(planPreselected(plan)).toBe(true)
    expect(plan).toContain('Start 14-day free trial')
    expect(plan).toContain('<strong>14 days free.</strong> You can cancel at any time')
    expect(plan).toContain('Cancel during the 14 free days and nothing is charged.')
    // Checkout, back from Stripe: into the dashboard overview.
    stripe.sub('sub_nora', { user: userId, status: 'trialing', qty: 1, interval: 'year', trialEnd: Math.floor((clock + 14 * DAY) / 1000) })
    stripe.sessions.set('cs_test_nora', { id: 'cs_test_nora', url: null, client_reference_id: userId, customer: 'cus_sub_nora', subscription: 'sub_nora', status: 'complete', mode: 'subscription' })
    const back = await get(on, '/dashboard/billing/done?session_id=cs_test_nora', browser)
    expect(back.headers.get('location')).toBe('/dashboard?started=1')
    const overview = await get(on, '/dashboard?started=1', browser)
    expect(overview.status).toBe(200)
    const html = await overview.text()
    expect(html).toContain('Thank you — your plan is set up.')
    expect(html).toContain('data-billing-started')
    const setup = html.indexOf('<section class="db-box db-setup"')
    expect(setup).toBeGreaterThan(html.indexOf('data-billing-started'))
    expect(html.slice(setup, html.indexOf('</section>', setup))).toContain('href="/dashboard/personalise#look"')
    expect(html.match(/Continue personalising/g)).toHaveLength(1)
  })

  it('"Skip for now" lands on the plan page, not past it, with the plan still chosen', async () => {
    const { browser, csrf } = await signUp('sam-skip@example.test')
    const skipped = await post(on, '/dashboard/welcome/skip', { csrf }, browser)
    expect(skipped.headers.get('location')).toBe('/dashboard')
    expect((await get(on, '/dashboard', browser)).headers.get('location')).toBe('/dashboard/billing/plan')
    expect(planPreselected(await (await get(on, '/dashboard/billing/plan', browser)).text())).toBe(true)
  })

  it('an account that had a plan before: no free-days promise on the plan page', async () => {
    const who = await as(LAPSED.id)
    const plan = await (await get(on, '/dashboard/billing/plan', who.cookie)).text()
    expect(plan).toContain('Continue to payment')
    expect(plan).not.toContain('days free')
    expect(plan).not.toContain('free trial')
    expect(plan).not.toContain('data-trial-promise')
  })

  it('an exempt account (free forever) gets onboarding as built, and never the plan page', async () => {
    await db.prepare('UPDATE users SET onboarded_at = NULL WHERE id = ?').bind(FREE.id).run()
    const who = await as(FREE.id)
    expect((await get(on, '/dashboard/welcome', who.cookie)).status).toBe(200)
    const skipped = await post(on, '/dashboard/welcome/skip', { csrf: who.csrf }, who.cookie)
    expect(skipped.headers.get('location')).toBe('/dashboard')
    expect((await get(on, '/dashboard', who.cookie)).status).toBe(200)
    expect((await get(on, '/dashboard/welcome/done', who.cookie)).status).toBe(200)
  })

  it('billing off (production today): onboarding as built, success page included, no plan page', async () => {
    const who = await as(NEWBIE.id)
    await db.prepare('UPDATE users SET onboarded_at = NULL WHERE id = ?').bind(NEWBIE.id).run()
    for (const app of [off, switchedOff]) {
      expect((await get(app, '/dashboard/welcome', who.cookie)).status).toBe(200)
      expect((await get(app, '/dashboard/welcome/done', who.cookie)).status).toBe(200)
      expect((await get(app, '/dashboard', who.cookie)).status).toBe(200)
      expect((await get(app, '/dashboard/billing/plan', who.cookie)).headers.get('location')).toBe('/dashboard')
    }
  })
})

describe('Stripe-Signature', () => {
  const body = () => event('customer.subscription.updated', { id: 'sub_payer', status: 'trialing' })

  it('rejects an unsigned request', async () => {
    const res = await webhook(on, body(), null)
    expect(res.status).toBe(400)
  })

  it('rejects a request signed with another secret (forged)', async () => {
    const e = body()
    const res = await webhook(on, e, await signed(JSON.stringify(e), { secret: 'whsec_attacker' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ reason: 'mismatch' })
  })

  it('rejects a correctly signed request older than 5 minutes (stale / replayed)', async () => {
    const e = body()
    const res = await webhook(on, e, await signed(JSON.stringify(e), { at: clock - 301_000 }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ reason: 'stale' })
  })

  it('rejects a body changed after signing', async () => {
    const e = body()
    const header = await signed(JSON.stringify(e))
    const tampered = { ...e, data: { object: { id: 'sub_late' } } }
    expect((await webhook(on, tampered, header)).status).toBe(400)
  })

  it('accepts a valid signature within the tolerance', async () => {
    const e = body()
    const res = await webhook(on, e, await signed(JSON.stringify(e), { at: clock - 240_000 }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ received: true })
  })
})

describe('webhook events: re-read from Stripe, processed once', () => {
  it('checkout.session.completed stores the new subscription against the account', async () => {
    const trialEnd = Math.floor((clock + 14 * DAY) / 1000)
    stripe.sub('sub_new', { user: NEWBIE.id, status: 'trialing', qty: 3, trialEnd, customer: 'cus_new' })
    const res = await webhook(on, event('checkout.session.completed', { id: 'cs_x', mode: 'subscription', subscription: 'sub_new', client_reference_id: NEWBIE.id }))
    expect(res.status).toBe(200)
    const r = await row(NEWBIE.id)
    expect(r).toMatchObject({ stripe_subscription_id: 'sub_new', stripe_customer_id: 'cus_new', status: 'trialing', period: 'monthly', seats: 3, trial_end: trialEnd * 1000 })
  })

  it('customer.subscription.updated trusts Stripe, not the event body', async () => {
    stripe.sub('sub_t', { user: TRIAL.id, status: 'past_due', qty: 1 })
    await webhook(on, event('customer.subscription.updated', { id: 'sub_t', status: 'active' }))
    expect((await row(TRIAL.id))?.['status']).toBe('past_due')
  })

  it('customer.subscription.created and .deleted are recorded', async () => {
    stripe.sub('sub_t', { user: TRIAL.id, status: 'active', qty: 2, interval: 'year' })
    await webhook(on, event('customer.subscription.created', { id: 'sub_t' }))
    expect(await row(TRIAL.id)).toMatchObject({ status: 'active', period: 'yearly', seats: 2 })
    stripe.subs.get('sub_t')!.status = 'canceled'
    await webhook(on, event('customer.subscription.deleted', { id: 'sub_t' }))
    expect((await row(TRIAL.id))?.['status']).toBe('canceled')
  })

  it('invoice.payment_failed (current shape) and invoice.paid (older shape) re-read the subscription', async () => {
    stripe.sub('sub_t', { user: TRIAL.id, status: 'past_due' })
    await webhook(on, event('invoice.payment_failed', { id: 'in_1', parent: { subscription_details: { subscription: 'sub_t' } } }))
    expect((await row(TRIAL.id))?.['status']).toBe('past_due')
    stripe.subs.get('sub_t')!.status = 'active'
    await webhook(on, event('invoice.paid', { id: 'in_2', subscription: 'sub_t' }))
    expect((await row(TRIAL.id))?.['status']).toBe('active')
  })

  it('a late event about an old, cancelled subscription does not overwrite the working one', async () => {
    stripe.sub('sub_old', { user: TRIAL.id, status: 'canceled' })
    await webhook(on, event('customer.subscription.deleted', { id: 'sub_old' }))
    expect(await row(TRIAL.id)).toMatchObject({ stripe_subscription_id: 'sub_t', status: 'active' })
  })

  it('the same event id is processed once', async () => {
    const e = event('customer.subscription.updated', { id: 'sub_payer' })
    const before = stripe.count('getSubscription')
    expect(await (await webhook(on, e)).json()).toEqual({ received: true })
    const afterFirst = stripe.count('getSubscription')
    expect(afterFirst).toBe(before + 1) // the sync (the outside-end alert decides from the event itself)
    expect(await (await webhook(on, e)).json()).toEqual({ received: true, duplicate: true })
    expect(stripe.count('getSubscription')).toBe(afterFirst)
  })

  it('a failure answers 500 and releases the event, so Stripe\'s retry is processed', async () => {
    const e = event('customer.subscription.updated', { id: 'sub_payer' })
    stripe.failNextGet = true
    expect((await webhook(on, e)).status).toBe(500)
    expect(await (await webhook(on, e)).json()).toEqual({ received: true })
  })

  it('events Daybound does not handle are acknowledged and ignored', async () => {
    expect(await (await webhook(on, event('customer.created', { id: 'cus_1' }))).json()).toEqual({ received: true, ignored: true })
  })
})

describe('the trial reminder (customer.subscription.trial_will_end)', () => {
  it('emails the account when the subscription is still trialing and not set to cancel', async () => {
    const trialEnd = Math.floor((clock + 3 * DAY) / 1000)
    stripe.sub('sub_payer', { user: PAYER.id, status: 'trialing', qty: 2, trialEnd })
    const sent = emails.sent.length
    await webhook(on, event('customer.subscription.trial_will_end', { id: 'sub_payer' }))
    expect(emails.sent.length).toBe(sent + 1)
    const mail = emails.sent.at(-1)!
    expect(mail.to).toBe(PAYER.email)
    expect(mail.text).toContain('free trial ends on')
    expect(mail.text).toContain('€8.00 a month')
    expect(mail.text).toContain('2 people, VAT included')
    expect(mail.text).toContain(`${BASE}/dashboard/settings/billing`)
  })

  it('is skipped when the customer already set the subscription to cancel', async () => {
    stripe.sub('sub_payer', { user: PAYER.id, status: 'trialing', qty: 1, trialEnd: Math.floor((clock + 3 * DAY) / 1000), cancelAtPeriodEnd: true })
    const sent = emails.sent.length
    await webhook(on, event('customer.subscription.trial_will_end', { id: 'sub_payer', status: 'trialing', cancel_at_period_end: false }))
    expect(emails.sent.length).toBe(sent)
  })

  it('is skipped when the subscription is no longer trialing (cancelled)', async () => {
    stripe.sub('sub_payer', { user: PAYER.id, status: 'canceled', qty: 1 })
    const sent = emails.sent.length
    await webhook(on, event('customer.subscription.trial_will_end', { id: 'sub_payer', status: 'trialing' }))
    expect(emails.sent.length).toBe(sent)
    // back to a working trial for the tests below
    await setRow(PAYER.id, stripe.sub('sub_payer', { user: PAYER.id, status: 'trialing', qty: 1, trialEnd: Math.floor((clock + 10 * DAY) / 1000) }))
  })
})

describe('the plan gate', () => {
  it('an account with no plan is sent to choose one; Settings and the plan page stay open', async () => {
    await db.prepare('INSERT INTO users (id,email,name,tz,slug,role,created_at) VALUES (?,?,?,?,?,?,?)').bind('usr_bill_gated', 'gated@example.test', 'Gus Gated', 'UTC', 'bill-gated', 'member', clock).run()
    const who = await as('usr_bill_gated')
    const res = await get(on, '/dashboard', who.cookie)
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/dashboard/billing/plan')
    expect((await get(on, '/dashboard/bookings', who.cookie)).headers.get('location')).toBe('/dashboard/billing/plan')
    expect((await post(on, '/dashboard/event-types', { csrf: who.csrf, title: 'x' }, who.cookie)).status).toBe(303)
    expect((await get(on, '/dashboard/settings', who.cookie)).status).toBe(200)
    const plan = await (await get(on, '/dashboard/billing/plan?plan=yearly', who.cookie)).text()
    expect(plan).toContain('Start 14-day free trial')
    expect(plan).toContain('€4</strong> per person a month')
    expect(plan).toContain('€36</strong> per person a year')
    expect(plan).toMatch(/aria-labelledby="plan-yearly" data-preferred|data-preferred aria-labelledby="plan-yearly"/)
  })

  it('Checkout needs the CSRF token, then starts the order with the trial and people and opens Daybound\'s own payment page', async () => {
    const who = await as('usr_bill_gated')
    expect((await post(on, '/dashboard/billing/checkout', { period: 'monthly', people: '3' }, who.cookie)).status).toBe(403)
    const res = await post(on, '/dashboard/billing/checkout', { csrf: who.csrf, period: 'yearly', people: '3' }, who.cookie)
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toMatch(/^\/dashboard\/billing\/pay\?session=cs_test_\d+$/)
    expect(stripe.last('getPrice')).toBe('daybound_person_yearly')
    expect(stripe.last('createCheckoutSession')).toMatchObject({
      priceId: 'price_yearly',
      quantity: 3,
      userId: 'usr_bill_gated',
      email: 'gated@example.test',
      customerId: null,
      trialDays: 14,
      returnUrl: `${BASE}/dashboard/billing/done?session_id={CHECKOUT_SESSION_ID}`,
    })
  })

  it('back from Checkout, the subscription is read and the account is let in', async () => {
    const who = await as('usr_bill_gated')
    stripe.sub('sub_gated', { user: 'usr_bill_gated', status: 'trialing', qty: 3, interval: 'year', trialEnd: Math.floor((clock + 14 * DAY) / 1000) })
    stripe.sessions.set('cs_test_done', { id: 'cs_test_done', url: null, client_reference_id: 'usr_bill_gated', customer: 'cus_sub_gated', subscription: 'sub_gated', status: 'complete', mode: 'subscription' })
    const res = await get(on, '/dashboard/billing/done?session_id=cs_test_done', who.cookie)
    expect(res.headers.get('location')).toBe('/dashboard?started=1')
    expect((await get(on, '/dashboard', who.cookie)).status).toBe(200)
    expect(await (await get(on, '/dashboard?started=1', who.cookie)).text()).toContain('Thank you — your plan is set up.')
    const billing = await (await get(on, '/dashboard/settings/billing?started=1', who.cookie)).text()
    expect(billing).toContain('Thank you — your plan is set up.')
    expect(billing).toContain('Yearly')
    expect(billing).toContain('3 people')
    expect(billing).toContain('Free trial')
    expect(billing).toContain('Trial ends')
    expect(billing).toContain('Manage billing')
  })

  it('someone else\'s Checkout Session is not recorded against this account', async () => {
    const who = await as(NEWBIE.id)
    stripe.sessions.set('cs_test_other', { id: 'cs_test_other', url: null, client_reference_id: 'usr_someone_else', customer: 'cus_x', subscription: 'sub_payer', status: 'complete', mode: 'subscription' })
    const before = stripe.count('getSubscription')
    await get(on, '/dashboard/billing/done?session_id=cs_test_other', who.cookie)
    expect(stripe.count('getSubscription')).toBe(before)
  })

  it('a returning customer whose plan ended gets no second trial and keeps their Stripe customer', async () => {
    const who = await as(LAPSED.id)
    expect((await get(on, '/dashboard', who.cookie)).headers.get('location')).toBe('/dashboard/billing/plan')
    const plan = await (await get(on, '/dashboard/billing/plan', who.cookie)).text()
    expect(plan).toContain('Your plan has ended')
    expect(plan).toContain('Continue to payment')
    await post(on, '/dashboard/billing/checkout', { csrf: who.csrf, period: 'monthly', people: '1' }, who.cookie)
    expect(stripe.last('createCheckoutSession')).toMatchObject({ trialDays: 0, customerId: 'cus_sub_lapsed' })
  })
})

describe('exempt and covered accounts', () => {
  it('an address on BILLING_EXEMPT_EMAILS is never gated and is told it is free', async () => {
    const who = await as(FREE.id)
    expect((await get(on, '/dashboard', who.cookie)).status).toBe(200)
    expect((await get(on, '/dashboard/billing/plan', who.cookie)).headers.get('location')).toBe('/dashboard/settings/billing')
    expect(await (await get(on, '/dashboard/settings/billing', who.cookie)).text()).toContain('free forever')
    expect(await (await get(on, '/bill-free/chat')).text()).not.toContain('Not taking bookings right now')
  })

  it('a member of a team managed by a paying admin is covered', async () => {
    const who = await as(MEMBER.id)
    expect((await get(on, '/dashboard', who.cookie)).status).toBe(200)
    const page = await (await get(on, '/dashboard/settings/billing', who.cookie)).text()
    expect(page).toContain('covered by Paula Payer')
    expect(page).toContain('Paid Crew')
  })
})

describe('when Stripe has cancelled: the public booking page closes, calmly', () => {
  it('a personal page shows the message instead of the form, and refuses a booking', async () => {
    const page = await (await get(on, '/bill-lapsed/chat')).text()
    expect(page).toContain('Not taking bookings right now')
    expect(page).toContain('Lars Lapsed is not taking bookings through this page')
    expect(page).not.toContain('€')
    const confirm = await (await get(on, `/bill-lapsed/chat/confirm?start=${clock + DAY}`)).text()
    expect(confirm).toContain('Not taking bookings right now')
    const commit = await post(on, '/bill-lapsed/chat/confirm', { start: String(clock + DAY), name: 'G', email: 'g@example.test' })
    expect(await commit.text()).toContain('Not taking bookings right now')
  })

  it('a team page follows its managers: open with a paying admin, closed with only a lapsed one', async () => {
    expect(await (await get(on, '/bill-paid-crew/crew')).text()).not.toContain('Not taking bookings right now')
    expect(await (await get(on, '/bill-lapsed-crew/crew')).text()).toContain('Not taking bookings right now')
  })

  it('a paying host\'s page stays open', async () => {
    expect(await (await get(on, '/bill-payer/chat')).text()).not.toContain('Not taking bookings right now')
  })
})

describe('the past-due banner and the Customer Portal', () => {
  it('a past-due account keeps working, with a banner on every dashboard page', async () => {
    const who = await as(LATE.id)
    for (const path of ['/dashboard', '/dashboard/availability', '/dashboard/settings']) {
      const res = await get(on, path, who.cookie)
      expect(res.status).toBe(200)
      const html = await res.text()
      expect(html).toContain('data-billing-banner')
      expect(html).toContain('Update your card')
      expect(html).toContain('action="/dashboard/billing/portal"')
    }
    expect(await (await get(on, '/bill-late/chat')).text()).not.toContain('Not taking bookings right now')
  })

  it('a trialing account sees no banner', async () => {
    const who = await as(PAYER.id)
    expect(await (await get(on, '/dashboard', who.cookie)).text()).not.toContain('data-billing-banner')
  })

  it('the banner button opens the portal straight on "update your card"; Manage billing opens it plain', async () => {
    const who = await as(LATE.id)
    expect((await post(on, '/dashboard/billing/portal', { flow: 'card' }, who.cookie)).status).toBe(403)
    const res = await post(on, '/dashboard/billing/portal', { csrf: who.csrf, flow: 'card' }, who.cookie)
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('https://billing.stripe.test/p/session/cus_late')
    expect(stripe.last('createPortalSession')).toEqual({
      customerId: 'cus_late',
      returnUrl: `${BASE}/dashboard/settings/billing`,
      configuration: 'bpc_test_portal',
      flow: 'payment_method_update',
    })
    await post(on, '/dashboard/billing/portal', { csrf: who.csrf }, who.cookie)
    expect(stripe.last('createPortalSession')).not.toHaveProperty('flow')
  })

  it('Settings gains a Billing tab when billing is on', async () => {
    const who = await as(PAYER.id)
    const html = await (await get(on, '/dashboard/settings', who.cookie)).text()
    expect(html).toMatch(/<nav class="db-tabs" aria-label="Settings sections">[\s\S]*data-billing-tab[\s\S]*<\/nav>/)
  })
})

describe('the seat job (cron)', () => {
  it('counts the subscriber plus the people in the teams they manage, never exempt people', async () => {
    await setRow(PAYER.id, stripe.sub('sub_payer', { user: PAYER.id, status: 'trialing', qty: 1, trialEnd: Math.floor((clock + 10 * DAY) / 1000) }))
    await reconcileBilling(onPorts, billingOn, clock)
    // PAYER + MEMBER; FREE2 is in the team but exempt.
    expect(stripe.last('setQuantity')).toEqual({ subscriptionId: 'sub_payer', itemId: 'si_sub_payer', quantity: 2 })
    expect((await row(PAYER.id))?.['seats']).toBe(2)
  })

  it('does nothing when the count already matches', async () => {
    const before = stripe.count('setQuantity')
    await reconcileBilling(onPorts, billingOn, clock)
    expect(stripe.count('setQuantity')).toBe(before)
  })

  it('follows a member leaving: back to one person, and the member is no longer covered', async () => {
    await db.prepare('DELETE FROM team_members WHERE team_id = ? AND user_id = ?').bind(TEAM, MEMBER.id).run()
    await reconcileBilling(onPorts, billingOn, clock)
    expect(stripe.last('setQuantity')).toMatchObject({ subscriptionId: 'sub_payer', quantity: 1 })
    const who = await as(MEMBER.id)
    expect((await get(on, '/dashboard', who.cookie)).headers.get('location')).toBe('/dashboard/billing/plan')
  })

  it('cancels the subscription of a deleted account so nobody is charged for it', async () => {
    await setRow('usr_bill_deleted', stripe.sub('sub_deleted', { user: 'usr_bill_deleted', status: 'active', qty: 1 }))
    await reconcileBilling(onPorts, billingOn, clock)
    expect(stripe.last('cancelSubscription')).toBe('sub_deleted')
    expect((await row('usr_bill_deleted'))?.['status']).toBe('canceled')
  })
})

describe('the API and the AI assistant connection (MCP) are behind the paywall too (Behrad, 17.12.2026)', () => {
  // Own people, so earlier tests that change plans cannot leak in.
  const NOPLAN = { id: 'usr_pw_none', email: 'pw-none@example.test', name: 'No Plan', slug: 'pw-none' }
  const PAYS = { id: 'usr_pw_pays', email: 'pw-pays@example.test', name: 'Pays', slug: 'pw-pays' }
  const OWES = { id: 'usr_pw_owes', email: 'pw-owes@example.test', name: 'Owes', slug: 'pw-owes' }
  const COVERED = { id: 'usr_pw_covered', email: 'pw-covered@example.test', name: 'Covered', slug: 'pw-covered' }
  const ENDED = { id: 'usr_pw_ended', email: 'pw-ended@example.test', name: 'Ended', slug: 'pw-ended' }
  beforeAll(async () => {
    const user = 'INSERT INTO users (id,email,name,tz,slug,role,created_at) VALUES (?,?,?,?,?,?,?)'
    await db.batch([
      ...[NOPLAN, PAYS, OWES, COVERED, ENDED].map((u) => db.prepare(user).bind(u.id, u.email, u.name, 'Europe/Berlin', u.slug, 'member', clock)),
      db.prepare('INSERT INTO teams (id,name,slug,created_at) VALUES (?,?,?,?)').bind('team_pw', 'Paywall Crew', 'pw-crew', clock),
      db.prepare('INSERT INTO team_members (team_id,user_id,role,rr_weight) VALUES (?,?,?,?)').bind('team_pw', PAYS.id, 'admin', 1),
      db.prepare('INSERT INTO team_members (team_id,user_id,role,rr_weight) VALUES (?,?,?,?)').bind('team_pw', COVERED.id, 'member', 1),
    ])
    await setRow(PAYS.id, stripe.sub('sub_pw_pays', { user: PAYS.id, status: 'active', qty: 2 }))
    await setRow(OWES.id, stripe.sub('sub_pw_owes', { user: OWES.id, status: 'past_due', qty: 1 }))
    await setRow(ENDED.id, stripe.sub('sub_pw_ended', { user: ENDED.id, status: 'canceled', qty: 1 }))
  })
  async function keyFor(userId: string): Promise<string> {
    const { raw } = await createApiKey(
      { repos: onPorts.repositories({ consistency: 'bookmark' }), crypto: crypto_ },
      { userId, name: 'paywall test', scopes: ['*'], now: clock },
    )
    return raw
  }
  const apiGet = (app: App, key: string) =>
    app.fetch(new Request(`${BASE}/api/v1/event-types`, { headers: { authorization: `Bearer ${key}` } }))
  const mcpCall = (app: App, key: string) =>
    app.fetch(
      new Request(`${BASE}/mcp`, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_event_types', arguments: {} } }),
      }),
    )

  it('an account whose plan was cancelled gets 402 from the API and a readable refusal from every MCP tool', async () => {
    const key = await keyFor(ENDED.id)
    const api = await apiGet(on, key)
    expect(api.status).toBe(402)
    expect(await api.text()).toContain('/dashboard/billing')
    const mcp = (await (await mcpCall(on, key)).json()) as { result?: { isError?: boolean; content?: Array<{ text: string }> } }
    expect(mcp.result?.isError).toBe(true)
    expect(mcp.result?.content?.[0]?.text).toContain('no active plan')
  })

  it('an account that never started a plan is refused the same way', async () => {
    const key = await keyFor(NOPLAN.id)
    expect((await apiGet(on, key)).status).toBe(402)
  })

  it('paying, past-due, covered and free-forever accounts keep both connections', async () => {
    for (const who of [PAYS, OWES, COVERED, FREE]) {
      const key = await keyFor(who.id)
      expect((await apiGet(on, key)).status, who.email).toBe(200)
      const mcp = (await (await mcpCall(on, key)).json()) as { result?: { isError?: boolean } }
      expect(mcp.result?.isError ?? false, who.email).toBe(false)
    }
  })

  it('polls too: a lapsed host\'s poll page is closed for voting, a paying host\'s stays open; the host\'s poll dashboard is gated', async () => {
    const et = `INSERT INTO event_types (id,owner_user_id,owner_team_id,scheduling_type,slug,title,duration_minutes,created_at) VALUES (?,?,?,?,?,?,?,?)`
    const poll = 'INSERT INTO polls (id,host_user_id,event_type_id,title,options_json,created_at) VALUES (?,?,?,?,?,?)'
    await db.batch([
      db.prepare(et).bind('et_pw_ended', ENDED.id, null, 'personal', 'chat', 'Chat', 30, clock),
      db.prepare(et).bind('et_pw_pays', PAYS.id, null, 'personal', 'chat', 'Chat', 30, clock),
      db.prepare(poll).bind('poll_pw_ended', ENDED.id, 'et_pw_ended', 'Kick-off', JSON.stringify([clock + 10 * DAY]), clock),
      db.prepare(poll).bind('poll_pw_pays', PAYS.id, 'et_pw_pays', 'Kick-off', JSON.stringify([clock + 10 * DAY]), clock),
    ])
    const closed = await (await get(on, '/p/poll_pw_ended')).text()
    expect(closed).toContain('Not taking bookings right now')
    const vote = await post(on, '/p/poll_pw_ended', { name: 'G', email: 'g@example.test' })
    expect(await vote.text()).toContain('Not taking bookings right now')
    expect(await (await get(on, '/p/poll_pw_pays')).text()).not.toContain('Not taking bookings right now')
    expect(await (await get(switchedOff, '/p/poll_pw_ended')).text()).not.toContain('Not taking bookings right now')
    const host = await as(ENDED.id)
    const dash = await get(on, '/dashboard/polls', host.cookie)
    expect(dash.status).toBe(302)
    expect(dash.headers.get('location') ?? '').toContain('/dashboard/billing')
  })

  it('with billing switched off or absent, nobody is refused', async () => {
    const key = await keyFor(ENDED.id)
    expect((await apiGet(switchedOff, key)).status).toBe(200)
    expect((await apiGet(off, key)).status).toBe(200)
  })
})

// ===========================================================================
// Who may be booked (pt9, Behrad's rule): exempt, paying, or covered by a
// PAYING manager. Being exempt covers only that person, never teammates.
// ===========================================================================

describe('who may be booked: exempt covers only the person, a paying manager covers the team', () => {
  const UNPAID = { id: 'usr_h3_unpaid', email: 'h3-unpaid@example.test', name: 'Uma Unpaid', slug: 'h3-unpaid' }
  const BOSS = { id: 'usr_h3_boss', email: 'h3-boss@example.test', name: 'Bo Boss', slug: 'h3-boss' }
  const STAFF = { id: 'usr_h3_staff', email: 'h3-staff@example.test', name: 'Sam Staff', slug: 'h3-staff' }
  beforeAll(async () => {
    const user = 'INSERT INTO users (id,email,name,tz,slug,role,created_at) VALUES (?,?,?,?,?,?,?)'
    const team = 'INSERT INTO teams (id,name,slug,created_at) VALUES (?,?,?,?)'
    const member = 'INSERT INTO team_members (team_id,user_id,role,rr_weight) VALUES (?,?,?,?)'
    const et = `INSERT INTO event_types (id,owner_user_id,owner_team_id,scheduling_type,slug,title,duration_minutes,created_at) VALUES (?,?,?,?,?,?,?,?)`
    const host = 'INSERT INTO event_type_hosts (event_type_id,user_id,required,position) VALUES (?,?,?,?)'
    await db.batch([
      ...[UNPAID, BOSS, STAFF].map((u) => db.prepare(user).bind(u.id, u.email, u.name, 'Europe/Berlin', u.slug, 'member', clock)),
      // An exempt admin (FREE) with an unpaid teammate.
      db.prepare(team).bind('team_h3_mixed', 'Mixed Crew', 'h3-mixed', clock),
      db.prepare(member).bind('team_h3_mixed', FREE.id, 'admin', 1),
      db.prepare(member).bind('team_h3_mixed', UNPAID.id, 'member', 1),
      db.prepare(et).bind('et_h3_all', null, 'team_h3_mixed', 'collective', 'all', 'All hands', 30, clock),
      db.prepare(et).bind('et_h3_rr', null, 'team_h3_mixed', 'round_robin', 'rr', 'Anyone', 30, clock),
      db.prepare(et).bind('et_h3_opt', null, 'team_h3_mixed', 'collective', 'opt', 'Optional guest', 30, clock),
      db.prepare(host).bind('et_h3_opt', FREE.id, 1, 0),
      db.prepare(host).bind('et_h3_opt', UNPAID.id, 0, 1),
      // Only exempt people (Behrad + Jarek's case).
      db.prepare(team).bind('team_h3_duo', 'Duo', 'h3-duo', clock),
      db.prepare(member).bind('team_h3_duo', FREE.id, 'owner', 1),
      db.prepare(member).bind('team_h3_duo', FREE2.id, 'member', 1),
      db.prepare(et).bind('et_h3_duo', null, 'team_h3_duo', 'collective', 'duo', 'Duo call', 30, clock),
      // A paying admin covers the teammate.
      db.prepare(team).bind('team_h3_paid', 'Paid Shop', 'h3-paid', clock),
      db.prepare(member).bind('team_h3_paid', BOSS.id, 'admin', 1),
      db.prepare(member).bind('team_h3_paid', STAFF.id, 'member', 1),
      db.prepare(et).bind('et_h3_paid', null, 'team_h3_paid', 'collective', 'shop', 'Shop call', 30, clock),
    ])
    await setRow(BOSS.id, stripe.sub('sub_h3_boss', { user: BOSS.id, status: 'active', qty: 2 }))
  })
  const repos = () => onPorts.repositories({ consistency: 'bookmark' })
  const etOf = async (id: string) => (await repos().eventTypes.byId(id))!
  const userOf = async (id: string) => (await repos().users.byId(id))!
  const ids = (users: Array<{ id: string } | { user: { id: string } }>) => users.map((u) => ('user' in u ? u.user.id : u.id))
  const closedText = 'Not taking bookings right now'

  it('the rule per person: exempt yes, unpaid teammate of an exempt admin no, teammate of a paying admin yes', async () => {
    const gate = hostGate(billingOn)!
    expect(await gate(await userOf(FREE.id))).toBe(true)
    expect(await gate(await userOf(UNPAID.id))).toBe(false)
    expect(await gate(await userOf(STAFF.id))).toBe(true)
    expect(hostGate(undefined)).toBeUndefined()
  })

  it('round robin uses only people who may be booked; a collective event needing an unpaid host is closed; an unpaid OPTIONAL host is left out', async () => {
    const gate = hostGate(billingOn)!
    const free = await userOf(FREE.id)
    expect(ids(await resolveHosts(repos(), await etOf('et_h3_rr'), free, gate))).toEqual([FREE.id])
    expect(await resolveHosts(repos(), await etOf('et_h3_all'), free, gate)).toEqual([])
    expect(ids(await resolveHosts(repos(), await etOf('et_h3_opt'), free, gate))).toEqual([FREE.id])
    // Without the gate (billing off) everyone stays.
    expect(ids(await resolveHosts(repos(), await etOf('et_h3_all'), free)).sort()).toEqual([FREE.id, UNPAID.id].sort())
  })

  it('public pages: closed for the collective event with an unpaid host (page, confirm and booking), open for round robin, the exempt-only team and the paying team', async () => {
    expect(await (await get(on, '/h3-mixed/all')).text()).toContain(closedText)
    expect(await (await get(on, `/h3-mixed/all/confirm?start=${clock + DAY}`)).text()).toContain(closedText)
    expect(await (await post(on, '/h3-mixed/all/confirm', { start: String(clock + DAY), name: 'G', email: 'g@example.test' })).text()).toContain(closedText)
    expect(await (await get(on, '/h3-mixed/rr')).text()).not.toContain(closedText)
    expect(await (await get(on, '/h3-mixed/opt')).text()).not.toContain(closedText)
    expect(await (await get(on, '/h3-duo/duo')).text()).not.toContain(closedText)
    expect(await (await get(on, '/h3-paid/shop')).text()).not.toContain(closedText)
    // Billing off: the site as before.
    expect(await (await get(switchedOff, '/h3-mixed/all')).text()).not.toContain(closedText)
  })

  it('the API and MCP apply the same rule', async () => {
    const { raw } = await createApiKey(
      { repos: repos(), crypto: crypto_ },
      { userId: FREE.id, name: 'host rule test', scopes: ['*'], now: clock },
    )
    const auth = { authorization: `Bearer ${raw}` }
    const closed = await on.fetch(new Request(`${BASE}/api/v1/slots?eventTypeId=et_h3_all`, { headers: auth }))
    expect(closed.status).toBe(409)
    expect(await closed.text()).toContain('takes no bookings')
    expect((await on.fetch(new Request(`${BASE}/api/v1/slots?eventTypeId=et_h3_rr`, { headers: auth }))).status).toBe(200)
    const mcp = await on.fetch(
      new Request(`${BASE}/mcp`, {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_available_slots', arguments: { eventTypeId: 'et_h3_all' } } }),
      }),
    )
    const body = await mcp.text()
    expect(body).toContain('"isError":true')
    expect(body).toContain('takes no bookings')
  })

  it('reschedule follows the rule: a collective meeting with an unpaid host is not moved; a round robin re-picks among those who may be booked', async () => {
    const gate = hostGate(billingOn)!
    const free = await userOf(FREE.id)
    const collective = { hostUserId: FREE.id, hostUserIds: [FREE.id, UNPAID.id] } as unknown as Booking
    expect(await hostsForReschedule(repos(), await etOf('et_h3_all'), collective, free, gate)).toEqual([])
    const handedOff = { hostUserId: UNPAID.id, hostUserIds: [UNPAID.id] } as unknown as Booking
    expect(ids(await hostsForReschedule(repos(), await etOf('et_h3_rr'), handedOff, free, gate))).toEqual([FREE.id])
  })
})

// ===========================================================================
// One account never pays for two subscriptions (pt9, review item 1)
// ===========================================================================

describe('two payment tabs never leave an account paying twice', () => {
  const TABS = { id: 'usr_dup_tabs', email: 'dup-tabs@example.test', name: 'Tab Twice', slug: 'dup-tabs' }
  const HOOK = { id: 'usr_dup_hook', email: 'dup-hook@example.test', name: 'Hook Twice', slug: 'dup-hook' }
  const LATE_EV = { id: 'usr_dup_late', email: 'dup-late@example.test', name: 'Late Event', slug: 'dup-late' }
  const NOREF = { id: 'usr_dup_noref', email: 'dup-noref@example.test', name: 'No Refund', slug: 'dup-noref' }
  const SUPPORT = 'help@punctual.test'
  beforeAll(async () => {
    const user = 'INSERT INTO users (id,email,name,tz,slug,role,created_at) VALUES (?,?,?,?,?,?,?)'
    await db.batch([TABS, HOOK, LATE_EV, NOREF].map((u) => db.prepare(user).bind(u.id, u.email, u.name, 'Europe/Berlin', u.slug, 'member', clock)))
  })
  const t = (offsetDays: number) => Math.floor((clock + offsetDays * DAY) / 1000)

  it('the second tab cannot pay once the first one has — even before Stripe\'s webhook arrives — and no new order starts', async () => {
    const who = await as(TABS.id)
    const tab = async () => (await post(on, '/dashboard/billing/checkout', { csrf: who.csrf, period: 'monthly', people: '1' }, who.cookie)).headers.get('location')!
    const one = (await tab()).split('=')[1]!
    const two = (await tab()).split('=')[1]!
    expect(one).not.toBe(two)
    // Tab 1 pays; Daybound has not heard yet.
    stripe.sub('sub_dup_tab1', { user: TABS.id, status: 'trialing', trialEnd: t(14), customer: 'cus_dup_tabs' })
    Object.assign(stripe.sessions.get(one)!, { status: 'complete', subscription: 'sub_dup_tab1', customer: 'cus_dup_tabs' })
    expect(await row(TABS.id)).toBeNull()
    // Tab 2's terms tick is refused, so its page never asks Stripe to charge.
    const consent = await post(on, '/dashboard/billing/consent', { csrf: who.csrf, session: two, terms: 'accepted' }, who.cookie)
    expect(consent.status).toBe(409)
    expect(await consent.json()).toEqual({ error: 'already_subscribed' })
    // ...and the plan paid in tab 1 is now recorded.
    expect(await row(TABS.id)).toMatchObject({ stripe_subscription_id: 'sub_dup_tab1', status: 'trialing' })
    // A new order is not even started.
    const sessions = stripe.count('createCheckoutSession')
    const again = await post(on, '/dashboard/billing/checkout', { csrf: who.csrf, period: 'monthly', people: '1' }, who.cookie)
    expect(again.headers.get('location')).toBe('/dashboard/settings/billing')
    expect(stripe.count('createCheckoutSession')).toBe(sessions)
  })

  it('if both tabs still pay, the newer subscription is refunded and cancelled at once, support is told, the record keeps the older one; a repeated event changes nothing', async () => {
    await setRow(HOOK.id, stripe.sub('sub_dup_old', { user: HOOK.id, status: 'active', created: t(-1), customer: 'cus_dup_hook' }))
    stripe.sub('sub_dup_new', { user: HOOK.id, status: 'active', created: t(0), customer: 'cus_dup_hook' })
    stripe.paid.set('sub_dup_new', 400)
    const from = emails.sent.length
    expect((await webhook(on, event('customer.subscription.created', { id: 'sub_dup_new' }))).status).toBe(200)
    expect(stripe.last('refundSubscription')).toEqual({ subscriptionId: 'sub_dup_new', idempotencyKey: 'daybound-duplicate:sub_dup_new' })
    expect(stripe.last('cancelSubscription')).toBe('sub_dup_new')
    expect(stripe.subs.get('sub_dup_new')!.status).toBe('canceled')
    expect(stripe.subs.get('sub_dup_old')!.status).toBe('active')
    expect(await row(HOOK.id)).toMatchObject({ stripe_subscription_id: 'sub_dup_old', status: 'active' })
    const mail = emails.sent.slice(from).filter((m) => m.to === SUPPORT)
    expect(mail).toHaveLength(1)
    expect(mail[0]!.subject).toContain(HOOK.email)
    expect(mail[0]!.text).toContain('Kept: sub_dup_old')
    expect(mail[0]!.text).toContain('Cancelled now: sub_dup_new; refunded €4.00')
    // Stripe sends more events about it (checkout completed, deleted): nothing more happens.
    const cancels = stripe.count('cancelSubscription')
    const refunds = stripe.count('refundSubscription')
    await webhook(on, event('checkout.session.completed', { id: 'cs_dup_x', mode: 'subscription', subscription: 'sub_dup_new', client_reference_id: HOOK.id }))
    await webhook(on, event('customer.subscription.deleted', { id: 'sub_dup_new' }))
    expect(stripe.count('cancelSubscription')).toBe(cancels)
    expect(stripe.count('refundSubscription')).toBe(refunds)
    expect(await row(HOOK.id)).toMatchObject({ stripe_subscription_id: 'sub_dup_old', status: 'active' })
  })

  it('events out of order: the stored one is the newer — it is the one cancelled, and the record moves to the older', async () => {
    await setRow(LATE_EV.id, stripe.sub('sub_dup_b', { user: LATE_EV.id, status: 'trialing', trialEnd: t(14), created: t(0) }))
    stripe.sub('sub_dup_a', { user: LATE_EV.id, status: 'trialing', trialEnd: t(14), created: t(0) - 60 })
    await webhook(on, event('customer.subscription.updated', { id: 'sub_dup_a' }))
    expect(stripe.last('cancelSubscription')).toBe('sub_dup_b')
    expect(await row(LATE_EV.id)).toMatchObject({ stripe_subscription_id: 'sub_dup_a', status: 'trialing' })
  })

  it('a refund that fails still cancels, and support is told to refund by hand', async () => {
    await setRow(NOREF.id, stripe.sub('sub_dup_keep', { user: NOREF.id, status: 'active', created: t(-2) }))
    stripe.sub('sub_dup_drop', { user: NOREF.id, status: 'active', created: t(0) })
    stripe.failRefund = true
    const from = emails.sent.length
    try {
      expect((await webhook(on, event('customer.subscription.created', { id: 'sub_dup_drop' }))).status).toBe(200)
    } finally {
      stripe.failRefund = false
    }
    expect(stripe.subs.get('sub_dup_drop')!.status).toBe('canceled')
    const mail = emails.sent.slice(from).find((m) => m.to === SUPPORT)!
    expect(mail.text).toContain('THE AUTOMATIC REFUND FAILED')
  })
})

describe('one billable subscription per account, under concurrency and as a safety net', () => {
  const RACE = Array.from({ length: 5 }, (_, i) => ({ id: `usr_race_${i}`, email: `race-${i}@example.test`, name: `Race ${i}`, slug: `race-${i}` }))
  const SWEPT = { id: 'usr_sweep', email: 'sweep@example.test', name: 'Swept', slug: 'sweep' }
  const LOSTNOTE = { id: 'usr_lostnote', email: 'lostnote@example.test', name: 'Lost Note', slug: 'lostnote' }
  const SUPPORT = 'help@punctual.test'
  beforeAll(async () => {
    const user = 'INSERT INTO users (id,email,name,tz,slug,role,created_at) VALUES (?,?,?,?,?,?,?)'
    await db.batch([...RACE, SWEPT, LOSTNOTE].map((u) => db.prepare(user).bind(u.id, u.email, u.name, 'Europe/Berlin', u.slug, 'member', clock)))
  })
  const t = (offsetSeconds: number) => Math.floor(clock / 1000) + offsetSeconds
  const working = (userId: string) => [...stripe.subs.values()].filter((x) => x.metadata['daybound_user_id'] === userId && ['active', 'trialing', 'past_due'].includes(x.status))

  it('concurrency probe: two payment completions processed at the same moment leave exactly one working subscription (5 accounts at once)', async () => {
    for (const [i, u] of RACE.entries()) {
      // Two tabs: two Stripe customers, two subscriptions, Daybound has recorded neither.
      stripe.sub(`sub_race_${i}_a`, { user: u.id, status: 'active', created: t(-5), customer: `cus_race_${i}_a` })
      stripe.sub(`sub_race_${i}_b`, { user: u.id, status: 'active', created: t(0), customer: `cus_race_${i}_b` })
    }
    const done = (i: number, x: 'a' | 'b') =>
      webhook(on, event('checkout.session.completed', { id: `cs_race_${i}_${x}`, mode: 'subscription', subscription: `sub_race_${i}_${x}`, client_reference_id: RACE[i]!.id }))
    const results = await Promise.all(RACE.flatMap((_, i) => [done(i, 'b'), done(i, 'a')]))
    expect(results.map((r) => r.status)).toEqual(Array(10).fill(200))
    for (const [i, u] of RACE.entries()) {
      expect(working(u.id).map((x) => x.id), u.id).toEqual([`sub_race_${i}_a`])
      expect(stripe.subs.get(`sub_race_${i}_b`)!.status).toBe('canceled')
      expect(await row(u.id), u.id).toMatchObject({ stripe_subscription_id: `sub_race_${i}_a`, status: 'active' })
    }
  })

  it('the cron sweep finds duplicates Daybound never heard about (lost webhooks), keeps the oldest, refunds and cancels the rest, emails support once (kept and sent by the next run when sending fails); a second run changes nothing', async () => {
    await billingOn.contracts.createOrder({ checkoutSessionId: 'cs_sweep_1', userId: SWEPT.id, period: 'monthly', seats: 1, unitAmount: 400, currency: 'eur', trialDays: 14, createdAt: clock })
    stripe.sub('sub_sweep_1', { user: SWEPT.id, status: 'trialing', trialEnd: t(14 * 86400), created: t(-300), customer: 'cus_sweep_1' })
    stripe.sub('sub_sweep_2', { user: SWEPT.id, status: 'active', created: t(-200), customer: 'cus_sweep_2' })
    stripe.sub('sub_sweep_3', { user: SWEPT.id, status: 'active', created: t(-100), customer: 'cus_sweep_3' })
    stripe.paid.set('sub_sweep_2', 400)
    const from = emails.sent.length
    const send = emails.send
    emails.send = async () => {
      throw new Error('email provider down')
    }
    try {
      await reconcileBilling(onPorts, billingOn, clock)
    } finally {
      emails.send = send
    }
    expect(emails.sent.length).toBe(from)
    for (const id of ['sub_sweep_2', 'sub_sweep_3']) {
      expect(await db.prepare(`SELECT kind, sent_at FROM pending_emails WHERE id = ?`).bind(`duplicate:${id}`).first(), id).toEqual({ kind: 'duplicate_subscription', sent_at: null })
    }
    expect(stripe.subs.get('sub_sweep_2')!.cancellation_details?.comment).toBe('daybound:duplicate')
    await reconcileBilling(onPorts, billingOn, clock) // the next run sends it
    expect(working(SWEPT.id).map((x) => x.id)).toEqual(['sub_sweep_1'])
    expect(stripe.calls.filter((c) => c.fn === 'refundSubscription' && String((c.args as { subscriptionId: string }).subscriptionId).startsWith('sub_sweep_')).map((c) => c.args)).toEqual([
      { subscriptionId: 'sub_sweep_2', idempotencyKey: 'daybound-duplicate:sub_sweep_2' },
      { subscriptionId: 'sub_sweep_3', idempotencyKey: 'daybound-duplicate:sub_sweep_3' },
    ])
    expect(await row(SWEPT.id)).toMatchObject({ stripe_subscription_id: 'sub_sweep_1', status: 'trialing' })
    const mail = emails.sent.slice(from).filter((m) => m.to === SUPPORT)
    expect(mail).toHaveLength(2) // one note per cancelled subscription
    for (const m of mail) expect(m.text).toContain('Kept: sub_sweep_1 (the oldest)')
    expect(mail.map((m) => m.text).join('\n')).toContain('Cancelled now: sub_sweep_2; refunded €4.00')
    expect(mail.map((m) => m.text).join('\n')).toContain('Cancelled now: sub_sweep_3')
    const cancels = stripe.count('cancelSubscription')
    await reconcileBilling(onPorts, billingOn, clock)
    expect(stripe.count('cancelSubscription')).toBe(cancels)
    expect(emails.sent.slice(from).filter((m) => m.to === SUPPORT)).toHaveLength(2)
  })

  it('a refund that fails, then a note that cannot be stored: the duplicate is already cancelled, and the next cron run still tells support to refund by hand', async () => {
    await billingOn.contracts.createOrder({ checkoutSessionId: 'cs_lost_1', userId: LOSTNOTE.id, period: 'monthly', seats: 1, unitAmount: 400, currency: 'eur', trialDays: 0, createdAt: clock })
    stripe.sub('sub_lost_old', { user: LOSTNOTE.id, status: 'active', created: t(-300), customer: 'cus_lost_1' })
    stripe.sub('sub_lost_new', { user: LOSTNOTE.id, status: 'active', created: t(-100), customer: 'cus_lost_2' })
    stripe.paid.set('sub_lost_new', 400)
    const queue = billingOn.contracts.queueEmail
    stripe.failRefund = true
    billingOn.contracts.queueEmail = async () => {
      throw new Error('D1 unavailable')
    }
    const from = emails.sent.length
    try {
      await reconcileBilling(onPorts, billingOn, clock)
    } finally {
      stripe.failRefund = false
      billingOn.contracts.queueEmail = queue
    }
    expect(stripe.subs.get('sub_lost_new')!.status).toBe('canceled')
    expect(emails.sent.slice(from).filter((m) => m.to === SUPPORT)).toHaveLength(0)
    expect(await db.prepare(`SELECT state, outcome FROM duplicate_subscriptions WHERE subscription_id = 'sub_lost_new'`).first()).toEqual({
      state: 'settled',
      outcome: 'THE AUTOMATIC REFUND FAILED — refund every paid invoice of sub_lost_new by hand',
    })
    const refunds = stripe.count('refundSubscription')
    await reconcileBilling(onPorts, billingOn, clock) // the subscription is cancelled now: only the recorded duplicate leads back to it
    const mail = emails.sent.slice(from).filter((m) => m.to === SUPPORT)
    expect(mail).toHaveLength(1)
    expect(mail[0]!.text).toContain('THE AUTOMATIC REFUND FAILED — refund every paid invoice of sub_lost_new by hand')
    expect(stripe.count('refundSubscription')).toBe(refunds) // not refunded twice
    expect((await db.prepare(`SELECT state FROM duplicate_subscriptions WHERE subscription_id = 'sub_lost_new'`).first())?.['state']).toBe('notified')
    await reconcileBilling(onPorts, billingOn, clock)
    expect(emails.sent.slice(from).filter((m) => m.to === SUPPORT)).toHaveLength(1)
  })

  it('the stored record is never overwritten blindly: a write expecting another subscription is refused', async () => {
    const store = billingOn.store
    const current = (await store.get(SWEPT.id))!
    const stale = { ...current, subscriptionId: 'sub_sweep_3', status: 'active' }
    expect(await store.upsertIf(stale, null)).toBe(false)
    expect(await store.upsertIf(stale, 'sub_not_stored')).toBe(false)
    expect((await store.get(SWEPT.id))!.subscriptionId).toBe('sub_sweep_1')
  })
})
