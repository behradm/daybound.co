/**
 * The sign-in page's framing. A magic link is sign-in and sign-up at once,
 * so on an open instance the page has to say that a stranger is in the
 * right place — the alternative is a "Sign in" heading and a hunt for a
 * register button that does not exist.
 */

import { describe, expect, it } from 'vitest'
import { confirmSignInPage, loginPage } from '../../src/http/pages/dashboard.js'

describe('loginPage', () => {
  it('carries the wordmark above the heading, in both states', () => {
    for (const data of [{ sent: false }, { sent: true }]) {
      const html = loginPage({ brandName: 'Punctual', ...data })
      const mark = html.indexOf('<a class="pu-mark" href="/"')
      expect(html).toContain('>punctual<span>:</span></a>')
      expect(mark).toBeGreaterThan(-1)
      expect(mark).toBeLessThan(html.indexOf('<h1>'))
    }
  })

  it('says the link also creates an account when sign-ups are open, in the heading alone', () => {
    const html = loginPage({ brandName: 'Punctual', signupsOpen: true })
    expect(html).toContain('<h1>Sign in or create an account</h1>\n  <form method="post" action="/login">')
  })

  it('says only "Sign in" on a closed or allowlisted instance, and when the caller passed nothing', () => {
    for (const signupsOpen of [false, undefined]) {
      const html = loginPage({ brandName: 'Punctual', signupsOpen })
      expect(html).toContain('<h1>Sign in</h1>')
      expect(html).not.toContain('create an account')
      expect(html).not.toContain('creates your account')
    }
  })

  it('offers the email link and a passkey, and no Google or Microsoft sign-in (pt8)', () => {
    const html = loginPage({ brandName: 'Punctual' })
    expect(html).toContain('action="/login"')
    expect(html).toContain('action="/auth/passkey"')
    expect(html).toContain('Sign in with passkey')
    // Hidden until the script finds a browser that can use passkeys.
    expect(html).toMatch(/<form method="post" action="\/auth\/passkey" data-passkey-signin hidden/)
    expect(html).toContain('src="/daybound/vendor/simplewebauthn-browser.umd.min.js"')
    expect(html).toContain('src="/daybound/passkeys.js"')
    // Browser autofill of saved passkeys (conditional UI).
    expect(html).toContain('autocomplete="email webauthn"')
    expect(html).not.toContain('purpose=identity')
    expect(html).not.toMatch(/Continue with (Google|Microsoft)/)
  })

  it('shows a passkey error beside the passkey button, visible, not under the email field', () => {
    const html = loginPage({ brandName: 'Punctual', passkeyError: 'That passkey did not sign you in.' })
    expect(html).toMatch(/data-passkey-signin\s/)
    expect(html).not.toMatch(/data-passkey-signin hidden/)
    expect(html).toContain('That passkey did not sign you in.')
    expect(html).not.toContain('id="err-email"')
  })

  it('has no passkey button on the "check your inbox" state', () => {
    expect(loginPage({ brandName: 'Punctual', sent: true })).not.toContain('/auth/passkey')
  })

  it('never lets the policy wording leak into the neutral "sent" state', () => {
    const html = loginPage({ brandName: 'Punctual', signupsOpen: true, sent: true })
    expect(html).toContain('<h1>Check your inbox</h1>')
    expect(html).not.toContain('create an account')
  })

  it('links the terms, privacy policy and imprint under the form, and the home page from the logo on every state', () => {
    const legal = loginPage({ brandName: 'Daybound' }).split('<p class="legal">')[1]!.split('</p>')[0]!
    for (const href of ['/terms', '/dpa', '/privacy', '/imprint']) expect(legal).toContain(`href="${href}"`)
    for (const html of [
      loginPage({ brandName: 'Daybound', sent: true }),
      confirmSignInPage({ brandName: 'Daybound', email: 'someone@example.com', token: 'test', nonce: 'nonce', action: '/auth/verify' }),
    ]) {
      expect(html).toContain('<a class="pu-mark" href="/">')
    }
  })

  it('keeps the artwork, clock and photo picker separate from every sign-in form', () => {
    for (const html of [
      loginPage({ brandName: 'Daybound' }),
      loginPage({ brandName: 'Daybound', sent: true }),
      loginPage({ brandName: 'Daybound', again: true, email: 'someone@example.com' }),
      confirmSignInPage({ brandName: 'Daybound', email: 'someone@example.com', token: 'test', nonce: 'nonce', action: '/auth/verify' }),
    ]) {
      expect(html).toContain('<meta name="robots" content="noindex">')
      expect(html).toContain('src="/daybound/clock.js"')
      expect(html).toContain('class="clock-ui" hidden')
      const clock = html.slice(html.indexOf('<aside class="clock"'))
      expect(clock).toContain('type="file"')
      expect(clock).not.toContain('someone@example.com')
      expect(clock).not.toContain('<form')
      expect(html.lastIndexOf('</form>')).toBeLessThan(html.indexOf('<aside class="clock"'))
    }
  })

  it('escapes the brand, email and error in the new sign-in layout', () => {
    const html = loginPage({ brandName: '<x-brand>', email: '"><x-address>', error: '<x-error>' })
    expect(html).not.toContain('<x-')
    expect(html).toContain('aria-describedby="err-email"')
    expect(html).toContain('id="err-email">&lt;x-error&gt;')
  })
})
