/**
 * The 15-minute rule shared by every sensitive action, the fixed list of
 * places a "sign in again" detour may return to, and the owner's
 * "was this you?" email.
 */

import { describe, expect, it } from 'vitest'
import {
  REAUTH_TARGETS,
  RECENT_SIGN_IN_MS,
  hasRecentSignIn,
  reauthTarget,
} from '../../src/core/domain/auth-service.js'
import { PASSKEY_FRESH_SESSION_MS, sessionIsFresh } from '../../src/core/domain/passkeys.js'
import { accountChangeEmail } from '../../src/core/email-templates.js'

describe('hasRecentSignIn', () => {
  const now = 1_800_000_000_000
  it('is 15 minutes, measured from the sign-in, inclusive', () => {
    expect(RECENT_SIGN_IN_MS).toBe(15 * 60 * 1000)
    expect(hasRecentSignIn({ createdAt: now }, now)).toBe(true)
    expect(hasRecentSignIn({ createdAt: now - RECENT_SIGN_IN_MS }, now)).toBe(true)
    expect(hasRecentSignIn({ createdAt: now - RECENT_SIGN_IN_MS - 1 }, now)).toBe(false)
  })

  it('refuses a sign-in time in the future', () => {
    expect(hasRecentSignIn({ createdAt: now + 1 }, now)).toBe(false)
  })

  it('is the same rule passkeys use', () => {
    expect(PASSKEY_FRESH_SESSION_MS).toBe(RECENT_SIGN_IN_MS)
    for (const age of [0, RECENT_SIGN_IN_MS, RECENT_SIGN_IN_MS + 1, -1]) {
      expect(sessionIsFresh({ createdAt: now - age }, now)).toBe(hasRecentSignIn({ createdAt: now - age }, now))
    }
  })
})

describe('reauthTarget', () => {
  it('accepts only the named targets, each a page on this site where the action is confirmed again', () => {
    expect(reauthTarget('account')).toBe('account')
    expect(reauthTarget('api-keys')).toBe('api-keys')
    for (const path of Object.values(REAUTH_TARGETS)) expect(path).toMatch(/^\/dashboard\//)
  })

  it('refuses anything else, including URLs and object keys', () => {
    for (const raw of [null, undefined, '', 'https://evil.test', '//evil.test', '/dashboard', 'toString', '__proto__', 'constructor', 'app']) {
      expect(reauthTarget(raw)).toBeNull()
    }
  })
})

describe('accountChangeEmail', () => {
  const base = {
    brandName: 'Daybound',
    supportEmail: 'help@daybound.test',
    name: 'Laptop <script>',
    at: Date.UTC(2026, 11, 17, 14, 5),
    tz: 'Europe/Berlin',
    device: 'Chrome on macOS',
    settingsUrl: 'https://daybound.test/dashboard/settings#account',
  }

  it('names the change, the thing, when (in the owner\'s zone), the device, and what to do if it was not them', () => {
    const mail = accountChangeEmail({ ...base, change: 'api_key_created', access: 'read and write' })
    expect(mail.subject).toBe('A new API key was created · Daybound')
    expect(mail.text).toContain('API key: Laptop <script>')
    expect(mail.text).toContain('Access: read and write')
    expect(mail.text).toContain('15:05')
    expect(mail.text).toContain('Europe/Berlin')
    expect(mail.text).toContain('Device: Chrome on macOS')
    expect(mail.text).toContain('End all access')
    expect(mail.text).toContain(base.settingsUrl)
    expect(mail.html).toContain('Laptop &lt;script&gt;')
    expect(mail.html).not.toContain('<script>')
  })

  it('has words for each change', () => {
    expect(accountChangeEmail({ ...base, change: 'passkey_added' }).subject).toContain('A passkey was added')
    expect(accountChangeEmail({ ...base, change: 'passkey_removed' }).subject).toContain('A passkey was removed')
    expect(accountChangeEmail({ ...base, change: 'app_connected' }).subject).toContain('An app was connected')
  })

  it('keeps a hostile name out of the subject line', () => {
    const mail = accountChangeEmail({ ...base, change: 'app_connected', name: 'x\r\nBcc: a@b' })
    expect(mail.subject).not.toMatch(/[\r\n]/)
  })
})
