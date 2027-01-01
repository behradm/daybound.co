/**
 * "Your data": the export and account deletion, under the real Workers
 * runtime and the real schema.
 *
 * What is asserted: the export holds the signed-in host's own data, nobody
 * else's, and no secret; the delete refuses without CSRF, with the wrong
 * address, for the last instance admin and for a team's last admin; a
 * refused batch writes nothing; and a real delete cancels upcoming
 * bookings through the normal cancel path (guest email, calendar delete),
 * keeps shared bookings for the other host, and leaves NO row in ANY table
 * that still names the user — checked by sweeping every column of every
 * table, so a table added later is covered without editing this file.
 */

import { env } from 'cloudflare:test'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { buildDashboardRoutes } from '../../src/http/dashboard-routes.js'
import { createD1Repositories } from '../../src/adapters/d1/repositories.js'
import { createWebCrypto } from '../../src/adapters/crypto/webcrypto.js'
import { CLOSED_ACCOUNT_NOTE } from '../../src/http/account-routes.js'
import {
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  sessionCookieName,
} from '../../src/core/domain/auth-service.js'
import {
  createFakeBlobStorage,
  createFakeEmailSender,
  createFakeRateLimiter,
  fakeConfig,
} from '../../src/testing/fakes.js'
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

const ALICE = 'usr_ac_alice' // closes her account
const ALICE_EMAIL = 'alice-ac@example.test'
const BOB = 'usr_ac_bob' // admin of the shared team; co-hosts with Alice
const BOB_EMAIL = 'bob-ac@example.test'
const CAROL = 'usr_ac_carol' // the only instance admin
const TEAM_SHARED = 'team_ac_shared'
const TEAM_SOLO = 'team_ac_solo'
const ET_PERSONAL = 'et_ac_personal'
const ET_SHARED = 'et_ac_shared'
const ET_SOLO = 'et_ac_solo'
const ET_BOB = 'et_ac_bob'
const B_FUTURE_ALONE = 'bk_ac_future_alone'
const B_FUTURE_SHARED = 'bk_ac_future_shared'
const B_FUTURE_SOLO_TEAM = 'bk_ac_future_soloteam'
const B_PAST_ALONE = 'bk_ac_past_alone'
const B_PAST_SHARED = 'bk_ac_past_shared'
const B_CANCELLED_ALONE = 'bk_ac_cancelled'
const B_BOB = 'bk_ac_bob'
const GUEST = 'grace-ac@example.test'
const BOB_GUEST = 'bobs-guest-ac@example.test'
const CONN_ALICE = 'conn_ac_alice'
const AVATAR = 'aaaaaaaa-thumb.webp'
const SHARED_IMAGE = 'bbbbbbbb-thumb.webp'
/** Background keys must pass the column's CHECK: 64 hex digits + "-thumb.webp". */
const ALICE_BG = `${'c'.repeat(64)}-thumb.webp`
const SOLO_BG = `${'d'.repeat(64)}-thumb.webp`
/** The look's logo and background video (migration 0021): a logo is an image key, a video its own shape. */
const ALICE_LOGO = `${'e'.repeat(64)}-thumb.webp`
const ALICE_VIDEO = `${'f'.repeat(64)}-v.mp4`
const SOLO_VIDEO = `${'9'.repeat(64)}-v.webm`
const TEAM_OTHER = 'team_ac_other'

/** Values that must never leave the server, seeded so the export test can look for them. */
const SECRETS = ['INVITE-TOKEN-HASH', 'ENC-TOKENS-SECRET', 'APIKEY-HASH-SECRET', 'WEBHOOK-SECRET', 'CHANNEL-CONFIG-SECRET', 'hooks.slack.com/services/SECRETPATH', 'MANAGE-HASH', 'POLL-CODE-SECRET']

function keyMaterial(seed: number): string {
  const bytes = new Uint8Array(32)
  for (let i = 0; i < bytes.length; i++) bytes[i] = (seed * 31 + i * 7) & 0xff
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary)
}

const crypto_ = createWebCrypto({ keys: { 1: keyMaterial(1) }, currentVersion: 1, signingKey: keyMaterial(9) })

/** A Google stand-in that records what the delete asked of it. */
const calls: { deleted: string[]; updated: string[]; revoked: string[] } = { deleted: [], updated: [], revoked: [] }
const google: CalendarProvider = {
  name: 'google',
  async getBusy() {
    return []
  },
  async createEvent() {
    return { id: 'evt_created' }
  },
  async updateEvent(_conn, externalId) {
    calls.updated.push(externalId)
  },
  async deleteEvent(_conn, externalId) {
    calls.deleted.push(externalId)
  },
  async listCalendars() {
    return []
  },
  async revoke(conn) {
    calls.revoked.push(conn.id)
  },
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

const blobs = createFakeBlobStorage()
const rateLimiter = createFakeRateLimiter()
const ports: EnginePorts = {
  repositories: (scope) => createD1Repositories(db, scope),
  calendars,
  oauth: { forProvider: () => null, redirectUri: (n, p) => `${BASE}/auth/${n}/callback?purpose=${p}` },
  email: createFakeEmailSender(),
  crypto: crypto_,
  cache,
  blobCache,
  blobStorage: blobs,
  clock: { now: () => Date.now() },
  queue,
  coordinator,
  rateLimiter,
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

async function seedBooking(id: string, et: string, hosts: string[], start: number, opts: { status?: string; ext?: Record<string, string>; guest?: string } = {}) {
  await db
    .prepare(
      `INSERT INTO bookings (id,event_type_id,host_user_id,host_user_ids_json,guest_name,guest_email,guest_timezone,
        start_utc,end_utc,local_date,status,answers_json,external_event_ids_json,manage_token_hash,cancelled_at,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .bind(
      id, et, hosts[0]!, JSON.stringify(hosts), 'Grace Hopper', opts.guest ?? GUEST, 'UTC', start, start + 30 * 60_000,
      new Date(start).toISOString().slice(0, 10), opts.status ?? 'confirmed', JSON.stringify({ q1: 'About the roadmap' }),
      JSON.stringify(opts.ext ?? {}), `MANAGE-HASH-${id}`, opts.status === 'cancelled' ? NOW - DAY : null, NOW,
    )
    .run()
}

/**
 * Every row, in every table, with any column that contains `needle`. The
 * point of sweeping rather than listing: a table added later is covered.
 */
async function rowsMentioning(needle: string): Promise<Record<string, number>> {
  const tables = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%'")
    .all<{ name: string }>()
  const out: Record<string, number> = {}
  for (const { name } of tables.results) {
    const cols = await db.prepare(`SELECT name FROM pragma_table_info('${name}')`).all<{ name: string }>()
    const where = cols.results.map((c) => `CAST("${c.name}" AS TEXT) LIKE ?`).join(' OR ')
    if (!where) continue
    const row = await db
      .prepare(`SELECT COUNT(*) AS n FROM "${name}" WHERE ${where}`)
      .bind(...cols.results.map(() => `%${needle}%`))
      .first<{ n: number }>()
    if (row && row.n > 0) out[name] = row.n
  }
  return out
}

beforeAll(async () => {
  const user = 'INSERT INTO users (id,email,name,tz,slug,avatar_key,role,created_at) VALUES (?,?,?,?,?,?,?,?)'
  await db.prepare(user).bind(ALICE, ALICE_EMAIL, 'Alice Closer', 'UTC', 'alice-ac', AVATAR, 'member', NOW).run()
  await db.prepare(user).bind(BOB, BOB_EMAIL, 'Bob Stays', 'UTC', 'bob-ac', SHARED_IMAGE, 'member', NOW).run()
  await db.prepare(user).bind(CAROL, 'carol-ac@example.test', 'Carol Admin', 'UTC', 'carol-ac', null, 'admin', NOW).run()
  await db.prepare('UPDATE users SET profile_description = ?, profile_card = ?, avatar_shape = ? WHERE id = ?')
    .bind('Product designer', 'editorial', 'arch', ALICE).run()
  await db.prepare('UPDATE users SET booking_accent = ?, booking_bg_color = ?, booking_bg_image_key = ? WHERE id = ?')
    .bind('#112233', '#445566', ALICE_BG, ALICE).run()
  const claim = 'INSERT INTO slug_claims (slug,kind,owner_id,created_at) VALUES (?,?,?,?)'
  await db.prepare(claim).bind('alice-ac', 'user', ALICE, NOW).run()
  await db.prepare(claim).bind('bob-ac', 'user', BOB, NOW).run()
  await db.prepare(claim).bind('shared-ac', 'team', TEAM_SHARED, NOW).run()
  await db.prepare(claim).bind('solo-ac', 'team', TEAM_SOLO, NOW).run()

  const team = 'INSERT INTO teams (id,name,slug,logo_key,created_at) VALUES (?,?,?,?,?)'
  await db.prepare(team).bind(TEAM_SHARED, 'Shared Team', 'shared-ac', null, NOW).run()
  // Same picture Bob uses as his photo: content-addressed, so one object.
  await db.prepare(team).bind(TEAM_SOLO, 'Solo Team', 'solo-ac', SHARED_IMAGE, NOW).run()
  await db.prepare(team).bind(TEAM_OTHER, 'Other Team', 'other-ac', null, NOW).run()
  await db.prepare('UPDATE teams SET booking_accent = ?, booking_bg_image_key = ? WHERE id = ?').bind('#778899', SOLO_BG, TEAM_SOLO).run()
  // Carol's booking page uses the same picture as the solo team's background, so that file must stay.
  await db.prepare('UPDATE users SET booking_bg_image_key = ? WHERE id = ?').bind(SOLO_BG, CAROL).run()
  // Alice's ready-made look, with her own logo and video; the solo team's video is also Carol's.
  await db
    .prepare('UPDATE users SET booking_preset = ?, booking_font = ?, booking_logo_key = ?, booking_video_key = ?, booking_headline = ?, booking_note = ?, booking_media = ? WHERE id = ?')
    .bind('ribbon', 'syne', ALICE_LOGO, ALICE_VIDEO, 'Hello there', 'Pick a time.', 'photo-02', ALICE)
    .run()
  await db.prepare('UPDATE teams SET booking_video_key = ? WHERE id = ?').bind(SOLO_VIDEO, TEAM_SOLO).run()
  await db.prepare('UPDATE users SET booking_video_key = ? WHERE id = ?').bind(SOLO_VIDEO, CAROL).run()
  const member = 'INSERT INTO team_members (team_id,user_id,role,rr_weight) VALUES (?,?,?,?)'
  await db.prepare(member).bind(TEAM_SHARED, ALICE, 'member', 1).run()
  await db.prepare(member).bind(TEAM_SHARED, BOB, 'admin', 1).run()
  await db.prepare(member).bind(TEAM_SOLO, ALICE, 'admin', 1).run()
  await db.prepare(member).bind(TEAM_OTHER, BOB, 'admin', 1).run()
  const invite = `INSERT INTO team_invitations (id,team_id,email,role,rr_weight,token_hash,invited_by,expires_at,created_at)
                  VALUES (?,?,?,?,?,?,?,?,?)`
  // Sent by Alice (one from the team that goes with her, one from the shared team), addressed to Alice, and one that is neither.
  await db.prepare(invite).bind('inv_ac_solo', TEAM_SOLO, 'newbie-ac@example.test', 'member', 1, 'INVITE-TOKEN-HASH-1', ALICE, NOW + 7 * DAY, NOW).run()
  await db.prepare(invite).bind('inv_ac_shared', TEAM_SHARED, 'friend-ac@example.test', 'member', 1, 'INVITE-TOKEN-HASH-2', ALICE, NOW + 7 * DAY, NOW).run()
  await db.prepare(invite).bind('inv_ac_to_alice', TEAM_OTHER, ALICE_EMAIL, 'admin', 1, 'INVITE-TOKEN-HASH-3', BOB, NOW + 7 * DAY, NOW).run()
  await db.prepare(invite).bind('inv_ac_bob', TEAM_OTHER, 'someone-ac@example.test', 'member', 1, 'INVITE-TOKEN-HASH-4', BOB, NOW + 7 * DAY, NOW).run()
  await db.prepare('INSERT INTO rr_assignments (team_id,user_id,last_assigned_at) VALUES (?,?,?)').bind(TEAM_SHARED, ALICE, NOW).run()

  const et = `INSERT INTO event_types (id,owner_user_id,owner_team_id,scheduling_type,slug,title,duration_minutes,location_type,questions_json,active,created_at)
              VALUES (?,?,?,?,?,?,?,?,?,?,?)`
  await db.prepare(et).bind(ET_PERSONAL, ALICE, null, 'personal', 'intro', 'Alice intro', 30, 'phone', '[]', 1, NOW).run()
  await db.prepare(et).bind(ET_SHARED, null, TEAM_SHARED, 'collective', 'joint', 'Joint call', 30, 'phone', '[]', 1, NOW).run()
  await db.prepare(et).bind(ET_SOLO, null, TEAM_SOLO, 'collective', 'solo', 'Solo team call', 30, 'phone', '[]', 1, NOW).run()
  await db.prepare(et).bind(ET_BOB, BOB, null, 'personal', 'bob', 'Bob call', 30, 'phone', '[]', 1, NOW).run()
  const host = 'INSERT INTO event_type_hosts (event_type_id,user_id,required,position) VALUES (?,?,?,?)'
  await db.prepare(host).bind(ET_SHARED, ALICE, 1, 0).run()
  await db.prepare(host).bind(ET_SHARED, BOB, 1, 1).run()
  await db.prepare(host).bind(ET_SOLO, ALICE, 1, 0).run()

  const sched = 'INSERT INTO schedules (id,user_id,name,is_default,timezone,weekly_json,overrides_json,updated_at,created_by,updated_by) VALUES (?,?,?,?,?,?,?,?,?,?)'
  await db.prepare(sched).bind('sch_ac_alice', ALICE, 'Working hours', 1, 'UTC', '{}', '[]', NOW, null, null).run()
  // Alice set this up for Bob as a team admin would; the provenance must not keep her id.
  await db.prepare(sched).bind('sch_ac_bob', BOB, 'Working hours', 1, 'UTC', '{}', '[]', NOW, ALICE, ALICE).run()
  await db.prepare('INSERT INTO availability_schedules (user_id,timezone,weekly_json,overrides_json,updated_at) VALUES (?,?,?,?,?)').bind(ALICE, 'UTC', '{}', '[]', NOW).run()

  await db
    .prepare(`INSERT INTO calendar_connections (id,user_id,provider,provider_account_email,encrypted_tokens,key_version,calendar_ids_read_json,calendar_id_write,sync_status,created_at)
              VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .bind(CONN_ALICE, ALICE, 'google', 'alice@gmail.test', 'ENC-TOKENS-SECRET', 1, '["primary"]', 'primary', 'ok', NOW)
    .run()
  await db.prepare('INSERT INTO api_keys (id,user_id,prefix,hash_sha256,name,scopes_json,created_at) VALUES (?,?,?,?,?,?,?)')
    .bind('key_ac_alice', ALICE, 'pk_ac_alice', 'APIKEY-HASH-SECRET', 'Zapier', '["bookings:read"]', NOW).run()
  await db.prepare('INSERT INTO webhooks (id,user_id,url,secret,events_json,active,created_at) VALUES (?,?,?,?,?,?,?)')
    .bind('wh_ac_alice', ALICE, 'https://hooks.example.test/alice', 'WEBHOOK-SECRET', '["booking.created"]', 1, NOW).run()
  await db.prepare('INSERT INTO notification_channels (id,owner_kind,owner_id,kind,label,config_enc,key_version,events_json,active,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind('ch_ac_alice', 'user', ALICE, 'slack', 'Slack · hooks.slack.com/services/SECRETPATH', 'CHANNEL-CONFIG-SECRET', 1, '["booking.created"]', 1, NOW).run()
  await db.prepare('INSERT INTO notification_channels (id,owner_kind,owner_id,kind,label,config_enc,key_version,events_json,active,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind('ch_ac_solo', 'team', TEAM_SOLO, 'telegram', 'Telegram', 'CHANNEL-CONFIG-SECRET', 1, '[]', 1, NOW).run()
  await db.prepare('INSERT INTO magic_link_tokens (token_hash,email,expires_at,created_at) VALUES (?,?,?,?)').bind('ml_ac_alice', ALICE_EMAIL, NOW + DAY, NOW).run()

  await db.prepare(`INSERT INTO polls (id,host_user_id,event_type_id,title,options_json,created_at) VALUES (?,?,?,?,?,?)`)
    .bind('poll_ac_alice', ALICE, ET_PERSONAL, 'Kick-off', JSON.stringify([NOW + 10 * DAY]), NOW).run()
  await db.prepare(`INSERT INTO poll_participants (poll_id,email,name,code_hash,created_at) VALUES (?,?,?,?,?)`)
    .bind('poll_ac_alice', 'poller-ac@example.test', 'Pat Poller', 'POLL-CODE-SECRET', NOW).run()
  await db.prepare('INSERT INTO slot_holds (host_user_id,bucket_start,hold_id,event_type_id,expires_at,created_at) VALUES (?,?,?,?,?,?)')
    .bind(ALICE, NOW + 10 * DAY, 'poll:poll_ac_alice', ET_PERSONAL, NOW + 20 * DAY, NOW).run()
  await db.prepare('INSERT INTO idempotency_keys (key,scope,request_hash,response_json,status,expires_at) VALUES (?,?,?,?,?,?)')
    .bind('idem_ac', `booking:${ET_PERSONAL}:${GUEST}`, 'h', '{}', 200, NOW + DAY).run()

  await seedBooking(B_FUTURE_ALONE, ET_PERSONAL, [ALICE], NOW + 2 * DAY, { ext: { [CONN_ALICE]: 'evt_alone' } })
  await seedBooking(B_FUTURE_SHARED, ET_SHARED, [ALICE, BOB], NOW + 3 * DAY, { ext: { [CONN_ALICE]: 'evt_shared' } })
  await seedBooking(B_FUTURE_SOLO_TEAM, ET_SOLO, [ALICE], NOW + 4 * DAY)
  await seedBooking(B_PAST_ALONE, ET_PERSONAL, [ALICE], NOW - 3 * DAY)
  await seedBooking(B_PAST_SHARED, ET_SHARED, [ALICE, BOB], NOW - 4 * DAY)
  await seedBooking(B_CANCELLED_ALONE, ET_PERSONAL, [ALICE], NOW + 5 * DAY, { status: 'cancelled' })
  await seedBooking(B_BOB, ET_BOB, [BOB], NOW + 6 * DAY, { guest: BOB_GUEST })
  const lock = 'INSERT INTO slot_locks (host_user_id,bucket_start,booking_id) VALUES (?,?,?)'
  await db.prepare(lock).bind(ALICE, NOW - 3 * DAY, B_PAST_ALONE).run()
  await db.prepare(lock).bind(BOB, NOW + 6 * DAY, B_BOB).run()

  await blobs.put(AVATAR, new Uint8Array([1]), 'image/webp')
  await blobs.put(AVATAR.replace('-thumb.webp', '-fit.webp'), new Uint8Array([1]), 'image/webp')
  await blobs.put(AVATAR.replace('-thumb.webp', '.png'), new Uint8Array([1]), 'image/png')
  await blobs.put(SHARED_IMAGE, new Uint8Array([2]), 'image/webp')
  for (const key of [ALICE_BG, SOLO_BG]) {
    await blobs.put(key, new Uint8Array([3]), 'image/webp')
    await blobs.put(key.replace('-thumb.webp', '-bg.jpg'), new Uint8Array([3]), 'image/jpeg')
  }
  await blobs.put(ALICE_LOGO, new Uint8Array([4]), 'image/webp')
  await blobs.put(ALICE_LOGO.replace('-thumb.webp', '-fit.webp'), new Uint8Array([4]), 'image/webp')
  await blobs.put(ALICE_VIDEO, new Uint8Array([5]), 'video/mp4')
  await blobs.put(SOLO_VIDEO, new Uint8Array([6]), 'video/webm')
})

beforeEach(() => {
  sent.length = 0
})

// ---------------------------------------------------------------------------

it('carries the public card on a personal booking, never on a team represented by that same person', async () => {
  const { eventTypes } = ports.repositories({ consistency: 'bookmark' })
  const personal = await eventTypes.bookingPageContext('alice-ac', 'intro')
  const team = await eventTypes.bookingPageContext('solo-ac', 'solo')
  expect(personal?.host).toMatchObject({ id: ALICE, profileDescription: 'Product designer', profileCard: 'editorial', avatarShape: 'arch' })
  expect(team?.host).toMatchObject({ id: ALICE, profileDescription: null, profileCard: 'studio', avatarShape: 'circle' })
})

describe('download my data', () => {
  it('is the signed-in host’s own data, as an attachment, with no secret in it', async () => {
    const res = await get('/dashboard/settings/export', await seedSession(ALICE))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="daybound-alice-ac-\d{4}-\d{2}-\d{2}\.json"$/)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const text = await res.text()
    const data = JSON.parse(text)

    expect(data.profile.email).toBe(ALICE_EMAIL)
    expect(data.profile).toMatchObject({ profileDescription: 'Product designer', profileCard: 'editorial', avatarShape: 'arch' })
    expect(data.schedules.map((s: { id: string }) => s.id)).toEqual(['sch_ac_alice'])
    expect(data.eventTypes.map((e: { id: string }) => e.id)).toEqual([ET_PERSONAL])
    const ids = data.bookings.map((b: { id: string }) => b.id).sort()
    expect(ids).toEqual([B_CANCELLED_ALONE, B_FUTURE_ALONE, B_FUTURE_SHARED, B_FUTURE_SOLO_TEAM, B_PAST_ALONE, B_PAST_SHARED].sort())
    const alone = data.bookings.find((b: { id: string }) => b.id === B_FUTURE_ALONE)
    expect(alone.guest).toEqual({ name: 'Grace Hopper', email: GUEST, timezone: 'UTC' })
    expect(alone.answers).toEqual({ q1: 'About the roadmap' })
    expect(data.teams.map((t: { id: string; role: string }) => `${t.id}:${t.role}`).sort()).toEqual([`${TEAM_SHARED}:member`, `${TEAM_SOLO}:admin`])
    expect(data.calendarConnections[0]).toMatchObject({ provider: 'google', accountEmail: 'alice@gmail.test', calendarsChecked: ['primary'] })
    expect(data.apiKeys[0]).toMatchObject({ name: 'Zapier', prefix: 'pk_ac_alice', scopes: ['bookings:read'] })
    expect(data.webhooks[0]).toMatchObject({ url: 'https://hooks.example.test/alice', events: ['booking.created'] })
    expect(data.notificationChannels).toEqual([expect.objectContaining({ type: 'slack', events: ['booking.created'] })])
    expect(data.polls[0].people[0]).toMatchObject({ email: 'poller-ac@example.test', name: 'Pat Poller' })
    expect(data.profile.bookingPageLook).toEqual({
      accentColour: '#112233',
      backgroundColour: '#445566',
      hasBackgroundImage: true,
      readyMadeLook: 'ribbon',
      readyMadeLookColour: null,
      libraryMedia: 'photo-02',
      font: 'syne',
      corners: null,
      style: null,
      hasLogo: true,
      hasBackgroundVideo: true,
      welcomeHeadline: 'Hello there',
      welcomeNote: 'Pick a time.',
    })
    expect(data.teamInvitations.received).toEqual([expect.objectContaining({ id: 'inv_ac_to_alice', teamName: 'Other Team', role: 'admin' })])
    expect(data.teamInvitations.sent.map((i: { id: string }) => i.id).sort()).toEqual(['inv_ac_shared', 'inv_ac_solo'])
    expect(text).not.toContain('inv_ac_bob')

    // Nobody else's data.
    expect(text).not.toContain(B_BOB)
    expect(text).not.toContain(BOB_GUEST)
    expect(text).not.toContain(BOB_EMAIL)
    expect(text).not.toContain(BOB)
    // No secret, whatever field it might hide in.
    for (const secret of SECRETS) expect(text).not.toContain(secret)
    expect(text).not.toMatch(/hash|secret|token|encrypted|config/i)
  })

  it('needs a session', async () => {
    const res = await get('/dashboard/settings/export')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/login')
  })

  it('is rate limited per user', async () => {
    const cookie = await seedSession(CAROL)
    const statuses: number[] = []
    for (let i = 0; i < 6; i++) statuses.push((await get('/dashboard/settings/export', cookie)).status)
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429])
  })
})

describe('delete my account — refusals change nothing', () => {
  it('the settings page shows the section with the warning and the confirmation field', async () => {
    const html = await (await get('/dashboard/settings', await seedSession(ALICE))).text()
    expect(html).toContain('Your data')
    expect(html).toContain('href="/dashboard/settings/export"')
    expect(html).toContain('action="/dashboard/settings/delete-account"')
    expect(html).toContain('This cannot be undone')
    expect(html).toContain('name="confirm_email"')
  })

  it('refuses without a CSRF token', async () => {
    const res = await post('/dashboard/settings/delete-account', { confirm_email: ALICE_EMAIL }, await seedSession(ALICE))
    expect(res.status).toBe(403)
    expect(await db.prepare('SELECT id FROM users WHERE id = ?').bind(ALICE).first()).not.toBeNull()
  })

  it('refuses when the typed address is not the account’s', async () => {
    const cookie = await seedSession(ALICE)
    const res = await post('/dashboard/settings/delete-account', { csrf: await csrfFor(cookie), confirm_email: BOB_EMAIL }, cookie)
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('Nothing was deleted')
    expect(await db.prepare('SELECT id FROM users WHERE id = ?').bind(ALICE).first()).not.toBeNull()
    expect(sent).toEqual([])
  })

  it('refuses the last instance admin', async () => {
    const admins = await db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").first<{ n: number }>()
    expect(admins?.n).toBe(1)
    const cookie = await seedSession(CAROL)
    const res = await post('/dashboard/settings/delete-account', { csrf: await csrfFor(cookie), confirm_email: 'carol-ac@example.test' }, cookie)
    expect(res.status).toBe(409)
    expect(await res.text()).toContain('only admin of this site')
    expect(await db.prepare('SELECT id FROM users WHERE id = ?').bind(CAROL).first()).not.toBeNull()
  })

  it('refuses the last admin of a team that has other members', async () => {
    const cookie = await seedSession(BOB)
    const res = await post('/dashboard/settings/delete-account', { csrf: await csrfFor(cookie), confirm_email: BOB_EMAIL }, cookie)
    expect(res.status).toBe(409)
    expect(await res.text()).toContain('last admin of “Shared Team”')
    expect((await db.prepare("SELECT status FROM bookings WHERE id = ?").bind(B_BOB).first<{ status: string }>())?.status).toBe('confirmed')
    expect(sent).toEqual([])
  })

  it('the batch itself refuses while an upcoming booking remains, and writes nothing', async () => {
    const before = await rowsMentioning(ALICE)
    const repos = createD1Repositories(db, { consistency: 'bookmark' })
    expect(await repos.account.deleteUser(ALICE, Date.now())).toBe('refused')
    expect(await rowsMentioning(ALICE)).toEqual(before)
    expect((await db.prepare('SELECT email FROM users WHERE id = ?').bind(ALICE).first<{ email: string }>())?.email).toBe(ALICE_EMAIL)
  })
})

describe('delete my account', () => {
  it('cancels, frees, deletes — and leaves no row anywhere that names the user', async () => {
    const bobBefore = await rowsMentioning(BOB)
    const cookie = await seedSession(ALICE)
    const csrf = await csrfFor(cookie)

    const res = await post('/dashboard/settings/delete-account', { csrf, confirm_email: '  Alice-AC@example.test ' }, cookie)
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/dashboard/account-deleted')
    // BASE is plain http, so the cookie cleared is the development name (sign-in fixes).
    expect(res.headers.get('set-cookie')).toMatch(new RegExp(`^${sessionCookieName(false)}=;`))
    expect(res.headers.get('set-cookie')).toContain('Max-Age=0')

    // Upcoming bookings hosted alone: the guest got the normal cancellation, with the reason.
    const guestMail = sent.filter((m) => m.kind === 'email' && m.message.to === GUEST)
    expect(guestMail.length).toBe(2) // personal + solo-team booking
    for (const m of guestMail) {
      if (m.kind !== 'email') continue
      expect(m.message.subject.toLowerCase()).toContain('cancel')
      expect(m.message.text).toContain(CLOSED_ACCOUNT_NOTE)
    }
    // Calendar work ran before the connection went: the event deleted, and the
    // shared one taken off her connection too (Bob has no calendar, so it is
    // not re-created and the booking no longer points at it).
    expect(calls.deleted.sort()).toEqual(['evt_alone', 'evt_shared'])
    expect(calls.updated).toEqual([])
    const sharedRow = await db.prepare('SELECT external_event_ids_json FROM bookings WHERE id = ?').bind(B_FUTURE_SHARED).first<{ external_event_ids_json: string }>()
    expect(JSON.parse(sharedRow!.external_event_ids_json)).toEqual({})
    expect(calls.revoked).toEqual([CONN_ALICE])

    // The shared upcoming booking still happens, with Bob alone as host.
    const shared = await db.prepare('SELECT status, host_user_id, host_user_ids_json FROM bookings WHERE id = ?').bind(B_FUTURE_SHARED).first<Record<string, string>>()
    expect(shared).toEqual({ status: 'confirmed', host_user_id: BOB, host_user_ids_json: JSON.stringify([BOB]) })
    // The shared past booking is kept for Bob, primary host moved to him.
    const pastShared = await db.prepare('SELECT host_user_id, host_user_ids_json FROM bookings WHERE id = ?').bind(B_PAST_SHARED).first<Record<string, string>>()
    expect(pastShared).toEqual({ host_user_id: BOB, host_user_ids_json: JSON.stringify([BOB]) })
    // Hosted alone, any status: gone.
    for (const id of [B_FUTURE_ALONE, B_FUTURE_SOLO_TEAM, B_PAST_ALONE, B_CANCELLED_ALONE]) {
      expect(await db.prepare('SELECT id FROM bookings WHERE id = ?').bind(id).first()).toBeNull()
    }

    // The solo team and everything of it is gone; the shared team stays with Bob.
    expect(await db.prepare('SELECT id FROM teams WHERE id = ?').bind(TEAM_SOLO).first()).toBeNull()
    expect(await db.prepare('SELECT id FROM event_types WHERE id IN (?,?)').bind(ET_SOLO, ET_PERSONAL).first()).toBeNull()
    expect(await db.prepare('SELECT id FROM notification_channels WHERE id = ?').bind('ch_ac_solo').first()).toBeNull()
    expect(await db.prepare("SELECT slug FROM slug_claims WHERE slug IN ('solo-ac','alice-ac')").first()).toBeNull()
    expect(await db.prepare('SELECT id FROM teams WHERE id = ?').bind(TEAM_SHARED).first()).not.toBeNull()
    expect(await db.prepare('SELECT 1 AS one FROM idempotency_keys WHERE key = ?').bind('idem_ac').first()).toBeNull()
    expect(await db.prepare('SELECT 1 AS one FROM poll_participants WHERE poll_id = ?').bind('poll_ac_alice').first()).toBeNull()
    expect(await db.prepare('SELECT 1 AS one FROM magic_link_tokens WHERE email = ?').bind(ALICE_EMAIL).first()).toBeNull()
    const bobSchedule = await db.prepare('SELECT created_by, updated_by FROM schedules WHERE id = ?').bind('sch_ac_bob').first<Record<string, unknown>>()
    expect(bobSchedule).toEqual({ created_by: null, updated_by: null })

    // THE check: no table, no column, still names her.
    expect(await rowsMentioning(ALICE)).toEqual({})
    expect(await rowsMentioning(ALICE_EMAIL)).toEqual({})

    // Invitations: Alice's sent ones and the one to her are gone; Bob's other one stays.
    const invites = await db.prepare("SELECT id FROM team_invitations WHERE id LIKE 'inv_ac_%' ORDER BY id").all<{ id: string }>()
    expect(invites.results.map((r) => r.id)).toEqual(['inv_ac_bob'])

    // Bob's data is all still there — the same rows name him, less the
    // invitation he had sent TO Alice, which went with her.
    expect(await rowsMentioning(BOB)).toEqual({ ...bobBefore, team_invitations: bobBefore['team_invitations']! - 1 })
    expect((await db.prepare('SELECT status FROM bookings WHERE id = ?').bind(B_BOB).first<{ status: string }>())?.status).toBe('confirmed')

    // Her photo's files are gone; the picture Bob also uses stays.
    expect(blobs.stored.has(AVATAR)).toBe(false)
    expect(blobs.stored.has(AVATAR.replace('-thumb.webp', '-fit.webp'))).toBe(false)
    expect(blobs.stored.has(AVATAR.replace('-thumb.webp', '.png'))).toBe(false)
    expect(blobs.stored.has(SHARED_IMAGE)).toBe(true)
    // Her booking-page background, every rendering, is gone; the solo
    // team's background stays because Carol's page shows the same picture.
    expect(blobs.stored.has(ALICE_BG)).toBe(false)
    expect(blobs.stored.has(ALICE_BG.replace('-thumb.webp', '-bg.jpg'))).toBe(false)
    expect(blobs.stored.has(SOLO_BG)).toBe(true)
    expect(blobs.stored.has(SOLO_BG.replace('-thumb.webp', '-bg.jpg'))).toBe(true)
    // Her logo and her background video are gone too; the solo team's
    // video stays, because Carol's page plays the same file.
    expect(blobs.stored.has(ALICE_LOGO)).toBe(false)
    expect(blobs.stored.has(ALICE_LOGO.replace('-thumb.webp', '-fit.webp'))).toBe(false)
    expect(blobs.stored.has(ALICE_VIDEO)).toBe(false)
    expect(blobs.stored.has(SOLO_VIDEO)).toBe(true)

    // The old cookie no longer signs anyone in; the goodbye page needs none.
    const after = await get('/dashboard', cookie)
    expect(after.status).toBe(302)
    expect(after.headers.get('location')).toBe('/login')
    const bye = await get('/dashboard/account-deleted')
    expect(bye.status).toBe(200)
    expect(await bye.text()).toContain('Your account was deleted')
  })
})
