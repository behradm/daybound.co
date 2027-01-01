/**
 * Logos for event types and teams, and team editing and serving, under the real Workers runtime — the
 * part that cannot be checked by reading the code: `@cf-wasm/photon` actually
 * decodes and resizes real bytes under workerd, and R2 (simulated by
 * `@cloudflare/vitest-pool-workers` from the `[[r2_buckets]]` binding in
 * wrangler.toml) actually round-trips them.
 */

import { env } from 'cloudflare:test'
import { beforeAll, describe, expect, it } from 'vitest'

import { buildRouter } from '../../src/http/router.js'
import { createD1Repositories } from '../../src/adapters/d1/repositories.js'
import { createR2BlobStorage } from '../../src/adapters/storage/r2-blob.js'
import { createWebCrypto } from '../../src/adapters/crypto/webcrypto.js'
import { createSlotService } from '../../src/engine.js'
import {
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
} from '../../src/core/domain/auth-service.js'
import { createFakeEmailSender, createFakeInsights, createFakeRateLimiter, fakeConfig } from '../../src/testing/fakes.js'
import type {
  BlobCache,
  CalendarProviders,
  EnginePorts,
  HostCoordinator,
  QueuePort,
} from '../../src/ports.js'

const db = env.DB
const BASE = 'https://punctual.test'
const NOW = Date.now()
const HOST_ID = 'usr_ins_host'
const HOST_EMAIL = 'inshost@example.test'

// A real 6x4 PNG (`magick -size 6x4 xc:'#3355ee' -depth 8 -strip`) — small
// enough to embed, real enough for photon to decode, crop and resize as an
// actual image rather than bytes that merely pass the content-type check.
// Deliberately NOT one of the well-known hand-minified "smallest possible
// PNG" byte strings that circulate online: several of those use encoding
// shortcuts that trip a decode panic in photon-rs's underlying `image`
// crate (verified directly — this is not a hypothetical), which a normal
// encoder's output does not.



const crypto_ = createWebCrypto({
  keys: { 1: 'dGVzdC1lbmNyeXB0aW9uLWtleS0zMi1ieXRlcy0hISE=' },
  currentVersion: 1,
  signingKey: 'dGVzdC1zaWduaW5nLWtleS0zMi1ieXRlcy1sb25nLi4=',
})

const calendars: CalendarProviders = {
  get() {
    throw new Error('test: no calendar provider is configured')
  },
  available: () => [],
}
const blobCache: BlobCache = {
  async get() {
    return null
  },
  async put() {},
}
const queue: QueuePort = { async send() {}, async sendBatch() {} }
const insights = createFakeInsights()
const coordinator = new Proxy({} as HostCoordinator, {
  get(_t, prop) {
    return () => {
      throw new Error(`test: coordinator.${String(prop)} is not stubbed`)
    }
  },
})

const ports: EnginePorts = {
  repositories: (scope) => createD1Repositories(db, scope),
  calendars,
  oauth: { forProvider: () => null, redirectUri: (name, purpose) => `${BASE}/auth/${name}/callback?purpose=${purpose}` },
  email: createFakeEmailSender(),
  crypto: crypto_,
  cache: { async get() { return null }, async put() {}, async putUntil() {}, async delete() {} },
  blobCache,
  blobStorage: createR2BlobStorage(env.AVATARS),
  clock: { now: () => Date.now() },
  queue,
  coordinator,
  rateLimiter: createFakeRateLimiter(),
  insights,
  config: fakeConfig({ baseUrl: BASE }),
}

const slots = createSlotService(ports)
const app = buildRouter(ports, slots)

async function seedSession(userId: string): Promise<string> {
  const token = crypto_.randomToken(32)
  await db
    .prepare(
      `INSERT INTO sessions (id_hash,user_id,expires_at,absolute_expires_at,bookmark,created_at)
       VALUES (?,?,?,?,?,?)`,
    )
    .bind(await crypto_.hash(token), userId, NOW + SESSION_TTL_MS, NOW + SESSION_ABSOLUTE_TTL_MS, null, NOW)
    .run()
  return `${SESSION_COOKIE_NAME}=${token}`
}



beforeAll(async () => {
  await db
    .prepare('INSERT INTO users (id,email,name,tz,slug,created_at) VALUES (?,?,?,?,?,?)')
    .bind(HOST_ID, HOST_EMAIL, 'Ins Host', 'UTC', 'ins-host', NOW)
    .run()
})






const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36'
const DAY = 86_400_000

/**
 * The funnel: views recorded at the edge for people, not crawlers;
 * bookings counted from D1 by the day they were made or cancelled; one
 * page that joins them per event type, with the whole instance for an
 * admin.
 */
describe('insights', () => {
  const ADMIN = 'usr_ins_admin'
  const ET = 'et_ins_intro'
  const ET_TEAM = 'et_ins_team'
  const ET_OTHER = 'et_ins_other'

  beforeAll(async () => {
    const insertUser = 'INSERT INTO users (id,email,name,tz,slug,role,created_at) VALUES (?,?,?,?,?,?,?)'
    const insertEt = `INSERT INTO event_types (id,owner_user_id,owner_team_id,scheduling_type,slug,title,description,duration_minutes,active,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`
    const insertBooking = `INSERT INTO bookings (id,event_type_id,host_user_id,host_user_ids_json,guest_name,guest_email,guest_timezone,start_utc,end_utc,local_date,status,manage_token_hash,reschedule_of,cancelled_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    const t = NOW - 2 * DAY
    await db.batch([
      db.prepare(insertUser).bind(ADMIN, 'ins-admin@example.test', 'Ins Admin', 'UTC', 'ins-admin', 'admin', NOW),
      db.prepare('INSERT INTO teams (id,name,slug,created_at) VALUES (?,?,?,?)').bind('team_ins', 'Ins Crew', 'ins-crew', NOW),
      db.prepare('INSERT INTO team_members (team_id,user_id,role,rr_weight) VALUES (?,?,?,?)').bind('team_ins', HOST_ID, 'member', 1),
      db.prepare(insertEt).bind(ET, HOST_ID, null, 'personal', 'intro', 'Intro call', '', 30, 1, NOW),
      db.prepare(insertEt).bind(ET_TEAM, null, 'team_ins', 'round_robin', 'crew', 'Crew call', '', 30, 1, NOW),
      db.prepare(insertEt).bind(ET_OTHER, ADMIN, null, 'personal', 'admin-only', 'Admin only', '', 30, 1, NOW),
      // Two bookings two days ago, one of them cancelled yesterday; one reschedule replacement yesterday; one far outside the period.
      db.prepare(insertBooking).bind('bk_ins_1', ET, HOST_ID, '[]', 'A', 'a@x.test', 'UTC', t + DAY, t + DAY + 1800000, '', 'rescheduled', 'h1', null, null, t),
      db.prepare("UPDATE bookings SET rescheduled_to = 'bk_ins_3' WHERE id = 'bk_ins_1'"),
      db.prepare(insertBooking).bind('bk_ins_2', ET, HOST_ID, '[]', 'B', 'b@x.test', 'UTC', t + DAY, t + DAY + 1800000, '', 'cancelled', 'h2', null, NOW - DAY, t),
      db.prepare(insertBooking).bind('bk_ins_3', ET, HOST_ID, '[]', 'A', 'a@x.test', 'UTC', t + 2 * DAY, t + 2 * DAY + 1800000, '', 'confirmed', 'h3', 'bk_ins_1', null, NOW - DAY),
      db.prepare(insertBooking).bind('bk_ins_4', ET_TEAM, HOST_ID, '[]', 'C', 'c@x.test', 'UTC', t + DAY, t + DAY + 1800000, '', 'confirmed', 'h4', null, null, NOW - DAY),
      db.prepare(insertBooking).bind('bk_ins_old', ET, HOST_ID, '[]', 'Z', 'z@x.test', 'UTC', t, t + 1800000, '', 'confirmed', 'h5', null, null, NOW - 200 * DAY),
      db.prepare(insertBooking).bind('bk_ins_other', ET_OTHER, ADMIN, '[]', 'Q', 'q@x.test', 'UTC', t + DAY, t + DAY + 1800000, '', 'confirmed', 'h6', null, null, NOW - DAY),
    ])
  })

  it('records a view for a person, not for a crawler, with the referer and utm source', async () => {
    insights.reset()
    const page = (ua: string, extra = '') =>
      app.fetch(new Request(`${BASE}/ins-host/intro${extra}`, { headers: { 'user-agent': ua, referer: 'https://www.linkedin.com/feed/' } }))
    expect((await page(BROWSER, '?utm_source=newsletter')).status).toBe(200)
    expect((await page('facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)')).status).toBe(200)
    expect((await page('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')).status).toBe(200)
    const confirm = await app.fetch(new Request(`${BASE}/ins-host/intro/confirm?start=${NOW + 7 * DAY}&tz=UTC&embed=1`, { headers: { 'user-agent': BROWSER } }))
    expect(confirm.status).toBe(200)
    // Moving around the calendar is the same visit, not new arrivals (caught by review).
    expect((await app.fetch(new Request(`${BASE}/ins-host/intro?date=2030-01-15`, { headers: { 'user-agent': BROWSER, referer: `${BASE}/ins-host/intro` } }))).status).toBe(200)
    expect((await app.fetch(new Request(`${BASE}/ins-host/intro?month=2030-02`, { headers: { 'user-agent': BROWSER } }))).status).toBe(200)
    expect((await app.fetch(new Request(`${BASE}/ins-host/intro`, { headers: { 'user-agent': BROWSER, referer: `${BASE}/ins-host/intro?tz=UTC` } }))).status).toBe(200)
    // From the instance's own front page IS an arrival (caught by review).
    expect((await app.fetch(new Request(`${BASE}/ins-host/intro`, { headers: { 'user-agent': BROWSER, referer: `${BASE}/` } }))).status).toBe(200)
    expect(insights.recorded).toEqual([
      { kind: 'page_view', eventTypeId: ET, ownerUserId: HOST_ID, ownerTeamId: null, referer: 'linkedin.com', utmSource: 'newsletter', utmMedium: '', utmCampaign: '', embed: false },
      { kind: 'confirm_view', eventTypeId: ET, ownerUserId: HOST_ID, ownerTeamId: null, referer: '', utmSource: '', utmMedium: '', utmCampaign: '', embed: true },
      { kind: 'page_view', eventTypeId: ET, ownerUserId: HOST_ID, ownerTeamId: null, referer: '', utmSource: '', utmMedium: '', utmCampaign: '', embed: false },
    ])
  })

  it("the overview keeps a host's three numbers for the period and links to the page", async () => {
    insights.reset()
    insights.at = NOW - DAY
    for (let i = 0; i < 20; i++) insights.record({ kind: 'page_view', eventTypeId: ET, ownerUserId: HOST_ID, ownerTeamId: null, referer: i < 5 ? 'linkedin.com' : '', utmSource: i === 5 ? 'newsletter' : '', utmMedium: '', utmCampaign: '', embed: false })
    for (let i = 0; i < 4; i++) insights.record({ kind: 'confirm_view', eventTypeId: ET, ownerUserId: HOST_ID, ownerTeamId: null, referer: '', utmSource: '', utmMedium: '', utmCampaign: '', embed: false })
    insights.record({ kind: 'page_view', eventTypeId: ET_OTHER, ownerUserId: ADMIN, ownerTeamId: null, referer: '', utmSource: '', utmMedium: '', utmCampaign: '', embed: false })
    // The period before (7 days): 8 to 14 days ago.
    insights.at = NOW - 9 * DAY
    for (let i = 0; i < 10; i++) insights.record({ kind: 'page_view', eventTypeId: ET, ownerUserId: HOST_ID, ownerTeamId: null, referer: '', utmSource: '', utmMedium: '', utmCampaign: '', embed: false })
    insights.at = null

    const cookie = await seedSession(HOST_ID)
    const res = await app.fetch(new Request(`${BASE}/dashboard?days=7`, { headers: { cookie } }))
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('<h2 id="insights-h">Insights</h2>')
    expect(html).toContain('aria-current="page">7 days</a>')
    // Own and team event types together: 20 views, 3 booked (2 Intro, 1 Crew), 1 moved, 1 cancelled.
    for (const [value, label] of [['20', 'Page views'], ['3', 'Booked'], ['15%', 'Conversion']]) {
      expect(html).toContain(`<span class="pu-ins-kpi-value">${value}</span><span class="pu-ins-kpi-label">${label}</span>`)
    }
    expect(html).toContain('<span class="db-ins-also">1 rescheduled · 1 cancelled</span>')
    expect(html).toContain('<a href="/dashboard/insights?days=7">See all insights')
    expect(html).toContain('href="/dashboard?days=90#insights">90 days</a>')
    // The meeting filter, the scope choice and the sources are on the page now; an old address is not an error.
    const section = html.slice(html.indexOf('id="insights"'), html.indexOf('See all insights'))
    expect(section).not.toContain('db-pick')
    expect(section).not.toContain('linkedin.com')
    expect(html).not.toContain('whole instance')
    expect(html).not.toContain('Admin only')
    const old = await (await app.fetch(new Request(`${BASE}/dashboard?days=7&event=${ET}&scope=instance`, { headers: { cookie } }))).text()
    expect(old).toContain('<span class="pu-ins-kpi-value">3</span><span class="pu-ins-kpi-label">Booked</span>')
    // The default period stays out of the link.
    expect(await (await app.fetch(new Request(`${BASE}/dashboard`, { headers: { cookie } }))).text()).toContain('<a href="/dashboard/insights">See all insights')
  })

  it('without a readable view store the overview stands on bookings', async () => {
    const cookie = await seedSession(ADMIN)
    insights.readable = false
    try {
      const noViews = await (await app.fetch(new Request(`${BASE}/dashboard`, { headers: { cookie } }))).text()
      expect(noViews).toContain('cannot be read back yet')
      expect(noViews).toContain('INSIGHTS_API_TOKEN')
      expect(noViews).not.toContain('Conversion')
      expect(noViews).toContain('<span class="pu-ins-kpi-value">1</span><span class="pu-ins-kpi-label">Booked</span>')
      // Without views the three numbers are the bookings: booked, moved and cancelled.
      for (const label of ['Rescheduled', 'Cancelled']) expect(noViews).toContain(`<span class="pu-ins-kpi-label">${label}</span>`)
      expect(noViews).not.toContain('db-ins-also')
    } finally {
      insights.readable = true
    }
  })

  describe('the Insights page', () => {
    const text = (html: string) => html.slice(html.indexOf('<div class="in-page">')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
    const get = async (path: string, cookie?: string) => app.fetch(new Request(`${BASE}${path}`, { redirect: 'manual', ...(cookie ? { headers: { cookie } } : {}) }))
    const kpi = (html: string, label: string) => html.match(new RegExp(`<span class="pu-ins-kpi-value">([^<]+)</span><span class="pu-ins-kpi-label">${label}</span>`))?.[1]

    it('sends a signed-out visitor to sign-in', async () => {
      const res = await get('/dashboard/insights?days=7')
      expect(res.status).toBe(302)
      expect(res.headers.get('location')).toMatch(/^\/login/)
    })

    it("shows a host their own and their teams' event types, with totals equal to the overview's", async () => {
      const cookie = await seedSession(HOST_ID)
      const res = await get('/dashboard/insights?days=7', cookie)
      expect(res.status).toBe(200)
      const html = await res.text()
      const t = text(html)
      expect(html).toContain('<a class="db-dock-link" href="/dashboard/insights" aria-current="page">')
      expect(t).toContain('Crew call · Ins Crew')
      expect(t).not.toContain('Admin only')
      expect(t).not.toContain('whole instance')
      // Steps: 20 page views, 4 times picked (20% of them), 3 booked (75% of the picks).
      expect(t).toContain('Page views 20 Times picked 4 20% of page views Booked 3 75% of times picked')
      // Kept: bk_ins_1 was moved and its latest version stands; bk_ins_2 is cancelled; the team's one stands.
      expect(t).toContain('Intro call 20 2 1 10%')
      expect(t).toContain('Crew call · Ins Crew 0 1 1 —')
      expect(t).toContain('All 2 20 3 2 15%')
      // Before: 10 views and no bookings 8 to 14 days ago. Counts, not a percentage, where the earlier value is 0.
      expect(t).toContain('Page views 20 Up 100% · 10 before')
      expect(t).toContain('Booked 3 0 before')
      expect(t).toContain('Kept 2 0 before')
      // Sources add up to the 20 views: 5 from a site, 1 tagged, 14 with neither.
      expect(t).toContain('linkedin.com 5 25%')
      expect(t).toContain('newsletter · tagged link 1 5%')
      expect(t).toContain('Direct or unknown 14 70%')
      expect(t).toContain('20 page views in all.')

      // The same period on the overview: the same views, booked and conversion.
      const overview = await (await get('/dashboard?days=7', cookie)).text()
      expect(kpi(overview, 'Page views')).toBe('20')
      expect(kpi(overview, 'Booked')).toBe('3')
      expect(kpi(overview, 'Conversion')).toBe('15%')
    })

    it('narrows to one event type, and ignores one that is out of scope', async () => {
      const cookie = await seedSession(HOST_ID)
      const one = await (await get(`/dashboard/insights?days=7&event=${ET_TEAM}`, cookie)).text()
      expect(text(one)).toMatch(/90 days Crew call · \d+ \w+ \d{4} – /)
      expect(text(one)).toContain('Page views 0 Times picked 0 — Booked 1 —')
      expect(text(one)).not.toContain('Intro call 20')
      expect(one).toContain(`href="/dashboard/insights?days=90&amp;event=${ET_TEAM}">90 days</a>`)
      expect(one).toContain('<details class="db-more db-pick db-pick-on">')
      // Another host's event type in the address: all of the host's own, nothing of the other's.
      const other = await (await get(`/dashboard/insights?days=7&event=${ET_OTHER}`, cookie)).text()
      expect(text(other)).toContain('All 2 20 3 2 15%')
      expect(text(other)).not.toContain('Admin only')
      expect(other).not.toContain(ET_OTHER)
    })

    it('a member cannot widen the scope; an admin can', async () => {
      const member = await (await get('/dashboard/insights?days=7&scope=instance', await seedSession(HOST_ID))).text()
      expect(text(member)).not.toContain('Admin only')
      expect(text(member)).toContain('All 2 20 3 2 15%')
      expect(member).not.toContain('scope=instance')

      const cookie = await seedSession(ADMIN)
      const mine = text(await (await get('/dashboard/insights?days=7', cookie)).text())
      expect(mine).toContain('Showing my event types · whole instance')
      expect(mine).toContain('Admin only 1 1 1 100%')
      expect(mine).not.toContain('Intro call')
      // Visits to the public pages (pt25) are no part of any host's numbers, the whole instance included.
      for (let i = 0; i < 50; i++) insights.recordSiteVisit({ firstPage: '/pricing', source: 'linkedin.com' })
      const all = await (await get('/dashboard/insights?days=7&scope=instance', cookie)).text()
      expect(text(all)).toContain('Intro call · Ins Host 20 2 1 10%')
      expect(text(all)).toContain('Admin only · Ins Admin 1 1 1 100%')
      expect(text(all)).toContain('All 3 21 4 3 19%')
      expect(all).toContain('href="/dashboard/insights?days=90&amp;scope=instance">90 days</a>')
    })

    it('shows a dash for views that cannot be read, and the bookings all the same', async () => {
      insights.readable = false
      try {
        const t = text(await (await get('/dashboard/insights?days=7', await seedSession(HOST_ID))).text())
        expect(t).toContain('Page views can’t be read right now.')
        expect(t).toContain('Page views — Times picked — Booked 3')
        expect(t).toContain('Intro call — 2 1 —')
        expect(t).toContain('Booked 3 0 before')
        expect(t).not.toContain('%')
      } finally {
        insights.readable = true
      }
    })

    it('at 90 days compares bookings but not views', async () => {
      const t = text(await (await get('/dashboard/insights?days=90', await seedSession(HOST_ID))).text())
      expect(t).toContain('Page views 30 Page views are kept for about 3 months, so there is nothing earlier to compare with.')
      // The 200-day-old booking is older than the 90 days before.
      expect(t).toContain('Booked 3 0 before')
    })

    it('has an empty state for a host without event types', async () => {
      await db.prepare('INSERT INTO users (id,email,name,tz,slug,created_at) VALUES (?,?,?,?,?,?)').bind('usr_ins_new', 'ins-new@example.test', 'New Host', 'UTC', 'ins-new', NOW).run()
      const html = await (await get('/dashboard/insights', await seedSession('usr_ins_new'))).text()
      expect(html).toContain('No event types yet.')
      expect(html).not.toContain('id="in-steps"')
    })
  })

  describe('kept and popular times, from D1', () => {
    const KEPT_HOST = 'usr_ins_kept'
    const ET_K = 'et_ins_kept'
    // Fixed instants: a Berlin host, a period ending on 1 January 2027 at 14:00 UTC.
    const at = (iso: string) => Date.parse(`${iso}Z`)
    const until = at('2027-01-01T14:00:00')
    const range = { start: at('2026-12-03T00:00:00'), end: until }
    const before = { start: at('2026-11-03T00:00:00'), end: at('2026-12-02T14:00:00') }

    beforeAll(async () => {
      const insertBooking = `INSERT INTO bookings (id,event_type_id,host_user_id,host_user_ids_json,guest_name,guest_email,guest_timezone,start_utc,end_utc,local_date,status,manage_token_hash,reschedule_of,rescheduled_to,cancelled_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      const b = (id: string, created: string, start: string, status: string, of: string | null = null, to: string | null = null, cancelled: string | null = null) =>
        db.prepare(insertBooking).bind(id, ET_K, KEPT_HOST, '[]', 'G', 'g@x.test', 'UTC', at(start), at(start) + 1800000, '', status, `hk_${id}`, of, to, cancelled ? at(cancelled) : null, at(created))
      await db.batch([
        db.prepare('INSERT INTO users (id,email,name,tz,slug,created_at) VALUES (?,?,?,?,?,?)').bind(KEPT_HOST, 'ins-kept@example.test', 'Kept Host', 'Europe/Berlin', 'ins-kept', NOW),
        db.prepare(`INSERT INTO event_types (id,owner_user_id,owner_team_id,scheduling_type,slug,title,description,duration_minutes,active,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`).bind(ET_K, KEPT_HOST, null, 'personal', 'kept', 'Kept call', '', 30, 1, NOW),
        // Stands as booked.
        b('bk_k_1', '2026-12-05T10:00:00', '2026-12-08T09:00:00', 'confirmed'),
        // Moved twice, then cancelled: booked, not kept.
        b('bk_k_2', '2026-12-09T10:00:00', '2026-12-15T09:00:00', 'rescheduled', null, 'bk_k_2b'),
        b('bk_k_2b', '2026-12-11T10:00:00', '2026-12-16T14:00:00', 'rescheduled', 'bk_k_2', 'bk_k_2c'),
        b('bk_k_2c', '2026-12-12T10:00:00', '2026-12-17T09:00:00', 'cancelled', 'bk_k_2b', null, '2026-12-14T08:00:00'),
        // Moved once and standing: kept, at the new start.
        b('bk_k_3', '2026-12-12T11:00:00', '2026-12-18T08:00:00', 'rescheduled', null, 'bk_k_3b'),
        b('bk_k_3b', '2026-12-15T11:00:00', '2026-12-22T10:00:00', 'confirmed', 'bk_k_3'),
        // Cancelled outright.
        b('bk_k_4', '2026-12-20T10:00:00', '2026-12-23T15:00:00', 'cancelled', null, null, '2026-12-21T09:00:00'),
        // Either side of Berlin's clock change on 28 March 2027: both at 10:00 there.
        b('bk_k_5', '2026-12-28T10:00:00', '2027-03-27T09:00:00', 'confirmed'),
        b('bk_k_6', '2026-12-29T10:00:00', '2027-03-29T08:00:00', 'confirmed'),
        // Made before the period, moved inside it: not a new booking of the period, and its replacement neither.
        b('bk_k_7', '2026-11-10T10:00:00', '2026-12-10T09:00:00', 'rescheduled', null, 'bk_k_7b'),
        b('bk_k_7b', '2026-12-06T10:00:00', '2026-12-11T09:00:00', 'confirmed', 'bk_k_7'),
        // Cancelled inside the period, made before it: the old "booked − cancelled" would have taken it off.
        b('bk_k_8', '2026-11-20T10:00:00', '2026-12-24T09:00:00', 'cancelled', null, null, '2026-12-22T09:00:00'),
        // In the gap after the earlier window's time of day: in neither window.
        b('bk_k_9', '2026-12-02T23:00:00', '2026-12-04T09:00:00', 'confirmed'),
      ])
    })

    it('follows each new booking to its latest version', async () => {
      const repos = createD1Repositories(db, { consistency: 'unconstrained' })
      const now = await repos.bookings.outcomesForEventTypes([ET_K], range)
      const sorted = [...now].sort((a, b) => a.startUtc - b.startUtc).map((o) => [new Date(o.startUtc).toISOString().slice(0, 16), o.kept, o.count])
      expect(sorted).toEqual([
        ['2026-12-08T09:00', true, 1],
        ['2026-12-17T09:00', false, 1],
        ['2026-12-22T10:00', true, 1],
        ['2026-12-23T15:00', false, 1],
        ['2027-03-27T09:00', true, 1],
        ['2027-03-29T08:00', true, 1],
      ])
      // Booked is the same set the overview counts.
      const stats = await repos.bookings.statsForEventTypes([ET_K], range)
      expect(stats.reduce((n, s) => n + s.booked, 0)).toBe(now.reduce((n, o) => n + o.count, 0))
      expect(stats.reduce((n, s) => n + s.cancelled, 0)).toBe(3)
      // The period before: two made, one of them cancelled later, the other moved later and standing.
      const earlier = await repos.bookings.outcomesForEventTypes([ET_K], before)
      expect(earlier.map((o) => [new Date(o.startUtc).toISOString().slice(0, 16), o.kept]).sort()).toEqual([['2026-12-11T09:00', true], ['2026-12-24T09:00', false]])
      expect(await repos.bookings.outcomesForEventTypes([], range)).toEqual([])
      expect(await repos.bookings.outcomesForEventTypes(['et_ins_nobody'], range)).toEqual([])
    })

    it('shows the page in the host zone, and an instance with more event types than D1 binds in one statement', async () => {
      // The fixed dates above age out of the page's period; this one is always inside it.
      await db
        .prepare(`INSERT INTO bookings (id,event_type_id,host_user_id,host_user_ids_json,guest_name,guest_email,guest_timezone,start_utc,end_utc,local_date,status,manage_token_hash,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind('bk_k_now', ET_K, KEPT_HOST, '[]', 'G', 'g@x.test', 'UTC', NOW + DAY, NOW + DAY + 1800000, '', 'confirmed', 'hk_now', NOW - 3600000)
        .run()
      const page = await app.fetch(new Request(`${BASE}/dashboard/insights?days=90`, { headers: { cookie: await seedSession(KEPT_HOST) } }))
      expect(page.status).toBe(200)
      expect(await page.text()).toContain('in your time zone: Europe/Berlin')

      const insertEt = `INSERT INTO event_types (id,owner_user_id,owner_team_id,scheduling_type,slug,title,description,duration_minutes,active,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`
      await db.batch(Array.from({ length: 120 }, (_, i) => db.prepare(insertEt).bind(`et_ins_many_${i}`, KEPT_HOST, null, 'personal', `many-${i}`, `Many ${i}`, '', 30, 1, NOW)))
      const all = await app.fetch(new Request(`${BASE}/dashboard/insights?days=7&scope=instance`, { headers: { cookie: await seedSession(ADMIN) } }))
      expect(all.status).toBe(200)
      const html = await all.text()
      expect(html).toContain('Many 119')
      expect(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).toContain('All 124 21 ')
    })
  })
})
