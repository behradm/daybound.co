/**
 * Meeting polls end to end, on real D1 with the real coordinator and queue
 * consumer: a host offers times, guests prove their address and vote, one
 * time becomes one meeting with everybody on it.
 */

import { env } from 'cloudflare:test'
import { beforeAll, describe, expect, it } from 'vitest'

import { buildRouter } from '../../src/http/router.js'
import { createCoordinator } from '../../src/adapters/coordinator.js'
import { createD1Repositories } from '../../src/adapters/d1/repositories.js'
import { createWebCrypto } from '../../src/adapters/crypto/webcrypto.js'
import { handleOne } from '../../src/adapters/queue/consumer.js'
import { createR2BlobStorage } from '../../src/adapters/storage/r2-blob.js'
import { localDateString } from '../../src/core/time/zone.js'
import { createSlotService } from '../../src/engine.js'
import { SESSION_ABSOLUTE_TTL_MS, SESSION_COOKIE_NAME, SESSION_TTL_MS } from '../../src/core/domain/auth-service.js'
import { parseInvitees, rankOptions, type PollParticipant } from '../../src/core/domain/polls.js'
import { createFakeEmailSender, createFakeRateLimiter, fakeConfig } from '../../src/testing/fakes.js'
import type { EnginePorts, EmailMessage, ExternalEvent, QueueMessage, RequestScope } from '../../src/ports.js'

const db = env.DB
const BASE = 'https://punctual.test'
const NOW = Date.now()
const HOST = 'usr_poll_host'
const ET = 'et_poll'
const key = (n: number) => btoa(String.fromCharCode(...Array.from({ length: 32 }, (_, i) => (n * 31 + i * 7) & 0xff)))
const crypto_ = createWebCrypto({ keys: { 1: key(1) }, currentVersion: 1, signingKey: key(9) })

const events: ExternalEvent[] = []
const deleted: string[] = []
const queued: QueueMessage[] = []
const email = createFakeEmailSender()
const provider = {
  async getBusy() { return [] },
  async createEvent(_c: unknown, e: ExternalEvent) { events.push(e); return { id: `ev_${events.length}` } },
  async updateEvent() {},
  async deleteEvent(_c: unknown, id: string) { deleted.push(id) },
}
const ports = {
  repositories: (scope: RequestScope) => createD1Repositories(db, scope),
  calendars: { get: () => provider, available: () => ['google'] },
  oauth: { forProvider: () => null, redirectUri: () => BASE },
  email,
  crypto: crypto_,
  cache: { async get() { return null }, async put() {}, async putUntil() {}, async delete() {} },
  blobCache: { async get() { return null }, async put() {} },
  blobStorage: createR2BlobStorage(env.AVATARS),
  clock: { now: () => Date.now() },
  queue: { async send(m: QueueMessage) { queued.push(m) }, async sendBatch(ms: QueueMessage[]) { queued.push(...ms) } },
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
type Body = Array<[string, string]>
const post = (path: string, body: Body, cookies = '') => {
  const form = new FormData()
  for (const [k, v] of body) form.append(k, v)
  return app.fetch(new Request(`${BASE}${path}`, { method: 'POST', body: form, headers: { cookie: cookies }, redirect: 'manual' }))
}
const get = (path: string, cookies = '') => app.fetch(new Request(`${BASE}${path}`, { headers: { cookie: cookies }, redirect: 'manual' }))
const hostPost = (path: string, body: Body) => post(path, [['csrf', csrf], ...body], cookie)

/** Deliver everything queued, including what delivery itself queues; returns the mails. */
async function drain(): Promise<EmailMessage[]> {
  const mails: EmailMessage[] = []
  while (queued.length > 0) {
    const m = queued.shift()!
    if (m.kind === 'email') mails.push(m.message)
    else await handleOne(m, ports)
  }
  return mails
}

async function freeStarts(n: number): Promise<number[]> {
  const repos = createD1Repositories(db, { consistency: 'bookmark' })
  const s = await slots.forEventType({
    eventType: (await repos.eventTypes.byId(ET))!,
    hostUsers: [(await repos.users.byId(HOST))!],
    range: { start: NOW + 9 * 86_400_000, end: NOW + 12 * 86_400_000 },
    scope: { consistency: 'bookmark' },
  })
  return s.slice(0, n).map((x) => x.start)
}
const day = (t: number) => localDateString(t, 'America/New_York')

async function createPoll(starts: number[], extra: Body = []): Promise<string> {
  const res = await hostPost('/dashboard/polls', [
    ['et', ET], ['from', day(starts[0]!)], ['to', day(starts.at(-1)!)], ['title', 'Investor meeting'],
    ...starts.map((s): [string, string] => ['start', String(s)]), ...extra,
  ])
  expect(res.status, await res.clone().text()).toBe(302)
  return res.headers.get('location')!.split('/').pop()!
}

/** Vote as a stranger: the code comes by email, and only then is anything saved. */
async function vote(poll: string, address: string, answers: Body): Promise<string> {
  const body: Body = [['tz', 'Europe/London'], ['name', address.split('@')[0]!], ['email', address], ...answers]
  expect(await (await post(`/p/${poll}`, body)).text()).toContain('Check your email')
  const code = email.sent.at(-1)!.subject.slice(0, 6)
  expect(email.sent.at(-1)!.to).toBe(address)
  const done = await post(`/p/${poll}`, [...body, ['code', code]])
  expect(done.status).toBe(303)
  return done.headers.get('set-cookie')!.split(';')[0]!
}

beforeAll(async () => {
  const token = crypto_.randomToken(32)
  const idHash = await crypto_.hash(token)
  cookie = `${SESSION_COOKIE_NAME}=${token}`
  csrf = await crypto_.hash(`csrf|${idHash}`)
  await db.batch([
    db.prepare('INSERT INTO users (id,email,name,tz,slug,created_at) VALUES (?,?,?,?,?,?)').bind(HOST, 'host@poll.test', 'Poll Host', 'America/New_York', 'poll-host', NOW),
    db.prepare('INSERT INTO sessions (id_hash,user_id,expires_at,absolute_expires_at,bookmark,created_at) VALUES (?,?,?,?,?,?)').bind(idHash, HOST, NOW + SESSION_TTL_MS, NOW + SESSION_ABSOLUTE_TTL_MS, null, NOW),
    db.prepare("INSERT INTO event_types (id,owner_user_id,scheduling_type,slug,title,duration_minutes,location_type,active,created_at) VALUES (?,?,'personal','hour','One hour talk',60,'google_meet',1,?)").bind(ET, HOST, NOW),
    db.prepare("INSERT INTO calendar_connections (id,user_id,provider,provider_account_email,encrypted_tokens,calendar_ids_read_json,calendar_id_write,sync_status,created_at) VALUES ('conn_poll',?,'google','host@poll.test','x','[\"primary\"]','primary','ok',?)").bind(HOST, NOW),
  ])
  const all = [{ startMinute: 0, endMinute: 1440 }]
  await createD1Repositories(db, { consistency: 'bookmark' }).availability.saveIfAbsent(HOST, {
    id: 'sch_poll', userId: HOST, name: 'Default', isDefault: true, timezone: 'America/New_York', weekly: [all, all, all, all, all, all, all], overrides: [],
  } as never)
})

describe('poll builder', () => {
  const fragment = (query: string, session = cookie) => app.fetch(new Request(`${BASE}/dashboard/polls/new?${query}`, {
    headers: { cookie: session, 'X-Poll-Times': '1' }, redirect: 'manual',
  }))
  const startsIn = (html: string) => [...html.matchAll(/<input\b(?=[^>]*name="start")[^>]*value="(\d+)"/g)].map((m) => Number(m[1]))
  const plusDays = (date: string, n: number) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10)

  it('explains polls before the first one, then opens the real poll and puts sharing first', async () => {
    const home = async () => (await get('/dashboard/polls', cookie)).text()
    const intro = await home()
    expect(intro).toContain('Find a time that works for everyone')
    expect(intro).toContain('Only you see the votes')
    expect(intro).toContain('href="/dashboard/polls/new"')

    const id = await createPoll(await freeStarts(2))
    const list = await home()
    expect(list).not.toContain('Design review')
    expect(list).toContain(`href="/dashboard/polls/${id}"`)
    expect(list).toContain('Investor meeting')
    const poll = await (await get(`/dashboard/polls/${id}`, cookie)).text()
    expect(poll).toContain('Your poll is ready')
    expect(poll).toContain('aria-label="Poll link"')
    expect(poll.indexOf('aria-label="Poll link"')).toBeLessThan(poll.indexOf('Proposed times'))
    expect(poll).not.toContain('0 of 0 answered')
    expect(poll).not.toContain('Book and invite 0')
  })

  it('gives a host with no active event type a direct way to set one up', async () => {
    await db.prepare('UPDATE event_types SET active = 0 WHERE id = ?').bind(ET).run()
    try {
      const html = await (await get('/dashboard/polls/new', cookie)).text()
      expect(html).toContain('href="/dashboard/event-types/new"')
      expect(html).not.toContain('Create poll link')
    } finally {
      await db.prepare('UPDATE event_types SET active = 1 WHERE id = ?').bind(ET).run()
    }
  })

  it('opens on real availability for seven host-local dates, then refreshes just the times', async () => {
    const today = day(Date.now())
    const html = await (await get('/dashboard/polls/new', cookie)).text()
    const first = startsIn(html)
    expect(first.length).toBeGreaterThan(1)
    expect([today, plusDays(today, 1)]).toContain(day(first[0]!))
    expect(day(first.at(-1)!)).toBe(plusDays(today, 6))
    const from = plusDays(today, 7)
    const res = await fragment(`et=${ET}&from=${from}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toContain('no-store')
    const times = await res.text()
    expect(times).toContain('data-poll-times')
    expect(times).not.toContain('name="csrf"')
    const next = startsIn(times)
    expect(day(next[0]!)).toBe(from)
    expect(day(next.at(-1)!)).toBe(plusDays(from, 6))

    // Both weeks' options go back through the same authoritative slot check.
    const created = await hostPost('/dashboard/polls', [
      ['title', 'Planning'], ['et', ET], ['from', today], ['to', plusDays(from, 6)],
      ['start', String(first.at(-1))], ['start', String(next[0])],
    ])
    expect(created.status).toBe(302)
    const id = created.headers.get('location')!.split('/').pop()!
    const poll = await ports.repositories({ consistency: 'bookmark' }).polls.byId(id)
    expect(poll?.options).toEqual([first.at(-1), next[0]])
  })

  it('requires a session and never falls back to another event when the selection becomes unavailable', async () => {
    expect((await fragment('', '')).status).toBe(302)
    const times = await (await fragment('et=missing')).text()
    expect(times).toContain('That event type is unavailable')
    expect(startsIn(times)).toEqual([])
    const res = await hostPost('/dashboard/polls', [['title', 'Pick a time']])
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('That event type is unavailable')
  })

  it('counts calendar days inclusively on both sides of daylight saving changes', async () => {
    for (const from of ['2027-03-01', '2027-10-25']) {
      const request = (n: number) => `from=${from}&to=${plusDays(from, n)}`
      expect(await (await fragment(request(20))).text()).not.toContain('Choose up to 21 days')
      expect(await (await fragment(request(21))).text()).toContain('Choose up to 21 days')
      const res = await hostPost('/dashboard/polls', [['et', ET], ['from', from], ['to', plusDays(from, 21)]])
      expect(res.status).toBe(400)
      expect(await res.text()).toContain('Choose up to 21 days')
    }
    expect(await (await fragment('from=2027-02-31')).text()).toContain('Choose valid dates')
  })

  it('rechecks the selection and preserves the draft when the host needs to fix it', async () => {
    const start = (await freeStarts(1))[0]!
    const from = day(start)
    const body: Body = [['et', ET], ['from', from], ['to', plusDays(from, 2)], ['title', 'Board & team'], ['start', String(start)]]
    const submit = async (...extra: Body) => {
      const res = await hostPost('/dashboard/polls', [...body, ...extra])
      expect(res.status).toBe(400)
      return res.text()
    }
    expect(await submit()).toContain('Choose at least two times')
    const stale = await submit(['start', String(start + 1)])
    expect(stale).toContain('no longer free')
    expect(stale).toContain('Board &amp; team')
    expect(startsIn(stale)).toContain(start)
    expect(startsIn(stale)).not.toContain(start + 1)
    const more = Array.from({ length: 40 }, (_, i): [string, string] => ['start', String(start + (i + 1) * 3_600_000)])
    expect(await submit(...more)).toContain('Choose up to 40 times')
  })
})

describe('meeting polls', () => {
  it('offers times, collects proven votes, books one meeting for everyone, and cancels it for everyone', async () => {
    const starts = await freeStarts(3)
    const id = await createPoll(starts, [['invitees', '* Anna Smith, anna@x.test\nben@x.test'], ['places', 'Video call\nIn person']])

    // Held: nobody can take an offered time through the ordinary booking page.
    expect((await freeStarts(5)).some((s) => starts.includes(s))).toBe(false)

    const anna = await vote(id, 'anna@x.test', [[`t_${starts[1]}`, 'yes'], ['place', 'In person']])
    await vote(id, 'carl@x.test', [[`t_${starts[0]}`, 'yes'], [`t_${starts[1]}`, 'maybe']])

    // Anna changes her mind: no second code, and no second row.
    const again = await post(`/p/${id}`, [['tz', 'Europe/London'], ['name', 'Anna Smith'], [`t_${starts[1]}`, 'yes'], [`t_${starts[2]}`, 'maybe']], anna)
    expect(again.status).toBe(303)
    const rows = await db.prepare('SELECT email, tier FROM poll_participants WHERE poll_id = ? ORDER BY email').bind(id).all<{ email: string; tier: string }>()
    expect(rows.results).toEqual([{ email: 'anna@x.test', tier: 'required' }, { email: 'ben@x.test', tier: 'normal' }, { email: 'carl@x.test', tier: 'normal' }])

    // A guest sees their own answers and nobody else.
    const mine = await (await get(`/p/${id}`, anna)).text()
    expect(mine).toContain('anna@x.test')
    for (const secret of ['carl', 'ben@x.test', 'Must attend']) expect(mine).not.toContain(secret)
    expect(await (await get(`/p/${id}`)).text()).not.toContain('anna')

    // Nobody became a user of the instance.
    expect(await db.prepare("SELECT COUNT(*) AS n FROM users WHERE email LIKE '%@x.test'").first('n')).toBe(0)

    const host = await (await get(`/dashboard/polls/${id}`, cookie)).text()
    expect(host).toContain('2 of 3 answered')
    expect(host).toContain(`value="${starts[1]}" form="pu-book" required checked`)
    expect(host).toContain('not on your list')

    expect((await hostPost(`/dashboard/polls/${id}/book`, [['start', String(starts[1])]])).status).toBe(302)
    const mails = await drain()
    expect(mails.map((m) => m.to).sort()).toEqual(['anna@x.test', 'ben@x.test', 'carl@x.test', 'host@poll.test'])
    const toAnna = mails.find((m) => m.to === 'anna@x.test')!
    expect(toAnna.subject).toContain('Investor meeting')
    const ics = atob(toAnna.attachments![0]!.content)
    for (const text of [toAnna.html, toAnna.text, ics]) {
      expect(text).not.toContain('carl')
      expect(text).not.toContain('/booking/')
      expect(text).not.toContain('One hour talk')
    }
    expect(events).toHaveLength(1)
    expect(events[0]!.attendees.map((a) => a.email).sort()).toEqual(['anna@x.test', 'ben@x.test', 'carl@x.test', 'host@poll.test'])
    expect(events[0]!.attendees.some((a) => a.optional)).toBe(false)
    expect(events[0]!.hideAttendees).toBe(true)
    expect(events[0]!.description).not.toContain('@x.test')

    // Booked once. The other times are free again.
    expect((await hostPost(`/dashboard/polls/${id}/book`, [['start', String(starts[0])]])).status).toBe(409)
    const free = await freeStarts(5)
    expect(free).toContain(starts[2])
    expect(free).not.toContain(starts[1])
    expect((await post(`/p/${id}`, [['name', 'Late'], ['email', 'late@x.test']])).status).toBe(409)
    expect(await (await get(`/p/${id}`)).text()).toContain('The meeting is set')

    const bookingId = (await db.prepare('SELECT booking_id FROM polls WHERE id = ?').bind(id).first<string>('booking_id'))!

    // Moving it keeps everyone; cancelling tells everyone.
    expect((await hostPost(`/dashboard/bookings/${bookingId}/reschedule`, [['start', String(starts[2])]])).status).toBe(302)
    expect((await drain()).map((m) => m.to).sort()).toEqual(['anna@x.test', 'ben@x.test', 'carl@x.test', 'host@poll.test'])
    expect(await (await get(`/p/${id}`)).text()).toContain('The meeting is set')
    const movedId = (await db.prepare('SELECT rescheduled_to FROM bookings WHERE id = ?').bind(bookingId).first<string>('rescheduled_to'))!
    expect((await hostPost(`/dashboard/bookings/${movedId}/cancel`, [])).status).toBe(302)
    expect((await drain()).map((m) => m.to).sort()).toEqual(['anna@x.test', 'ben@x.test', 'carl@x.test', 'host@poll.test'])
    expect(deleted).toEqual(['ev_1', 'ev_2'])
  })

  it('saves nothing without the right code, and stops guessing after five tries', async () => {
    const id = await createPoll(await freeStarts(2))
    const body: Body = [['tz', 'UTC'], ['name', 'Eve'], ['email', 'eve@x.test']]
    await post(`/p/${id}`, body)
    const real = email.sent.at(-1)!.subject.slice(0, 6)
    const wrong = real === '000000' ? '000001' : '000000'
    for (let i = 0; i < 5; i++) expect((await post(`/p/${id}`, [...body, ['code', wrong]])).status).toBe(400)
    expect((await post(`/p/${id}`, [...body, ['code', real]])).status).toBe(400)
    expect(await db.prepare('SELECT answered_at FROM poll_participants WHERE poll_id = ?').bind(id).first('answered_at')).toBeNull()
    // An address that never proved itself is not a participant.
    expect(await (await get(`/dashboard/polls/${id}`, cookie)).text()).not.toContain('eve@x.test')
    // Closing gives the times back.
    const before = await freeStarts(1)
    await hostPost(`/dashboard/polls/${id}/close`, [])
    expect((await freeStarts(1))[0]).toBeLessThan(before[0]!)
  })

  it('a personal link signs in one person to one poll, and a forged one does nothing', async () => {
    const a = await createPoll(await freeStarts(2), [['invitees', 'vip@x.test']])
    const b = await createPoll(await freeStarts(2))
    const link = (await (await get(`/dashboard/polls/${a}`, cookie)).text()).match(/\/p\/[^"]*\?k=[^"]+/)![0]
    const res = await get(link)
    expect(res.status).toBe(302)
    const signed = res.headers.get('set-cookie')!.split(';')[0]!
    expect(await (await get(`/p/${a}`, signed)).text()).toContain('vip@x.test')
    expect(await (await get(`/p/${b}`, signed)).text()).not.toContain('vip@x.test')
    expect((await get(`/p/${a}?k=vip%40x.test.AAAA`)).status).toBe(200)
  })
})

describe('one poll, one meeting', () => {
  it('a second outcome cannot be written, even when the poll looks open again', async () => {
    const starts = await freeStarts(2)
    const id = await createPoll(starts)
    await vote(id, 'late-first@x.test', [])
    expect((await hostPost(`/dashboard/polls/${id}/book`, [['start', String(starts[0])], ['address', '1 Main St']])).status).toBe(302)
    await drain()
    const booked = await db.prepare('SELECT booking_id FROM polls WHERE id = ?').bind(id).first<string>('booking_id')
    const page = await (await get(`/dashboard/bookings/${booked}`, cookie)).text()
    expect(page).toContain('1 Main St')
    // The worst case: the record of the booking was lost, and the idempotency key with it.
    await db.batch([db.prepare("UPDATE polls SET status = 'open', booking_id = NULL WHERE id = ?").bind(id), db.prepare('DELETE FROM idempotency_keys')])
    expect((await hostPost(`/dashboard/polls/${id}/book`, [['start', String(starts[1])]])).status).toBe(409)
    expect(await db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE poll_id = ? AND status = 'confirmed'").bind(id).first('n')).toBe(1)
    expect(await db.prepare('SELECT status FROM polls WHERE id = ?').bind(id).first('status')).toBe('booked')
    // Even with the meeting cancelled, the poll's one outcome stays its only one.
    await db.prepare("UPDATE bookings SET status = 'cancelled' WHERE poll_id = ?").bind(id).run()
    await db.prepare("UPDATE polls SET status = 'open', booking_id = NULL WHERE id = ?").bind(id).run()
    await db.prepare('DELETE FROM idempotency_keys').run()
    expect((await hostPost(`/dashboard/polls/${id}/book`, [['start', String(starts[1])]])).status).toBe(409)
    expect(await db.prepare('SELECT COUNT(*) AS n FROM bookings WHERE poll_id = ?').bind(id).first('n')).toBe(1)
    expect((await get(`/dashboard/polls/new?et=${ET}&from=2026-02-30&to=2026-03-05`, cookie)).status).toBe(200)
  })

  it('a double-clicked form makes one poll, and its event type cannot be deleted under it', async () => {
    const starts = await freeStarts(2)
    const body: Body = [['et', ET], ['from', day(starts[0]!)], ['to', day(starts[1]!)], ['title', 'Twice'], ...starts.map((s): [string, string] => ['start', String(s)])]
    const both = await Promise.all([hostPost('/dashboard/polls', body), hostPost('/dashboard/polls', body)])
    expect(both.map((r) => r.status).sort()).toEqual([302, 400])
    expect((await hostPost(`/dashboard/event-types/${ET}/delete`, [])).status).toBe(409)
  })
})

describe('poll rules', () => {
  const p = (tier: PollParticipant['tier'], answers: PollParticipant['answers']): PollParticipant => ({ email: 'a@b.co', name: '', tier, listed: true, answers, places: [], note: '', answeredAt: 1, tz: 'UTC' })
  it('puts required people before a crowd', () => {
    const ranked = rankOptions([1, 2], [p('required', { '2': 'maybe' }), p('normal', { '1': 'yes' }), p('normal', { '1': 'yes' })])
    expect(ranked.map((r) => r.start)).toEqual([2, 1])
    expect(ranked[1]!.missingRequired).toHaveLength(1)
  })
  it('reads invitees however they are pasted', () => {
    expect(parseInvitees('* Anna Smith <Anna@X.co>\nBen, ben@x.co\n\nplain@x.co\nnobody')).toEqual({
      people: [
        { email: 'anna@x.co', name: 'Anna Smith', tier: 'required' },
        { email: 'ben@x.co', name: 'Ben', tier: 'normal' },
        { email: 'plain@x.co', name: '', tier: 'normal' },
      ],
      bad: ['nobody'],
    })
  })
})
