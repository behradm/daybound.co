/**
 * Passkeys (pt8), under the real Workers runtime: real D1 rows, real
 * SimpleWebAuthn verification, answered by a software passkey
 * (webauthn-authenticator.ts) holding a real P-256 key. One block per route,
 * then one per security rule from the spec: single-use and short-lived
 * challenges bound to this browser, origin and RP ID, user verification,
 * the signature counter, fresh session for add and remove, rate limits, no
 * account enumeration, and the account's delete and export.
 */

import { env } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { buildDashboardRoutes } from '../../src/http/dashboard-routes.js'
import { createD1Repositories } from '../../src/adapters/d1/repositories.js'
import { createWebCrypto } from '../../src/adapters/crypto/webcrypto.js'
import {
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  csrfTokenFor,
} from '../../src/core/domain/auth-service.js'
import { MAX_PASSKEYS_PER_USER, PASSKEY_FRESH_SESSION_MS } from '../../src/core/domain/passkeys.js'
import { PASSKEY_SIGNIN_EXPIRED, PASSKEY_SIGNIN_FAILED } from '../../src/http/passkey-routes.js'
import { createFakeBlobStorage, createFakeEmailSender, createFakeRateLimiter, fakeConfig } from '../../src/testing/fakes.js'
import type { SlotService } from '../../src/engine.js'
import type { EngineConfig, EnginePorts, HostCoordinator, QueueMessage } from '../../src/ports.js'
import { softPasskey, type SoftPasskey } from './webauthn-authenticator.js'
import type { PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/server'

const db = env.DB
const BASE = 'https://daybound.test'
const CHALLENGE_COOKIE = '__Host-daybound_passkey'

function keyMaterial(seed: number): string {
  const bytes = new Uint8Array(32)
  for (let i = 0; i < bytes.length; i++) bytes[i] = (seed * 31 + i * 7) & 0xff
  return btoa(String.fromCharCode(...bytes))
}
const crypto_ = createWebCrypto({ keys: { 1: keyMaterial(3) }, currentVersion: 1, signingKey: keyMaterial(5) })
const hash = (v: string) => crypto_.hash(v)

const unused = new Proxy({} as never, {
  get(_t, prop) {
    return () => {
      throw new Error(`test: ${String(prop)} is not stubbed`)
    }
  },
})

function portsFor(baseUrl: string, config: Partial<EngineConfig> = {}): EnginePorts {
  return {
    repositories: (scope) => createD1Repositories(db, scope),
    calendars: { get: () => unused, available: () => [] },
    oauth: { forProvider: () => null, redirectUri: () => '' },
    email: createFakeEmailSender(),
    crypto: crypto_,
    cache: { async get() { return null }, async put() {}, async delete() {} },
    blobCache: { async get() { return null }, async put() {} },
    blobStorage: createFakeBlobStorage(),
    clock: { now: () => Date.now() },
    queue: {
      async send(m) {
        queued.push(m)
      },
      async sendBatch(ms) {
        queued.push(...ms)
      },
    },
    coordinator: unused as HostCoordinator,
    rateLimiter: createFakeRateLimiter(),
    config: fakeConfig({ baseUrl, ...config }),
  }
}

/** Every queue message the app sent — the owner's "was this you?" emails among them. */
const queued: QueueMessage[] = []

const slots: SlotService = { async forEventType() { return [] } }
let app = buildDashboardRoutes(portsFor(BASE), slots)

let seq = 0
async function seedUser(): Promise<{ id: string; email: string }> {
  const id = `usr_pk${++seq}_${Math.random().toString(36).slice(2, 8)}`
  const email = `${id}@example.test`
  await db
    .prepare('INSERT INTO users (id,email,name,tz,slug,created_at) VALUES (?,?,?,?,?,?)')
    .bind(id, email, 'Pat', 'UTC', id.replace(/_/g, '-'), Date.now())
    .run()
  return { id, email }
}

interface Browser {
  userId: string
  session: string
  csrf: string
  cookie(extra?: string): string
}

/** A signed-in browser. `ageMs` back-dates the sign-in. */
async function signedIn(userId: string, ageMs = 0): Promise<Browser> {
  const token = crypto_.randomToken(32)
  const idHash = await hash(token)
  const now = Date.now()
  await db
    .prepare('INSERT INTO sessions (id_hash,user_id,expires_at,absolute_expires_at,bookmark,created_at) VALUES (?,?,?,?,?,?)')
    .bind(idHash, userId, now + SESSION_TTL_MS, now + SESSION_ABSOLUTE_TTL_MS, null, now - ageMs)
    .run()
  const session = `${SESSION_COOKIE_NAME}=${token}`
  return { userId, session, csrf: await csrfTokenFor(hash, idHash), cookie: (extra) => (extra ? `${session}; ${extra}` : session) }
}

function form(fields: Record<string, string>): FormData {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) f.append(k, v)
  return f
}

/** The `name=value` of the challenge cookie a response set. */
function challengeCookie(res: Response): string {
  const c = res.headers.getSetCookie().find((x) => x.startsWith(`${CHALLENGE_COOKIE}=`)) ?? ''
  return c.split(';')[0] ?? ''
}

function post(path: string, body: FormData, cookie?: string): Promise<Response> {
  return Promise.resolve(app.fetch(new Request(`${BASE}${path}`, { method: 'POST', body, headers: cookie ? { cookie } : {} })))
}

async function registerOptions(b: Browser): Promise<{ res: Response; options: PublicKeyCredentialCreationOptionsJSON; cookie: string }> {
  const res = await post('/dashboard/settings/passkeys/options', form({ csrf: b.csrf }), b.cookie())
  const options = res.ok ? ((await res.clone().json()) as PublicKeyCredentialCreationOptionsJSON) : ({} as PublicKeyCredentialCreationOptionsJSON)
  return { res, options, cookie: challengeCookie(res) }
}

/** Add `key` to `b`'s account through both requests, as the browser would. */
async function addPasskey(b: Browser, key: SoftPasskey, name = 'My phone', bend = {}): Promise<Response> {
  const { options, cookie } = await registerOptions(b)
  const response = await key.register(options, bend)
  return post('/dashboard/settings/passkeys', form({ csrf: b.csrf, name, response: JSON.stringify(response) }), b.cookie(cookie))
}

async function signInOptions(cookie?: string): Promise<{ res: Response; options: PublicKeyCredentialRequestOptionsJSON; cookie: string }> {
  const res = await post('/auth/passkey/options', new FormData(), cookie)
  const options = res.ok ? ((await res.clone().json()) as PublicKeyCredentialRequestOptionsJSON) : ({} as PublicKeyCredentialRequestOptionsJSON)
  return { res, options, cookie: challengeCookie(res) }
}

async function signInWith(key: SoftPasskey, bend = {}): Promise<{ res: Response; cookie: string; body: FormData }> {
  const { options, cookie } = await signInOptions()
  const body = form({ response: JSON.stringify(await key.authenticate(options, bend)) })
  return { res: await post('/auth/passkey', body, cookie), cookie, body }
}

function startedSession(res: Response): boolean {
  return res.headers.getSetCookie().some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`) && !c.includes('Max-Age=0'))
}

async function passkeyRows(userId: string): Promise<Array<Record<string, unknown>>> {
  return (await db.prepare('SELECT * FROM passkeys WHERE user_id = ?').bind(userId).all<Record<string, unknown>>()).results
}

afterEach(() => {
  app = buildDashboardRoutes(portsFor(BASE), slots)
})

// ---------------------------------------------------------------------------
// Add, then sign in
// ---------------------------------------------------------------------------

describe('adding a passkey and signing in with it', () => {
  it('registration options: RP from BASE_URL, discoverable, user verification required, account id as handle', async () => {
    const user = await seedUser()
    const b = await signedIn(user.id)
    const { res, options, cookie } = await registerOptions(b)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(options.rp).toEqual({ name: 'Punctual', id: 'daybound.test' })
    expect(options.user.name).toBe(user.email)
    expect(atob(options.user.id.replace(/-/g, '+').replace(/_/g, '/'))).toBe(user.id)
    expect(options.authenticatorSelection).toMatchObject({ residentKey: 'required', userVerification: 'required' })
    expect(options.attestation).toBe('none')
    // The challenge is stored server side, keyed by the hash of the cookie's token.
    const token = cookie.split('=')[1] ?? ''
    const row = await db.prepare('SELECT * FROM webauthn_challenges WHERE token_hash = ?').bind(await hash(token)).first<Record<string, unknown>>()
    expect(row).toMatchObject({ purpose: 'register', challenge: options.challenge, user_id: user.id })
    expect(Number(row?.['expires_at']) - Date.now()).toBeLessThanOrEqual(5 * 60 * 1000)
    // The cookie is HttpOnly, Secure, __Host-.
    const set = res.headers.getSetCookie().find((c) => c.startsWith(CHALLENGE_COOKIE)) ?? ''
    expect(set).toContain('HttpOnly')
    expect(set).toContain('Secure')
  })

  it('stores the passkey (public key only), then signs in with it: session, counter and last use recorded', async () => {
    const user = await seedUser()
    const key = await softPasskey(BASE)
    const added = await addPasskey(await signedIn(user.id), key, '  Work   laptop ')
    expect(added.status).toBe(200)
    expect(await added.text()).toContain('Passkey added.')
    const [row] = await passkeyRows(user.id)
    expect(row).toMatchObject({ credential_id: key.credentialId, name: 'Work laptop', counter: 0, device_type: 'multiDevice', backed_up: 1 })
    expect(JSON.parse(String(row?.['transports_json']))).toEqual(['internal', 'hybrid'])

    const { res } = await signInWith(key)
    expect(res.status).toBe(302)
    // Not onboarded yet, so onboarding first (onboarding.test.ts).
    expect(res.headers.get('location')).toBe('/dashboard/welcome')
    expect(startedSession(res)).toBe(true)
    const [after] = await passkeyRows(user.id)
    expect(after?.['counter']).toBe(1)
    expect(after?.['last_used_at']).not.toBeNull()

    // The new session is a real one.
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`))!.split(';')[0]!
    const dash = await app.fetch(new Request(`${BASE}/dashboard/settings`, { headers: { cookie } }))
    expect(dash.status).toBe(200)
    expect(await dash.text()).toContain('Work laptop')
  })

  it('sign-in options name no account: no allowCredentials, user verification required', async () => {
    const { res, options } = await signInOptions()
    expect(res.status).toBe(200)
    expect(options.rpId).toBe('daybound.test')
    expect(options.userVerification).toBe('required')
    expect(options.allowCredentials ?? []).toEqual([])
  })

  it('a passkey sign-in returns to an app\'s consent screen when that started it, like the email link', async () => {
    const user = await seedUser()
    const key = await softPasskey(BASE)
    await addPasskey(await signedIn(user.id), key)
    const { options, cookie } = await signInOptions()
    const body = form({ response: JSON.stringify(await key.authenticate(options)) })
    const res = await post('/auth/passkey', body, `${cookie}; __Host-daybound_oauth_return=${encodeURIComponent('/oauth/authorize?client_id=x')}`)
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/oauth/authorize?client_id=x')
    expect(startedSession(res)).toBe(true)
  })

  it('a passkey sign-in returns to the page a signed-out visitor asked for, and nowhere else', async () => {
    const user = await seedUser()
    await db.prepare('UPDATE users SET onboarded_at = ? WHERE id = ?').bind(Date.now(), user.id).run()
    const key = await softPasskey(BASE)
    await addPasskey(await signedIn(user.id), key)
    const signInTo = async (returnCookie: string) => {
      const { options, cookie } = await signInOptions()
      const body = form({ response: JSON.stringify(await key.authenticate(options)) })
      return post('/auth/passkey', body, returnCookie ? `${cookie}; ${returnCookie}` : cookie)
    }

    const path = `/dashboard/contracts/${'a1'.repeat(12)}?download=1`
    const sent = await app.fetch(new Request(`${BASE}${path}`))
    expect(sent.headers.get('location')).toBe('/login')
    const remembered = sent.headers.getSetCookie()[0]!
    expect(remembered).toContain('HttpOnly')
    const res = await signInTo(remembered.split(';')[0]!)
    expect(res.headers.get('location')).toBe(path)
    expect(startedSession(res)).toBe(true)
    // Used up.
    expect(res.headers.getSetCookie().some((c) => c.startsWith('__Host-daybound_return=;') && c.includes('Max-Age=0'))).toBe(true)

    expect((await signInTo('')).headers.get('location')).toBe('/dashboard')
    expect((await signInTo('__Host-daybound_return=https://evil.test/')).headers.get('location')).toBe('/dashboard')
    expect((await signInTo('__Host-daybound_return=%2F%2Fevil.test%2Fdashboard%2F')).headers.get('location')).toBe('/dashboard')
  })

  it('excludes the account\'s existing passkeys from a new registration', async () => {
    const user = await seedUser()
    const key = await softPasskey(BASE)
    const b = await signedIn(user.id)
    await addPasskey(b, key)
    const { options } = await registerOptions(b)
    expect(options.excludeCredentials?.map((c) => c.id)).toEqual([key.credentialId])
  })
})

// ---------------------------------------------------------------------------
// Challenges: single use, short-lived, bound to this browser
// ---------------------------------------------------------------------------

describe('challenges', () => {
  it('are single-use: replaying a sign-in answer fails and starts no session', async () => {
    const user = await seedUser()
    const key = await softPasskey(BASE)
    await addPasskey(await signedIn(user.id), key)
    const first = await signInWith(key)
    expect(first.res.status).toBe(302)
    const replay = await post('/auth/passkey', first.body, first.cookie)
    expect(replay.status).toBe(400)
    expect(await replay.text()).toContain(PASSKEY_SIGNIN_EXPIRED)
    expect(startedSession(replay)).toBe(false)
  })

  it('are bound to the browser that asked: no cookie, or another browser\'s, fails', async () => {
    const user = await seedUser()
    const key = await softPasskey(BASE)
    await addPasskey(await signedIn(user.id), key)
    const { options } = await signInOptions()
    const body = form({ response: JSON.stringify(await key.authenticate(options)) })

    const noCookie = await post('/auth/passkey', body)
    expect(noCookie.status).toBe(400)
    expect(startedSession(noCookie)).toBe(false)

    const other = await signInOptions()
    const otherBrowser = await post('/auth/passkey', body, other.cookie)
    expect(otherBrowser.status).toBe(400)
    expect(await otherBrowser.text()).toContain(PASSKEY_SIGNIN_FAILED)
    expect(startedSession(otherBrowser)).toBe(false)
  })

  it('expire', async () => {
    const user = await seedUser()
    const key = await softPasskey(BASE)
    await addPasskey(await signedIn(user.id), key)
    const { options, cookie } = await signInOptions()
    await db.prepare('UPDATE webauthn_challenges SET expires_at = ? WHERE challenge = ?').bind(Date.now() - 1, options.challenge).run()
    const res = await post('/auth/passkey', form({ response: JSON.stringify(await key.authenticate(options)) }), cookie)
    expect(res.status).toBe(400)
    expect(await res.text()).toContain(PASSKEY_SIGNIN_EXPIRED)
  })

  it('a registration challenge cannot be spent at sign-in', async () => {
    const user = await seedUser()
    const key = await softPasskey(BASE)
    const b = await signedIn(user.id)
    await addPasskey(b, key)
    const reg = await registerOptions(b)
    const answer = await key.authenticate({ challenge: reg.options.challenge, rpId: 'daybound.test' })
    const res = await post('/auth/passkey', form({ response: JSON.stringify(answer) }), reg.cookie)
    expect(res.status).toBe(400)
    expect(startedSession(res)).toBe(false)
  })

  it('a registration challenge belongs to the session that asked for it', async () => {
    const user = await seedUser()
    const key = await softPasskey(BASE)
    const one = await signedIn(user.id)
    const two = await signedIn(user.id)
    const { options, cookie } = await registerOptions(one)
    const response = await key.register(options)
    const res = await post('/dashboard/settings/passkeys', form({ csrf: two.csrf, name: 'x', response: JSON.stringify(response) }), two.cookie(cookie))
    expect(res.status).toBe(400)
    expect(await passkeyRows(user.id)).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------
// What the answer must prove
// ---------------------------------------------------------------------------

describe('verification', () => {
  async function enrolled(): Promise<{ user: { id: string }; key: SoftPasskey }> {
    const user = await seedUser()
    const key = await softPasskey(BASE)
    expect((await addPasskey(await signedIn(user.id), key)).status).toBe(200)
    return { user, key }
  }

  it('refuses another origin and another RP ID', async () => {
    const { key } = await enrolled()
    for (const bend of [{ origin: 'https://evil.test' }, { origin: 'http://daybound.test' }, { rpId: 'evil.test' }]) {
      const { res } = await signInWith(key, bend)
      expect(res.status).toBe(400)
      expect(startedSession(res)).toBe(false)
    }
  })

  it('requires user verification, at sign-in and when adding', async () => {
    const { key } = await enrolled()
    const { res } = await signInWith(key, { userVerified: false })
    expect(res.status).toBe(400)
    expect(startedSession(res)).toBe(false)

    const user = await seedUser()
    const added = await addPasskey(await signedIn(user.id), await softPasskey(BASE), 'x', { userVerified: false })
    expect(added.status).toBe(400)
    expect(await passkeyRows(user.id)).toHaveLength(0)
  })

  it('refuses a registration made for another origin', async () => {
    const user = await seedUser()
    const added = await addPasskey(await signedIn(user.id), await softPasskey('https://evil.test'))
    expect(added.status).toBe(400)
    expect(await passkeyRows(user.id)).toHaveLength(0)
  })

  it('refuses a counter that did not move forward', async () => {
    const { user, key } = await enrolled()
    expect((await signInWith(key, { counter: 5 })).res.status).toBe(302)
    for (const counter of [5, 4]) {
      const { res } = await signInWith(key, { counter })
      expect(res.status).toBe(400)
      expect(startedSession(res)).toBe(false)
    }
    expect((await passkeyRows(user.id))[0]?.['counter']).toBe(5)
  })

  it('refuses an answer whose user handle names another account', async () => {
    const { key } = await enrolled()
    const { res } = await signInWith(key, { userHandle: btoa('usr_someone_else').replace(/=+$/, '') })
    expect(res.status).toBe(400)
    expect(startedSession(res)).toBe(false)
  })

  it('an unknown passkey and an answer made for another origin read the same: nothing to enumerate', async () => {
    const { key } = await enrolled()
    const stranger = await softPasskey(BASE)
    const unknown = await signInWith(stranger)
    const wrongOrigin = await signInWith(key, { origin: 'https://evil.test' })
    expect(unknown.res.status).toBe(wrongOrigin.res.status)
    expect(await unknown.res.text()).toContain(PASSKEY_SIGNIN_FAILED)
    expect(await wrongOrigin.res.text()).toContain(PASSKEY_SIGNIN_FAILED)
  })

  it('refuses an invalid signature: every other field right, signed by another key', async () => {
    const { user, key } = await enrolled()
    const { res } = await signInWith(key, { wrongKey: true })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain(PASSKEY_SIGNIN_FAILED)
    expect(startedSession(res)).toBe(false)
    // Nothing about the passkey was recorded as a use.
    const [row] = await passkeyRows(user.id)
    expect(row?.['counter']).toBe(0)
    expect(row?.['last_used_at']).toBeNull()
    // The same passkey, signing properly, still works: the failure was the signature.
    expect((await signInWith(key)).res.status).toBe(302)
  })

  it('a synced passkey whose counter always stays 0 signs in every time', async () => {
    // Synced passkeys (iCloud Keychain, Google Password Manager) report 0 on
    // every use; "the counter must move forward" applies only once it has.
    const { user, key } = await enrolled()
    for (let i = 0; i < 3; i++) {
      const { res } = await signInWith(key, { counter: 0 })
      expect(res.status).toBe(302)
      expect(startedSession(res)).toBe(true)
    }
    const [row] = await passkeyRows(user.id)
    expect(row).toMatchObject({ counter: 0, backed_up: 1 })
    expect(row?.['last_used_at']).not.toBeNull()
  })

  // With a counter of 0 (a synced passkey) the counter check cannot tell the
  // two apart, so only the single-use challenge stops the second one.
  for (const counter of [undefined, 0]) {
    it(`two simultaneous answers to the same challenge: exactly one signs in (counter ${counter ?? 'moving'})`, async () => {
      const { key } = await enrolled()
      const { options, cookie } = await signInOptions()
      const answer = JSON.stringify(await key.authenticate(options, counter === undefined ? {} : { counter }))
      const results = await Promise.all([
        post('/auth/passkey', form({ response: answer }), cookie),
        post('/auth/passkey', form({ response: answer }), cookie),
      ])
      expect(results.filter((r) => startedSession(r))).toHaveLength(1)
      expect(results.map((r) => r.status).sort()).toEqual([302, 400])
    })
  }

  it('a garbage or oversized answer fails cleanly', async () => {
    for (const response of ['not json', '{}', JSON.stringify({ id: 'x'.repeat(20_000) })]) {
      const { cookie } = await signInOptions()
      const res = await post('/auth/passkey', form({ response }), cookie)
      expect(res.status).toBe(400)
      expect(await res.text()).toContain(PASSKEY_SIGNIN_FAILED)
    }
  })
})

// ---------------------------------------------------------------------------
// Rate limits
// ---------------------------------------------------------------------------

describe('rate limits', () => {
  it('limit sign-in options and sign-in attempts per network', async () => {
    app = buildDashboardRoutes(
      portsFor(BASE, {
        rateLimits: { passkey_signin_ip: { limit: 2, windowSeconds: 600 }, passkey_verify_ip: { limit: 1, windowSeconds: 600 } },
      }),
      slots,
    )
    expect((await signInOptions()).res.status).toBe(200)
    expect((await signInOptions()).res.status).toBe(200)
    const third = await signInOptions()
    expect(third.res.status).toBe(429)
    expect(challengeCookie(third.res)).toBe('')

    expect((await post('/auth/passkey', form({ response: '{}' }))).status).toBe(400)
    const limited = await post('/auth/passkey', form({ response: '{}' }))
    expect(limited.status).toBe(429)
    expect(await limited.text()).toContain('Too many attempts')
  })

  it('limit registration attempts per user', async () => {
    app = buildDashboardRoutes(portsFor(BASE, { rateLimits: { 'passkey_register:user': { limit: 1, windowSeconds: 3600 } } }), slots)
    const b = await signedIn((await seedUser()).id)
    expect((await registerOptions(b)).res.status).toBe(200)
    expect((await registerOptions(b)).res.status).toBe(429)
  })
})

// ---------------------------------------------------------------------------
// Managing passkeys: session, CSRF, fresh sign-in, ownership
// ---------------------------------------------------------------------------

describe('managing passkeys', () => {
  it('needs a session: options and add go to /login without one', async () => {
    for (const path of ['/dashboard/settings/passkeys/options', '/dashboard/settings/passkeys']) {
      const res = await post(path, form({ csrf: 'x' }))
      expect(res.status).toBe(302)
      expect(res.headers.get('location')).toBe('/login')
    }
  })

  it('needs the CSRF token', async () => {
    const user = await seedUser()
    const key = await softPasskey(BASE)
    const b = await signedIn(user.id)
    await addPasskey(b, key)
    const id = String((await passkeyRows(user.id))[0]?.['id'])

    const options = await post('/dashboard/settings/passkeys/options', form({ csrf: 'forged' }), b.cookie())
    expect(options.status).toBe(403)
    expect(challengeCookie(options)).toBe('')
    for (const path of ['/dashboard/settings/passkeys', `/dashboard/settings/passkeys/${id}/rename`, `/dashboard/settings/passkeys/${id}/delete`]) {
      expect((await post(path, form({ csrf: 'forged', name: 'x' }), b.cookie())).status).toBe(403)
    }
    expect(await passkeyRows(user.id)).toHaveLength(1)
  })

  it('adding and removing need a sign-in from the last 15 minutes; renaming does not', async () => {
    const user = await seedUser()
    const key = await softPasskey(BASE)
    await addPasskey(await signedIn(user.id), key)
    const id = String((await passkeyRows(user.id))[0]?.['id'])
    const stale = await signedIn(user.id, PASSKEY_FRESH_SESSION_MS + 60_000)

    const options = await post('/dashboard/settings/passkeys/options', form({ csrf: stale.csrf }), stale.cookie())
    expect(options.status).toBe(403)
    expect(((await options.json()) as { error: string }).error).toContain('recent sign-in')

    const remove = await post(`/dashboard/settings/passkeys/${id}/delete`, form({ csrf: stale.csrf }), stale.cookie())
    expect(remove.status).toBe(403)
    expect(await passkeyRows(user.id)).toHaveLength(1)

    const page = await (await app.fetch(new Request(`${BASE}/dashboard/settings`, { headers: { cookie: stale.cookie() } }))).text()
    expect(page).toContain('needs a sign-in from the last 15 minutes')
    expect(page).not.toContain('data-passkey-register')

    const rename = await post(`/dashboard/settings/passkeys/${id}/rename`, form({ csrf: stale.csrf, name: 'Old phone' }), stale.cookie())
    expect(rename.status).toBe(200)
    expect((await passkeyRows(user.id))[0]?.['name']).toBe('Old phone')
  })

  it('adding and removing a passkey each email the account owner, naming it', async () => {
    const user = await seedUser()
    const b = await signedIn(user.id)
    queued.length = 0
    expect((await addPasskey(b, await softPasskey(BASE), 'Work laptop')).status).toBe(200)
    const id = String((await passkeyRows(user.id))[0]?.['id'])
    expect((await post(`/dashboard/settings/passkeys/${id}/delete`, form({ csrf: b.csrf }), b.cookie())).status).toBe(200)
    const mails = queued.flatMap((m) => (m.kind === 'email' && m.message.to === user.email ? [m.message] : []))
    expect(mails.map((m) => m.subject)).toEqual([
      'A passkey was added to your account · Punctual',
      'A passkey was removed from your account · Punctual',
    ])
    for (const m of mails) {
      expect(m.text).toContain('Work laptop')
      expect(m.text).toContain('End all access')
    }
  })

  it('a refused add or remove (old sign-in) emails nobody', async () => {
    const user = await seedUser()
    await addPasskey(await signedIn(user.id), await softPasskey(BASE))
    const id = String((await passkeyRows(user.id))[0]?.['id'])
    const stale = await signedIn(user.id, PASSKEY_FRESH_SESSION_MS + 60_000)
    queued.length = 0
    expect((await post(`/dashboard/settings/passkeys/${id}/delete`, form({ csrf: stale.csrf }), stale.cookie())).status).toBe(403)
    expect(queued).toHaveLength(0)
  })

  it('removing a passkey stops it signing in', async () => {
    const user = await seedUser()
    const key = await softPasskey(BASE)
    const b = await signedIn(user.id)
    await addPasskey(b, key)
    const id = String((await passkeyRows(user.id))[0]?.['id'])
    const res = await post(`/dashboard/settings/passkeys/${id}/delete`, form({ csrf: b.csrf }), b.cookie())
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('Passkey removed.')
    expect(await passkeyRows(user.id)).toHaveLength(0)
    const { res: signIn } = await signInWith(key)
    expect(signIn.status).toBe(400)
    expect(startedSession(signIn)).toBe(false)
  })

  it('nobody can rename or remove someone else\'s passkey', async () => {
    const owner = await seedUser()
    await addPasskey(await signedIn(owner.id), await softPasskey(BASE), 'Mine')
    const id = String((await passkeyRows(owner.id))[0]?.['id'])
    const intruder = await signedIn((await seedUser()).id)
    expect((await post(`/dashboard/settings/passkeys/${id}/rename`, form({ csrf: intruder.csrf, name: 'Gotcha' }), intruder.cookie())).status).toBe(404)
    expect((await post(`/dashboard/settings/passkeys/${id}/delete`, form({ csrf: intruder.csrf }), intruder.cookie())).status).toBe(404)
    expect((await passkeyRows(owner.id))[0]?.['name']).toBe('Mine')
  })

  it('the same passkey cannot be added twice, to this account or another', async () => {
    const key = await softPasskey(BASE)
    const first = await seedUser()
    expect((await addPasskey(await signedIn(first.id), key)).status).toBe(200)
    const again = await addPasskey(await signedIn(first.id), key)
    expect(again.status).toBe(409)
    const second = await seedUser()
    expect((await addPasskey(await signedIn(second.id), key)).status).toBe(409)
    expect(await passkeyRows(second.id)).toHaveLength(0)
  })

  it(`stops at ${MAX_PASSKEYS_PER_USER} passkeys`, async () => {
    const user = await seedUser()
    const b = await signedIn(user.id)
    for (let i = 0; i < MAX_PASSKEYS_PER_USER; i++) expect((await addPasskey(b, await softPasskey(BASE), `k${i}`)).status).toBe(200)
    const { res } = await registerOptions(b)
    expect(res.status).toBe(409)
    expect(await passkeyRows(user.id)).toHaveLength(MAX_PASSKEYS_PER_USER)
  })
})

// ---------------------------------------------------------------------------
// The account's own data
// ---------------------------------------------------------------------------

describe('export and delete', () => {
  it('the export lists passkeys without the public key, credential id or counter', async () => {
    const user = await seedUser()
    const key = await softPasskey(BASE)
    const b = await signedIn(user.id)
    await addPasskey(b, key, 'Phone')
    const res = await app.fetch(new Request(`${BASE}/dashboard/settings/export`, { headers: { cookie: b.cookie() } }))
    expect(res.status).toBe(200)
    const text = await res.text()
    const body = JSON.parse(text) as { passkeys: Array<Record<string, unknown>> }
    expect(body.passkeys).toHaveLength(1)
    expect(body.passkeys[0]).toMatchObject({ name: 'Phone', syncedToCloud: true, lastUsedAt: null })
    expect(Object.keys(body.passkeys[0]!).sort()).toEqual(['createdAt', 'id', 'lastUsedAt', 'name', 'syncedToCloud'])
    const row = (await passkeyRows(user.id))[0]!
    expect(text).not.toContain(String(row['public_key']))
    expect(text).not.toContain(key.credentialId)
  })

  it('deleting the account deletes its passkeys and their challenges; they no longer sign in', async () => {
    const user = await seedUser()
    const key = await softPasskey(BASE)
    const b = await signedIn(user.id)
    await addPasskey(b, key)
    await registerOptions(b) // a registration left in progress
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await post('/dashboard/settings/delete-account', form({ csrf: b.csrf, confirm_email: user.email }), b.cookie())
    expect(res.status).toBe(302)
    expect(await passkeyRows(user.id)).toHaveLength(0)
    const left = await db.prepare('SELECT COUNT(*) AS n FROM webauthn_challenges WHERE user_id = ?').bind(user.id).first<{ n: number }>()
    expect(left?.n).toBe(0)
    const { res: signIn } = await signInWith(key)
    expect(signIn.status).toBe(400)
    expect(startedSession(signIn)).toBe(false)
  })
})
