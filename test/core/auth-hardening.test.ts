/**
 * Sign-in hardening in plain Node: the flows with in-memory fakes and the
 * real WebCrypto adapter. Route-level checks live in
 * test/workers/auth-hardening.test.ts.
 */

import { describe, expect, it } from 'vitest'
import { createWebCrypto } from '../../src/adapters/crypto/webcrypto.js'
import {
  DEV_SESSION_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  describeUserAgent,
  rateLimitMailbox,
  serializeSessionCookie,
  sessionCookieNamesToRead,
  sessionCookieOptions,
} from '../../src/core/domain/auth-service.js'
import { consumeMagicLink, peekMagicLink, requestMagicLink } from '../../src/core/domain/auth-flows.js'
import {
  createFakeEmailSender,
  createFakeRateLimiter,
  createFakeRepositories,
  fakeConfig,
} from '../../src/testing/fakes.js'

function keyMaterial(seed: number): string {
  const bytes = new Uint8Array(32)
  for (let i = 0; i < bytes.length; i++) bytes[i] = (seed * 31 + i * 7) & 0xff
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary)
}

const crypto1 = createWebCrypto({ keys: { 1: keyMaterial(1) }, currentVersion: 1, signingKey: keyMaterial(9) })
const NOW = Date.UTC(2026, 11, 16, 12, 0, 0)

function harness(over: { adminEmail?: string } = {}) {
  return {
    repos: createFakeRepositories(),
    crypto: crypto1,
    email: createFakeEmailSender(),
    rateLimiter: createFakeRateLimiter(),
    config: fakeConfig(),
    ...over,
  }
}

function tokenFromEmail(text: string): string {
  return decodeURIComponent(/token=([A-Za-z0-9_%-]+)/.exec(text)?.[1] ?? '')
}

async function signIn(h: ReturnType<typeof harness>, email: string) {
  await requestMagicLink(h, { email, ip: '198.51.100.1', userAgent: 'UA', now: NOW })
  const token = tokenFromEmail(h.email.sent[h.email.sent.length - 1]!.text)
  return consumeMagicLink(h, { token, now: NOW + 1000 })
}

// ---------------------------------------------------------------------------

describe('2 — ADMIN_EMAIL decides who is created as admin', () => {
  it('when set, the first sign-up is NOT admin unless it is that address', async () => {
    const h = harness({ adminEmail: 'operator@example.com' })
    const first = await signIn(h, 'stranger@example.com')
    expect(first.ok && first.user.role).toBe('member')
    const operator = await signIn(h, 'Operator@Example.com')
    expect(operator.ok && operator.user.role).toBe('admin')
    const later = await signIn(h, 'someone-else@example.com')
    expect(later.ok && later.user.role).toBe('member')
  })

  it('when set, the operator is admin even as the very first account', async () => {
    const h = harness({ adminEmail: 'operator@example.com' })
    const res = await signIn(h, 'operator@example.com')
    expect(res.ok && res.user.role).toBe('admin')
  })

  it('a +tag variant of ADMIN_EMAIL is a different address and is not admin', async () => {
    const h = harness({ adminEmail: 'operator@example.com' })
    const res = await signIn(h, 'operator+x@example.com')
    expect(res.ok && res.user.role).toBe('member')
  })

  it('when unset, today\'s behaviour: the first account is admin', async () => {
    const h = harness()
    const first = await signIn(h, 'first@example.com')
    expect(first.ok && first.user.role).toBe('admin')
    const second = await signIn(h, 'second@example.com')
    expect(second.ok && second.user.role).toBe('member')
  })
})

// ---------------------------------------------------------------------------

describe('3a — the sign-in email carries a browser summary, not the User-Agent', () => {
  it('summarises common browsers to "Browser on OS"', () => {
    const cases: Array<[string, string]> = [
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'Chrome on macOS'],
      ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0', 'Edge on Windows'],
      ['Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', 'Firefox on Linux'],
      ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', 'Safari on iOS'],
      ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', 'Chrome on Android'],
    ]
    for (const [ua, expected] of cases) expect(describeUserAgent(ua)).toBe(expected)
  })

  it('never relays attacker text or URLs', () => {
    for (const ua of [
      'Visit https://evil.example/claim and call +1 555 0100',
      'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      '',
      'x'.repeat(5000),
    ]) {
      const out = describeUserAgent(ua)
      expect(out).not.toMatch(/https?:|evil|555|google\.com/)
      expect(out.length).toBeLessThanOrEqual(40)
    }
    expect(describeUserAgent(undefined)).toBe('an unrecognised browser')
  })

  it('the email itself contains the summary and none of the header', async () => {
    const h = harness()
    await requestMagicLink(h, {
      email: 'a@example.com',
      ip: '203.0.113.9',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36 PAY-NOW https://evil.example/x',
      now: NOW,
    })
    const sent = h.email.sent[0]!
    expect(sent.text).toContain('using Chrome on Windows.')
    for (const part of [sent.text, sent.html]) {
      expect(part).not.toContain('evil.example')
      expect(part).not.toContain('PAY-NOW')
    }
  })
})

describe('3b — the per-email limit keys on the mailbox', () => {
  it('lowercases and strips a +tag, and nothing else', () => {
    expect(rateLimitMailbox(' Victim+promo@Example.COM ')).toBe('victim@example.com')
    expect(rateLimitMailbox('victim@example.com')).toBe('victim@example.com')
    expect(rateLimitMailbox('first.last@example.com')).toBe('first.last@example.com')
    expect(rateLimitMailbox('+only@example.com')).toBe('+only@example.com')
  })

  it('+tag variants of one inbox share one budget', async () => {
    const h = harness()
    for (let i = 1; i <= 5; i++) {
      const res = await requestMagicLink(h, { email: `victim+${i}@example.com`, ip: `198.51.100.${i}`, userAgent: 'UA', now: NOW })
      expect(res.status).toBe('accepted')
    }
    const sixth = await requestMagicLink(h, { email: 'Victim+6@example.com', ip: '198.51.100.99', userAgent: 'UA', now: NOW })
    expect(sixth.status).toBe('rate_limited')
    expect(h.email.sent).toHaveLength(5)
    // The account address is untouched: the link still goes to the address typed.
    expect(h.email.sent[0]!.to).toBe('victim+1@example.com')
  })
})

describe('3c — the per-IP limit is checked before the per-email one', () => {
  it('a request refused on its IP spends nothing from the address\'s budget', async () => {
    const h = harness()
    h.rateLimiter.deny('magic_link_ip')
    const res = await requestMagicLink(h, { email: 'victim@example.com', ip: '203.0.113.66', userAgent: 'UA', now: NOW })
    expect(res.status).toBe('rate_limited')
    expect(h.rateLimiter.calls.map((c) => c.scope)).toEqual(['magic_link_ip'])
  })

  it('so one IP can drain at most its own IP budget (20) of address budgets per window', async () => {
    const h = harness()
    // 30 requests from one IP across 6 addresses: only the first 20 reach an
    // address's counter; with the old order all 30 did.
    for (let i = 0; i < 30; i++) {
      await requestMagicLink(h, { email: `v${i % 6}@example.com`, ip: '203.0.113.66', userAgent: 'UA', now: NOW })
    }
    expect(h.rateLimiter.calls.filter((c) => c.scope === 'magic_link_email')).toHaveLength(20)
  })
})

// ---------------------------------------------------------------------------

describe('4 — peeking a link does not consume it', () => {
  it('peek returns the address and leaves the link redeemable', async () => {
    const h = harness()
    await requestMagicLink(h, { email: 'Peek@Example.com', ip: '1.1.1.1', userAgent: 'UA', now: NOW })
    const token = tokenFromEmail(h.email.sent[0]!.text)
    expect(await peekMagicLink(h, { token, now: NOW + 1 })).toEqual({ ok: true, email: 'peek@example.com' })
    expect(await peekMagicLink(h, { token, now: NOW + 2 })).toEqual({ ok: true, email: 'peek@example.com' })
    expect((await consumeMagicLink(h, { token, now: NOW + 3 })).ok).toBe(true)
    expect(await peekMagicLink(h, { token, now: NOW + 4 })).toEqual({ ok: false })
  })

  it('peek refuses an expired, unknown or empty token', async () => {
    const h = harness()
    await requestMagicLink(h, { email: 'a@example.com', ip: '1.1.1.1', userAgent: 'UA', now: NOW })
    const token = tokenFromEmail(h.email.sent[0]!.text)
    expect(await peekMagicLink(h, { token, now: NOW + 16 * 60 * 1000 })).toEqual({ ok: false })
    expect(await peekMagicLink(h, { token: 'nope', now: NOW })).toEqual({ ok: false })
    expect(await peekMagicLink(h, { token: '', now: NOW })).toEqual({ ok: false })
  })
})

// ---------------------------------------------------------------------------

describe('6 — session cookie names', () => {
  it('Secure cookies use the __Host- name; http uses the plain one', () => {
    expect(SESSION_COOKIE_NAME).toBe('__Host-daybound_session')
    expect(DEV_SESSION_COOKIE_NAME).toBe('daybound_session')
    expect(serializeSessionCookie('t', sessionCookieOptions(true))).toMatch(/^__Host-daybound_session=t; Path=\/;.*Secure/)
    expect(serializeSessionCookie('t', sessionCookieOptions(false))).toMatch(/^daybound_session=t; Path=\/;/)
  })

  it('https reads only the __Host- name', () => {
    expect(sessionCookieNamesToRead(true)).toEqual([SESSION_COOKIE_NAME])
    expect(sessionCookieNamesToRead(false)).toContain(DEV_SESSION_COOKIE_NAME)
  })
})

// ---------------------------------------------------------------------------

describe('8 — key length', () => {
  const b64 = (n: number) => btoa('k'.repeat(n))
  it('every key must decode to exactly 32 bytes', () => {
    expect(() => createWebCrypto({ keys: { 1: b64(31) }, currentVersion: 1, signingKey: b64(32) })).toThrow(/ENCRYPTION_KEY_V1 .*got 31/)
    expect(() => createWebCrypto({ keys: { 1: b64(32), 2: b64(24) }, currentVersion: 1, signingKey: b64(32) })).toThrow(/ENCRYPTION_KEY_V2/)
    expect(() => createWebCrypto({ keys: { 1: b64(32) }, currentVersion: 1, signingKey: b64(33) })).toThrow(/SIGNING_KEY .*got 33/)
    expect(() => createWebCrypto({ keys: { 1: b64(32) }, currentVersion: 1, signingKey: 'not base64!' })).toThrow(/SIGNING_KEY/)
    expect(() => createWebCrypto({ keys: { 1: b64(32) }, currentVersion: 1, signingKey: b64(32) })).not.toThrow()
  })
})
