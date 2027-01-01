import { describe, expect, it } from 'vitest'
import type { EventType, User } from '../../src/core/domain/types.js'
import { buildInsightsReport, periodStart, type InsightsViews } from '../../src/core/domain/insights.js'
import { buildInsightsPage, previousPeriod, previousViewsKept, sourceRows, SOURCE_ROWS, type BookingOutcome } from '../../src/core/domain/insights-page.js'
import { createAnalyticsEngineInsights } from '../../src/adapters/insights/analytics-engine.js'
import { insightsPage, type InsightsPageData } from '../../src/http/pages/insights-page.js'

const at = (iso: string) => Date.parse(`${iso}Z`)

function eventType(patch: Partial<EventType>): EventType {
  return {
    id: 'et_1', ownerUserId: 'u_1', ownerTeamId: null, schedulingType: 'personal', slug: 'intro', title: 'Intro call', description: '',
    durationMinutes: 30, slotIntervalMinutes: null, bufferBeforeMinutes: 0, bufferAfterMinutes: 0, minNoticeMinutes: 60, maxHorizonDays: 60,
    maxPerDay: null, locationType: 'google_meet', locationValue: null, questions: [], active: true, createdAt: 0, scheduleId: null, ...patch,
  }
}

const now = at('2027-01-01T14:06:00')
const types = [
  { eventType: eventType({ id: 'et_1', title: 'Intro call' }), ownerName: 'Maya' },
  { eventType: eventType({ id: 'et_2', title: 'Strategy session' }), ownerName: 'Maya' },
]
const outcome = (eventTypeId: string, start: string, kept = true, count = 1): BookingOutcome => ({ eventTypeId, startUtc: at(start), kept, count })
const view = (eventTypeId: string, kind: 'page_view' | 'confirm_view', count: number) => ({ eventTypeId, day: '2026-12-10', kind, count })
const booked = (eventTypeId: string, n: number) => ({ eventTypeId, day: '2026-12-10', booked: n, cancelled: 0, rescheduled: 0 })

function report(patch: Partial<Parameters<typeof buildInsightsPage>[0]> = {}) {
  return buildInsightsPage({
    period: { days: 30, until: now },
    timeZone: 'Europe/Berlin',
    eventTypes: types,
    bookings: [booked('et_1', 4), booked('et_2', 1)],
    outcomes: [outcome('et_1', '2026-12-08T09:00'), outcome('et_1', '2026-12-10T13:00'), outcome('et_1', '2026-12-17T09:00', false), outcome('et_1', '2026-12-22T10:00'), outcome('et_2', '2026-12-21T13:00')],
    views: { daily: [view('et_1', 'page_view', 40), view('et_1', 'confirm_view', 10), view('et_2', 'page_view', 10)], sources: [{ source: 'linkedin.com', count: 12 }, { source: '', count: 38 }] },
    before: { outcomes: [outcome('et_1', '2026-11-12T09:00'), outcome('et_1', '2026-11-24T09:00', false)], views: { daily: [view('et_1', 'page_view', 25)], sources: [] } },
    ...patch,
  })
}

describe('the period before', () => {
  it('is the same number of days directly before, up to the same time of day', () => {
    const period = { days: 30 as const, until: now }
    const before = previousPeriod(period)
    expect(before).toEqual({ days: 30, until: at('2026-12-02T14:06:00') })
    expect(periodStart(period)).toBe(at('2026-12-03T00:00:00'))
    expect(periodStart(before)).toBe(at('2026-11-03T00:00:00'))
    // Both windows are equally long: a half-finished today meets the same half of a day.
    expect(before.until - periodStart(before)).toBe(period.until - periodStart(period))
  })

  it('has views to compare with at 7 and 30 days, not at 90: they are kept for about 3 months', () => {
    expect(previousViewsKept({ days: 7, until: now })).toBe(true)
    expect(previousViewsKept({ days: 30, until: now })).toBe(true)
    expect(previousViewsKept({ days: 90, until: now })).toBe(false)
  })
})

describe('the numbers', () => {
  it('keeps booked, views and conversion exactly as the overview has them, and adds kept beside them', () => {
    const r = report()
    const overview = buildInsightsReport({ period: r.period, eventTypes: types, bookings: [booked('et_1', 4), booked('et_2', 1)], views: { daily: [view('et_1', 'page_view', 40), view('et_1', 'confirm_view', 10), view('et_2', 'page_view', 10)], sources: [] } })
    expect(r.base.totals).toEqual(overview.totals)
    expect(r.base.totals).toMatchObject({ views: 50, booked: 5, conversion: 0.1 })
    // Kept: the booking whose latest version is cancelled is booked, not kept.
    expect(r.kept).toBe(4)
    expect(r.rows.map((x) => [x.eventType.id, x.views, x.booked, x.kept, x.conversion])).toEqual([
      ['et_1', 40, 4, 3, 0.1],
      ['et_2', 10, 1, 1, 0.1],
    ])
  })

  it('steps: each with its count and its share of the step before', () => {
    expect(report().steps).toEqual([
      { key: 'views', count: 50, share: null },
      { key: 'confirms', count: 10, share: 0.2 },
      { key: 'booked', count: 5, share: 0.5 },
    ])
  })

  it('steps: a later step that is larger never shows more than 100%, and nothing divides by zero', () => {
    // Three bookings through an assistant: five booked, two picked a time on the page.
    const over = report({ views: { daily: [view('et_1', 'page_view', 1), view('et_1', 'confirm_view', 2)], sources: [] } })
    expect(over.steps.map((s) => s.share)).toEqual([null, 1, 1])
    expect(over.base.totals.conversion).toBe(1)
    const none = report({ views: { daily: [], sources: [] } })
    expect(none.steps.map((s) => [s.count, s.share])).toEqual([[0, null], [0, null], [5, null]])
    for (const s of [...over.steps, ...none.steps]) if (s.share !== null) expect(s.share).toBeLessThanOrEqual(1)
  })

  it('compares views, booked and kept with the period before', () => {
    const c = report().compare
    expect(c.views).toEqual({ now: 50, before: 25, change: 1 })
    expect(c.booked).toEqual({ now: 5, before: 2, change: 1.5 })
    expect(c.kept).toEqual({ now: 4, before: 1, change: 3 })
  })

  it('gives counts, not a percentage, when the earlier value is 0', () => {
    const c = report({ before: { outcomes: [], views: { daily: [], sources: [] } } }).compare
    expect(c.views).toEqual({ now: 50, before: 0, change: null })
    expect(c.booked).toEqual({ now: 5, before: 0, change: null })
    expect(c.kept).toEqual({ now: 4, before: 0, change: null })
  })

  it('has no comparison for views at 90 days, even when earlier views are handed in', () => {
    const c = report({ period: { days: 90, until: now } }).compare
    expect(c.views).toEqual({ now: 50, before: null, change: null, missing: 'expired' })
    expect(c.booked.before).toBe(2)
  })

  it('shows no views, and no 0 in their place, when they cannot be read; bookings stay', () => {
    const r = report({ views: null, before: { outcomes: [outcome('et_1', '2026-11-12T09:00')], views: null } })
    expect(r.hasViews).toBe(false)
    expect(r.steps).toEqual([{ key: 'views', count: null, share: null }, { key: 'confirms', count: null, share: null }, { key: 'booked', count: 5, share: null }])
    expect(r.compare.views).toEqual({ now: null, before: null, change: null, missing: 'unreadable' })
    expect(r.compare.booked).toEqual({ now: 5, before: 1, change: 4 })
    expect(r.sources).toBeNull()
    expect(r.rows[0]!.conversion).toBeNull()
    expect(r.kept).toBe(4)
    // Current views readable, earlier ones not: still no false rise.
    expect(report({ before: { outcomes: [], views: null } }).compare.views).toEqual({ now: 50, before: null, change: null, missing: 'unreadable' })
  })

  it('leaves out bookings and views of event types that are not in scope', () => {
    const r = report({ eventTypes: [types[1]!] })
    expect(r.base.totals).toMatchObject({ views: 10, booked: 1 })
    expect(r.kept).toBe(1)
    expect(r.compare.booked.before).toBe(0)
    expect(r.compare.views.before).toBe(0)
    expect(r.times.weekdays.reduce((a, b) => a + b)).toBe(1)
  })

  it('is empty without views, picks and bookings, and not empty with any of them', () => {
    const nothing = { bookings: [], outcomes: [] }
    expect(report({ ...nothing, views: { daily: [], sources: [] } }).empty).toBe(true)
    expect(report({ ...nothing, views: null }).empty).toBe(true)
    expect(report({ ...nothing }).empty).toBe(false)
    expect(report({ views: null }).empty).toBe(false)
  })
})

describe('popular times', () => {
  it('counts kept bookings only, at the start of their latest version, in the host zone', () => {
    const t = report().times
    expect(t.timeZone).toBe('Europe/Berlin')
    // Tue 8 Dec 10:00, Thu 10 Dec 14:00, Tue 22 Dec 11:00, Mon 21 Dec 14:00 in Berlin; the cancelled one is out.
    expect(t.weekdays).toEqual([1, 2, 0, 1, 0, 0, 0])
    expect(t.hours[10]).toBe(1)
    expect(t.hours[11]).toBe(1)
    expect(t.hours[14]).toBe(2)
    expect(t.hours.reduce((a, b) => a + b)).toBe(4)
  })

  it('is right on both sides of a clock change', () => {
    // Berlin moves from UTC+1 to UTC+2 on Sunday 28 March 2027, and back on Sunday 31 October 2027.
    const spring = report({ bookings: [booked('et_1', 3)], outcomes: [outcome('et_1', '2027-03-27T09:00'), outcome('et_1', '2027-03-29T08:00'), outcome('et_1', '2027-03-28T00:30')] }).times
    expect(spring.hours[10]).toBe(2) // 09:00 UTC before the change and 08:00 UTC after it are both 10:00
    expect(spring.hours[1]).toBe(1) // 00:30 UTC on the Sunday is 01:30, before the clocks jump
    expect(spring.weekdays).toEqual([1, 0, 0, 0, 0, 1, 1])
    const autumn = report({ bookings: [booked('et_1', 2)], outcomes: [outcome('et_1', '2027-10-30T22:30'), outcome('et_1', '2027-10-31T23:30')] }).times
    expect(autumn.hours[0]).toBe(2) // 00:30 on Sunday (UTC+2) and 00:30 on Monday (UTC+1)
    expect(autumn.weekdays).toEqual([1, 0, 0, 0, 0, 0, 1])
  })

  it('reads the same instant in another zone as another day and hour', () => {
    const t = report({ timeZone: 'Pacific/Auckland', bookings: [booked('et_1', 1)], outcomes: [outcome('et_1', '2026-12-13T20:00')] }).times
    expect(t.weekdays).toEqual([1, 0, 0, 0, 0, 0, 0]) // Sunday 20:00 UTC is Monday 09:00 in Auckland
    expect(t.hours[9]).toBe(1)
  })
})

describe('sources', () => {
  const sum = (rows: Array<{ count: number }>) => rows.reduce((n, r) => n + r.count, 0)

  it('add up to the page views, with the views that have no source as "direct"', () => {
    const rows = sourceRows([{ source: 'linkedin.com', count: 5 }, { source: 'utm:newsletter', count: 7 }, { source: '', count: 24 }], 36)
    expect(rows.map((r) => [r.kind, r.name, r.count])).toEqual([['tag', 'newsletter', 7], ['site', 'linkedin.com', 5], ['direct', '', 24]])
    expect(sum(rows)).toBe(36)
    expect(rows[0]!.share).toBeCloseTo(7 / 36)
  })

  it('count views no source explains as direct or unknown', () => {
    const rows = sourceRows([{ source: 'linkedin.com', count: 1 }], 36)
    expect(rows.map((r) => [r.kind, r.count])).toEqual([['site', 1], ['direct', 35]])
  })

  it('cut the list and put the rest under "Other"', () => {
    const many = Array.from({ length: SOURCE_ROWS + 3 }, (_, i) => ({ source: `site${i}.test`, count: 20 - i }))
    const views = sum(many) + 10
    const rows = sourceRows([...many, { source: '', count: 10 }], views)
    expect(rows).toHaveLength(SOURCE_ROWS + 2)
    expect(rows.slice(-2).map((r) => [r.kind, r.count])).toEqual([['direct', 10], ['other', 12 + 11 + 10]])
    expect(sum(rows)).toBe(views)
    expect(sourceRows([], 0)).toEqual([])
  })

  it('the adapter asks for views without a source too', async () => {
    const bodies: string[] = []
    const fetchImpl = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(String(init?.body))
      return new Response(JSON.stringify({ data: bodies.length === 1 ? [{ kind: 'page_view', event_type_id: 'et_1', day: '2026-12-10 00:00:00', n: 3 }] : [{ source: '', n: 2 }, { source: 'linkedin.com', n: 1 }] }), { status: 200 })
    }) as typeof globalThis.fetch
    const port = createAnalyticsEngineInsights({ datasetName: 'punctual_insights', accountId: 'acc_1', apiToken: 'tok', fetch: fetchImpl })
    const views = (await port.query(['et_1'], { days: 30, until: now })) as InsightsViews
    expect(bodies[1]).not.toContain("blob5 != ''")
    expect(bodies[1]).toContain("blob1 = 'page_view'")
    expect(views.sources).toEqual([{ source: '', count: 2 }, { source: 'linkedin.com', count: 1 }])
    expect(sourceRows(views.sources, 3).map((r) => [r.kind, r.count])).toEqual([['site', 1], ['direct', 2]])
  })

  it('never takes a public-page visit (pt25) for a booking-page view, and leaves the visit queries alone', async () => {
    const bodies: string[] = []
    const fetchImpl = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = String(init?.body)
      bodies.push(body)
      // Even a visit row that came back would not be counted: only page and confirm views are.
      const data = body.includes('GROUP BY kind') ? [{ kind: 'page_view', event_type_id: 'et_1', day: '2026-12-10 00:00:00', n: 3 }, { kind: 'site_visit', event_type_id: '/pricing', day: '2026-12-10 00:00:00', n: 99 }] : []
      return new Response(JSON.stringify({ data }), { status: 200 })
    }) as typeof globalThis.fetch
    const port = createAnalyticsEngineInsights({ datasetName: 'punctual_insights', accountId: 'acc_1', apiToken: 'tok', fetch: fetchImpl })
    const views = (await port.query(['et_1', 'et_2'], { days: 30, until: now })) as InsightsViews
    expect(views.daily).toEqual([{ eventTypeId: 'et_1', day: '2026-12-10', kind: 'page_view', count: 3 }])
    // Both booking queries read only rows indexed by one of the event types; visits are indexed 'site'.
    expect(bodies).toHaveLength(2)
    for (const body of bodies) expect(body).toContain("index1 IN ('et_1','et_2')")
    expect(bodies[1]).toContain("blob1 = 'page_view'")
    await port.siteVisits({ days: 30, until: now })
    expect(bodies).toHaveLength(4)
    for (const body of bodies.slice(2)) {
      expect(body).toContain("index1 = 'site' AND blob1 = 'site_visit'")
      expect(body).not.toContain('index1 IN')
    }
    expect(bodies[2]).toContain('GROUP BY page, source ORDER BY n DESC LIMIT 5000')
  })
})

describe('the page', () => {
  const user = { id: 'u_1', email: 'maya@example.test', name: 'Maya', tz: 'Europe/Berlin', slug: 'maya', role: 'member', avatarKey: null } as unknown as User
  const data = (patch: Partial<InsightsPageData> = {}): InsightsPageData => ({
    brandName: 'Daybound', user, csrf: 'x', emailDelivery: 'resend' as InsightsPageData['emailDelivery'],
    report: report(), eventTypes: types, eventId: null, scope: 'mine', views: 'ok', ...patch,
  })
  const text = (html: string) => html.slice(html.indexOf('<div class="in-page">')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

  it('has the five blocks under plain headings, each with its question', () => {
    const html = insightsPage(data())
    const headings = [...html.matchAll(/<h2 id="in-[a-z]+">([^<]+)<\/h2>\s*<p class="in-q">([^<]+)<\/p>/g)].map((m) => [m[1], m[2]])
    expect(headings).toEqual([
      ['Steps', 'How many page views turn into bookings?'],
      ['Compared with before', 'Is it getting better?'],
      ['Meetings', 'Which meeting works best?'],
      ['Popular times', 'Which times get booked?'],
      ['Sources', 'Where do page views come from?'],
    ])
    expect(text(html)).not.toMatch(/utm|funnel/i)
    // No script of its own, no chart library: links and plain bars.
    expect(html.slice(html.indexOf('<div class="in-page">'))).not.toContain('<script')
    expect(html).toContain('aria-current="page">30 days</a>')
  })

  it('puts the count beside every percentage, and names the time zone', () => {
    const t = text(insightsPage(data()))
    expect(t).toContain('Page views 50 Times picked 10 20% of page views')
    expect(t).toContain('Booked 5 50% of times picked')
    expect(t).toContain('Page views 50 Up 100% · 25 before')
    expect(t).toContain('Booked 5 Up 150% · 2 before')
    expect(t).toContain('Kept 4 Up 300% · 1 before')
    expect(t).toContain('Intro call 40 4 3 10%')
    expect(t).toContain('All 2 50 5 4 10%')
    expect(t).toContain('linkedin.com 12 24%')
    expect(t).toContain('Direct or unknown 38 76%')
    expect(t).toContain('in your time zone: Europe/Berlin (GMT+1)')
    expect(t).toContain('Tuesday 2 meetings')
    expect(t).toContain('Some bookings don’t come through the page')
    // Views are counted, not visitors: nothing claims to know who went from one step to the next.
    expect(t).toContain('These count views and bookings, not people: 1 person can open the page more than once.')
    expect(t).not.toMatch(/of those|who opened|who picked|lose people|visitor|drop/i)
    // No advice and no "best" label: the word is in the question only.
    expect(t.replace('Which meeting works best?', '')).not.toMatch(/\bbest\b|should|try /i)
  })

  it('shows counts without a percentage when there was nothing before, and says why views have no comparison at 90 days', () => {
    const first = text(insightsPage(data({ report: report({ before: { outcomes: [], views: { daily: [], sources: [] } } }) })))
    expect(first).toContain('Page views 50 0 before')
    expect(first).toContain('Booked 5 0 before')
    expect(first).not.toMatch(/Up \d/)
    const ninety = text(insightsPage(data({ report: report({ period: { days: 90, until: now } }) })))
    expect(ninety).toContain('Page views 50 Page views are kept for about 3 months, so there is nothing earlier to compare with.')
    expect(ninety).toContain('Booked 5 Up 150% · 2 before')
  })

  it('shows a dash, never 0, where views cannot be read, and keeps the booking numbers', () => {
    const html = insightsPage(data({ report: report({ views: null, before: { outcomes: [], views: null } }), views: 'failed' }))
    const t = text(html)
    expect(t).toContain('Page views can’t be read right now. Blocks that need them show a dash. Booking numbers are complete.')
    expect(t).toContain('Page views — Times picked — Booked 5')
    expect(t).toContain('Booked 5')
    expect(t).toContain('Intro call — 4 3 —')
    expect(t).toContain('— Page views can’t be read right now.')
    expect(t).not.toContain('Page views 0')
    expect(t).not.toContain('%')
    // How to switch views on is shown to an admin only.
    expect(html).not.toContain('INSIGHTS_API_TOKEN')
    const admin = insightsPage(data({ user: { ...user, role: 'admin' } as User, report: report({ views: null, before: { outcomes: [], views: null } }), views: 'no_token' }))
    expect(admin).toContain('INSIGHTS_API_TOKEN')
  })

  it('has an empty state for a host without event types and for a period without data', () => {
    const none = insightsPage(data({ eventTypes: [], report: report({ eventTypes: [], bookings: [], outcomes: [], views: null, before: { outcomes: [], views: null } }) }))
    expect(none).toContain('No event types yet.')
    expect(none).toContain('href="/dashboard/event-types/new"')
    expect(none).not.toContain('class="pu-card in-block')
    const quiet = insightsPage(data({ report: report({ bookings: [], outcomes: [], views: { daily: [], sources: [] } }) }))
    expect(quiet).toContain('Nothing in the last 30 days.')
    // What came before is still worth a look: it was not empty.
    expect(text(quiet)).toContain('Booked 0 Down 100% · 2 before')
    expect(quiet).not.toContain('id="in-steps"')
  })

  it('keeps the other choices in every control, and offers the whole instance to an admin only', () => {
    const member = insightsPage(data({ report: report({ period: { days: 7, until: now }, eventTypes: [types[0]!] }), eventId: 'et_1' }))
    expect(member).toContain('href="/dashboard/insights?days=90&amp;event=et_1">90 days</a>')
    expect(member).toContain('href="/dashboard/insights?days=7">All events</a>')
    expect(member).toContain('href="/dashboard/insights?days=7&amp;event=et_2">Strategy session</a>')
    expect(member).not.toContain('whole instance')
    const admin = insightsPage(data({ user: { ...user, role: 'admin' } as User, scope: 'instance', eventId: 'et_1', report: report({ eventTypes: [types[0]!] }) }))
    expect(admin).toContain('<a href="/dashboard/insights?event=et_1">my event types</a> · <strong>whole instance</strong>')
    expect(admin).toContain('href="/dashboard/insights?days=7&amp;scope=instance&amp;event=et_1">7 days</a>')
    expect(admin).toContain('href="/dashboard/insights?scope=instance">All events</a>')
  })
})
