/// <reference types="@cloudflare/vitest-pool-workers" />

/**
 * Daybound platform security fixes, under the real Workers runtime (real D1,
 * the real rate-limiter Durable Object, the real coordinator).
 *
 * Daybound is one shared install where strangers sign up, so each test here
 * is one way a signed-up user (or an anonymous visitor) could reach other
 * users or the operator: rate limits stepped around, the booking form used
 * to mail strangers, webhooks fanned out or redirected, a team calendar read
 * or taken, oversized uploads, and pages framed by another site.
 */

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createExecutionContext, env } from 'cloudflare:test'
import { buildPorts, type Env } from '../../src/index.js'
import { createEngine } from '../../src/engine.js'
import { createApiKey } from '../../src/core/domain/auth-flows.js'
import { SESSION_ABSOLUTE_TTL_MS, SESSION_COOKIE_NAME, SESSION_TTL_MS } from '../../src/core/domain/auth-service.js'
import { handleOne } from '../../src/adapters/queue/consumer.js'
import { MAX_WEBHOOKS_PER_USER } from '../../src/http/abuse-limits.js'
import type { EnginePorts } from '../../src/ports.js'
import type { EventType, User } from '../../src/core/domain/types.js'

const BASE = 'https://punctual.test'
const DAY = 24 * 60 * 60 * 1000
/** Midnight UTC two days out: inside every horizon, clear of minimum notice. */
const DAY_AFTER_TOMORROW = Math.floor(Date.now() / DAY) * DAY + 2 * DAY
const ALL_DAY = JSON.stringify(Array(7).fill([{ startMinute: 0, endMinute: 24 * 60 }]))

function makePorts(overrides: EnginePorts['config']['rateLimits'] = {}): EnginePorts {
  const ports = buildPorts({ ...env, BASE_URL: BASE } as Env)
  ports.config.rateLimits = overrides
  return ports
}

function fetchVia(ports: EnginePorts, path: string, init: RequestInit = {}): Promise<Response> {
  return createEngine(ports).fetch(new Request(`${BASE}${path}`, init), env, createExecutionContext())
}

let counter = 0

/** A user with an all-day schedule and one personal event type, inserted directly. */
async function seedBookable(prefix: string): Promise<{ userId: string; slug: string; eventTypeId: string; eventSlug: string }> {
  const n = ++counter
  const userId = `u_${prefix}_${n}`
  const slug = `${prefix}-${n}`
  const eventTypeId = `et_${prefix}_${n}`
  const now = Date.now()
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id,email,name,tz,slug,created_at) VALUES (?,?,?,?,?,?)').bind(
      userId, `${slug}@example.com`, 'Host', 'UTC', slug, now,
    ),
    env.DB.prepare(
      'INSERT INTO schedules (id,user_id,name,is_default,timezone,weekly_json,overrides_json,updated_at) VALUES (?,?,?,?,?,?,?,?)',
    ).bind(`sch_${prefix}_${n}`, userId, 'All day', 1, 'UTC', ALL_DAY, '[]', now),
    env.DB.prepare(
      `INSERT INTO event_types
       (id,owner_user_id,owner_team_id,scheduling_type,slug,title,description,duration_minutes,
        slot_interval_minutes,buffer_before_minutes,buffer_after_minutes,min_notice_minutes,
        max_horizon_days,max_per_day,location_type,location_value,questions_json,active,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(eventTypeId, userId, null, 'personal', 'intro', 'Intro', '', 30, null, 0, 0, 0, 60, null, 'phone', null, '[]', 1, now),
  ])
  return { userId, slug, eventTypeId, eventSlug: 'intro' }
}

function confirm(
  ports: EnginePorts,
  page: { slug: string; eventSlug: string },
  fields: { start: number; email: string; ip: string; embed?: boolean },
): Promise<Response> {
  const form = new URLSearchParams({ start: String(fields.start), tz: 'UTC', name: 'Guest', email: fields.email })
  if (fields.embed) form.set('embed', '1')
  return fetchVia(ports, `/${page.slug}/${page.eventSlug}/confirm`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': fields.ip },
    body: form,
  })
}

async function bookingsFor(eventTypeId: string): Promise<number> {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM bookings WHERE event_type_id = ?').bind(eventTypeId).first<{ n: number }>()
  return row?.n ?? 0
}

/** A user + one event type + an API key, through the repositories (as api.test.ts does). */
async function seedApiUser(ports: EnginePorts, tag: string): Promise<{ user: User; eventType: EventType; apiKey: string }> {
  const n = ++counter
  const repos = ports.repositories({ consistency: 'bookmark' })
  const user = await repos.users.create({
    id: `usr_${tag}_${n}`, email: `${tag}${n}@punctual.test`, name: 'API Host', tz: 'UTC', slug: `${tag}${n}`,
    avatarKey: null, company: null, jobTitle: null, companyUrl: null, role: 'member',
  })
  if (!user) throw new Error('seedApiUser: slug collided')
  const workday = [{ startMinute: 0, endMinute: 24 * 60 }]
  await repos.availability.create(user.id, {
    id: `sch_${tag}_${n}`, userId: user.id, name: 'Working hours', isDefault: true, timezone: 'UTC',
    weekly: [workday, workday, workday, workday, workday, workday, workday], overrides: [],
  })
  const eventType = await repos.eventTypes.create({
    id: `evt_${tag}_${n}`, ownerUserId: user.id, ownerTeamId: null, schedulingType: 'personal', slug: '30min',
    title: 'Thirty', description: '', durationMinutes: 30, slotIntervalMinutes: null, bufferBeforeMinutes: 0,
    bufferAfterMinutes: 0, minNoticeMinutes: 0, maxHorizonDays: 60, maxPerDay: null, locationType: 'phone',
    locationValue: null, questions: [], active: true, scheduleId: null,
  })
  const { raw } = await createApiKey({ repos, crypto: ports.crypto }, { userId: user.id, name: 'k', scopes: ['*'], now: Date.now() })
  return { user, eventType, apiKey: raw }
}

function api(ports: EnginePorts, path: string, key: string, init: RequestInit & { ip?: string } = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  headers.set('authorization', `Bearer ${key}`)
  if (init.ip) headers.set('cf-connecting-ip', init.ip)
  if (init.body) headers.set('content-type', 'application/json')
  return fetchVia(ports, `/api/v1${path}`, { ...init, headers })
}

async function seedSession(ports: EnginePorts, userId: string): Promise<string> {
  const token = ports.crypto.randomToken(32)
  const now = Date.now()
  await env.DB.prepare(
    'INSERT INTO sessions (id_hash,user_id,expires_at,absolute_expires_at,bookmark,created_at) VALUES (?,?,?,?,?,?)',
  ).bind(await ports.crypto.hash(token), userId, now + SESSION_TTL_MS, now + SESSION_ABSOLUTE_TTL_MS, null, now).run()
  return `${SESSION_COOKIE_NAME}=${token}`
}

beforeAll(async () => {
  // Same migrations setup.ts applies; repeated so this file runs on its own.
  const { applyD1Migrations } = await import('cloudflare:test')
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)
})

afterEach(() => {
  vi.restoreAllMocks()
})

// ---------------------------------------------------------------------------
// 1. IPv6 rate-limit keys
// ---------------------------------------------------------------------------

describe('rate limits key IPv6 clients by their /64', () => {
  it('addresses in one /64 share the public booking limit (10/hour); another /64 does not', async () => {
    const ports = makePorts()
    const statuses: number[] = []
    for (let i = 1; i <= 11; i++) {
      // A page that does not exist: the limit is checked before the lookup.
      const res = await confirm(ports, { slug: 'nobody-v6', eventSlug: 'none' }, {
        start: DAY_AFTER_TOMORROW, email: 'x@example.com', ip: `2001:db8:64:1::${i.toString(16)}`,
      })
      statuses.push(res.status)
    }
    expect(statuses.slice(0, 10).every((s) => s === 404)).toBe(true)
    expect(statuses[10]).toBe(429)

    const other = await confirm(ports, { slug: 'nobody-v6', eventSlug: 'none' }, {
      start: DAY_AFTER_TOMORROW, email: 'x@example.com', ip: '2001:db8:64:2::1',
    })
    expect(other.status).toBe(404)
  })
})

// ---------------------------------------------------------------------------
// 2. The booking form cannot be used to mail strangers in bulk
// ---------------------------------------------------------------------------

describe('booking limits per guest email and per event type', () => {
  it('a 4th public booking for the same inbox within the hour is refused, however the address is written', async () => {
    const ports = makePorts()
    const page = await seedBookable('mailcap')
    const addresses = ['victim@example.com', 'Victim+a@Example.com', 'victim+b@example.com', 'VICTIM+c@example.com']
    const statuses: number[] = []
    for (const [i, email] of addresses.entries()) {
      // A new network each time: the per-IP limit is not what stops this.
      const res = await confirm(ports, page, { start: DAY_AFTER_TOMORROW + i * 3_600_000, email, ip: `198.51.100.${10 + i}` })
      statuses.push(res.status)
    }
    expect(statuses).toEqual([200, 200, 200, 429])
    expect(await bookingsFor(page.eventTypeId)).toBe(3)
  })

  it('one booking link takes at most its per-hour number of bookings, from any guests and networks', async () => {
    const ports = makePorts({ 'booking:event_type': { limit: 2, windowSeconds: 3600 } })
    const page = await seedBookable('etcap')
    const statuses: number[] = []
    for (let i = 0; i < 3; i++) {
      const res = await confirm(ports, page, {
        start: DAY_AFTER_TOMORROW + i * 3_600_000, email: `guest${i}@example.org`, ip: `198.51.100.${40 + i}`,
      })
      statuses.push(res.status)
    }
    expect(statuses).toEqual([200, 200, 429])
    expect(await bookingsFor(page.eventTypeId)).toBe(2)
  })

  it('REST POST /bookings is limited per user across all of their keys', async () => {
    const ports = makePorts({ 'api:bookings:user': { limit: 2, windowSeconds: 3600 } })
    const seed = await seedApiUser(ports, 'restcap')
    const repos = ports.repositories({ consistency: 'bookmark' })
    const second = await createApiKey({ repos, crypto: ports.crypto }, { userId: seed.user.id, name: 'k2', scopes: ['*'], now: Date.now() })
    const statuses: number[] = []
    for (let i = 0; i < 3; i++) {
      const res = await api(ports, '/bookings', i === 1 ? second.raw : seed.apiKey, {
        method: 'POST',
        body: JSON.stringify({
          eventTypeId: seed.eventType.id, start: DAY_AFTER_TOMORROW + i * 3_600_000,
          guestName: 'G', guestEmail: `g${i}@example.net`, guestTimezone: 'UTC',
        }),
      })
      statuses.push(res.status)
    }
    expect(statuses).toEqual([201, 201, 429])
  })

  it('MCP create_booking draws on the same per-user bucket as REST', async () => {
    const ports = makePorts({ 'api:bookings:user': { limit: 1, windowSeconds: 3600 } })
    const seed = await seedApiUser(ports, 'mcpcap')
    const viaRest = await api(ports, '/bookings', seed.apiKey, {
      method: 'POST',
      body: JSON.stringify({ eventTypeId: seed.eventType.id, start: DAY_AFTER_TOMORROW, guestName: 'G', guestEmail: 'g@example.net' }),
    })
    expect(viaRest.status).toBe(201)
    const viaMcp = await fetchVia(ports, '/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${seed.apiKey}` },
      body: JSON.stringify({
        jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name: 'create_booking', arguments: { eventTypeId: seed.eventType.id, start: DAY_AFTER_TOMORROW + 3_600_000, guestName: 'G', guestEmail: 'h@example.net' } },
      }),
    })
    const body = (await viaMcp.json()) as { result?: { isError?: boolean; content: Array<{ text: string }> } }
    expect(body.result?.isError).toBe(true)
    expect(body.result?.content[0]?.text).toContain('Booking limit reached')
    expect(await bookingsFor(seed.eventType.id)).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// 3. Webhooks
// ---------------------------------------------------------------------------

describe('webhooks', () => {
  it(`caps an account at ${MAX_WEBHOOKS_PER_USER} webhooks`, async () => {
    const ports = makePorts()
    const seed = await seedApiUser(ports, 'whcap')
    const create = () =>
      api(ports, '/webhooks', seed.apiKey, {
        method: 'POST',
        body: JSON.stringify({ url: 'https://hooks.example.com/in', events: ['booking.created'] }),
      })
    for (let i = 0; i < MAX_WEBHOOKS_PER_USER; i++) expect((await create()).status).toBe(201)
    const over = await create()
    expect(over.status).toBe(409)
    const rows = await env.DB.prepare('SELECT COUNT(*) AS n FROM webhooks WHERE user_id = ?').bind(seed.user.id).first<{ n: number }>()
    expect(rows?.n).toBe(MAX_WEBHOOKS_PER_USER)
  })

  it('delivery does not follow a redirect and counts a 3xx as a failure', async () => {
    const ports = makePorts()
    const seed = await seedApiUser(ports, 'whredir')
    const repos = ports.repositories({ consistency: 'bookmark' })
    await repos.webhooks.create({
      id: 'whk_redirect', userId: seed.user.id, secret: 'sekret', url: 'https://hooks.example.com/moved',
      events: ['booking.created'], active: true, createdAt: Date.now(),
    })
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest' } }),
    )
    await expect(
      handleOne({ kind: 'webhook', webhookId: 'whk_redirect', event: 'booking.created', payload: {}, attempt: 1 }, ports),
    ).rejects.toThrow(/redirect/)
    expect(spy).toHaveBeenCalledTimes(1)
    expect((spy.mock.calls[0]![1] as RequestInit).redirect).toBe('manual')
  })
})

// ---------------------------------------------------------------------------
// 4. Failed API authentication is limited per network
// ---------------------------------------------------------------------------

describe('failed API authentication per network', () => {
  it('after 30 failures a network is refused before any key lookup, even with a fresh prefix', async () => {
    const ports = makePorts()
    const ip = '203.0.113.200'
    const random = (i: number) => `pk_${`r${i}`.padEnd(8, 'x').slice(0, 8)}_${'s'.repeat(20)}`
    for (let i = 0; i < 30; i++) {
      expect((await api(ports, '/event-types', random(i), { ip })).status).toBe(401)
    }
    const blocked = await api(ports, '/event-types', 'pk_ZZZZZZZZ_freshsecretvalue', { ip })
    expect(blocked.status).toBe(429)
    // Malformed keys count too, and another network is unaffected.
    expect((await api(ports, '/event-types', 'pk_ZZZZZZZZ_freshsecretvalue', { ip: '203.0.113.201' })).status).toBe(401)
  })

  it('successful calls never count against the network', async () => {
    const ports = makePorts({ 'api:auth_fail:ip': { limit: 2, windowSeconds: 600 } })
    const seed = await seedApiUser(ports, 'authok')
    const ip = '203.0.113.210'
    for (let i = 0; i < 5; i++) expect((await api(ports, '/event-types', seed.apiKey, { ip })).status).toBe(200)
  })
})

// ---------------------------------------------------------------------------
// 5. Upload size is checked before the body is parsed
// ---------------------------------------------------------------------------

describe('dashboard uploads', () => {
  it('a body over 6 MB is refused with 413 before the form is read', async () => {
    const ports = makePorts()
    for (const path of ['/dashboard/settings/avatar', '/dashboard/admin/logo', '/dashboard/event-types/evt_x/logo']) {
      const res = await fetchVia(ports, path, {
        method: 'POST',
        // Stated explicitly: a Request built in-process carries no
        // Content-Length of its own, and the edge always sets one.
        headers: { 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(7 * 1024 * 1024) },
        body: new Uint8Array(7 * 1024 * 1024),
      })
      expect(res.status, path).toBe(413)
    }
  })

  it('an ordinary dashboard POST still reaches its route', async () => {
    const ports = makePorts()
    const res = await fetchVia(ports, '/dashboard/settings/avatar', { method: 'POST', body: new FormData() })
    // No session: the route's own guard answers, not the size check.
    expect(res.status).toBe(302)
  })
})

// ---------------------------------------------------------------------------
// 6. Security headers
// ---------------------------------------------------------------------------

describe('security headers', () => {
  function expectBase(res: Response): void {
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('strict-transport-security')).toBe('max-age=31536000; includeSubDomains')
  }
  function expectNoFraming(res: Response): void {
    expect(res.headers.get('x-frame-options')).toBe('DENY')
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
  }
  function expectFrameable(res: Response): void {
    expect(res.headers.get('x-frame-options')).toBeNull()
    expect(res.headers.get('content-security-policy') ?? '').not.toContain('frame-ancestors')
  }

  it('denies framing on the dashboard, sign-in, the home page and 404s', async () => {
    const ports = makePorts()
    for (const path of ['/dashboard', '/login', '/', '/api/v1/event-types', '/a/b/c/d']) {
      const res = await fetchVia(ports, path)
      expectBase(res)
      expectNoFraming(res)
      expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
    }
  })

  it('lets the booking page, its confirm step and embed.js be framed', async () => {
    const ports = makePorts()
    const page = await seedBookable('frame')
    const booking = await fetchVia(ports, `/${page.slug}/${page.eventSlug}?embed=1`, { headers: { 'cf-connecting-ip': '192.0.2.50' } })
    expect(booking.status).toBe(200)
    expectBase(booking)
    expectFrameable(booking)

    const confirmGet = await fetchVia(ports, `/${page.slug}/${page.eventSlug}/confirm?start=${DAY_AFTER_TOMORROW}&embed=1`, {
      headers: { 'cf-connecting-ip': '192.0.2.50' },
    })
    expect(confirmGet.status).toBe(200)
    expectFrameable(confirmGet)

    const booked = await confirm(ports, page, { start: DAY_AFTER_TOMORROW, email: 'framed@example.com', ip: '192.0.2.51', embed: true })
    expect(booked.status).toBe(200)
    expectFrameable(booked)
    // The manage page refuses framing, so inside the embed it opens in a new tab.
    expect(await booked.text()).toMatch(/href="[^"]*\/booking\/[^"]*" target="_blank" rel="noopener">Reschedule or cancel/)

    const script = await fetchVia(ports, '/embed.js')
    expectBase(script)
    expectFrameable(script)
  })

  it('the guest manage page sends no referrer and is never cached', async () => {
    const ports = makePorts()
    const res = await fetchVia(ports, '/booking/bk_missing?token=secret-token')
    expectNoFraming(res)
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('no HSTS when the deployment is not served over https', async () => {
    const ports = buildPorts({ ...env, BASE_URL: 'http://localhost:8787' } as Env)
    const res = await createEngine(ports).fetch(new Request('http://localhost:8787/login'), env, createExecutionContext())
    expect(res.headers.get('strict-transport-security')).toBeNull()
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
  })
})

// ---------------------------------------------------------------------------
// 7. Team access
// ---------------------------------------------------------------------------

describe('team access', () => {
  it('GET /slots shows which hosts are free only to a team manager', async () => {
    const ports = makePorts()
    const admin = await seedApiUser(ports, 'slotadmin')
    const member = await seedApiUser(ports, 'slotmember')
    const repos = ports.repositories({ consistency: 'bookmark' })
    const team = await repos.teams.createWithFirstMember(
      { id: 'team_slots_leak', name: 'Slots Team', slug: 'slots-leak-team', logoKey: null },
      { userId: admin.user.id, role: 'admin', rrWeight: 1 },
    )
    await repos.teams.addMember({ teamId: team!.id, userId: member.user.id, role: 'member', rrWeight: 1 })
    await repos.eventTypes.create({
      ...admin.eventType, id: 'evt_slots_leak', ownerUserId: null, ownerTeamId: team!.id,
      schedulingType: 'round_robin', slug: 'leak-call', scheduleId: null,
    })

    const asMember = await api(ports, '/slots?eventTypeId=evt_slots_leak', member.apiKey)
    expect(asMember.status).toBe(200)
    const memberSlots = ((await asMember.json()) as { data: Array<Record<string, unknown>> }).data
    expect(memberSlots.length).toBeGreaterThan(0)
    expect(memberSlots.every((s) => !('eligibleHostIds' in s))).toBe(true)

    const asAdmin = await api(ports, '/slots?eventTypeId=evt_slots_leak', admin.apiKey)
    const adminSlots = ((await asAdmin.json()) as { data: Array<Record<string, unknown>> }).data
    expect(adminSlots.length).toBeGreaterThan(0)
    expect(adminSlots.every((s) => Array.isArray(s['eligibleHostIds']))).toBe(true)
  })

  it('a team admin cannot move a team event type into their personal account', async () => {
    const ports = makePorts()
    const admin = await seedApiUser(ports, 'moveadmin')
    const repos = ports.repositories({ consistency: 'bookmark' })
    const team = await repos.teams.createWithFirstMember(
      { id: 'team_no_move', name: 'No Move Team', slug: 'no-move-team', logoKey: null },
      { userId: admin.user.id, role: 'admin', rrWeight: 1 },
    )
    await repos.eventTypes.create({
      ...admin.eventType, id: 'evt_no_move', ownerUserId: null, ownerTeamId: team!.id,
      schedulingType: 'round_robin', slug: 'team-call', scheduleId: null,
    })
    const cookie = await seedSession(ports, admin.user.id)
    const editPage = await fetchVia(ports, '/dashboard/event-types/evt_no_move', { headers: { cookie } })
    const csrf = /name="csrf" value="([^"]+)"/.exec(await editPage.text())?.[1] ?? ''
    expect(csrf).not.toBe('')

    const form = new FormData()
    for (const [k, v] of Object.entries({
      csrf, owner: '', title: 'Team call', slug: 'team-call', durationMinutes: '30', locationType: 'phone',
      maxHorizonDays: '60', active: 'on',
    })) form.append(k, v)
    const res = await fetchVia(ports, '/dashboard/event-types/evt_no_move', { method: 'POST', body: form, headers: { cookie } })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('cannot be moved to your personal account')

    const row = await env.DB.prepare('SELECT owner_user_id, owner_team_id FROM event_types WHERE id = ?')
      .bind('evt_no_move').first<{ owner_user_id: string | null; owner_team_id: string | null }>()
    expect(row).toEqual({ owner_user_id: null, owner_team_id: 'team_no_move' })
  })
})
