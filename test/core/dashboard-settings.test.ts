import { describe, expect, it } from 'vitest'
import type { User } from '../../src/core/domain/types.js'
import { settingsPage, type SettingsPageData } from '../../src/http/pages/dashboard.js'

const user: User = {
  id: 'u_host',
  email: 'grace@example.com',
  name: 'Grace Hopper',
  tz: 'America/New_York',
  slug: 'grace',
  avatarKey: null,
  company: null,
  jobTitle: null,
  companyUrl: null,
  role: 'member',
  createdAt: 0,
}

/**
 * Regression: the slug-change caution was a multi-sentence paragraph with an
 * inline <code>, rendered with the `.pu-err` class — meant for a short
 * one-line field error and styled `display:flex`, which splits a long
 * paragraph's text nodes into separate flex items instead of letting it wrap
 * normally. Found via a live dashboard QA pass: the slug value visually
 * landed in its own column next to the warning text.
 */
describe('settingsPage slug-change caution', () => {
  it('does not reuse .pu-err (flex, built for one-line field errors) for the standing warning', () => {
    const html = settingsPage({ channels: [], brandName: 'Punctual', user, csrf: 'tok', emailDelivery: 'brevo', baseUrl: 'https://punctual.test' })
    expect(html).toContain('pu-callout')
    // .pu-err is still fine elsewhere on the page (an actual field error).
    const calloutSection = html.slice(html.indexOf('pu-callout'), html.indexOf('</div>', html.indexOf('pu-callout')))
    expect(calloutSection).not.toContain('pu-err')
  })

  it('still names the current slug in the warning text', () => {
    const html = settingsPage({ channels: [], brandName: 'Punctual', user, csrf: 'tok', emailDelivery: 'brevo', baseUrl: 'https://punctual.test' })
    expect(html).toContain('<code>/grace</code>')
  })
})

describe('settingsPage photo section', () => {
  it('shows an initials badge and no Remove button when nothing is uploaded', () => {
    const html = settingsPage({ channels: [], brandName: 'Punctual', user, csrf: 'tok', emailDelivery: 'brevo', baseUrl: 'https://punctual.test' })
    expect(html).toContain('>G<') // initial of "Grace Hopper"
    expect(html).not.toContain('/dashboard/settings/avatar/delete')
    expect(html).toContain('action="/dashboard/settings/avatar"')
    expect(html).toContain('enctype="multipart/form-data"')
  })

  it('shows the uploaded photo and a Remove button once avatarKey is set', () => {
    const withAvatar = { ...user, avatarKey: 'abc123-thumb.webp' }
    const html = settingsPage({ channels: [], brandName: 'Punctual', user: withAvatar, csrf: 'tok', emailDelivery: 'brevo', baseUrl: 'https://punctual.test' })
    expect(html).toContain('/avatars/abc123-thumb.webp')
    expect(html).toContain('action="/dashboard/settings/avatar/delete"')
  })

  it('renders the avatar field error under the photo form', () => {
    const html = settingsPage({
      channels: [],
      brandName: 'Punctual',
      user,
      csrf: 'tok', emailDelivery: 'brevo', baseUrl: 'https://punctual.test',
      errors: { avatar: 'PNG, JPEG or WebP images only' },
    })
    expect(html).toContain('PNG, JPEG or WebP images only')
  })
})

const page = (u: User = user) =>
  settingsPage({ channels: [], brandName: 'Punctual', user: u, csrf: 'tok', emailDelivery: 'brevo', baseUrl: 'https://punctual.test/' })

/**
 * A host who never filled in their name shipped a booking page headed by
 * whatever `defaultNameFrom` made of their email — and the settings page
 * hid that behind an initials badge borrowed from the slug.
 */
describe('settingsPage identity', () => {
  it('requires a name and says what it is for', () => {
    const html = page()
    const nameInput = html.slice(html.indexOf('<input id="name"'), html.indexOf('>', html.indexOf('<input id="name"')))
    expect(nameInput).toContain(' required')
    expect(nameInput).toContain('placeholder="Your name, as guests will see it"')
  })

  it('shows the sign-in address read-only, and says it cannot be changed here', () => {
    const html = page()
    expect(html).toContain('Signed in as <code>grace@example.com</code>')
    expect(html).toContain('The sign-in address can&rsquo;t be changed here.')
    expect(html).not.toContain('name="email"')
  })

  it('renders a neutral ring, not the slug initial, when the name is blank', () => {
    const html = page({ ...user, name: '' })
    expect(html).not.toContain('>G<')
    expect(html).toContain('>?</div>')
    const badge = html.slice(html.lastIndexOf('<div aria-hidden="true"', html.indexOf('>?</div>')), html.indexOf('>?</div>'))
    expect(badge).toContain('var(--pu-paper-dim)')
    expect(badge).not.toContain('var(--pu-green-700)')
  })
})

describe('settingsPage structure', () => {
  it('lifts the title and lede above the cards, like Calendars and API keys', () => {
    const html = page()
    const h1 = html.indexOf('<h1>Settings</h1>')
    const firstCard = html.indexOf('<section class="pu-card"')
    expect(h1).toBeGreaterThan(-1)
    expect(h1).toBeLessThan(firstCard)
  })

  it('warns about the slug change in the warn tint, briefly, and links the live booking page', () => {
    const html = page()
    expect(html).toContain('pu-callout pu-callout-warn')
    expect(html).toContain('redirect from <code>/grace</code>')
    expect(html).not.toContain('role="alert" class="pu-callout"')
    expect(html).toContain('href="https://punctual.test/grace">View your booking page</a>')
  })
})

describe('settings sections', () => {
  const page: SettingsPageData = { channels: [], brandName: 'Daybound', user, csrf: 'tok', emailDelivery: 'brevo', baseUrl: 'https://daybound.test' }
  const render = (options: Partial<SettingsPageData> = {}) => settingsPage({ ...page, ...options })

  it('starts on Profile with links to the four sections and sensitive controls folded away', () => {
    const html = render()
    expect(html).toContain('data-section="profile"')
    for (const id of ['profile', 'appearance', 'notifications', 'account']) {
      expect(html).toContain('href="#' + id + '"')
      expect(html).toContain('class="db-pane" id="' + id + '"')
    }
    expect(html).toContain('<details id="booking-link">')
    expect(html).toContain('<details class="db-delete">')
    expect(html.match(/class="db-control" name="booking-design" open/g)).toHaveLength(1)
  })

  it('offers five layouts and five photo shapes in the profile form with one selected in each group', () => {
    const html = render({ user: { ...user, profileCard: 'editorial', avatarShape: 'square' } })
    const form = html.split('action="/dashboard/settings/profile"')[1]!.split('</form>')[0]!
    const values = (name: string, selected: string) => {
      const inputs = (form.match(/<input\b[^>]*>/g) ?? []).filter((tag) => tag.includes(`name="${name}"`))
      for (const tag of inputs) expect(tag).toContain('type="radio"')
      const checked = inputs.filter((tag) => tag.includes(' checked'))
      expect(checked).toHaveLength(1)
      expect(checked[0]).toContain(`value="${selected}"`)
      return inputs.map((tag) => /value="([^"]+)"/.exec(tag)?.[1]).sort()
    }
    expect(values('profile_card', 'editorial')).toEqual(['editorial', 'folio', 'minimal', 'portrait', 'studio'])
    expect(values('avatar_shape', 'square')).toEqual(['arch', 'circle', 'portrait', 'rounded', 'square'])
    expect(html).toContain('data-card="editorial" data-shape="square"')
    expect(html).toContain('href="/daybound/card.css"')
  })

  it('escapes the description in the profile editor and the guest preview, with the same length limit as the server', () => {
    const profileDescription = 'Design & research\n</textarea><script>bad()</script>'
    const html = render({ user: { ...user, profileDescription } })
    const escaped = 'Design &amp; research\n&lt;/textarea&gt;&lt;script&gt;bad()&lt;/script&gt;'
    expect(html).toMatch(/<textarea[^>]*name="profile_description"[^>]*maxlength="400"/)
    expect(html).toContain(`>${escaped}</textarea>`)
    expect(html).toContain(`<p class="db-bio">${escaped}</p>`)
    expect(html).not.toContain('<script>bad()')
    expect(html).toContain('data-card="studio" data-shape="circle"')
  })

  it('keeps the morning digest independent of profile updates', () => {
    const html = render({ user: { ...user, digestHour: 8 } })
    const profile = html.split('action="/dashboard/settings/profile"')[1]!.split('</form>')[0]!
    const digest = html.split('action="/dashboard/settings/digest"')[1]!.split('</form>')[0]!
    expect(profile).not.toContain('name="digest_hour"')
    expect(digest).toContain('name="digest_hour"')
    expect(digest).toContain('<option value="8" selected>')
    expect(digest).toContain('name="csrf"')
    expect(digest).not.toContain('name="name"')
  })

  it('reveals the affected section after a submission, including nested controls', () => {
    const html = render({ lookFocus: true, lookGroup: 'media', errors: { 'look-video': 'Invalid video' } })
    expect(html).toContain('data-section="appearance"')
    expect(html).toMatch(/name="booking-design" open>\s*<summary>Photo &amp; video/)
    expect(html).toContain('href="/dashboard/settings#profile"')
    expect(render({ errors: { digest_hour: 'Invalid hour' } })).toContain('data-section="notifications"')
    expect(render({ errors: { channel: 'Invalid channel' } })).toContain('data-section="notifications"')
    expect(render({ errors: { slug: 'Invalid link' } })).toContain('<details id="booking-link" open>')
    const account = render({ errors: { delete_account: 'Wrong address' } })
    expect(account).toContain('data-section="account"')
    expect(account).toContain('<details class="db-delete" open>')
  })
})
