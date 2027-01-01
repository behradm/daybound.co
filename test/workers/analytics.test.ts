/**
 * Visitor analytics (pt25) through the real routes and the real schema:
 * counting visits on public pages, carrying the source to a new account,
 * who may open the Analytics page, the admin's switch, and what happens to
 * the row when an account is deleted or downloaded.
 */

import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'

import { buildRouter } from '../../src/http/router.js'
import { createD1Repositories } from '../../src/adapters/d1/repositories.js'
import { createD1BillingStore } from '../../src/adapters/d1/billing.js'
import { createD1ContractStore } from '../../src/adapters/d1/contracts.js'
import { createR2BlobStorage } from '../../src/adapters/storage/r2-blob.js'
import { runScheduledTasks } from '../../src/adapters/scheduled.js'
import { createWebCrypto } from '../../src/adapters/crypto/webcrypto.js'
import { createSlotService } from '../../src/engine.js'
import { SESSION_ABSOLUTE_TTL_MS, SESSION_COOKIE_NAME, SESSION_TTL_MS } from '../../src/core/domain/auth-service.js'
import { HOME_MODE } from '../../src/core/domain/home.js'
import { createFakeEmailSender, createFakeInsights, createFakeRateLimiter, fakeConfig } from '../../src/testing/fakes.js'
import type { BillingPort } from '../../src/adapters/billing-service.js'
import type { BlobCache, CalendarProviders, EnginePorts, HostCoordinator, QueuePort } from '../../src/ports.js'
import { FakeStripe } from './fake-stripe.js'
import { redeemLink } from './redeem-link.js'

const db = env.DB
const BASE = 'https://punctual.test'
const NOW = Date.now()
const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36'
const GOOGLE = 'https://www.google.com/search?q=booking+page'

const crypto_ = createWebCrypto({
  keys: { 1: 'dGVzdC1lbmNyeXB0aW9uLWtleS0zMi1ieXRlcy0hISE=' },
  currentVersion: 1,
  signingKey: 'dGVzdC1zaWduaW5nLWtleS0zMi1ieXRlcy1sb25nLi4=',
})
const emails = createFakeEmailSender()
const insights = createFakeInsights()
const rateLimiter = createFakeRateLimiter()

function portsWith(extra: Partial<EnginePorts> = {}): EnginePorts {
  const calendars: CalendarProviders = { get() { throw new Error('test: no calendar provider') }, available: () => [] }
  const blobCache: BlobCache = { async get() { return null }, async put() {} }
  const queue: QueuePort = { async send() {}, async sendBatch() {} }
  const coordinator = new Proxy({} as HostCoordinator, { get: (_t, prop) => () => { throw new Error(`test: coordinator.${String(prop)} is not stubbed`) } })
  return {
    repositories: (scope) => createD1Repositories(db, scope),
    calendars,
    oauth: { forProvider: () => null, redirectUri: (name, purpose) => `${BASE}/auth/${name}/callback?purpose=${purpose}` },
    email: emails,
    crypto: crypto_,
    cache: { async get() { return null }, async put() {}, async delete() {} },
    blobCache,
    blobStorage: createR2BlobStorage(env.AVATARS),
    clock: { now: () => Date.now() },
    queue,
    coordinator,
    rateLimiter,
    insights,
    config: fakeConfig({ baseUrl: BASE, brandName: 'Daybound' }),
    ...extra,
  }
}

const billing: BillingPort = {
  settings: { enabled: true, exemptEmails: new Set(), webhookSecret: 'whsec_test', prices: { monthly: 'm', yearly: 'y' }, portalConfiguration: 'bpc', publishableKey: 'pk_test' } as BillingPort['settings'],
  store: createD1BillingStore(db),
  contracts: createD1ContractStore(db),
  stripe: new FakeStripe(() => Date.now()),
}
const ports = portsWith()
const app = buildRouter(ports, createSlotService(ports))
const paidPorts = portsWith({ billing })
const paid = buildRouter(paidPorts, createSlotService(paidPorts))
const bare = (() => { const { insights: _none, ...rest } = portsWith(); return buildRouter(rest, createSlotService(rest)) })()
type App = typeof app

function get(path: string, headers: Record<string, string> = {}, target: App = app, method = 'GET'): Promise<Response> | Response {
  return target.fetch(new Request(`${BASE}${path}`, { method, headers: { 'user-agent': BROWSER, ...headers } }))
}
function post(path: string, body: Record<string, string>, cookie?: string, target: App = app): Promise<Response> | Response {
  const form = new FormData()
  for (const [k, v] of Object.entries(body)) form.append(k, v)
  return target.fetch(new Request(`${BASE}${path}`, { method: 'POST', body: form, headers: { 'user-agent': BROWSER, ...(cookie ? { cookie } : {}) } }))
}

let seq = 0
async function person(role: 'admin' | 'member', canViewAnalytics = false): Promise<{ id: string; email: string; cookie: string; csrf: string }> {
  const id = `usr_an_${++seq}`
  const email = `an${seq}@example.test`
  await db
    .prepare('INSERT INTO users (id,email,name,tz,slug,role,can_view_analytics,onboarded_at,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .bind(id, email, `Person ${seq}`, 'UTC', `an-${seq}`, role, canViewAnalytics ? 1 : 0, NOW, NOW)
    .run()
  const token = crypto_.randomToken(32)
  const idHash = await crypto_.hash(token)
  await db
    .prepare('INSERT INTO sessions (id_hash,user_id,expires_at,absolute_expires_at,bookmark,created_at) VALUES (?,?,?,?,?,?)')
    .bind(idHash, id, NOW + SESSION_TTL_MS, NOW + SESSION_ABSOLUTE_TTL_MS, null, NOW)
    .run()
  return { id, email, cookie: `${SESSION_COOKIE_NAME}=${token}`, csrf: await crypto_.hash(`csrf|${idHash}`) }
}

function lastToken(): string {
  const mail = emails.sent.at(-1)
  return decodeURIComponent(/\/auth\/callback\?token=([^"\s<&]+)/.exec(mail?.text ?? '')?.[1] ?? '')
}
const sourceOf = (email: string) =>
  db.prepare('SELECT s.first_page, s.source FROM signup_sources s JOIN users u ON u.id = s.user_id WHERE u.email = ?').bind(email).all<{ first_page: string; source: string }>()

beforeEach(() => insights.reset())

describe('counting visits', () => {
  it('counts an arrival from outside once, with the page and the source', async () => {
    const res = await get('/pricing', { referer: GOOGLE })
    expect(res.status).toBe(200)
    expect(insights.visits).toEqual([{ firstPage: '/pricing', source: 'google.com' }])
    const html = await res.text()
    expect(html).toContain('<script src="/visit.js" defer data-page="/pricing" data-source="google.com"></script>')
    // An arrival's page names its source: never in a shared cache.
    expect(res.headers.get('cache-control')).toBe('private, no-cache')
    // Links and the canonical address stay clean.
    expect(html).not.toMatch(/href="[^"]*[?&]f[ps]=/)
    expect(html).toContain(`<link rel="canonical" href="${BASE}/pricing">`)
  })

  it('counts every kind of public page', async () => {
    for (const path of ['/', '/products/booking', '/docs', '/docs/self-hosting', '/docs/api', '/docs/mcp', '/privacy', '/terms', '/imprint', '/dpa', '/coming-soon']) {
      const res = await get(path, { referer: 'https://chatgpt.com/' })
      expect(res.status, path).toBe(200)
      expect(await res.text(), path).toContain('<script src="/visit.js" defer data-page=')
    }
    expect(insights.visits.map((v) => v.firstPage)).toEqual(['/', '/products/booking', '/docs', '/docs/self-hosting', '/docs/api', '/docs/mcp', '/privacy', '/terms', '/imprint', '/dpa', '/coming-soon'])
    expect(new Set(insights.visits.map((v) => v.source))).toEqual(new Set(['chatgpt.com']))
  })

  it('does not count moving between our own pages, and gives those pages no source', async () => {
    for (const from of ['/', '/pricing', '/login', '/signup', '/dashboard']) {
      const res = await get('/products/booking', { referer: BASE + from })
      expect(await res.text(), from).toContain('<script src="/visit.js" defer></script>')
    }
    await get('/products/booking?fp=%2Fpricing&fs=google.com', { referer: GOOGLE })
    expect(insights.visits).toEqual([])
  })

  it('counts a visitor from one of our booking pages as booking-page, without the page’s address', async () => {
    await get('/', { referer: `${BASE}/grace-hopper/intro-call` })
    expect(insights.visits).toEqual([{ firstPage: '/', source: 'booking-page' }])
  })

  it('takes the utm_source over the referring site, and no referrer is direct', async () => {
    await get('/pricing?utm_source=newsletter&utm_medium=email', { referer: GOOGLE })
    await get('/pricing')
    expect(insights.visits.map((v) => v.source)).toEqual(['newsletter', 'direct'])
  })

  it('skips crawlers, HEAD requests, prefetches and signed-in people', async () => {
    await get('/pricing', { referer: GOOGLE, 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' })
    await get('/pricing', { referer: GOOGLE }, app, 'HEAD')
    await get('/pricing', { referer: GOOGLE, 'sec-purpose': 'prefetch;prerender' })
    await get('/pricing', { referer: GOOGLE, purpose: 'prefetch' })
    // Presence of the cookie is enough; it is not looked up.
    await get('/pricing', { referer: GOOGLE, cookie: `${SESSION_COOKIE_NAME}=whatever` })
    expect(insights.visits).toEqual([])
    // The signed-in person's page still learns its source, for the link to sign-up.
    const res = await get('/pricing', { referer: GOOGLE, cookie: `${SESSION_COOKIE_NAME}=whatever` })
    expect(await res.text()).toContain('data-source="google.com"')
    expect(insights.visits).toEqual([])
  })

  it('skips pages that are not on the list: sign-in, unknown addresses, and the instance’s own index at /', async () => {
    expect((await get('/login', { referer: GOOGLE })).status).toBe(200)
    expect((await get('/no-such-page-here', { referer: GOOGLE })).status).toBe(404)
    expect((await get('/pricing/nope', { referer: GOOGLE })).status).toBe(404)
    const settings = createD1Repositories(db, { consistency: 'bookmark' }).settings
    await settings.set(HOME_MODE, 'index', NOW)
    try {
      const index = await get('/', { referer: GOOGLE })
      expect(index.status).toBe(200)
      expect(await index.text()).not.toContain('/visit.js')
    } finally {
      await settings.set(HOME_MODE, 'landing', NOW)
    }
    expect(insights.visits).toEqual([])
  })

  it('serves the page when the counter fails or the deployment has none', async () => {
    const record = insights.recordSiteVisit
    insights.recordSiteVisit = () => {
      throw new Error('stream is down')
    }
    try {
      const res = await get('/pricing', { referer: GOOGLE })
      expect(res.status).toBe(200)
      expect(await res.text()).toContain('</html>')
    } finally {
      insights.recordSiteVisit = record
    }
    const none = await get('/pricing', { referer: GOOGLE }, bare)
    expect(none.status).toBe(200)
    expect(await none.text()).toContain('data-source="google.com"')
  })

  it('leaves booking insights alone: a visit is not a view', async () => {
    await get('/pricing', { referer: GOOGLE })
    expect(insights.recorded).toEqual([])
    expect(await insights.query(['site', '/pricing'], { days: 7, until: Date.now() + 1000 })).toEqual({ daily: [], sources: [] })
  })

  it('serves the script, which stores nothing', async () => {
    const res = await get('/visit.js')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('javascript')
    const js = await res.text()
    expect(js).toContain('"/pricing"')
    expect(js).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/)
  })
})

describe('/signup and the sign-in form', () => {
  it('passes the note in the address on to the sign-in form', async () => {
    const res = await get('/signup?plan=yearly&fp=%2Fpricing&fs=google.com', { referer: `${BASE}/pricing` }, paid)
    expect(res.headers.get('location')).toBe('/login?trial=1&plan=yearly&fp=%2Fpricing&fs=google.com')
    expect(insights.visits).toEqual([])
  })

  it('starts a visit on /signup for someone who arrives there from outside', async () => {
    const res = await get('/signup', { referer: 'https://www.linkedin.com/feed/' }, paid)
    expect(res.headers.get('location')).toBe('/login?trial=1&fp=%2Fsignup&fs=linkedin.com')
    expect(insights.visits).toEqual([{ firstPage: '/signup', source: 'linkedin.com' }])
  })

  it('passes nothing on when there is nothing to pass, or when payments are off', async () => {
    expect((await get('/signup', { referer: `${BASE}/pricing` }, paid)).headers.get('location')).toBe('/login?trial=1')
    expect((await get('/signup?fp=%2Fpricing&fs=google.com', { referer: GOOGLE })).headers.get('location')).toBe('/coming-soon')
    expect(insights.visits).toEqual([])
  })

  it('holds the note in hidden fields, with forged values made Unknown and nothing unescaped', async () => {
    const good = await (await get('/login?trial=1&fp=%2Fpricing&fs=google.com', {}, paid)).text()
    expect(good).toContain('<input type="hidden" name="fp" value="/pricing">')
    expect(good).toContain('<input type="hidden" name="fs" value="google.com">')
    const forged = await (await get(`/login?fp=${encodeURIComponent('"><script>alert(1)</script>')}&fs=${encodeURIComponent('"><img src=x>')}`)).text()
    expect(forged).toContain('<input type="hidden" name="fp" value="unknown">')
    expect(forged).toContain('<input type="hidden" name="fs" value="unknown">')
    expect(forged).not.toContain('<script>alert(1)</script>')
    expect(forged).not.toContain('<img src=x>')
    expect(await (await get('/login')).text()).not.toContain('name="fp"')
  })

  it('keeps the note when the form comes back with an error', async () => {
    const res = await post('/login', { email: 'not-an-address', fp: '/pricing', fs: 'google.com' })
    expect(res.status).toBe(400)
    const html = await res.text()
    expect(html).toContain('<input type="hidden" name="fp" value="/pricing">')
    expect(html).toContain('<input type="hidden" name="fs" value="google.com">')
  })
})

describe('the source kept with a new account', () => {
  it('survives the email step: the link is opened with no note in sight', async () => {
    await post('/login', { email: 'fresh-an@example.test', fp: '/pricing', fs: 'chatgpt.com' })
    const stored = await db.prepare('SELECT first_page, source FROM magic_link_tokens WHERE email = ?').bind('fresh-an@example.test').first()
    expect(stored).toEqual({ first_page: '/pricing', source: 'chatgpt.com' })
    const res = await redeemLink(app, BASE, lastToken())
    expect(res.status).toBe(302)
    expect((await sourceOf('fresh-an@example.test')).results).toEqual([{ first_page: '/pricing', source: 'chatgpt.com' }])
  })

  it('stores forged values as Unknown', async () => {
    await post('/login', { email: 'forged-an@example.test', fp: '/grace/intro', fs: "x'; DROP TABLE users;--" })
    await redeemLink(app, BASE, lastToken())
    expect((await sourceOf('forged-an@example.test')).results).toEqual([{ first_page: 'unknown', source: 'unknown' }])
  })

  it('gives an account without a note a row that says Unknown', async () => {
    await post('/login', { email: 'plain-an@example.test' })
    await redeemLink(app, BASE, lastToken())
    expect((await sourceOf('plain-an@example.test')).results).toEqual([{ first_page: 'unknown', source: 'unknown' }])
  })

  it('stores the note with the link the same way for an address that has an account', async () => {
    const known = await person('member')
    await post('/login', { email: known.email, fp: '/pricing', fs: 'google.com' })
    const stored = await db.prepare('SELECT first_page, source FROM magic_link_tokens WHERE email = ?').bind(known.email).first()
    expect(stored).toEqual({ first_page: '/pricing', source: 'google.com' })
    // ...and signing in with it writes nothing: the account already existed.
    await redeemLink(app, BASE, lastToken())
    expect((await sourceOf(known.email)).results).toEqual([])
  })

  it('forgets the note of a link nobody used once it expires, and keeps it on a link that still works', async () => {
    const sessions = createD1Repositories(db, { consistency: 'bookmark' }).sessions
    const note = { firstPage: '/pricing', source: 'google.com', createdAt: NOW }
    await sessions.createMagicLink({ tokenHash: 'h-old', email: 'old@example.test', expiresAt: NOW - 1, ...note })
    await sessions.createMagicLink({ tokenHash: 'h-new', email: 'new@example.test', expiresAt: NOW + 600_000, ...note })
    await runScheduledTasks(ports, NOW)
    const { results } = await db.prepare("SELECT token_hash, email, first_page, source FROM magic_link_tokens WHERE token_hash IN ('h-old','h-new') ORDER BY token_hash").all()
    expect(results).toEqual([
      { token_hash: 'h-new', email: 'new@example.test', first_page: '/pricing', source: 'google.com' },
      { token_hash: 'h-old', email: 'old@example.test', first_page: null, source: null },
    ])
  })

  it('leaves an existing customer’s row as it is', async () => {
    await post('/login', { email: 'again-an@example.test', fp: '/', fs: 'direct' })
    await redeemLink(app, BASE, lastToken())
    await post('/login', { email: 'again-an@example.test', fp: '/pricing', fs: 'google.com' })
    await redeemLink(app, BASE, lastToken())
    expect((await sourceOf('again-an@example.test')).results).toEqual([{ first_page: '/', source: 'direct' }])
  })

  it('writes one row when two links for the same new address are redeemed at once', async () => {
    await post('/login', { email: 'race-an@example.test', fp: '/pricing', fs: 'google.com' })
    const first = lastToken()
    await post('/login', { email: 'race-an@example.test', fp: '/', fs: 'bing.com' })
    const second = lastToken()
    const results = await Promise.all([redeemLink(app, BASE, first), redeemLink(app, BASE, second)])
    expect(results.map((r) => r.status)).toEqual([302, 302])
    const users = await db.prepare('SELECT COUNT(*) AS n FROM users WHERE email = ?').bind('race-an@example.test').first<{ n: number }>()
    expect(users?.n).toBe(1)
    expect((await sourceOf('race-an@example.test')).results).toHaveLength(1)
    const all = await db.prepare('SELECT COUNT(*) AS n FROM signup_sources WHERE user_id NOT IN (SELECT id FROM users)').first<{ n: number }>()
    expect(all?.n).toBe(0)
  })

  it('goes when the account is deleted, and is in the data download until then', async () => {
    const who = await person('member', true)
    const repos = createD1Repositories(db, { consistency: 'bookmark' })
    await repos.signupSources.record(who.id, { firstPage: '/pricing', source: 'google.com' }, NOW)
    const file = await get('/dashboard/settings/export', { cookie: who.cookie })
    expect(file.status).toBe(200)
    const data = (await file.json()) as { profile: Record<string, unknown> }
    expect(data.profile['signedUpFrom']).toEqual({ firstPage: '/pricing', source: 'google.com' })
    expect(data.profile['canSeeAnalytics']).toBe(true)

    expect(await repos.account.deleteUser(who.id, Date.now())).toBe('deleted')
    expect(await repos.signupSources.forUser(who.id)).toBeNull()
  })
})

describe('the Analytics page', () => {
  it('opens for an admin and for a member who was given the right, and for nobody else', async () => {
    const admin = await person('admin')
    const allowed = await person('member', true)
    const other = await person('member')
    expect((await get('/dashboard/analytics', { cookie: admin.cookie })).status).toBe(200)
    const page = await get('/dashboard/analytics', { cookie: allowed.cookie })
    expect(page.status).toBe(200)
    const html = await page.text()
    expect(html).toContain('<h1 style="margin:0">Analytics</h1>')
    // The member sees the link to Analytics, not to Admin, and no one's address but their own.
    expect(html).toContain('href="/dashboard/analytics"')
    expect(html).not.toContain('href="/dashboard/admin"')
    expect(html).not.toContain(admin.email)
    expect(html).not.toContain(other.email)

    const refused = await get('/dashboard/analytics', { cookie: other.cookie })
    expect(refused.status).toBe(302)
    expect(refused.headers.get('location')).toBe('/dashboard')
    expect(await (await get('/dashboard/settings', { cookie: other.cookie })).text()).not.toContain('href="/dashboard/analytics"')

    const signedOut = await get('/dashboard/analytics')
    expect(signedOut.status).toBe(302)
    expect(signedOut.headers.get('location')).toBe('/login')
  })

  it('opens for a member with the right who has no plan, while the rest of the dashboard asks for one', async () => {
    const allowed = await person('member', true)
    const other = await person('member')
    expect((await get('/dashboard/analytics?days=7', { cookie: allowed.cookie }, paid)).status).toBe(200)
    expect((await get('/dashboard', { cookie: allowed.cookie }, paid)).headers.get('location')).toBe('/dashboard/billing/plan')
    expect((await get('/dashboard/analytics', { cookie: other.cookie }, paid)).headers.get('location')).toBe('/dashboard')
  })

  it('counts sign-ups of the period, trials as subscriptions ever started, and paying as active now', async () => {
    await db.prepare('DELETE FROM signup_sources').run()
    const day = 86_400_000
    const rows: Array<[id: string, page: string, source: string, age: number, status: string | null, sub: string | null]> = [
      ['an_active', '/pricing', 'google.com', 1, 'active', 'sub_1'],
      ['an_trialing', '/pricing', 'google.de', 2, 'trialing', 'sub_2'],
      ['an_past_due', '/pricing', 'chatgpt.com', 2, 'past_due', 'sub_3'],
      ['an_canceled', '/', 'direct', 3, 'canceled', 'sub_4'],
      ['an_checkout_only', '/', 'direct', 3, 'none', null],
      ['an_no_billing', 'unknown', 'unknown', 4, null, null],
      ['an_old_active', '/pricing', 'google.com', 40, 'active', 'sub_5'],
    ]
    for (const [id, page, source, age, status, sub] of rows) {
      await db.prepare('INSERT INTO signup_sources (user_id, first_page, source, created_at) VALUES (?,?,?,?)').bind(id, page, source, Date.now() - age * day).run()
      if (status) await db.prepare('INSERT INTO billing_accounts (user_id, stripe_subscription_id, status, updated_at) VALUES (?,?,?,?)').bind(id, sub, status, NOW).run()
    }
    const repos = createD1Repositories(db, { consistency: 'bookmark' })
    const counts = await repos.signupSources.counts(Date.now() - 30 * day, Date.now())
    const by = (page: string, source: string) => counts.find((c) => c.firstPage === page && c.source === source)
    expect(by('/pricing', 'google.com')).toEqual({ firstPage: '/pricing', source: 'google.com', signups: 1, trials: 1, paying: 1 })
    expect(by('/pricing', 'google.de')).toMatchObject({ signups: 1, trials: 1, paying: 0 })
    expect(by('/pricing', 'chatgpt.com')).toMatchObject({ signups: 1, trials: 1, paying: 0 })
    expect(by('/', 'direct')).toMatchObject({ signups: 2, trials: 1, paying: 0 })
    expect(by('unknown', 'unknown')).toMatchObject({ signups: 1, trials: 0, paying: 0 })

    const admin = await person('admin')
    insights.at = Date.now() - 1000
    await get('/pricing', { referer: GOOGLE })
    await get('/pricing', { referer: 'https://www.google.de/' })
    await get('/', { referer: 'https://duckduckgo.com/' })
    insights.at = null
    const html = await (await get('/dashboard/analytics?days=30', { cookie: admin.cookie })).text()
    const kpi = (label: string) => new RegExp(`<span class="pu-ins-kpi-value">([^<]*)</span><span class="pu-ins-kpi-label">${label}</span>`).exec(html)?.[1]
    expect([kpi('Visits'), kpi('Sign-ups'), kpi('Trials'), kpi('Paying')]).toEqual(['3', '6', '4', '1'])
    // Google's country domains are one row: 2 visits, 2 sign-ups, 2 trials, 1 paying.
    expect(html).toMatch(/<td>Google<\/td>\s*<td class="pu-num">2<\/td><td class="pu-num">2<\/td><td class="pu-num">2<\/td><td class="pu-num">1<\/td>/)
    expect(html).toMatch(/<td>DuckDuckGo<\/td>\s*<td class="pu-num">1<\/td><td class="pu-num">0<\/td>/)
    expect(html).toMatch(/<td>Unknown<\/td>\s*<td class="pu-num">0<\/td><td class="pu-num">1<\/td>/)
    // No customer is named.
    expect(html).not.toContain('an_active')

    // The 90-day period also takes in the older account; 7 days is the default's neighbour.
    const wide = await (await get('/dashboard/analytics?days=90', { cookie: admin.cookie })).text()
    expect(wide).toContain('<span class="pu-ins-kpi-value">7</span><span class="pu-ins-kpi-label">Sign-ups</span>')
    expect(wide).toContain('<span class="pu-ins-kpi-value">2</span><span class="pu-ins-kpi-label">Paying</span>')
    expect(await (await get('/dashboard/analytics?days=abc', { cookie: admin.cookie })).text()).toContain('aria-current="page">30 days</a>')
  })

  it('says visits can’t be loaded, with a dash and never 0, and still shows the rest', async () => {
    const admin = await person('admin')
    insights.readable = false
    try {
      const html = await (await get('/dashboard/analytics', { cookie: admin.cookie })).text()
      expect(html).toContain('Visits can&rsquo;t be loaded right now')
      expect(html).toContain('<span class="pu-ins-kpi-value">—</span><span class="pu-ins-kpi-label">Visits</span>')
      expect(html).toContain('<span class="pu-ins-kpi-label">Sign-ups</span>')
      expect(html).not.toContain('<span class="pu-ins-kpi-value">0</span><span class="pu-ins-kpi-label">Visits</span>')
    } finally {
      insights.readable = true
    }
    // The same on a deployment with no counter at all.
    expect(await (await get('/dashboard/analytics', { cookie: admin.cookie }, bare)).text()).toContain('Visits can&rsquo;t be loaded right now')
  })
})

describe('the "Can see analytics" switch', () => {
  const right = async (id: string) => (await db.prepare('SELECT can_view_analytics AS v FROM users WHERE id = ?').bind(id).first<{ v: number }>())?.v

  it('is set by an admin to the value sent, and works on the next request', async () => {
    const admin = await person('admin')
    const member = await person('member')
    expect((await get('/dashboard/analytics', { cookie: member.cookie })).status).toBe(302)

    const on = await post(`/dashboard/admin/users/${member.id}/analytics`, { csrf: admin.csrf, analytics: '1' }, admin.cookie)
    expect(on.status).toBe(200)
    expect(await on.text()).toContain(`${member.email} can now see Analytics.`)
    expect(await right(member.id)).toBe(1)
    expect((await get('/dashboard/analytics', { cookie: member.cookie })).status).toBe(200)

    // The same value again changes nothing: it is set, not flipped.
    await post(`/dashboard/admin/users/${member.id}/analytics`, { csrf: admin.csrf, analytics: '1' }, admin.cookie)
    expect(await right(member.id)).toBe(1)

    await post(`/dashboard/admin/users/${member.id}/analytics`, { csrf: admin.csrf }, admin.cookie)
    expect(await right(member.id)).toBe(0)
    expect((await get('/dashboard/analytics', { cookie: member.cookie })).status).toBe(302)
  })

  it('refuses a member, a missing CSRF token and a signed-out visitor', async () => {
    const admin = await person('admin')
    const member = await person('member')
    const self = await post(`/dashboard/admin/users/${member.id}/analytics`, { csrf: member.csrf, analytics: '1' }, member.cookie)
    expect(self.status).toBe(302)
    expect(self.headers.get('location')).toBe('/dashboard')
    const noToken = await post(`/dashboard/admin/users/${member.id}/analytics`, { analytics: '1' }, admin.cookie)
    expect(noToken.status).toBe(403)
    const wrongToken = await post(`/dashboard/admin/users/${member.id}/analytics`, { csrf: member.csrf, analytics: '1' }, admin.cookie)
    expect(wrongToken.status).toBe(403)
    const anonymous = await post(`/dashboard/admin/users/${member.id}/analytics`, { analytics: '1' })
    expect(anonymous.headers.get('location')).toBe('/login')
    expect(await right(member.id)).toBe(0)
  })

  it('cannot be set through the profile or the role form', async () => {
    const admin = await person('admin')
    const member = await person('member')
    await post('/dashboard/settings', { csrf: member.csrf, name: 'Member', tz: 'UTC', slug: `an-${seq}`, can_view_analytics: '1', canViewAnalytics: '1', analytics: '1' }, member.cookie)
    await post(`/dashboard/admin/users/${member.id}/role`, { csrf: admin.csrf, role: 'member', analytics: '1', can_view_analytics: '1' }, admin.cookie)
    expect(await right(member.id)).toBe(0)
  })
})
