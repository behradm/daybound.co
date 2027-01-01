/**
 * The ready-made looks end to end under the real Workers runtime: the
 * migration's CHECKs, applying a look for a host and for a team (with
 * their permissions and CSRF), the font and welcome text, the logo and the
 * background video through R2 and the media route — signature checks, size
 * limits, byte ranges, clean-up on replace and remove — the live preview,
 * and what the public pages (booking, embed, confirm) then carry.
 */

import { env } from 'cloudflare:test'
import { beforeAll, describe, expect, it } from 'vitest'

import { buildRouter } from '../../src/http/router.js'
import { createD1Repositories } from '../../src/adapters/d1/repositories.js'
import { MAX_VIDEO_BYTES, VIDEO_ERRORS, fitKeyFor } from '../../src/core/domain/media.js'
import {
  LOOK_FONT_ERROR,
  LOOK_HEADLINE_ERROR,
  LOOK_NOTE_ERROR,
  LOOK_PICKER_DEFAULTS,
  LOOK_PRESET_ERROR,
  lookOf,
} from '../../src/core/domain/booking-look.js'
import { previewLook } from '../../src/http/look-routes.js'
import { LOOK_PRESETS } from '../../src/core/domain/look-presets.js'
import { MAX_UPLOAD_REQUEST_BYTES, MAX_VIDEO_REQUEST_BYTES } from '../../src/http/abuse-limits.js'
import { mp4, webm } from '../video-fixtures.js'
import { escapeHtml } from '../../src/http/pages/booking.js'
import { createR2BlobStorage } from '../../src/adapters/storage/r2-blob.js'
import { createWebCrypto } from '../../src/adapters/crypto/webcrypto.js'
import { createSlotService } from '../../src/engine.js'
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
          id: 'bk_lk_booked',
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

async function upload(
  path: string,
  who: { cookie: string; csrf: string },
  field: 'logo' | 'video' | 'image',
  bytes: Uint8Array,
  type: string,
  name = 'upload.bin',
): Promise<Response> {
  const form = new FormData()
  form.append('csrf', who.csrf)
  form.append(field, new File([bytes], name, { type }))
  return app.fetch(new Request(`${BASE}${path}`, { method: 'POST', body: form, headers: { cookie: who.cookie } }))
}

async function page(path: string): Promise<string> {
  const res = await app.fetch(new Request(`${BASE}${path}`))
  expect(res.status).toBe(200)
  return res.text()
}

const ALICE = 'usr_lk_alice' // team admin
const BOB = 'usr_lk_bob' // plain team member
const CAROL = 'usr_lk_carol' // a host on her own
const DAVE = 'usr_lk_dave' // a second host, for shared files
const TEAM = 'team_lk'
const HEX = (c: string) => c.repeat(64)

type Row = Record<string, string | null>
const LOOK_COLUMNS =
  'booking_accent, booking_bg_color, booking_bg_image_key, booking_media, booking_preset, booking_font, booking_logo_key, booking_video_key, booking_headline, booking_note'
const userLook = (id: string) => db.prepare(`SELECT ${LOOK_COLUMNS} FROM users WHERE id = ?`).bind(id).first<Row>()
const teamLook = () => db.prepare(`SELECT ${LOOK_COLUMNS} FROM teams WHERE id = ?`).bind(TEAM).first<Row>()
const stored = async (key: string) => (await env.AVATARS.head(key)) !== null
const get = (path: string, headers: Record<string, string> = {}) => app.fetch(new Request(`${BASE}${path}`, { headers }))

beforeAll(async () => {
  const now = Date.now()
  const user = 'INSERT INTO users (id,email,name,tz,slug,role,created_at) VALUES (?,?,?,?,?,?,?)'
  const claim = 'INSERT INTO slug_claims (slug,kind,owner_id,created_at) VALUES (?,?,?,?)'
  const et = `INSERT INTO event_types (id,owner_user_id,owner_team_id,scheduling_type,slug,title,duration_minutes,created_at)
              VALUES (?,?,?,?,?,?,?,?)`
  await db.batch([
    db.prepare(user).bind(ALICE, 'lk-alice@example.test', 'Alice Lk', 'UTC', 'lk-alice', 'member', now),
    db.prepare(user).bind(BOB, 'lk-bob@example.test', 'Bob Lk', 'UTC', 'lk-bob', 'member', now),
    db.prepare(user).bind(CAROL, 'lk-carol@example.test', 'Carol Lk', 'UTC', 'lk-carol', 'member', now),
    db.prepare(user).bind(DAVE, 'lk-dave@example.test', 'Dave Lk', 'UTC', 'lk-dave', 'member', now),
    db.prepare(claim).bind('lk-alice', 'user', ALICE, now),
    db.prepare(claim).bind('lk-bob', 'user', BOB, now),
    db.prepare(claim).bind('lk-carol', 'user', CAROL, now),
    db.prepare(claim).bind('lk-dave', 'user', DAVE, now),
    db.prepare('INSERT INTO teams (id,name,slug,logo_key,created_at) VALUES (?,?,?,?,?)').bind(TEAM, 'Lk Crew', 'lk-crew', null, now),
    db.prepare(claim).bind('lk-crew', 'team', TEAM, now),
    db.prepare('INSERT INTO team_members (team_id,user_id,role,rr_weight) VALUES (?,?,?,?)').bind(TEAM, ALICE, 'admin', 1),
    db.prepare('INSERT INTO team_members (team_id,user_id,role,rr_weight) VALUES (?,?,?,?)').bind(TEAM, BOB, 'member', 1),
    db.prepare(et).bind('et_lk_team', null, TEAM, 'collective', 'crew-call', 'Crew call', 30, now),
    db.prepare(et).bind('et_lk_carol', CAROL, null, 'personal', 'chat', 'Chat', 30, now),
    db.prepare(et).bind('et_lk_dave', DAVE, null, 'personal', 'chat', 'Chat', 30, now),
  ])
})

describe('migration 0021', () => {
  const set = (table: 'users' | 'teams', column: string, value: string | null) =>
    db.prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`).bind(value, table === 'users' ? DAVE : TEAM).run()

  it('is additive: every existing row has no look, and the page is as it was', async () => {
    const empty = {
      booking_accent: null,
      booking_bg_color: null,
      booking_bg_image_key: null,
      booking_media: null,
      booking_preset: null,
      booking_font: null,
      booking_logo_key: null,
      booking_video_key: null,
      booking_headline: null,
      booking_note: null,
    }
    expect(await userLook(DAVE)).toEqual(empty)
    expect(await teamLook()).toEqual(empty)
    const html = await page('/lk-dave/chat')
    expect(html.match(/<style>/g)).toHaveLength(1)
    expect(html).not.toContain('pu-look')
  })

  it.each(['users', 'teams'] as const)('%s: refuses malformed values written around the app', async (table) => {
    const bad: Array<[string, string]> = [
      ['booking_preset', ''],
      ['booking_preset', 'Ribbon'],
      ['booking_preset', 'ribbon;}'],
      ['booking_preset', 'a b'],
      ['booking_preset', 'x'.repeat(25)],
      ['booking_preset', '"><script>'],
      ['booking_font', ''],
      ['booking_font', 'Comic Sans'],
      ['booking_font', 'x'.repeat(25)],
      ['booking_font', "sora'"],
      ['booking_logo_key', 'logo.svg'],
      ['booking_logo_key', `${HEX('a')}.svg`],
      ['booking_logo_key', `${HEX('a')}-v.mp4`],
      ['booking_logo_key', `${HEX('G')}-thumb.webp`],
      ['booking_logo_key', 'x"); background:url(javascript:x'],
      ['booking_video_key', 'video.mp4'],
      ['booking_video_key', `${HEX('a')}-v.mov`],
      ['booking_video_key', `${HEX('a')}-v.mp4x`],
      ['booking_video_key', `${HEX('a')}-thumb.webp`],
      ['booking_video_key', `${HEX('A')}-v.mp4`],
      ['booking_video_key', `${'a'.repeat(63)}/-v.mp4`],
      ['booking_video_key', `${'a'.repeat(63)}-v.mp4`],
      ['booking_headline', ''],
      ['booking_headline', 'h'.repeat(81)],
      ['booking_note', ''],
      ['booking_note', 'n'.repeat(281)],
    ]
    for (const [column, value] of bad) {
      await expect(set(table, column, value), `${column} = ${value.slice(0, 30)}`).rejects.toThrow()
    }
  })

  it.each(['users', 'teams'] as const)('%s: accepts well-formed values, and NULL clears each', async (table) => {
    const good: Array<[string, string]> = [
      ['booking_preset', 'ribbon'],
      // Which ids exist is the app's list, not the schema's: a look can be added or retired without a migration.
      ['booking_preset', 'a-look-from-2031'],
      ['booking_font', 'space'],
      ['booking_logo_key', `${HEX('a')}-thumb.webp`],
      ['booking_video_key', `${HEX('0')}-v.mp4`],
      ['booking_video_key', `${HEX('f')}-v.webm`],
      ['booking_headline', 'h'.repeat(80)],
      // Characters, not bytes: 80 emoji are 80.
      ['booking_headline', '😀'.repeat(80)],
      ['booking_note', 'n'.repeat(280)],
      ['booking_note', 'two\nlines'],
    ]
    for (const [column, value] of good) {
      await set(table, column, value)
      await set(table, column, null)
    }
    expect(await (table === 'users' ? userLook(DAVE) : teamLook())).toMatchObject({ booking_preset: null, booking_note: null })
  })

  it('a row that holds an id the app does not know renders as no look', async () => {
    await set('users', 'booking_preset', 'a-look-from-2031')
    await set('users', 'booking_font', 'gone-font')
    const html = await page('/lk-dave/chat')
    expect(html.match(/<style>/g)).toHaveLength(1)
    expect(html).not.toContain('a-look-from-2031')
    await set('users', 'booking_preset', null)
    await set('users', 'booking_font', null)
  })
})

describe('applying a ready-made look', () => {
  it('the settings page shows every look and the preview', async () => {
    const carol = await as(CAROL)
    const html = await (await get('/dashboard/settings', { cookie: carol.cookie })).text()
    for (const p of LOOK_PRESETS) expect(html).toContain(`name="preset" value="${p.id}"`)
    expect(html).toContain('src="/dashboard/settings/look/preview"')
    expect(html).toContain('action="/dashboard/settings/look/video"')
    expect(html).toContain('action="/dashboard/settings/look/logo"')
    expect(html).toContain('action="/dashboard/settings/look/text"')
  })

  it('one POST sets the id, clears the colour overrides, and the booking page, embed and confirm page wear it', async () => {
    const carol = await as(CAROL)
    await postForm('/dashboard/settings/look', carol.cookie, { csrf: carol.csrf, accent: '#123456', background: '#654321' })
    expect(await userLook(CAROL)).toMatchObject({ booking_accent: '#123456', booking_bg_color: '#654321' })

    const res = await postForm('/dashboard/settings/look/preset', carol.cookie, { csrf: carol.csrf, preset: 'zigzag' })
    expect(res.status).toBe(200)
    const settings = await res.text()
    expect(settings).toContain('Zigzag look applied.')
    expect(settings).toContain('name="preset" value="zigzag" aria-pressed="true"')
    expect(await userLook(CAROL)).toMatchObject({ booking_preset: 'zigzag', booking_accent: null, booking_bg_color: null })

    const zigzag = LOOK_PRESETS.find((p) => p.id === 'zigzag')!
    for (const path of ['/lk-carol/chat', '/lk-carol/chat?embed=1', `/lk-carol/chat/confirm?start=${NOW + 86_400_000}&tz=UTC`]) {
      const html = await page(path)
      expect(html, path).toContain(`--pu-green-fill:${zigzag.accent}`)
      expect(html).toContain('color-scheme:dark')
      expect(html).toContain('<div class="pu-look-bg" aria-hidden="true"><i></i><i></i><i></i></div>')
      expect(html).toContain('<link rel="preload" href="/fonts/sora-variable.woff2" as="font" type="font/woff2" crossorigin>')
      expect(html).toContain(`<meta name="theme-color" content="${zigzag.art.base}">`)
      expect(html).toContain('prefers-reduced-motion:reduce){.pu-look-bg')
      // Only the two local guest stylesheets are needed, and only on the booking step.
      const styles: string[] = []
      const assets: string[] = []
      await new HTMLRewriter()
        .on('link[rel~="stylesheet"]', { element(el) { styles.push(el.getAttribute('href') ?? '') } })
        .on('link[rel~="preload"]', { element(el) { assets.push(el.getAttribute('href') ?? '') } })
        .on('[src]', { element(el) { assets.push(el.getAttribute('src') ?? '') } })
        .transform(new Response(html)).text()
      expect(styles, path).toEqual(path.includes('/confirm?') ? [] : ['/daybound/card.css', '/daybound/booking.css'])
      for (const asset of assets) expect(new URL(asset, BASE).origin).toBe(BASE)
      expect(html).not.toMatch(/fonts\.googleapis|fonts\.gstatic|@import\s|url\(\s*["']?(?:https?:)?\/\//i)
    }
  })

  it('the owner can still override the accent and background colour afterwards', async () => {
    const carol = await as(CAROL)
    const res = await postForm('/dashboard/settings/look', carol.cookie, { csrf: carol.csrf, accent: '#1a73e8', background: '#102030' })
    expect(res.status).toBe(200)
    expect(await userLook(CAROL)).toMatchObject({ booking_preset: 'zigzag', booking_accent: '#1a73e8', booking_bg_color: '#102030' })
    const html = await page('/lk-carol/chat')
    expect(html).toContain('--pu-green-fill:#1a73e8')
    expect(html).toContain('body{background:#102030}')
    // Still the look's card and font; its art gives way to the chosen colour.
    expect(html).toContain('color-scheme:dark')
    expect(html).toContain('"Sora"')
    expect(html).not.toContain('<div class="pu-look-bg"')

    await postForm('/dashboard/settings/look', carol.cookie, { csrf: carol.csrf, remove: 'accent' })
    await postForm('/dashboard/settings/look', carol.cookie, { csrf: carol.csrf, remove: 'background' })
    expect(await page('/lk-carol/chat')).toContain('<div class="pu-look-bg"')
  })

  it.each(['purple', 'Zigzag', 'zigzag;}body{display:none', '<script>alert(1)</script>', '__proto__'])(
    'refuses %j: 400, nothing stored, nothing on the page',
    async (bad) => {
      const carol = await as(CAROL)
      const before = await userLook(CAROL)
      const res = await postForm('/dashboard/settings/look/preset', carol.cookie, { csrf: carol.csrf, preset: bad })
      expect(res.status).toBe(400)
      const html = await res.text()
      expect(html).toContain(escapeHtml(LOOK_PRESET_ERROR))
      expect(html).not.toContain('<script>alert(1)</script>')
      expect(await userLook(CAROL)).toEqual(before)
    },
  )

  it('needs a session and the CSRF token', async () => {
    const carol = await as(CAROL)
    const before = await userLook(CAROL)
    for (const path of ['preset', 'text', 'logo', 'logo/delete', 'video', 'video/delete']) {
      const anonymous = await postForm(`/dashboard/settings/look/${path}`, null, { preset: 'sawtooth', headline: 'x' })
      expect([302, 303, 401], path).toContain(anonymous.status)
      const forged = await postForm(`/dashboard/settings/look/${path}`, carol.cookie, { csrf: 'wrong', preset: 'sawtooth', headline: 'x' })
      expect(forged.status, path).toBe(403)
    }
    expect(await userLook(CAROL)).toEqual(before)
  })

  it('an empty id removes the look and leaves everything else', async () => {
    const carol = await as(CAROL)
    await postForm('/dashboard/settings/look/text', carol.cookie, { csrf: carol.csrf, font: 'syne', headline: 'Kept', note: '' })
    const res = await postForm('/dashboard/settings/look/preset', carol.cookie, { csrf: carol.csrf, preset: '' })
    expect(await res.text()).toContain('Ready-made look removed.')
    expect(await userLook(CAROL)).toMatchObject({ booking_preset: null, booking_font: 'syne', booking_headline: 'Kept' })
    await postForm('/dashboard/settings/look/text', carol.cookie, { csrf: carol.csrf, font: '', headline: '', note: '' })
    expect((await page('/lk-carol/chat')).match(/<style>/g)).toHaveLength(1)
  })
})

describe('a team’s look', () => {
  it('a team admin applies it, and the team’s booking page wears it', async () => {
    const alice = await as(ALICE)
    const res = await postForm(`/dashboard/teams/${TEAM}/look/preset`, alice.cookie, { csrf: alice.csrf, preset: 'ribbon' })
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('Lk Crew: Ribbon look applied.')
    expect(await teamLook()).toMatchObject({ booking_preset: 'ribbon' })
    const html = await page('/lk-crew/crew-call')
    expect(html).toContain('--pu-green-fill:#ff6a1f')
    expect(html).toContain('pu-look-bg')
    // Alice's own page is hers, untouched.
    expect(await userLook(ALICE)).toMatchObject({ booking_preset: null })
  })

  it('a plain member, and someone outside the team, get the same 404 as a wrong id — for every route', async () => {
    const before = await teamLook()
    for (const who of [await as(BOB), await as(CAROL)]) {
      for (const path of ['preset', 'text', 'logo/delete', 'video/delete']) {
        const res = await postForm(`/dashboard/teams/${TEAM}/look/${path}`, who.cookie, { csrf: who.csrf, preset: 'sawtooth', headline: 'Taken over' })
        expect(res.status, path).toBe(404)
      }
      expect((await upload(`/dashboard/teams/${TEAM}/look/video`, who, 'video', mp4(), 'video/mp4')).status).toBe(404)
      expect((await upload(`/dashboard/teams/${TEAM}/look/logo`, who, 'logo', pngBytes(), 'image/png')).status).toBe(404)
      expect((await get(`/dashboard/teams/${TEAM}/look/preview`, { cookie: who.cookie })).status).toBe(404)
      expect((await postForm('/dashboard/teams/team_nope/look/preset', who.cookie, { csrf: who.csrf, preset: 'sawtooth' })).status).toBe(404)
    }
    expect(await teamLook()).toEqual(before)
  })
})

describe('font and welcome text', () => {
  it('saves, and the text reaches the booking page and the embed escaped — not the confirm page', async () => {
    const carol = await as(CAROL)
    const headline = '<script>alert("h")</script> & co'
    const note = 'Line one </p><img src=x onerror=alert(1)>\nLine two'
    const res = await postForm('/dashboard/settings/look/text', carol.cookie, { csrf: carol.csrf, font: 'fraunces', headline, note })
    expect(res.status).toBe(200)
    const settings = await res.text()
    expect(settings).toContain('Font, style and welcome text saved.')
    expect(settings).not.toContain('<script>alert("h")</script>')
    expect(await userLook(CAROL)).toMatchObject({ booking_font: 'fraunces', booking_headline: headline, booking_note: note })

    for (const path of ['/lk-carol/chat', '/lk-carol/chat?embed=1']) {
      const html = await page(path)
      expect(html).toContain(`<p class="pu-look-headline">${escapeHtml(headline)}</p>`)
      expect(html).toContain(`<p class="pu-look-note">${escapeHtml(note)}</p>`)
      expect(html).not.toContain('<script>alert("h")</script>')
      expect(html).not.toContain('<img src=x')
      expect(html).toContain('--pu-font-display:"Fraunces"')
      expect(html).toContain('href="/fonts/fraunces-variable.woff2"')
    }
    const confirm = await page(`/lk-carol/chat/confirm?start=${NOW + 86_400_000}&tz=UTC`)
    expect(confirm).not.toContain('<p class="pu-look-headline">')
    expect(confirm).toContain('--pu-font-display:"Fraunces"')
  })

  it('refuses a font that is not listed and text over the limits — nothing is half-saved', async () => {
    const carol = await as(CAROL)
    const before = await userLook(CAROL)
    const cases: Array<[Record<string, string>, string]> = [
      [{ font: 'comic-sans', headline: 'ok', note: 'ok' }, LOOK_FONT_ERROR],
      [{ font: 'sora', headline: 'h'.repeat(81), note: 'ok' }, LOOK_HEADLINE_ERROR],
      [{ font: 'sora', headline: 'ok', note: 'n'.repeat(281) }, LOOK_NOTE_ERROR],
    ]
    for (const [fields, message] of cases) {
      const res = await postForm('/dashboard/settings/look/text', carol.cookie, { csrf: carol.csrf, ...fields })
      expect(res.status).toBe(400)
      expect(await res.text()).toContain(escapeHtml(message))
      expect(await userLook(CAROL)).toEqual(before)
    }
  })

  it('empty fields clear them', async () => {
    const carol = await as(CAROL)
    await postForm('/dashboard/settings/look/text', carol.cookie, { csrf: carol.csrf, font: '', headline: ' ', note: '' })
    expect(await userLook(CAROL)).toMatchObject({ booking_font: null, booking_headline: null, booking_note: null })
    expect(await page('/lk-carol/chat')).not.toContain('pu-look-intro')
  })
})

describe('logo', () => {
  const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>')

  it('refuses SVG however it is labelled, and anything else that is not a PNG, JPEG or WebP', async () => {
    const carol = await as(CAROL)
    const attempts: Array<[Uint8Array, string, string]> = [
      [SVG, 'image/svg+xml', 'logo.svg'],
      // An SVG calling itself a PNG: the bytes decide.
      [SVG, 'image/png', 'logo.png'],
      [new TextEncoder().encode('<html><script>alert(1)</script></html>'), 'image/png', 'logo.png'],
      [new TextEncoder().encode('GIF89a' + '\u0000'.repeat(40)), 'image/gif', 'logo.gif'],
      [mp4(), 'image/webp', 'logo.webp'],
    ]
    for (const [bytes, type, name] of attempts) {
      const res = await upload('/dashboard/settings/look/logo', carol, 'logo', bytes, type, name)
      expect(res.status, `${name} as ${type}`).toBe(400)
      // The photo pipeline's own refusals: by declared type first, then by what the bytes decode to.
      expect(await res.text(), `${name} as ${type}`).toMatch(/PNG, JPEG or WebP images only|That image is too large|Could not process that image/)
    }
    expect((await userLook(CAROL))!.booking_logo_key).toBeNull()
    expect(await page('/lk-carol/chat')).not.toContain('pu-look-logo')
    // Nothing of them was kept.
    expect((await env.AVATARS.list()).objects).toEqual([])
  })

  it('refuses a logo over 5 MB on its declared length, before reading it', async () => {
    const carol = await as(CAROL)
    const res = await app.fetch(
      new Request(`${BASE}/dashboard/settings/look/logo`, {
        method: 'POST',
        body: 'x',
        headers: { cookie: carol.cookie, 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(7 * 1024 * 1024) },
      }),
    )
    expect(res.status).toBe(413)
  })

  // A streamed body with no Content-Length: the middleware has nothing to
  // check, so each image route reads it through a counter that stops at
  // MAX_UPLOAD_REQUEST_BYTES (6 MB), like the video route at its own cap.
  it('an image upload that declares no length stops being read just past the 6 MB cap', async () => {
    const carol = await as(CAROL)
    const CHUNK = 1024 * 1024
    for (const path of ['/dashboard/settings/look/logo', '/dashboard/settings/look/image', '/dashboard/settings/avatar']) {
      let sent = 0
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (sent >= 64 * CHUNK) return controller.close()
          sent += CHUNK
          controller.enqueue(new Uint8Array(CHUNK))
        },
      })
      const res = await app.fetch(
        new Request(`${BASE}${path}`, {
          method: 'POST',
          body,
          headers: { cookie: carol.cookie, 'content-type': 'multipart/form-data; boundary=x' },
          // @ts-expect-error — a streamed request body; the option is not in every lib's types
          duplex: 'half',
        }),
      )
      expect(res.status, path).toBe(413)
      expect(await res.text(), path).toContain('larger than 5 MB')
      // 64 MB were on offer; reading stopped just past the 6 MB cap.
      expect(sent, path).toBeLessThanOrEqual(MAX_UPLOAD_REQUEST_BYTES + 3 * CHUNK)
    }
    expect((await userLook(CAROL))!.booking_logo_key).toBeNull()
  })

  it('a logo that declares no length but is under the cap is still saved', async () => {
    const carol = await as(CAROL)
    const form = new FormData()
    form.append('csrf', carol.csrf)
    form.append('logo', new File([pngBytes()], 'logo.png', { type: 'image/png' }))
    const encoded = new Request(BASE, { method: 'POST', body: form })
    const bytes = new Uint8Array(await encoded.arrayBuffer())
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes)
        controller.close()
      },
    })
    const res = await app.fetch(
      new Request(`${BASE}/dashboard/settings/look/logo`, {
        method: 'POST',
        body,
        headers: { cookie: carol.cookie, 'content-type': encoded.headers.get('content-type')! },
        // @ts-expect-error — see above
        duplex: 'half',
      }),
    )
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('Logo updated.')
    expect((await userLook(CAROL))!.booking_logo_key).toMatch(/-thumb\.webp$/)
    await postForm('/dashboard/settings/look/logo/delete', carol.cookie, { csrf: carol.csrf })
  })

  it('a PNG goes through the photo pipeline, shows at the top of every page of the flow, and is removed with its files', async () => {
    const carol = await as(CAROL)
    const res = await upload('/dashboard/settings/look/logo', carol, 'logo', pngBytes(), 'image/png', 'logo.png')
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('Logo updated.')
    const key = (await userLook(CAROL))!.booking_logo_key!
    expect(key).toMatch(/^[a-f0-9]{64}-thumb\.webp$/)

    const shown = `<img class="pu-look-logo" src="/avatars/${fitKeyFor(key)}" alt="Logo" height="44">`
    for (const path of ['/lk-carol/chat', '/lk-carol/chat?embed=1', `/lk-carol/chat/confirm?start=${NOW + 86_400_000}&tz=UTC`]) {
      expect(await page(path), path).toContain(shown)
    }
    const served = await get(`/avatars/${fitKeyFor(key)}`)
    expect(served.status).toBe(200)
    expect(served.headers.get('content-type')).toBe('image/webp')
    // The original upload is never served.
    expect((await get(`/avatars/${key.replace('-thumb.webp', '.png')}`)).status).toBe(404)

    const removed = await postForm('/dashboard/settings/look/logo/delete', carol.cookie, { csrf: carol.csrf })
    expect(await removed.text()).toContain('Logo removed.')
    expect((await userLook(CAROL))!.booking_logo_key).toBeNull()
    expect(await page('/lk-carol/chat')).not.toContain('pu-look-logo')
    expect(await stored(key)).toBe(false)
    expect(await stored(fitKeyFor(key))).toBe(false)
    expect((await get(`/avatars/${fitKeyFor(key)}`)).status).toBe(404)
  })

  it('removing a logo keeps the files while the same picture is still someone’s background', async () => {
    const carol = await as(CAROL)
    const dave = await as(DAVE)
    await upload('/dashboard/settings/look/logo', carol, 'logo', pngBytes(), 'image/png', 'logo.png')
    const key = (await userLook(CAROL))!.booking_logo_key!
    // The same bytes as Dave's background image: one content-addressed object.
    const form = new FormData()
    form.append('csrf', dave.csrf)
    form.append('image', new File([pngBytes()], 'bg.png', { type: 'image/png' }))
    await app.fetch(new Request(`${BASE}/dashboard/settings/look/image`, { method: 'POST', body: form, headers: { cookie: dave.cookie } }))
    expect((await userLook(DAVE))!.booking_bg_image_key).toBe(key)

    await postForm('/dashboard/settings/look/logo/delete', carol.cookie, { csrf: carol.csrf })
    expect(await stored(key)).toBe(true)
    expect(await stored(fitKeyFor(key))).toBe(true)
    await postForm('/dashboard/settings/look/image/delete', dave.cookie, { csrf: dave.csrf })
  })
})

describe('background video', () => {
  const videoKey = async (id: string) => (await userLook(id))!.booking_video_key

  it('refuses a file that only claims to be a video — the declared type is never believed', async () => {
    const carol = await as(CAROL)
    const text = (s: string) => new TextEncoder().encode(s)
    const attempts: Array<[string, Uint8Array, string]> = [
      ['html as mp4', text('<!doctype html><script>alert(1)</script>'), VIDEO_ERRORS.notVideo],
      ['svg as webm', text('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), VIDEO_ERRORS.notVideo],
      ['png as mp4', pngBytes(), VIDEO_ERRORS.notVideo],
      ['quicktime', mp4('avc1', 'qt  '), VIDEO_ERRORS.notVideo],
      ['matroska', webm('matroska'), VIDEO_ERRORS.notVideo],
      ['audio only', mp4('mp4a', 'isom', 'soun'), VIDEO_ERRORS.notVideo],
      ['hevc', mp4('hvc1'), VIDEO_ERRORS.codec],
    ]
    for (const [name, bytes, message] of attempts) {
      const res = await upload('/dashboard/settings/look/video', carol, 'video', bytes, 'video/mp4', 'clip.mp4')
      expect(res.status, name).toBe(400)
      expect(await res.text(), name).toContain(escapeHtml(message))
    }
    const none = await postForm('/dashboard/settings/look/video', carol.cookie, { csrf: carol.csrf })
    expect(none.status).toBe(400)
    expect(await none.text()).toContain(VIDEO_ERRORS.missing)
    expect(await videoKey(CAROL)).toBeNull()
    expect((await env.AVATARS.list()).objects.filter((o) => /-v\.(mp4|webm)$/.test(o.key))).toEqual([])
  })

  it('refuses a declared length over the cap without reading the body', async () => {
    const carol = await as(CAROL)
    let pulled = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++
        controller.enqueue(new Uint8Array(1024))
      },
    })
    const res = await app.fetch(
      new Request(`${BASE}/dashboard/settings/look/video`, {
        method: 'POST',
        body,
        headers: { cookie: carol.cookie, 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(MAX_VIDEO_REQUEST_BYTES + 1) },
        // @ts-expect-error — a streamed request body; the option is not in every lib's types
        duplex: 'half',
      }),
    )
    expect(res.status).toBe(413)
    expect(await res.text()).toContain('larger than 20 MB')
    // The stream's own read-ahead at most; never the megabytes it claims.
    expect(pulled).toBeLessThan(8)
  })

  it('a body that declares no length is read through a counter that stops at the cap', async () => {
    const carol = await as(CAROL)
    const CHUNK = 1024 * 1024
    let sent = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent >= 64 * CHUNK) return controller.close()
        sent += CHUNK
        controller.enqueue(new Uint8Array(CHUNK))
      },
    })
    const res = await app.fetch(
      new Request(`${BASE}/dashboard/settings/look/video`, {
        method: 'POST',
        body,
        headers: { cookie: carol.cookie, 'content-type': 'multipart/form-data; boundary=x' },
        // @ts-expect-error — see above
        duplex: 'half',
      }),
    )
    expect(res.status).toBe(413)
    // 64 MB were on offer; reading stopped just past the 21 MB cap.
    expect(sent).toBeLessThanOrEqual(MAX_VIDEO_REQUEST_BYTES + 3 * CHUNK)
    expect(await videoKey(CAROL)).toBeNull()
  })

  it('an unauthenticated upload is turned away before its body is read', async () => {
    let pulled = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++
        controller.enqueue(new Uint8Array(1024 * 1024))
      },
    })
    const res = await app.fetch(
      new Request(`${BASE}/dashboard/settings/look/video`, {
        method: 'POST',
        body,
        headers: { 'content-type': 'multipart/form-data; boundary=x' },
        // @ts-expect-error — see above
        duplex: 'half',
      }),
    )
    expect([302, 303, 401]).toContain(res.status)
    expect(pulled).toBeLessThan(8)
  })

  it('refuses a real video one byte over 20 MB, and stores nothing', async () => {
    const carol = await as(CAROL)
    const base = mp4().length + 8
    const big = mp4('avc1', 'isom', 'vide', MAX_VIDEO_BYTES + 1 - base)
    expect(big.length).toBe(MAX_VIDEO_BYTES + 1)
    const res = await upload('/dashboard/settings/look/video', carol, 'video', big, 'video/mp4', 'big.mp4')
    expect(res.status).toBe(413)
    expect(await res.text()).toContain(escapeHtml(VIDEO_ERRORS.tooLarge))
    expect(await videoKey(CAROL)).toBeNull()
  })

  it('accepts an H.264 MP4: stored by content hash, served with its real type, nosniff and byte ranges', async () => {
    const carol = await as(CAROL)
    const bytes = mp4('avc1', 'isom', 'vide', 5000)
    // Declared as a PNG, named .png: the signature decides what it is.
    const res = await upload('/dashboard/settings/look/video', carol, 'video', bytes, 'image/png', 'not-a-video.png')
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('Background video updated.')
    const key = (await videoKey(CAROL))!
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('')
    expect(key).toBe(`${digest}-v.mp4`)
    expect((await env.AVATARS.head(key))!.httpMetadata?.contentType).toBe('video/mp4')

    const whole = await get(`/avatars/${key}`)
    expect(whole.status).toBe(200)
    expect(whole.headers.get('content-type')).toBe('video/mp4')
    expect(whole.headers.get('x-content-type-options')).toBe('nosniff')
    expect(whole.headers.get('accept-ranges')).toBe('bytes')
    expect(whole.headers.get('content-length')).toBe(String(bytes.length))
    expect(whole.headers.get('cache-control')).toContain('immutable')
    expect(whole.headers.get('content-security-policy')).toContain("default-src 'none'")
    expect(new Uint8Array(await whole.arrayBuffer())).toEqual(bytes)

    const part = await get(`/avatars/${key}`, { range: 'bytes=4-11' })
    expect(part.status).toBe(206)
    expect(part.headers.get('content-range')).toBe(`bytes 4-11/${bytes.length}`)
    expect(part.headers.get('content-length')).toBe('8')
    expect(part.headers.get('content-type')).toBe('video/mp4')
    expect(part.headers.get('x-content-type-options')).toBe('nosniff')
    expect(new TextDecoder().decode(await part.arrayBuffer())).toBe('ftypisom')

    const tail = await get(`/avatars/${key}`, { range: 'bytes=-10' })
    expect(tail.status).toBe(206)
    expect(tail.headers.get('content-range')).toBe(`bytes ${bytes.length - 10}-${bytes.length - 1}/${bytes.length}`)
    const open = await get(`/avatars/${key}`, { range: `bytes=${bytes.length - 3}-` })
    expect(open.status).toBe(206)
    expect((await open.arrayBuffer()).byteLength).toBe(3)

    const beyond = await get(`/avatars/${key}`, { range: `bytes=${bytes.length}-` })
    expect(beyond.status).toBe(416)
    expect(beyond.headers.get('content-range')).toBe(`bytes */${bytes.length}`)

    // No other spelling of the key reaches the bucket.
    for (const probe of [key.replace('-v.mp4', '-v.webm'), key.replace('-v.mp4', '.mp4'), key.toUpperCase(), `${key}%00.png`]) {
      expect((await get(`/avatars/${probe}`)).status, probe).toBe(404)
    }
  })

  it('the booking page and the embed play it muted, looping and inline — with no source until the script allows it', async () => {
    const key = (await videoKey(CAROL))!
    for (const path of ['/lk-carol/chat', '/lk-carol/chat?embed=1']) {
      const html = await page(path)
      const tag = /<video[^>]*>/.exec(html)![0]
      expect(tag).toContain(`data-src="/avatars/${key}"`)
      expect(tag).not.toMatch(/\ssrc=/)
      for (const attr of ['muted', 'loop', 'playsinline', 'autoplay']) expect(tag).toContain(` ${attr}`)
      expect(html).toContain('prefers-reduced-motion: reduce')
      expect(html).toContain('saveData')
      expect(html).toContain('@media (prefers-reduced-motion:reduce){.pu-look-video{display:none}}')
    }
  })

  it('a visitor sending Save-Data: on gets the page without the video', async () => {
    const key = (await videoKey(CAROL))!
    const res = await get('/lk-carol/chat', { 'save-data': 'on' })
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).not.toContain('<video')
    expect(html).not.toContain(key)
  })

  it('replacing the video deletes the old file; removing it deletes the new one', async () => {
    const carol = await as(CAROL)
    const old = (await videoKey(CAROL))!
    expect(await stored(old)).toBe(true)

    const res = await upload('/dashboard/settings/look/video', carol, 'video', webm(), 'video/webm', 'clip.webm')
    expect(res.status).toBe(200)
    const next = (await videoKey(CAROL))!
    expect(next).toMatch(/^[a-f0-9]{64}-v\.webm$/)
    expect(await stored(old)).toBe(false)
    expect((await get(`/avatars/${old}`)).status).toBe(404)
    const served = await get(`/avatars/${next}`)
    expect(served.headers.get('content-type')).toBe('video/webm')

    const removed = await postForm('/dashboard/settings/look/video/delete', carol.cookie, { csrf: carol.csrf })
    expect(await removed.text()).toContain('Background video removed.')
    expect(await videoKey(CAROL)).toBeNull()
    expect(await stored(next)).toBe(false)
    expect(await page('/lk-carol/chat')).not.toContain('<video')
  })

  it('a file two owners share stays until the last of them lets go', async () => {
    const carol = await as(CAROL)
    const alice = await as(ALICE)
    const bytes = mp4('avc3', 'mp42', 'vide', 64)
    expect((await upload('/dashboard/settings/look/video', carol, 'video', bytes, 'video/mp4')).status).toBe(200)
    expect((await upload(`/dashboard/teams/${TEAM}/look/video`, alice, 'video', bytes, 'video/mp4')).status).toBe(200)
    const key = (await videoKey(CAROL))!
    expect((await teamLook())!.booking_video_key).toBe(key)
    expect(await page('/lk-crew/crew-call')).toContain(`data-src="/avatars/${key}"`)

    await postForm('/dashboard/settings/look/video/delete', carol.cookie, { csrf: carol.csrf })
    expect(await stored(key)).toBe(true)
    expect((await get(`/avatars/${key}`)).status).toBe(200)

    await postForm(`/dashboard/teams/${TEAM}/look/video/delete`, alice.cookie, { csrf: alice.csrf })
    expect(await stored(key)).toBe(false)
    expect((await teamLook())!.booking_video_key).toBeNull()
  })

  it('uploading the same video twice keeps the one file', async () => {
    const carol = await as(CAROL)
    const bytes = mp4('avc1', 'isom', 'vide', 32)
    await upload('/dashboard/settings/look/video', carol, 'video', bytes, 'video/mp4')
    const key = (await videoKey(CAROL))!
    expect((await upload('/dashboard/settings/look/video', carol, 'video', bytes, 'video/mp4')).status).toBe(200)
    expect(await videoKey(CAROL)).toBe(key)
    expect(await stored(key)).toBe(true)
    await postForm('/dashboard/settings/look/video/delete', carol.cookie, { csrf: carol.csrf })
  })
})

describe('live preview', () => {
  it('is the real booking page, frameable by this site only, never cached', async () => {
    const carol = await as(CAROL)
    await postForm('/dashboard/settings/look/preset', carol.cookie, { csrf: carol.csrf, preset: 'sunrise' })
    const res = await get('/dashboard/settings/look/preview', { cookie: carol.cookie })
    expect(res.status).toBe(200)
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN')
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'self'")
    expect(res.headers.get('cache-control')).toBe('no-store')
    const html = await res.text()
    expect(html).toContain('--pu-green-fill:#d9480f')
    expect(html).toContain('Carol Lk')
    expect(html).toContain('pu-look-bg')
  })

  it('every other dashboard page still refuses to be framed', async () => {
    const carol = await as(CAROL)
    const res = await get('/dashboard/settings', { cookie: carol.cookie })
    expect(res.headers.get('x-frame-options')).toBe('DENY')
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
  })

  it('follows unsaved choices from the query — validated, escaped, and never stored', async () => {
    const carol = await as(CAROL)
    const before = await userLook(CAROL)
    const q = new URLSearchParams({ preset: 'sawtooth', accent: '#abcdef', font: 'syne', headline: '<script>alert(1)</script>', note: 'Draft' })
    const html = await (await get(`/dashboard/settings/look/preview?${q}`, { cookie: carol.cookie })).text()
    expect(html).toContain('--pu-green-fill:#abcdef')
    expect(html).toContain('--pu-font-display:"Syne"')
    expect(html).toContain('<p class="pu-look-headline">&lt;script&gt;alert(1)&lt;/script&gt;</p>')
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(await userLook(CAROL)).toEqual(before)

    const bad = new URLSearchParams({ preset: '"}</style><script>alert(2)</script>', accent: 'red;}', font: '<b>' })
    const safe = await (await get(`/dashboard/settings/look/preview?${bad}`, { cookie: carol.cookie })).text()
    expect(safe).not.toContain('alert(2)')
    expect(safe).not.toContain('red;}')
  })

  it('needs a session; a team’s preview needs its admin', async () => {
    expect([302, 303, 401]).toContain((await get('/dashboard/settings/look/preview')).status)
    const alice = await as(ALICE)
    const res = await get(`/dashboard/teams/${TEAM}/look/preview`, { cookie: alice.cookie })
    expect(res.status).toBe(200)
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN')
    expect(await res.text()).toContain('--pu-green-fill:#ff6a1f')
  })
})

describe('built-in media library', () => {
  const personal = '/dashboard/settings/look'
  const team = `/dashboard/teams/${TEAM}/look`

  it('uses the owner’s choice on profiles, event types, embeds and confirmations', async () => {
    const { cookie, csrf } = await as(DAVE)
    expect((await postForm(`${personal}/media`, cookie, { csrf, media: 'video-04' })).status).toBe(200)
    expect((await userLook(DAVE))!.booking_media).toBe('video-04')
    for (const path of ['/lk-dave', '/lk-dave/chat', '/lk-dave/chat?embed=1', `/lk-dave/chat/confirm?start=${NOW + 86_400_000}&tz=UTC`]) {
      const html = await page(path)
      expect(html, path).toContain('data-src="/daybound/library/video-04.mp4"')
      expect(html, path).toContain('poster="/daybound/library/video-04.webp"')
    }
    const limited = await (await get('/lk-dave', { 'Save-Data': 'on' })).text()
    expect(limited).toContain('/daybound/library/video-04.webp')
    expect(limited).not.toContain('video-04.mp4')
    const preview = await (await get(`${personal}/preview?media=photo-02`, { cookie })).text()
    expect(preview).toContain('/daybound/library/photo-02.webp')
    expect(preview).not.toContain('video-04.mp4')
    expect((await userLook(DAVE))!.booking_media).toBe('video-04')
    expect((await postForm(`${personal}/media`, cookie, { csrf, media: '' })).status).toBe(200)
    expect((await userLook(DAVE))!.booking_media).toBeNull()
  })

  it('requires CSRF, a valid id and management rights, with schema checks on both owner tables', async () => {
    const alice = await as(ALICE)
    const bob = await as(BOB)
    const route = `${team}/media`
    expect((await postForm(route, bob.cookie, { csrf: bob.csrf, media: 'photo-10' })).status).toBe(404)
    expect((await postForm(route, alice.cookie, { media: 'photo-10' })).status).toBe(403)
    expect((await postForm(route, alice.cookie, { csrf: alice.csrf, media: 'photo-10' })).status).toBe(200)
    expect((await postForm(route, alice.cookie, { csrf: alice.csrf, media: 'photo-99' })).status).toBe(400)
    expect((await postForm(route, alice.cookie, { csrf: alice.csrf })).status).toBe(400)
    expect((await teamLook())!.booking_media).toBe('photo-10')
    expect((await userLook(ALICE))!.booking_media).toBeNull()
    for (const path of ['/lk-crew', '/lk-crew/crew-call']) {
      expect(await page(path)).toContain('/daybound/library/photo-10.webp')
    }
    for (const table of ['users', 'teams']) {
      await expect(db.prepare(`UPDATE ${table} SET booking_media = ? WHERE id = ?`).bind('../photo-10', table === 'users' ? ALICE : TEAM).run()).rejects.toThrow()
    }
    expect((await postForm(route, alice.cookie, { csrf: alice.csrf, media: '' })).status).toBe(200)
    expect((await teamLook())!.booking_media).toBeNull()
  })

  it('keeps uploaded files while a library choice is active and switches back on uploads', async () => {
    const dave = await as(DAVE)
    const choose = (media: string) => postForm(`${personal}/media`, dave.cookie, { csrf: dave.csrf, media })
    await choose('photo-06')
    expect((await upload(`${personal}/image`, dave, 'image', pngBytes(), 'image/png')).status).toBe(200)
    expect((await userLook(DAVE))!.booking_media).toBeNull()
    await choose('video-01')
    expect((await upload(`${personal}/video`, dave, 'video', webm(), 'video/webm')).status).toBe(200)
    const row = (await userLook(DAVE))!
    expect(row.booking_media).toBeNull()
    await choose('photo-08')
    const covered = await page('/lk-dave/chat')
    expect(covered).toContain('/daybound/library/photo-08.webp')
    expect(covered).not.toContain(row.booking_video_key!)
    expect(await stored(row.booking_video_key!)).toBe(true)
    expect(await stored(row.booking_bg_image_key!)).toBe(true)
    await choose('')
    expect(await page('/lk-dave/chat')).toContain(row.booking_video_key!)
  })
})

describe('saving an appearance draft', () => {
  const personal = '/dashboard/settings/look/design'
  const team = `/dashboard/teams/${TEAM}/look/design`

  it('saves exactly the preview, including intentional default colours, without replacing uploads', async () => {
    const { cookie, csrf } = await as(CAROL)
    const users = () => ports.repositories({ consistency: 'bookmark' }).users
    await users().update(CAROL, {
      bookingAccent: '#112233',
      bookingBackground: '#445566',
      bookingBackgroundImageKey: `${HEX('a')}-thumb.webp`,
      bookingVideoKey: `${HEX('b')}-v.mp4`,
      bookingLogoKey: `${HEX('c')}-thumb.webp`,
    })
    const save = async (changes: Record<string, string>) => {
      const expected = previewLook((await users().byId(CAROL))!, new URLSearchParams(changes))
      const res = await postForm(personal, cookie, { csrf, ...changes })
      expect(res.status).toBe(200)
      expect(lookOf(await users().byId(CAROL))).toEqual(expected)
      return userLook(CAROL)
    }
    const first = await save({
      preset: 'sawtooth',
      media: 'video-01',
      accent: LOOK_PICKER_DEFAULTS.accent.toUpperCase(),
      background: LOOK_PICKER_DEFAULTS.background,
      font: 'sora',
      headline: '  Welcome  ',
      note: 'Line one\r\nLine two',
    })
    expect(first).toMatchObject({
      booking_preset: 'sawtooth',
      booking_media: 'video-01',
      booking_accent: LOOK_PICKER_DEFAULTS.accent,
      booking_bg_color: LOOK_PICKER_DEFAULTS.background,
      booking_font: 'sora',
      booking_headline: 'Welcome',
      booking_note: 'Line one\nLine two',
      booking_bg_image_key: `${HEX('a')}-thumb.webp`,
      booking_video_key: `${HEX('b')}-v.mp4`,
      booking_logo_key: `${HEX('c')}-thumb.webp`,
    })
    expect(await save({})).toEqual(first)
    expect(await save({ note: '' })).toEqual({ ...first, booking_note: null })
    const second = await save({ preset: 'ribbon', background: '#ffeecc' })
    expect(second).toEqual({ ...first, booking_preset: 'ribbon', booking_accent: null, booking_bg_color: '#ffeecc', booking_note: null })
    expect(await save({ preset: '', media: '', background: '', font: '' })).toEqual({
      ...second, booking_preset: null, booking_media: null, booking_bg_color: null, booking_font: null,
    })
  })

  it('rejects invalid changes atomically and requires a signed-in owner with a valid token', async () => {
    const { cookie, csrf } = await as(DAVE)
    const before = await userLook(DAVE)
    expect((await postForm(personal, null, { csrf, media: 'photo-01' })).status).toBe(302)
    expect((await postForm(personal, cookie, { csrf: 'wrong', media: 'photo-01' })).status).toBe(403)
    const invalid = { preset: '?', media: 'photo-99', accent: 'red', background: '#fff', font: 'unlisted', headline: 'X'.repeat(81), note: 'X'.repeat(281) }
    for (const [field, value] of Object.entries(invalid)) {
      const res = await postForm(personal, cookie, { csrf, preset: 'zigzag', headline: 'Draft', [field]: value })
      expect(res.status, field).toBe(400)
      expect(await userLook(DAVE), field).toEqual(before)
    }
  })

  it('only lets managers save team drafts and leaves their own appearance untouched', async () => {
    const alice = await as(ALICE)
    const bob = await as(BOB)
    const before = await userLook(ALICE)
    const draft = { preset: 'ribbon', media: 'photo-05', accent: '#33BB77', font: 'syne', note: 'Team' }
    expect((await postForm(team, bob.cookie, { csrf: bob.csrf, ...draft })).status).toBe(404)
    expect((await postForm(team, alice.cookie, { ...draft })).status).toBe(403)
    expect((await postForm(team, alice.cookie, { csrf: alice.csrf, ...draft })).status).toBe(200)
    const saved = await teamLook()
    expect(saved).toMatchObject({
      booking_preset: 'ribbon', booking_media: 'photo-05', booking_accent: '#33bb77', booking_bg_color: null, booking_font: 'syne', booking_note: 'Team',
    })
    expect((await postForm(team, alice.cookie, { csrf: alice.csrf, media: '', note: 'X'.repeat(281) })).status).toBe(400)
    expect(await teamLook()).toEqual(saved)
    expect(await userLook(ALICE)).toEqual(before)
  })
})

describe('public business cards', () => {
  it('keeps the profile preview, meeting choices, availability and embeds in sync with a saved card', async () => {
    const { cookie, csrf } = await as(DAVE)
    const result = await postForm('/dashboard/settings/profile', cookie, {
      csrf, name: 'Dana', profile_card: 'minimal', avatar_shape: 'portrait',
      profile_description: 'Research & design.\n</p><script>bad()</script>',
    })
    expect(result.status).toBe(200)
    const settings = await result.text()
    expect(settings).toContain('href="/dashboard/personalise#profile"')
    expect(settings).not.toContain('name="profile_card"')
    const editor = await (await get('/dashboard/personalise', { cookie })).text()
    expect(editor).toContain('name="profile_card" value="minimal" checked')
    expect(editor).toContain('name="avatar_shape" value="portrait" checked')
    expect(settings).toContain('data-card="minimal" data-shape="portrait"')
    const bio = '<p class="db-bio">Research &amp; design.\n&lt;/p&gt;&lt;script&gt;bad()&lt;/script&gt;</p>'
    expect(settings).toContain(bio)
    for (const path of ['/lk-dave', '/lk-dave?embed=1', '/lk-dave/chat', '/lk-dave/chat?embed=1']) {
      const html = await page(path)
      expect(html, path).toContain('data-card="minimal" data-shape="portrait"')
      expect(html, path).toContain(bio)
      expect(html, path).not.toContain('<script>bad()')
      expect(html, path).toContain('href="/daybound/card.css"')
      expect(html, path).toContain('href="/daybound/booking.css"')
      if (path.includes('/chat')) expect(html, path).toContain('<h1>Chat</h1>')
      else expect(html, path).toContain('href="/lk-dave/chat')
    }
    const preview = await get('/dashboard/settings/look/preview', { cookie })
    expect(await preview.text()).toContain(bio)
  })

  it('does not expose a representative’s personal card on a team page', async () => {
    const { cookie, csrf } = await as(ALICE)
    const result = await postForm('/dashboard/settings/profile', cookie, {
      csrf, name: 'Alice', profile_card: 'editorial', avatar_shape: 'arch', profile_description: 'Alice’s personal introduction',
    })
    expect(result.status).toBe(200)
    for (const path of ['/lk-crew', '/lk-crew/crew-call']) {
      const html = await page(path)
      expect(html, path).not.toContain('Alice’s personal introduction')
      expect(html, path).not.toContain('data-card="editorial"')
    }
  })
})
