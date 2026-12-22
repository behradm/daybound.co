/**
 * Onboarding end to end under the real Workers runtime: where a sign-in
 * lands until onboarding is finished or skipped, saving the profile and
 * brand in one go (and refusing it whole), the photo stored as it is chosen,
 * the brand read from a company website through a stubbed network, the URLs
 * that are never fetched, the live preview and the sketch of the host's
 * website.
 */

import { env } from 'cloudflare:test'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { LOOK_MEDIA } from '../../src/core/domain/look-media.js'
import { buildRouter } from '../../src/http/router.js'
import { createD1Repositories } from '../../src/adapters/d1/repositories.js'
import { createR2BlobStorage } from '../../src/adapters/storage/r2-blob.js'
import { createWebCrypto } from '../../src/adapters/crypto/webcrypto.js'
import { createSlotService } from '../../src/engine.js'
import { SESSION_ABSOLUTE_TTL_MS, SESSION_COOKIE_NAME, SESSION_TTL_MS } from '../../src/core/domain/auth-service.js'
import { tintArt } from '../../src/core/domain/art-tint.js'
import { LOOK_CORNERS_ERROR, LOOK_PICKER_DEFAULTS, LOOK_PRESET_ERROR, LOOK_SCHEME_ERROR } from '../../src/core/domain/booking-look.js'
import { PROFILE_CARDS, AVATAR_SHAPES } from '../../src/core/domain/profile-card.js'
import { LOOK_FONTS, LOOK_PRESETS, lookArtCss, lookPreset } from '../../src/core/domain/look-presets.js'
import { MEETING_TITLE_ERROR, WELCOME_DESCRIPTION, WELCOME_MEDIA, WELCOME_MEETING } from '../../src/core/domain/onboarding.js'
import { IMAGE_UPLOAD_USER_LIMIT } from '../../src/http/abuse-limits.js'
import { THUMB_KEY_PATTERN, fitKeyFor } from '../../src/core/domain/media.js'
import { createFakeEmailSender, createFakeRateLimiter, fakeConfig } from '../../src/testing/fakes.js'
import type { BlobCache, CalendarProviders, EnginePorts, HostCoordinator, QueuePort } from '../../src/ports.js'
import { redeemLink } from './redeem-link.js'
import { DEFAULT_SNIPPET_OPTIONS, embedSnippet } from '../../src/http/embed-snippets.js'

const db = env.DB
const BASE = 'https://punctual.test'
const NOW = Date.now()

// The same real 6x4 PNG as logos.test.ts — photon decodes it for real.
const PNG_6X4_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAYAAAAEAQMAAACXytwAAAAAA1BMVEUzVe4BKQB9AAAAC0lEQVQI12NggAAAAAgAAS8g3TEAAAAASUVORK5CYII='
const pngBytes = () => Uint8Array.from(atob(PNG_6X4_BASE64), (c) => c.charCodeAt(0))
// A second real PNG (booking-look.test.ts), so two uploads get two keys.
const PNG_TRANSPARENT_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAR0lEQVR4Ae3AA6AkWZbG8f937o3IzKdyS2Oubdu2bdu2bdu2bWmMnpZKr54yMyLu+Xa3anqmhztr1a/ynKg8JyrPicpz4h8BAuwAEazwnf4AAAAASUVORK5CYII='
const otherPngBytes = () => Uint8Array.from(atob(PNG_TRANSPARENT_BASE64), (c) => c.charCodeAt(0))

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
const blobCache: BlobCache = { async get() { return null }, async put() {} }
const queue: QueuePort = { async send() {}, async sendBatch() {} }
const coordinator = new Proxy({} as HostCoordinator, {
  get(_t, prop) {
    return () => {
      throw new Error(`test: coordinator.${String(prop)} is not stubbed`)
    }
  },
})
const rateLimiter = createFakeRateLimiter()
const ports: EnginePorts = {
  repositories: (scope) => createD1Repositories(db, scope),
  calendars,
  oauth: { forProvider: () => null, redirectUri: (name, purpose) => `${BASE}/auth/${name}/callback?purpose=${purpose}` },
  email: createFakeEmailSender(),
  crypto: crypto_,
  cache: { async get() { return null }, async put() {}, async delete() {} },
  blobCache,
  blobStorage: createR2BlobStorage(env.AVATARS),
  clock: { now: () => Date.now() },
  queue,
  coordinator,
  rateLimiter,
  config: fakeConfig({ baseUrl: BASE }),
}
const app = buildRouter(ports, createSlotService(ports))

const MAYA = 'usr_ob_maya'
const NOAH = 'usr_ob_noah'
const LIMITED = 'usr_ob_limited'
const SKIPPER = 'usr_ob_skipper'
const CONNECTOR = 'usr_ob_connector'
const MEETER = 'usr_ob_meeter'
const PERSONA = 'usr_ob_persona'
const LONG = 'usr_ob_long'
const PHOTO = 'usr_ob_photo'

async function as(userId: string): Promise<{ cookie: string; csrf: string }> {
  const token = crypto_.randomToken(32)
  const idHash = await crypto_.hash(token)
  await db
    .prepare('INSERT INTO sessions (id_hash,user_id,expires_at,absolute_expires_at,bookmark,created_at) VALUES (?,?,?,?,?,?)')
    .bind(idHash, userId, NOW + SESSION_TTL_MS, NOW + SESSION_ABSOLUTE_TTL_MS, null, NOW)
    .run()
  return { cookie: `${SESSION_COOKIE_NAME}=${token}`, csrf: await crypto_.hash(`csrf|${idHash}`) }
}

async function post(path: string, who: { cookie: string; csrf: string }, body: Record<string, string | File>): Promise<Response> {
  const form = new FormData()
  form.append('csrf', who.csrf)
  for (const [k, v] of Object.entries(body)) form.append(k, v)
  return app.fetch(new Request(`${BASE}${path}`, { method: 'POST', body: form, headers: { cookie: who.cookie } }))
}

const row = (id: string) =>
  db
    .prepare(
      'SELECT name, slug, job_title, company, company_url, profile_description, profile_card, avatar_shape, avatar_key, booking_accent, booking_bg_color, booking_scheme, booking_preset, booking_tint, booking_font, booking_corners, booking_logo_key, booking_media, onboarded_at FROM users WHERE id = ?',
    )
    .bind(id)
    .first<Record<string, string | number | null>>()

// Longer than onboarding takes; REST allows a 200-character name and a 5,000-character description.
const LONG_MEETING = { title: `Discovery call for founders ${'x'.repeat(122)}`, description: `What we cover:\n${'y'.repeat(2500)}` }

const profile = {
  name: 'Maya Lind',
  job_title: 'Founder',
  company: 'Lind Studio',
  company_url: 'https://lind.studio',
  profile_description: 'Brand strategy for small teams.',
  accent: '#e4572e',
  preset: 'dune',
  tint: '#e4572e',
  scheme: 'light',
  font: 'fraunces',
  corners: 'round',
  avatar_key: '',
  logo_key: '',
}

beforeAll(async () => {
  const user = 'INSERT INTO users (id,email,name,tz,slug,role,created_at) VALUES (?,?,?,?,?,?,?)'
  const claim = 'INSERT INTO slug_claims (slug,kind,owner_id,created_at) VALUES (?,?,?,?)'
  await db.batch([
    db.prepare(user).bind(MAYA, 'ob-maya@example.test', 'ob-maya', 'UTC', 'ob-maya', 'member', NOW),
    db.prepare(user).bind(NOAH, 'ob-noah@example.test', 'ob-noah', 'UTC', 'ob-noah', 'member', NOW),
    db.prepare(user).bind(LIMITED, 'ob-limited@example.test', 'ob-limited', 'UTC', 'ob-limited', 'member', NOW),
    db.prepare(user).bind(SKIPPER, 'ob-skipper@example.test', 'ob-skipper', 'UTC', 'ob-skipper', 'member', NOW),
    db.prepare(user).bind(CONNECTOR, 'ob-connector@example.test', 'ob-connector', 'UTC', 'ob-connector', 'member', NOW),
    db.prepare(user).bind(MEETER, 'ob-meeter@example.test', 'ob-meeter', 'UTC', 'ob-meeter', 'member', NOW),
    db.prepare(user).bind(PERSONA, 'ob-persona@example.test', 'ob-persona', 'UTC', 'ob-persona', 'member', NOW),
    db.prepare(user).bind(LONG, 'ob-long@example.test', 'ob-long', 'UTC', 'ob-long', 'member', NOW),
    db.prepare(user).bind(PHOTO, 'ob-photo@example.test', 'ob-photo', 'UTC', 'ob-photo', 'member', NOW),
    db.prepare(claim).bind('ob-maya', 'user', MAYA, NOW),
    db.prepare(claim).bind('ob-noah', 'user', NOAH, NOW),
    db.prepare(claim).bind('ob-limited', 'user', LIMITED, NOW),
    db.prepare(claim).bind('ob-skipper', 'user', SKIPPER, NOW),
    db.prepare(claim).bind('ob-connector', 'user', CONNECTOR, NOW),
    db.prepare(claim).bind('ob-meeter', 'user', MEETER, NOW),
    db.prepare(claim).bind('ob-persona', 'user', PERSONA, NOW),
    db.prepare(claim).bind('ob-long', 'user', LONG, NOW),
    db.prepare(claim).bind('ob-photo', 'user', PHOTO, NOW),
    db.prepare("UPDATE users SET booking_preset = 'ribbon', booking_bg_color = '#fcebe6' WHERE id = ?").bind(MAYA),
    db
      .prepare('INSERT INTO event_types (id,owner_user_id,owner_team_id,scheduling_type,slug,title,duration_minutes,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .bind('et_ob_maya', MAYA, null, 'personal', 'intro', 'Intro', 30, NOW),
    db
      .prepare('INSERT INTO event_types (id,owner_user_id,owner_team_id,scheduling_type,slug,title,description,duration_minutes,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .bind('et_ob_long', LONG, null, 'personal', 'discovery', LONG_MEETING.title, LONG_MEETING.description, 30, NOW),
  ])
})

afterEach(() => {
  vi.unstubAllGlobals()
})

async function seedLink(email: string): Promise<string> {
  const token = crypto_.randomToken(32)
  await createD1Repositories(db, { consistency: 'bookmark' }).sessions.createMagicLink({
    tokenHash: await crypto_.hash(token),
    email,
    expiresAt: Date.now() + 60_000,
    createdAt: Date.now(),
  })
  return token
}

describe('where a sign-in lands', () => {
  it('is onboarding, for new and existing accounts alike, until it is finished or skipped', async () => {
    const first = await redeemLink(app, BASE, await seedLink('ob-new@example.test'))
    expect(first.status).toBe(302)
    expect(first.headers.get('location')).toBe('/dashboard/welcome')
    const again = await redeemLink(app, BASE, await seedLink('ob-new@example.test'))
    expect(again.headers.get('location')).toBe('/dashboard/welcome')
    const existing = await redeemLink(app, BASE, await seedLink('ob-skipper@example.test'))
    expect(existing.headers.get('location')).toBe('/dashboard/welcome')
  })

  it('is the dashboard once onboarding was skipped, which saves nothing else', async () => {
    const who = await as(SKIPPER)
    const skipped = await post('/dashboard/welcome/skip', who, {})
    expect(skipped.status).toBe(303)
    expect(skipped.headers.get('location')).toBe('/dashboard')
    const after = await row(SKIPPER)
    expect(after?.['onboarded_at']).toEqual(expect.any(Number))
    expect(after).toMatchObject({ name: 'ob-skipper', company: null, profile_description: null, booking_scheme: null })
    const res = await redeemLink(app, BASE, await seedLink('ob-skipper@example.test'))
    expect(res.headers.get('location')).toBe('/dashboard')
  })

  it('skipping checks the CSRF token', async () => {
    const who = await as(NOAH)
    expect((await post('/dashboard/welcome/skip', { ...who, csrf: 'wrong' }, {})).status).toBe(403)
    expect((await row(NOAH))?.['onboarded_at']).toBeNull()
  })
})

describe('the onboarding page', () => {
  it('needs a session', async () => {
    const res = await app.fetch(new Request(`${BASE}/dashboard/welcome`))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/login')
  })

  it('offers just two photos and two video posters before the full editor', async () => {
    const who = await as(NOAH)
    const html = await (await app.fetch(new Request(`${BASE}/dashboard/welcome`, { headers: { cookie: who.cookie } }))).text()
    const step = html.split('id="ob-h-2"')[1]!.split('id="ob-h-3"')[0]!
    expect(step.match(/data-starter="photo-/g)).toHaveLength(2)
    expect(step.match(/data-starter="video-/g)).toHaveLength(2)
    for (const id of WELCOME_MEDIA) expect(step).toContain(`data-starter="${id}"`)
    expect(step).not.toContain('.mp4')
    expect(html).not.toContain('name="profile_card"')
    expect(html).not.toContain('name="slug"')
  })

  it('asks for a photo, a name, a few words, a website, a calendar and a place on the website, carries the brand in hidden fields, and shows the preview', async () => {
    const who = await as(NOAH)
    const res = await app.fetch(new Request(`${BASE}/dashboard/welcome`, { headers: { cookie: who.cookie } }))
    expect(res.status).toBe(200)
    const html = await res.text()
    for (const name of ['name', 'job_title', 'avatar', 'company_url', 'profile_description']) expect(html).toContain(`name="${name}"`)
    for (const name of ['company', 'logo_key', 'accent', 'tint', 'preset', 'scheme', 'font', 'corners']) expect(html).toContain(`<input type="hidden" name="${name}"`)
    for (const how of ['badge', 'button', 'inline', 'link']) expect(html).toContain(`<input type="radio" name="how" value="${how}"`)
    // No calendar provider is configured here, so the buttons are there but off.
    expect(html).toContain('name="connect" value="google" disabled')
    expect(html).toContain('name="connect" value="microsoft" disabled')
    expect(html).toContain('aren’t set up on this server yet')
    // The description is ready to keep as it is.
    expect(html).toContain(`>${WELCOME_DESCRIPTION.replace('’', '’')}</textarea>`)
    expect(html).toContain('src="/dashboard/welcome/preview?view=desktop"')
    expect(html.match(/formaction="\/dashboard\/welcome\/skip"/g)).toHaveLength(1)
    expect(html).not.toContain('Skip for now')
    expect(html).toContain('name="how" value="link" checked')
    expect(html).toContain('href="/dashboard/welcome/backdrops.css?tint="')
    // The website view belongs to the last step; the script shows it there.
    expect(html).toContain('data-view="site" aria-pressed="false" hidden')
    // A host with no meeting yet is shown the one onboarding will make, editable in the preview.
    expect(html).toContain(`<input type="hidden" name="meeting_title" value="${WELCOME_MEETING.title}"`)
    expect(html).toContain('<template data-editor="meeting">')
  })

  it('lists the steps as rows to open in any order, and offers ready-made looks beside the website', async () => {
    const who = await as(NOAH)
    const html = await (await app.fetch(new Request(`${BASE}/dashboard/welcome`, { headers: { cookie: who.cookie } }))).text()
    for (const n of [1, 2, 3, 4, 5]) expect(html).toContain(`<button type="button" id="ob-h-${n}" aria-expanded="true" aria-controls="ob-s-${n}">`)
    for (const title of ['Make it yours', 'Connect your calendar', 'Share your booking page']) expect(html).toContain(`>${title}</button></h2>`)
    expect(html).toContain('<span>Drop it here</span>')
    // The step's title names the website field, which has no label of its own.
    expect(html).toContain('<input id="ob-url" name="company_url" aria-label="Your website"')
    expect(html).not.toContain('<label for="ob-url">')
    const looks = html.slice(html.indexOf('data-looks>'), html.indexOf('</div>', html.indexOf('data-looks>')))
    for (const look of ['sweep', 'bloom', 'midnight']) expect(looks).toContain(`data-backdrop="${look}"`)
    expect(html).not.toContain('data-av=')
    expect(html).not.toContain('ob-progress')
    expect(html).not.toContain('class="ob-back"')
  })

  it('shows the contract example between branding and calendar, with setup left to the host', async () => {
    const { cookie } = await as(MAYA)
    const page = async (path: string) => (await app.fetch(new Request(BASE + path, { headers: { cookie } }))).text()
    const html = await page('/dashboard/welcome')
    const step = html.slice(html.indexOf('>Make it yours'), html.indexOf('>Connect your calendar'))
    expect(step).toContain('Send a contract <span class="ob-optional">Optional</span>')
    expect(step).toContain('data-example-meeting>Intro</b>')
    expect(step).toContain('NDA by email')
    expect(step).toContain('sign in their browser')
    expect(step).toContain('ask for a file')
    expect(step).not.toContain('name="sendContract"')
    expect(await page('/dashboard/welcome/done?how=link')).toContain('/dashboard/event-types/et_ob_maya#contract')
  })

  it('says calendars aren’t set up only when no provider is', async () => {
    const who = await as(NOAH)
    const available = vi.spyOn(calendars, 'available').mockReturnValue(['google'])
    try {
      const html = await (await app.fetch(new Request(`${BASE}/dashboard/welcome`, { headers: { cookie: who.cookie } }))).text()
      expect(html).toContain('name="connect" value="google">')
      expect(html).toContain('name="connect" value="microsoft" disabled')
      expect(html).not.toContain('aren’t set up on this server yet')
    } finally {
      available.mockRestore()
    }
  })

  it('shows a host who has a meeting their own', async () => {
    const who = await as(MAYA)
    const html = await (await app.fetch(new Request(`${BASE}/dashboard/welcome`, { headers: { cookie: who.cookie } }))).text()
    expect(html).toContain('<input type="hidden" name="meeting_title" value="Intro"')
  })
})

describe('saving', () => {
  it('keeps the profile and brand, marks the account onboarded, shows the code for the chosen place, and the booking page wears it all', async () => {
    const who = await as(MAYA)
    const res = await post('/dashboard/welcome', who, { ...profile, how: 'inline' })
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/dashboard/welcome/done?how=inline')
    const saved = await row(MAYA)
    expect(saved).toMatchObject({
      name: 'Maya Lind',
      job_title: 'Founder',
      company: 'Lind Studio',
      company_url: 'https://lind.studio',
      profile_description: 'Brand strategy for small teams.',
      booking_accent: '#e4572e',
      // The page colour would hide the background, so it goes.
      booking_bg_color: null,
      booking_scheme: 'light',
      booking_preset: 'dune',
      booking_tint: '#e4572e',
      booking_font: 'fraunces',
      booking_corners: 'round',
      booking_logo_key: null,
    })
    expect(saved?.['onboarded_at']).toEqual(expect.any(Number))
    const page = await (await app.fetch(new Request(`${BASE}/ob-maya/intro`))).text()
    const dune = lookPreset('dune')!
    // The ready-made look's artwork, drawn in the brand colour.
    expect(page).toContain(lookArtCss({ ...dune, art: tintArt(dune.art, '#e4572e') }, '.pu-look-bg'))
    expect(page).not.toContain(lookArtCss(dune, '.pu-look-bg'))
    expect(page).toContain('Maya Lind')
  })

  it('refuses the whole save when one field is wrong, and keeps what was typed', async () => {
    const who = await as(NOAH)
    const res = await post('/dashboard/welcome', who, { ...profile, name: '  ', company: 'Typed Co', corners: 'blobby', scheme: 'sepia' })
    expect(res.status).toBe(400)
    const html = await res.text()
    expect(html).toContain('Name is required')
    expect(html).toContain(LOOK_CORNERS_ERROR)
    expect(html).toContain(LOOK_SCHEME_ERROR)
    expect(html).toContain('value="Typed Co"')
    expect(await row(NOAH)).toMatchObject({ name: 'ob-noah', company: null, booking_corners: null, booking_accent: null, onboarded_at: null })
  })

  it('refuses a ready-made look it does not know', async () => {
    const who = await as(NOAH)
    const res = await post('/dashboard/welcome', who, { ...profile, preset: 'not-a-look' })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain(LOOK_PRESET_ERROR)
    expect((await row(NOAH))?.['booking_preset']).toBeNull()
  })

  it('saves what was entered before connecting a calendar, and keeps the account in onboarding', async () => {
    const who = await as(CONNECTOR)
    const res = await post('/dashboard/welcome', who, { ...profile, name: 'Cal Connor', connect: 'google' })
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/auth/google/start?purpose=calendar&then=welcome')
    expect(await row(CONNECTOR)).toMatchObject({ name: 'Cal Connor', booking_preset: 'dune', onboarded_at: null })
  })

  const meetings = async (owner: string) =>
    (await db.prepare('SELECT id, slug, title, description, active FROM event_types WHERE owner_user_id = ?').bind(owner).all()).results

  it('makes the meeting it showed for a host with none, so the booking link works from the start', async () => {
    const who = await as(MEETER)
    const meeting = { meeting_title: 'Strategy call', meeting_description: 'Thirty minutes on where your brand goes next.' }
    expect((await post('/dashboard/welcome', who, { ...profile, ...meeting })).status).toBe(303)
    expect(await meetings(MEETER)).toEqual([expect.objectContaining({ slug: 'strategy-call', title: 'Strategy call', description: meeting.meeting_description, active: 1 })])
    const page = await app.fetch(new Request(`${BASE}/ob-meeter/strategy-call`))
    expect(page.status).toBe(200)
    expect(await page.text()).toContain(meeting.meeting_description)
    // Going through again changes that meeting rather than adding one.
    await post('/dashboard/welcome', who, { ...profile, ...meeting, meeting_description: 'Half an hour.' })
    expect(await meetings(MEETER)).toEqual([expect.objectContaining({ slug: 'strategy-call', description: 'Half an hour.' })])
  })

  it('renames and describes the meeting a host already has', async () => {
    const who = await as(MAYA)
    await post('/dashboard/welcome', who, { ...profile, meeting_title: 'First chat', meeting_description: 'Say hello.' })
    expect(await meetings(MAYA)).toEqual([expect.objectContaining({ id: 'et_ob_maya', slug: 'intro', title: 'First chat', description: 'Say hello.' })])
  })

  it('refuses a meeting without a name', async () => {
    const who = await as(NOAH)
    const res = await post('/dashboard/welcome', who, { ...profile, meeting_title: '  ', meeting_description: '' })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain(MEETING_TITLE_ERROR)
    expect(await meetings(NOAH)).toEqual([])
  })

  it('does not save the picker’s untouched default colour as an override', async () => {
    const who = await as(NOAH)
    const res = await post('/dashboard/welcome', who, { ...profile, name: 'Noah', accent: LOOK_PICKER_DEFAULTS.accent, preset: '', tint: '', scheme: '', font: '', corners: '' })
    expect(res.status).toBe(303)
    expect(await row(NOAH)).toMatchObject({ name: 'Noah', booking_accent: null, booking_preset: null, booking_tint: null, booking_scheme: null, booking_font: null, booking_corners: null })
  })

  it('only points the account at images that are stored', async () => {
    const who = await as(NOAH)
    const res = await post('/dashboard/welcome', who, { ...profile, avatar_key: `${'a'.repeat(64)}-thumb.webp`, logo_key: 'not-a-key' })
    expect(res.status).toBe(400)
    const html = await res.text()
    expect(html).toContain('Upload the photo again.')
    expect(html).toContain('Upload the logo again.')
  })

  it('stores a photo as it is chosen, and the save points the account at it', async () => {
    const who = await as(NOAH)
    const photo = (await (
      await post('/dashboard/welcome/image', who, { file: new File([pngBytes()], 'p.png', { type: 'image/png' }) })
    ).json()) as { ok: boolean; key: string; url: string }
    expect(photo.ok).toBe(true)
    expect(photo.key).toMatch(THUMB_KEY_PATTERN)
    expect(photo.url).toBe(`/avatars/${encodeURIComponent(photo.key)}`)
    // Stored, not yet the account's.
    expect((await row(NOAH))?.['avatar_key']).toBeNull()

    const res = await post('/dashboard/welcome', who, { ...profile, name: 'Noah', avatar_key: photo.key })
    expect(res.status).toBe(303)
    expect((await row(NOAH))?.['avatar_key']).toBe(photo.key)
  })

  it('stores a logo with its uncropped rendering, for the editor in the preview', async () => {
    const who = await as(NOAH)
    const logo = (await (
      await post('/dashboard/welcome/image', who, { kind: 'logo', file: new File([pngBytes()], 'l.png', { type: 'image/png' }) })
    ).json()) as { ok: boolean; key: string; url: string }
    expect(logo.ok).toBe(true)
    expect(logo.url).toBe(`/avatars/${encodeURIComponent(fitKeyFor(logo.key))}`)
    expect(await env.AVATARS.head(fitKeyFor(logo.key))).not.toBeNull()
  })

  it('stores only so many pictures an hour per account', async () => {
    const who = await as(LIMITED)
    const check = vi.spyOn(rateLimiter, 'check').mockResolvedValueOnce({ allowed: false, remaining: 0, resetAt: 0 })
    try {
      const res = await post('/dashboard/welcome/image', who, { file: new File([otherPngBytes()], 'p.png', { type: 'image/png' }) })
      expect(res.status).toBe(429)
      expect(await res.json()).toEqual({ ok: false, message: expect.stringContaining('Try again in an hour') })
      expect(check).toHaveBeenCalledWith('onboarding:image:user', LIMITED, IMAGE_UPLOAD_USER_LIMIT.limit, IMAGE_UPLOAD_USER_LIMIT.windowSeconds)
    } finally {
      check.mockRestore()
    }
  })

  it('deletes the photo or logo a save replaces, once nothing else uses it', async () => {
    const who = await as(PHOTO)
    const upload = async (bytes: Uint8Array) =>
      ((await (await post('/dashboard/welcome/image', who, { file: new File([bytes], 'p.png', { type: 'image/png' }) })).json()) as { key: string }).key
    const kept = async (key: string) => (await env.AVATARS.head(key)) !== null
    const first = await upload(otherPngBytes())
    expect((await post('/dashboard/welcome', who, { ...profile, avatar_key: first, logo_key: first })).status).toBe(303)
    const second = await upload(pngBytes())
    expect((await post('/dashboard/welcome', who, { ...profile, avatar_key: second, logo_key: first })).status).toBe(303)
    // Still the logo.
    expect(await kept(first)).toBe(true)
    expect((await post('/dashboard/personalise', who, { ...profile, avatar_key: second, logo_key: '' })).status).toBe(303)
    expect(await row(PHOTO)).toMatchObject({ avatar_key: second, booking_logo_key: null })
    expect(await kept(first)).toBe(false)
    expect(await kept(fitKeyFor(first))).toBe(false)
    expect(await kept(second)).toBe(true)
  })

  it('refuses an image that is not one', async () => {
    const who = await as(NOAH)
    const res = await post('/dashboard/welcome/image', who, { file: new File([new Uint8Array([1, 2, 3])], 'x.png', { type: 'image/png' }) })
    expect(res.status).toBe(400)
    expect(((await res.json()) as { ok: boolean }).ok).toBe(false)
  })

  it('checks the CSRF token', async () => {
    const who = await as(NOAH)
    const res = await post('/dashboard/welcome', { ...who, csrf: 'wrong' }, profile)
    expect(res.status).toBe(403)
  })
})

describe('reading the brand from a website', () => {
  const site = (pages: Record<string, () => Response>) => {
    const requested: string[] = []
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      requested.push(url)
      const page = pages[url]
      return page ? page() : new Response('missing', { status: 404 })
    })
    return requested
  }
  const html = (body: string) => () => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } })

  it('follows redirects and returns the name, headline, colour, background, style, closest font, corners and a stored logo', async () => {
    const requested = site({
      'https://lind.studio/': () => new Response(null, { status: 301, headers: { location: 'https://www.lind.studio/' } }),
      'https://www.lind.studio/': html(
        '<title>Lind Studio — Brand strategy for small teams</title><meta name="theme-color" content="#E4572E">' +
          '<link rel="stylesheet" href="/site.css"><link rel="apple-touch-icon" href="/touch.png">',
      ),
      'https://www.lind.studio/site.css': () =>
        new Response('h1{font-family:"Playfair Display",serif}.btn{border-radius:999px}', { headers: { 'content-type': 'text/css' } }),
      'https://www.lind.studio/touch.png': () => new Response(pngBytes(), { headers: { 'content-type': 'image/png' } }),
    })
    const who = await as(NOAH)
    const res = await post('/dashboard/welcome/brand', who, { url: 'lind.studio' })
    expect(res.status).toBe(200)
    const brand = (await res.json()) as Record<string, unknown>
    expect(brand).toMatchObject({
      ok: true,
      site: 'lind.studio',
      name: 'Lind Studio',
      headline: 'Brand strategy for small teams',
      accent: '#e4572e',
      // A light site: a calm background drawn in the brand colour.
      preset: 'sweep',
      tint: '#e4572e',
      scheme: 'light',
      siteBackground: '#ffffff',
      font: 'instrument',
      corners: 'round',
    })
    expect(brand['logoKey']).toMatch(THUMB_KEY_PATTERN)
    expect(await env.AVATARS.head(fitKeyFor(String(brand['logoKey'])))).not.toBeNull()
    expect(requested).toEqual([
      'https://lind.studio/',
      'https://www.lind.studio/',
      'https://www.lind.studio/site.css',
      'https://www.lind.studio/touch.png',
    ])
  })

  it('never requests a private address, typed or redirected to', async () => {
    const requested = site({
      'https://lind.studio/': () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:8787/admin' } }),
    })
    const who = await as(NOAH)
    for (const url of ['http://localhost:8787', 'https://10.0.0.1/', 'lind.studio']) {
      const brand = (await (await post('/dashboard/welcome/brand', who, { url })).json()) as { ok: boolean }
      expect(brand.ok).toBe(false)
    }
    expect(requested).toEqual(['https://lind.studio/'])
  })

  it('is rate limited per account', async () => {
    rateLimiter.deny('onboarding:brand:user')
    const requested = site({})
    const who = await as(LIMITED)
    const res = await post('/dashboard/welcome/brand', who, { url: 'lind.studio' })
    expect(res.status).toBe(429)
    expect(requested).toEqual([])
  })
})

describe('the preview', () => {
  // An account with nothing saved, so only the draft shows.
  const preview = async (query: Record<string, string>, path = '/dashboard/welcome/preview') => {
    const who = await as(LIMITED)
    return app.fetch(new Request(`${BASE}${path}?${new URLSearchParams(query)}`, { headers: { cookie: who.cookie } }))
  }

  it('shows the draft profile and look, framed by this site only, and ignores values it would not save', async () => {
    const res = await preview({ name: 'Noah Draft', company: 'Draft Co', about: 'Talk to me about gardens.', accent: '#2f6fed', corners: 'sharp', scheme: 'dark', font: 'not-a-font' })
    expect(res.status).toBe(200)
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN')
    const html = await res.text()
    expect(html).toContain('Noah Draft')
    expect(html).toContain('Draft Co')
    expect(html).toContain('Talk to me about gardens.')
    expect(html).toContain('data-theme="dark"')
    expect(html).toContain('--pu-radius:3px;--pu-radius-lg:4px')
    expect(html).not.toContain('not-a-font')
    // Nothing was saved.
    expect((await row(LIMITED))?.['booking_corners']).toBeNull()
  })

  it('shows the meeting as named and described in the draft, and a sample name when the name is blank', async () => {
    const html = await (await preview({ meeting_title: 'Portfolio review', meeting_description: 'Bring two projects.' })).text()
    expect(html).toContain('<h1>Portfolio review</h1>')
    expect(html).toContain('Bring two projects.')
    expect(await (await preview({ meeting_title: ' ', meeting_description: '' })).text()).toContain(`<h1>${WELCOME_MEETING.title}</h1>`)
  })

  it('lets the panel show through on the computer view only, and only when the page has no background of its own', async () => {
    const through = 'html,body{background:transparent}'
    expect(await (await preview({ view: 'desktop', preset: '' })).text()).toContain(through)
    expect(await (await preview({ view: 'mobile' })).text()).not.toContain(through)
    expect(await (await preview({ view: 'desktop', preset: 'sweep', tint: '#2f6fed' })).text()).not.toContain(through)
  })

  it('sketches the website with the booking button, escaping what came from the site', async () => {
    const res = await preview(
      { company: 'Lind Studio', headline: '<img src=x onerror=alert(1)> Brand strategy', page: '#08090a', scheme: 'dark', accent: '#e4572e' },
      '/dashboard/welcome/site',
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN')
    const html = await res.text()
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; Brand strategy')
    expect(html).not.toContain('<img src=x')
    expect(html).toContain('Lind Studio')
    expect(html).toContain('background:#08090a')
    expect(html).toContain('class="floating"')
    expect(html).toMatch(/<iframe src="\/dashboard\/welcome\/preview\?[^"]*view=popup/)
  })

  it('sketches the booking page as a button in the page, or in the page itself', async () => {
    const button = await (await preview({ how: 'button' }, '/dashboard/welcome/site')).text()
    // A pointer opens it on a loop, to show what a guest does.
    expect(button).toContain('<label class="book" for="open">Book a meeting<i class="cursor" aria-hidden="true">')
    expect(button).not.toContain('class="floating"')
    const inline = await (await preview({ how: 'inline' }, '/dashboard/welcome/site')).text()
    expect(inline).toMatch(/<div class="embed"><iframe src="\/dashboard\/welcome\/preview\?[^"]*view=popup/)
    expect(inline).not.toContain('class="floating"')
    expect(inline).not.toContain('class="cursor"')
  })

  it('draws the background choices in one colour', async () => {
    const res = await preview({ tint: '#e4572e' }, '/dashboard/welcome/backdrops.css')
    expect(res.headers.get('content-type')).toContain('text/css')
    const css = await res.text()
    const sweep = lookPreset('sweep')!
    expect(css).toContain(lookArtCss({ ...sweep, art: tintArt(sweep.art, '#e4572e') }, '.ob-bd-sweep'))
    expect(css).not.toContain('.ob-bd-sawtooth')
    const full = await (await preview({ personalise: '1' }, '/dashboard/welcome/backdrops.css')).text()
    for (const look of LOOK_PRESETS) expect(full).toContain(lookArtCss(look, '.ob-bd-' + look.id))
  })

  it('sketches only a valid page colour', async () => {
    const html = await (await preview({ page: 'red;}body{display:none', scheme: 'light' }, '/dashboard/welcome/site')).text()
    expect(html).toContain('background:#ffffff')
    expect(html).not.toContain('}body{display:none')
  })
})

describe('the last page', () => {
  const attr = (name: string, value: string) => `<span class="ob-c-attr">data-${name}</span>=<span class="ob-c-str">"${value}"</span>`
  const done = async (how: string) => {
    const who = await as(MAYA)
    return (await app.fetch(new Request(`${BASE}/dashboard/welcome/done?how=${how}`, { headers: { cookie: who.cookie } }))).text()
  }

  it('gives the booking link and the code for the chosen place, in the brand colour, and where to go next', async () => {
    const html = await done('inline')
    expect(html).toContain('punctual.test/<b>ob-maya</b>')
    expect(html).toContain(`data-copy-text="${BASE}/ob-maya"`)
    // Text to copy, not fields to fill.
    expect(html).not.toMatch(/<input|<textarea/)
    expect(html).toContain(attr('style', 'inline'))
    expect(html).toContain('<h1 tabindex="-1">You’re all set, here’s your booking link</h1>\n      <div class="ob-out">\n        <div class="ob-link">')
    expect(html).not.toContain('Add a custom HTML block')
    expect(html).not.toContain('Your booking link</p>')
    expect(await done('badge')).toContain(attr('color', '#e4572e'))
    expect(html).toContain('<a class="primary" href="/dashboard">Go to dashboard</a>')
    expect(html).toContain('<a class="ob-secondary" href="/dashboard/personalise#look">Continue personalising</a>')
  })

  it('a plain link needs no code, and an unknown choice is the floating button', async () => {
    expect(await done('link')).not.toContain('id="ob-code"')
    expect(await done('launcher')).toContain(attr('style', 'badge'))
  })

  it('shows the code an attribute to a line, still the same tag to copy', async () => {
    const shown = /<pre id="ob-code">([\s\S]*?)<\/pre>/.exec(await done('button'))![1]!
    const copied = shown.replace(/<[^>]+>/g, '').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&')
    expect(copied).toContain('\n  data-style="button"')
    const code = embedSnippet(BASE, '/ob-maya', { ...DEFAULT_SNIPPET_OPTIONS, style: 'button', color: '#e4572e' })
    expect(copied.replace(/\s+/g, ' ')).toBe(code.replace(/\s+/g, ' '))
  })
})

describe('personalising', () => {
  const page = async (who: { cookie: string }, query = '') =>
    app.fetch(new Request(`${BASE}/dashboard/personalise${query}`, { headers: { cookie: who.cookie } }))
  const meetings = async (owner: string) =>
    (await db.prepare('SELECT title, description FROM event_types WHERE owner_user_id = ?').bind(owner).all()).results
  const { scheme: _scheme, ...look } = profile

  it('needs a session', async () => {
    const res = await app.fetch(new Request(`${BASE}/dashboard/personalise`))
    expect(res.status).toBe(302)
  })

  it('keeps the active link, its warning, card choices and live preview together', async () => {
    const html = await (await page(await as(PERSONA))).text()
    expect(html).toContain('id="booking-link"')
    expect(html).toContain('name="original_slug" value="ob-persona"')
    expect(html).toContain('name="slug" required')
    expect(html).toContain(`href="${BASE}/ob-persona" target="_blank" rel="noopener"`)
    expect(html).toContain('aria-label="Copy booking link"')
    expect(html).toContain('class="pz-warning" role="note"')
    expect(html).toContain('QR codes for <b>/ob-persona</b>. There’s no redirect.')
    for (const card of PROFILE_CARDS) expect(html).toContain(`name="profile_card" value="${card}"`)
    for (const shape of AVATAR_SHAPES) expect(html).toContain(`name="avatar_shape" value="${shape}"`)
    for (const font of LOOK_FONTS) expect(html).toContain(`name="font" value="${font.id}"`)
    expect(html).toContain('data-remove-photo')
    expect(html).not.toContain('/dashboard/event-types/new')
  })

  it('lists every part of the page with its controls, beside the preview, and is linked from the dock', async () => {
    const who = await as(PERSONA)
    const html = await (await page(who)).text()
    for (const part of ['background', 'colour', 'type', 'logo', 'photo', 'name', 'org', 'bio']) expect(html).toContain(`data-part="${part}"`)
    expect(html).toContain('name="company_url"')
    // Both ways into the chooser should expose the same library.
    for (const item of [...LOOK_PRESETS, ...LOOK_MEDIA]) {
      expect(html).toContain(`name="preset" value="${item.id}"`)
      expect(html).toContain(`data-backdrop="${item.id}"`)
    }
    expect(html).toContain('role="tooltip"')
    expect(html).toContain('<script type="module" src="/daybound/personalise.js"></script>')
    // Clicking the preview edits in place, with onboarding's boxes; the way back reads like the editors'.
    expect(html).toContain('<div class="ob-pop" role="dialog" aria-label="Edit" hidden></div>')
    for (const kind of ['name', 'org', 'bio', 'logo', 'background', 'colour', 'type']) expect(html).toContain(`<template data-editor="${kind}">`)
    expect(html).toMatch(/<a class="pz-back" href="\/dashboard"><svg[^>]*>[^]*?<\/svg> Dashboard<\/a>/)
    expect(html).toContain('src="/dashboard/welcome/preview?view=desktop&amp;personalise=1"')
    // No meeting yet: nothing here would make one.
    expect(html).not.toContain('data-part="meeting"')
    expect(html).not.toContain('data-editor="meeting"')
    expect(html).not.toContain('Create your first event type')
    // The panel can step aside to show the page whole, and the photo offers the same avatars as onboarding.
    expect(html).toContain('data-panel-hide aria-controls="pz-panel"')
    expect(html).toContain('data-panel-show aria-controls="pz-panel"')
    expect(html).toContain('data-av="prism" aria-pressed="false"')
    expect(html).toContain('<div class="pu-swatches" role="group" aria-label="Brand colours" data-swatches>')
    expect(html).toContain('aria-label="Custom colour"></div>')
    const dashboard = await (await app.fetch(new Request(`${BASE}/dashboard/availability`, { headers: { cookie: who.cookie } }))).text()
    expect(dashboard).toContain('<a class="db-dock-link" href="/dashboard/personalise">')
  })

  it('saves the profile and look, leaves onboarding as it was, and comes back with a note', async () => {
    const who = await as(PERSONA)
    const res = await post('/dashboard/personalise', who, { ...look, meeting_title: 'Never made', meeting_description: '' })
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/dashboard/personalise?saved=1')
    expect(await row(PERSONA)).toMatchObject({
      name: 'Maya Lind',
      company_url: 'https://lind.studio',
      booking_preset: 'dune',
      booking_tint: '#e4572e',
      booking_corners: 'round',
      booking_scheme: null,
      onboarded_at: null,
    })
    expect(await meetings(PERSONA)).toEqual([])
    const saved = await (await page(who, '?saved=1')).text()
    expect(saved).toContain('Saved. Guests see the new look now</p>')
    expect(await (await page(who)).text()).not.toContain('db-snack')
  })

  it('saves from the same bar as the other editors, down until something changes', async () => {
    const html = await (await page(await as(PERSONA))).text()
    expect(html).toContain('<link rel="stylesheet" href="/daybound/save-bar.css">')
    expect(html).toContain('<div class="db-savebar" data-save-bar="pz">')
    expect(html).toContain('<a href="/dashboard/personalise">Cancel</a>')
    expect(html).toContain('<button class="pu-btn" type="submit" form="pz">Save changes<span data-save-count')
    expect(html).not.toContain('pz-save')
  })

  it('saves and follows only the known destinations from the leave dialog', async () => {
    const who = await as(PERSONA)
    const html = await (await page(who)).text()
    expect(html).toContain('<button type="submit" class="primary" form="pz" name="then" value="dashboard">')
    expect(html).toContain('href="/dashboard/settings#background-media"')
    for (const [then, destination] of [
      ['dashboard', '/dashboard'],
      ['uploads', '/dashboard/settings#background-media'],
      ['meeting', '/dashboard/personalise?saved=1'],
      ['https://elsewhere.test/', '/dashboard/personalise?saved=1'],
    ] as const) {
      const res = await post('/dashboard/personalise', who, { ...look, then })
      expect(res.status).toBe(303)
      expect(res.headers.get('location')).toBe(destination)
    }
  })

  it('leaves a choice it was not sent as it was', async () => {
    const who = await as(PERSONA)
    const { preset: _preset, corners: _corners, tint: _tint, ...rest } = look
    expect((await post('/dashboard/personalise', who, rest)).status).toBe(303)
    expect(await row(PERSONA)).toMatchObject({ booking_preset: 'dune', booking_corners: 'round' })
  })

  it('renames and describes the meeting the host has', async () => {
    const who = await as(PERSONA)
    await db
      .prepare('INSERT INTO event_types (id,owner_user_id,owner_team_id,scheduling_type,slug,title,duration_minutes,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .bind('et_ob_persona', PERSONA, null, 'personal', 'call', 'Call', 30, NOW)
      .run()
    const html = await (await page(who)).text()
    expect(html).toContain('data-part="meeting"')
    expect(html).toContain('data-editor="meeting"')
    expect(html).toContain('name="meeting_title:et_ob_persona"')
    expect(html).toContain('name="meeting_description:et_ob_persona"')
    expect(html).not.toContain('data-meeting-picker')
    expect(html).not.toContain('/dashboard/event-types/new')
    // A page opened before the picker shipped can still save a single meeting.
    await post('/dashboard/personalise', who, { ...look, meeting_title: 'Discovery call', meeting_description: 'Half an hour.' })
    expect(await meetings(PERSONA)).toEqual([{ title: 'Discovery call', description: 'Half an hour.' }])
  })

  it('refuses the whole save when one field is wrong, and keeps what was typed', async () => {
    const who = await as(PERSONA)
    const res = await post('/dashboard/personalise', who, { ...look, name: ' ', company: 'Typed Co', corners: 'blobby' })
    expect(res.status).toBe(400)
    const html = await res.text()
    expect(html).toContain('Name is required')
    expect(html).toContain(LOOK_CORNERS_ERROR)
    expect(html).toContain('data-part="photo" open')
    expect(html).toContain('data-part="type" open')
    expect(html).toContain('value="Typed Co"')
    expect(html).toContain('<div class="db-savebar is-shown" data-save-bar="pz">')
    expect(await row(PERSONA)).toMatchObject({ name: 'Maya Lind', company: 'Lind Studio' })
  })

  it('checks the CSRF token', async () => {
    const who = await as(PERSONA)
    const res = await post('/dashboard/personalise', { ...who, csrf: 'forged' }, look)
    expect(res.status).toBe(403)
  })

  it('previews photos and videos privately and saves the same backgrounds on the booking page', async () => {
    const who = await as(MAYA)
    const preview = async (preset: string, saveData = 'off') => (await app.fetch(new Request(
      `${BASE}/dashboard/welcome/preview?view=desktop&personalise=1&preset=${preset}`,
      { headers: { cookie: who.cookie, 'save-data': saveData } },
    ))).text()
    const published = async () => (await app.fetch(new Request(`${BASE}/ob-maya/intro`))).text()
    const save = async (preset: string) => post('/dashboard/personalise', who, { ...look, preset })
    expect(await preview('photo-10')).toContain('/daybound/library/photo-10.webp')
    expect(await published()).not.toContain('/daybound/library/photo-10.webp')
    expect((await save('photo-10')).status).toBe(303)
    expect(await published()).toContain('/daybound/library/photo-10.webp')
    expect(await preview('video-05')).toContain('data-src="/daybound/library/video-05.mp4"')
    const poster = await preview('video-05', 'on')
    expect(poster).toContain('/daybound/library/video-05.webp')
    expect(poster).not.toContain('video-05.mp4')
    expect((await save('video-05')).status).toBe(303)
    expect(await published()).toContain('data-src="/daybound/library/video-05.mp4"')
    expect(await (await page(who)).text()).toContain('name="preset" value="video-05" checked')
    expect((await save('video-06')).status).toBe(400)
    expect((await post('/dashboard/personalise', who, { name: look.name })).status).toBe(303)
    expect(await row(MAYA)).toMatchObject({ booking_media: 'video-05' })
    expect(await preview('sweep')).not.toContain('/daybound/library/')
    expect((await save('sweep')).status).toBe(303)
    expect(await row(MAYA)).toMatchObject({ booking_media: null, booking_preset: 'sweep' })
    expect((await save('photo-01')).status).toBe(303)
    expect((await save('')).status).toBe(303)
    expect(await row(MAYA)).toMatchObject({ booking_media: null, booking_preset: null })
  })
})

describe('the profile in Personalise', () => {
  const avatar = 'b'.repeat(64) + '-thumb.webp'
  const logo = 'c'.repeat(64) + '-thumb.webp'
  async function host(id: string) {
    await db.batch([
      db.prepare(`INSERT INTO users (id,email,name,tz,slug,avatar_key,company,role,created_at)
        VALUES (?,?,'Alex','UTC',?,?,'Studio','member',?)`).bind(id, id + '@example.test', id, avatar, NOW),
      db.prepare("INSERT INTO slug_claims (slug,kind,owner_id,created_at) VALUES (?,'user',?,?)").bind(id, id, NOW),
      db.prepare(`INSERT INTO event_types (id,owner_user_id,scheduling_type,slug,title,duration_minutes,created_at,logo_key)
        VALUES (?,?,'personal','intro','Intro',30,?,?)`).bind('et_' + id, id, NOW, logo),
    ])
    return as(id)
  }

  async function withMeetings(id: string, count: number) {
    const who = await host(id)
    const insert = db.prepare(`INSERT INTO event_types
      (id,owner_user_id,slug,title,description,duration_minutes,active,created_at) VALUES (?,?,?,?,?,?,?,?)`)
    await db.batch(Array.from({ length: count - 1 }, (_, i) => {
      const n = i + 2
      // The first two share a name. The last of twelve is paused.
      return insert.bind(`et_${id}_${n}`, id, `call-${n}`, n === 2 ? 'Intro' : `Call ${n}`, `Details ${n}`, n * 10, n === 12 ? 0 : 1, NOW + n)
    }))
    const get = async (path: string) => app.fetch(new Request(BASE + path, { headers: { cookie: who.cookie } }))
    const saved = async () => (await db.prepare(
      'SELECT slug,title,description,duration_minutes,active FROM event_types WHERE owner_user_id = ? ORDER BY created_at',
    ).bind(id).all()).results
    return { who, get, saved }
  }

  it('switches between two identically named meetings by ID and previews the selected duration without saving', async () => {
    const { get, saved } = await withMeetings('ob-pair', 2)
    const before = await saved()
    const html = await (await get('/dashboard/personalise')).text()
    expect(html).toContain('data-meeting-picker')
    expect(html).toContain('data-meeting-option="et_ob-pair"')
    expect(html).toContain('data-meeting-option="et_ob-pair_2"')
    const preview = '/dashboard/welcome/preview?personalise=1&meeting_id='
    const second = await (await get(preview + 'et_ob-pair_2&meeting_title=New+draft&meeting_description=New+details')).text()
    expect(second).toContain('<h1>New draft</h1>')
    expect(second).toContain('New details')
    expect(second).toContain('20 min</li>')
    const first = await (await get(preview + 'et_ob-pair')).text()
    expect(first).toContain('<h1>Intro</h1>')
    expect(first).toContain('30 min</li>')
    expect(await saved()).toEqual(before)
  })

  it('offers all twelve types in one searchable section and saves only the edited names and descriptions', async () => {
    const { who, get, saved } = await withMeetings('ob-many', 12)
    const before = await saved()
    const html = await (await get('/dashboard/personalise')).text()
    expect(html.match(/data-part="meeting"/g)).toHaveLength(1)
    expect(html).toContain('Meeting types')
    expect(html).toContain('data-meeting-search')
    expect(html.match(/data-meeting-option="/g)).toHaveLength(12)
    expect(html).not.toContain('/dashboard/event-types/new')
    for (const id of ['et_ob-many_2', 'et_ob-many_12']) {
      expect(html).toContain(`data-meeting-option="${id}"`)
      expect(html).toContain(`name="meeting_title:${id}"`)
      expect(html).toContain(`name="meeting_description:${id}"`)
    }
    const response = await post('/dashboard/personalise', who, {
      meeting_id: 'et_ob-many_12',
      'meeting_title:et_ob-many_12': 'Workshop', 'meeting_description:et_ob-many_12': '',
      'meeting_title:et_ob-many_2': 'Quick chat', 'meeting_description:et_ob-many_2': 'Bring a question.',
    })
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toBe('/dashboard/personalise?saved=1&meeting_id=et_ob-many_12')
    const reopened = await (await get(response.headers.get('location')!)).text()
    expect(reopened).toContain('name="meeting_id" value="et_ob-many_12"')
    expect(await saved()).toEqual(before.map((meeting, i) =>
      i === 1 ? { ...meeting, title: 'Quick chat', description: 'Bring a question.' }
        : i === 11 ? { ...meeting, title: 'Workshop', description: '' } : meeting,
    ))
  })

  it('returns both drafts and selects the invalid meeting before writing any meeting or profile change', async () => {
    const { who, saved } = await withMeetings('ob-drafts', 2)
    const before = await saved()
    const response = await post('/dashboard/personalise', who, {
      name: 'New name', meeting_id: 'et_ob-drafts',
      'meeting_title:et_ob-drafts': 'Research & design', 'meeting_description:et_ob-drafts': 'First draft',
      'meeting_title:et_ob-drafts_2': ' ', 'meeting_description:et_ob-drafts_2': 'Second draft',
    })
    expect(response.status).toBe(400)
    const html = await response.text()
    expect(html).toContain(MEETING_TITLE_ERROR)
    expect(html).toContain('data-part="meeting" open')
    expect(html).toContain('name="meeting_id" value="et_ob-drafts_2"')
    expect(html).toContain('value="Research &amp; design"')
    expect(html).toContain('First draft')
    expect(html).toContain('Second draft')
    expect(await saved()).toEqual(before)
    expect(await row('ob-drafts')).toMatchObject({ name: 'Alex' })
  })

  it('refuses foreign, deleted or ambiguous targets instead of falling back to the first meeting', async () => {
    const { who, get, saved } = await withMeetings('ob-owner', 2)
    const before = await saved()
    const foreign = await withMeetings('ob-other', 2)
    const others = await foreign.saved()
    for (const id of ['et_ob-other_2', 'et_deleted']) {
      expect((await get('/dashboard/welcome/preview?personalise=1&meeting_id=' + id)).status).toBe(404)
      const res = await post('/dashboard/personalise', who, {
        name: 'Rejected', 'meeting_title:et_ob-owner_2': 'Also rejected', 'meeting_description:et_ob-owner_2': '',
        [`meeting_title:${id}`]: 'Wrong target', [`meeting_description:${id}`]: '',
      })
      expect(res.status).toBe(400)
    }
    expect((await post('/dashboard/personalise', who, { meeting_title: 'Ambiguous', meeting_description: '' })).status).toBe(400)
    expect(await saved()).toEqual(before)
    expect(await foreign.saved()).toEqual(others)
    expect(await row('ob-owner')).toMatchObject({ name: 'Alex' })
  })

  it('shows the saved design in one visual sidebar without loading video in the controls', async () => {
    const who = await host('ob-visual')
    const update = await post('/dashboard/personalise', who, {
      name: 'Alex', preset: 'video-04', font: 'fraunces', corners: 'round', accent: '#a034bc',
      profile_card: 'folio', avatar_shape: 'arch', meeting_title: 'Coffee & ideas',
    })
    expect(update.status).toBe(303)
    const html = await (await app.fetch(new Request(BASE + '/dashboard/personalise', { headers: { cookie: who.cookie } }))).text()
    const rows = [...html.matchAll(/<details class="pz-part" data-part="(\w+)"[^>]*>\s*<summary>([\s\S]*?)<\/summary>/g)]
    expect(rows.map(match => match[1])).toEqual(['background', 'photo', 'card', 'colour', 'type', 'meeting'])
    expect(html).not.toContain('pz-sections')
    expect(html).not.toContain('.mp4')
    const samples = Object.fromEntries(rows.map(match => [match[1], match[2]]))
    expect(samples.background).toContain('video-04.webp')
    expect(samples.background).toContain('Halo · Video')
    expect(samples.photo).toContain('data-shape="arch"')
    expect(samples.photo).toContain('/avatars/' + avatar)
    expect(samples.card).toContain('pz-diagram-folio')
    expect(samples.colour).toContain('#A034BC')
    expect(samples.type).toContain('Fraunces · Round')
    expect(samples.meeting).toContain('30<small>min</small>')
    expect(samples.meeting).toContain('Coffee &amp; ideas')
  })

  it('offers the same four backgrounds during signup, in the website preview and on the published page', async () => {
    const id = 'ob-gallery'
    const who = await host(id)
    const get = async (path: string) => (await app.fetch(new Request(BASE + path, { headers: { cookie: who.cookie } }))).text()
    const save = (preset: string) => post('/dashboard/welcome', who, { ...profile, preset })
    const preview = (preset: string) => get('/dashboard/welcome/preview?preset=' + preset)
    const site = (preset: string) => get('/dashboard/welcome/site?how=inline&preset=' + preset)
    const signup = await get('/dashboard/welcome')
    for (const media of WELCOME_MEDIA) {
      expect(signup).toContain(`data-starter="${media}"`)
      const file = `/daybound/library/${media}.${media.startsWith('video') ? 'mp4' : 'webp'}`
      expect(await preview(media)).toContain(file)
      const frame = /<iframe src="([^"]+)"/.exec(await site(media))![1]!.replaceAll('&amp;', '&')
      expect(await get(frame)).toContain(file)
      expect((await save(media)).status).toBe(303)
      expect(await get(`/${id}/intro`)).toContain(file)
    }
    expect((await save('photo-05')).status).toBe(400)
    expect(await preview('photo-05')).not.toContain('photo-05.webp')
    expect(await site('photo-05')).not.toContain('preset=photo-05')
    expect(await row(id)).toMatchObject({ booking_media: 'video-04' })
    // A user returning after a choice from the full library can retain it.
    expect((await post('/dashboard/personalise', who, { preset: 'photo-05' })).status).toBe(303)
    expect(await get('/dashboard/welcome')).toContain('name="preset" value="photo-05"')
    expect(await preview('photo-05')).toContain('photo-05.webp')
    expect((await save('photo-05')).status).toBe(303)
    expect(await row(id)).toMatchObject({ booking_media: 'photo-05' })
    expect((await save('sweep')).status).toBe(303)
    expect(await row(id)).toMatchObject({ booking_media: null, booking_preset: 'sweep' })
  })

  it('moves every link and updates the card together, preserving omitted fields', async () => {
    const id = 'ob-profile'
    const who = await host(id)
    const result = await post('/dashboard/personalise', who, {
      original_slug: id, slug: 'alex-studio', profile_card: 'portrait', avatar_shape: 'arch', company_url: 'studio.test',
    })
    expect(result.status).toBe(303)
    expect(await row(id)).toMatchObject({
      slug: 'alex-studio', name: 'Alex', company: 'Studio', company_url: 'https://studio.test',
      profile_card: 'portrait', avatar_shape: 'arch', avatar_key: avatar,
    })
    expect(await db.prepare('SELECT slug FROM slug_claims WHERE owner_id = ?').bind(id).first('slug')).toBe('alex-studio')
    const editor = await (await app.fetch(new Request(`${BASE}/dashboard/personalise`, { headers: { cookie: who.cookie } }))).text()
    expect(editor).toContain('name="original_slug" value="alex-studio"')
    expect(editor).toContain('name="profile_card" value="portrait" checked')
    expect(editor).toContain('name="avatar_shape" value="arch" checked')
    expect((await app.fetch(new Request(`${BASE}/${id}/intro`))).status).toBe(404)
    const live = await (await app.fetch(new Request(`${BASE}/alex-studio/intro`))).text()
    expect(live).toContain('data-card="portrait"')
    expect(live).toContain('/avatars/' + logo)
    expect(live).toContain('href="https://studio.test"')
    // A previous tab must not silently put the old link back.
    const stale = await post('/dashboard/personalise', who, { original_slug: id, slug: id, name: 'Stale' })
    expect(stale.status).toBe(400)
    expect(await row(id)).toMatchObject({ name: 'Alex', slug: 'alex-studio' })
    expect((await post('/dashboard/personalise', who, { name: 'Updated', slug: 'alex-studio' })).status).toBe(303)
    expect(await row(id)).toMatchObject({ name: 'Updated', profile_card: 'portrait', avatar_shape: 'arch', avatar_key: avatar })
  })

  it('rejects invalid and conflicting links before changing the profile or its meeting', async () => {
    const id = 'ob-claims'
    const who = await host(id)
    await db.prepare("INSERT INTO teams (id,name,slug,created_at) VALUES ('team_ob','Studio','studio-team',?)").bind(NOW).run()
    // Simulate a competing claim at write time. It cannot be caught by
    // either preflight lookup, so only the atomic claim batch protects it.
    await db.prepare("INSERT INTO slug_claims (slug,kind,owner_id,created_at) VALUES ('just-claimed','team','team_other',?)").bind(NOW).run()
    for (const [slug, message] of [
      ['Mixed-Case', 'Lowercase letters'], ['dashboard', 'reserved'], ['', 'at least 2 characters'],
      ['ob-noah', 'already taken'], ['studio-team', 'already taken'], ['just-claimed', 'already taken'],
    ] as const) {
      const result = await post('/dashboard/personalise', who, {
        slug, name: 'Rejected', meeting_title: 'Changed', avatar_key: '', profile_card: 'minimal', preset: 'photo-01',
      })
      expect(result.status, slug).toBe(400)
      expect(await result.text(), slug).toContain(message)
    }
    expect((await post('/dashboard/personalise', who, { slug: new File([], 'invalid'), name: 'Rejected' })).status).toBe(400)
    const invalid = await post('/dashboard/personalise', who, { slug: 'valid-link', profile_card: 'unknown', avatar_shape: 'triangle' })
    expect(invalid.status).toBe(400)
    expect(await row(id)).toMatchObject({ name: 'Alex', slug: id, avatar_key: avatar, profile_card: 'studio', booking_media: null })
    expect(await db.prepare('SELECT slug FROM slug_claims WHERE owner_id = ?').bind(id).first('slug')).toBe(id)
    expect(await db.prepare('SELECT title FROM event_types WHERE owner_user_id = ?').bind(id).first('title')).toBe('Intro')
  })

  it('previews the host card, website and explicit photo removal without changing the saved profile or onboarding', async () => {
    const id = 'ob-card'
    const who = await host(id)
    const preview = async (query: Record<string, string>) => (await app.fetch(new Request(
      `${BASE}/dashboard/welcome/preview?${new URLSearchParams(query)}`, { headers: { cookie: who.cookie } },
    ))).text()
    const draft = { personalise: '1', avatar_shape: 'rounded', profile_card: 'folio', company_url: 'lind.studio' }
    const html = await preview(draft)
    expect(html).toContain('data-card="folio" data-shape="rounded"')
    expect(html).toContain('/avatars/' + avatar)
    expect(html).not.toContain('/avatars/' + logo)
    expect(html).toContain('href="https://lind.studio"')
    const cleared = await preview({ ...draft, avatar: '', company_url: 'javascript:alert(1)' })
    expect(cleared).not.toContain('/avatars/' + avatar)
    expect(cleared).not.toContain('javascript:alert')
    expect(await preview({})).toContain('/avatars/' + logo)
    expect(await row(id)).toMatchObject({ avatar_key: avatar, profile_card: 'studio', avatar_shape: 'circle', company_url: null })
    expect((await post('/dashboard/welcome', who, { ...profile, avatar_key: '', profile_card: 'folio', slug: 'other-link' })).status).toBe(303)
    expect(await row(id)).toMatchObject({ avatar_key: avatar, profile_card: 'studio', slug: id })
    expect((await post('/dashboard/personalise', who, { avatar_key: '' })).status).toBe(303)
    expect(await row(id)).toMatchObject({ avatar_key: null })
  })
})

describe('a meeting made elsewhere, longer than onboarding takes', () => {
  const { scheme: _scheme, ...look } = profile
  const meetings = async (owner: string) =>
    (await db.prepare('SELECT title, description FROM event_types WHERE owner_user_id = ?').bind(owner).all()).results
  // As a browser sends it back: the page's line breaks as CRLF.
  const unchanged = { meeting_title: LONG_MEETING.title, meeting_description: LONG_MEETING.description.replace('\n', '\r\n') }

  it('saves Personalise and finishes onboarding when the meeting comes back unchanged', async () => {
    const who = await as(LONG)
    expect((await post('/dashboard/personalise', who, { ...look, ...unchanged })).status).toBe(303)
    const done = await post('/dashboard/welcome', who, { ...profile, ...unchanged, how: 'link' })
    expect(done.status).toBe(303)
    expect(done.headers.get('location')).toBe('/dashboard/welcome/done?how=link')
    expect((await row(LONG))?.['onboarded_at']).toEqual(expect.any(Number))
    expect(await meetings(LONG)).toEqual([LONG_MEETING])
  })

  it('renames it without the description it kept being held to the cap, and caps a name that was edited', async () => {
    const who = await as(LONG)
    const tooLong = await post('/dashboard/personalise', who, { ...look, ...unchanged, meeting_title: `${LONG_MEETING.title}!` })
    expect(tooLong.status).toBe(400)
    expect(await tooLong.text()).toContain(MEETING_TITLE_ERROR)
    expect((await post('/dashboard/personalise', who, { ...look, ...unchanged, meeting_title: 'Discovery call' })).status).toBe(303)
    expect(await meetings(LONG)).toEqual([{ title: 'Discovery call', description: LONG_MEETING.description }])
  })
})
