/**
 * Visitor analytics (pt25): what counts as a visit, how the first page and
 * source are made safe and kept with a new account, and how the report adds up.
 */

import { describe, expect, it } from 'vitest'
import { isLikelyBot } from '../../src/core/domain/insights.js'
import {
  ANALYTICS_ROW_LIMIT,
  TRAFFIC_BAR_LIMIT,
  buildAnalyticsReport,
  buildTrafficReport,
  topRows,
  canSeeAnalytics,
  channelOf,
  cleanCountry,
  cleanSource,
  countsAsVisit,
  deviceClass,
  utcDay,
  visitorCode,
  type SiteTraffic,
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

  it('sorts by visits, the number the bars draw, and names pages and sources', () => {
    const r = buildAnalyticsReport({ period, pages, visits, signups })
    expect(r.byPage.map((x) => [x.label, x.path, x.visits, x.signups, x.trials, x.paying])).toEqual([
      ['Homepage', '/', 120, 5, 2, 0],
      ['Pricing', '/pricing', 57, 3, 2, 1],
      ['Unknown', undefined, 0, 4, 1, 0],
    ])
    expect(r.bySource.map((x) => [x.label, x.visits, x.signups, x.paying])).toEqual([
      ['Google', 120, 5, 0],
      ['Direct', 50, 0, 0],
      ['ChatGPT', 7, 3, 1],
      ['Unknown', 0, 4, 0],
    ])
    // Without visits, what is left decides: paying, then trials, then sign-ups.
    const unread = buildAnalyticsReport({ period, pages, visits: null, signups })
    expect(unread.bySource.map((x) => x.label)).toEqual(['ChatGPT', 'Google', 'Unknown'])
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

describe('channels', () => {
  it('puts every source in one of five: search, AI assistants, other sites, tagged links, direct', () => {
    const expected: Record<string, string[]> = {
      search: ['google.com', 'google.de', 'google.co.uk', 'news.google.com', 'bing.com', 'cn.bing.com', 'duckduckgo.com', 'search.yahoo.com', 'r.search.yahoo.com', 'ecosia.org', 'search.brave.com', 'startpage.com', 'yandex.ru', 'ya.ru', 'baidu.com', 'qwant.com', 'kagi.com', 'search.naver.com', 'search.seznam.cz', 'mojeek.com'],
      // An assistant counts by its tag as well: assistants tag their own links (`utm_source=chatgpt.com`).
      ai: ['chatgpt.com', 'chat.openai.com', 'chatgpt', 'claude.ai', 'claude', 'perplexity.ai', 'perplexity', 'gemini.google.com', 'gemini', 'copilot.microsoft.com', 'copilot.com', 'chat.mistral.ai', 'chat.deepseek.com', 'grok.com', 'x.ai', 'meta.ai', 'you.com', 'phind.com', 'poe.com', 'duck.ai'],
      // Everything else with a dot is a site: social sites, unknown sites, look-alikes, and our own booking pages.
      sites: ['linkedin.com', 'lnkd.in', 'old.reddit.com', 't.co', 'x.com', 'youtube.com', 'news.ycombinator.com', 'notgoogle.com', 'google.com.evil.example', 'mygoogle.de', 'openai.com', 'yahoo.com', 'brave.com', 'box.com', 'booking-page', 'other', 'unknown'],
      // A source without a dot can only be a campaign tag, a search engine's name included.
      tagged: ['newsletter', 'google', 'bing', 'linkedin', 'x', 'launch_2027', 'partner-a'],
      direct: ['direct'],
    }
    for (const [channel, sources] of Object.entries(expected)) for (const source of sources) expect(channelOf(source), source).toBe(channel)
  })

  it('adds visits and sign-ups up per channel, all five always there, in a fixed order', () => {
    const report = buildAnalyticsReport({
      period: { days: 30, until: Date.UTC(2027, 0, 1, 12) },
      pages,
      visits: [{ page: '/', source: 'google.com', count: 40 }, { page: '/pricing', source: 'google.de', count: 2 }, { page: '/', source: 'chatgpt.com', count: 7 }, { page: '/', source: 'newsletter', count: 5 }, { page: '/', source: 'direct', count: 3 }, { page: '/', source: 'booking-page', count: 1 }],
      signups: [{ firstPage: '/', source: 'google.com', signups: 2, trials: 1, paying: 1 }, { firstPage: '/', source: 'claude.ai', signups: 1, trials: 0, paying: 0 }],
    })
    expect(report.byChannel.map((r) => [r.label, r.visits, r.signups, r.paying])).toEqual([
      ['Search', 42, 2, 1],
      ['AI assistants', 7, 1, 0],
      ['Other sites', 1, 0, 0],
      ['Tagged links', 5, 0, 0],
      ['Direct', 3, 0, 0],
    ])
    expect(report.byChannel.reduce((n, r) => n + (r.visits ?? 0), 0)).toBe(report.totals.visits)
    const unread = buildAnalyticsReport({ period: { days: 7, until: 0 }, pages, visits: null, signups: [] })
    expect(unread.byChannel.map((r) => r.visits)).toEqual([null, null, null, null, null])
  })
})

describe('what is kept about a visitor', () => {
  const PHONE_AGENT = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
  const MAC_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36'

  it('is a device class, never the user agent', () => {
    expect(deviceClass(PHONE_AGENT)).toBe('phone')
    expect(deviceClass('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/145.0.0.0 Mobile Safari/537.36')).toBe('phone')
    expect(deviceClass('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1')).toBe('phone')
    expect(deviceClass(MAC_AGENT)).toBe('computer')
    expect(deviceClass('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0')).toBe('computer')
    for (const none of [null, undefined, '', '  ']) expect(deviceClass(none)).toBe('')
  })

  it('is a two-letter country code, or nothing', () => {
    expect(cleanCountry('DE')).toBe('DE')
    expect(cleanCountry(' de ')).toBe('DE')
    for (const none of [null, undefined, '', 'XX', 'T1', 'DEU', 'D', '<b>', 'D E']) expect(cleanCountry(none), String(none)).toBe('')
  })

  it('tells visitors apart by a code that is the same within a day’s salt and cannot be read back', async () => {
    const code = await visitorCode('salt-a', 'daybound.test', '203.0.113.7', MAC_AGENT)
    expect(code).toMatch(/^[0-9a-f]{64}$/)
    expect(await visitorCode('salt-a', 'daybound.test', '203.0.113.7', MAC_AGENT)).toBe(code)
    // Another day's salt, another address, another browser or another site: another code.
    expect(await visitorCode('salt-b', 'daybound.test', '203.0.113.7', MAC_AGENT)).not.toBe(code)
    expect(await visitorCode('salt-a', 'daybound.test', '203.0.113.8', MAC_AGENT)).not.toBe(code)
    expect(await visitorCode('salt-a', 'daybound.test', '203.0.113.7', PHONE_AGENT)).not.toBe(code)
    expect(await visitorCode('salt-a', 'other.test', '203.0.113.7', MAC_AGENT)).not.toBe(code)
    // The parts cannot run into each other.
    expect(await visitorCode('salt-a', 'daybound.test', '203.0.113.71', '')).not.toBe(await visitorCode('salt-a', 'daybound.test', '203.0.113.7', '1'))
    expect(code).not.toContain('203')
  })

  it('names a UTC day', () => {
    expect(utcDay(Date.UTC(2027, 0, 1, 23, 59, 59, 999))).toBe('2027-01-01')
    expect(utcDay(Date.UTC(2027, 0, 2))).toBe('2027-01-02')
  })
})

describe('the charts’ numbers', () => {
  const period = { days: 7 as const, until: Date.UTC(2027, 0, 7, 15) }
  const none: SiteTraffic = { visitsByDay: [], viewsByDay: [], viewsByPage: [], visitsByPlace: [], reachesBack: false }
  const build = (traffic: Partial<SiteTraffic>) => buildTrafficReport({ period, pages, traffic: { ...none, ...traffic } })

  it('gives every day of the period, also the days with nothing', () => {
    const report = build({ visitsByDay: [{ day: '2027-01-01', count: 3 }, { day: '2027-01-07', count: 5 }] })
    expect(report.days.map((d) => d.day)).toEqual(['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07'])
    expect(report.days.map((d) => d.visits)).toEqual([3, 0, 0, 0, 0, 0, 5])
    expect(report.visits).toBe(8)
  })

  it('sets each day against the same day of the period before, only when visits were already counted before that', () => {
    const visitsByDay = [{ day: '2026-12-25', count: 2 }, { day: '2026-12-31', count: 4 }, { day: '2027-01-01', count: 3 }, { day: '2027-01-07', count: 5 }, { day: '2026-12-24', count: 99 }]
    const back = build({ visitsByDay, reachesBack: true })
    expect(back.days.map((d) => d.before)).toEqual([2, 0, 0, 0, 0, 0, 4])
    expect(back.before).toBe(6)
    // Counting began inside the period before: it would read as growth, so nothing is compared.
    const short = build({ visitsByDay, reachesBack: false })
    expect(short.days.map((d) => d.before)).toEqual([null, null, null, null, null, null, null])
    expect(short.before).toBeNull()
    expect(short.visits).toBe(8)
  })

  it('adds up each day’s unique visitors, and leaves days before they were counted unknown, never 0', () => {
    const report = build({
      visitsByDay: [{ day: '2027-01-02', count: 9 }, { day: '2027-01-05', count: 4 }, { day: '2027-01-07', count: 6 }],
      viewsByDay: [{ day: '2027-01-05', views: 10, visitors: 3, coded: 10 }, { day: '2027-01-07', views: 12, visitors: 5, coded: 12 }],
    })
    expect(report.days.map((d) => d.visitors)).toEqual([null, null, null, null, 3, 0, 5])
    // The same person on the 5th and the 7th is in both days: the period is their sum.
    expect(report.visitors).toBe(8)
    expect(report.visitorsSince).toBe('2027-01-05')
    // Counted from the period's first day: no "since".
    expect(build({ viewsByDay: [{ day: '2027-01-01', views: 2, visitors: 2, coded: 2 }] }).visitorsSince).toBeNull()
    // No page view in the period at all: unknown when there were visits, 0 when there was nothing to count.
    expect(build({ visitsByDay: [{ day: '2027-01-02', count: 9 }] }).visitors).toBeNull()
    expect(build({ visitsByDay: [{ day: '2027-01-02', count: 9 }] }).pages).toBeNull()
    // Nothing at all, and no note of when counting began: unknown. With the note, a quiet period is 0.
    expect(build({}).visitors).toBeNull()
    expect(buildTrafficReport({ period, pages, traffic: none, countingSince: '2026-12-01' }).visitors).toBe(0)
  })

  it('shows a day from before counting began as not counted, for 7, 30 and 90 days, and a quiet day since then as 0', () => {
    for (const days of [7, 30, 90] as const) {
      const report = buildTrafficReport({
        period: { days, until: Date.UTC(2027, 0, 7, 15) },
        pages,
        // The first version counted visits from the 1st; the second version's job first ran on the 3rd.
        traffic: { ...none, visitsByDay: [{ day: '2027-01-01', count: 9 }, { day: '2027-01-04', count: 1 }], visitsByPlace: [{ country: '', device: '', count: 10 }] },
        countingSince: '2027-01-03',
      })
      expect(report.days).toHaveLength(days)
      expect(report.days.slice(-7).map((d) => d.visits), `${days}`).toEqual([9, 0, 0, 1, 0, 0, 0])
      expect(report.days.slice(0, -7).every((d) => d.visits === null), `${days}`).toBe(true)
      expect(report.visits).toBe(10)
      // Said only when some of the period's days are not counted.
      expect(report.visitsSince).toBe(days === 7 ? null : '2027-01-01')
      // Page views and unique visitors began with the job: unknown before, 0 on the quiet days since.
      expect(report.days.slice(-7).map((d) => d.visitors), `${days}`).toEqual([null, null, 0, 0, 0, 0, 0])
      expect(report.days.slice(0, -7).every((d) => d.visitors === null)).toBe(true)
      expect(report.visitors).toBe(0)
      expect(report.visitorsSince).toBe('2027-01-03')
      expect(report.viewsSince).toBe('2027-01-03')
      expect(report.pages).toEqual([])
      expect(report.before).toBeNull()
    }
  })

  it('goes by the noted day once old rows are gone: the first row left is not the day counting began', () => {
    const quarter = { days: 90 as const, until: Date.UTC(2027, 0, 7, 15) }
    const rows = { ...none, visitsByDay: [{ day: '2026-12-20', count: 3 }], viewsByDay: [{ day: '2026-12-20', views: 3, visitors: 2, coded: 3 }], viewsByPage: [{ page: '/', views: 3 }] }
    // Counting began half a year ago; the site was quiet, and everything older than 3 months is deleted.
    const kept = buildTrafficReport({ period: quarter, pages, traffic: rows, countingSince: '2026-06-01' })
    expect(kept.days.every((d) => d.visits !== null && d.visitors !== null)).toBe(true)
    expect(kept.days.filter((d) => d.visits !== 0).map((d) => [d.day, d.visits, d.visitors])).toEqual([['2026-12-20', 3, 2]])
    expect([kept.visitsSince, kept.visitorsSince, kept.viewsSince, kept.visitorsPartial]).toEqual([null, null, null, []])
    // With no note there are only the rows to go by.
    const bare = buildTrafficReport({ period: quarter, pages, traffic: rows })
    expect(bare.days.filter((d) => d.visits === null).length).toBe(bare.days.findIndex((d) => d.day === '2026-12-20'))
    expect([bare.visitsSince, bare.visitorsSince, bare.viewsSince]).toEqual(['2026-12-20', '2026-12-20', '2026-12-20'])
    // A row older than the note wins: the first version counted visits before the job first ran.
    const older = build({ visitsByDay: [{ day: '2027-01-02', count: 4 }] })
    expect(older.days.map((d) => d.visits)).toEqual([null, 4, 0, 0, 0, 0, 0])
    expect(buildTrafficReport({ period, pages, traffic: { ...none, visitsByDay: [{ day: '2027-01-02', count: 4 }] }, countingSince: '2027-01-05' }).days.map((d) => d.visits)).toEqual([null, 4, 0, 0, 0, 0, 0])
    // A visit from before the period before: every day of the period is counted.
    expect(build({ visitsByDay: [{ day: '2027-01-02', count: 4 }], reachesBack: true }).days.map((d) => d.visits)).toEqual([0, 4, 0, 0, 0, 0, 0])
    // Nothing to go by at all: today is counted, the days before are not known.
    expect(build({}).days.map((d) => d.visits)).toEqual([null, null, null, null, null, null, 0])
  })

  it('marks a day whose unique visitors may be too low: the day counting began, and a day with page views that got no code', () => {
    const report = buildTrafficReport({
      period,
      pages,
      traffic: {
        ...none,
        viewsByDay: [
          // The job first ran during the 3rd: the page views before it have no code.
          { day: '2027-01-03', views: 10, visitors: 4, coded: 6 },
          { day: '2027-01-04', views: 5, visitors: 5, coded: 5 },
          // One page view came without an address.
          { day: '2027-01-06', views: 8, visitors: 3, coded: 7 },
        ],
      },
      countingSince: '2027-01-03',
    })
    expect(report.days.map((d) => d.partial)).toEqual([false, false, true, false, false, true, false])
    expect(report.visitorsPartial).toEqual(['2027-01-03', '2027-01-06'])
    expect(report.visitors).toBe(12)
    // The first day is never a whole day, even when every page view on it has a code.
    const first = buildTrafficReport({ period, pages, traffic: { ...none, viewsByDay: [{ day: '2027-01-03', views: 6, visitors: 4, coded: 6 }] }, countingSince: '2027-01-03' })
    expect(first.visitorsPartial).toEqual(['2027-01-03'])
    // Counting began before the period and every page view has a code: nothing is marked.
    const whole = buildTrafficReport({ period, pages, traffic: { ...none, viewsByDay: [{ day: '2027-01-03', views: 6, visitors: 4, coded: 6 }] }, countingSince: '2026-12-01' })
    expect(whole.visitorsPartial).toEqual([])
    expect(whole.days.map((d) => d.visitors)).toEqual([0, 0, 4, 0, 0, 0, 0])
  })

  it('leaves a day unknown when none of its page views could be given a visitor code', () => {
    const report = build({
      visitsByDay: [{ day: '2027-01-03', count: 2 }, { day: '2027-01-04', count: 2 }, { day: '2027-01-05', count: 2 }],
      viewsByDay: [
        // Page views were counted, but no code could be made: the day's random value was missing.
        { day: '2027-01-03', views: 5, visitors: 0, coded: 0 },
        { day: '2027-01-04', views: 6, visitors: 4, coded: 6 },
        { day: '2027-01-05', views: 7, visitors: 0, coded: 0 },
      ],
      viewsByPage: [{ page: '/', views: 18 }],
    })
    expect(report.days.map((d) => d.visitors)).toEqual([null, null, null, 4, null, 0, 0])
    expect(report.visitors).toBe(4)
    expect(report.visitorsSince).toBe('2027-01-04')
    // Page views themselves are known from the 3rd.
    expect(report.pages).toEqual([{ key: '/', label: 'Homepage', path: '/', count: 18 }])
    expect(report.viewsSince).toBe('2027-01-03')
    // Page views but never a code: unknown, not 0.
    expect(build({ viewsByDay: [{ day: '2027-01-03', views: 5, visitors: 0, coded: 0 }] }).visitors).toBeNull()
  })

  it('ranks the most viewed pages by name, keeps a page that is no longer listed, and adds cut rows back as Other', () => {
    const report = build({
      viewsByDay: [{ day: '2027-01-07', views: 50, visitors: 5, coded: 50 }],
      viewsByPage: [{ page: '/', views: 10 }, { page: '/pricing', views: 30 }, { page: '/gone', views: 4 }],
    })
    expect(report.pages).toEqual([
      { key: '/pricing', label: 'Pricing', path: '/pricing', count: 30 },
      { key: '/', label: 'Homepage', path: '/', count: 10 },
      { key: '/gone', label: '/gone', count: 4 },
      { key: 'other', label: 'Other', count: 6 },
    ])
    const many = build({ viewsByDay: [{ day: '2027-01-07', views: 55, visitors: 5, coded: 55 }], viewsByPage: Array.from({ length: 10 }, (_, i) => ({ page: `/p${i}`, views: 10 - i })) })
    expect(many.pages).toHaveLength(TRAFFIC_BAR_LIMIT + 1)
    expect(many.pages!.at(-1)).toEqual({ key: 'other', label: 'Other', count: 3 })
    expect(many.pages!.reduce((n, r) => n + r.count, 0)).toBe(55)
  })

  it('shows a visit without a country or device as Unknown, last, and the bars add up to the visits', () => {
    const report = build({
      visitsByDay: [{ day: '2027-01-07', count: 20 }],
      visitsByPlace: [{ country: 'US', device: 'computer', count: 6 }, { country: 'DE', device: 'phone', count: 5 }, { country: 'DE', device: 'computer', count: 2 }, { country: '', device: '', count: 7 }, { country: 'XX', device: 'fridge', count: 0 }],
    })
    expect(report.countries).toEqual([
      { key: 'DE', label: 'Germany', count: 7 },
      { key: 'US', label: 'United States', count: 6 },
      { key: 'unknown', label: 'Unknown', count: 7 },
    ])
    expect(report.devices).toEqual([
      { key: 'phone', label: 'Phone', count: 5 },
      { key: 'computer', label: 'Computer', count: 8 },
      { key: 'unknown', label: 'Unknown', count: 7 },
    ])
    for (const bars of [report.countries, report.devices]) expect(bars.reduce((n, r) => n + r.count, 0)).toBe(20)
  })
})

describe('the stream', () => {
  const period = { days: 7 as const, until: Date.UTC(2027, 0, 1, 12) }

  it('writes a visit with the same columns as a view, under the index "site", with no address, agent or identifier', () => {
    const points: AnalyticsEngineDataPoint[] = []
    const insights = createAnalyticsEngineInsights({ dataset: { writeDataPoint: (p?: AnalyticsEngineDataPoint) => void points.push(p!) }, datasetName: 'ds' })
    insights.recordSiteVisit({ firstPage: '/pricing', source: 'google.com' })
    insights.recordSiteVisit({ firstPage: '/pricing', source: 'google.com' }, { country: 'DE', device: 'phone' })
    // The first nine columns are the first version's, in place: its rows and its queries read the same.
    expect(points).toEqual([
      { blobs: ['site_visit', '/pricing', '', '', 'google.com', '', '', '', '0', '', ''], doubles: [1], indexes: ['site'] },
      { blobs: ['site_visit', '/pricing', '', '', 'google.com', '', '', '', '0', 'DE', 'phone'], doubles: [1], indexes: ['site'] },
    ])
  })

  it('writes a page view with its page, country, device class and whether it is the visitor’s first of the day: no code, address or agent', () => {
    const points: AnalyticsEngineDataPoint[] = []
    const insights = createAnalyticsEngineInsights({ dataset: { writeDataPoint: (p?: AnalyticsEngineDataPoint) => void points.push(p!) }, datasetName: 'ds' })
    insights.recordSiteView({ page: '/pricing', country: 'DE', device: 'computer', coded: true, newVisitor: true })
    insights.recordSiteView({ page: '/', country: '', device: '', coded: true, newVisitor: false })
    insights.recordSiteView({ page: '/', country: '', device: '', coded: false, newVisitor: false })
    expect(points).toEqual([
      { blobs: ['site_view', '/pricing', '', '', '', '', '', '', '0', 'DE', 'computer'], doubles: [1, 1, 1], indexes: ['site'] },
      { blobs: ['site_view', '/', '', '', '', '', '', '', '0', '', ''], doubles: [1, 0, 1], indexes: ['site'] },
      { blobs: ['site_view', '/', '', '', '', '', '', '', '0', '', ''], doubles: [1, 0, 0], indexes: ['site'] },
    ])
    // Within Analytics Engine's limits: 20 blobs, 20 doubles, 1 index.
    for (const p of points) expect([p.blobs!.length <= 20, p.doubles!.length <= 20, p.indexes!.length]).toEqual([true, true, 1])
    const broken = createAnalyticsEngineInsights({ dataset: { writeDataPoint: () => { throw new Error('down') } }, datasetName: 'ds' })
    expect(() => broken.recordSiteView({ page: '/', country: '', device: '', coded: true, newVisitor: true })).not.toThrow()
    expect(() => createAnalyticsEngineInsights({ datasetName: 'ds' }).recordSiteView({ page: '/', country: '', device: '', coded: true, newVisitor: true })).not.toThrow()
  })

  it('reads the charts’ numbers from the "site" index, weighting every count, and never counts distinct values', async () => {
    const queries: string[] = []
    const fetch = (async (_url: unknown, init?: RequestInit) => {
      const q = String(init?.body)
      queries.push(q)
      const data = q.includes('double2')
        ? [{ day: '2027-01-01 00:00:00', views: '9', visitors: 4, coded: '8' }]
        : q.includes('blob2 AS page')
          ? [{ page: '/pricing', n: '6' }, { page: '/', n: 3 }]
          : q.includes('blob10 AS country')
            ? [{ country: 'DE', device: 'phone', n: '2' }, { country: '', device: '', n: 5 }]
            : q.includes('GROUP BY day')
              ? [{ day: '2026-12-31 00:00:00', n: '3' }, { day: '2027-01-01 00:00:00', n: 4 }]
              : [{ n: '12' }]
      return new Response(JSON.stringify({ data }))
    }) as typeof globalThis.fetch
    const insights = createAnalyticsEngineInsights({ datasetName: 'ds', accountId: 'acc', apiToken: 'tok', fetch })
    expect(await insights.siteTraffic(period)).toEqual({
      visitsByDay: [{ day: '2026-12-31', count: 3 }, { day: '2027-01-01', count: 4 }],
      viewsByDay: [{ day: '2027-01-01', views: 9, visitors: 4, coded: 8 }],
      viewsByPage: [{ page: '/pricing', views: 6 }, { page: '/', views: 3 }],
      visitsByPlace: [{ country: 'DE', device: 'phone', count: 2 }, { country: '', device: '', count: 5 }],
      reachesBack: true,
    })
    expect(queries).toHaveLength(5)
    for (const q of queries) {
      expect(q).toContain("index1 = 'site'")
      expect(q).toContain('_sample_interval')
      expect(q).not.toMatch(/distinct/i)
    }
    expect(queries.filter((q) => q.includes("blob1 = 'site_view'"))).toHaveLength(2)
    expect(queries.some((q) => q.includes('SUM(_sample_interval * double2) AS visitors, SUM(_sample_interval * double3) AS coded'))).toBe(true)
    // The period before is read with the period: 7 days, and the 7 before them.
    const before = Date.UTC(2026, 11, 19) / 1000
    expect(queries.some((q) => q.includes(`timestamp >= toDateTime(${before}) AND timestamp < toDateTime(${period.until / 1000})`))).toBe(true)
    expect(queries.some((q) => q.includes(`timestamp < toDateTime(${before}) AND index1`))).toBe(true)
  })

  it('returns null when the charts’ numbers cannot be read: no token, or one query failed', async () => {
    expect(await createAnalyticsEngineInsights({ datasetName: 'ds' }).siteTraffic(period)).toBeNull()
    let calls = 0
    const flaky = (async () => ((calls += 1) === 3 ? new Response('no', { status: 500 }) : new Response(JSON.stringify({ data: [] })))) as unknown as typeof globalThis.fetch
    expect(await createAnalyticsEngineInsights({ datasetName: 'ds', accountId: 'acc', apiToken: 'tok', fetch: flaky }).siteTraffic(period)).toBeNull()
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

  const traffic: SiteTraffic = {
    visitsByDay: [{ day: '2026-12-30', count: 700 }, { day: '2027-01-01', count: 534 }, { day: '2026-11-30', count: 90 }],
    viewsByDay: [{ day: '2027-01-01', views: 40, visitors: 12, coded: 40 }],
    viewsByPage: [{ page: '/pricing', views: 30 }, { page: '/gone', views: 10 }],
    visitsByPlace: [{ country: 'DE', device: 'phone', count: 300 }, { country: 'US', device: 'computer', count: 234 }, { country: '', device: '', count: 700 }],
    reachesBack: true,
  }
  const signups = [{ firstPage: '/pricing', source: 'google.com', signups: 3, trials: 2, paying: 1 }, { firstPage: 'unknown', source: 'unknown', signups: 1, trials: 0, paying: 0 }]

  it('Analytics shows the totals, every chart with its numbers as text, the source table and the notes', () => {
    const report = buildAnalyticsReport({ period, pages, visits: [{ page: '/pricing', source: 'google.com', count: 1234 }], signups })
    const html = analyticsPage({ ...chrome, report, traffic: buildTrafficReport({ period, pages, traffic }) })
    for (const text of [
      'Visits per day', 'Unique visitors per day', 'Channels', 'Sources', 'Steps', 'First pages and the sign-ups they bring', 'Most viewed pages', 'Countries', 'Phone or computer',
      'Visits', 'Sign-ups', 'Trials', 'Paying', '1,234', 'Pricing', '/pricing', 'Google', 'Unknown', 'Search', 'AI assistants', 'Other sites', 'Tagged links', 'Direct',
      'Germany', 'United States', 'Phone', 'Computer', 'Show the numbers', 'Direct: no referring site', 'from before this page went live aren&rsquo;t included',
    ]) expect(html, text).toContain(text)
    expect(html).toContain('<a href="/dashboard/analytics?days=30" aria-current="page">30 days</a>')
    expect(html).toContain('<span class="pu-ins-kpi-value">1,234</span><span class="pu-ins-kpi-label">Visits</span><span class="db-ins-also">1,271% more than in the 30 days before</span>')
    expect(html).toContain('<span class="pu-ins-kpi-value">12</span><span class="pu-ins-kpi-label">Unique visitors</span><span class="db-ins-also">Counted since 01.01.2027. 01.01.2027 is incomplete</span>')
    // Each line chart's days are in a table under it; a day before unique visitors were counted says so.
    expect(html).toContain('<tr><th scope="row">30.12.2026</th><td class="pu-num">90</td><td class="pu-num">700</td></tr>')
    expect(html).toContain('<tr><th scope="row">30.12.2026</th><td class="pu-num">Not counted</td></tr>')
    // The day unique visitors began is not a whole day: the number says so, in the table, the read-out and under the chart.
    expect(html).toContain('<tr><th scope="row">01.01.2027</th><td class="pu-num">12 <span class="pu-muted">incomplete</span></td></tr>')
    expect(html).toContain('<strong>12</strong> visitors, incomplete</span>')
    expect(html).toContain('Unique visitors are counted since 01.01.2027. Earlier days are not counted, which is not the same as none.')
    expect(html).toContain('01.01.2027 is incomplete: unique visitors could not be counted for the whole day, so the real number may be higher.')
    // Visits reach back before the period before: every day is counted, so nothing is said about a start.
    expect(html).not.toContain('Visits are counted since')
    // The channel text says what the code does with a tag that is an address or an assistant's name.
    expect(html).toContain('Tagged links: a campaign tag that is a word and not an address, such as newsletter or google, unless it names an AI assistant.')
    expect(channelOf('google.com')).toBe('search')
    expect(channelOf('google')).toBe('tagged')
    expect(channelOf('chatgpt')).toBe('ai')
    expect(channelOf('chatgpt.com')).toBe('ai')
    expect(channelOf('example.com')).toBe('sites')
    // Counts, not people followed: the wording says so, and nothing claims a rate or a drop-off.
    expect(html).toContain('Each step is a count for these 30 days, not the same people followed from one step to the next.')
    expect(html).toContain('The same person counts once on a day and again on another day, so a period shows its days added up.')
    const body = html.slice(html.indexOf('<section class="db-insights'), html.indexOf('</main>'))
    expect(body.length).toBeGreaterThan(1000)
    expect(body).not.toMatch(/drop|conversion rate|funnel|completion|completed/i)
    expect(html).not.toContain('can&rsquo;t be loaded')
    expect(html).not.toContain('admin@example.test</td>')
    // No chart library and no script of the page's own.
    expect(body).not.toMatch(/<script|<canvas|chart\.js|d3\b/i)
  })

  it('every list that counts visits adds up to the Visits total, with rows from before and after the second version mixed', () => {
    // 11 first pages, 12 countries, every channel; 40 visits are first-version rows with no country or device.
    const firstPages = Array.from({ length: 11 }, (_, i) => `/p${i}`)
    const sources = ['google.com', 'chatgpt.com', 'linkedin.com', 'newsletter', 'direct', 'booking-page']
    const visits = firstPages.flatMap((page, i) => sources.map((source, j) => ({ page, source, count: 1 + ((i * 7 + j * 3) % 9) })))
    const total = visits.reduce((n, v) => n + v.count, 0)
    const countries = ['DE', 'US', 'GB', 'NL', 'FR', 'AT', 'CH', 'ES', 'CA', 'SE', 'PL', 'IT']
    const visitsByPlace = [{ country: '', device: '', count: 40 }, { country: 'DE', device: '', count: 3 }, { country: '', device: 'phone', count: 2 }]
    let left = total - 45
    countries.forEach((country, i) => {
      const count = i === countries.length - 1 ? left : Math.floor(left / 3)
      left -= count
      visitsByPlace.push({ country, device: i % 2 ? 'phone' : 'computer', count })
    })
    const mixed: SiteTraffic = { visitsByDay: [{ day: '2026-12-30', count: 40 }, { day: '2027-01-01', count: total - 40 }], viewsByDay: [{ day: '2027-01-01', views: 500, visitors: 90, coded: 500 }], viewsByPage: [{ page: '/p0', views: 500 }], visitsByPlace, reachesBack: false }
    const report = buildAnalyticsReport({ period, pages, visits, signups: [] })
    const charts = buildTrafficReport({ period, pages, traffic: mixed })
    expect(report.totals.visits).toBe(total)
    expect(charts.visits).toBe(total)
    const sum = (rows: Array<{ visits?: number | null; count?: number }>) => rows.reduce((n, r) => n + (r.visits ?? r.count ?? 0), 0)
    for (const [name, rows] of Object.entries({ channels: report.byChannel, sources: report.bySource, firstPages: report.byPage, firstPageBars: topRows(report.byPage), countries: charts.countries, devices: charts.devices, days: charts.days })) expect(sum(rows), name).toBe(total)
    expect(topRows(report.byPage)).toHaveLength(TRAFFIC_BAR_LIMIT + 1)
    expect(charts.countries.at(-1)).toEqual({ key: 'unknown', label: 'Unknown', count: 42 })
    expect(charts.devices.at(-1)).toEqual({ key: 'unknown', label: 'Unknown', count: 43 })
    // And what the page prints adds up too: the first number of every row of each bar table.
    const html = analyticsPage({ ...chrome, report, traffic: charts })
    const printed = (id: string): number[] => {
      const card = html.slice(html.indexOf(`aria-labelledby="${id}"`))
      const table = card.slice(0, card.indexOf('</table>'))
      return [...table.matchAll(/<\/td>\s+<td class="pu-num">([\d,]+)<\/td>/g)].map((m) => Number(m[1]!.replace(/,/g, '')))
    }
    for (const id of ['an-channels', 'an-pages', 'an-countries']) expect(printed(id).reduce((n, v) => n + v, 0), id).toBe(total)
    const parts = [...html.slice(html.indexOf('an-split-list')).matchAll(/<strong>([\d,]+)<\/strong>/g)].map((m) => Number(m[1]!.replace(/,/g, '')))
    expect(parts.reduce((n, v) => n + v, 0)).toBe(total)
    expect(html).toContain(`<span class="pu-ins-kpi-value">${total.toLocaleString('en-US')}</span><span class="pu-ins-kpi-label">Visits</span>`)
    // Every bar list runs from most visits to fewest, with Other and Unknown after the named rows.
    for (const id of ['an-pages', 'an-countries']) {
      const named = printed(id).slice(0, TRAFFIC_BAR_LIMIT)
      expect(named, id).toEqual([...named].sort((a, b) => b - a))
    }
    const sourceRows = [...html.slice(html.indexOf('>Sources</h3>')).matchAll(/<\/td>\s+<td class="pu-num">([\d,]+)<\/td><td/g)].slice(0, 6).map((m) => Number(m[1]))
    expect(sourceRows).toEqual([...sourceRows].sort((a, b) => b - a))
  })

  it('Analytics compares with the period before only when the data reaches back, and says why when it does not', () => {
    const report = buildAnalyticsReport({ period, pages, visits: [{ page: '/pricing', source: 'google.com', count: 1234 }], signups: [] })
    const html = analyticsPage({ ...chrome, report, traffic: buildTrafficReport({ period, pages, traffic: { ...traffic, reachesBack: false } }) })
    expect(html).toContain('No comparison with the 30 days before: visits weren&rsquo;t counted for all of them.')
    expect(html).not.toContain('than in the 30 days before')
    expect(html).not.toContain('an-legend')
    expect(html).toContain('<span class="pu-ins-kpi-value">1,234</span><span class="pu-ins-kpi-label">Visits</span></li>')
  })

  it('Analytics marks the unique visitors total as incomplete when a day since counting began has page views but no visitor code', () => {
    const p = { days: 7 as const, until: Date.UTC(2027, 0, 7, 15) }
    const report = buildAnalyticsReport({ period: p, pages, visits: [{ page: '/pricing', source: 'google.com', count: 10 }], signups: [] })
    const views = (rows: SiteTraffic['viewsByDay']) => buildTrafficReport({ period: p, pages, traffic: { visitsByDay: [{ day: '2027-01-04', count: 10 }], viewsByDay: rows, viewsByPage: [{ page: '/pricing', views: 9 }], visitsByPlace: [], reachesBack: true }, countingSince: '2026-12-01' })
    // The 5th had page views, and the day's random value was missing: no code, so no number for that day.
    const one = views([{ day: '2027-01-04', views: 5, visitors: 4, coded: 5 }, { day: '2027-01-05', views: 4, visitors: 0, coded: 0 }])
    expect(one.visitorsMissing).toEqual(['2027-01-05'])
    expect(one.visitorsPartial).toEqual([])
    expect(one.visitors).toBe(4)
    const html = analyticsPage({ ...chrome, report, traffic: one })
    expect(html).toContain('<span class="pu-ins-kpi-value">4</span><span class="pu-ins-kpi-label">Unique visitors</span><span class="db-ins-also">Each day&rsquo;s visitors, added up. Incomplete total: 05.01.2027 is not counted</span>')
    expect(html).toContain('05.01.2027 is not counted: no page view on that day could be matched to a visitor. The total leaves it out, so it is incomplete.')
    expect(html).toContain('<tr><th scope="row">05.01.2027</th><td class="pu-num">Not counted</td></tr>')
    // Two such days.
    const two = views([{ day: '2027-01-03', views: 2, visitors: 0, coded: 0 }, { day: '2027-01-04', views: 5, visitors: 4, coded: 5 }, { day: '2027-01-05', views: 4, visitors: 0, coded: 0 }])
    expect(two.visitorsMissing).toEqual(['2027-01-03', '2027-01-05'])
    const both = analyticsPage({ ...chrome, report, traffic: two })
    expect(both).toContain('Incomplete total: 2 days are not counted')
    expect(both).toContain('2 days are not counted: no page view on them could be matched to a visitor. The total leaves them out, so it is incomplete.')
    // A day that may be too low as well: the card keeps to one reason, the weightier one; the chart spells out both.
    const mixed = analyticsPage({ ...chrome, report, traffic: views([{ day: '2027-01-04', views: 5, visitors: 3, coded: 4 }, { day: '2027-01-05', views: 4, visitors: 0, coded: 0 }]) })
    expect(mixed).toContain('<span class="db-ins-also">Each day&rsquo;s visitors, added up. Incomplete total: 05.01.2027 is not counted</span>')
    expect(mixed).toContain('04.01.2027 is incomplete: unique visitors could not be counted for the whole day, so the real number may be higher.')
    expect(mixed).toContain('05.01.2027 is not counted: no page view on that day could be matched to a visitor.')
    // Days before counting began are not part of this: "Counted since" covers them. Whole days say nothing.
    expect(buildTrafficReport({ period: p, pages, traffic: { visitsByDay: [], viewsByDay: [{ day: '2027-01-04', views: 5, visitors: 4, coded: 5 }], viewsByPage: [], visitsByPlace: [], reachesBack: false }, countingSince: '2027-01-04' }).visitorsMissing).toEqual([])
    const whole = analyticsPage({ ...chrome, report, traffic: views([{ day: '2027-01-04', views: 5, visitors: 4, coded: 5 }]) })
    expect(whole).not.toContain('Incomplete total')
    expect(whole).not.toContain('is not counted:')
  })

  it('Analytics shows the days before counting began as not counted, never 0, and says from which day visits count', () => {
    for (const days of [7, 30, 90] as const) {
      const p = { days, until: Date.UTC(2027, 0, 3, 15) }
      const report = buildAnalyticsReport({ period: p, pages, visits: [{ page: '/pricing', source: 'google.com', count: 10 }], signups: [] })
      // Counting began on 01.01.2027; the 2nd had no visit.
      const charts = buildTrafficReport({
        period: p,
        pages,
        traffic: { visitsByDay: [{ day: '2027-01-01', count: 9 }, { day: '2027-01-03', count: 1 }], viewsByDay: [{ day: '2027-01-02', views: 4, visitors: 2, coded: 3 }, { day: '2027-01-03', views: 2, visitors: 1, coded: 1 }], viewsByPage: [{ page: '/pricing', views: 6 }], visitsByPlace: [{ country: 'DE', device: 'phone', count: 10 }], reachesBack: false },
        countingSince: '2027-01-02',
      })
      const html = analyticsPage({ ...chrome, report, traffic: charts })
      expect(html, `${days}`).toContain('Visits are counted since 01.01.2027. Earlier days are not counted, which is not the same as none.')
      expect(html).toContain('<span class="pu-ins-kpi-label">Visits</span><span class="db-ins-also">Counted since 01.01.2027</span>')
      // 31.12.2026 was not counted; 02.01.2027 was, and had none.
      expect(html).toContain('<tr><th scope="row">31.12.2026</th><td class="pu-num">Not counted</td></tr>')
      expect(html).toContain('<tr><th scope="row">01.01.2027</th><td class="pu-num">9</td></tr>')
      expect(html).toContain('<tr><th scope="row">02.01.2027</th><td class="pu-num">0</td></tr>')
      expect(html).toContain('<strong>Not counted</strong></span>')
      // Every day before the 1st is "Not counted" in the visits table, and every day before the 2nd in the visitors table.
      expect(html.match(/<td class="pu-num">Not counted<\/td>/g)).toHaveLength(2 * (days - 3) + 1)
      // The line is drawn only over the counted days.
      const line = html.match(/<polyline class="an-line" points="([^"]+)"/)
      expect(line?.[1]?.split(' ')).toHaveLength(3)
      // Two days may be too low: the first one, and one with a page view that got no code.
      expect(html).toContain('2 days are incomplete, marked in the numbers below: unique visitors could not be counted for the whole day, so the real number may be higher.')
      expect(html).toContain('<tr><th scope="row">02.01.2027</th><td class="pu-num">2 <span class="pu-muted">incomplete</span></td></tr>')
      expect(html).toContain('Page views are counted since 02.01.2027.')
    }
  })

  it('Analytics shows unique visitors and page views as not counted, never 0, for days before the second version', () => {
    const old: SiteTraffic = { ...traffic, viewsByDay: [], viewsByPage: [] }
    const report = buildAnalyticsReport({ period, pages, visits: [{ page: '/pricing', source: 'google.com', count: 1234 }], signups: [] })
    const html = analyticsPage({ ...chrome, report, traffic: buildTrafficReport({ period, pages, traffic: old }) })
    expect(html).toContain('<span class="pu-ins-kpi-value">—</span><span class="pu-ins-kpi-label">Unique visitors</span><span class="db-ins-also">Not counted yet in these days</span>')
    expect(html).toContain('Unique visitors weren&rsquo;t counted yet in these days.')
    expect(html).toContain('Page views weren&rsquo;t counted yet in these days.')
    expect(html).not.toContain('<span class="pu-ins-kpi-value">0</span><span class="pu-ins-kpi-label">Unique visitors</span>')
  })

  it('Analytics shows a dash, never 0, for visits that could not be read, and leaves out the charts that need them', () => {
    const report = buildAnalyticsReport({ period, pages, visits: null, signups: [{ firstPage: '/pricing', source: 'google.com', signups: 3, trials: 2, paying: 1 }] })
    const html = analyticsPage({ ...chrome, report, traffic: null })
    expect(html).toContain('Visits can&rsquo;t be loaded right now')
    expect(html).toContain('<span class="pu-ins-kpi-value">—</span><span class="pu-ins-kpi-label">Visits</span>')
    expect(html).toContain('<span class="pu-ins-kpi-value">—</span><span class="pu-ins-kpi-label">Unique visitors</span>')
    expect(html).toContain('<td class="pu-num">—</td><td class="pu-num">3</td><td class="pu-num">2</td><td class="pu-num">1</td>')
    for (const gone of ['Visits per day', 'Most viewed pages', 'Countries', 'Phone or computer', 'an-line']) expect(html, gone).not.toContain(gone)
    // The steps still show what is known.
    expect(html).toContain('<th scope="row">Visits</th>')
    expect(html).toContain('<th scope="row">Sign-ups</th>')
    // Visits read, charts not: the tables stay, and the page says which part is missing.
    const half = analyticsPage({ ...chrome, report: buildAnalyticsReport({ period, pages, visits: [{ page: '/pricing', source: 'direct', count: 5 }], signups: [] }), traffic: null })
    expect(half).toContain('The charts can&rsquo;t be loaded right now. The tables are shown.')
    expect(half).not.toContain('Visits can&rsquo;t be loaded')
  })

  it('Analytics says so when the period has no data, and escapes what it shows', () => {
    const none: SiteTraffic = { visitsByDay: [], viewsByDay: [], viewsByPage: [], visitsByPlace: [], reachesBack: false }
    expect(analyticsPage({ ...chrome, traffic: null, report: buildAnalyticsReport({ period, pages, visits: [], signups: [] }) })).toContain('No visits or sign-ups in the last 30 days.')
    expect(analyticsPage({ ...chrome, traffic: buildTrafficReport({ period, pages, traffic: none }), report: buildAnalyticsReport({ period, pages, visits: [], signups: [] }) })).toContain('No visits or sign-ups in the last 30 days.')
    const odd = buildAnalyticsReport({ period, pages, visits: [{ page: '<img src=x>', source: '<b>x</b>', count: 1 }], signups: [] })
    const html = analyticsPage({ ...chrome, report: odd, traffic: buildTrafficReport({ period, pages, traffic: { ...none, visitsByDay: [{ day: '2027-01-01', count: 1 }], viewsByDay: [{ day: '2027-01-01', views: 1, visitors: 1, coded: 1 }], viewsByPage: [{ page: '<i>p</i>', views: 1 }], visitsByPlace: [{ country: '<u>', device: '<s>', count: 1 }] } }) })
    expect(html).not.toContain('<img src=x>')
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;')
    expect(html).toContain('&lt;i&gt;p&lt;/i&gt;')
    expect(html).not.toMatch(/<u>|<s>|<i>p/)
  })

  it('the account menu shows Analytics only to people with access', () => {
    const report = buildAnalyticsReport({ period, pages, visits: [], signups: [] })
    const link = 'href="/dashboard/analytics"'
    expect(analyticsPage({ ...chrome, report, traffic: null })).toContain(link)
    expect(analyticsPage({ ...chrome, user: { ...user, role: 'member', canViewAnalytics: true }, report, traffic: null })).toContain(link)
    expect(analyticsPage({ ...chrome, user: { ...user, role: 'member' }, report, traffic: null })).not.toContain(link)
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
