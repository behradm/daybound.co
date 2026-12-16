/**
 * Daybound: the local inbox shows sign-in links on a localhost dev server
 * with no email provider, and nowhere else.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { createConsoleSender } from '../../src/adapters/email/index.js'
import {
  clearLocalInbox,
  isLocalInbox,
  isLocalUrl,
  localInboxAllowed,
  localInboxEntries,
} from '../../src/adapters/email/local-inbox.js'
import { loginPage } from '../../src/http/pages/dashboard.js'
import { localInboxPage } from '../../src/http/pages/local-inbox.js'

describe('local inbox gate', () => {
  const local = { emailDelivery: 'console' as const, baseUrl: 'http://localhost:8787' }

  it('needs the explicit LOCAL_INBOX=1 opt-in', () => {
    expect(localInboxAllowed({ ...local, optIn: '1' })).toBe(true)
    // A deployment with BASE_URL unset falls back to http://localhost:8787 in src/index.ts:
    // without the opt-in it must stay off.
    for (const optIn of [undefined, '', '0', 'true']) {
      expect(localInboxAllowed({ ...local, optIn })).toBe(false)
    }
  })

  it('is off on a public origin even with the opt-in and no email provider', () => {
    for (const baseUrl of ['https://daybound.co', 'http://localhost.evil.com', 'https://localhost:8787', 'not a url']) {
      expect(localInboxAllowed({ emailDelivery: 'console', baseUrl, optIn: '1' })).toBe(false)
    }
  })

  it('is off whenever a real email provider is configured', () => {
    for (const emailDelivery of ['cloudflare', 'resend', 'brevo'] as const) {
      expect(localInboxAllowed({ emailDelivery, baseUrl: 'http://localhost:8787', optIn: '1' })).toBe(false)
      expect(isLocalInbox({ emailDelivery, baseUrl: 'http://localhost:8787', localInbox: true })).toBe(false)
    }
  })

  it('isLocalInbox needs the resolved flag', () => {
    expect(isLocalInbox({ ...local, localInbox: true })).toBe(true)
    expect(isLocalInbox(local)).toBe(false)
  })

  it('recognises only this machine as a local request', () => {
    expect(isLocalUrl('http://localhost:8787/dev/inbox')).toBe(true)
    expect(isLocalUrl('http://127.0.0.1:8787/dev/inbox')).toBe(true)
    expect(isLocalUrl('https://daybound.co/dev/inbox')).toBe(false)
    expect(isLocalUrl('http://localhost.evil.com/dev/inbox')).toBe(false)
  })
})

describe('console sender keeps emails only for an allowed local inbox', () => {
  beforeEach(() => clearLocalInbox())

  it('records each email, newest first, when asked to', async () => {
    const sender = createConsoleSender({ keepForLocalInbox: true })
    await sender.send({ to: 'a@example.com', subject: 'First', html: '', text: 'one' })
    await sender.send({ to: 'b@example.com', subject: 'Second', html: '', text: 'two' })
    expect(localInboxEntries().map((e) => e.subject)).toEqual(['Second', 'First'])
  })

  it('keeps the .ics attachment and offers it for download', async () => {
    const ics = 'BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nEND:VCALENDAR\r\n'
    const content = btoa(ics)
    await createConsoleSender({ keepForLocalInbox: true }).send({
      to: 'guest@example.com',
      subject: 'Booked',
      html: '',
      text: 'You are booked',
      attachments: [{ filename: 'invite.ics', content, contentType: 'text/calendar; method=REQUEST' }],
    })
    const [entry] = localInboxEntries()
    expect(entry?.attachments).toEqual([{ filename: 'invite.ics', content, contentType: 'text/calendar; method=REQUEST' }])
    const html = localInboxPage('Daybound', localInboxEntries())
    expect(html).toContain(`<a download="invite.ics" href="data:text/calendar;base64,${content}">invite.ics</a>`)
    // Anything that is not plain base64 is never put into an href.
    const odd = localInboxPage('Daybound', [{ ...entry!, attachments: [{ filename: 'x.ics', content: '"><script>', contentType: 'text/calendar' }] }])
    expect(odd).not.toContain('<script>')
    expect(odd).not.toContain('Attachments:')
  })

  it('keeps nothing by default', async () => {
    await createConsoleSender().send({ to: 'a@example.com', subject: 'Sign in', html: '', text: 'secret link' })
    expect(localInboxEntries()).toEqual([])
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
