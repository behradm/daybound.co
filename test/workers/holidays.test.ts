/**
 * pt14 end to end, on the real Workers runtime and real D1: public holidays
 * close the booking page, the Calendars page detects the country and saves
 * the host's choices, and "Why isn't this time offered?" explains a day.
 */

import { env } from 'cloudflare:test'
import Holidays from 'date-holidays'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import { buildRouter } from '../../src/http/router.js'
import { createCoordinator } from '../../src/adapters/coordinator.js'
import { createD1Repositories } from '../../src/adapters/d1/repositories.js'
import { createWebCrypto } from '../../src/adapters/crypto/webcrypto.js'
import { createR2BlobStorage } from '../../src/adapters/storage/r2-blob.js'
import { createSlotService, dayRange } from '../../src/engine.js'
import { backfillHolidayCountries } from '../../src/adapters/holiday-detection.js'
import { SESSION_ABSOLUTE_TTL_MS, SESSION_COOKIE_NAME, SESSION_TTL_MS } from '../../src/core/domain/auth-service.js'
import { holidayCountries, publicHolidaysInYear } from '../../src/core/holidays/holidays.js'
import { createFakeEmailSender, createFakeRateLimiter, fakeConfig } from '../../src/testing/fakes.js'
import type { EnginePorts, RequestScope } from '../../src/ports.js'

const db = env.DB
const BASE = 'https://punctual.test'
const HOST = 'usr_holiday_host'
const OTHER = 'usr_holiday_other'
const ET = 'et_holiday'
const OTHER_ET = 'et_holiday_other'
const TZ = 'Europe/London'
// Frozen: 01.12.2026, so 28.12.2026 (the United Kingdom's Boxing Day
// substitute, a Monday) is inside every horizon below.
const NOW = Date.parse('2026-12-01T09:00:00Z')
const key = (n: number) => btoa(String.fromCharCode(...Array.from({ length: 32 }, (_, i) => (n * 31 + i * 7) & 0xff)))
const crypto_ = createWebCrypto({ keys: { 1: key(1) }, currentVersion: 1, signingKey: key(9) })

let calendarList: Array<{ id: string; name: string; primary: boolean }> = []
let busy: Array<{ start: number; end: number }> = []
let unreachable = false
let listCalls = 0
const provider = {
  async getBusy() {
    if (unreachable) throw new Error('provider down')
    return busy
  },
  async listCalendars() { listCalls++; return calendarList },
  async createEvent() { return { id: 'ev' } },
  async updateEvent() {},
  async deleteEvent() {},
}
const ports = {
  repositories: (scope: RequestScope) => createD1Repositories(db, scope),
  calendars: { get: () => provider, available: () => ['google'] },
  oauth: { forProvider: () => null, redirectUri: () => BASE },
  email: createFakeEmailSender(),
  crypto: crypto_,
  cache: { async get() { return null }, async put() {}, async putUntil() {}, async delete() {} },
  blobCache: { async get() { return null }, async put() {} },
  blobStorage: createR2BlobStorage(env.AVATARS),
  clock: { now: () => NOW },
  queue: { async send() {}, async sendBatch() {} },
  rateLimiter: createFakeRateLimiter(),
  config: fakeConfig({ baseUrl: BASE }),
} as unknown as EnginePorts
;(ports as { coordinator: unknown }).coordinator = createCoordinator({
  ports,
  hostCalendarNamespace: env.HOST_CALENDAR,
  repositories: () => createD1Repositories(db, { consistency: 'bookmark' }),
})
const slots = createSlotService(ports)
const app = buildRouter(ports, slots)

let cookie = ''
let csrf = ''
let otherCookie = ''
const get = (path: string, cookies = cookie) => app.fetch(new Request(`${BASE}${path}`, { headers: { cookie: cookies }, redirect: 'manual' }))
const post = (path: string, body: Array<[string, string]>) => {
  const form = new FormData()
  for (const [k, v] of [['csrf', csrf] as [string, string], ...body]) form.append(k, v)
  return app.fetch(new Request(`${BASE}${path}`, { method: 'POST', body: form, headers: { cookie }, redirect: 'manual' }))
}

async function offeredOn(date: string): Promise<number> {
  const repos = createD1Repositories(db, { consistency: 'bookmark' })
  const s = await slots.forEventType({
    eventType: (await repos.eventTypes.byId(ET))!,
    hostUsers: [(await repos.users.byId(HOST))!],
    range: dayRange(date, TZ),
    scope: { consistency: 'bookmark' },
  })
  return s.length
}

async function session(userId: string): Promise<{ cookie: string; csrf: string }> {
  const token = crypto_.randomToken(32)
  const idHash = await crypto_.hash(token)
  await db
    .prepare('INSERT INTO sessions (id_hash,user_id,expires_at,absolute_expires_at,bookmark,created_at) VALUES (?,?,?,?,?,?)')
    .bind(idHash, userId, Date.now() + SESSION_TTL_MS, Date.now() + SESSION_ABSOLUTE_TTL_MS, null, Date.now())
    .run()
  return { cookie: `${SESSION_COOKIE_NAME}=${token}`, csrf: await crypto_.hash(`csrf|${idHash}`) }
}

beforeAll(async () => {
  await db.batch([
    db.prepare('INSERT INTO users (id,email,name,tz,slug,created_at) VALUES (?,?,?,?,?,?)').bind(HOST, 'host@holiday.test', 'Holiday Host', TZ, 'holiday-host', NOW),
    db.prepare('INSERT INTO users (id,email,name,tz,slug,created_at) VALUES (?,?,?,?,?,?)').bind(OTHER, 'other@holiday.test', 'Other Host', TZ, 'holiday-other', NOW),
    db.prepare("INSERT INTO event_types (id,owner_user_id,scheduling_type,slug,title,duration_minutes,location_type,active,max_horizon_days,created_at) VALUES (?,?,'personal','call','Half hour call',30,'google_meet',1,365,?)").bind(ET, HOST, NOW),
    db.prepare("INSERT INTO event_types (id,owner_user_id,scheduling_type,slug,title,duration_minutes,location_type,active,created_at) VALUES (?,?,'personal','call','Other call',30,'google_meet',1,?)").bind(OTHER_ET, OTHER, NOW),
    db.prepare("INSERT INTO calendar_connections (id,user_id,provider,provider_account_email,encrypted_tokens,calendar_ids_read_json,calendar_id_write,sync_status,created_at) VALUES ('conn_holiday',?,'google','host@holiday.test','x','[\"primary\"]','primary','ok',?)").bind(HOST, NOW),
  ])
  const nineToFive = [{ startMinute: 9 * 60, endMinute: 17 * 60 }]
  const repos = createD1Repositories(db, { consistency: 'bookmark' })
  for (const [id, user] of [['sch_holiday', HOST], ['sch_holiday_other', OTHER]] as const) {
    await repos.availability.saveIfAbsent(user, {
      id, userId: user, name: 'Working hours', isDefault: true, timezone: TZ,
      weekly: [[], nineToFive, nineToFive, nineToFive, nineToFive, nineToFive, []], overrides: [],
    } as never)
  }
  ;({ cookie, csrf } = await session(HOST))
  otherCookie = (await session(OTHER)).cookie
})

describe('holiday data on the Workers runtime', () => {
  it('computes every country without Temporal (which Workers lack)', () => {
    expect((globalThis as { Temporal?: unknown }).Temporal).toBeUndefined()
    for (const { code } of holidayCountries()) {
      expect(() => publicHolidaysInYear(code, null, 2027), code).not.toThrow()
    }
    expect(publicHolidaysInYear('GB', null, 2026).map((h) => h.date)).toContain('2026-12-28')
  })
})

describe('public holidays close the booking page', () => {
  it('by default, from the working-hours time zone, with no settings row', async () => {
    expect(await db.prepare('SELECT COUNT(*) AS n FROM holiday_settings WHERE user_id = ?').bind(HOST).first('n')).toBe(0)
    expect(await offeredOn('2026-12-28')).toBe(0)
    expect(await offeredOn('2026-12-29')).toBe(16)
    const page = await (await get('/holiday-host/call?date=2026-12-28&tz=Europe%2FLondon', '')).text()
    expect(page).toContain('No times available on this day')
    const open = await (await get('/holiday-host/call?date=2026-12-29&tz=Europe%2FLondon', '')).text()
    expect(open).not.toContain('No times available on this day')
  })

  it('switched off on the Calendars page, the holiday is bookable again; on again, closed', async () => {
    expect((await post('/dashboard/holidays', [['country', '']])).status).toBe(302)
    expect(await offeredOn('2026-12-28')).toBe(16)
    expect((await post('/dashboard/holidays', [['enabled', '1'], ['country', '']])).status).toBe(302)
    expect(await offeredOn('2026-12-28')).toBe(0)
  })

  it('a holiday the host keeps open takes bookings; the others stay closed', async () => {
    expect((await post('/dashboard/holidays', [['enabled', '1'], ['country', ''], ['keep_listed', '1'], ['keep', '2026-12-28']])).status).toBe(302)
    expect(await offeredOn('2026-12-28')).toBe(16)
    expect(await offeredOn('2026-12-25')).toBe(0)
    // A date that is not one of the listed holidays is never stored.
    await post('/dashboard/holidays', [['enabled', '1'], ['country', ''], ['keep_listed', '1'], ['keep', '2026-12-29'], ['keep', '2026-12-28']])
    const row = await db.prepare('SELECT keep_open_json FROM holiday_settings WHERE user_id = ?').bind(HOST).first<{ keep_open_json: string }>()
    expect(JSON.parse(row!.keep_open_json)).toEqual(['2026-12-28'])
    await post('/dashboard/holidays', [['enabled', '1'], ['country', ''], ['keep_listed', '1']])
    expect(await offeredOn('2026-12-28')).toBe(0)
  })

  it('switching off and on again keeps the days kept open (Codex round 1)', async () => {
    const keepOpen = async () =>
      JSON.parse((await db.prepare('SELECT keep_open_json AS k FROM holiday_settings WHERE user_id = ?').bind(HOST).first<{ k: string }>())!.k) as string[]
    await post('/dashboard/holidays', [['enabled', '1'], ['country', ''], ['keep_listed', '1'], ['keep', '2026-12-28']])
    expect(await keepOpen()).toEqual(['2026-12-28'])
    // Off: the page's form carries no keep-open boxes (nor their marker) ...
    await post('/dashboard/holidays', [['country', '']])
    const offPage = await (await get('/dashboard/connections')).text()
    expect(offPage).not.toContain('name="keep_listed"')
    expect(offPage).not.toContain('name="keep"')
    // ... so switching on again posts none either, and the choice survives.
    await post('/dashboard/holidays', [['enabled', '1'], ['country', '']])
    expect(await keepOpen()).toEqual(['2026-12-28'])
    expect(await offeredOn('2026-12-28')).toBe(16)
    expect(await offeredOn('2026-12-25')).toBe(0)
    // With the boxes on the page, unticking really removes it.
    await post('/dashboard/holidays', [['enabled', '1'], ['country', ''], ['keep_listed', '1']])
    expect(await keepOpen()).toEqual([])
  })

  it('a picked country and region replace the automatic one', async () => {
    // 30.08.2027 is England's summer bank holiday, not a national one.
    await post('/dashboard/holidays', [['enabled', '1'], ['country', 'GB'], ['region', 'ENG']])
    expect(await offeredOn('2027-08-30')).toBe(0)
    await post('/dashboard/holidays', [['enabled', '1'], ['country', 'GB'], ['region', '']])
    expect(await offeredOn('2027-08-30')).toBe(16)
    // A region of another country is dropped, not applied.
    await post('/dashboard/holidays', [['enabled', '1'], ['country', 'FR'], ['region', 'ENG']])
    const row = await db.prepare('SELECT country, region FROM holiday_settings WHERE user_id = ?').bind(HOST).first<{ country: string; region: string | null }>()
    expect(row).toEqual({ country: 'FR', region: null })
    // France has no Boxing Day: the 28th opens.
    expect(await offeredOn('2026-12-28')).toBe(16)
    await post('/dashboard/holidays', [['enabled', '1'], ['country', '']])
  })
})

describe('the Calendars page', () => {
  it('detects the country from a Google holiday calendar and says where it came from', async () => {
    calendarList = [
      { id: 'host@holiday.test', name: 'host@holiday.test', primary: true },
      { id: 'en.german#holiday@group.v.calendar.google.com', name: 'Holidays in Germany', primary: false },
    ]
    const html = await (await get('/dashboard/connections')).text()
    expect(html).toContain('Public holidays and time off')
    expect(html).toContain('Out-of-office events')
    expect(html).toContain('all-day events are Free')
    expect(html).toContain('Detected from your calendar “Holidays in Germany”.')
    expect(html).toContain('Automatic (Germany)')
    const row = await db.prepare('SELECT detected_country, detected_from FROM holiday_settings WHERE user_id = ?').bind(HOST).first()
    expect(row).toEqual({ detected_country: 'DE', detected_from: 'Holidays in Germany' })
    // Germany has no Boxing Day substitute: the 28th opens, 25.12 stays closed.
    expect(await offeredOn('2026-12-28')).toBe(16)
    expect(await offeredOn('2026-12-25')).toBe(0)
  })

  it('a failed calendar list keeps the country found earlier', async () => {
    const original = provider.listCalendars
    provider.listCalendars = async () => { throw new Error('down') }
    try {
      await get('/dashboard/connections')
      const row = await db.prepare('SELECT detected_country FROM holiday_settings WHERE user_id = ?').bind(HOST).first('detected_country')
      expect(row).toBe('DE')
    } finally {
      provider.listCalendars = original
    }
  })

  it('asks every connected account for its calendars at the same time (pt20)', async () => {
    await db.prepare("INSERT INTO calendar_connections (id,user_id,provider,provider_account_email,encrypted_tokens,calendar_ids_read_json,calendar_id_write,sync_status,created_at) VALUES ('conn_second',?,'google','second@holiday.test','x','[\"primary\"]','primary','ok',?)").bind(HOST, NOW).run()
    const original = provider.listCalendars
    let waiting = 0
    let mostAtOnce = 0
    provider.listCalendars = async () => {
      mostAtOnce = Math.max(mostAtOnce, ++waiting)
      await new Promise((resolve) => setTimeout(resolve, 20))
      waiting--
      return calendarList
    }
    try {
      const html = await (await get('/dashboard/connections')).text()
      expect(mostAtOnce).toBe(2)
      expect(html.indexOf('second@holiday.test')).toBeGreaterThan(-1)
    } finally {
      provider.listCalendars = original
      await db.prepare("DELETE FROM calendar_connections WHERE id = 'conn_second'").run()
    }
  })

  it('without a holiday calendar, falls back to the working-hours time zone', async () => {
    calendarList = [{ id: 'host@holiday.test', name: 'host@holiday.test', primary: true }]
    const html = await (await get('/dashboard/connections')).text()
    expect(html).toContain('Detected from the time zone of your working hours (Europe/London).')
    expect(html).toContain('Boxing Day (substitute day)')
    expect(await offeredOn('2026-12-28')).toBe(0)
  })

  it('refuses a save without the form token', async () => {
    const form = new FormData()
    form.append('enabled', '0')
    const res = await app.fetch(new Request(`${BASE}/dashboard/holidays`, { method: 'POST', body: form, headers: { cookie }, redirect: 'manual' }))
    expect(res.status).toBe(403)
    expect(await offeredOn('2026-12-28')).toBe(0)
  })
})

describe('the country is found without opening the Calendars page (Codex round 1)', () => {
  const GERMAN = { id: 'en.german#holiday@group.v.calendar.google.com', name: 'Holidays in Germany', primary: false }
  const detected = async (user: string) =>
    db.prepare('SELECT detected_country AS c, detected_from AS f, detected_checked_at AS t FROM holiday_settings WHERE user_id = ?').bind(user).first<{ c: string | null; f: string | null; t: number | null }>()

  it('saving calendar choices refreshes it', async () => {
    calendarList = [{ id: 'host@holiday.test', name: 'host@holiday.test', primary: true }, GERMAN]
    expect((await post('/dashboard/connections/conn_holiday', [['read', 'primary'], ['write', 'primary']])).status).toBe(302)
    expect(await detected(HOST)).toMatchObject({ c: 'DE', f: 'Holidays in Germany' })
    expect(await offeredOn('2026-12-28')).toBe(16)
    calendarList = [{ id: 'host@holiday.test', name: 'host@holiday.test', primary: true }]
    await post('/dashboard/connections/conn_holiday', [['read', 'primary'], ['write', 'primary']])
    expect(await detected(HOST)).toMatchObject({ c: null, f: null })
    expect(await offeredOn('2026-12-28')).toBe(0)
  })

  it('the scheduled job looks once at every host who connected before pt14', async () => {
    const OLD = 'usr_holiday_old'
    await db.batch([
      db.prepare('INSERT INTO users (id,email,name,tz,slug,created_at) VALUES (?,?,?,?,?,?)').bind(OLD, 'old@holiday.test', 'Old Host', TZ, 'holiday-old', NOW),
      db.prepare("INSERT INTO calendar_connections (id,user_id,provider,provider_account_email,encrypted_tokens,calendar_ids_read_json,calendar_id_write,sync_status,created_at) VALUES ('conn_old',?,'google','old@holiday.test','x','[\"primary\"]','primary','ok',?)").bind(OLD, NOW),
    ])
    expect(await detected(OLD)).toBeNull()
    calendarList = [GERMAN]
    listCalls = 0
    await backfillHolidayCountries(ports)
    expect(await detected(OLD)).toMatchObject({ c: 'DE', f: 'Holidays in Germany', t: NOW })
    expect(listCalls).toBe(1) // HOST was already looked at; only OLD is listed
    // Once: the next run lists nothing.
    listCalls = 0
    await backfillHolidayCountries(ports)
    expect(listCalls).toBe(0)
    calendarList = [{ id: 'host@holiday.test', name: 'host@holiday.test', primary: true }]
  })

  it('a calendar list that fails keeps the earlier country and never blocks booking', async () => {
    calendarList = [GERMAN]
    await post('/dashboard/connections/conn_holiday', [['read', 'primary'], ['write', 'primary']])
    expect((await detected(HOST))?.c).toBe('DE')
    const original = provider.listCalendars
    provider.listCalendars = async () => { throw new Error('provider down') }
    try {
      const res = await post('/dashboard/connections/conn_holiday', [['read', 'primary'], ['write', 'primary']])
      expect(res.status).toBe(302)
      expect((await detected(HOST))?.c).toBe('DE')
      expect(await offeredOn('2026-12-28')).toBe(16)
      expect(await offeredOn('2026-12-25')).toBe(0)
    } finally {
      provider.listCalendars = original
      calendarList = [{ id: 'host@holiday.test', name: 'host@holiday.test', primary: true }]
      await post('/dashboard/connections/conn_holiday', [['read', 'primary'], ['write', 'primary']])
    }
  })
})

describe('a failure in the holiday lookup fails open', () => {
  it('booking times show as normal, holidays not applied', async () => {
    const broken = {
      ...ports,
      repositories: (scope: RequestScope) => {
        const r = createD1Repositories(db, scope)
        return { ...r, holidays: { ...r.holidays, async forUser() { throw new Error('holiday table unreadable') } } }
      },
    } as EnginePorts
    const repos = createD1Repositories(db, { consistency: 'bookmark' })
    const s = await createSlotService(broken).forEventType({
      eventType: (await repos.eventTypes.byId(ET))!,
      hostUsers: [(await repos.users.byId(HOST))!],
      range: dayRange('2026-12-28', TZ),
      scope: { consistency: 'bookmark' },
    })
    expect(s.length).toBe(16)
    const page = await (await buildRouter(broken, createSlotService(broken)).fetch(
      new Request(`${BASE}/holiday-host/call?date=2026-12-28&tz=Europe%2FLondon`),
    )).text()
    expect(page).not.toContain('No times available on this day')
  })
})

describe('a failure inside the holiday library fails open', () => {
  it('booking times show as normal, and the failure is logged', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const lib = vi.spyOn(Holidays.prototype, 'getHolidays').mockImplementation(() => { throw new Error('library broke') })
    // A country no other test looked up, so nothing is cached in this isolate.
    await createD1Repositories(db, { consistency: 'bookmark' }).holidays.save(HOST, { enabled: true, country: 'IS', region: null, keepOpen: [] }, NOW)
    try {
      // 25.12 is a public holiday in Iceland and a working Friday here.
      expect(await offeredOn('2026-12-25')).toBe(16)
      expect(log).toHaveBeenCalled()
    } finally {
      lib.mockRestore()
      log.mockRestore()
    }
    // The library working again, the same day closes: the test above was real.
    expect(await offeredOn('2026-12-25')).toBe(0)
    await post('/dashboard/holidays', [['enabled', '1'], ['country', '']])
  })
})

describe('why is this time not offered', () => {
  it('needs a signed-in host', async () => {
    const res = await get('/dashboard/why-not-offered', '')
    expect([302, 303]).toContain(res.status)
  })

  it('names the holiday, and offers the next day', async () => {
    const html = await (await get(`/dashboard/why-not-offered?et=${ET}&date=2026-12-28`)).text()
    expect(html).toContain('Boxing Day (substitute day)')
    expect(html).toContain('is a public holiday')
    expect(html).toContain('0 of 16 times offered.')
    const next = await (await get(`/dashboard/why-not-offered?et=${ET}&date=2026-12-29`)).text()
    expect(next).toContain('16 of 16 times offered.')
  })

  it('names the calendar a busy time came from, never an event title', async () => {
    busy = [{ start: Date.parse('2026-12-29T10:00:00Z'), end: Date.parse('2026-12-29T11:00:00Z') }]
    try {
      const html = await (await get(`/dashboard/why-not-offered?et=${ET}&date=2026-12-29`)).text()
      expect(html).toContain('14 of 16 times offered.')
      expect(html).toContain('Busy in your Google calendar (host@holiday.test).')
    } finally {
      busy = []
    }
  })

  it('says when a calendar could not be read', async () => {
    unreachable = true
    try {
      const html = await (await get(`/dashboard/why-not-offered?et=${ET}&date=2026-12-29`)).text()
      expect(html).toContain('could not be read just now')
    } finally {
      unreachable = false
    }
  })

  it('says when the weekday is not a working day', async () => {
    const html = await (await get(`/dashboard/why-not-offered?et=${ET}&date=2027-01-02`)).text()
    expect(html).toContain('not a working day in your hours')
  })

  it('never explains another host’s meeting type', async () => {
    const res = await get(`/dashboard/why-not-offered?et=${OTHER_ET}&date=2026-12-29`)
    expect(res.status).toBe(404)
    const own = await get(`/dashboard/why-not-offered?et=${OTHER_ET}&date=2026-12-29`, otherCookie)
    expect(own.status).toBe(200)
  })

  it('refuses a date that is not a date', async () => {
    expect((await get(`/dashboard/why-not-offered?et=${ET}&date=2026-13-40`)).status).toBe(400)
  })
})

describe('account deletion', () => {
  it('removes the holiday settings row with the account', async () => {
    const repos = createD1Repositories(db, { consistency: 'bookmark' })
    await repos.holidays.save(OTHER, { enabled: false, country: 'DE', region: null, keepOpen: [] }, NOW)
    expect(await db.prepare('SELECT COUNT(*) AS n FROM holiday_settings WHERE user_id = ?').bind(OTHER).first('n')).toBe(1)
    await db.prepare('DELETE FROM event_types WHERE owner_user_id = ?').bind(OTHER).run()
    expect(await repos.account.deleteUser(OTHER, NOW)).not.toBe('refused')
    expect(await db.prepare('SELECT COUNT(*) AS n FROM holiday_settings WHERE user_id = ?').bind(OTHER).first('n')).toBe(0)
  })
})
