/**
 * Sensitive actions need a recent sign-in (the 15-minute rule passkeys
 * already used, `hasRecentSignIn`): data export, account deletion, API key
 * creation, letting a new app connect, and the emergency "End all access".
 * Through the real router and D1 schema.
 *
 * For each: an old session gets nothing (no download, no deletion, no key,
 * no grant) and is sent to sign in again; a fresh one works; a fresh session
 * of account A cannot act on account B. Then the round trip back after the
 * new sign-in, the owner's "was this you?" emails, "End all access" itself,
 * and the report-only script policy.
 */

import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { buildPorts, type Env } from '../../src/index.js'
import { createSlotService } from '../../src/engine.js'
import { buildRouter } from '../../src/http/router.js'
import { createApiKey } from '../../src/core/domain/auth-flows.js'
import {
  RECENT_SIGN_IN_MS,
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  csrfTokenFor,
} from '../../src/core/domain/auth-service.js'
import { s256 } from '../../src/core/domain/oauth.js'
import { SCRIPT_POLICY_REPORT_ONLY } from '../../src/http/security-headers.js'
import { createFakeEmailSender, type FakeEmailSender } from '../../src/testing/fakes.js'
import type { EnginePorts, QueueMessage } from '../../src/ports.js'
import type { User } from '../../src/core/domain/types.js'

const BASE = 'https://punctual.test'
const RESOURCE = `${BASE}/mcp`
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'
const VERIFIER = 'b'.repeat(20) + '-._~' + 'Zz09'.repeat(6)
const STALE = RECENT_SIGN_IN_MS + 60_000

function keyMaterial(seed: number): string {
  const bytes = new Uint8Array(32)
  for (let i = 0; i < bytes.length; i++) bytes[i] = (seed * 31 + i * 7) & 0xff
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary)
}

interface World {
  ports: EnginePorts
  mail: FakeEmailSender
  queued: QueueMessage[]
  fetch: (path: string, init?: RequestInit) => Promise<Response>
}

function world(): World {
  const base = buildPorts({ ...env, BASE_URL: BASE, ENCRYPTION_KEY_V1: keyMaterial(1), SIGNING_KEY: keyMaterial(9) } as Env)
  const mail = createFakeEmailSender()
  const queued: QueueMessage[] = []
  const ports: EnginePorts = {
    ...base,
    email: mail,
    queue: {
      async send(m) {
        queued.push(m)
      },
      async sendBatch(ms) {
        queued.push(...ms)
      },
    },
  }
  const app = buildRouter(ports, createSlotService(ports))
  return { ports, mail, queued, fetch: async (path, init) => app.fetch(new Request(`${BASE}${path}`, init), env) }
}

let n = 0
const uniq = () => `${Date.now().toString(36)}${++n}`

async function seedUser(w: World): Promise<User> {
  const id = uniq()
  const user = await w.ports.repositories({ consistency: 'bookmark' }).users.create({
    id: `usr_rs_${id}`,
    email: `rs${id}@punctual.test`,
    name: `Owner ${id}`,
    tz: 'UTC',
    slug: `rs${id}`,
    avatarKey: null,
    company: null,
    jobTitle: null,
    companyUrl: null,
    role: 'member',
  })
  if (!user) throw new Error('seed collided')
  return user
}

interface Browser {
  user: User
  cookie: string
  csrf: string
}

/** A signed-in browser whose sign-in was `ageMs` ago. */
async function signedIn(w: World, user: User, ageMs = 0): Promise<Browser> {
  const token = w.ports.crypto.randomToken(32)
  const idHash = await w.ports.crypto.hash(token)
  const now = Date.now()
  await env.DB.prepare('INSERT INTO sessions (id_hash,user_id,expires_at,absolute_expires_at,bookmark,created_at) VALUES (?,?,?,?,?,?)')
    .bind(idHash, user.id, now + SESSION_TTL_MS, now + SESSION_ABSOLUTE_TTL_MS, null, now - ageMs)
    .run()
  return { user, cookie: `${SESSION_COOKIE_NAME}=${token}`, csrf: await csrfTokenFor((v) => w.ports.crypto.hash(v), idHash) }
}

function post(w: World, path: string, b: Browser, fields: Record<string, string | string[]>, extraCookie = ''): Promise<Response> {
  const body = new FormData()
  for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) body.append(k, x)
  return w.fetch(path, { method: 'POST', body, headers: { cookie: extraCookie ? `${b.cookie}; ${extraCookie}` : b.cookie } })
}

async function count(sql: string, ...binds: unknown[]): Promise<number> {
  return (await env.DB.prepare(sql).bind(...binds).first<{ n: number }>())?.n ?? -1
}

function sentToSignInAgain(res: Response, target: string): void {
  expect([302, 303]).toContain(res.status)
  expect(res.headers.get('location')).toBe(`/login?again=${target}`)
}

/** The email jobs queued for `to`. */
function alertsTo(w: World, to: string) {
  return w.queued.flatMap((m) => (m.kind === 'email' && m.message.to === to ? [m.message] : []))
}

// ---------------------------------------------------------------------------
// Data export
// ---------------------------------------------------------------------------

describe('download my data', () => {
  it('an old session gets no download and is sent to sign in again; the attempt spends no download', async () => {
    const w = world()
    const user = await seedUser(w)
    const stale = await signedIn(w, user, STALE)
    const res = await w.fetch('/dashboard/settings/export', { headers: { cookie: stale.cookie } })
    sentToSignInAgain(res, 'account')
    expect(res.headers.get('content-disposition')).toBeNull()
    expect(await res.text()).not.toContain(user.email)
    // The hourly export budget was not touched by the refusal.
    const fresh = await signedIn(w, user)
    for (let i = 0; i < 3; i++) {
      expect((await w.fetch('/dashboard/settings/export', { headers: { cookie: fresh.cookie } })).status).toBe(200)
    }
  })

  it('a fresh session downloads its own account, never another one', async () => {
    const w = world()
    const a = await seedUser(w)
    const b = await seedUser(w)
    const fresh = await signedIn(w, a)
    const res = await w.fetch('/dashboard/settings/export', { headers: { cookie: fresh.cookie } })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-disposition')).toContain('attachment')
    const text = await res.text()
    expect(text).toContain(a.email)
    expect(text).not.toContain(b.email)
    expect(text).not.toContain(b.id)
  })

  it('Settings shows the sign-in-again note and drops the download attribute while the sign-in is old', async () => {
    const w = world()
    const user = await seedUser(w)
    const stale = await (await w.fetch('/dashboard/settings', { headers: { cookie: (await signedIn(w, user, STALE)).cookie } })).text()
    expect(stale).toContain('data-reauth')
    expect(stale).toContain('href="/login?again=account"')
    expect(stale).toContain('href="/dashboard/settings/export">')
    const fresh = await (await w.fetch('/dashboard/settings', { headers: { cookie: (await signedIn(w, user)).cookie } })).text()
    expect(fresh).not.toContain('data-reauth')
    expect(fresh).toContain('href="/dashboard/settings/export" download')
  })
})

// ---------------------------------------------------------------------------
// Account deletion
// ---------------------------------------------------------------------------

describe('delete my account', () => {
  it('an old session deletes nothing, even with the right address and form token', async () => {
    const w = world()
    const user = await seedUser(w)
    const stale = await signedIn(w, user, STALE)
    const res = await post(w, '/dashboard/settings/delete-account', stale, { csrf: stale.csrf, confirm_email: user.email })
    sentToSignInAgain(res, 'account')
    expect(await count('SELECT COUNT(*) AS n FROM users WHERE id = ?', user.id)).toBe(1)
    expect(await count('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', user.id)).toBe(1)
  })

  it('the form token is still checked first: an old session with a forged token gets 403', async () => {
    const w = world()
    const user = await seedUser(w)
    const stale = await signedIn(w, user, STALE)
    const res = await post(w, '/dashboard/settings/delete-account', stale, { csrf: 'forged', confirm_email: user.email })
    expect(res.status).toBe(403)
    expect(await count('SELECT COUNT(*) AS n FROM users WHERE id = ?', user.id)).toBe(1)
  })

  it('a fresh session deletes its own account', async () => {
    const w = world()
    const user = await seedUser(w)
    const fresh = await signedIn(w, user)
    const res = await post(w, '/dashboard/settings/delete-account', fresh, { csrf: fresh.csrf, confirm_email: user.email })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/dashboard/account-deleted')
    expect(await count('SELECT COUNT(*) AS n FROM users WHERE id = ?', user.id)).toBe(0)
  })

  it('a fresh session of account A cannot delete account B: not by B\'s address, not with B\'s form token', async () => {
    const w = world()
    const a = await seedUser(w)
    const b = await seedUser(w)
    const freshA = await signedIn(w, a)
    const staleB = await signedIn(w, b, STALE)

    const byAddress = await post(w, '/dashboard/settings/delete-account', freshA, { csrf: freshA.csrf, confirm_email: b.email })
    expect(byAddress.status).toBe(400)
    // A's cookie with B's (old session's) form token: the token is bound to the session.
    const byToken = await post(w, '/dashboard/settings/delete-account', freshA, { csrf: staleB.csrf, confirm_email: b.email })
    expect(byToken.status).toBe(403)
    expect(await count('SELECT COUNT(*) AS n FROM users WHERE id IN (?, ?)', a.id, b.id)).toBe(2)
  })
})

// ---------------------------------------------------------------------------
// API keys
// ---------------------------------------------------------------------------

describe('creating an API key', () => {
  it('an old session gets no key and is sent to sign in again', async () => {
    const w = world()
    const user = await seedUser(w)
    const stale = await signedIn(w, user, STALE)
    const res = await post(w, '/dashboard/api-keys', stale, { csrf: stale.csrf, name: 'Laptop', scopes: ['read', 'write'] })
    sentToSignInAgain(res, 'api-keys')
    expect(await res.text()).not.toContain('pk_')
    expect(await count('SELECT COUNT(*) AS n FROM api_keys WHERE user_id = ?', user.id)).toBe(0)
    expect(alertsTo(w, user.email)).toHaveLength(0)
    const page = await (await w.fetch('/dashboard/api-keys', { headers: { cookie: stale.cookie } })).text()
    expect(page).toContain('href="/login?again=api-keys"')
  })

  it('a fresh session creates a key on its own account, and the owner is emailed', async () => {
    const w = world()
    const a = await seedUser(w)
    const b = await seedUser(w)
    const fresh = await signedIn(w, a)
    const res = await post(w, '/dashboard/api-keys', fresh, { csrf: fresh.csrf, name: 'Laptop <CLI>', scopes: ['read'] }, '')
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('Copy your key now')
    expect(await count('SELECT COUNT(*) AS n FROM api_keys WHERE user_id = ?', a.id)).toBe(1)
    expect(await count('SELECT COUNT(*) AS n FROM api_keys WHERE user_id = ?', b.id)).toBe(0)

    const [alert] = alertsTo(w, a.email)
    expect(alert?.subject).toContain('A new API key was created')
    expect(alert?.text).toContain('Laptop <CLI>')
    expect(alert?.text).toContain('Access: read')
    expect(alert?.html).toContain('Laptop &lt;CLI&gt;')
    expect(alert?.html).not.toContain('<CLI>')
    // The secret itself is never in the email.
    expect(alert?.text).not.toMatch(/pk_[A-Za-z0-9_-]{8}_/)
    expect(alertsTo(w, b.email)).toHaveLength(0)
  })

  it('revoking keys and apps does not need a recent sign-in (taking access away is always allowed)', async () => {
    const w = world()
    const user = await seedUser(w)
    const created = await createApiKey({ repos: w.ports.repositories({ consistency: 'bookmark' }), crypto: w.ports.crypto }, { userId: user.id, name: 'k', scopes: ['read'], now: Date.now() })
    const stale = await signedIn(w, user, STALE)
    const res = await post(w, `/dashboard/api-keys/${created.key.id}/delete`, stale, { csrf: stale.csrf })
    expect(res.status).toBe(302)
    expect(await count('SELECT COUNT(*) AS n FROM api_keys WHERE user_id = ?', user.id)).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// Connecting an app (OAuth consent)
// ---------------------------------------------------------------------------

async function registerClient(w: World, name = 'Claude'): Promise<string> {
  const res = await w.fetch('/oauth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': `10.7.${n % 250}.${(n * 3) % 250}` },
    body: JSON.stringify({ client_name: name, redirect_uris: [REDIRECT] }),
  })
  expect(res.status).toBe(201)
  return ((await res.json()) as { client_id: string }).client_id
}

async function authorizeParams(cid: string): Promise<Record<string, string>> {
  return {
    response_type: 'code',
    client_id: cid,
    redirect_uri: REDIRECT,
    state: 'st-9',
    scope: 'read write',
    resource: RESOURCE,
    code_challenge: await s256(VERIFIER),
    code_challenge_method: 'S256',
  }
}

function approveForm(b: Browser, params: Record<string, string>): RequestInit {
  return {
    method: 'POST',
    headers: { cookie: b.cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...params, csrf: b.csrf, access: 'write', decision: 'approve' }).toString(),
  }
}

describe('letting a new app connect', () => {
  it('an old session is sent to sign in again before the consent screen, and comes back to it', async () => {
    const w = world()
    const user = await seedUser(w)
    const cid = await registerClient(w)
    const query = new URLSearchParams(await authorizeParams(cid)).toString()
    const res = await w.fetch(`/oauth/authorize?${query}`, { headers: { cookie: (await signedIn(w, user, STALE)).cookie } })
    sentToSignInAgain(res, 'app')
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith('__Host-daybound_oauth_return=')) ?? ''
    expect(decodeURIComponent(cookie.split(';')[0]!.split('=')[1]!)).toBe(`/oauth/authorize?${query}`)
    const login = await w.fetch('/login?again=app', { headers: { cookie: (await signedIn(w, user, STALE)).cookie } })
    const html = await login.text()
    expect(html).toContain('Confirm it&rsquo;s you')
    expect(html).toContain(`value="${user.email}"`)
  })

  it('an old session approving gets no code, no grant and no email; the consent screen comes back after sign-in', async () => {
    const w = world()
    const user = await seedUser(w)
    const cid = await registerClient(w)
    const params = await authorizeParams(cid)
    const stale = await signedIn(w, user, STALE)
    const res = await w.fetch('/oauth/authorize', approveForm(stale, params))
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/login?again=app')
    expect(res.headers.get('location')).not.toContain('code=')
    const back = res.headers.getSetCookie().find((c) => c.startsWith('__Host-daybound_oauth_return=')) ?? ''
    expect(decodeURIComponent(back.split(';')[0]!.split('=')[1]!)).toMatch(/^\/oauth\/authorize\?/)
    expect(await count('SELECT COUNT(*) AS n FROM oauth_codes WHERE user_id = ?', user.id)).toBe(0)
    expect(await count('SELECT COUNT(*) AS n FROM oauth_grants WHERE user_id = ?', user.id)).toBe(0)
    expect(alertsTo(w, user.email)).toHaveLength(0)
  })

  it('an old session may still cancel', async () => {
    const w = world()
    const user = await seedUser(w)
    const stale = await signedIn(w, user, STALE)
    const params = await authorizeParams(await registerClient(w))
    const init = approveForm(stale, params)
    init.body = new URLSearchParams({ ...params, csrf: stale.csrf, decision: 'cancel' }).toString()
    const res = await w.fetch('/oauth/authorize', init)
    expect(res.status).toBe(302)
    expect(new URL(res.headers.get('location')!).searchParams.get('error')).toBe('access_denied')
  })

  it('a fresh session approves for its own account only, and the owner is emailed', async () => {
    const w = world()
    const a = await seedUser(w)
    const b = await seedUser(w)
    const cid = await registerClient(w, 'Claude Desktop')
    const fresh = await signedIn(w, a)
    const res = await w.fetch('/oauth/authorize', approveForm(fresh, await authorizeParams(cid)))
    expect(res.status).toBe(302)
    expect(new URL(res.headers.get('location')!).searchParams.get('code')).toBeTruthy()
    expect(await count('SELECT COUNT(*) AS n FROM oauth_codes WHERE user_id = ?', a.id)).toBe(1)
    expect(await count('SELECT COUNT(*) AS n FROM oauth_codes WHERE user_id = ?', b.id)).toBe(0)
    const [alert] = alertsTo(w, a.email)
    expect(alert?.subject).toContain('An app was connected to your account')
    expect(alert?.text).toContain('Claude Desktop')
    expect(alert?.text).toContain('read and write')
  })

  it('a fresh session of account A cannot approve with B\'s form token', async () => {
    const w = world()
    const a = await seedUser(w)
    const b = await seedUser(w)
    const cid = await registerClient(w)
    const freshA = await signedIn(w, a)
    const staleB = await signedIn(w, b, STALE)
    const init = approveForm(freshA, await authorizeParams(cid))
    init.body = new URLSearchParams({ ...(await authorizeParams(cid)), csrf: staleB.csrf, access: 'write', decision: 'approve' }).toString()
    const res = await w.fetch('/oauth/authorize', init)
    expect(res.status).toBe(403)
    expect(await count('SELECT COUNT(*) AS n FROM oauth_codes WHERE user_id IN (?, ?)', a.id, b.id)).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// The round trip: sign in again, come back, confirm again
// ---------------------------------------------------------------------------

/** Open the emailed link and press Continue, carrying `extraCookie` as a browser would. */
async function redeem(w: World, token: string, extraCookie: string): Promise<Response> {
  const page = await w.fetch(`/auth/callback?token=${encodeURIComponent(token)}`, { headers: { cookie: extraCookie } })
  expect(page.status).toBe(200)
  const nonce = /name="nonce" value="([^"]*)"/.exec(await page.text())?.[1] ?? ''
  const binding = (page.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
  const body = new FormData()
  body.append('token', token)
  body.append('nonce', nonce)
  return w.fetch('/auth/callback', { method: 'POST', body, headers: { cookie: `${binding}; ${extraCookie}` } })
}

describe('signing in again', () => {
  it('the email link brings the person back to Settings → Account, where the action works and must be pressed again', async () => {
    const w = world()
    const user = await seedUser(w)
    const stale = await signedIn(w, user, STALE)

    // 1. Refused: sent to /login?again=account, which remembers where to come back to.
    const refused = await post(w, '/dashboard/settings/delete-account', stale, { csrf: stale.csrf, confirm_email: user.email })
    sentToSignInAgain(refused, 'account')
    const login = await w.fetch('/login?again=account', { headers: { cookie: stale.cookie } })
    const set = login.headers.getSetCookie().find((c) => c.startsWith('__Host-daybound_reauth_return=')) ?? ''
    expect(set).toContain('__Host-daybound_reauth_return=account')
    expect(set).toContain('HttpOnly')
    const returnCookie = set.split(';')[0]!

    // 2. The email link, opened in this browser.
    await w.fetch('/login', {
      method: 'POST',
      body: new URLSearchParams({ email: user.email }),
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': `10.8.${n % 250}.1` },
    })
    const link = /\/auth\/callback\?token=([^\s"<]+)/.exec(w.mail.sent.at(-1)?.text ?? '')?.[1]
    expect(link).toBeTruthy()
    const signedInAgain = await redeem(w, decodeURIComponent(link!), returnCookie)
    expect(signedInAgain.status).toBe(302)
    expect(signedInAgain.headers.get('location')).toBe('/dashboard/settings?again=1#account')
    expect(signedInAgain.headers.getSetCookie().some((c) => c.startsWith('__Host-daybound_reauth_return=;') && c.includes('Max-Age=0'))).toBe(true)
    const session = signedInAgain.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`))!.split(';')[0]!

    // 3. Back on Settings: the notice, and nothing was deleted on the way.
    const page = await w.fetch('/dashboard/settings?again=1', { headers: { cookie: session } })
    const html = await page.text()
    expect(html).toContain('You signed in again.')
    expect(html).not.toContain('data-reauth')
    expect(await count('SELECT COUNT(*) AS n FROM users WHERE id = ?', user.id)).toBe(1)

    // 4. Confirmed again, with the new session's own form token: it works.
    const csrf = /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? ''
    const fresh: Browser = { user, cookie: session, csrf }
    const done = await post(w, '/dashboard/settings/delete-account', fresh, { csrf, confirm_email: user.email })
    expect(done.status).toBe(302)
    expect(await count('SELECT COUNT(*) AS n FROM users WHERE id = ?', user.id)).toBe(0)
  })

  it('only named targets are remembered: a URL in ?again= is ignored, and a plain /login forgets an earlier detour', async () => {
    const w = world()
    for (const again of ['https://evil.test', '//evil.test', '/dashboard/settings/export', 'constructor', '__proto__']) {
      const res = await w.fetch(`/login?again=${encodeURIComponent(again)}`)
      expect(res.status).toBe(200)
      const set = res.headers.getSetCookie().find((c) => c.startsWith('__Host-daybound_reauth_return=')) ?? ''
      expect(set).toContain('Max-Age=0')
      expect(await res.text()).not.toContain('Confirm it&rsquo;s you')
    }
    const plain = await w.fetch('/login')
    expect(plain.headers.getSetCookie().find((c) => c.startsWith('__Host-daybound_reauth_return='))).toContain('Max-Age=0')
  })
})

// ---------------------------------------------------------------------------
// End all access
// ---------------------------------------------------------------------------

describe('end all access', () => {
  async function everything(w: World, user: User) {
    const repos = w.ports.repositories({ consistency: 'bookmark' })
    const key = await createApiKey({ repos, crypto: w.ports.crypto }, { userId: user.id, name: 'k', scopes: ['read'], now: Date.now() })
    // A connected app, the whole way: consent, then the code exchanged for tokens.
    const cid = await registerClient(w)
    const approver = await signedIn(w, user)
    const back = new URL((await w.fetch('/oauth/authorize', approveForm(approver, await authorizeParams(cid)))).headers.get('location')!)
    const tokenRes = await w.fetch('/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '10.9.8.7' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code: back.searchParams.get('code')!, client_id: cid, redirect_uri: REDIRECT, code_verifier: VERIFIER, resource: RESOURCE }).toString(),
    })
    expect(tokenRes.status).toBe(200)
    const access = String(((await tokenRes.json()) as Record<string, unknown>)['access_token'])
    // A second, unused authorization code.
    await w.fetch('/oauth/authorize', approveForm(approver, await authorizeParams(cid)))
    return { rawKey: key.raw, access }
  }

  async function apiWorks(w: World, bearer: string): Promise<boolean> {
    const res = await w.fetch('/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    })
    return res.status === 200
  }

  it('an old session ends nothing and is sent to sign in again', async () => {
    const w = world()
    const user = await seedUser(w)
    const { rawKey, access } = await everything(w, user)
    const stale = await signedIn(w, user, STALE)
    const res = await post(w, '/dashboard/settings/end-all-access', stale, { csrf: stale.csrf })
    sentToSignInAgain(res, 'account')
    expect(await apiWorks(w, rawKey)).toBe(true)
    expect(await apiWorks(w, access)).toBe(true)
    expect(await count('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', user.id)).toBe(2)
  })

  it('needs the form token', async () => {
    const w = world()
    const user = await seedUser(w)
    const fresh = await signedIn(w, user)
    expect((await post(w, '/dashboard/settings/end-all-access', fresh, { csrf: 'forged' })).status).toBe(403)
    expect(await count('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', user.id)).toBe(1)
  })

  it('a fresh session ends every session, every API key, every app grant and pending code — of this account only', async () => {
    const w = world()
    const user = await seedUser(w)
    const other = await seedUser(w)
    const mine = await everything(w, user)
    const theirs = await everything(w, other)
    const elsewhere = await signedIn(w, user, 3 * 24 * 60 * 60 * 1000) // another device, signed in days ago
    const fresh = await signedIn(w, user)

    const res = await post(w, '/dashboard/settings/end-all-access', fresh, { csrf: fresh.csrf })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/login')
    expect(res.headers.getSetCookie().some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=;`) && c.includes('Max-Age=0'))).toBe(true)

    // Sessions: this browser and the other device.
    for (const b of [fresh, elsewhere]) {
      const page = await w.fetch('/dashboard', { headers: { cookie: b.cookie } })
      expect(page.status).toBe(302)
      expect(page.headers.get('location')).toBe('/login')
    }
    // API key and app grant.
    expect(await apiWorks(w, mine.rawKey)).toBe(false)
    expect(await apiWorks(w, mine.access)).toBe(false)
    for (const table of ['sessions', 'api_keys', 'oauth_grants', 'oauth_codes']) {
      expect(await count(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`, user.id)).toBe(0)
    }
    // The account, its passkey route and the other account are untouched.
    expect(await count('SELECT COUNT(*) AS n FROM users WHERE id = ?', user.id)).toBe(1)
    expect(await apiWorks(w, theirs.rawKey)).toBe(true)
    expect(await apiWorks(w, theirs.access)).toBe(true)
    expect(await count('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', other.id)).toBeGreaterThan(0)
  })

  it('Settings explains each control and offers the emergency button', async () => {
    const w = world()
    const user = await seedUser(w)
    const html = await (await w.fetch('/dashboard/settings', { headers: { cookie: (await signedIn(w, user)).cookie } })).text()
    expect(html).toContain('data-access-controls')
    expect(html).toContain('Sign out everywhere ends every browser sign-in')
    expect(html).toContain('API keys and connected apps keep working until you revoke them')
    expect(html).toContain('action="/dashboard/settings/end-all-access"')
    expect(html).toContain('End all access')
  })

  it('plain "Sign out everywhere" still needs no recent sign-in and leaves keys and apps alone', async () => {
    const w = world()
    const user = await seedUser(w)
    const { rawKey, access } = await everything(w, user)
    const stale = await signedIn(w, user, STALE)
    const res = await post(w, '/logout/everywhere', stale, { csrf: stale.csrf })
    expect(res.status).toBe(302)
    expect(await count('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', user.id)).toBe(0)
    expect(await apiWorks(w, rawKey)).toBe(true)
    expect(await apiWorks(w, access)).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// Report-only script policy
// ---------------------------------------------------------------------------

describe('script policy (report-only)', () => {
  it('HTML pages carry it as Report-Only; the enforced framing policy is unchanged', async () => {
    const w = world()
    const login = await w.fetch('/login')
    expect(login.headers.get('content-security-policy-report-only')).toBe(SCRIPT_POLICY_REPORT_ONLY)
    expect(login.headers.get('content-security-policy')).toBe("frame-ancestors 'none'")
    expect(login.headers.get('x-frame-options')).toBe('DENY')
    expect(SCRIPT_POLICY_REPORT_ONLY).toContain("script-src 'self'")
    expect(SCRIPT_POLICY_REPORT_ONLY).not.toContain('frame-ancestors')
  })

  it('the public booking page stays embeddable on any site', async () => {
    const w = world()
    const user = await seedUser(w)
    await env.DB.prepare(
      `INSERT INTO event_types
       (id,owner_user_id,owner_team_id,scheduling_type,slug,title,description,duration_minutes,
        slot_interval_minutes,buffer_before_minutes,buffer_after_minutes,min_notice_minutes,
        max_horizon_days,max_per_day,location_type,location_value,questions_json,active,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(`et_rs_${uniq()}`, user.id, null, 'personal', 'intro', 'Intro call', '', 30, null, 0, 0, 0, 60, null, 'phone', null, '[]', 1, Date.now()).run()
    const res = await w.fetch(`/${user.slug}/intro`)
    expect(res.status).toBe(200)
    expect(res.headers.get('x-frame-options')).toBeNull()
    expect(res.headers.get('content-security-policy') ?? '').not.toContain('frame-ancestors')
    expect(res.headers.get('content-security-policy-report-only')).toBe(SCRIPT_POLICY_REPORT_ONLY)
    const embed = await w.fetch('/embed.js')
    expect(embed.status).toBe(200)
    expect(embed.headers.get('x-frame-options')).toBeNull()
    expect(embed.headers.get('content-security-policy-report-only')).toBeNull()
  })

  it('JSON responses do not carry it', async () => {
    const w = world()
    const res = await w.fetch('/.well-known/oauth-authorization-server')
    expect(res.headers.get('content-security-policy-report-only')).toBeNull()
  })
})
