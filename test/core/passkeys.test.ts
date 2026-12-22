/**
 * Passkeys (pt8): the pure rules, the Settings card, and the browser bundle
 * served from assets/. The ceremonies themselves run against real WebAuthn
 * answers in test/workers/passkeys.test.ts.
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  MAX_PASSKEYS_PER_USER,
  PASSKEY_FRESH_SESSION_MS,
  PASSKEY_NAME_MAX,
  base64Url,
  defaultPasskeyName,
  fromBase64Url,
  passkeyName,
  relyingParty,
  sessionIsFresh,
  userHandleMatches,
  webauthnUserId,
} from '../../src/core/domain/passkeys.js'
import { passkeysSection } from '../../src/http/pages/passkeys.js'
import { buildAccountExport } from '../../src/core/domain/account.js'
import type { Passkey } from '../../src/ports.js'
import type { User } from '../../src/core/domain/types.js'

const CHROME_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

function passkey(over: Partial<Passkey> = {}): Passkey {
  return {
    id: 'pkey_1',
    userId: 'usr_1',
    credentialId: 'Y3JlZC1pZA',
    publicKey: 'cHVibGljLWtleQ',
    counter: 7,
    transports: ['internal'],
    deviceType: 'multiDevice',
    backedUp: true,
    name: 'MacBook',
    createdAt: Date.UTC(2026, 11, 1),
    lastUsedAt: null,
    ...over,
  }
}

describe('relyingParty', () => {
  it('binds passkeys to the BASE_URL host, and the origin to scheme, host and port', () => {
    expect(relyingParty('https://daybound.co')).toEqual({ id: 'daybound.co', origin: 'https://daybound.co' })
    expect(relyingParty('https://daybound.co/')).toEqual({ id: 'daybound.co', origin: 'https://daybound.co' })
    expect(relyingParty('http://localhost:8787')).toEqual({ id: 'localhost', origin: 'http://localhost:8787' })
  })
})

describe('sessionIsFresh', () => {
  const now = 1_000_000_000
  it('is true inside the window and false after it', () => {
    expect(sessionIsFresh({ createdAt: now }, now)).toBe(true)
    expect(sessionIsFresh({ createdAt: now - PASSKEY_FRESH_SESSION_MS }, now)).toBe(true)
    expect(sessionIsFresh({ createdAt: now - PASSKEY_FRESH_SESSION_MS - 1 }, now)).toBe(false)
  })
  it('is false for a session dated in the future', () => {
    expect(sessionIsFresh({ createdAt: now + 1 }, now)).toBe(false)
  })
})

describe('passkeyName', () => {
  it('trims, collapses whitespace and drops control characters', () => {
    expect(passkeyName('  Work\tlaptop \n ')).toBe('Work laptop')
    expect(passkeyName('a\u0000b')).toBe('a b')
  })
  it(`cuts to ${PASSKEY_NAME_MAX} characters without splitting an emoji`, () => {
    const name = passkeyName('🔑'.repeat(100))
    expect(Array.from(name)).toHaveLength(PASSKEY_NAME_MAX)
  })
  it('falls back to the browser that made it, or "Passkey"', () => {
    expect(passkeyName('', CHROME_MAC)).toBe('Chrome on macOS')
    expect(passkeyName('   ', 'curl/8.0')).toBe('Passkey')
    expect(defaultPasskeyName(undefined)).toBe('Passkey')
  })
})

describe('user handle', () => {
  it('round-trips the account id, and never the email', () => {
    const handle = base64Url(webauthnUserId('usr_abc'))
    expect(new TextDecoder().decode(fromBase64Url(handle))).toBe('usr_abc')
    expect(userHandleMatches(handle, 'usr_abc')).toBe(true)
    expect(userHandleMatches(handle, 'usr_other')).toBe(false)
  })
  it('accepts an answer without a handle: the credential id already named the account', () => {
    expect(userHandleMatches(undefined, 'usr_abc')).toBe(true)
    expect(userHandleMatches('', 'usr_abc')).toBe(true)
  })
})

describe('passkeysSection', () => {
  const base = { csrf: 'tok', tz: 'UTC', errors: {} }

  it('lists passkeys with rename, and remove plus the add form on a fresh session', () => {
    const html = passkeysSection({ ...base, panel: { list: [passkey()], fresh: true, defaultName: 'Chrome on macOS' } })
    expect(html).toContain('MacBook')
    expect(html).toContain('action="/dashboard/settings/passkeys/pkey_1/rename"')
    expect(html).toContain('action="/dashboard/settings/passkeys/pkey_1/delete"')
    expect(html).toContain('action="/dashboard/settings/passkeys" data-passkey-register hidden')
    expect(html).toContain('value="Chrome on macOS"')
    expect(html).toContain('name="csrf" value="tok"')
    expect(html).toContain('src="/daybound/passkeys.js"')
    // Never key material on the page.
    expect(html).not.toContain('cHVibGljLWtleQ')
    expect(html).not.toContain('Y3JlZC1pZA')
  })

  it('on an old session: no add form, no remove buttons, and says why', () => {
    const html = passkeysSection({ ...base, panel: { list: [passkey()], fresh: false, defaultName: 'x' } })
    expect(html).not.toContain('data-passkey-register')
    expect(html).not.toContain('/delete"')
    expect(html).toContain('/rename"')
    expect(html).toContain('needs a sign-in from the last 15 minutes')
  })

  it(`offers no add form at ${MAX_PASSKEYS_PER_USER} passkeys`, () => {
    const list = Array.from({ length: MAX_PASSKEYS_PER_USER }, (_, i) => passkey({ id: `pkey_${i}` }))
    const html = passkeysSection({ ...base, panel: { list, fresh: true, defaultName: 'x' } })
    expect(html).not.toContain('data-passkey-register')
    expect(html).toContain('the most an account can have')
  })

  it('escapes the name and shows the error', () => {
    const html = passkeysSection({
      ...base,
      errors: { passkey: 'That passkey is already added.' },
      panel: { list: [passkey({ name: '<b>x</b>' })], fresh: true, defaultName: 'x' },
    })
    expect(html).not.toContain('<b>x</b>')
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;')
    expect(html).toContain('That passkey is already added.')
  })
})

describe('account export', () => {
  it('lists passkeys by name and date, without the public key, credential id or counter', () => {
    const body = buildAccountExport({
      user: { id: 'usr_1', email: 'a@example.test', name: 'A', tz: 'UTC', slug: 'a' } as User,
      schedules: [], eventTypes: [], bookings: [], eventTypeTitles: {}, teams: [], connections: [], apiKeys: [],
      passkeys: [passkey({ lastUsedAt: Date.UTC(2026, 11, 2) })],
      webhooks: [], channels: [], polls: [], contracts: [], contractsDeletedAfterDays: null, invitations: { received: [], sent: [] }, teamNames: {}, now: Date.UTC(2026, 11, 3),
    })
    expect(body['passkeys']).toEqual([
      { id: 'pkey_1', name: 'MacBook', syncedToCloud: true, createdAt: '2026-12-01T00:00:00.000Z', lastUsedAt: '2026-12-02T00:00:00.000Z' },
    ])
    const text = JSON.stringify(body)
    expect(text).not.toContain('cHVibGljLWtleQ')
    expect(text).not.toContain('Y3JlZC1pZA')
  })
})

describe('browser bundle', () => {
  it('serves exactly the installed @simplewebauthn/browser bundle (re-copy it after an upgrade)', () => {
    const root = path.join(import.meta.dirname, '../..')
    const installed = readFileSync(path.join(root, 'node_modules/@simplewebauthn/browser/dist/bundle/index.umd.min.js'), 'utf8')
    const served = readFileSync(path.join(root, 'assets/daybound/vendor/simplewebauthn-browser.umd.min.js'), 'utf8')
    // The version the package.json pins is the version being served.
    const range = (JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { devDependencies: Record<string, string> })
      .devDependencies['@simplewebauthn/browser']
    expect(served.slice(0, 60)).toContain(`@simplewebauthn/browser@${range?.replace(/^[\^~]/, '')}`)
    expect(served).toBe(installed)
  })
})
