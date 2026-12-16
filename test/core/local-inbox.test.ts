/**
 * Daybound: the local inbox shows sign-in links on a localhost dev server
 * with no email provider, and nowhere else.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { createConsoleSender } from '../../src/adapters/email/index.js'
import { clearLocalInbox, isLocalInbox, localInboxEntries } from '../../src/adapters/email/local-inbox.js'
import { loginPage } from '../../src/http/pages/dashboard.js'
import { localInboxPage } from '../../src/http/pages/local-inbox.js'

describe('isLocalInbox', () => {
  it('is on only for the console sender on a localhost http origin', () => {
    expect(isLocalInbox({ emailDelivery: 'console', baseUrl: 'http://localhost:8787' })).toBe(true)
    expect(isLocalInbox({ emailDelivery: 'console', baseUrl: 'http://127.0.0.1:8787' })).toBe(true)
  })

  it('is off on a public origin even with no email provider', () => {
    expect(isLocalInbox({ emailDelivery: 'console', baseUrl: 'https://daybound.co' })).toBe(false)
    expect(isLocalInbox({ emailDelivery: 'console', baseUrl: 'http://localhost.evil.com' })).toBe(false)
    expect(isLocalInbox({ emailDelivery: 'console', baseUrl: 'not a url' })).toBe(false)
  })

  it('is off whenever a real email provider is configured', () => {
    for (const emailDelivery of ['cloudflare', 'resend', 'brevo'] as const) {
      expect(isLocalInbox({ emailDelivery, baseUrl: 'http://localhost:8787' })).toBe(false)
    }
  })
})

describe('console sender keeps emails for the local inbox', () => {
  beforeEach(() => clearLocalInbox())

  it('records each email, newest first', async () => {
    const sender = createConsoleSender()
    await sender.send({ to: 'a@example.com', subject: 'First', html: '', text: 'one' })
    await sender.send({ to: 'b@example.com', subject: 'Second', html: '', text: 'two' })
    expect(localInboxEntries().map((e) => e.subject)).toEqual(['Second', 'First'])
  })
})

describe('localInboxPage', () => {
  it('makes the sign-in link clickable and escapes everything else', () => {
    const html = localInboxPage('Daybound', [
      {
        at: 0,
        to: 'a@example.com',
        subject: '<b>Sign in</b>',
        text: 'Open http://localhost:8787/auth/callback?token=abc_123 to sign in',
      },
    ])
    expect(html).toContain('<a href="http://localhost:8787/auth/callback?token=abc_123">')
    expect(html).toContain('&lt;b&gt;Sign in&lt;/b&gt;')
    expect(html).not.toContain('<b>Sign in</b>')
  })
})

describe('login page points at the local inbox only when asked to', () => {
  it('shows the link after sending on a local instance', () => {
    const html = loginPage({ brandName: 'Daybound', providers: [], sent: true, localInbox: true })
    expect(html).toContain('href="/dev/inbox"')
  })

  it('stays silent otherwise', () => {
    const html = loginPage({ brandName: 'Daybound', providers: [], sent: true })
    expect(html).not.toContain('/dev/inbox')
  })
})
