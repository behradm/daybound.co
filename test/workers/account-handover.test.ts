/**
 * Closing an account hands the shared work over properly, under the real
 * Workers runtime and the real schema.
 *
 * 1. Calendar events: a shared booking whose calendar event lives under the
 *    departing host's connection is moved to the new primary host's
 *    connection (or, with none, removed and forgotten), so a remaining host
 *    can still cancel the REAL event afterwards.
 * 2. Team deletion: when the departing user is a team's only member, EVERY
 *    upcoming booking on its meeting types is cancelled — including those
 *    hosted by former members — and the batch itself refuses while one is
 *    left. Past bookings of other hosts stay and every page that lists them
 *    still renders.
 */

import { env } from 'cloudflare:test'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { buildDashboardRoutes } from '../../src/http/dashboard-routes.js'
import { createD1Repositories } from '../../src/adapters/d1/repositories.js'
import { createWebCrypto } from '../../src/adapters/crypto/webcrypto.js'
import { handleOne } from '../../src/adapters/queue/consumer.js'
import { CLOSED_ACCOUNT_NOTE } from '../../src/http/account-routes.js'
import { SESSION_ABSOLUTE_TTL_MS, SESSION_COOKIE_NAME, SESSION_TTL_MS } from '../../src/core/domain/auth-service.js'
import { createFakeBlobStorage, createFakeEmailSender, createFakeRateLimiter, fakeConfig } from '../../src/testing/fakes.js'
import type { SlotService } from '../../src/engine.js'
import type {
  BlobCache,
  Cache as CachePort,
  CalendarProvider,
  CalendarProviders,
  EnginePorts,
  HostCoordinator,
  QueueMessage,
  QueuePort,
} from '../../src/ports.js'

const db = env.DB
const BASE = 'http://localhost'
const NOW = Date.now()
const DAY = 24 * 60 * 60 * 1000

function keyMaterial(seed: number): string {
  const bytes = new Uint8Array(32)
  for (let i = 0; i < bytes.length; i++) bytes[i] = (seed * 31 + i * 7) & 0xff
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary)
}
const crypto_ = createWebCrypto({ keys: { 1: keyMaterial(1) }, currentVersion: 1, signingKey: keyMaterial(9) })

// ---- a calendar that records which connection touched which event ----------
const calls: { created: string[]; deleted: string[]; updated: string[] } = { created: [], deleted: [], updated: [] }
let created = 0
const google: CalendarProvider = {
  name: 'google',
  async getBusy() {
    return []
  },
  async createEvent(conn) {
    const id = `evt_new_${++created}`
    calls.created.push(`${conn.id}:${id}`)
    return { id }
  },
  async updateEvent(conn, externalId) {
    calls.updated.push(`${conn.id}:${externalId}`)
  },
  async deleteEvent(conn, externalId) {
    calls.deleted.push(`${conn.id}:${externalId}`)
  },
  async listCalendars() {
    return []
  },
  async revoke() {},
}
const calendars: CalendarProviders = { get: () => google, available: () => ['google'] }

const cache: CachePort = { async get() { return null }, async put() {}, async putUntil() {}, async delete() {} }
const blobCache: BlobCache = { async get() { return null }, async put() {} }
const sent: QueueMessage[] = []
const queue: QueuePort = {
  async send(m) {
    sent.push(m)
  },
  async sendBatch(ms) {
    sent.push(...ms)
  },
}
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
  oauth: { forProvider: () => null, redirectUri: (n, p) => `${BASE}/auth/${n}/callback?purpose=${p}` },
  email: createFakeEmailSender(),
  crypto: crypto_,
  cache,
  blobCache,
  blobStorage: createFakeBlobStorage(),
  clock: { now: () => Date.now() },
  queue,
  coordinator,
  rateLimiter: createFakeRateLimiter(),
  config: fakeConfig({ baseUrl: BASE }),
}
const slots: SlotService = { async forEventType() { return [] } }
const app = buildDashboardRoutes(ports, slots)

async function get(path: string, cookie?: string): Promise<Response> {
  return app.fetch(new Request(`${BASE}${path}`, cookie ? { headers: { cookie } } : {}))
}
async function post(path: string, body: Record<string, string>, cookie?: string): Promise<Response> {
  const form = new FormData()
  for (const [k, v] of Object.entries(body)) form.append(k, v)
  return app.fetch(new Request(`${BASE}${path}`, { method: 'POST', body: form, ...(cookie ? { headers: { cookie } } : {}) }))
}
async function seedSession(userId: string): Promise<string> {
  const token = crypto_.randomToken(32)
  await db
    .prepare('INSERT INTO sessions (id_hash,user_id,expires_at,absolute_expires_at,bookmark,created_at) VALUES (?,?,?,?,?,?)')
    .bind(await crypto_.hash(token), userId, NOW + SESSION_TTL_MS, NOW + SESSION_ABSOLUTE_TTL_MS, null, NOW)
    .run()
  return `${SESSION_COOKIE_NAME}=${token}`
}
async function csrfFor(cookie: string): Promise<string> {
  const html = await (await get('/dashboard/settings', cookie)).text()
  return /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? ''
}
async function deleteAccount(userId: string, email: string): Promise<Response> {
  const cookie = await seedSession(userId)
  return post('/dashboard/settings/delete-account', { csrf: await csrfFor(cookie), confirm_email: email }, cookie)
}
/** What the queue would do with the calendar jobs the app enqueued. */
async function drainCalendarJobs(): Promise<void> {
  const jobs = sent.filter((m) => m.kind === 'calendar.sync')
  sent.length = 0
  for (const job of jobs) await handleOne(job, ports)
}

async function seedUser(id: string, name: string, slug: string) {
  await db
    .prepare('INSERT INTO users (id,email,name,tz,slug,role,created_at) VALUES (?,?,?,?,?,?,?)')
    .bind(id, `${slug}@example.test`, name, 'UTC', slug, 'member', NOW)
    .run()
  await db.prepare('INSERT INTO slug_claims (slug,kind,owner_id,created_at) VALUES (?,?,?,?)').bind(slug, 'user', id, NOW).run()
}
async function seedTeam(id: string, slug: string, members: Array<[string, string]>) {
  await db.prepare('INSERT INTO teams (id,name,slug,created_at) VALUES (?,?,?,?)').bind(id, `Team ${slug}`, slug, NOW).run()
  await db.prepare('INSERT INTO slug_claims (slug,kind,owner_id,created_at) VALUES (?,?,?,?)').bind(`t-${slug}`, 'team', id, NOW).run()
  for (const [userId, role] of members) {
    await db.prepare('INSERT INTO team_members (team_id,user_id,role,rr_weight) VALUES (?,?,?,?)').bind(id, userId, role, 1).run()
  }
}
async function seedEventType(id: string, teamId: string, hosts: string[]) {
  await db
    .prepare(`INSERT INTO event_types (id,owner_user_id,owner_team_id,scheduling_type,slug,title,duration_minutes,location_type,questions_json,active,created_at)
              VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(id, null, teamId, 'collective', id, `Call ${id}`, 30, 'phone', '[]', 1, NOW)
    .run()
  let pos = 0
  for (const h of hosts) {
    await db.prepare('INSERT INTO event_type_hosts (event_type_id,user_id,required,position) VALUES (?,?,?,?)').bind(id, h, 1, pos++).run()
  }
}
async function seedConnection(id: string, userId: string) {
  await db
    .prepare(`INSERT INTO calendar_connections (id,user_id,provider,provider_account_email,encrypted_tokens,key_version,calendar_ids_read_json,calendar_id_write,sync_status,created_at)
              VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .bind(id, userId, 'google', `${id}@gmail.test`, 'ENC', 1, '["primary"]', 'primary', 'ok', NOW)
    .run()
}
async function seedBooking(id: string, et: string, hosts: string[], start: number, guest: string, ext: Record<string, string> = {}) {
  await db
    .prepare(
      `INSERT INTO bookings (id,event_type_id,host_user_id,host_user_ids_json,guest_name,guest_email,guest_timezone,
        start_utc,end_utc,local_date,status,answers_json,external_event_ids_json,manage_token_hash,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .bind(
      id, et, hosts[0]!, JSON.stringify(hosts), `Guest ${id}`, guest, 'UTC', start, start + 30 * 60_000,
      new Date(start).toISOString().slice(0, 10), 'confirmed', '{}', JSON.stringify(ext), `MANAGE-HASH-${id}`, NOW,
    )
    .run()
}
const bookingRow = (id: string) =>
  db.prepare('SELECT status, host_user_ids_json, external_event_ids_json FROM bookings WHERE id = ?').bind(id).first<{
    status: string
    host_user_ids_json: string
    external_event_ids_json: string
  }>()

beforeEach(() => {
  sent.length = 0
})

// ===========================================================================
// 1. Calendar events outlive the organiser
// ===========================================================================

const ORG = 'usr_ho_org' // closes the account; the calendar event lives under their connection
const H2 = 'usr_ho_h2' // stays, has a calendar
const H3 = 'usr_ho_h3' // stays, has no calendar
const TEAM_H = 'team_ho_crew'
const ET_H = 'et_ho_crew'
const CONN_ORG = 'conn_ho_org'
const CONN_H2 = 'conn_ho_h2'

describe('delete my account — calendar events move to the host who stays', () => {
  beforeAll(async () => {
    await seedUser(ORG, 'Olivia Organiser', 'org-ho')
    await seedUser(H2, 'Hana Stays', 'h2-ho')
    await seedUser(H3, 'Hugo Stays', 'h3-ho')
    await seedTeam(TEAM_H, 'crew-ho', [[ORG, 'member'], [H2, 'admin'], [H3, 'admin']])
    await seedEventType(ET_H, TEAM_H, [ORG, H2, H3])
    await seedConnection(CONN_ORG, ORG)
    await seedConnection(CONN_H2, H2)
    await seedBooking('bk_ho_with_h2', ET_H, [ORG, H2], NOW + 3 * DAY, 'ann-ho@example.test', { [CONN_ORG]: 'evt_org_1' })
    await seedBooking('bk_ho_with_h3', ET_H, [ORG, H3], NOW + 4 * DAY, 'ben-ho@example.test', { [CONN_ORG]: 'evt_org_2' })
  })

  it('moves the event to the new primary host, so that host can cancel the real event later', async () => {
    const res = await deleteAccount(ORG, 'org-ho@example.test')
    expect(res.status).toBe(302)

    // Removed through the departing connection, created through the new primary host's.
    expect(calls.deleted).toContain(`${CONN_ORG}:evt_org_1`)
    expect(calls.created.filter((c) => c.startsWith(`${CONN_H2}:`)).length).toBe(1)
    const row = await bookingRow('bk_ho_with_h2')
    const stored = JSON.parse(row!.external_event_ids_json) as Record<string, string>
    expect(Object.keys(stored)).toEqual([CONN_H2])
    expect(stored[CONN_H2]).toMatch(/^evt_new_/)
    expect(row!.host_user_ids_json).toBe(JSON.stringify([H2]))

    // A remaining host cancels: the delete reaches the event that actually exists.
    sent.length = 0
    const cookie = await seedSession(H2)
    const csrf = /name="csrf" value="([^"]+)"/.exec(await (await get('/dashboard/bookings/bk_ho_with_h2', cookie)).text())?.[1] ?? ''
    const cancelled = await post('/dashboard/bookings/bk_ho_with_h2/cancel', { csrf }, cookie)
    expect(cancelled.status).toBeLessThan(400)
    await drainCalendarJobs()
    expect(calls.deleted).toContain(`${CONN_H2}:${stored[CONN_H2]}`)
    expect(JSON.parse((await bookingRow('bk_ho_with_h2'))!.external_event_ids_json)).toEqual({})
  })

  it('with no calendar on the new primary host, the departing event is deleted and nothing points at it', async () => {
    // Same delete as above (the second booking was handled in that run).
    expect(calls.deleted).toContain(`${CONN_ORG}:evt_org_2`)
    expect(calls.created.filter((c) => !c.startsWith(`${CONN_H2}:`))).toEqual([])
    const row = await bookingRow('bk_ho_with_h3')
    expect(row!.status).toBe('confirmed')
    expect(JSON.parse(row!.external_event_ids_json)).toEqual({})
    expect(row!.host_user_ids_json).toBe(JSON.stringify([H3]))
  })
})

// ---- the organiser handed the booking over BEFORE closing the account -------
const ORG2 = 'usr_ho_org2'
const HA = 'usr_ho_ha'
const TEAM_HO2 = 'team_ho_hand'
const ET_HO2 = 'et_ho_hand'
const CONN_ORG2 = 'conn_ho_org2'
const CONN_HA = 'conn_ho_ha'

describe('delete my account — after handing the booking over first', () => {
  beforeAll(async () => {
    await seedUser(ORG2, 'Orla Handover', 'org2-ho')
    await seedUser(HA, 'Hal Stays', 'ha-ho')
    await seedTeam(TEAM_HO2, 'hand-ho', [[ORG2, 'member'], [HA, 'admin']])
    await seedEventType(ET_HO2, TEAM_HO2, [ORG2, HA])
    await seedConnection(CONN_ORG2, ORG2)
    await seedConnection(CONN_HA, HA)
    await seedBooking('bk_ho_handed', ET_HO2, [ORG2, HA], NOW + 3 * DAY, 'hand-ho@example.test', { [CONN_ORG2]: 'evt_handed' })
  })

  it('a remaining host can still cancel the real event after the original organiser is deleted', async () => {
    // Handover: the host removes the organiser from the booking; the event stays under the organiser's connection.
    const hostCookie = await seedSession(HA)
    const csrf = /name="csrf" value="([^"]+)"/.exec(await (await get('/dashboard/bookings/bk_ho_handed', hostCookie)).text())?.[1] ?? ''
    const handed = await post(`/dashboard/bookings/bk_ho_handed/hosts/${ORG2}/remove`, { csrf }, hostCookie)
    expect(handed.status).toBeLessThan(400)
    await drainCalendarJobs()
    const mid = await bookingRow('bk_ho_handed')
    expect(JSON.parse(mid!.host_user_ids_json)).toEqual([HA])
    expect(Object.keys(JSON.parse(mid!.external_event_ids_json))).toContain(CONN_ORG2)

    // The former organiser (no longer a host) closes their account.
    const res = await deleteAccount(ORG2, 'org2-ho@example.test')
    expect(res.status).toBe(302)
    expect(calls.deleted).toContain(`${CONN_ORG2}:evt_handed`)
    const after = JSON.parse((await bookingRow('bk_ho_handed'))!.external_event_ids_json) as Record<string, string>
    expect(Object.keys(after)).toEqual([CONN_HA])

    // The remaining host cancels: the delete reaches the event that exists.
    sent.length = 0
    const csrf2 = /name="csrf" value="([^"]+)"/.exec(await (await get('/dashboard/bookings/bk_ho_handed', hostCookie)).text())?.[1] ?? ''
    expect((await post('/dashboard/bookings/bk_ho_handed/cancel', { csrf: csrf2 }, hostCookie)).status).toBeLessThan(400)
    await drainCalendarJobs()
    expect(calls.deleted).toContain(`${CONN_HA}:${after[CONN_HA]}`)
  })
})

// ===========================================================================
// 2. Deleting a team takes every upcoming booking with it
// ===========================================================================

const SOLO = 'usr_ho_solo' // only member of their team; closes the account
const FM = 'usr_ho_fm' // a former member: still an account, no longer on the team
const TEAM_S = 'team_ho_solo'
const ET_S = 'et_ho_solo'
const CONN_FM = 'conn_ho_fm'
const GUEST_FM = 'fm-guest-ho@example.test'
const GUEST_SOLO = 'solo-guest-ho@example.test'

describe('delete my account — a team that goes takes every upcoming booking with it', () => {
  beforeAll(async () => {
    await seedUser(SOLO, 'Sol Solo', 'solo-ho')
    await seedUser(FM, 'Fran Former', 'fm-ho')
    await seedTeam(TEAM_S, 'solo-team-ho', [[SOLO, 'admin']])
    await seedEventType(ET_S, TEAM_S, [SOLO])
    await seedConnection(CONN_FM, FM)
    await seedBooking('bk_ho_solo_up', ET_S, [SOLO], NOW + 2 * DAY, GUEST_SOLO)
    await seedBooking('bk_ho_fm_up', ET_S, [FM], NOW + 5 * DAY, GUEST_FM, { [CONN_FM]: 'evt_fm' })
    await seedBooking('bk_ho_fm_past', ET_S, [FM], NOW - 6 * DAY, 'past-guest-ho@example.test')
  })

  it('the batch itself refuses while an upcoming booking of a meeting type that would go is left, and writes nothing', async () => {
    // Only the former member's booking is left upcoming for this check.
    await db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = 'bk_ho_solo_up'").run()
    const repos = createD1Repositories(db, { consistency: 'bookmark' })
    expect(await repos.account.deleteUser(SOLO, Date.now())).toBe('refused')
    expect(await db.prepare('SELECT id FROM users WHERE id = ?').bind(SOLO).first()).not.toBeNull()
    expect(await db.prepare('SELECT id FROM event_types WHERE id = ?').bind(ET_S).first()).not.toBeNull()
    await db.prepare("UPDATE bookings SET status = 'confirmed' WHERE id = 'bk_ho_solo_up'").run()
  })

  it('cancels every upcoming booking — the former member’s too — with the normal emails and calendar delete', async () => {
    const res = await deleteAccount(SOLO, 'solo-ho@example.test')
    expect(res.status).toBe(302)

    for (const id of ['bk_ho_solo_up', 'bk_ho_fm_up']) {
      // Hosted alone by the user → deleted with the account; the former member's stays, cancelled.
      if (id === 'bk_ho_solo_up') expect(await bookingRow(id)).toBeNull()
      else expect((await bookingRow(id))!.status).toBe('cancelled')
    }
    const mails = sent.filter((m) => m.kind === 'email')
    for (const guest of [GUEST_SOLO, GUEST_FM]) {
      const mail = mails.find((m) => m.kind === 'email' && m.message.to === guest)
      expect(mail, `cancellation email to ${guest}`).toBeDefined()
      if (mail?.kind === 'email') {
        expect(mail.message.subject.toLowerCase()).toContain('cancel')
        expect(mail.message.text).toContain(CLOSED_ACCOUNT_NOTE)
      }
    }
    // The former member, who hosted it, is told too, and the real calendar event is removed.
    expect(mails.some((m) => m.kind === 'email' && m.message.to === 'fm-ho@example.test')).toBe(true)
    expect(calls.deleted).toContain(`${CONN_FM}:evt_fm`)
    expect(JSON.parse((await bookingRow('bk_ho_fm_up'))!.external_event_ids_json)).toEqual({})
  })

  it('keeps the former member’s past booking, and every page that shows it still renders', async () => {
    const past = await bookingRow('bk_ho_fm_past')
    expect(past!.status).toBe('confirmed')
    expect(await db.prepare('SELECT id FROM event_types WHERE id = ?').bind(ET_S).first()).toBeNull()

    const cookie = await seedSession(FM)
    const list = await get('/dashboard?view=past', cookie)
    expect(list.status).toBe(200)
    expect(await list.text()).toContain('Guest bk_ho_fm_past')
    expect((await get('/dashboard?view=cancelled', cookie)).status).toBe(200)
    const detail = await get('/dashboard/bookings/bk_ho_fm_past', cookie)
    expect(detail.status).toBe(200)
    expect((await get('/dashboard/bookings/bk_ho_fm_up', cookie)).status).toBe(200)
    const exported = await get('/dashboard/settings/export', cookie)
    expect(exported.status).toBe(200)
    expect(JSON.parse(await exported.text()).bookings.map((b: { id: string }) => b.id).sort()).toEqual(['bk_ho_fm_past', 'bk_ho_fm_up'])
  })
})
