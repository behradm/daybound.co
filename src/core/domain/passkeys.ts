/**
 * Passkeys (pt8): the rules, with no I/O. The WebAuthn ceremonies themselves
 * (SimpleWebAuthn) and the storage live in http/passkey-routes.ts and
 * adapters/d1/passkeys.ts.
 *
 * A passkey is a second way into an account that already exists: an account
 * is created by the email link only, and the email stays the account's
 * recovery route. Signing in with one proves the person holds a private key
 * registered to the account AND unlocked it (Face ID, fingerprint or device
 * PIN — user verification is required on every ceremony).
 */

import type { Session } from './types.js'
import { RECENT_SIGN_IN_MS, describeUserAgent, hasRecentSignIn } from './auth-service.js'

/** How long a passkey prompt stays answerable. One challenge, one use, then gone. */
export const PASSKEY_CHALLENGE_TTL_MS = 5 * 60 * 1000

/**
 * Adding or removing a passkey needs a sign-in this recent. A session left
 * open on a shared computer must not be enough to plant a passkey that keeps
 * someone else signed in to the account after the session ends. The same
 * rule as every other sensitive action (`RECENT_SIGN_IN_MS`).
 */
export const PASSKEY_FRESH_SESSION_MS = RECENT_SIGN_IN_MS

/** Passkeys per account. Generous for phones, laptops and security keys; bounds the table. */
export const MAX_PASSKEYS_PER_USER = 10

export const PASSKEY_NAME_MAX = 60

/** The browser's JSON answer to a ceremony is a few KB; anything far larger is not one. */
export const MAX_PASSKEY_RESPONSE_CHARS = 16_384

/** Sign-in limits per network (ADR-0006 §3). Operator-tunable like every other limit. */
export const PASSKEY_SIGNIN_OPTIONS_LIMIT = { limit: 30, windowSeconds: 600 }
export const PASSKEY_SIGNIN_VERIFY_LIMIT = { limit: 20, windowSeconds: 600 }
/** Registration attempts per user per hour. */
export const PASSKEY_REGISTER_LIMIT = { limit: 20, windowSeconds: 3600 }

export interface RelyingParty {
  /** The host name passkeys are bound to: `daybound.co`, or `localhost` in development. */
  id: string
  /** The exact origin the browser must report: scheme, host and port. */
  origin: string
}

/**
 * The relying party, from BASE_URL. A passkey made on one address does not
 * work on another — one made on http://localhost:8787 does not carry over to
 * https://daybound.co — which is WebAuthn working as intended.
 */
export function relyingParty(baseUrl: string): RelyingParty {
  const url = new URL(baseUrl)
  return { id: url.hostname, origin: url.origin }
}

/** True when the session began recently enough to add or remove a passkey (`hasRecentSignIn`). */
export function sessionIsFresh(session: Pick<Session, 'createdAt'>, now: number): boolean {
  return hasRecentSignIn(session, now)
}

/**
 * The label a person gives a passkey, cleaned: control characters out,
 * whitespace collapsed, cut to `PASSKEY_NAME_MAX`. Empty becomes a name from
 * the browser that made it ("Chrome on macOS"), or "Passkey".
 */
export function passkeyName(raw: string, userAgent?: string | null): string {
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  const name = cleaned === '' ? defaultPasskeyName(userAgent) : cleaned
  return Array.from(name).slice(0, PASSKEY_NAME_MAX).join('').trim()
}

/** "Chrome on macOS" when the browser says enough, else "Passkey". */
export function defaultPasskeyName(userAgent: string | null | undefined): string {
  const described = describeUserAgent(userAgent)
  return described.startsWith('a ') || described.startsWith('an ') ? 'Passkey' : described
}

/**
 * The WebAuthn user handle for an account: its id's bytes. Stored on the
 * authenticator with the passkey and returned at sign-in, where it must name
 * the same account as the passkey's row. It is the random account id, never
 * the email, so it carries nothing personal.
 */
export function webauthnUserId(userId: string): Uint8Array<ArrayBuffer> {
  const bytes = new TextEncoder().encode(userId)
  const out = new Uint8Array(new ArrayBuffer(bytes.length))
  out.set(bytes)
  return out
}

/** Whether a sign-in's `userHandle` (base64url, optional) names `userId`. Absent is accepted: the credential id already decided the account. */
export function userHandleMatches(userHandle: string | undefined | null, userId: string): boolean {
  if (userHandle == null || userHandle === '') return true
  return userHandle === base64Url(webauthnUserId(userId))
}

export function base64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const normalised = value.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(normalised + '='.repeat((4 - (normalised.length % 4)) % 4))
  const out = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}
