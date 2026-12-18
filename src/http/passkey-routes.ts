/**
 * Passkey routes (pt8): sign in with a passkey, and add, rename and remove
 * passkeys under Settings → Account. Rules in core/domain/passkeys.ts,
 * storage in adapters/d1/passkeys.ts, the browser half in
 * assets/daybound/passkeys.js (SimpleWebAuthn's browser bundle beside it).
 *
 * Each ceremony is two requests. The first (`…/options`, fetched by the
 * script) returns the WebAuthn options as JSON, stores the challenge server
 * side and binds it to this browser with an HttpOnly cookie. The second is an
 * ordinary form POST carrying the browser's answer, so the result is a normal
 * page — a session cookie and a redirect, or the page with an error — exactly
 * like the rest of the server-rendered app.
 *
 * What makes it safe:
 *  - A challenge is random, stored only as a row keyed by the hash of the
 *    cookie's token, good for `PASSKEY_CHALLENGE_TTL_MS`, and deleted by the
 *    statement that reads it: one challenge, one answer. A sign-in answered
 *    in another browser has no cookie to match, which is also what stops
 *    login CSRF (an attacker cannot plant the cookie, `__Host-` on https).
 *  - SimpleWebAuthn checks the origin, the RP ID (both from BASE_URL), the
 *    challenge, the signature and user verification (required, every time).
 *  - The signature counter must move forward (SimpleWebAuthn) and is written
 *    back as a compare-and-swap (`recordUse`).
 *  - Adding and removing need a session, its CSRF token, and a sign-in from
 *    the last `PASSKEY_FRESH_SESSION_MS`; a registration challenge is tied to
 *    the user AND the session that asked for it. Both email the account
 *    owner (security-alerts.ts).
 *  - Sign-in takes no email address, so it reveals nothing about which
 *    accounts exist; every failure after the challenge reads the same.
 *  - Both sign-in requests are rate limited per network.
 */

import type { Context, MiddlewareHandler } from 'hono'
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server'
import type { EnginePorts } from '../ports.js'
import type { User } from '../core/domain/types.js'
import type { App, Vars } from './dashboard-routes.js'
import { flowCookie, flowCookieName, readCookie } from './dashboard-routes.js'
import type { SettingsPageData } from './pages/dashboard.js'
import { createSession, limitFor } from '../core/domain/auth-flows.js'
import {
  MAX_PASSKEYS_PER_USER,
  MAX_PASSKEY_RESPONSE_CHARS,
  PASSKEY_CHALLENGE_TTL_MS,
  PASSKEY_REGISTER_LIMIT,
  PASSKEY_SIGNIN_OPTIONS_LIMIT,
  PASSKEY_SIGNIN_VERIFY_LIMIT,
  base64Url,
  fromBase64Url,
  passkeyName,
  relyingParty,
  sessionIsFresh,
  userHandleMatches,
  webauthnUserId,
} from '../core/domain/passkeys.js'
import { rateLimitIp } from './abuse-limits.js'
import { sendAccountChangeAlert } from './security-alerts.js'

type Env = Record<string, unknown>
type Ctx = Context<{ Bindings: Env; Variables: Vars }>

/** The form field that carries the browser's JSON answer to a ceremony. */
export const PASSKEY_RESPONSE_FIELD = 'response'

/** Settings errors under this key show beside the passkey list. */
export const PASSKEY_ERROR_KEY = 'passkey'

export const PASSKEY_SIGNIN_FAILED = 'That passkey did not sign you in. Try again, or use the email link.'
export const PASSKEY_SIGNIN_EXPIRED = 'The passkey prompt timed out. Try again.'
export const PASSKEY_NEEDS_FRESH_SIGNIN =
  'For your safety, adding or removing a passkey needs a recent sign-in. Choose "Sign in again" on this page, then come back and try again.'

export interface PasskeyRouteDeps {
  ports: EnginePorts
  requireSession: MiddlewareHandler<{ Bindings: Env; Variables: Vars }>
  csrfOk(c: Ctx, form: FormData): Promise<boolean>
  csrfRejected(c: Ctx): Response | Promise<Response>
  /** Set the session cookie and redirect, as every sign-in does. */
  startSession(c: Ctx, sessionToken: string, user: User): Response
  /** The sign-in page with an error. */
  loginWithError(c: Ctx, message: string, status: 400 | 429): Promise<Response>
  /** The settings page, Account section. */
  renderSettings(c: Ctx, extra: Pick<SettingsPageData, 'notice' | 'errors' | 'section'>, status?: number): Promise<Response>
  advanceBookmark(c: Ctx): Promise<void>
  secureCookies: boolean
}

export function mountPasskeyRoutes(app: App, deps: PasskeyRouteDeps): void {
  const { ports, requireSession, csrfOk } = deps
  const rp = relyingParty(ports.config.baseUrl)
  const challengeCookie = flowCookieName('daybound_passkey', deps.secureCookies)
  const ttlSeconds = PASSKEY_CHALLENGE_TTL_MS / 1000
  const hash = (value: string) => ports.crypto.hash(value)

  function json(c: Ctx, body: unknown, status: 200 | 403 | 409 | 429 = 200): Response {
    c.header('cache-control', 'no-store')
    return c.json(body as object, status)
  }

  /** Store a challenge and hand this browser the cookie that names it. */
  async function issueChallenge(
    c: Ctx,
    purpose: 'register' | 'authenticate',
    challenge: string,
    owner: { userId: string; sessionHash: string } | null,
  ): Promise<void> {
    const token = ports.crypto.randomToken(32)
    const now = ports.clock.now()
    await ports.repositories({ consistency: 'bookmark' }).passkeys.createChallenge(
      {
        tokenHash: await hash(token),
        purpose,
        challenge,
        userId: owner?.userId ?? null,
        sessionHash: owner?.sessionHash ?? null,
        expiresAt: now + PASSKEY_CHALLENGE_TTL_MS,
        createdAt: now,
      },
      now,
    )
    c.header('set-cookie', flowCookie(challengeCookie, token, ttlSeconds, deps.secureCookies), { append: true })
  }

  /** This browser's challenge, used up. Clears the cookie whatever happens. */
  async function takeChallenge(c: Ctx, purpose: 'register' | 'authenticate') {
    const token = readCookie(c.req.header('cookie'), challengeCookie)
    c.header('set-cookie', flowCookie(challengeCookie, '', 0, deps.secureCookies), { append: true })
    if (!token) return null
    return ports.repositories({ consistency: 'bookmark' }).passkeys.consumeChallenge(await hash(token), purpose, ports.clock.now())
  }

  /** The browser's JSON answer from the form, or null when it is missing, oversized or not an object with an id. */
  function readAnswer<T extends { id: string }>(form: FormData): T | null {
    const raw = form.get(PASSKEY_RESPONSE_FIELD)
    if (typeof raw !== 'string' || raw === '' || raw.length > MAX_PASSKEY_RESPONSE_CHARS) return null
    try {
      const parsed: unknown = JSON.parse(raw)
      if (typeof parsed !== 'object' || parsed === null) return null
      const id = (parsed as { id?: unknown }).id
      return typeof id === 'string' && id !== '' ? (parsed as T) : null
    } catch {
      return null
    }
  }

  async function limited(scope: string, identifier: string, fallback: { limit: number; windowSeconds: number }): Promise<boolean> {
    const l = limitFor(ports.config, scope, fallback)
    return !(await ports.rateLimiter.check(scope, identifier, l.limit, l.windowSeconds)).allowed
  }

  // ===========================================================================
  // Sign in with a passkey — no session yet, no CSRF token (see `POST /login`)
  // ===========================================================================

  app.post('/auth/passkey/options', async (c) => {
    if (await limited('passkey_signin_ip', rateLimitIp(c.req.header('cf-connecting-ip')), PASSKEY_SIGNIN_OPTIONS_LIMIT)) {
      return json(c, { error: 'Too many attempts. Try again shortly.' }, 429)
    }
    // No allowCredentials: the browser offers whichever passkeys it holds
    // for this site, so the request names no account.
    const options = await generateAuthenticationOptions({
      rpID: rp.id,
      userVerification: 'required',
      timeout: PASSKEY_CHALLENGE_TTL_MS,
    })
    await issueChallenge(c, 'authenticate', options.challenge, null)
    return json(c, options)
  })

  app.post('/auth/passkey', async (c) => {
    if (await limited('passkey_verify_ip', rateLimitIp(c.req.header('cf-connecting-ip')), PASSKEY_SIGNIN_VERIFY_LIMIT)) {
      return deps.loginWithError(c, 'Too many attempts. Try again shortly.', 429)
    }
    const form = await c.req.formData()
    const challenge = await takeChallenge(c, 'authenticate')
    if (!challenge) return deps.loginWithError(c, PASSKEY_SIGNIN_EXPIRED, 400)

    const answer = readAnswer<AuthenticationResponseJSON>(form)
    if (!answer) return deps.loginWithError(c, PASSKEY_SIGNIN_FAILED, 400)

    const repos = ports.repositories({ consistency: 'bookmark' })
    const passkey = await repos.passkeys.byCredentialId(answer.id)
    if (!passkey || !userHandleMatches(answer.response?.userHandle, passkey.userId)) {
      return deps.loginWithError(c, PASSKEY_SIGNIN_FAILED, 400)
    }

    let verified: Awaited<ReturnType<typeof verifyAuthenticationResponse>>
    try {
      verified = await verifyAuthenticationResponse({
        response: answer,
        expectedChallenge: challenge.challenge,
        expectedOrigin: rp.origin,
        expectedRPID: rp.id,
        credential: {
          id: passkey.credentialId,
          publicKey: fromBase64Url(passkey.publicKey),
          counter: passkey.counter,
          transports: passkey.transports,
        },
        requireUserVerification: true,
      })
    } catch {
      return deps.loginWithError(c, PASSKEY_SIGNIN_FAILED, 400)
    }
    if (!verified.verified) return deps.loginWithError(c, PASSKEY_SIGNIN_FAILED, 400)

    const now = ports.clock.now()
    const info = verified.authenticationInfo
    if (!(await repos.passkeys.recordUse(passkey.id, passkey.counter, info.newCounter, info.credentialBackedUp, now))) {
      return deps.loginWithError(c, PASSKEY_SIGNIN_FAILED, 400)
    }
    const user = await repos.users.byId(passkey.userId)
    if (!user) return deps.loginWithError(c, PASSKEY_SIGNIN_FAILED, 400)

    const created = await createSession({ repos, crypto: ports.crypto }, user.id, now)
    return deps.startSession(c, created.token, user)
  })

  // ===========================================================================
  // Settings → Account: add, rename, remove
  // ===========================================================================

  app.post('/dashboard/settings/passkeys/options', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return json(c, { error: 'This page is out of date. Reload it and try again.' }, 403)
    const user = c.get('user')
    const session = c.get('session')
    if (!sessionIsFresh(session, ports.clock.now())) return json(c, { error: PASSKEY_NEEDS_FRESH_SIGNIN }, 403)
    if (await limited('passkey_register:user', user.id, PASSKEY_REGISTER_LIMIT)) {
      return json(c, { error: 'Too many attempts. Try again later.' }, 429)
    }
    const existing = await c.get('repos').passkeys.listForUser(user.id)
    if (existing.length >= MAX_PASSKEYS_PER_USER) {
      return json(c, { error: `You already have ${MAX_PASSKEYS_PER_USER} passkeys. Remove one first.` }, 409)
    }
    const options = await generateRegistrationOptions({
      rpName: ports.config.brandName,
      rpID: rp.id,
      userName: user.email,
      userDisplayName: user.name || user.email,
      userID: webauthnUserId(user.id),
      attestationType: 'none',
      // The browser refuses to make a second passkey on an authenticator
      // that already holds one for this account.
      excludeCredentials: existing.map((p) => ({ id: p.credentialId, transports: p.transports })),
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
      timeout: PASSKEY_CHALLENGE_TTL_MS,
    })
    await issueChallenge(c, 'register', options.challenge, { userId: user.id, sessionHash: session.idHash })
    return json(c, options)
  })

  app.post('/dashboard/settings/passkeys', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return deps.csrfRejected(c)
    const user = c.get('user')
    const session = c.get('session')
    const fail = (message: string, status = 400) =>
      deps.renderSettings(c, { section: 'account', errors: { [PASSKEY_ERROR_KEY]: message } }, status)

    if (!sessionIsFresh(session, ports.clock.now())) return fail(PASSKEY_NEEDS_FRESH_SIGNIN, 403)
    const challenge = await takeChallenge(c, 'register')
    if (!challenge || challenge.userId !== user.id || challenge.sessionHash !== session.idHash) {
      return fail('The passkey prompt timed out. Try again.')
    }
    const answer = readAnswer<RegistrationResponseJSON>(form)
    if (!answer) return fail('No passkey was created. Try again.')

    let verified: Awaited<ReturnType<typeof verifyRegistrationResponse>>
    try {
      verified = await verifyRegistrationResponse({
        response: answer,
        expectedChallenge: challenge.challenge,
        expectedOrigin: rp.origin,
        expectedRPID: rp.id,
        requireUserVerification: true,
      })
    } catch {
      return fail('That passkey could not be checked, so it was not added. Try again.')
    }
    if (!verified.verified) return fail('That passkey could not be checked, so it was not added. Try again.')

    const info = verified.registrationInfo
    const now = ports.clock.now()
    const name = passkeyName(String(form.get('name') ?? ''), c.req.header('user-agent'))
    const outcome = await c.get('repos').passkeys.create(
      {
        id: `pkey_${ports.crypto.randomToken(12)}`,
        userId: user.id,
        credentialId: info.credential.id,
        publicKey: base64Url(info.credential.publicKey),
        counter: info.credential.counter,
        transports: info.credential.transports ?? [],
        deviceType: info.credentialDeviceType,
        backedUp: info.credentialBackedUp,
        name,
        createdAt: now,
        lastUsedAt: null,
      },
      MAX_PASSKEYS_PER_USER,
    )
    if (outcome === 'duplicate') return fail('That passkey is already added.', 409)
    if (outcome === 'limit') return fail(`You already have ${MAX_PASSKEYS_PER_USER} passkeys. Remove one first.`, 409)
    await deps.advanceBookmark(c)
    await sendAccountChangeAlert(ports, user, 'passkey_added', { name, userAgent: c.req.header('user-agent') })
    return deps.renderSettings(c, { section: 'account', notice: 'Passkey added. You can use it next time you sign in.' })
  })

  app.post('/dashboard/settings/passkeys/:id/rename', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return deps.csrfRejected(c)
    const renamed = await c.get('repos').passkeys.rename(
      c.req.param('id'),
      c.get('user').id,
      passkeyName(String(form.get('name') ?? ''), c.req.header('user-agent')),
    )
    if (!renamed) return deps.renderSettings(c, { section: 'account', errors: { [PASSKEY_ERROR_KEY]: 'That passkey no longer exists.' } }, 404)
    await deps.advanceBookmark(c)
    return deps.renderSettings(c, { section: 'account', notice: 'Passkey renamed.' })
  })

  app.post('/dashboard/settings/passkeys/:id/delete', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return deps.csrfRejected(c)
    if (!sessionIsFresh(c.get('session'), ports.clock.now())) {
      return deps.renderSettings(c, { section: 'account', errors: { [PASSKEY_ERROR_KEY]: PASSKEY_NEEDS_FRESH_SIGNIN } }, 403)
    }
    const user = c.get('user')
    const id = c.req.param('id')
    const target = (await c.get('repos').passkeys.listForUser(user.id)).find((p) => p.id === id)
    const removed = target ? await c.get('repos').passkeys.delete(id, user.id) : false
    if (!target || !removed) return deps.renderSettings(c, { section: 'account', errors: { [PASSKEY_ERROR_KEY]: 'That passkey no longer exists.' } }, 404)
    await deps.advanceBookmark(c)
    await sendAccountChangeAlert(ports, user, 'passkey_removed', { name: target.name, userAgent: c.req.header('user-agent') })
    return deps.renderSettings(c, { section: 'account', notice: 'Passkey removed. It can no longer sign in to this account.' })
  })
}
