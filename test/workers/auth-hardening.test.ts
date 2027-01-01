/**
 * Sign-in hardening, under the real Workers runtime: real cookies, real
 * SHA-256/HMAC, real D1 rows. One block per fix; each test fails on the code
 * before that fix.
 */

import { env } from 'cloudflare:test'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { buildDashboardRoutes } from '../../src/http/dashboard-routes.js'
import { createD1Repositories } from '../../src/adapters/d1/repositories.js'
import { createWebCrypto } from '../../src/adapters/crypto/webcrypto.js'
import { pkceChallengeS256 } from '../../src/adapters/oauth.js'
import { buildPorts, PUBLIC_DEV_KEYS, type Env } from '../../src/index.js'
import {
  DEV_SESSION_COOKIE_NAME,
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
} from '../../src/core/domain/auth-service.js'
import {
  createFakeBlobStorage,
  createFakeEmailSender,
  createFakeRateLimiter,
  fakeConfig,
} from '../../src/testing/fakes.js'
import type { SlotService } from '../../src/engine.js'
import type { EnginePorts, HostCoordinator } from '../../src/ports.js'
import { redeemLink } from './redeem-link.js'

const db = env.DB
const HTTPS = 'https://daybound.test'
const HTTP = 'http://localhost'
const NOW = Date.now()

function keyMaterial(seed: number): string {
  const bytes = new Uint8Array(32)
  for (let i = 0; i < bytes.length; i++) bytes[i] = (seed * 31 + i * 7) & 0xff
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary)
}

const crypto_ = createWebCrypto({ keys: { 1: keyMaterial(1) }, currentVersion: 1, signingKey: keyMaterial(9) })

const unused = new Proxy({} as never, {
  get(_t, prop) {
    return () => {
      throw new Error(`test: ${String(prop)} is not stubbed`)
    }
  },
})

function portsFor(baseUrl: string, over: Partial<EnginePorts> = {}): EnginePorts {
  return {
    repositories: (scope) => createD1Repositories(db, scope),
    calendars: { get: () => unused, available: () => [] },
    oauth: {
      forProvider: (name) => ({ clientId: `${name}-client`, clientSecret: `${name}-secret` }),
      redirectUri: (name, purpose) =>
        name === 'microsoft'
          ? `${baseUrl}/auth/${name}/callback/${purpose}`
          : `${baseUrl}/auth/${name}/callback?purpose=${purpose}`,
    },
    email: createFakeEmailSender(),
    crypto: crypto_,
    cache: { async get() { return null }, async put() {}, async putUntil() {}, async delete() {} },
    blobCache: { async get() { return null }, async put() {} },
    blobStorage: createFakeBlobStorage(),
    clock: { now: () => Date.now() },
    queue: { async send() {}, async sendBatch() {} },
    coordinator: unused as HostCoordinator,
    rateLimiter: createFakeRateLimiter(),
    config: fakeConfig({ baseUrl }),
    ...over,
  }
}

const slots: SlotService = { async forEventType() { return [] } }

const httpsApp = buildDashboardRoutes(portsFor(HTTPS), slots)
const httpApp = buildDashboardRoutes(portsFor(HTTP), slots)

async function seedUser(id: string, email: string): Promise<void> {
  await db
    .prepare('INSERT INTO users (id,email,name,tz,slug,created_at) VALUES (?,?,?,?,?,?)')
    .bind(id, email, id, 'UTC', id.replace(/_/g, '-'), NOW)
    .run()
}

/** A session row as `createSession` writes it; returns the raw token. */
async function seedSession(userId: string): Promise<string> {
  const token = crypto_.randomToken(32)
  await db
    .prepare('INSERT INTO sessions (id_hash,user_id,expires_at,absolute_expires_at,bookmark,created_at) VALUES (?,?,?,?,?,?)')
    .bind(await crypto_.hash(token), userId, NOW + SESSION_TTL_MS, NOW + SESSION_ABSOLUTE_TTL_MS, null, NOW)
    .run()
  return token
}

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

async function linkRows(token: string): Promise<number> {
  const row = await db
    .prepare('SELECT COUNT(*) AS n FROM magic_link_tokens WHERE token_hash = ?')
    .bind(await crypto_.hash(token))
    .first<{ n: number }>()
  return row?.n ?? 0
}

async function sessionCount(userId: string): Promise<number> {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?').bind(userId).first<{ n: number }>()
  return row?.n ?? 0
}

function setCookies(res: Response): string[] {
  return res.headers.getSetCookie()
}

beforeAll(async () => {
  await seedUser('usr_link', 'link@example.test')
  await seedUser('usr_many', 'many@example.test')
  await seedUser('usr_other', 'other@example.test')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

// ---------------------------------------------------------------------------
// 1 — Google and Microsoft no longer sign anyone in (pt8); 5 — PKCE on the
// calendar flow, the one OAuth flow left
// ---------------------------------------------------------------------------

function idToken(claims: Record<string, unknown>): string {
  const b64 = (v: unknown) => btoa(JSON.stringify(v)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${b64({ alg: 'none' })}.${b64(claims)}.sig`
}

/** Signed in: /start?purpose=calendar, then the provider's redirect back, with the token endpoint stubbed. */
async function calendarRoundTrip(
  provider: 'google' | 'microsoft',
  then = '',
): Promise<{ start: Response; callback: Response; tokenRequest: URLSearchParams }> {
  const session = `${SESSION_COOKIE_NAME}=${await seedSession('usr_link')}`
  const start = await httpsApp.fetch(new Request(`${HTTPS}/auth/${provider}/start?purpose=calendar${then}`, { headers: { cookie: session } }))
  const location = new URL(start.headers.get('location') ?? '')
  const stateCookie = (setCookies(start)[0] ?? '').split(';')[0] ?? ''

  let tokenRequest = new URLSearchParams()
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    tokenRequest = new URLSearchParams(String(init.body))
    return new Response(JSON.stringify({ access_token: 'at', refresh_token: 'rt', expires_in: 3600 }), {
      headers: { 'content-type': 'application/json' },
    })
  })
  const back =
    provider === 'microsoft' ? `${HTTPS}/auth/microsoft/callback/calendar?` : `${HTTPS}/auth/google/callback?purpose=calendar&`
  const callback = await httpsApp.fetch(
    new Request(`${back}code=abc&state=${encodeURIComponent(location.searchParams.get('state') ?? '')}`, {
      headers: { cookie: `${session}; ${stateCookie}` },
    }),
  )
  return { start, callback, tokenRequest }
}

describe('1 — sign-in through Google or Microsoft is refused (pt8)', () => {
  const withProviders = buildDashboardRoutes(
    portsFor(HTTPS, { calendars: { get: () => unused, available: () => ['google', 'microsoft'] } }),
    slots,
  )

  it('the sign-in page has no Google or Microsoft button, even with both configured', async () => {
    const html = await (await withProviders.fetch(new Request(`${HTTPS}/login`))).text()
    expect(html).not.toMatch(/Continue with (Google|Microsoft)/)
    expect(html).not.toContain('purpose=identity')
    expect(html).toContain('action="/login"')
    expect(html).toContain('action="/auth/passkey"')
  })

  it('/start?purpose=identity refuses: no redirect to the provider, no state cookie', async () => {
    for (const provider of ['google', 'microsoft'] as const) {
      const res = await withProviders.fetch(new Request(`${HTTPS}/auth/${provider}/start?purpose=identity`))
      expect(res.status).toBe(400)
      expect(res.headers.get('location')).toBeNull()
      expect(setCookies(res)).toEqual([])
      expect(await res.text()).toContain('Signing in with Google or Microsoft is no longer available')
    }
  })

  it('an identity callback refuses before any token exchange, and opens no session', async () => {
    // A state cookie from a real (calendar) start, so only the purpose is wrong.
    const session = `${SESSION_COOKIE_NAME}=${await seedSession('usr_link')}`
    const start = await httpsApp.fetch(new Request(`${HTTPS}/auth/google/start?purpose=calendar`, { headers: { cookie: session } }))
    const state = new URL(start.headers.get('location') ?? '').searchParams.get('state') ?? ''
    const stateCookie = (setCookies(start)[0] ?? '').split(';')[0] ?? ''
    let exchanged = 0
    vi.stubGlobal('fetch', async () => {
      exchanged++
      return new Response(JSON.stringify({ access_token: 'at', id_token: idToken({ email: 'new@example.test', email_verified: true, xms_edov: true }) }))
    })
    for (const url of [
      `${HTTPS}/auth/google/callback?purpose=identity&code=abc&state=${encodeURIComponent(state)}`,
      `${HTTPS}/auth/microsoft/callback/identity?code=abc&state=${encodeURIComponent(state)}`,
    ]) {
      const res = await httpsApp.fetch(new Request(url, { headers: { cookie: stateCookie } }))
      expect(res.status).toBe(400)
      expect(setCookies(res).some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`) && !c.includes('Max-Age=0'))).toBe(false)
    }
    expect(exchanged).toBe(0)
    expect(await db.prepare('SELECT id FROM users WHERE email = ?').bind('new@example.test').first()).toBeNull()
  })

  it('connecting a calendar still needs a session, and still asks for calendar scopes only', async () => {
    const anonymous = await httpsApp.fetch(new Request(`${HTTPS}/auth/google/start?purpose=calendar`))
    expect(anonymous.status).toBe(302)
    expect(anonymous.headers.get('location')).toBe('/login')

    const session = `${SESSION_COOKIE_NAME}=${await seedSession('usr_link')}`
    for (const provider of ['google', 'microsoft'] as const) {
      const start = await httpsApp.fetch(new Request(`${HTTPS}/auth/${provider}/start?purpose=calendar`, { headers: { cookie: session } }))
      const location = new URL(start.headers.get('location') ?? '')
      expect(location.searchParams.get('scope')).not.toMatch(/\bopenid\b|\bprofile\b/)
      expect(location.searchParams.get('redirect_uri')).toBe(
        provider === 'microsoft' ? `${HTTPS}/auth/microsoft/callback/calendar` : `${HTTPS}/auth/google/callback?purpose=calendar`,
      )
    }
  })
})

describe('5 — PKCE (S256) on the calendar flow', () => {
  it('sends an S256 challenge, the matching verifier on the token exchange, and lands on Connections', async () => {
    for (const provider of ['google', 'microsoft'] as const) {
      const { start, callback, tokenRequest } = await calendarRoundTrip(provider)
      const location = new URL(start.headers.get('location') ?? '')
      expect(location.searchParams.get('code_challenge_method')).toBe('S256')
      const verifier = tokenRequest.get('code_verifier') ?? ''
      expect(verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/)
      expect(location.searchParams.get('code_challenge')).toBe(await pkceChallengeS256(verifier))
      // The verifier never travels through the browser's URL.
      expect(location.toString()).not.toContain(verifier)
      expect(callback.status).toBe(302)
      expect(callback.headers.get('location')).toBe('/dashboard/connections?connected=1')
    }
  })

  it('started from onboarding, lands back on its calendar step; any other return is ignored', async () => {
    const { callback } = await calendarRoundTrip('google', '&then=welcome')
    expect(callback.headers.get('location')).toBe('/dashboard/welcome?step=3')
    const { callback: elsewhere } = await calendarRoundTrip('google', '&then=https://evil.example')
    expect(elsewhere.headers.get('location')).toBe('/dashboard/connections?connected=1')
  })

  it('pkceChallengeS256 matches the RFC 7636 appendix B example', async () => {
    expect(await pkceChallengeS256('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    )
  })

  it('refuses a callback whose state cookie carries no verifier', async () => {
    const session = `${SESSION_COOKIE_NAME}=${await seedSession('usr_link')}`
    const start = await httpsApp.fetch(new Request(`${HTTPS}/auth/google/start?purpose=calendar`, { headers: { cookie: session } }))
    const state = new URL(start.headers.get('location') ?? '').searchParams.get('state') ?? ''
    const [name, value] = ((setCookies(start)[0] ?? '').split(';')[0] ?? '').split('=') as [string, string]
    const nonceOnly = `${name}=${value.split('.')[0]}`
    const res = await httpsApp.fetch(
      new Request(`${HTTPS}/auth/google/callback?purpose=calendar&code=abc&state=${encodeURIComponent(state)}`, {
        headers: { cookie: `${session}; ${nonceOnly}` },
      }),
    )
    expect(res.status).toBe(400)
  })
})

// ---------------------------------------------------------------------------
// 4 — a GET of the emailed link never redeems it
// ---------------------------------------------------------------------------

describe('4 — magic link GET shows a confirm page; POST redeems', () => {
  it('GET leaves the link redeemable, sets no session, and names the account', async () => {
    const token = await seedLink('link@example.test')
    for (const path of ['/auth/callback', '/auth/verify']) {
      const res = await httpsApp.fetch(new Request(`${HTTPS}${path}?token=${encodeURIComponent(token)}`))
      expect(res.status).toBe(200)
      const html = await res.text()
      expect(html).toContain('Sign in as <span>link<wbr>@example.test?</span>')
      expect(html).toContain(`action="${path}"`)
      expect(setCookies(res).some((c) => c.startsWith(SESSION_COOKIE_NAME))).toBe(false)
      expect(res.headers.get('cache-control')).toBe('no-store')
    }
    expect(await linkRows(token)).toBe(1)
  })

  it('the Continue POST redeems once and starts a session, at both paths', async () => {
    for (const path of ['/auth/callback', '/auth/verify'] as const) {
      const token = await seedLink('link@example.test')
      const res = await redeemLink(httpsApp, HTTPS, token, path)
      expect(res.status).toBe(302)
      // Not onboarded yet, so onboarding first (onboarding.test.ts).
      expect(res.headers.get('location')).toBe('/dashboard/welcome')
      expect(setCookies(res).some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`))).toBe(true)
      expect(await linkRows(token)).toBe(0)
      // Replay: the confirm page now refuses with the existing error page.
      const again = await httpsApp.fetch(new Request(`${HTTPS}${path}?token=${encodeURIComponent(token)}`))
      expect(again.status).toBe(400)
      expect(await again.text()).toContain('That link has expired or was already used')
    }
  })

  it('a POST without this browser\'s confirm cookie (login CSRF) is refused and does not burn the link', async () => {
    const token = await seedLink('link@example.test')
    const form = new FormData()
    form.append('token', token)
    form.append('nonce', 'attacker-chosen')
    const res = await httpsApp.fetch(new Request(`${HTTPS}/auth/callback`, { method: 'POST', body: form }))
    expect(res.status).toBe(400)
    expect(setCookies(res).some((c) => c.startsWith(SESSION_COOKIE_NAME))).toBe(false)
    expect(await linkRows(token)).toBe(1)
  })

  it('an unknown token gets the existing error page at GET', async () => {
    const res = await httpsApp.fetch(new Request(`${HTTPS}/auth/callback?token=nope`))
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('That link has expired or was already used')
  })
})

// ---------------------------------------------------------------------------
// 6 — __Host- session cookie on https
// ---------------------------------------------------------------------------

describe('6 — session cookie name', () => {
  it('https writes __Host-daybound_session (Secure, Path=/, no Domain)', async () => {
    const res = await redeemLink(httpsApp, HTTPS, await seedLink('link@example.test'))
    const cookie = setCookies(res).find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)) ?? ''
    expect(SESSION_COOKIE_NAME).toBe('__Host-daybound_session')
    expect(cookie).toContain('Secure')
    expect(cookie).toContain('Path=/')
    expect(cookie).not.toContain('Domain=')
  })

  it('https does NOT accept the session under the unprefixed name', async () => {
    const token = await seedSession('usr_link')
    expect((await httpsApp.fetch(new Request(`${HTTPS}/dashboard`, { headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` } }))).status).toBe(200)
    const tossed = await httpsApp.fetch(new Request(`${HTTPS}/dashboard`, { headers: { cookie: `${DEV_SESSION_COOKIE_NAME}=${token}` } }))
    expect(tossed.status).toBe(302)
    expect(tossed.headers.get('location')).toBe('/login')
  })

  it('http localhost writes the plain daybound_session name, without Secure', async () => {
    const res = await redeemLink(httpApp, HTTP, await seedLink('link@example.test'))
    const cookie = setCookies(res).find((c) => c.startsWith(`${DEV_SESSION_COOKIE_NAME}=`)) ?? ''
    expect(cookie).not.toBe('')
    expect(cookie).not.toContain('Secure')
  })

  it('the OAuth state cookie is __Host- on https', async () => {
    const session = `${SESSION_COOKIE_NAME}=${await seedSession('usr_link')}`
    const start = await httpsApp.fetch(new Request(`${HTTPS}/auth/google/start?purpose=calendar`, { headers: { cookie: session } }))
    const cookie = setCookies(start)[0] ?? ''
    expect(cookie.startsWith('__Host-daybound_oauth=')).toBe(true)
    expect(cookie).toContain('Path=/;')
    expect(cookie).toContain('Secure')
  })
})

// ---------------------------------------------------------------------------
// 7 — sign out everywhere
// ---------------------------------------------------------------------------

describe('7 — sign out everywhere', () => {
  async function csrfFor(cookie: string): Promise<string> {
    const page = await httpsApp.fetch(new Request(`${HTTPS}/dashboard/settings`, { headers: { cookie } }))
    const html = await page.text()
    expect(html).toContain('action="/logout/everywhere"')
    return /action="\/logout\/everywhere">\s*<input type="hidden" name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? ''
  }

  it('ends every session of the account, this one included, and nobody else\'s', async () => {
    const mine = `${SESSION_COOKIE_NAME}=${await seedSession('usr_many')}`
    await seedSession('usr_many')
    await seedSession('usr_many')
    await seedSession('usr_other')
    expect(await sessionCount('usr_many')).toBe(3)

    const csrf = await csrfFor(mine)
    const form = new FormData()
    form.append('csrf', csrf)
    const res = await httpsApp.fetch(new Request(`${HTTPS}/logout/everywhere`, { method: 'POST', body: form, headers: { cookie: mine } }))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/login')
    expect(setCookies(res).some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=;`) && c.includes('Max-Age=0'))).toBe(true)
    expect(await sessionCount('usr_many')).toBe(0)
    expect(await sessionCount('usr_other')).toBeGreaterThan(0)
  })

  it('refuses without a valid CSRF token', async () => {
    const mine = `${SESSION_COOKIE_NAME}=${await seedSession('usr_many')}`
    const before = await sessionCount('usr_many')
    const form = new FormData()
    form.append('csrf', 'forged')
    const res = await httpsApp.fetch(new Request(`${HTTPS}/logout/everywhere`, { method: 'POST', body: form, headers: { cookie: mine } }))
    expect(res.status).toBe(403)
    expect(await sessionCount('usr_many')).toBe(before)
  })
})

// ---------------------------------------------------------------------------
// 2 + 8 — the composition root: ADMIN_EMAIL wiring, refusing public dev keys
// ---------------------------------------------------------------------------

describe('8 — public dev keys and key length at startup', () => {
  const real = { ENCRYPTION_KEY_V1: keyMaterial(1), SIGNING_KEY: keyMaterial(9) }
  const build = (over: Partial<Env>) => () => buildPorts({ ...env, ...real, ...over } as Env)

  it('refuses either public dev key when BASE_URL is not local', () => {
    expect(build({ BASE_URL: 'https://book.example.com', ENCRYPTION_KEY_V1: PUBLIC_DEV_KEYS.ENCRYPTION_KEY_V1 })).toThrow(/ENCRYPTION_KEY_V1 is the public development key/)
    expect(build({ BASE_URL: 'https://book.example.com', SIGNING_KEY: PUBLIC_DEV_KEYS.SIGNING_KEY })).toThrow(/SIGNING_KEY is the public development key/)
    // A non-local http address is not local either.
    expect(build({ BASE_URL: 'http://192.168.1.10:8787', SIGNING_KEY: PUBLIC_DEV_KEYS.SIGNING_KEY })).toThrow(/public development key/)
  })

  it('accepts the public dev keys on http://localhost and http://127.0.0.1', () => {
    const dev = { ...PUBLIC_DEV_KEYS }
    expect(build({ BASE_URL: 'http://localhost:8787', ...dev })).not.toThrow()
    expect(build({ BASE_URL: 'http://127.0.0.1:8787', ...dev })).not.toThrow()
  })

  it('refuses a key that does not decode to exactly 32 bytes', () => {
    const b64 = (n: number) => btoa('k'.repeat(n))
    expect(build({ BASE_URL: HTTPS, ENCRYPTION_KEY_V1: b64(31) })).toThrow(/ENCRYPTION_KEY_V1 must decode to exactly 32 bytes \(got 31\)/)
    expect(build({ BASE_URL: HTTPS, SIGNING_KEY: b64(33) })).toThrow(/SIGNING_KEY must decode to exactly 32 bytes \(got 33\)/)
    expect(build({ BASE_URL: HTTPS, SIGNING_KEY: b64(4) })).toThrow(/SIGNING_KEY/)
    expect(build({ BASE_URL: HTTPS, ENCRYPTION_KEY_V2: b64(16) })).toThrow(/ENCRYPTION_KEY_V2/)
  })

  it('the test configuration\'s own keys pass', () => {
    expect(() => buildPorts(env as unknown as Env)).not.toThrow()
  })
})

describe('2 — ADMIN_EMAIL reaches the engine config, normalised', () => {
  it('is trimmed and lowercased; absent when unset or blank', () => {
    const base = { ...env, BASE_URL: HTTPS, ENCRYPTION_KEY_V1: keyMaterial(1), SIGNING_KEY: keyMaterial(9) }
    expect(buildPorts({ ...base, ADMIN_EMAIL: '  Ops@Example.COM ' } as Env).config.adminEmail).toBe('ops@example.com')
    expect(buildPorts({ ...base, ADMIN_EMAIL: '  ' } as Env).config.adminEmail).toBeUndefined()
    expect(buildPorts(base as Env).config.adminEmail).toBeUndefined()
  })

  it('the sign-in route passes it to account creation: a first sign-up that is not ADMIN_EMAIL is a member', async () => {
    // usr_* rows already exist here, so "first user" is not what decides; use
    // the admin address and a stranger and compare.
    const app = buildDashboardRoutes(portsFor(HTTPS, { config: fakeConfig({ baseUrl: HTTPS, adminEmail: 'boss@example.test' }) }), slots)
    await redeemLink(app, HTTPS, await seedLink('stranger@example.test'))
    await redeemLink(app, HTTPS, await seedLink('Boss@Example.test'))
    const role = async (e: string) =>
      (await db.prepare('SELECT role FROM users WHERE email = ?').bind(e).first<{ role: string }>())?.role
    expect(await role('stranger@example.test')).toBe('member')
    expect(await role('boss@example.test')).toBe('admin')
  })
})
