/**
 * The MCP server's booking-visibility and settings tools (pt4).
 *
 * Every tool: the happy path, the wrong scope, someone else's or another
 * team's data refused, and invalid input refused as a readable `isError`.
 * Run against the real D1 schema, because the visibility rule (attends, or
 * manages the team) lives in SQL.
 */

import { beforeAll, describe, expect, it } from 'vitest'
import { applyD1Migrations, env } from 'cloudflare:test'
import { Hono } from 'hono'
import { buildPorts, type Env } from '../../src/index.js'
import { createSlotService } from '../../src/engine.js'
import { MCP_TOOL_CATALOGUE, buildMcpRoutes } from '../../src/http/mcp/server.js'
import { MCP_TOOL_GROUPS, docsMcpPage } from '../../src/http/pages/docs.js'
import { createApiKey } from '../../src/core/domain/auth-flows.js'
import { LOOK_PRESET_IDS } from '../../src/core/domain/look-presets.js'
import type { EnginePorts, Repositories } from '../../src/ports.js'
import type { Booking, EventType, Team, User } from '../../src/core/domain/types.js'

function keyMaterial(seed: number): string {
  const bytes = new Uint8Array(32)
  for (let i = 0; i < bytes.length; i++) bytes[i] = (seed * 31 + i * 7) & 0xff
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary)
}

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)
})

function testPorts(overrides: Partial<EnginePorts['config']> = {}): EnginePorts {
  const ports = buildPorts({
    ...env,
    BASE_URL: 'https://punctual.test',
    ENCRYPTION_KEY_V1: keyMaterial(1),
    SIGNING_KEY: keyMaterial(9),
  } as Env)
  return { ...ports, config: { ...ports.config, ...overrides } }
}

function buildApp(ports: EnginePorts): Hono {
  const app = new Hono()
  app.route('/mcp', buildMcpRoutes(ports, createSlotService(ports)))
  return app
}

interface Seeded {
  user: User
  eventType: EventType
  apiKey: string
  readKey: string
}

let n = 0
const uniq = () => `${Date.now().toString(36)}${++n}`

async function seedHost(ports: EnginePorts): Promise<Seeded> {
  const id = uniq()
  const repos = ports.repositories({ consistency: 'bookmark' })
  const user = await repos.users.create({
    id: `usr_m_${id}`,
    email: `m${id}@punctual.test`,
    name: `Host ${id}`,
    tz: 'UTC',
    slug: `m${id}`,
    avatarKey: null,
    company: null,
    jobTitle: null,
    companyUrl: null,
    role: 'member',
  })
  if (!user) throw new Error('seed collided')
  const workday = [{ startMinute: 9 * 60, endMinute: 17 * 60 }]
  await repos.availability.create(user.id, {
    id: `sch_m_${id}`,
    userId: user.id,
    name: 'Working hours',
    isDefault: true,
    timezone: 'UTC',
    weekly: [[], workday, workday, workday, workday, workday, []],
    overrides: [],
  })
  const eventType = await repos.eventTypes.create({
    id: `evt_m_${id}`,
    ownerUserId: user.id,
    ownerTeamId: null,
    schedulingType: 'personal',
    slug: '30min',
    title: 'Thirty minutes',
    description: '',
    durationMinutes: 30,
    slotIntervalMinutes: null,
    bufferBeforeMinutes: 0,
    bufferAfterMinutes: 0,
    minNoticeMinutes: 0,
    maxHorizonDays: 60,
    maxPerDay: null,
    locationType: 'custom_link',
    locationValue: 'https://meet.example.com/room',
    questions: [{ id: 'company', label: 'Company', type: 'text', required: false }],
    active: true,
    scheduleId: null,
  })
  const full = await createApiKey({ repos, crypto: ports.crypto }, { userId: user.id, name: 'rw', scopes: ['read', 'write'], now: Date.now() })
  const read = await createApiKey({ repos, crypto: ports.crypto }, { userId: user.id, name: 'ro', scopes: ['read'], now: Date.now() })
  return { user, eventType, apiKey: full.raw, readKey: read.raw }
}

const HOUR = 3_600_000
const DAY = 24 * HOUR

async function insertBooking(repos: Repositories, b: Partial<Booking> & Pick<Booking, 'eventTypeId' | 'hostUserId' | 'startUtc'>): Promise<Booking> {
  const id = `bk_${uniq()}`
  const booking: Booking = {
    id,
    hostUserIds: [b.hostUserId],
    guestName: 'Ana Guest',
    guestEmail: 'ana@acme.test',
    guestTimezone: 'America/New_York',
    endUtc: b.startUtc + 30 * 60_000,
    localDate: new Date(b.startUtc).toISOString().slice(0, 10),
    status: 'confirmed',
    answers: {},
    externalEventIds: {},
    conferenceUrl: null,
    rescheduleOf: null,
    rescheduledTo: null,
    manageTokenHash: `mth_${id}`,
    cancelledAt: null,
    createdAt: Date.now(),
    ...b,
  }
  const stored = await repos.bookings.createWithLocks(booking, [])
  if (!stored) throw new Error('insert failed')
  return stored
}

interface RpcBody {
  result?: { content?: Array<{ text: string }>; isError?: boolean; tools?: Array<{ name: string }> }
  error?: { code: number; message: string }
}

async function call(app: Hono, key: string, name: string, args: Record<string, unknown> = {}): Promise<{ status: number; body: RpcBody }> {
  const res = await app.request('/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  })
  return { status: res.status, body: (await res.json()) as RpcBody }
}

/** The tool's JSON payload, asserting it was not a refusal. */
async function ok<T = Record<string, unknown>>(app: Hono, key: string, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { body } = await call(app, key, name, args)
  expect(body.error, JSON.stringify(body)).toBeUndefined()
  expect(body.result?.isError, body.result?.content?.[0]?.text).toBeUndefined()
  return JSON.parse(body.result!.content![0]!.text) as T
}

/** The refusal text, asserting it was an `isError` result (not a protocol error). */
async function refused(app: Hono, key: string, name: string, args: Record<string, unknown> = {}): Promise<string> {
  const { body } = await call(app, key, name, args)
  expect(body.error, JSON.stringify(body)).toBeUndefined()
  expect(body.result?.isError, JSON.stringify(body)).toBe(true)
  return body.result!.content![0]!.text
}

async function scopeDenied(app: Hono, key: string, name: string, args: Record<string, unknown> = {}): Promise<void> {
  const { status, body } = await call(app, key, name, args)
  expect(status).toBe(403)
  expect(body.error?.code).toBe(-32003)
}

async function makeTeam(repos: Repositories, admin: User, member: User): Promise<Team> {
  const id = uniq()
  const team = await repos.teams.createWithFirstMember(
    { id: `team_${id}`, name: `Team ${id}`, slug: `team-${id}`, logoKey: null },
    { userId: admin.id, role: 'admin', rrWeight: 1 },
  )
  await repos.teams.addMember({ teamId: team!.id, userId: member.id, role: 'member', rrWeight: 1 })
  return team!
}

// ---------------------------------------------------------------------------
// Bookings
// ---------------------------------------------------------------------------

describe('list_bookings', () => {
  it('lists upcoming, past and cancelled bookings, filters, and pages with a cursor', async () => {
    const ports = testPorts()
    const app = buildApp(ports)
    const host = await seedHost(ports)
    const repos = ports.repositories({ consistency: 'bookmark' })
    const now = Date.now()
    const a = await insertBooking(repos, { eventTypeId: host.eventType.id, hostUserId: host.user.id, startUtc: now + 2 * DAY })
    const b = await insertBooking(repos, { eventTypeId: host.eventType.id, hostUserId: host.user.id, startUtc: now + 3 * DAY, guestName: 'Bo Other', guestEmail: 'bo@other.test' })
    const past = await insertBooking(repos, { eventTypeId: host.eventType.id, hostUserId: host.user.id, startUtc: now - 3 * DAY })
    const gone = await insertBooking(repos, { eventTypeId: host.eventType.id, hostUserId: host.user.id, startUtc: now + 4 * DAY, status: 'cancelled', cancelledAt: now })

    type Page = { bookings: Array<{ bookingId: string; status: string; local: string; meetingLink: string | null }>; nextCursor: string | null }
    const upcoming = await ok<Page>(app, host.readKey, 'list_bookings')
    expect(upcoming.bookings.map((r) => r.bookingId)).toEqual([a.id, b.id])
    expect(upcoming.bookings[0]!.meetingLink).toBe('https://meet.example.com/room')
    expect(upcoming.nextCursor).toBeNull()

    const first = await ok<Page>(app, host.readKey, 'list_bookings', { limit: 1 })
    expect(first.bookings.map((r) => r.bookingId)).toEqual([a.id])
    expect(first.nextCursor).toBeTruthy()
    const second = await ok<Page>(app, host.readKey, 'list_bookings', { limit: 1, cursor: first.nextCursor })
    expect(second.bookings.map((r) => r.bookingId)).toEqual([b.id])
    expect(second.nextCursor).toBeNull()

    expect((await ok<Page>(app, host.readKey, 'list_bookings', { status: 'past' })).bookings.map((r) => r.bookingId)).toEqual([past.id])
    expect((await ok<Page>(app, host.readKey, 'list_bookings', { status: 'cancelled' })).bookings.map((r) => r.bookingId)).toEqual([gone.id])
    expect((await ok<Page>(app, host.readKey, 'list_bookings', { status: 'all' })).bookings).toHaveLength(4)
    expect((await ok<Page>(app, host.readKey, 'list_bookings', { guest: 'OTHER.test' })).bookings.map((r) => r.bookingId)).toEqual([b.id])
    expect((await ok<Page>(app, host.readKey, 'list_bookings', { eventTypeId: 'evt_nope' })).bookings).toEqual([])

    const day = new Date(now + 2 * DAY).toISOString().slice(0, 10)
    const onDay = await ok<Page>(app, host.readKey, 'list_bookings', { from: day, to: day })
    expect(onDay.bookings.map((r) => r.bookingId)).toEqual([a.id])
  })

  it('never shows another host\'s bookings', async () => {
    const ports = testPorts()
    const app = buildApp(ports)
    const me = await seedHost(ports)
    const other = await seedHost(ports)
    const repos = ports.repositories({ consistency: 'bookmark' })
    const theirs = await insertBooking(repos, { eventTypeId: other.eventType.id, hostUserId: other.user.id, startUtc: Date.now() + DAY })
    const page = await ok<{ bookings: unknown[] }>(app, me.readKey, 'list_bookings', { status: 'all' })
    expect(page.bookings).toEqual([])
    expect(await refused(app, me.readKey, 'get_booking', { bookingId: theirs.id })).toContain('No booking')
  })

  it('shows a team admin the team\'s bookings, but not a plain member someone else\'s', async () => {
    const ports = testPorts()
    const app = buildApp(ports)
    const admin = await seedHost(ports)
    const member = await seedHost(ports)
    const third = await seedHost(ports)
    const repos = ports.repositories({ consistency: 'bookmark' })
    const team = await makeTeam(repos, admin.user, member.user)
    await repos.teams.addMember({ teamId: team.id, userId: third.user.id, role: 'member', rrWeight: 1 })
    const teamEt = await repos.eventTypes.create({ ...admin.eventType, id: `evt_t_${uniq()}`, ownerUserId: null, ownerTeamId: team.id, schedulingType: 'round_robin', slug: 'team-call', scheduleId: null })
    const thirdsMeeting = await insertBooking(repos, { eventTypeId: teamEt.id, hostUserId: third.user.id, startUtc: Date.now() + DAY })

    const adminView = await ok<{ bookings: Array<{ bookingId: string }> }>(app, admin.readKey, 'list_bookings')
    expect(adminView.bookings.map((r) => r.bookingId)).toEqual([thirdsMeeting.id])
    const detail = await ok<{ manage: string }>(app, admin.readKey, 'get_booking', { bookingId: thirdsMeeting.id })
    expect(detail.manage).toContain('team admin')

    const memberView = await ok<{ bookings: unknown[] }>(app, member.readKey, 'list_bookings')
    expect(memberView.bookings).toEqual([])
    expect(await refused(app, member.readKey, 'get_booking', { bookingId: thirdsMeeting.id })).toContain('No booking')
  })

  it('refuses bad input with a readable isError', async () => {
    const ports = testPorts()
    const app = buildApp(ports)
    const host = await seedHost(ports)
    expect(await refused(app, host.readKey, 'list_bookings', { status: 'soon' })).toContain('status')
    expect(await refused(app, host.readKey, 'list_bookings', { from: 'yesterday' })).toContain('`from`')
    expect(await refused(app, host.readKey, 'list_bookings', { from: '2026-12-10', to: '2026-12-01' })).toContain('after')
    expect(await refused(app, host.readKey, 'list_bookings', { cursor: 'not-a-cursor' })).toContain('cursor')
    expect(await refused(app, host.readKey, 'list_bookings', { limit: 500 })).toContain('limit')
    expect(await refused(app, host.readKey, 'get_booking', {})).toContain('bookingId')
  })
})

describe('get_booking', () => {
  it('returns the booking in full: guest, answers, times in both zones, link', async () => {
    const ports = testPorts()
    const app = buildApp(ports)
    const host = await seedHost(ports)
    const repos = ports.repositories({ consistency: 'bookmark' })
    await repos.users.update(host.user.id, { tz: 'Europe/Berlin' })
    const start = Date.UTC(2031, 0, 15, 10, 0)
    const booking = await insertBooking(repos, { eventTypeId: host.eventType.id, hostUserId: host.user.id, startUtc: start, answers: { company: 'Acme' } })
    const full = await ok<Record<string, unknown>>(app, host.readKey, 'get_booking', { bookingId: booking.id })
    expect(full).toMatchObject({
      bookingId: booking.id,
      status: 'confirmed',
      start: '2031-01-15T10:00:00.000Z',
      hostTimezone: 'Europe/Berlin',
      guestTimezone: 'America/New_York',
      guest: { name: 'Ana Guest', email: 'ana@acme.test' },
      answers: [{ question: 'Company', answer: 'Acme' }],
      meetingLink: 'https://meet.example.com/room',
      dashboardUrl: `https://punctual.test/dashboard/bookings/${booking.id}`,
    })
    expect(String(full['startInHostTimezone'])).toContain('11:00')
    expect(String(full['startInGuestTimezone'])).toContain('05:00')
  })

  it('keeps every saved answer after the meeting type\'s questions change, as the dashboard does', async () => {
    const ports = testPorts()
    const app = buildApp(ports)
    const host = await seedHost(ports)
    const repos = ports.repositories({ consistency: 'bookmark' })
    const booking = await insertBooking(repos, {
      eventTypeId: host.eventType.id,
      hostUserId: host.user.id,
      startUtc: Date.UTC(2031, 0, 16, 10, 0),
      answers: { company: 'Acme', budget: '10k' },
    })
    // The host replaces "Company" with a new question; "budget" never had one.
    await repos.eventTypes.update(host.eventType.id, { questions: [{ id: 'role', label: 'Your role', type: 'text', required: false }] })
    const full = await ok<{ answers: unknown[] }>(app, host.readKey, 'get_booking', { bookingId: booking.id })
    expect(full.answers).toEqual([
      { questionId: 'company', question: 'company', answer: 'Acme' },
      { questionId: 'budget', question: 'budget', answer: '10k' },
    ])
  })
})

// ---------------------------------------------------------------------------
// Meeting types
// ---------------------------------------------------------------------------

describe('meeting type tools', () => {
  it('creates, reads, changes and switches off a meeting type', async () => {
    const ports = testPorts()
    const app = buildApp(ports)
    const host = await seedHost(ports)
    const created = await ok<{ eventType: { id: string; slug: string; bookingUrl: string; questions: unknown[] } }>(app, host.apiKey, 'create_event_type', {
      title: 'Intro call',
      durationMinutes: 45,
      locationType: 'custom_link',
      locationValue: 'https://zoom.example.com/j/1',
      questions: [{ label: 'Topic', type: 'select', options: ['Sales', 'Support'], required: true }],
    })
    expect(created.eventType.slug).toBe('intro-call')
    expect(created.eventType.bookingUrl).toBe(`https://punctual.test/${host.user.slug}/intro-call`)
    expect(created.eventType.questions).toEqual([{ label: 'Topic', type: 'select', required: true, options: ['Sales', 'Support'] }])

    const read = await ok<{ durationMinutes: number; canEdit: boolean }>(app, host.readKey, 'get_event_type', { eventTypeId: created.eventType.id })
    expect(read).toMatchObject({ durationMinutes: 45, canEdit: true })

    const off = await ok<{ eventType: { active: boolean; title: string; durationMinutes: number } }>(app, host.apiKey, 'update_event_type', { eventTypeId: created.eventType.id, active: false })
    expect(off.eventType).toMatchObject({ active: false, title: 'Intro call', durationMinutes: 45 })
    const listed = await ok<{ eventTypes: Array<{ id: string }> }>(app, host.readKey, 'list_event_types')
    expect(listed.eventTypes.map((e) => e.id)).not.toContain(created.eventType.id)
  })

  it('enforces the dashboard\'s rules, with its messages', async () => {
    const ports = testPorts()
    const app = buildApp(ports)
    const host = await seedHost(ports)
    // Off the 5-minute grid.
    expect(await refused(app, host.apiKey, 'create_event_type', { title: 'Odd', durationMinutes: 7 })).toContain('Between 5 and 1440 minutes')
    // The dashboard caps a title at 120 (REST allows 200): the dashboard's rule wins.
    expect(await refused(app, host.apiKey, 'create_event_type', { title: 'x'.repeat(150), durationMinutes: 30 })).toContain('up to 120 characters')
    // Slug already used by the seeded event type.
    expect(await refused(app, host.apiKey, 'create_event_type', { title: 'Again', slug: '30min', durationMinutes: 30 })).toContain('already have an event type with this slug')
    expect(await refused(app, host.apiKey, 'create_event_type', { title: 'Reserved', slug: 'dashboard', durationMinutes: 30 })).toContain('reserved')
    expect(await refused(app, host.apiKey, 'update_event_type', { eventTypeId: host.eventType.id, bufferAfterMinutes: 300 })).toContain('Between 0 and 240')
    expect(await refused(app, host.apiKey, 'update_event_type', { eventTypeId: host.eventType.id, questions: [{ label: 'A | B' }] })).toContain('cannot contain')
    expect(await refused(app, host.apiKey, 'update_event_type', { eventTypeId: host.eventType.id, questions: [{ label: 'Pick', type: 'select' }] })).toContain('needs at least one option')
    expect(await refused(app, host.apiKey, 'update_event_type', { eventTypeId: host.eventType.id })).toContain('Nothing to change')
    expect(await refused(app, host.apiKey, 'update_event_type', { eventTypeId: host.eventType.id, durationMinutes: '30' })).toContain('durationMinutes')
    // Nothing was half-saved.
    const after = await ok<{ bufferAfterMinutes: number; questions: unknown[] }>(app, host.readKey, 'get_event_type', { eventTypeId: host.eventType.id })
    expect(after.bufferAfterMinutes).toBe(0)
    expect(after.questions).toEqual([{ label: 'Company', type: 'text', required: false }])
  })

  it('refuses another host\'s meeting types and lets only team admins change a team\'s', async () => {
    const ports = testPorts()
    const app = buildApp(ports)
    const admin = await seedHost(ports)
    const member = await seedHost(ports)
    const stranger = await seedHost(ports)
    const repos = ports.repositories({ consistency: 'bookmark' })
    const team = await makeTeam(repos, admin.user, member.user)

    expect(await refused(app, stranger.apiKey, 'get_event_type', { eventTypeId: admin.eventType.id })).toContain('No meeting type')
    expect(await refused(app, stranger.apiKey, 'update_event_type', { eventTypeId: admin.eventType.id, active: false })).toContain('No meeting type')

    // A plain member cannot put a meeting type under the team…
    expect(await refused(app, member.apiKey, 'create_event_type', { title: 'Team call', durationMinutes: 30, teamId: team.id })).toContain('Only an admin of that team')
    // …nor can an outsider.
    expect(await refused(app, stranger.apiKey, 'create_event_type', { title: 'Team call', durationMinutes: 30, teamId: team.id })).toContain('not a member')
    // The admin can.
    const created = await ok<{ eventType: { id: string; owner: { teamId: string }; schedulingType: string } }>(app, admin.apiKey, 'create_event_type', {
      title: 'Team call',
      durationMinutes: 30,
      teamId: team.id,
      schedulingType: 'collective',
    })
    expect(created.eventType).toMatchObject({ owner: { teamId: team.id }, schedulingType: 'collective' })
    // The member sees it but cannot change it.
    expect((await ok<{ canEdit: boolean }>(app, member.readKey, 'get_event_type', { eventTypeId: created.eventType.id })).canEdit).toBe(false)
    expect(await refused(app, member.apiKey, 'update_event_type', { eventTypeId: created.eventType.id, title: 'Hijack' })).toContain('Only an admin')
    expect((await ok<{ eventType: { title: string } }>(app, admin.apiKey, 'update_event_type', { eventTypeId: created.eventType.id, title: 'Crew sync' })).eventType.title).toBe('Crew sync')
  })

  it('needs the write scope to change anything', async () => {
    const ports = testPorts()
    const app = buildApp(ports)
    const host = await seedHost(ports)
    await scopeDenied(app, host.readKey, 'create_event_type', { title: 'X', durationMinutes: 30 })
    await scopeDenied(app, host.readKey, 'update_event_type', { eventTypeId: host.eventType.id, active: false })
    await scopeDenied(app, host.readKey, 'update_schedule', { timezone: 'Europe/Paris' })
    await scopeDenied(app, host.readKey, 'set_date_override', { date: '2031-01-01' })
    await scopeDenied(app, host.readKey, 'remove_date_override', { date: '2031-01-01' })
    await scopeDenied(app, host.readKey, 'update_booking_look', { look: 'midnight' })
    await scopeDenied(app, host.readKey, 'update_profile', { company: 'X' })
  })
})

// ---------------------------------------------------------------------------
// Working hours
// ---------------------------------------------------------------------------

describe('schedule tools', () => {
  type Sched = { scheduleId: string; timezone: string; weekly: Record<string, string[]>; overrides: Array<{ date: string; dayOff?: boolean; ranges?: string[] }> }

  it('changes the named days only, mirrors the default\'s timezone, and sets days off', async () => {
    const ports = testPorts()
    const app = buildApp(ports)
    const host = await seedHost(ports)
    const before = await ok<{ schedules: Sched[] }>(app, host.readKey, 'list_schedules')
    expect(before.schedules[0]!.weekly['tuesday']).toEqual(['09:00-17:00'])

    const changed = await ok<{ schedule: Sched }>(app, host.apiKey, 'update_schedule', {
      weekly: { monday: ['08:00-12:00', '13:00-16:00'], friday: [] },
      timezone: 'Europe/Berlin',
    })
    expect(changed.schedule.weekly).toMatchObject({ monday: ['08:00-12:00', '13:00-16:00'], tuesday: ['09:00-17:00'], friday: [], sunday: [] })
    expect(changed.schedule.timezone).toBe('Europe/Berlin')
    expect((await ok<{ timezone: string }>(app, host.readKey, 'get_profile')).timezone).toBe('Europe/Berlin')

    await ok(app, host.apiKey, 'set_date_override', { date: '2031-12-24' })
    const special = await ok<{ schedule: Sched }>(app, host.apiKey, 'set_date_override', { date: '2031-12-31', ranges: ['10:00-14:00'] })
    expect(special.schedule.overrides).toEqual([
      { date: '2031-12-24', dayOff: true },
      { date: '2031-12-31', ranges: ['10:00-14:00'] },
    ])
    const removed = await ok<{ schedule: Sched }>(app, host.apiKey, 'remove_date_override', { date: '2031-12-24' })
    expect(removed.schedule.overrides).toEqual([{ date: '2031-12-31', ranges: ['10:00-14:00'] }])
  })

  it('refuses bad hours and other people\'s schedules, changing nothing', async () => {
    const ports = testPorts()
    const app = buildApp(ports)
    const host = await seedHost(ports)
    const other = await seedHost(ports)
    const theirs = (await ok<{ schedules: Sched[] }>(app, other.readKey, 'list_schedules')).schedules[0]!.scheduleId

    expect(await refused(app, host.apiKey, 'update_schedule', { weekly: { monday: ['17:00-09:00'] } })).toContain('monday')
    expect(await refused(app, host.apiKey, 'update_schedule', { weekly: { funday: ['09:00-10:00'] } })).toContain('funday')
    expect(await refused(app, host.apiKey, 'update_schedule', { timezone: 'Mars/Olympus' })).toContain('timezone')
    expect(await refused(app, host.apiKey, 'update_schedule', { name: '' })).toContain('up to 120')
    expect(await refused(app, host.apiKey, 'update_schedule', { scheduleId: theirs, timezone: 'Europe/Paris' })).toContain('No schedule')
    expect(await refused(app, host.apiKey, 'set_date_override', { scheduleId: theirs, date: '2031-01-01' })).toContain('No schedule')
    expect(await refused(app, host.apiKey, 'set_date_override', { date: '2031-02-30' })).toContain('not a real date')
    expect(await refused(app, host.apiKey, 'set_date_override', { date: '2031-03-01', ranges: ['noon-1pm'] })).toContain('ranges')
    expect(await refused(app, host.apiKey, 'remove_date_override', { date: '2031-03-01' })).toContain('no override')

    const unchanged = (await ok<{ schedules: Sched[] }>(app, host.readKey, 'list_schedules')).schedules[0]!
    expect(unchanged).toMatchObject({ timezone: 'UTC', overrides: [] })
    expect(unchanged.weekly['monday']).toEqual(['09:00-17:00'])
    const theirsAfter = (await ok<{ schedules: Sched[] }>(app, other.readKey, 'list_schedules')).schedules[0]!
    expect(theirsAfter.timezone).toBe('UTC')
  })
})

// ---------------------------------------------------------------------------
// Look
// ---------------------------------------------------------------------------

describe('booking look tools', () => {
  it('offers the media library and changes only the selected host or team', async () => {
    const ports = testPorts()
    const app = buildApp(ports)
    const host = await seedHost(ports)
    type State = { media: { id: string; kind: string }[]; yours: { media: string | null } }
    const catalogue = await ok<State>(app, host.readKey, 'get_booking_look')
    expect(catalogue.media).toHaveLength(15)
    expect(catalogue.media).toContainEqual(expect.objectContaining({ id: 'video-05', kind: 'video' }))
    const change = (media: string | null) => ok(app, host.apiKey, 'update_booking_look', { media })
    expect(await change('photo-08')).toMatchObject({ media: 'photo-08' })
    expect(await refused(app, host.apiKey, 'update_booking_look', { media: 'https://bad.test' })).toContain('library')
    expect((await ok<State>(app, host.readKey, 'get_booking_look')).yours.media).toBe('photo-08')
    expect(await change(null)).toMatchObject({ media: null })
  })

  it('lists every look, applies one, and sets colours, font and welcome text', async () => {
    const ports = testPorts()
    const app = buildApp(ports)
    const host = await seedHost(ports)
    const catalogue = await ok<{ looks: Array<{ id: string }>; fonts: Array<{ id: string }>; yours: { look: null } }>(app, host.readKey, 'get_booking_look')
    expect(catalogue.looks.map((l) => l.id)).toEqual(LOOK_PRESET_IDS)
    expect(catalogue.fonts.length).toBeGreaterThan(0)
    expect(catalogue.yours.look).toBeNull()

    await ok(app, host.apiKey, 'update_booking_look', { accent: '#123456' })
    // Applying a look resets the colours to the look's own…
    const applied = await ok<Record<string, unknown>>(app, host.apiKey, 'update_booking_look', { look: 'midnight' })
    expect(applied).toMatchObject({ look: 'midnight', accent: null, lookName: 'Midnight' })
    // …and colours passed in the same call win.
    const both = await ok<Record<string, unknown>>(app, host.apiKey, 'update_booking_look', { look: 'sunrise', accent: '#1A73E8' })
    expect(both).toMatchObject({ look: 'sunrise', accent: '#1a73e8' })

    const textual = await ok<Record<string, unknown>>(app, host.apiKey, 'update_booking_look', { font: 'fraunces', headline: '  Let\'s talk  ' })
    expect(textual).toMatchObject({ font: 'fraunces', headline: 'Let\'s talk', look: 'sunrise' })
    // Changing only the note keeps the font and headline.
    const noted = await ok<Record<string, unknown>>(app, host.apiKey, 'update_booking_look', { note: 'Pick any time.' })
    expect(noted).toMatchObject({ font: 'fraunces', headline: 'Let\'s talk', note: 'Pick any time.' })
    const cleared = await ok<Record<string, unknown>>(app, host.apiKey, 'update_booking_look', { look: null, headline: null })
    expect(cleared).toMatchObject({ look: null, headline: null, note: 'Pick any time.' })
  })

  it('refuses bad values and teams the caller does not manage', async () => {
    const ports = testPorts()
    const app = buildApp(ports)
    const admin = await seedHost(ports)
    const member = await seedHost(ports)
    const repos = ports.repositories({ consistency: 'bookmark' })
    const team = await makeTeam(repos, admin.user, member.user)

    expect(await refused(app, admin.apiKey, 'update_booking_look', { look: 'neon' })).toContain('Pick one of the looks shown')
    expect(await refused(app, admin.apiKey, 'update_booking_look', { accent: 'blue' })).toContain('# and six digits')
    expect(await refused(app, admin.apiKey, 'update_booking_look', { font: 'comic-sans' })).toContain('Pick one of the fonts listed')
    expect(await refused(app, admin.apiKey, 'update_booking_look', { headline: 'x'.repeat(81) })).toContain('80 characters')
    expect(await refused(app, admin.apiKey, 'update_booking_look', {})).toContain('Nothing to change')
    expect(await refused(app, member.apiKey, 'update_booking_look', { teamId: team.id, look: 'midnight' })).toContain('No team')

    const teamLook = await ok<Record<string, unknown>>(app, admin.apiKey, 'update_booking_look', { teamId: team.id, look: 'midnight', media: 'video-02' })
    expect(teamLook.media).toBe('video-02')
    expect(teamLook).toMatchObject({ teamId: team.id, look: 'midnight' })
    // The admin's own look is untouched.
    expect((await ok<{ yours: { look: string | null }; teams: Array<{ teamId: string; look: string | null }> }>(app, admin.readKey, 'get_booking_look')).yours.look).toBeNull()
    // The member is shown no team to change.
    expect((await ok<{ teams: unknown[] }>(app, member.readKey, 'get_booking_look')).teams).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

describe('profile tools', () => {
  it('shares profile cards with the dashboard and clears a description without resetting the design', async () => {
    const ports = testPorts()
    const app = buildApp(ports)
    const host = await seedHost(ports)
    const card = { profileCard: 'editorial', avatarShape: 'portrait', profileDescription: 'Design partner' }
    await ok(app, host.apiKey, 'update_profile', card)
    expect(await ok(app, host.readKey, 'get_profile')).toMatchObject(card)
    expect(await refused(app, host.apiKey, 'update_profile', { profileDescription: 'x'.repeat(401) })).toContain('400 characters')
    await ok(app, host.apiKey, 'update_profile', { profileDescription: null })
    expect(await ok(app, host.readKey, 'get_profile')).toMatchObject({ ...card, profileDescription: null })
  })


  it('reads and changes the profile basics with the dashboard\'s rules', async () => {
    const ports = testPorts()
    const app = buildApp(ports)
    const host = await seedHost(ports)
    const updated = await ok<{ profile: Record<string, unknown> }>(app, host.apiKey, 'update_profile', {
      company: 'Acme Inc',
      companyUrl: 'https://acme.example',
      jobTitle: 'Founder',
      timezone: 'Asia/Tokyo',
    })
    expect(updated.profile).toMatchObject({ company: 'Acme Inc', companyUrl: 'https://acme.example', jobTitle: 'Founder', timezone: 'Asia/Tokyo', name: host.user.name })
    // The timezone is the default schedule's, as on the dashboard.
    const schedules = await ok<{ schedules: Array<{ isDefault: boolean; timezone: string }> }>(app, host.readKey, 'list_schedules')
    expect(schedules.schedules.find((s) => s.isDefault)!.timezone).toBe('Asia/Tokyo')

    const cleared = await ok<{ profile: Record<string, unknown> }>(app, host.apiKey, 'update_profile', { jobTitle: null })
    expect(cleared.profile).toMatchObject({ jobTitle: null, company: 'Acme Inc' })

    expect(await refused(app, host.apiKey, 'update_profile', { companyUrl: 'javascript:alert(1)' })).toContain('https://')
    expect(await refused(app, host.apiKey, 'update_profile', { name: '   ' })).toContain('Name is required')
    expect(await refused(app, host.apiKey, 'update_profile', { company: 'x'.repeat(121) })).toContain('120 characters')
    expect(await refused(app, host.apiKey, 'update_profile', { timezone: 'Nowhere/Land' })).toContain('timezone')
    expect(await refused(app, host.apiKey, 'update_profile', { email: 'new@example.com' })).toContain('email')
    expect((await ok<{ company: string }>(app, host.readKey, 'get_profile')).company).toBe('Acme Inc')
  })
})

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

describe('settings rate limit', () => {
  it('stops settings changes past the per-user limit, across keys', async () => {
    const ports = testPorts({ rateLimits: { 'mcp:settings:user': { limit: 2, windowSeconds: 3600 } } })
    const app = buildApp(ports)
    const host = await seedHost(ports)
    await ok(app, host.apiKey, 'update_profile', { company: 'One' })
    await ok(app, host.apiKey, 'update_profile', { company: 'Two' })
    expect(await refused(app, host.apiKey, 'update_profile', { company: 'Three' })).toContain('Too many settings changes')
    // Reads are not counted.
    expect((await ok<{ company: string }>(app, host.readKey, 'get_profile')).company).toBe('Two')
  })
})

// ---------------------------------------------------------------------------
// Docs
// ---------------------------------------------------------------------------

describe('/docs/mcp', () => {
  it('documents every registered tool, with its scope, and nothing else', () => {
    const documented = MCP_TOOL_GROUPS.flatMap(([, tools]) => tools.map(([name, scope]) => `${name}:${scope}`)).sort()
    const registered = MCP_TOOL_CATALOGUE.map((t) => `${t.name}:${t.scope}`).sort()
    expect(documented).toEqual(registered)
    const html = docsMcpPage({ brandName: 'Daybound', baseUrl: 'https://daybound.test' })
    for (const t of MCP_TOOL_CATALOGUE) expect(html).toContain(t.name)
    expect(html).toContain('claude mcp add --transport http daybound https://daybound.test/mcp')
  })
})
