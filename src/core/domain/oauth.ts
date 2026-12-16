/**
 * OAuth 2.1 for the MCP server (pt4): the rules, with no HTTP in them.
 *
 * What a connector (Claude, ChatGPT) does, per the MCP authorization spec:
 * read the protected-resource metadata, read this server's authorization
 * metadata, register itself (Dynamic Client Registration), send the person
 * to /oauth/authorize with a PKCE challenge, swap the code for tokens, and
 * refresh them. The person approves on a Daybound consent screen while
 * signed in with their normal Daybound sign-in.
 *
 * Choices, each for a reason:
 *   - Public clients only, PKCE S256 required. No client secrets to leak.
 *   - Scopes are the API keys' own: `read`, `write`. A grant maps onto the
 *     same `hasScope` checks as a key, so an OAuth token can never do more
 *     than a key with the same scopes. `write` without `read` is widened to
 *     both, because every write flow reads first.
 *   - One audience: `<base>/mcp`. Tokens are refused by the REST API (they
 *     are not `pk_` keys) and by the MCP server when their audience differs.
 *   - Access tokens live 1 hour, refresh tokens 30 days, rotated on every
 *     use; a replayed old refresh token ends the grant (OAuth 2.1 §4.3.1).
 *   - Redirect URIs match exactly, except the port of a loopback address
 *     (127.0.0.1, [::1], localhost), which RFC 8252 §7.3 and OAuth 2.1 say an
 *     authorization server MUST let vary — desktop clients pick a free port.
 */

import type { EnginePorts, OAuthGrant, Repositories } from '../../ports.js'
import type { ApiKey, User } from './types.js'

export const OAUTH_SCOPES = ['read', 'write'] as const
export const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000
export const AUTH_CODE_TTL_MS = 10 * 60 * 1000

export const ACCESS_TOKEN_PREFIX = 'dbo_at_'
export const REFRESH_TOKEN_PREFIX = 'dbo_rt_'
export const CLIENT_ID_PREFIX = 'dbc_'

/** Cookie that carries the authorize request through sign-in (`__Host-` on https). */
export const OAUTH_RETURN_COOKIE = 'daybound_oauth_return'

export const MAX_REDIRECT_URIS = 10
const MAX_URI_LENGTH = 2000
export const MAX_CLIENT_NAME = 100

/** The one resource these tokens are for. */
export function mcpResource(baseUrl: string): string {
  return `${baseUrl.replace(/\/$/, '')}/mcp`
}

/** The issuer: the base URL with no trailing slash. */
export function oauthIssuer(baseUrl: string): string {
  return baseUrl.replace(/\/$/, '')
}

/**
 * The scopes asked for, as the grant would carry them. Unknown scopes
 * (`offline_access`, `openid`, …) are ignored rather than refused — clients
 * add them on their own. Nothing known asked for means both.
 */
export function requestedScopes(raw: string | undefined | null): string[] {
  const asked = new Set((raw ?? '').split(/\s+/).filter(Boolean))
  if (asked.has('write')) return ['read', 'write']
  if (asked.has('read')) return ['read']
  return ['read', 'write']
}

/**
 * A redirect URI a client may register: https anywhere, or http on a loopback
 * address only. No fragment, no credentials in the URL.
 */
export function redirectUriProblem(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw === '') return 'must be a URL'
  if (raw.length > MAX_URI_LENGTH) return `must be at most ${MAX_URI_LENGTH} characters`
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return 'must be an absolute URL'
  }
  if (url.hash !== '' || raw.includes('#')) return 'must not have a fragment'
  if (url.username !== '' || url.password !== '') return 'must not carry a user name or password'
  if (url.protocol === 'https:') return null
  if (url.protocol === 'http:' && isLoopbackHost(url.hostname)) return null
  return 'must use https (http only on 127.0.0.1, [::1] or localhost)'
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === '127.0.0.1' || hostname === '[::1]' || hostname === 'localhost'
}

/**
 * Does `requested` match one of the client's registered redirect URIs?
 * Exact string match; for a loopback http URI, everything but the port must
 * match (RFC 8252 §7.3).
 */
export function redirectUriAllowed(registered: readonly string[], requested: string): boolean {
  if (registered.includes(requested)) return true
  let req: URL
  try {
    req = new URL(requested)
  } catch {
    return false
  }
  if (req.protocol !== 'http:' || !isLoopbackHost(req.hostname)) return false
  return registered.some((r) => {
    try {
      const reg = new URL(r)
      if (reg.protocol !== 'http:' || reg.hostname !== req.hostname) return false
      reg.port = req.port
      return reg.toString() === req.toString()
    } catch {
      return false
    }
  })
}

/** RFC 7636 §4.1: 43–128 characters from the unreserved set. */
export function validCodeVerifier(v: string): boolean {
  return /^[A-Za-z0-9\-._~]{43,128}$/.test(v)
}

/** RFC 7636 §4.2: base64url(SHA-256(verifier)), 43 characters. */
export function validCodeChallenge(c: string): boolean {
  return /^[A-Za-z0-9\-_]{43}$/.test(c)
}

export async function s256(verifier: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  let binary = ''
  for (let i = 0; i < digest.length; i++) binary += String.fromCharCode(digest[i]!)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Constant-time string comparison for the PKCE check. */
function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export async function pkceMatches(verifier: string, challenge: string): Promise<boolean> {
  if (!validCodeVerifier(verifier)) return false
  return sameString(await s256(verifier), challenge)
}

// ---------------------------------------------------------------------------
// Token issue, exchange and refresh
// ---------------------------------------------------------------------------

export interface TokenResponse {
  access_token: string
  token_type: 'Bearer'
  expires_in: number
  refresh_token: string
  scope: string
}

export type TokenResult = { ok: true; body: TokenResponse } | { ok: false; error: string; description: string; status: number }

type Deps = Pick<EnginePorts, 'crypto'> & { repos: Repositories; now: number }

function newTokens(deps: Deps) {
  const access = ACCESS_TOKEN_PREFIX + deps.crypto.randomToken(32)
  const refresh = REFRESH_TOKEN_PREFIX + deps.crypto.randomToken(32)
  return { access, refresh, accessExpiresAt: deps.now + ACCESS_TOKEN_TTL_MS, refreshExpiresAt: deps.now + REFRESH_TOKEN_TTL_MS }
}

function tokenBody(t: { access: string; refresh: string }, scopes: string[]): TokenResponse {
  return {
    access_token: t.access,
    token_type: 'Bearer',
    expires_in: Math.round(ACCESS_TOKEN_TTL_MS / 1000),
    refresh_token: t.refresh,
    scope: scopes.join(' '),
  }
}

const invalidGrant = (description: string): TokenResult => ({ ok: false, error: 'invalid_grant', description, status: 400 })

/** `grant_type=authorization_code`. */
export async function exchangeCode(
  deps: Deps,
  input: { code: string; clientId: string; redirectUri: string; codeVerifier: string; resource: string | null; expectedResource: string },
): Promise<TokenResult> {
  if (input.code === '' || input.codeVerifier === '') {
    return { ok: false, error: 'invalid_request', description: 'code and code_verifier are required.', status: 400 }
  }
  if (input.resource !== null && input.resource !== input.expectedResource) {
    return { ok: false, error: 'invalid_target', description: `resource must be ${input.expectedResource}.`, status: 400 }
  }
  // Consumed before any check: a code that fails a check is still spent, so
  // it cannot be tried again with a different verifier.
  const code = await deps.repos.oauth.consumeCode(await deps.crypto.hash(input.code), deps.now)
  if (!code) return invalidGrant('The authorization code is unknown, expired or already used.')
  if (code.clientId !== input.clientId) return invalidGrant('The authorization code was issued to another client.')
  if (code.redirectUri !== input.redirectUri) return invalidGrant('redirect_uri does not match the authorization request.')
  if (!(await pkceMatches(input.codeVerifier, code.codeChallenge))) return invalidGrant('code_verifier does not match the code challenge.')

  const t = newTokens(deps)
  await deps.repos.oauth.createGrant(
    {
      id: `ogr_${deps.crypto.randomToken(12)}`,
      clientId: code.clientId,
      userId: code.userId,
      scopes: code.scopes,
      resource: code.resource,
      accessHash: await deps.crypto.hash(t.access),
      accessExpiresAt: t.accessExpiresAt,
      refreshHash: await deps.crypto.hash(t.refresh),
      refreshExpiresAt: t.refreshExpiresAt,
      lastUsedAt: null,
      createdAt: deps.now,
    },
    deps.now,
  )
  return { ok: true, body: tokenBody(t, code.scopes) }
}

/** `grant_type=refresh_token`, with rotation and replay detection. */
export async function refreshGrant(deps: Deps, input: { refreshToken: string; clientId: string }): Promise<TokenResult> {
  if (input.refreshToken === '') return { ok: false, error: 'invalid_request', description: 'refresh_token is required.', status: 400 }
  const hash = await deps.crypto.hash(input.refreshToken)
  const grant = await deps.repos.oauth.grantByRefreshHash(hash)
  if (!grant) {
    // An earlier refresh token of this grant presented again — at any
    // rotation, not only the last: someone holds a copy. End the grant so no
    // copy works; the person connects again.
    const replayed = await deps.repos.oauth.grantBySpentRefreshHash(hash)
    if (replayed) await deps.repos.oauth.deleteGrant(replayed.id)
    return invalidGrant('The refresh token is unknown, revoked or already used.')
  }
  if (grant.clientId !== input.clientId) return invalidGrant('The refresh token was issued to another client.')
  if (grant.refreshExpiresAt <= deps.now) {
    await deps.repos.oauth.deleteGrant(grant.id)
    return invalidGrant('The refresh token has expired. Connect again.')
  }
  const t = newTokens(deps)
  const rotated = await deps.repos.oauth.rotate(grant.id, hash, {
    accessHash: await deps.crypto.hash(t.access),
    accessExpiresAt: t.accessExpiresAt,
    refreshHash: await deps.crypto.hash(t.refresh),
    refreshExpiresAt: t.refreshExpiresAt,
  }, deps.now)
  if (!rotated) return invalidGrant('The refresh token was already used.')
  return { ok: true, body: tokenBody(t, grant.scopes) }
}

/** RFC 7009: revoke by access or refresh token. Unknown tokens are not an error. */
export async function revokeToken(deps: Deps, input: { token: string; clientId: string | null }): Promise<void> {
  if (input.token === '') return
  const hash = await deps.crypto.hash(input.token)
  const grant = (await deps.repos.oauth.grantByAccessHash(hash)) ?? (await deps.repos.oauth.grantByRefreshHash(hash))
  if (!grant) return
  if (input.clientId !== null && input.clientId !== grant.clientId) return
  await deps.repos.oauth.deleteGrant(grant.id)
}

// ---------------------------------------------------------------------------
// Using an access token on /mcp
// ---------------------------------------------------------------------------

export function looksLikeAccessToken(raw: string): boolean {
  return raw.startsWith(ACCESS_TOKEN_PREFIX)
}

/**
 * The grant behind an access token, as the API-key shape every MCP scope
 * check already reads. Null when unknown, expired, for another audience, or
 * the user is gone.
 */
export async function authenticateAccessToken(
  deps: Deps,
  raw: string,
  expectedResource: string,
): Promise<{ key: ApiKey; user: User; grant: OAuthGrant } | null> {
  if (!looksLikeAccessToken(raw)) return null
  const grant = await deps.repos.oauth.grantByAccessHash(await deps.crypto.hash(raw))
  if (!grant) return null
  if (grant.accessExpiresAt <= deps.now) return null
  if (grant.resource !== expectedResource) return null
  const user = await deps.repos.users.byId(grant.userId)
  if (!user) return null
  // Last-used, at most once a minute: it is shown in the dashboard, and a
  // write per tool call would be waste.
  if (grant.lastUsedAt === null || deps.now - grant.lastUsedAt > 60_000) await deps.repos.oauth.touch(grant.id, deps.now)
  const client = await deps.repos.oauth.clientById(grant.clientId)
  const key: ApiKey = {
    id: `oauth:${grant.id}`,
    userId: user.id,
    prefix: '',
    hashSha256: '',
    name: client?.name ?? 'Connected app',
    scopes: grant.scopes,
    lastUsedAt: grant.lastUsedAt,
    createdAt: grant.createdAt,
  }
  return { key, user, grant }
}

/**
 * Where to send the browser after sign-in, when sign-in was started by
 * /oauth/authorize. Only a path on this site that starts the authorize step
 * again — never anything an attacker could aim elsewhere.
 */
export function oauthReturnPath(raw: string | null | undefined): string | null {
  if (!raw) return null
  let path: string
  try {
    path = decodeURIComponent(raw)
  } catch {
    return null
  }
  if (path.length > 4000) return null
  if (!path.startsWith('/oauth/authorize?')) return null
  if (/[\r\n\\]/.test(path)) return null
  return path
}
