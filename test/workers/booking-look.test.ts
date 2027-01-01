/**
 * Each host's and team's own booking-page look, end to end under the real
 * Workers runtime: the settings and team forms, their permissions and CSRF,
 * validation on save, the migration's CHECKs, the background image through
 * photon and R2 and the media route, and which look each public page wears
 * — booking, embed, confirm, booked, and the guest's manage and cancelled
 * pages, for a personal event type and a team one.
 */

import { env } from 'cloudflare:test'
import { PhotonImage } from '@cf-wasm/photon/workerd'
import { beforeAll, describe, expect, it } from 'vitest'

import { buildRouter } from '../../src/http/router.js'
import { createD1Repositories } from '../../src/adapters/d1/repositories.js'
import { backgroundKeyFor, readImageDimensions } from '../../src/core/domain/media.js'
import { LOOK_COLOR_ERROR, LOOK_PICKER_DEFAULTS } from '../../src/core/domain/booking-look.js'
import { escapeHtml } from '../../src/http/pages/booking.js'
import { createR2BlobStorage } from '../../src/adapters/storage/r2-blob.js'
import { createWebCrypto } from '../../src/adapters/crypto/webcrypto.js'
import { createSlotService } from '../../src/engine.js'
import { issueManageToken } from '../../src/core/domain/auth-flows.js'
import {
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
} from '../../src/core/domain/auth-service.js'
import { createFakeEmailSender, createFakeRateLimiter, fakeConfig } from '../../src/testing/fakes.js'
import type { Booking } from '../../src/core/domain/types.js'
import type { BlobCache, CalendarProviders, EnginePorts, HostCoordinator, QueuePort } from '../../src/ports.js'

const db = env.DB
const BASE = 'https://punctual.test'
const NOW = Date.now()

// The same real 6x4 PNG as logos.test.ts — photon decodes it for real.
const PNG_6X4_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAYAAAAEAQMAAACXytwAAAAAA1BMVEUzVe4BKQB9AAAAC0lEQVQI12NggAAAAAgAAS8g3TEAAAAASUVORK5CYII='
// A 4x4 PNG whose every pixel is black at zero opacity (encoded by photon
// itself, so it decodes cleanly): JPEG has no transparency, and without
// flattening it would come out black.
const PNG_TRANSPARENT_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAR0lEQVR4Ae3AA6AkWZbG8f937o3IzKdyS2Oubdu2bdu2bdu2bWmMnpZKr54yMyLu+Xa3anqmhztr1a/ynKg8JyrPicpz4h8BAuwAEazwnf4AAAAASUVORK5CYII='
function bytesOf(base64: string): Uint8Array {
  const binary = atob(base64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}
const pngBytes = () => bytesOf(PNG_6X4_BASE64)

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

// Only `book` is stubbed — enough to reach the "You're booked" page.
const coordinator = new Proxy({} as HostCoordinator, {
  get(_t, prop) {
    if (prop === 'book') {
      return async (hostUserId: string, req: { eventTypeId: string; hostUserIds: string[]; start: number; end: number }) => ({
        ok: true,
        booking: {
          id: 'bk_look_booked',
          eventTypeId: req.eventTypeId,
          hostUserId,
          hostUserIds: req.hostUserIds,
          startUtc: req.start,
          endUtc: req.end,
        } as unknown as Booking,
        manageToken: 'tok',
      })
    }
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
  config: fakeConfig({ baseUrl: BASE }),
}

const app = buildRouter(ports, createSlotService(ports))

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

async function csrfFor(cookie: string): Promise<string> {
  const idHash = await crypto_.hash(cookie.slice(`${SESSION_COOKIE_NAME}=`.length))
  return crypto_.hash(`csrf|${idHash}`)
}

async function as(userId: string): Promise<{ cookie: string; csrf: string }> {
  const cookie = await seedSession(userId)
  return { cookie, csrf: await csrfFor(cookie) }
}

async function postForm(path: string, cookie: string | null, body: Record<string, string>): Promise<Response> {
  const form = new FormData()
  for (const [k, v] of Object.entries(body)) form.append(k, v)
  return app.fetch(new Request(`${BASE}${path}`, { method: 'POST', body: form, headers: cookie ? { cookie } : {} }))
}

async function upload(path: string, who: { cookie: string; csrf: string }, bytes: Uint8Array, type = 'image/png'): Promise<Response> {
  const form = new FormData()
  form.append('csrf', who.csrf)
  form.append('image', new File([bytes], 'bg.png', { type }))
  return app.fetch(new Request(`${BASE}${path}`, { method: 'POST', body: form, headers: { cookie: who.cookie } }))
}

async function page(path: string): Promise<string> {
  const res = await app.fetch(new Request(`${BASE}${path}`))
  expect(res.status).toBe(200)
  return res.text()
}

const ALICE = 'usr_look_alice' // team admin, with a personal event type too
const BOB = 'usr_look_bob' // plain team member
const CAROL = 'usr_look_carol' // a host on her own
const TEAM = 'team_look'
const TEAM_ET = 'et_look_team'
const ALICE_ET = 'et_look_alice'
const CAROL_ET = 'et_look_carol'

type LookRow = { booking_accent: string | null; booking_bg_color: string | null; booking_bg_image_key: string | null }
const userLook = (id: string) =>
  db.prepare('SELECT booking_accent, booking_bg_color, booking_bg_image_key FROM users WHERE id = ?').bind(id).first<LookRow>()
const teamLook = () =>
  db.prepare('SELECT booking_accent, booking_bg_color, booking_bg_image_key FROM teams WHERE id = ?').bind(TEAM).first<LookRow>()

beforeAll(async () => {
  const now = Date.now()
  const user = 'INSERT INTO users (id,email,name,tz,slug,role,created_at) VALUES (?,?,?,?,?,?,?)'
  const claim = 'INSERT INTO slug_claims (slug,kind,owner_id,created_at) VALUES (?,?,?,?)'
  const et = `INSERT INTO event_types (id,owner_user_id,owner_team_id,scheduling_type,slug,title,duration_minutes,created_at)
              VALUES (?,?,?,?,?,?,?,?)`
  await db.batch([
    db.prepare(user).bind(ALICE, 'look-alice@example.test', 'Alice Look', 'UTC', 'look-alice', 'member', now),
    db.prepare(user).bind(BOB, 'look-bob@example.test', 'Bob Look', 'UTC', 'look-bob', 'member', now),
    db.prepare(user).bind(CAROL, 'look-carol@example.test', 'Carol Look', 'UTC', 'look-carol', 'member', now),
    db.prepare(claim).bind('look-alice', 'user', ALICE, now),
    db.prepare(claim).bind('look-bob', 'user', BOB, now),
    db.prepare(claim).bind('look-carol', 'user', CAROL, now),
    db.prepare('INSERT INTO teams (id,name,slug,logo_key,created_at) VALUES (?,?,?,?,?)').bind(TEAM, 'Look Crew', 'look-crew', null, now),
    db.prepare(claim).bind('look-crew', 'team', TEAM, now),
    db.prepare('INSERT INTO team_members (team_id,user_id,role,rr_weight) VALUES (?,?,?,?)').bind(TEAM, ALICE, 'admin', 1),
    db.prepare('INSERT INTO team_members (team_id,user_id,role,rr_weight) VALUES (?,?,?,?)').bind(TEAM, BOB, 'member', 1),
    db.prepare(et).bind(TEAM_ET, null, TEAM, 'collective', 'crew-call', 'Crew call', 30, now),
    db.prepare(et).bind(ALICE_ET, ALICE, null, 'personal', 'intro', 'Intro', 30, now),
    db.prepare(et).bind(CAROL_ET, CAROL, null, 'personal', 'chat', 'Chat', 30, now),
  ])
})

describe('a host’s own look', () => {
  it('with nothing set, the pages are exactly as before — and setting then removing everything restores them byte for byte', async () => {
    const before = await page('/look-carol/chat')
    expect(before.match(/<style>/g)).toHaveLength(1)
    expect(before).toContain('<meta name="theme-color" content="#0E7C4C">')

    const carol = await as(CAROL)
    const settings = await (await app.fetch(new Request(`${BASE}/dashboard/settings`, { headers: { cookie: carol.cookie } }))).text()
    expect(settings).toContain('<h2>Booking page look</h2>')
    expect(settings).toContain('action="/dashboard/settings/look"')

    expect((await postForm('/dashboard/settings/look', carol.cookie, { csrf: carol.csrf, accent: '#123456', background: '#654321' })).status).toBe(200)
    expect((await upload('/dashboard/settings/look/image', carol, pngBytes())).status).toBe(200)
    expect(await page('/look-carol/chat')).not.toBe(before)
    await postForm('/dashboard/settings/look', carol.cookie, { csrf: carol.csrf, remove: 'accent' })
    await postForm('/dashboard/settings/look', carol.cookie, { csrf: carol.csrf, remove: 'background' })
    await postForm('/dashboard/settings/look/image/delete', carol.cookie, { csrf: carol.csrf })
    expect(await userLook(CAROL)).toEqual({ booking_accent: null, booking_bg_color: null, booking_bg_image_key: null })
    expect(await page('/look-carol/chat')).toBe(before)
  })

  it('accent and background colour reach the booking page, the embed and the confirm page', async () => {
    const carol = await as(CAROL)
    const res = await postForm('/dashboard/settings/look', carol.cookie, { csrf: carol.csrf, accent: '#1A73E8', background: '#102030' })
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('Booking page look updated.')
    expect(await userLook(CAROL)).toMatchObject({ booking_accent: '#1a73e8', booking_bg_color: '#102030' })

    for (const path of ['/look-carol/chat', '/look-carol/chat?embed=1', `/look-carol/chat/confirm?start=${NOW + 86_400_000}&tz=UTC`]) {
      const html = await page(path)
      expect(html.match(/<style>/g)).toHaveLength(2)
      expect(html).toContain('--pu-green-fill:#1a73e8')
      expect(html).toContain('--pu-text-on-accent:#ffffff')
      expect(html).toContain('body{background:#102030}')
      expect(html).toContain('<meta name="theme-color" content="#1a73e8">')
    }
  })

  it.each(['red;}body{display:none', '#fff', 'url(javascript:x)', '#12345g'])(
    'refuses %j as either colour, stores nothing, and it never reaches a page',
    async (bad) => {
      const carol = await as(CAROL)
      const stored = await userLook(CAROL)
      for (const field of ['accent', 'background']) {
        const res = await postForm('/dashboard/settings/look', carol.cookie, { csrf: carol.csrf, accent: '#abcdef', [field]: bad })
        expect(res.status).toBe(400)
        expect(await res.text()).toContain(escapeHtml(LOOK_COLOR_ERROR))
        expect(await userLook(CAROL)).toEqual(stored)
      }
      const html = await page('/look-carol/chat')
      expect(html).not.toContain(`--pu-green-fill:${bad}`)
      expect(html).not.toContain(`body{background:${bad}`)
      // '#fff' is a prefix of colours the page legitimately has; the rest are distinctive.
      if (bad !== '#fff') expect(html).not.toContain(bad)
    },
  )

  it('an untouched picker leaves an unset colour unset; Remove clears one colour only', async () => {
    const bob = await as(BOB)
    const res = await postForm('/dashboard/settings/look', bob.cookie, { csrf: bob.csrf, ...LOOK_PICKER_DEFAULTS })
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('Nothing to change.')
    expect(await userLook(BOB)).toEqual({ booking_accent: null, booking_bg_color: null, booking_bg_image_key: null })

    const carol = await as(CAROL)
    const removed = await postForm('/dashboard/settings/look', carol.cookie, { csrf: carol.csrf, remove: 'accent' })
    expect(await removed.text()).toContain('Accent colour removed.')
    expect(await userLook(CAROL)).toMatchObject({ booking_accent: null, booking_bg_color: '#102030' })
    const html = await page('/look-carol/chat')
    expect(html).not.toContain('--pu-green-fill:#1a73e8')
    expect(html).toContain('body{background:#102030}')
  })

  it('the database itself refuses a malformed colour or image key written around the app', async () => {
    for (const [column, value] of [
      ['booking_accent', 'red;}body{display:none'],
      ['booking_bg_color', '#fff'],
      ['booking_bg_image_key', 'x"); background:url(javascript:x'],
    ] as const) {
      await expect(db.prepare(`UPDATE users SET ${column} = ? WHERE id = ?`).bind(value, CAROL).run()).rejects.toThrow()
      await expect(db.prepare(`UPDATE teams SET ${column} = ? WHERE id = ?`).bind(value, TEAM).run()).rejects.toThrow()
    }
  })
})

describe('background image', () => {
  it('uploads through the photo pipeline, is served as a JPEG via the media route, and sits behind the page', async () => {
    const carol = await as(CAROL)
    const res = await upload('/dashboard/settings/look/image', carol, pngBytes())
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('Background image updated.')
    const key = (await userLook(CAROL))!.booking_bg_image_key!
    expect(key).toMatch(/^[a-f0-9]{64}-thumb\.webp$/)

    const bg = await app.fetch(new Request(`${BASE}/avatars/${backgroundKeyFor(key)}`))
    expect(bg.status).toBe(200)
    expect(bg.headers.get('content-type')).toBe('image/jpeg')
    // Never scaled up: the 6×4 fixture stays 6×4.
    expect(readImageDimensions(new Uint8Array(await bg.arrayBuffer()), 'image/jpeg')).toEqual({ width: 6, height: 4 })
    // The original upload is still never served.
    expect((await app.fetch(new Request(`${BASE}/avatars/${key.replace('-thumb.webp', '.png')}`))).status).toBe(404)

    const html = await page('/look-carol/chat')
    expect(html).toContain(`url("/avatars/${backgroundKeyFor(key)}")`)
    expect(html).toContain('.pu-wrap{')

    const removed = await postForm('/dashboard/settings/look/image/delete', carol.cookie, { csrf: carol.csrf })
    expect(await removed.text()).toContain('Background image removed.')
    expect((await userLook(CAROL))!.booking_bg_image_key).toBeNull()
    expect(await page('/look-carol/chat')).not.toContain('url("/avatars/')
  })

  it('lays transparent pixels on white, not black, in the JPEG', async () => {
    const carol = await as(CAROL)
    expect((await upload('/dashboard/settings/look/image', carol, bytesOf(PNG_TRANSPARENT_BASE64))).status).toBe(200)
    const key = (await userLook(CAROL))!.booking_bg_image_key!
    const served = await app.fetch(new Request(`${BASE}/avatars/${backgroundKeyFor(key)}`))
    expect(served.headers.get('content-type')).toBe('image/jpeg')
    const decoded = PhotonImage.new_from_byteslice(new Uint8Array(await served.arrayBuffer()))
    try {
      const [r, g, b] = decoded.get_raw_pixels()
      expect(Math.min(r!, g!, b!)).toBeGreaterThan(240)
    } finally {
      decoded.free()
    }
    await postForm('/dashboard/settings/look/image/delete', carol.cookie, { csrf: carol.csrf })
  })

  it('refuses SVG and other non-images with the photo’s own rules', async () => {
    const carol = await as(CAROL)
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')
    for (const type of ['image/svg+xml', 'text/plain']) {
      const res = await upload('/dashboard/settings/look/image', carol, svg, type)
      expect(res.status).toBe(400)
      expect(await res.text()).toContain('PNG, JPEG or WebP images only')
    }
    expect((await userLook(CAROL))!.booking_bg_image_key).toBeNull()
  })
})

describe('permissions and CSRF', () => {
  it('a host’s look can only be their own: the route names no user, extra fields are ignored', async () => {
    const carolBefore = await userLook(CAROL)
    const bob = await as(BOB)
    const res = await postForm('/dashboard/settings/look', bob.cookie, {
      csrf: bob.csrf,
      accent: '#ff0000',
      user_id: CAROL,
      id: CAROL,
    })
    expect(res.status).toBe(200)
    expect((await userLook(BOB))!.booking_accent).toBe('#ff0000')
    expect(await userLook(CAROL)).toEqual(carolBefore)
    await postForm('/dashboard/settings/look', bob.cookie, { csrf: bob.csrf, remove: 'accent' })
  })

  it('no session redirects to sign-in; a bad CSRF token is refused; nothing is stored either way', async () => {
    const carolBefore = await userLook(CAROL)
    const anon = await postForm('/dashboard/settings/look', null, { accent: '#ff0000' })
    expect(anon.status).toBe(302)
    expect(anon.headers.get('location')).toBe('/login')

    const carol = await as(CAROL)
    expect((await postForm('/dashboard/settings/look', carol.cookie, { csrf: 'nope', accent: '#ff0000' })).status).toBe(403)
    expect((await postForm('/dashboard/settings/look/image/delete', carol.cookie, { csrf: 'nope' })).status).toBe(403)
    expect((await upload('/dashboard/settings/look/image', { cookie: carol.cookie, csrf: 'nope' }, pngBytes())).status).toBe(403)
    expect(await userLook(CAROL)).toEqual(carolBefore)

    const alice = await as(ALICE)
    const teamBefore = await teamLook()
    expect((await postForm(`/dashboard/teams/${TEAM}/look`, alice.cookie, { csrf: 'nope', accent: '#ff0000' })).status).toBe(403)
    expect(await teamLook()).toEqual(teamBefore)
  })

  it('a plain team member cannot change the team’s look, and is not shown the form', async () => {
    const before = await teamLook()
    const bob = await as(BOB)
    expect((await postForm(`/dashboard/teams/${TEAM}/look`, bob.cookie, { csrf: bob.csrf, accent: '#ff0000' })).status).toBe(404)
    expect((await upload(`/dashboard/teams/${TEAM}/look/image`, bob, pngBytes())).status).toBe(404)
    expect((await postForm(`/dashboard/teams/${TEAM}/look/image/delete`, bob.cookie, { csrf: bob.csrf })).status).toBe(404)
    expect(await teamLook()).toEqual(before)
    const teams = await (await app.fetch(new Request(`${BASE}/dashboard/teams`, { headers: { cookie: bob.cookie } }))).text()
    expect(teams).not.toContain(`/dashboard/teams/${TEAM}/look`)
  })
})

describe('team vs personal', () => {
  it('a team event type wears the team’s look — never its admin’s own — and the admin’s personal page keeps theirs', async () => {
    const alice = await as(ALICE)
    expect((await postForm('/dashboard/settings/look', alice.cookie, { csrf: alice.csrf, accent: '#aa0000' })).status).toBe(200)
    expect(await page('/look-alice/intro')).toContain('--pu-green-fill:#aa0000')

    // The team has no look yet: its page is the default, not Alice's.
    const plain = await page('/look-crew/crew-call')
    expect(plain).not.toContain('#aa0000')
    expect(plain.match(/<style>/g)).toHaveLength(1)

    const teamsPage = await (await app.fetch(new Request(`${BASE}/dashboard/teams`, { headers: { cookie: alice.cookie } }))).text()
    expect(teamsPage).toContain(`action="/dashboard/teams/${TEAM}/look"`)
    const res = await postForm(`/dashboard/teams/${TEAM}/look`, alice.cookie, { csrf: alice.csrf, accent: '#0000AA', background: '#eeeeee' })
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('Look Crew: Booking page look updated.')
    expect(await teamLook()).toMatchObject({ booking_accent: '#0000aa', booking_bg_color: '#eeeeee' })

    const team = await page('/look-crew/crew-call')
    expect(team).toContain('--pu-green-fill:#0000aa')
    expect(team).toContain('body{background:#eeeeee}')
    expect(team).not.toContain('#aa0000')
    expect(await page('/look-crew/crew-call?embed=1')).toContain('--pu-green-fill:#0000aa')
    expect(await page('/look-alice/intro')).toContain('--pu-green-fill:#aa0000')
  })

  it('a team admin uploads and removes the team’s background image', async () => {
    const alice = await as(ALICE)
    const res = await upload(`/dashboard/teams/${TEAM}/look/image`, alice, pngBytes())
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('Look Crew: Background image updated.')
    const key = (await teamLook())!.booking_bg_image_key!
    expect(await page('/look-crew/crew-call')).toContain(`url("/avatars/${backgroundKeyFor(key)}")`)
    expect((await postForm(`/dashboard/teams/${TEAM}/look/image/delete`, alice.cookie, { csrf: alice.csrf })).status).toBe(200)
    expect((await teamLook())!.booking_bg_image_key).toBeNull()
  })

  it('refuses a hostile colour on the team form too', async () => {
    const alice = await as(ALICE)
    const before = await teamLook()
    const res = await postForm(`/dashboard/teams/${TEAM}/look`, alice.cookie, { csrf: alice.csrf, accent: 'red;}body{display:none' })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain(escapeHtml(LOOK_COLOR_ERROR))
    expect(await teamLook()).toEqual(before)
  })
})

describe('the rest of the booking flow wears it', () => {
  async function seedBooking(id: string, eventTypeId: string, hostId: string): Promise<string> {
    const start = NOW + 86_400_000
    const issued = await issueManageToken({ crypto: crypto_ }, { id, startUtc: start }, 'cancel')
    await db
      .prepare(
        `INSERT INTO bookings
         (id,event_type_id,host_user_id,host_user_ids_json,guest_name,guest_email,guest_timezone,
          start_utc,end_utc,local_date,status,answers_json,external_event_ids_json,reschedule_of,
          rescheduled_to,manage_token_hash,cancelled_at,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .bind(id, eventTypeId, hostId, JSON.stringify([hostId]), 'Guest Person', 'guest@example.test',
        'UTC', start, start + 1_800_000, '2026-08-15', 'confirmed', '{}', '{}', null, null,
        issued.tokenHash, null, NOW)
      .run()
    return issued.token
  }

  it('the booked page and the confirm form’s error page', async () => {
    const start = String(NOW + 86_400_000)
    const booked = await app.fetch(
      new Request(`${BASE}/look-alice/intro/confirm`, {
        method: 'POST',
        body: new URLSearchParams({ start, tz: 'UTC', name: 'Guest Person', email: 'guest@example.test' }),
      }),
    )
    expect(booked.status).toBe(200)
    const bookedHtml = await booked.text()
    expect(bookedHtml).toContain("You're booked")
    expect(bookedHtml).toContain('--pu-green-fill:#aa0000')

    const invalid = await app.fetch(
      new Request(`${BASE}/look-crew/crew-call/confirm`, {
        method: 'POST',
        body: new URLSearchParams({ start, tz: 'UTC', name: '', email: 'not-an-email' }),
      }),
    )
    expect(invalid.status).toBe(400)
    const invalidHtml = await invalid.text()
    expect(invalidHtml).toContain('--pu-green-fill:#0000aa')
    expect(invalidHtml).not.toContain('#aa0000')
  })

  it('the guest’s manage and cancelled pages: the host’s look on a personal booking, the team’s on a team one', async () => {
    const personal = await seedBooking('bk_look_personal', ALICE_ET, ALICE)
    const manage = await page(`/booking/bk_look_personal?token=${encodeURIComponent(personal)}`)
    expect(manage).toContain('Cancel this booking')
    expect(manage).toContain('--pu-green-fill:#aa0000')

    const teamToken = await seedBooking('bk_look_team', TEAM_ET, ALICE)
    const teamManage = await page(`/booking/bk_look_team?token=${encodeURIComponent(teamToken)}`)
    expect(teamManage).toContain('--pu-green-fill:#0000aa')
    expect(teamManage).not.toContain('#aa0000')

    const cancelled = await app.fetch(
      new Request(`${BASE}/booking/bk_look_team/cancel`, { method: 'POST', body: new URLSearchParams({ token: teamToken }) }),
    )
    expect(cancelled.status).toBe(200)
    const cancelledHtml = await cancelled.text()
    expect(cancelledHtml).toContain('Booking cancelled')
    expect(cancelledHtml).toContain('--pu-green-fill:#0000aa')
  })
})
