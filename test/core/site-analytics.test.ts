/**
 * Visitor analytics (pt25): what counts as a visit, how the first page and
 * source are made safe and kept with a new account, and how the report adds up.
 */

import { describe, expect, it } from 'vitest'
import { isLikelyBot } from '../../src/core/domain/insights.js'
import {
  ANALYTICS_ROW_LIMIT,
  buildAnalyticsReport,
  canSeeAnalytics,
  cleanSource,
  countsAsVisit,
  publicPages,
  signupSourceFrom,
  siteArrival,
  sourceGroup,
} from '../../src/core/domain/site-analytics.js'
import { consumeMagicLink, requestMagicLink } from '../../src/core/domain/auth-flows.js'
import { buildAccountExport } from '../../src/core/domain/account.js'
import { createAnalyticsEngineInsights } from '../../src/adapters/insights/analytics-engine.js'
import { createFakeEmailSender, createFakeInsights, createFakeRateLimiter, createFakeRepositories, fakeConfig } from '../../src/testing/fakes.js'
import { createWebCrypto } from '../../src/adapters/crypto/webcrypto.js'
import { PUBLIC_PAGES, visitScript, withVisitScript } from '../../src/http/site-visits.js'
import { SITE_PAGES } from '../../src/http/pages/site/catalog.js'
import { analyticsPage } from '../../src/http/pages/analytics.js'
import { adminPage, loginPage } from '../../src/http/pages/dashboard.js'
import type { User } from '../../src/core/domain/types.js'

const BASE = 'https://daybound.test'
const key = (n: number) => btoa(String.fromCharCode(...new Uint8Array(32).fill(n)))
const crypto1 = createWebCrypto({ keys: { 1: key(1) }, currentVersion: 1, signingKey: key(9) })
const pages = publicPages([{ path: '/pricing', label: 'Pricing' }, { path: '/products/booking', label: 'Booking' }])
const arrival = (path: string, referer?: string | null) => siteArrival(pages, { url: new URL(BASE + path), referer: referer ?? null }, BASE)

describe('an arrival', () => {
  it('is a public page reached from outside, with the referring site as the source', () => {
    expect(arrival('/pricing', 'https://www.google.com/search?q=booking')).toEqual({ firstPage: '/pricing', source: 'google.com' })
    expect(arrival('/', null)).toEqual({ firstPage: '/', source: 'direct' })
    expect(arrival('/docs/self-hosting', 'not a url')).toEqual({ firstPage: '/docs/self-hosting', source: 'direct' })
  })

  it('takes the utm_source on the link over the referring site', () => {
    expect(arrival('/pricing?utm_source=ChatGPT.com', 'https://news.example/')).toEqual({ firstPage: '/pricing', source: 'chatgpt.com' })
    // A tag that is not a clean source is ignored, not stored.
    expect(arrival('/pricing?utm_source=%3Cscript%3E', 'https://news.example/')).toEqual({ firstPage: '/pricing', source: 'news.example' })
  })

  it('is not a move between our own pages, the dashboard, sign-in or sign-up', () => {
    for (const from of ['/', '/pricing', '/docs/api', '/login', '/login?trial=1', '/signup', '/dashboard', '/dashboard/settings', '/auth/callback?token=x']) {
      expect(arrival('/products/booking', BASE + from), from).toBeNull()
    }
    expect(arrival('/pricing', 'https://www.daybound.test/')).toBeNull()
  })

  it('is not a page whose address already carries the first page and source', () => {
    expect(arrival('/pricing?fp=%2F&fs=google.com', 'https://www.google.com/')).toBeNull()
    expect(arrival('/pricing?fs=google.com', null)).toBeNull()
  })

  it('from one of our booking pages has the source booking-page, and never that page’s address', () => {
    for (const from of ['/grace/intro', '/grace', '/acme-team/demo/confirm?start=1', '/p/abc123']) {
      const a = arrival('/', BASE + from)
      expect(a, from).toEqual({ firstPage: '/', source: 'booking-page' })
      expect(JSON.stringify(a)).not.toContain('grace')
    }
  })

  it('is only a page on the list: not sign-in, not a booking page, not an unknown address', () => {
    for (const path of ['/login', '/grace/intro', '/dashboard', '/nope', '/pricing/']) expect(arrival(path, 'https://www.google.com/'), path).toBeNull()
    expect(arrival('/signup', 'https://www.google.com/')).toEqual({ firstPage: '/signup', source: 'google.com' })
  })

  it('uses one list for every public page, product pages included', () => {
    for (const path of ['/', '/docs', '/docs/self-hosting', '/docs/api', '/docs/mcp', '/privacy', '/terms', '/imprint', '/dpa', '/coming-soon', '/signup']) expect(PUBLIC_PAGES.has(path), path).toBe(true)
    for (const page of SITE_PAGES) expect(PUBLIC_PAGES.has(page.path), page.path).toBe(true)
    expect(PUBLIC_PAGES.has('/login')).toBe(false)
    expect(PUBLIC_PAGES.label('/')).toBe('Homepage')
    expect(PUBLIC_PAGES.label('/gone')).toBe('/gone')
  })
})

describe('what is counted as a visit', () => {
  const person = { method: 'GET', userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/145 Safari/537.36', purpose: null, secPurpose: null, hasSession: false }
  it('a signed-out person’s page load', () => {
    expect(countsAsVisit(person, isLikelyBot)).toBe(true)
  })
  it('not a crawler, a HEAD request, a prefetch or a signed-in person', () => {
    expect(countsAsVisit({ ...person, userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1)' }, isLikelyBot)).toBe(false)
    expect(countsAsVisit({ ...person, userAgent: null }, isLikelyBot)).toBe(false)
    expect(countsAsVisit({ ...person, method: 'HEAD' }, isLikelyBot)).toBe(false)
    expect(countsAsVisit({ ...person, secPurpose: 'prefetch;prerender' }, isLikelyBot)).toBe(false)
    expect(countsAsVisit({ ...person, secPurpose: 'prefetch' }, isLikelyBot)).toBe(false)
    expect(countsAsVisit({ ...person, purpose: 'prefetch' }, isLikelyBot)).toBe(false)
    expect(countsAsVisit({ ...person, hasSession: true }, isLikelyBot)).toBe(false)
  })
})

describe('what a sign-up form may store', () => {
  it('keeps a listed first page and a clean source', () => {
    expect(signupSourceFrom(pages, '/pricing', 'Google.com')).toEqual({ firstPage: '/pricing', source: 'google.com' })
    expect(cleanSource('www.Example-Site_1.co.uk')).toBe('example-site_1.co.uk')
  })
  it('turns anything forged into Unknown', () => {
    for (const page of ['/grace/intro', 'https://evil.example/', '/pricing?x=1', '<script>', '', undefined, null]) {
      expect(signupSourceFrom(pages, page, 'google.com').firstPage, String(page)).toBe('unknown')
    }
    for (const source of ['<script>alert(1)</script>', 'a b', "o'hara", 'x'.repeat(81), 'a/b', 'ünï', '', undefined, null]) {
      expect(signupSourceFrom(pages, '/pricing', source).source, String(source)).toBe('unknown')
    }
    expect(cleanSource('x'.repeat(80))).toBe('x'.repeat(80))
  })
})

describe('source names', () => {
  it('groups known sites under one name, by whole host', () => {
    const label = (s: string) => sourceGroup(s).label
    for (const host of ['google.com', 'google.de', 'google.co.uk', 'google.com.au', 'news.google.com', 'google']) expect(label(host), host).toBe('Google')
    expect(label('gemini.google.com')).toBe('Gemini')
    expect(label('bing.com')).toBe('Bing')
    expect(label('duckduckgo.com')).toBe('DuckDuckGo')
    expect(label('chatgpt.com')).toBe('ChatGPT')
    expect(label('chat.openai.com')).toBe('ChatGPT')
    expect(label('claude.ai')).toBe('Claude')
    expect(label('perplexity.ai')).toBe('Perplexity')
    expect(label('copilot.microsoft.com')).toBe('Copilot')
    expect(label('linkedin.com')).toBe('LinkedIn')
    expect(label('old.reddit.com')).toBe('Reddit')
    expect(label('t.co')).toBe('X')
    expect(label('x.com')).toBe('X')
    expect(label('m.youtube.com')).toBe('YouTube')
    for (const other of ['notgoogle.com', 'google.com.evil.example', 'mygoogle.de', 'openai.com', 'box.com', 'newsletter']) expect(label(other), other).toBe(other)
  })
  it('keeps Direct, Unknown and Booking page apart', () => {
    expect(sourceGroup('direct').label).toBe('Direct')
    expect(sourceGroup('unknown').label).toBe('Unknown')
    expect(sourceGroup('booking-page').label).toBe('Booking page')
    expect(new Set(['direct', 'unknown', 'booking-page'].map((s) => sourceGroup(s).key)).size).toBe(3)
  })
})

describe('the report', () => {
  const period = { days: 30 as const, until: Date.UTC(2027, 0, 1, 12) }
  const visits = [
    { page: '/', source: 'google.com', count: 100 },
    { page: '/', source: 'google.de', count: 20 },
    { page: '/pricing', source: 'direct', count: 50 },
    { page: '/pricing', source: 'chatgpt.com', count: 7 },
  ]
  const signups = [
    { firstPage: '/', source: 'google.com', signups: 5, trials: 2, paying: 0 },
    { firstPage: '/pricing', source: 'chatgpt.com', signups: 3, trials: 2, paying: 1 },
    { firstPage: 'unknown', source: 'unknown', signups: 4, trials: 1, paying: 0 },
  ]
  const sum = (rows: Array<{ visits: number | null; signups: number; trials: number; paying: number }>, k: 'visits' | 'signups' | 'trials' | 'paying') => rows.reduce((n, r) => n + (r[k] ?? 0), 0)

  it('adds up: each table’s rows equal the totals', () => {
    const r = buildAnalyticsReport({ period, pages, visits, signups })
    expect(r.totals).toEqual({ visits: 177, signups: 12, trials: 5, paying: 1 })
    for (const rows of [r.byPage, r.bySource]) {
      for (const k of ['visits', 'signups', 'trials', 'paying'] as const) expect(sum(rows, k), k).toBe(r.totals[k])
    }
  })

  it('sorts by paying, then trials, sign-ups and visits, and names pages and sources', () => {
    const r = buildAnalyticsReport({ period, pages, visits, signups })
    expect(r.byPage.map((x) => [x.label, x.path, x.visits, x.signups, x.trials, x.paying])).toEqual([
      ['Pricing', '/pricing', 57, 3, 2, 1],
      ['Homepage', '/', 120, 5, 2, 0],
      ['Unknown', undefined, 0, 4, 1, 0],
    ])
    expect(r.bySource.map((x) => [x.label, x.visits, x.signups, x.paying])).toEqual([
      ['ChatGPT', 7, 3, 1],
      ['Google', 120, 5, 0],
      ['Unknown', 0, 4, 0],
      ['Direct', 50, 0, 0],
    ])
  })

  it('shows no number for visits that could not be read, and still counts the rest', () => {
    const r = buildAnalyticsReport({ period, pages, visits: null, signups })
    expect(r.hasVisits).toBe(false)
    expect(r.totals).toEqual({ visits: null, signups: 12, trials: 5, paying: 1 })
    expect(r.byPage.every((x) => x.visits === null)).toBe(true)
    expect(r.bySource.every((x) => x.visits === null)).toBe(true)
  })

  it('sums the rows it cuts into Other, so the totals still add up', () => {
    const many = Array.from({ length: ANALYTICS_ROW_LIMIT + 25 }, (_, i) => ({ page: '/', source: `site${i}.example`, count: i + 1 }))
    const r = buildAnalyticsReport({ period, pages, visits: [...many, { page: 'other', source: 'other', count: 9 }], signups })
    expect(r.bySource).toHaveLength(ANALYTICS_ROW_LIMIT + 1)
    expect(r.bySource.at(-1)?.label).toBe('Other')
    expect(sum(r.bySource, 'visits')).toBe(r.totals.visits)
    expect(sum(r.bySource, 'signups')).toBe(r.totals.signups)
    expect(sum(r.byPage, 'visits')).toBe(r.totals.visits)
    expect(r.byPage.at(-1)?.label).toBe('Other')
  })

  it('is empty for a period without data', () => {
    const r = buildAnalyticsReport({ period, pages, visits: [], signups: [] })
    expect(r.byPage).toEqual([])
    expect(r.totals).toEqual({ visits: 0, signups: 0, trials: 0, paying: 0 })
  })
})

describe('the stream', () => {
  const period = { days: 7 as const, until: Date.UTC(2027, 0, 1, 12) }

  it('writes a visit with the same columns as a view, under the index "site", with no address, agent or identifier', () => {
    const points: AnalyticsEngineDataPoint[] = []
    const insights = createAnalyticsEngineInsights({ dataset: { writeDataPoint: (p?: AnalyticsEngineDataPoint) => void points.push(p!) }, datasetName: 'ds' })
    insights.recordSiteVisit({ firstPage: '/pricing', source: 'google.com' })
    expect(points).toEqual([{ blobs: ['site_visit', '/pricing', '', '', 'google.com', '', '', '', '0'], doubles: [1], indexes: ['site'] }])
  })

  it('never lets a failed write or a missing binding throw', () => {
    const broken = createAnalyticsEngineInsights({ dataset: { writeDataPoint: () => { throw new Error('down') } }, datasetName: 'ds' })
    expect(() => broken.recordSiteVisit({ firstPage: '/', source: 'direct' })).not.toThrow()
    expect(() => createAnalyticsEngineInsights({ datasetName: 'ds' }).recordSiteVisit({ firstPage: '/', source: 'direct' })).not.toThrow()
  })

  it('keeps visits out of the booking insights: those queries only read their event types’ index', async () => {
    const queries: string[] = []
    const fetch = (async (_url: unknown, init?: RequestInit) => {
      queries.push(String(init?.body))
      return new Response(JSON.stringify({ data: [{ kind: 'site_visit', event_type_id: '/pricing', day: '2026-12-30', n: 5 }] }))
    }) as typeof globalThis.fetch
    const insights = createAnalyticsEngineInsights({ datasetName: 'ds', accountId: 'acc', apiToken: 'tok', fetch })
    const views = await insights.query(['et_1', 'et_2'], period)
    expect(queries).toHaveLength(2)
    for (const q of queries) {
      expect(q).toContain("index1 IN ('et_1','et_2')")
      expect(q).not.toContain("'site'")
    }
    // Even a visit row handed back by mistake is not a view.
    expect(views?.daily).toEqual([])

    // The in-memory stand-in behaves the same way.
    const fake = createFakeInsights()
    fake.at = period.until - 1000
    fake.recordSiteVisit({ firstPage: '/pricing', source: 'google.com' })
    expect(await fake.query(['et_1', 'site', '/pricing'], period)).toEqual({ daily: [], sources: [] })
    expect(await fake.siteVisits(period)).toEqual([{ page: '/pricing', source: 'google.com', count: 1 }])
  })

  it('reads visits by page and source, only from the "site" index, and reports cut rows as other', async () => {
    const queries: string[] = []
    const fetch = (async (_url: unknown, init?: RequestInit) => {
      const q = String(init?.body)
      queries.push(q)
      return new Response(JSON.stringify({ data: q.includes('GROUP BY') ? [{ page: '/', source: 'google.com', n: '40' }, { page: '/pricing', source: 'direct', n: 2 }] : [{ n: '50' }] }))
    }) as typeof globalThis.fetch
    const insights = createAnalyticsEngineInsights({ datasetName: 'ds', accountId: 'acc', apiToken: 'tok', fetch })
    expect(await insights.siteVisits(period)).toEqual([
      { page: '/', source: 'google.com', count: 40 },
      { page: '/pricing', source: 'direct', count: 2 },
      { page: 'other', source: 'other', count: 8 },
    ])
    for (const q of queries) expect(q).toContain("index1 = 'site' AND blob1 = 'site_visit'")
  })

  it('returns null when visits cannot be read: no token, or the API failed', async () => {
    expect(await createAnalyticsEngineInsights({ datasetName: 'ds' }).siteVisits(period)).toBeNull()
    const failing = (async () => new Response('no', { status: 500 })) as unknown as typeof globalThis.fetch
    expect(await createAnalyticsEngineInsights({ datasetName: 'ds', accountId: 'a', apiToken: 't', fetch: failing }).siteVisits(period)).toBeNull()
  })
})

describe('the source on the way to a new account', () => {
  const NOW = Date.UTC(2027, 0, 1, 12)
  function harness() {
    const repos = createFakeRepositories()
    const email = createFakeEmailSender()
    return { repos, email, crypto: crypto1, rateLimiter: createFakeRateLimiter(), config: fakeConfig() }
  }
  async function link(h: ReturnType<typeof harness>, address: string, signupSource?: { firstPage: string; source: string }): Promise<string> {
    await requestMagicLink(h, { email: address, ip: '203.0.113.9', userAgent: 'test', now: NOW, ...(signupSource ? { signupSource } : {}) })
    return decodeURIComponent(/token=([A-Za-z0-9_%-]+)/.exec(h.email.sent.at(-1)?.text ?? '')?.[1] ?? '')
  }

  it('is stored with the emailed link, the same way for a known and an unknown address', async () => {
    const h = harness()
    h.repos.seedUser({ id: 'usr_known', email: 'known@example.test' })
    await link(h, 'known@example.test', { firstPage: '/pricing', source: 'google.com' })
    await link(h, 'new@example.test', { firstPage: '/pricing', source: 'google.com' })
    const rows = [...h.repos.state.magicLinks.values()].map((t) => [t.firstPage, t.source])
    expect(rows).toEqual([['/pricing', 'google.com'], ['/pricing', 'google.com']])
  })

  it('survives the email step and is saved when the link creates the account', async () => {
    const h = harness()
    const token = await link(h, 'new@example.test', { firstPage: '/pricing', source: 'chatgpt.com' })
    // Opened on another device: the redeeming request knows nothing of the visit.
    const result = await consumeMagicLink(h, { token, now: NOW + 60_000 })
    expect(result.ok).toBe(true)
    const user = [...h.repos.state.users.values()][0]!
    expect(h.repos.state.signupSources.get(user.id)).toEqual({ firstPage: '/pricing', source: 'chatgpt.com', createdAt: NOW + 60_000 })
  })

  it('gives every new account a row: Unknown without a note', async () => {
    const h = harness()
    await consumeMagicLink(h, { token: await link(h, 'plain@example.test'), now: NOW })
    expect([...h.repos.state.signupSources.values()]).toEqual([{ firstPage: 'unknown', source: 'unknown', createdAt: NOW }])
  })

  it('changes nothing when an existing customer signs in', async () => {
    const h = harness()
    await consumeMagicLink(h, { token: await link(h, 'first@example.test', { firstPage: '/', source: 'direct' }), now: NOW })
    const again = await consumeMagicLink(h, { token: await link(h, 'first@example.test', { firstPage: '/pricing', source: 'google.com' }), now: NOW + 1000 })
    expect(again.ok).toBe(true)
    expect([...h.repos.state.signupSources.values()]).toEqual([{ firstPage: '/', source: 'direct', createdAt: NOW }])

    const old = harness()
    old.repos.seedUser({ id: 'usr_old', email: 'old@example.test' })
    await consumeMagicLink(old, { token: await link(old, 'old@example.test', { firstPage: '/pricing', source: 'google.com' }), now: NOW })
    expect(old.repos.state.signupSources.size).toBe(0)
  })

  it('writes no second row for the request that lost the race for the same email', async () => {
    const h = harness()
    const token = await link(h, 'race@example.test', { firstPage: '/pricing', source: 'google.com' })
    // Another request creates the account between this one's lookup and its insert.
    const create = h.repos.users.create.bind(h.repos.users)
    h.repos.users.create = async (user) => {
      const winner = await create({ ...user, id: 'usr_winner' })
      await h.repos.signupSources.record(winner!.id, { firstPage: '/', source: 'direct' }, NOW)
      return null
    }
    const result = await consumeMagicLink(h, { token, now: NOW })
    expect(result.ok && result.user.id).toBe('usr_winner')
    expect([...h.repos.state.signupSources.entries()]).toEqual([['usr_winner', { firstPage: '/', source: 'direct', createdAt: NOW }]])
  })

  it('still signs the person in when the row cannot be written', async () => {
    const h = harness()
    const token = await link(h, 'unlucky@example.test', { firstPage: '/pricing', source: 'google.com' })
    h.repos.signupSources.record = async () => {
      throw new Error('D1 is down')
    }
    const result = await consumeMagicLink(h, { token, now: NOW })
    expect(result.ok).toBe(true)
    expect(h.repos.state.users.size).toBe(1)
  })
})

describe('what the person can download', () => {
  it('includes the first page, the source and the analytics right', () => {
    const user: User = { id: 'u', email: 'a@example.test', name: 'A', tz: 'UTC', slug: 'a', avatarKey: null, company: null, jobTitle: null, companyUrl: null, role: 'member', createdAt: 0, canViewAnalytics: true }
    const base = { user, schedules: [], eventTypes: [], bookings: [], eventTypeTitles: {}, teams: [], connections: [], apiKeys: [], passkeys: [], webhooks: [], channels: [], polls: [], invitations: { received: [], sent: [] }, teamNames: {}, now: 0 }
    const withSource = buildAccountExport({ ...base, signupSource: { firstPage: '/pricing', source: 'google.com' } }) as { profile: Record<string, unknown> }
    expect(withSource.profile['canSeeAnalytics']).toBe(true)
    expect(withSource.profile['signedUpFrom']).toEqual({ firstPage: '/pricing', source: 'google.com' })
    const without = buildAccountExport({ ...base, user: { ...user, canViewAnalytics: false } }) as { profile: Record<string, unknown> }
    expect(without.profile['canSeeAnalytics']).toBe(false)
    expect(without.profile['signedUpFrom']).toBeNull()
  })
})

describe('the pages', () => {
  const user: User = { id: 'u_admin', email: 'admin@example.test', name: 'Admin', tz: 'UTC', slug: 'admin', avatarKey: null, company: null, jobTitle: null, companyUrl: null, role: 'admin', createdAt: 0 }
  const chrome = { brandName: 'Daybound', user, csrf: 'tok', emailDelivery: 'brevo' as const }
  const period = { days: 30 as const, until: Date.UTC(2027, 0, 1, 12) }

  it('the script knows the public pages and sign-in, stores nothing, and sits before </body> with the arrival', () => {
    const js = visitScript()
    expect(js).toContain('"/pricing"')
    expect(js).toContain('"/login"')
    expect(js).toContain('"/signup"')
    expect(js).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/)
    const html = withVisitScript('<html><body><p>x</p></body></html>', { firstPage: '/pricing', source: 'google.com' })
    expect(html).toContain('<script src="/visit.js" defer data-page="/pricing" data-source="google.com"></script>\n</body>')
    expect(withVisitScript('<html><body></body></html>', null)).toContain('<script src="/visit.js" defer></script>')
  })

  it('the sign-in form holds the note in hidden fields, escaped', () => {
    const html = loginPage({ brandName: 'Daybound', error: 'That does not look like an email address', email: 'x', signupSource: { firstPage: '/pricing', source: 'google.com' } })
    expect(html).toContain('<input type="hidden" name="fp" value="/pricing">')
    expect(html).toContain('<input type="hidden" name="fs" value="google.com">')
    expect(loginPage({ brandName: 'Daybound' })).not.toContain('name="fp"')
  })

  it('Analytics shows the four totals, both tables, and the notes', () => {
    const report = buildAnalyticsReport({ period, pages, visits: [{ page: '/pricing', source: 'google.com', count: 1234 }], signups: [{ firstPage: '/pricing', source: 'google.com', signups: 3, trials: 2, paying: 1 }, { firstPage: 'unknown', source: 'unknown', signups: 1, trials: 0, paying: 0 }] })
    const html = analyticsPage({ ...chrome, report })
    for (const text of ['Visits', 'Sign-ups', 'Trials', 'Paying', '1,234', 'By first page', 'By source', 'Pricing', '/pricing', 'Google', 'Unknown', 'Direct: no referring site', 'from before this page went live aren&rsquo;t included']) expect(html, text).toContain(text)
    expect(html).toContain('<a href="/dashboard/analytics?days=30" aria-current="page">30 days</a>')
    expect(html).not.toContain('can&rsquo;t be loaded')
    expect(html).not.toMatch(/complete/i)
    expect(html).not.toContain('admin@example.test</td>')
  })

  it('Analytics shows a dash, never 0, for visits that could not be read', () => {
    const report = buildAnalyticsReport({ period, pages, visits: null, signups: [{ firstPage: '/pricing', source: 'google.com', signups: 3, trials: 2, paying: 1 }] })
    const html = analyticsPage({ ...chrome, report })
    expect(html).toContain('Visits can&rsquo;t be loaded right now')
    expect(html).toContain('<span class="pu-ins-kpi-value">—</span><span class="pu-ins-kpi-label">Visits</span>')
    expect(html).toContain('<td class="pu-num">—</td><td class="pu-num">3</td><td class="pu-num">2</td><td class="pu-num">1</td>')
  })

  it('Analytics says so when the period has no data, and escapes what it shows', () => {
    expect(analyticsPage({ ...chrome, report: buildAnalyticsReport({ period, pages, visits: [], signups: [] }) })).toContain('No visits or sign-ups in the last 30 days.')
    const odd = buildAnalyticsReport({ period, pages, visits: [{ page: '<img src=x>', source: '<b>x</b>', count: 1 }], signups: [] })
    const html = analyticsPage({ ...chrome, report: odd })
    expect(html).not.toContain('<img src=x>')
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;')
  })

  it('the account menu shows Analytics only to people with access', () => {
    const report = buildAnalyticsReport({ period, pages, visits: [], signups: [] })
    const link = 'href="/dashboard/analytics"'
    expect(analyticsPage({ ...chrome, report })).toContain(link)
    expect(analyticsPage({ ...chrome, user: { ...user, role: 'member', canViewAnalytics: true }, report })).toContain(link)
    expect(analyticsPage({ ...chrome, user: { ...user, role: 'member' }, report })).not.toContain(link)
    expect(canSeeAnalytics({ role: 'member', canViewAnalytics: false })).toBe(false)
  })

  it('the admin page has a "Can see analytics" switch per member, and "Included" for an admin', () => {
    const member: User = { ...user, id: 'u_m', email: 'member@example.test', slug: 'member', name: 'Member', role: 'member' }
    const allowed: User = { ...member, id: 'u_a', email: 'allowed@example.test', slug: 'allowed', canViewAnalytics: true }
    const html = adminPage({ ...chrome, allUsers: [user, member, allowed], signups: { value: 'open', pinnedByEnv: false }, companyLogo: null, home: { mode: 'landing', title: '', intro: '', eventTypeIds: [], featuredId: null, website: '', contactEmail: '' }, traffic: null, trafficConfigured: false, homeChoices: [] })
    expect(html).toContain('Can see analytics')
    expect(html.match(/<span class="pu-muted">Included<\/span>/g)).toHaveLength(1)
    expect(html).toContain('action="/dashboard/admin/users/u_m/analytics"')
    expect(html).not.toContain('action="/dashboard/admin/users/u_admin/analytics"')
    const row = (id: string) => html.slice(html.indexOf(`/users/${id}/analytics`), html.indexOf(`/users/${id}/role`))
    expect(row('u_m')).not.toContain(' checked')
    expect(row('u_a')).toContain(' checked')
    expect(row('u_a')).toContain('name="csrf"')
  })
})
