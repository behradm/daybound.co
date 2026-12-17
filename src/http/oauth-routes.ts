/**
 * OAuth 2.1 endpoints for the MCP server (pt4), so a Claude or ChatGPT
 * connector can connect with a Daybound sign-in instead of a pasted key.
 *
 *   GET  /.well-known/oauth-protected-resource[/mcp]   RFC 9728 metadata
 *   GET  /.well-known/oauth-authorization-server       RFC 8414 metadata
 *   POST /oauth/register                               RFC 7591 registration
 *   GET  /oauth/authorize                              consent screen
 *   POST /oauth/authorize                              approve / cancel
 *   POST /oauth/token                                  code → tokens, refresh
 *   POST /oauth/revoke                                 RFC 7009
 *
 * The rules live in core/domain/oauth.ts; this file is the HTTP around them.
 *
 * Never redirected: a request whose client or redirect URI cannot be
 * trusted. Those get an error page here, because sending the browser to an
 * unregistered address is exactly the open redirect OAuth must not have.
 * Every other error goes back to the app's redirect URI as OAuth says.
 */

import { Hono, type Context } from 'hono'
import type { EnginePorts } from '../ports.js'
import type { Session, User } from '../core/domain/types.js'
import { csrfTokenFor, hasRecentSignIn, sessionCookieNamesToRead, verifyCsrf } from '../core/domain/auth-service.js'
import { validateSession } from '../core/domain/auth-flows.js'
import {
  AUTH_CODE_TTL_MS,
  CLIENT_ID_PREFIX,
  MAX_CLIENT_NAME,
  MAX_REDIRECT_URIS,
  OAUTH_RETURN_COOKIE,
  OAUTH_SCOPES,
  exchangeCode,
  mcpResource,
  oauthIssuer,
  redirectUriAllowed,
  redirectUriProblem,
  refreshGrant,
  requestedScopes,
  revokeToken,
  validCodeChallenge,
} from '../core/domain/oauth.js'
import { limitFor, rateLimitIp } from './abuse-limits.js'
import { flowCookie, flowCookieName, readCookie } from './dashboard-routes.js'
import { CSRF_FIELD } from './pages/dashboard.js'
import { consentPage, oauthErrorPage } from './pages/oauth.js'
import { accessWords, sendAccountChangeAlert } from './security-alerts.js'

/** Registrations per network per hour. A client registers once per install. */
export const OAUTH_REGISTER_IP_LIMIT = { limit: 20, windowSeconds: 3600 }
/** Token calls per network per minute: code exchanges and refreshes. */
export const OAUTH_TOKEN_IP_LIMIT = { limit: 120, windowSeconds: 60 }
/** How long the "come back here after sign-in" cookie lives. */
const RETURN_COOKIE_TTL_S = 30 * 60

type App = Hono<{ Bindings: Record<string, unknown> }>
type Ctx = Context<{ Bindings: Record<string, unknown> }>

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version',
  'access-control-max-age': '86400',
}

const NO_STORE = { 'cache-control': 'no-store', pragma: 'no-cache' }

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...CORS, ...headers },
  })
}

function oauthError(error: string, description: string, status = 400): Response {
  return json({ error, error_description: description }, status, NO_STORE)
}

/** The form (or JSON) body of a token/revoke call as plain strings. */
async function bodyParams(c: Ctx): Promise<Record<string, string>> {
  const type = c.req.header('content-type') ?? ''
  if (type.includes('application/x-www-form-urlencoded') || type.includes('multipart/form-data')) {
    const out: Record<string, string> = {}
    for (const [k, v] of (await c.req.formData()).entries()) if (typeof v === 'string' && !(k in out)) out[k] = v
    return out
  }
  const text = await c.req.text()
  if (type.includes('application/json')) {
    try {
      const v = JSON.parse(text) as unknown
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        return Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === 'string')) as Record<string, string>
      }
    } catch {
      /* fall through: empty */
    }
    return {}
  }
  return Object.fromEntries(new URLSearchParams(text))
}

/** A public client may still send `Authorization: Basic client_id:` — read the id from it. */
function basicClientId(header: string | undefined): string | null {
  const m = /^Basic\s+(.+)$/i.exec(header ?? '')
  if (!m) return null
  try {
    const decoded = atob(m[1]!.trim())
    const id = decoded.split(':')[0] ?? ''
    return id === '' ? null : decodeURIComponent(id)
  } catch {
    return null
  }
}

interface AuthorizeRequest {
  clientId: string
  clientName: string
  redirectUri: string
  state: string | null
  codeChallenge: string
  scopes: string[]
  resource: string
}

type AuthorizeCheck =
  | { kind: 'ok'; req: AuthorizeRequest }
  | { kind: 'page'; message: string }
  | { kind: 'redirect'; location: string }

export function buildOAuthRoutes(ports: EnginePorts): App {
  const app: App = new Hono()
  const base = oauthIssuer(ports.config.baseUrl)
  const resource = mcpResource(ports.config.baseUrl)
  const brandName = ports.config.brandName
  const secureCookies = ports.config.baseUrl.startsWith('https://')
  const returnCookie = flowCookieName(OAUTH_RETURN_COOKIE, secureCookies)
  const hash = (v: string) => ports.crypto.hash(v)

  // -------------------------------------------------------------------------
  // Metadata
  // -------------------------------------------------------------------------

  const protectedResource = () =>
    json({
      resource,
      authorization_servers: [base],
      scopes_supported: [...OAUTH_SCOPES],
      bearer_methods_supported: ['header'],
      resource_name: brandName,
      resource_documentation: `${base}/docs/mcp`,
    })
  // RFC 9728 §3.1: the resource's path goes after the well-known name. The
  // bare one is what clients try when the 401 carries no hint.
  app.get('/.well-known/oauth-protected-resource/mcp', protectedResource)
  app.get('/.well-known/oauth-protected-resource', protectedResource)

  app.get('/.well-known/oauth-authorization-server', () =>
    json({
      issuer: base,
      authorization_endpoint: `${base}/oauth/authorize`,
      token_endpoint: `${base}/oauth/token`,
      registration_endpoint: `${base}/oauth/register`,
      revocation_endpoint: `${base}/oauth/revoke`,
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      scopes_supported: [...OAUTH_SCOPES],
      // Every redirect back carries `iss` (RFC 9207), so a client talking to
      // several servers can tell whose code it holds.
      authorization_response_iss_parameter_supported: true,
      service_documentation: `${base}/docs/mcp`,
    }),
  )

  for (const path of [
    '/.well-known/oauth-protected-resource',
    '/.well-known/oauth-protected-resource/mcp',
    '/.well-known/oauth-authorization-server',
    '/oauth/register',
    '/oauth/token',
    '/oauth/revoke',
  ]) {
    app.options(path, () => new Response(null, { status: 204, headers: CORS }))
  }

  // -------------------------------------------------------------------------
  // Dynamic Client Registration (RFC 7591)
  // -------------------------------------------------------------------------

  app.post('/oauth/register', async (c) => {
    const ip = rateLimitIp(c.req.header('cf-connecting-ip'))
    const limit = limitFor(ports.config, 'oauth:register:ip', OAUTH_REGISTER_IP_LIMIT)
    const gate = await ports.rateLimiter.check('oauth:register:ip', ip, limit.limit, limit.windowSeconds)
    if (!gate.allowed) return oauthError('slow_down', 'Too many registrations from this network. Try again later.', 429)

    let body: Record<string, unknown>
    try {
      const v = (await c.req.json()) as unknown
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object')
      body = v as Record<string, unknown>
    } catch {
      return oauthError('invalid_client_metadata', 'The body must be a JSON object.')
    }

    const uris = body['redirect_uris']
    if (!Array.isArray(uris) || uris.length === 0 || uris.length > MAX_REDIRECT_URIS) {
      return oauthError('invalid_redirect_uri', `redirect_uris must list 1 to ${MAX_REDIRECT_URIS} URLs.`)
    }
    for (const u of uris) {
      const problem = redirectUriProblem(u)
      if (problem) return oauthError('invalid_redirect_uri', `${String(u).slice(0, 200)} ${problem}.`)
    }
    const nameRaw = typeof body['client_name'] === 'string' ? body['client_name'].trim() : ''
    const name = (nameRaw === '' ? 'MCP client' : nameRaw).replace(/\s+/g, ' ').slice(0, MAX_CLIENT_NAME)
    const grantTypes = body['grant_types']
    if (grantTypes !== undefined) {
      if (!Array.isArray(grantTypes) || grantTypes.some((g) => g !== 'authorization_code' && g !== 'refresh_token')) {
        return oauthError('invalid_client_metadata', 'Only the authorization_code and refresh_token grants are supported.')
      }
    }
    const responseTypes = body['response_types']
    if (responseTypes !== undefined && (!Array.isArray(responseTypes) || responseTypes.some((r) => r !== 'code'))) {
      return oauthError('invalid_client_metadata', 'Only response_type "code" is supported.')
    }

    const now = ports.clock.now()
    const id = CLIENT_ID_PREFIX + ports.crypto.randomToken(16)
    const redirectUris = uris.map(String)
    await ports.repositories({ consistency: 'bookmark' }).oauth.createClient({ id, name, redirectUris, createdAt: now })
    // A public client: whatever auth method was asked for, the answer is
    // "none" — RFC 7591 §3.2.1 lets the server replace requested values.
    return json(
      {
        client_id: id,
        client_id_issued_at: Math.floor(now / 1000),
        client_name: name,
        redirect_uris: redirectUris,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      },
      201,
      NO_STORE,
    )
  })

  // -------------------------------------------------------------------------
  // Authorization
  // -------------------------------------------------------------------------

  async function checkAuthorize(get: (name: string) => string | null): Promise<AuthorizeCheck> {
    const clientId = get('client_id') ?? ''
    const redirectUri = get('redirect_uri') ?? ''
    if (clientId === '') return { kind: 'page', message: 'The app did not say who it is (client_id is missing).' }
    const client = await ports.repositories({ consistency: 'bookmark' }).oauth.clientById(clientId)
    if (!client) return { kind: 'page', message: 'This app is not registered here. Remove the connector and add it again.' }
    if (redirectUri === '' || !redirectUriAllowed(client.redirectUris, redirectUri)) {
      return { kind: 'page', message: 'The app asked to send you to an address it did not register, so this request was stopped.' }
    }

    const state = get('state')
    const back = (error: string, description: string): AuthorizeCheck => {
      const url = new URL(redirectUri)
      url.searchParams.set('error', error)
      url.searchParams.set('error_description', description)
      if (state !== null) url.searchParams.set('state', state)
      url.searchParams.set('iss', base)
      return { kind: 'redirect', location: url.toString() }
    }
    if (get('response_type') !== 'code') return back('unsupported_response_type', 'response_type must be "code".')
    const codeChallenge = get('code_challenge') ?? ''
    if (!validCodeChallenge(codeChallenge)) return back('invalid_request', 'A PKCE code_challenge is required.')
    if (get('code_challenge_method') !== 'S256') return back('invalid_request', 'code_challenge_method must be S256.')
    const askedResource = get('resource')
    if (askedResource !== null && askedResource !== resource) return back('invalid_target', `resource must be ${resource}.`)

    return {
      kind: 'ok',
      req: {
        clientId,
        clientName: client.name,
        redirectUri,
        state,
        codeChallenge,
        scopes: requestedScopes(get('scope')),
        resource,
      },
    }
  }

  async function currentSession(c: Ctx): Promise<{ session: Session; user: User } | null> {
    const header = c.req.header('cookie')
    let cookie: string | null = null
    for (const name of sessionCookieNamesToRead(secureCookies)) {
      cookie = readCookie(header, name)
      if (cookie) break
    }
    return validateSession(
      { repos: ports.repositories({ consistency: 'bookmark' }), crypto: ports.crypto },
      cookie,
      ports.clock.now(),
    )
  }

  function hostOf(uri: string): string {
    try {
      return new URL(uri).host
    } catch {
      return uri
    }
  }

  /** The authorize request's parameters, as the consent form posts them back. */
  function authorizeParams(r: AuthorizeRequest): Record<string, string> {
    const params: Record<string, string> = {
      client_id: r.clientId,
      redirect_uri: r.redirectUri,
      response_type: 'code',
      code_challenge: r.codeChallenge,
      code_challenge_method: 'S256',
      scope: r.scopes.join(' '),
      resource: r.resource,
    }
    if (r.state !== null) params['state'] = r.state
    return params
  }

  /**
   * Sign in (again), then come back to this exact request: startSession
   * reads the cookie, and oauthReturnPath only accepts /oauth/authorize?….
   * `again` is the "confirm it's you" sign-in, for a session that is signed
   * in but too long ago to let a new app in (the 15-minute rule).
   */
  function signInThenReturn(c: Ctx, search: string, again: boolean, status: 302 | 303 = 302): Response {
    const back = encodeURIComponent(`/oauth/authorize${search}`)
    c.header('set-cookie', flowCookie(returnCookie, back, RETURN_COOKIE_TTL_S, secureCookies))
    return c.redirect(again ? '/login?again=app' : '/login', status)
  }

  app.get('/oauth/authorize', async (c) => {
    c.header('cache-control', 'no-store')
    const url = new URL(c.req.url)
    const check = await checkAuthorize((n) => url.searchParams.get(n))
    if (check.kind === 'page') return c.html(oauthErrorPage(brandName, check.message), 400)
    if (check.kind === 'redirect') return c.redirect(check.location, 302)

    const auth = await currentSession(c)
    if (!auth) return signInThenReturn(c, url.search, false)
    // Letting an app in is lasting access: ask for the recent sign-in
    // before showing the consent screen, not after the person has chosen.
    if (!hasRecentSignIn(auth.session, ports.clock.now())) return signInThenReturn(c, url.search, true)

    const r = check.req
    const params = authorizeParams(r)
    return c.html(
      consentPage({
        brandName,
        csrf: await csrfTokenFor(hash, auth.session.idHash),
        userEmail: auth.user.email,
        clientName: r.clientName,
        redirectHost: hostOf(r.redirectUri),
        wantsWrite: r.scopes.includes('write'),
        params,
      }),
    )
  })

  app.post('/oauth/authorize', async (c) => {
    c.header('cache-control', 'no-store')
    const form = await c.req.formData()
    const field = (n: string): string | null => {
      const v = form.get(n)
      return typeof v === 'string' ? v : null
    }
    const check = await checkAuthorize(field)
    if (check.kind === 'page') return c.html(oauthErrorPage(brandName, check.message), 400)
    if (check.kind === 'redirect') return c.redirect(check.location, 302)

    const auth = await currentSession(c)
    if (!auth) return c.html(oauthErrorPage(brandName, 'You are signed out. Start connecting the app again.'), 401)
    if (!(await verifyCsrf(hash, auth.session.idHash, field(CSRF_FIELD) ?? ''))) {
      return c.html(oauthErrorPage(brandName, 'This form was sent without a valid security token. Start connecting the app again.'), 403)
    }

    const r = check.req
    const to = new URL(r.redirectUri)
    if (r.state !== null) to.searchParams.set('state', r.state)
    to.searchParams.set('iss', base)

    if (field('decision') !== 'approve') {
      to.searchParams.set('error', 'access_denied')
      to.searchParams.set('error_description', 'The account owner cancelled.')
      return c.redirect(to.toString(), 302)
    }
    // Enforced here too, not only on the screen: the consent page may have
    // sat open past the 15 minutes. Back to the consent screen after the
    // sign-in, where the person approves again; no code is issued now.
    if (!hasRecentSignIn(auth.session, ports.clock.now())) {
      return signInThenReturn(c, `?${new URLSearchParams(authorizeParams(r)).toString()}`, true, 303)
    }

    // The person may narrow what the app asked for, never widen it.
    const scopes = field('access') === 'write' && r.scopes.includes('write') ? ['read', 'write'] : ['read']
    const code = ports.crypto.randomToken(32)
    const now = ports.clock.now()
    await ports.repositories({ consistency: 'bookmark' }).oauth.createCode(
      {
        codeHash: await hash(code),
        clientId: r.clientId,
        userId: auth.user.id,
        redirectUri: r.redirectUri,
        codeChallenge: r.codeChallenge,
        scopes,
        resource: r.resource,
        expiresAt: now + AUTH_CODE_TTL_MS,
        createdAt: now,
      },
      now,
    )
    await sendAccountChangeAlert(ports, auth.user, 'app_connected', {
      name: r.clientName,
      access: accessWords(scopes),
      userAgent: c.req.header('user-agent'),
    })
    to.searchParams.set('code', code)
    return c.redirect(to.toString(), 302)
  })

  // -------------------------------------------------------------------------
  // Token and revocation
  // -------------------------------------------------------------------------

  app.post('/oauth/token', async (c) => {
    const ip = rateLimitIp(c.req.header('cf-connecting-ip'))
    const limit = limitFor(ports.config, 'oauth:token:ip', OAUTH_TOKEN_IP_LIMIT)
    const gate = await ports.rateLimiter.check('oauth:token:ip', ip, limit.limit, limit.windowSeconds)
    if (!gate.allowed) return oauthError('slow_down', 'Too many token requests from this network. Try again shortly.', 429)

    const p = await bodyParams(c)
    const clientId = p['client_id'] ?? basicClientId(c.req.header('authorization')) ?? ''
    const repos = ports.repositories({ consistency: 'bookmark' })
    if (clientId === '' || !(await repos.oauth.clientById(clientId))) {
      return oauthError('invalid_client', 'Unknown client_id. Register the app again.', 401)
    }
    const deps = { crypto: ports.crypto, repos, now: ports.clock.now() }

    const grantType = p['grant_type'] ?? ''
    const result =
      grantType === 'authorization_code'
        ? await exchangeCode(deps, {
            code: p['code'] ?? '',
            clientId,
            redirectUri: p['redirect_uri'] ?? '',
            codeVerifier: p['code_verifier'] ?? '',
            resource: p['resource'] ?? null,
            expectedResource: resource,
          })
        : grantType === 'refresh_token'
          ? await refreshGrant(deps, { refreshToken: p['refresh_token'] ?? '', clientId })
          : ({ ok: false, error: 'unsupported_grant_type', description: 'grant_type must be authorization_code or refresh_token.', status: 400 } as const)

    if (!result.ok) return oauthError(result.error, result.description, result.status)
    return json(result.body, 200, NO_STORE)
  })

  app.post('/oauth/revoke', async (c) => {
    const ip = rateLimitIp(c.req.header('cf-connecting-ip'))
    const limit = limitFor(ports.config, 'oauth:token:ip', OAUTH_TOKEN_IP_LIMIT)
    const gate = await ports.rateLimiter.check('oauth:token:ip', ip, limit.limit, limit.windowSeconds)
    if (!gate.allowed) return oauthError('slow_down', 'Too many requests from this network. Try again shortly.', 429)
    const p = await bodyParams(c)
    const clientId = p['client_id'] ?? basicClientId(c.req.header('authorization'))
    await revokeToken(
      { crypto: ports.crypto, repos: ports.repositories({ consistency: 'bookmark' }), now: ports.clock.now() },
      { token: p['token'] ?? '', clientId },
    )
    // RFC 7009 §2.2: 200 whether or not the token existed.
    return json({}, 200, NO_STORE)
  })

  return app
}
