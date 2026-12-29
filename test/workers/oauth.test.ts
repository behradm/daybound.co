/**
 * OAuth 2.1 for MCP connectors (pt4): metadata, registration, consent,
 * code exchange with PKCE, refresh rotation with replay detection,
 * revocation, and using the token on /mcp — through the real router and the
 * real D1 schema.
 */

import { beforeAll, describe, expect, it } from 'vitest'
import { applyD1Migrations, env } from 'cloudflare:test'
import { buildPorts, type Env } from '../../src/index.js'
import { createSlotService } from '../../src/engine.js'
import { createEnvOAuthCredentials } from '../../src/adapters/oauth.js'
import { buildRouter } from '../../src/http/router.js'
import { createApiKey } from '../../src/core/domain/auth-flows.js'
import { SESSION_ABSOLUTE_TTL_MS, SESSION_COOKIE_NAME, SESSION_TTL_MS } from '../../src/core/domain/auth-service.js'
import { oauthReturnPath, redirectUriAllowed, s256 } from '../../src/core/domain/oauth.js'
import { createFakeEmailSender, type FakeEmailSender } from '../../src/testing/fakes.js'
import type { EnginePorts } from '../../src/ports.js'
import type { User } from '../../src/core/domain/types.js'

const BASE = 'https://punctual.test'
const RESOURCE = `${BASE}/mcp`
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'
const VERIFIER = 'a'.repeat(20) + '-._~' + 'Zz09'.repeat(6)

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
    BASE_URL: BASE,
    ENCRYPTION_KEY_V1: keyMaterial(1),
    SIGNING_KEY: keyMaterial(9),
  } as Env)
  return { ...ports, email: createFakeEmailSender(), config: { ...ports.config, ...overrides } }
}

let n = 0
const uniq = () => `${Date.now().toString(36)}${++n}`

interface World {
  ports: EnginePorts
  fetch: (path: string, init?: RequestInit) => Promise<Response>
}

function world(overrides: Partial<EnginePorts['config']> = {}): World {
  const ports = testPorts(overrides)
  const app = buildRouter(ports, createSlotService(ports))
  return { ports, fetch: async (path, init) => app.fetch(new Request(`${BASE}${path}`, init), env) }
}

async function seedUser(ports: EnginePorts): Promise<{ user: User; cookie: string }> {
  const id = uniq()
  const repos = ports.repositories({ consistency: 'bookmark' })
  const user = await repos.users.create({
    id: `usr_o_${id}`,
    email: `o${id}@punctual.test`,
    name: `Owner ${id}`,
    tz: 'UTC',
    slug: `o${id}`,
    avatarKey: null,
    company: null,
    jobTitle: null,
    companyUrl: null,
    role: 'member',
  })
  if (!user) throw new Error('seed collided')
  const token = ports.crypto.randomToken(32)
  const now = Date.now()
  await env.DB.prepare(
    'INSERT INTO sessions (id_hash,user_id,expires_at,absolute_expires_at,bookmark,created_at) VALUES (?,?,?,?,?,?)',
  )
    .bind(await ports.crypto.hash(token), user.id, now + SESSION_TTL_MS, now + SESSION_ABSOLUTE_TTL_MS, null, now)
    .run()
  return { user, cookie: `${SESSION_COOKIE_NAME}=${token}` }
}

async function register(w: World, body: unknown = { client_name: 'Claude', redirect_uris: [REDIRECT] }): Promise<Response> {
  return w.fetch('/oauth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': `10.0.${n % 250}.${(n * 7) % 250}` },
    body: JSON.stringify(body),
  })
}

async function clientId(w: World, name = 'Claude', redirects = [REDIRECT]): Promise<string> {
  const res = await register(w, { client_name: name, redirect_uris: redirects })
  expect(res.status).toBe(201)
  return ((await res.json()) as { client_id: string }).client_id
}

function authorizeQuery(cid: string, extra: Record<string, string | null> = {}): string {
  const p: Record<string, string | null> = {
    response_type: 'code',
    client_id: cid,
    redirect_uri: REDIRECT,
    state: 'st-123',
    scope: 'read write',
    resource: RESOURCE,
    code_challenge_method: 'S256',
    ...extra,
  }
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(p)) if (v !== null) q.set(k, v)
  return `/oauth/authorize?${q.toString()}`
}

async function consentFields(w: World, cid: string, cookie: string, extra: Record<string, string | null> = {}) {
  const res = await w.fetch(authorizeQuery(cid, { code_challenge: await s256(VERIFIER), ...extra }), { headers: { cookie } })
  expect(res.status).toBe(200)
  const html = await res.text()
  const fields: Record<string, string> = {}
  for (const m of html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)) {
    fields[m[1]!] = m[2]!.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  }
  return { html, fields }
}

async function approve(w: World, cid: string, cookie: string, access: 'read' | 'write' = 'write', extra: Record<string, string | null> = {}): Promise<URL> {
  const { fields } = await consentFields(w, cid, cookie, extra)
  const form = new URLSearchParams({ ...fields, access, decision: 'approve' })
  const res = await w.fetch('/oauth/authorize', {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  })
  expect(res.status).toBe(302)
  return new URL(res.headers.get('location')!)
}

async function token(w: World, body: Record<string, string>): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await w.fetch('/oauth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '10.9.9.9' },
    body: new URLSearchParams(body).toString(),
  })
  return { status: res.status, json: (await res.json()) as Record<string, unknown> }
}

async function connect(w: World, access: 'read' | 'write' = 'write') {
  const { user, cookie } = await seedUser(w.ports)
  const cid = await clientId(w)
  const back = await approve(w, cid, cookie, access)
  const t = await token(w, {
    grant_type: 'authorization_code',
    code: back.searchParams.get('code')!,
    client_id: cid,
    redirect_uri: REDIRECT,
    code_verifier: VERIFIER,
    resource: RESOURCE,
  })
  expect(t.status).toBe(200)
  return { user, cookie, cid, access: String(t.json['access_token']), refresh: String(t.json['refresh_token']), scope: String(t.json['scope']) }
}

async function mcp(w: World, bearer: string | null, method: string, params: unknown = {}) {
  const res = await w.fetch('/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  return { res, body: (await res.json()) as { result?: Record<string, unknown>; error?: { code: number; message: string } } }
}

// ---------------------------------------------------------------------------

describe('discovery', () => {
  it('serves protected-resource metadata at both well-known paths, naming this server as the authorization server', async () => {
    const w = world()
    for (const path of ['/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource']) {
      const res = await w.fetch(path)
      expect(res.status).toBe(200)
      const prm = (await res.json()) as Record<string, unknown>
      expect(prm['resource']).toBe(RESOURCE)
      expect(prm['authorization_servers']).toEqual([BASE])
      expect(prm['scopes_supported']).toEqual(['read', 'write'])
    }
  })

  it('serves authorization-server metadata with PKCE S256, public clients, registration and iss', async () => {
    const w = world()
    const as = (await (await w.fetch('/.well-known/oauth-authorization-server')).json()) as Record<string, unknown>
    expect(as['issuer']).toBe(BASE)
    expect(as['authorization_endpoint']).toBe(`${BASE}/oauth/authorize`)
    expect(as['token_endpoint']).toBe(`${BASE}/oauth/token`)
    expect(as['registration_endpoint']).toBe(`${BASE}/oauth/register`)
    expect(as['code_challenge_methods_supported']).toEqual(['S256'])
    expect(as['token_endpoint_auth_methods_supported']).toEqual(['none'])
    expect(as['grant_types_supported']).toEqual(['authorization_code', 'refresh_token'])
    expect(as['authorization_response_iss_parameter_supported']).toBe(true)
  })

  it('answers /mcp without credentials with a 401 that points at the metadata', async () => {
    const w = world()
    const { res, body } = await mcp(w, null, 'initialize', { protocolVersion: '2025-11-25' })
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toBe(
      `Bearer realm="daybound", resource_metadata="${BASE}/.well-known/oauth-protected-resource/mcp", scope="read write"`,
    )
    expect(body.error?.message).toContain('OAuth')
  })
})

describe('Microsoft publisher domain file', () => {
  const PATH = '/.well-known/microsoft-identity-association.json'

  it('names the configured Microsoft app as JSON and never the secret', async () => {
    const ports = testPorts()
    const oauth = createEnvOAuthCredentials({ MICROSOFT_CLIENT_ID: 'ms-app-id', MICROSOFT_CLIENT_SECRET: 'ms-secret' }, BASE)
    const withMicrosoft = { ...ports, oauth }
    const app = buildRouter(withMicrosoft, createSlotService(withMicrosoft))
    const res = await app.fetch(new Request(`${BASE}${PATH}`), env)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toMatch(/^application\/json(; charset=utf-8)?$/i)
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({ associatedApplications: [{ applicationId: 'ms-app-id' }] })
    expect(text).not.toContain('ms-secret')
  })

  it('is a 404 when no Microsoft app is configured', async () => {
    const w = world()
    expect((await w.fetch(PATH)).status).toBe(404)
  })
})

describe('registration', () => {
  it('registers a public client and returns its id', async () => {
    const w = world()
    const res = await register(w)
    expect(res.status).toBe(201)
    const c = (await res.json()) as Record<string, unknown>
    expect(String(c['client_id'])).toMatch(/^dbc_/)
    expect(c['token_endpoint_auth_method']).toBe('none')
    expect(c['redirect_uris']).toEqual([REDIRECT])
  })

  it('refuses unsafe or malformed redirect URIs and bodies', async () => {
    const w = world()
    for (const bad of ['http://evil.example/cb', 'javascript:alert(1)', 'https://x.example/cb#frag', 'https://u:p@x.example/cb', 'not a url']) {
      const res = await register(w, { client_name: 'x', redirect_uris: [bad] })
      expect(res.status, bad).toBe(400)
      expect(((await res.json()) as Record<string, unknown>)['error']).toBe('invalid_redirect_uri')
    }
    expect((await register(w, { client_name: 'x', redirect_uris: [] })).status).toBe(400)
    expect((await register(w, { client_name: 'x', redirect_uris: [REDIRECT], grant_types: ['client_credentials'] })).status).toBe(400)
    const notJson = await w.fetch('/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'nope' })
    expect(notJson.status).toBe(400)
    // http on loopback is how desktop clients receive the code.
    expect((await register(w, { client_name: 'cli', redirect_uris: ['http://127.0.0.1:33418/callback'] })).status).toBe(201)
  })

  it('limits registrations per network', async () => {
    const w = world({ rateLimits: { 'oauth:register:ip': { limit: 1, windowSeconds: 3600 } } })
    const headers = { 'content-type': 'application/json', 'cf-connecting-ip': `10.77.${n % 250}.1` }
    const body = JSON.stringify({ client_name: 'x', redirect_uris: [REDIRECT] })
    expect((await w.fetch('/oauth/register', { method: 'POST', headers, body })).status).toBe(201)
    expect((await w.fetch('/oauth/register', { method: 'POST', headers, body })).status).toBe(429)
  })
})

describe('authorize', () => {
  it('never redirects for an unknown client or an unregistered redirect URI', async () => {
    const w = world()
    const { cookie } = await seedUser(w.ports)
    const cid = await clientId(w)
    const challenge = await s256(VERIFIER)
    for (const path of [
      authorizeQuery('dbc_nope', { code_challenge: challenge }),
      authorizeQuery(cid, { code_challenge: challenge, redirect_uri: 'https://evil.example/steal' }),
      authorizeQuery(cid, { code_challenge: challenge, redirect_uri: `${REDIRECT}/extra` }),
      authorizeQuery(cid, { code_challenge: challenge, redirect_uri: null }),
    ]) {
      const res = await w.fetch(path, { headers: { cookie } })
      expect(res.status, path).toBe(400)
      expect(res.headers.get('location')).toBeNull()
    }
  })

  it('sends other request errors back to the app with state and iss', async () => {
    const w = world()
    const cid = await clientId(w)
    const cases: Array<[Record<string, string | null>, string]> = [
      [{ code_challenge: null }, 'invalid_request'],
      [{ code_challenge: await s256(VERIFIER), code_challenge_method: 'plain' }, 'invalid_request'],
      [{ code_challenge: await s256(VERIFIER), response_type: 'token' }, 'unsupported_response_type'],
      [{ code_challenge: await s256(VERIFIER), resource: 'https://other.example/mcp' }, 'invalid_target'],
    ]
    for (const [extra, error] of cases) {
      const res = await w.fetch(authorizeQuery(cid, extra))
      expect(res.status).toBe(302)
      const to = new URL(res.headers.get('location')!)
      expect(`${to.origin}${to.pathname}`).toBe(REDIRECT)
      expect(to.searchParams.get('error')).toBe(error)
      expect(to.searchParams.get('state')).toBe('st-123')
      expect(to.searchParams.get('iss')).toBe(BASE)
    }
  })

  it('sends a signed-out visitor to sign in, and back to the same request after', async () => {
    const w = world()
    const { user } = await seedUser(w.ports)
    const cid = await clientId(w)
    const path = authorizeQuery(cid, { code_challenge: await s256(VERIFIER) })
    const res = await w.fetch(path)
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/login')
    const setCookie = res.headers.get('set-cookie') ?? ''
    const returnCookie = /(__Host-daybound_oauth_return=[^;]+)/.exec(setCookie)?.[1]
    expect(returnCookie).toBeTruthy()

    // The real sign-in: request a link, open it, confirm.
    await w.fetch('/login', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '10.5.5.5' },
      body: new URLSearchParams({ email: user.email }).toString(),
    })
    const mail = [...(w.ports.email as FakeEmailSender).sent].reverse().find((m) => m.to === user.email)
    const link = /\/auth\/callback\?token=([^\s"&]+)/.exec(mail?.text ?? '')?.[1]
    expect(link).toBeTruthy()
    const confirm = await w.fetch(`/auth/callback?token=${link}`)
    const signin = /(__Host-daybound_signin=[^;]+)/.exec(confirm.headers.get('set-cookie') ?? '')?.[1]
    const nonce = /name="nonce" value="([^"]+)"/.exec(await confirm.text())?.[1]
    const done = await w.fetch('/auth/callback', {
      method: 'POST',
      headers: { cookie: `${signin}; ${returnCookie}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: decodeURIComponent(link!), nonce: nonce! }).toString(),
    })
    expect(done.status).toBe(302)
    expect(done.headers.get('location')).toBe(path)
  })

  it('only follows a return path that restarts the authorize step on this site', () => {
    expect(oauthReturnPath(encodeURIComponent('/oauth/authorize?client_id=x'))).toBe('/oauth/authorize?client_id=x')
    for (const bad of ['https://evil.example/oauth/authorize?x', '//evil.example/oauth/authorize?', '/dashboard', '/oauth/authorize?a=\r\nb', '/oauth/authorize?\\evil', '%E0%A4%A']) {
      expect(oauthReturnPath(encodeURIComponent(bad)), bad).toBeNull()
    }
    expect(oauthReturnPath('%E0%A4%A')).toBeNull()
  })

  it('escapes the app name on the consent screen and names the redirect host', async () => {
    const w = world()
    const { cookie } = await seedUser(w.ports)
    const cid = await clientId(w, '<script>alert(1)</script> "Claude"')
    const { html } = await consentFields(w, cid, cookie)
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('claude.ai')
    expect(html).toContain('value="write" checked')
    expect(html).toContain('value="read"')
  })

  it('offers read only when the app asked for read only', async () => {
    const w = world()
    const { cookie } = await seedUser(w.ports)
    const cid = await clientId(w)
    const { html } = await consentFields(w, cid, cookie, { scope: 'read' })
    expect(html).not.toContain('value="write"')
  })

  it('refuses a consent POST without the CSRF token, and Cancel returns access_denied', async () => {
    const w = world()
    const { cookie } = await seedUser(w.ports)
    const cid = await clientId(w)
    const { fields } = await consentFields(w, cid, cookie)
    const noCsrf = { ...fields, csrf: 'forged', decision: 'approve', access: 'write' }
    const forged = await w.fetch('/oauth/authorize', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(noCsrf).toString(),
    })
    expect(forged.status).toBe(403)
    expect(forged.headers.get('location')).toBeNull()

    const denied = await w.fetch('/oauth/authorize', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...fields, decision: 'deny' }).toString(),
    })
    const to = new URL(denied.headers.get('location')!)
    expect(to.searchParams.get('error')).toBe('access_denied')
    expect(to.searchParams.get('code')).toBeNull()
    expect(to.searchParams.get('iss')).toBe(BASE)
  })

  it('lets a loopback redirect change only its port', () => {
    const reg = ['http://127.0.0.1:33418/callback', 'https://app.example/cb']
    expect(redirectUriAllowed(reg, 'http://127.0.0.1:5555/callback')).toBe(true)
    expect(redirectUriAllowed(reg, 'http://127.0.0.1:5555/other')).toBe(false)
    expect(redirectUriAllowed(reg, 'http://localhost:5555/callback')).toBe(false)
    expect(redirectUriAllowed(reg, 'https://app.example:8443/cb')).toBe(false)
    expect(redirectUriAllowed(reg, 'https://app.example/cb')).toBe(true)
  })
})

describe('tokens', () => {
  it('exchanges a code once, with the right verifier, client and redirect', async () => {
    const w = world()
    const { cookie } = await seedUser(w.ports)
    const cid = await clientId(w)
    const other = await clientId(w, 'Other')
    const back = await approve(w, cid, cookie)
    expect(back.searchParams.get('state')).toBe('st-123')
    expect(back.searchParams.get('iss')).toBe(BASE)
    const code = back.searchParams.get('code')!
    const ok = { grant_type: 'authorization_code', code, client_id: cid, redirect_uri: REDIRECT, code_verifier: VERIFIER, resource: RESOURCE }

    // A wrong check still spends the code, so each case gets a fresh one.
    const fresh = async () => (await approve(w, cid, cookie)).searchParams.get('code')!
    expect((await token(w, { ...ok, code: await fresh(), code_verifier: 'b'.repeat(43) })).json['error']).toBe('invalid_grant')
    expect((await token(w, { ...ok, code: await fresh(), client_id: other })).json['error']).toBe('invalid_grant')
    expect((await token(w, { ...ok, code: await fresh(), redirect_uri: `${REDIRECT}?x=1` })).json['error']).toBe('invalid_grant')
    expect((await token(w, { ...ok, code: await fresh(), resource: 'https://other.example/mcp' })).json['error']).toBe('invalid_target')
    expect((await token(w, { ...ok, client_id: 'dbc_unknown' })).status).toBe(401)
    expect((await token(w, { ...ok, grant_type: 'client_credentials' })).json['error']).toBe('unsupported_grant_type')

    const t = await token(w, ok)
    expect(t.status).toBe(200)
    expect(String(t.json['access_token'])).toMatch(/^dbo_at_/)
    expect(String(t.json['refresh_token'])).toMatch(/^dbo_rt_/)
    expect(t.json['expires_in']).toBe(3600)
    expect(t.json['scope']).toBe('read write')
    const again = await token(w, ok)
    expect(again.status).toBe(400)
    expect(again.json['error']).toBe('invalid_grant')
  })

  it('stores only hashes of codes and tokens', async () => {
    const w = world()
    const c = await connect(w)
    const rows = await env.DB.prepare('SELECT * FROM oauth_grants WHERE user_id = ?').bind(c.user.id).all<Record<string, unknown>>()
    expect(rows.results).toHaveLength(1)
    const flat = JSON.stringify(rows.results)
    expect(flat).not.toContain(c.access)
    expect(flat).not.toContain(c.refresh)
    expect(rows.results[0]!['access_hash']).toBe(await w.ports.crypto.hash(c.access))
  })

  it('rotates refresh tokens, and a replayed old one ends the connection', async () => {
    const w = world()
    const c = await connect(w)
    const r1 = await token(w, { grant_type: 'refresh_token', refresh_token: c.refresh, client_id: c.cid })
    expect(r1.status).toBe(200)
    const access2 = String(r1.json['access_token'])
    expect(access2).not.toBe(c.access)
    expect((await mcp(w, c.access, 'tools/list')).res.status).toBe(401)
    expect((await mcp(w, access2, 'tools/list')).res.status).toBe(200)

    // Wrong client cannot use it.
    const other = await clientId(w, 'Other')
    expect((await token(w, { grant_type: 'refresh_token', refresh_token: String(r1.json['refresh_token']), client_id: other })).json['error']).toBe('invalid_grant')

    // The first refresh token, again: someone has a copy. Everything stops.
    const replay = await token(w, { grant_type: 'refresh_token', refresh_token: c.refresh, client_id: c.cid })
    expect(replay.json['error']).toBe('invalid_grant')
    expect((await mcp(w, access2, 'tools/list')).res.status).toBe(401)
    expect((await token(w, { grant_type: 'refresh_token', refresh_token: String(r1.json['refresh_token']), client_id: c.cid })).json['error']).toBe('invalid_grant')
  })

  it('a replay of ANY earlier refresh token ends the connection, however many rotations ago', async () => {
    const w = world()
    const c = await connect(w)
    let refresh = c.refresh
    let access = c.access
    for (let i = 0; i < 4; i++) {
      const r = await token(w, { grant_type: 'refresh_token', refresh_token: refresh, client_id: c.cid })
      expect(r.status).toBe(200)
      refresh = String(r.json['refresh_token'])
      access = String(r.json['access_token'])
    }
    expect((await mcp(w, access, 'tools/list')).res.status).toBe(200)
    // The very first refresh token, four rotations later.
    expect((await token(w, { grant_type: 'refresh_token', refresh_token: c.refresh, client_id: c.cid })).json['error']).toBe('invalid_grant')
    expect((await mcp(w, access, 'tools/list')).res.status).toBe(401)
    expect((await token(w, { grant_type: 'refresh_token', refresh_token: refresh, client_id: c.cid })).json['error']).toBe('invalid_grant')
    const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM oauth_spent_refresh_tokens s LEFT JOIN oauth_grants g ON g.id = s.grant_id WHERE g.id IS NULL').first<{ n: number }>()
    expect(left?.n).toBe(0)
  })

  it('revokes through /oauth/revoke', async () => {
    const w = world()
    const c = await connect(w)
    const res = await w.fetch('/oauth/revoke', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: c.refresh, client_id: c.cid }).toString(),
    })
    expect(res.status).toBe(200)
    expect((await mcp(w, c.access, 'tools/list')).res.status).toBe(401)
  })
})

describe('using the token', () => {
  it('acts as the user with the scopes they approved', async () => {
    const w = world()
    const c = await connect(w)
    const profile = await mcp(w, c.access, 'tools/call', { name: 'get_profile', arguments: {} })
    expect(profile.res.status).toBe(200)
    const content = profile.body.result?.['content'] as Array<{ text: string }>
    expect(JSON.parse(content[0]!.text)['email']).toBe(c.user.email)
    const tools = (await mcp(w, c.access, 'tools/list')).body.result?.['tools'] as Array<{ name: string }>
    expect(tools.map((t) => t.name)).toContain('update_profile')
  })

  it('a read-only approval cannot call a write tool', async () => {
    const w = world()
    const c = await connect(w, 'read')
    expect(c.scope).toBe('read')
    const tools = (await mcp(w, c.access, 'tools/list')).body.result?.['tools'] as Array<{ name: string }>
    expect(tools.map((t) => t.name)).not.toContain('update_profile')
    const write = await mcp(w, c.access, 'tools/call', { name: 'update_profile', arguments: { name: 'Hijack' } })
    expect(write.res.status).toBe(403)
    const user = await w.ports.repositories({ consistency: 'bookmark' }).users.byId(c.user.id)
    expect(user?.name).toBe(c.user.name)
  })

  it('is refused when expired, for another audience, or on the REST API', async () => {
    const w = world()
    const c = await connect(w)
    const rest = await w.fetch('/api/v1/event-types', { headers: { authorization: `Bearer ${c.access}` } })
    expect(rest.status).toBe(401)

    await env.DB.prepare('UPDATE oauth_grants SET resource = ? WHERE user_id = ?').bind('https://other.example/mcp', c.user.id).run()
    expect((await mcp(w, c.access, 'tools/list')).res.status).toBe(401)
    await env.DB.prepare('UPDATE oauth_grants SET resource = ?, access_expires_at = ? WHERE user_id = ?').bind(RESOURCE, Date.now() - 1, c.user.id).run()
    expect((await mcp(w, c.access, 'tools/list')).res.status).toBe(401)
    // An expired access token does not stop a refresh.
    expect((await token(w, { grant_type: 'refresh_token', refresh_token: c.refresh, client_id: c.cid })).status).toBe(200)
  })

  it('reads the token from the primary, not from a possibly stale read replica', async () => {
    const w = world()
    const c = await connect(w)
    // From here on, any OAuth or user read through an unconstrained (replica)
    // session fails the test. tools/list is a read-only call, so its own
    // session IS unconstrained — the token check must not use it.
    const real = w.ports.repositories
    const scopes: string[] = []
    w.ports.repositories = (scope) => {
      scopes.push(scope.consistency)
      const repos = real(scope)
      if (scope.consistency !== 'unconstrained') return repos
      const refuse = () => {
        throw new Error('OAuth token read from an unconstrained session')
      }
      return {
        ...repos,
        oauth: new Proxy(repos.oauth, { get: () => refuse }),
        users: { ...repos.users, byId: refuse },
      }
    }
    try {
      const listed = await mcp(w, c.access, 'tools/list')
      expect(listed.res.status).toBe(200)
      expect(scopes).toContain('unconstrained')
      expect(scopes).toContain('bookmark')
    } finally {
      w.ports.repositories = real
    }
  })

  it('API keys are read from the primary too, on the REST API and on /mcp', async () => {
    const w = world()
    const { user } = await seedUser(w.ports)
    const key = await createApiKey({ repos: w.ports.repositories({ consistency: 'bookmark' }), crypto: w.ports.crypto }, { userId: user.id, name: 'k', scopes: ['read'], now: Date.now() })
    // GET /api/v1/… and a read-only MCP call run on an unconstrained (replica)
    // session; the key check must not use it.
    const real = w.ports.repositories
    const scopes: string[] = []
    w.ports.repositories = (scope) => {
      scopes.push(scope.consistency)
      const repos = real(scope)
      if (scope.consistency !== 'unconstrained') return repos
      const refuse = () => {
        throw new Error('API key read from an unconstrained session')
      }
      return { ...repos, apiKeys: new Proxy(repos.apiKeys, { get: () => refuse }), users: { ...repos.users, byId: refuse } }
    }
    try {
      const rest = await w.fetch('/api/v1/event-types', { headers: { authorization: `Bearer ${key.raw}` } })
      expect(rest.status).toBe(200)
      expect((await mcp(w, key.raw, 'tools/list')).res.status).toBe(200)
      expect(scopes).toContain('unconstrained')
    } finally {
      w.ports.repositories = real
    }
  })

  it('API keys keep working on /mcp', async () => {
    const w = world()
    const { user } = await seedUser(w.ports)
    const key = await createApiKey({ repos: w.ports.repositories({ consistency: 'bookmark' }), crypto: w.ports.crypto }, { userId: user.id, name: 'k', scopes: ['read'], now: Date.now() })
    expect((await mcp(w, key.raw, 'tools/list')).res.status).toBe(200)
  })
})

describe('dashboard: connected apps', () => {
  it('lists the app and disconnects it; another user cannot', async () => {
    const w = world()
    const c = await connect(w)
    const page = await w.fetch('/dashboard/api-keys', { headers: { cookie: c.cookie } })
    const html = await page.text()
    expect(html).toContain('Connected apps')
    expect(html).toContain('Claude')
    expect(html).toContain('read and change')
    const csrf = /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? ''
    const grantId = /\/dashboard\/api-keys\/apps\/([^/]+)\/delete/.exec(html)?.[1] ?? ''
    expect(grantId).not.toBe('')

    const intruder = await seedUser(w.ports)
    const intruderPage = await (await w.fetch('/dashboard/api-keys', { headers: { cookie: intruder.cookie } })).text()
    expect(intruderPage).not.toContain('Connected apps')
    const intruderCsrf = /name="csrf" value="([^"]+)"/.exec(intruderPage)?.[1] ?? ''
    const stolen = await w.fetch(`/dashboard/api-keys/apps/${grantId}/delete`, {
      method: 'POST',
      headers: { cookie: intruder.cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrf: intruderCsrf }).toString(),
    })
    expect(stolen.status).toBe(404)
    expect((await mcp(w, c.access, 'tools/list')).res.status).toBe(200)

    const res = await w.fetch(`/dashboard/api-keys/apps/${grantId}/delete`, {
      method: 'POST',
      headers: { cookie: c.cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrf }).toString(),
    })
    expect(res.status).toBe(302)
    expect((await mcp(w, c.access, 'tools/list')).res.status).toBe(401)
    expect((await token(w, { grant_type: 'refresh_token', refresh_token: c.refresh, client_id: c.cid })).json['error']).toBe('invalid_grant')
  })
})
