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

const page: SettingsPageData = { channels: [], brandName: 'Daybound', user, csrf: 'tok', emailDelivery: 'brevo', baseUrl: 'https://daybound.test/' }
const render = (options: Partial<SettingsPageData> = {}) => settingsPage({ ...page, ...options })
const profile = (html: string) => html.split('id="profile"')[1]!.split('id="appearance"')[0]!

describe('settingsPage identity', () => {
  it('uses the guest card for a read-only summary and keeps all edits in Personalise', () => {
    const card = profile(render())
    expect(card).toContain('>Grace Hopper<')
    expect(card).toContain('>G<')
    expect(card).not.toContain('<form')
    expect(card).not.toContain('<input')
    expect(card).toContain('href="/dashboard/personalise#profile">Edit in Personalise</a>')
    expect(card).toContain('href="/dashboard/personalise#booking-link">Change booking link</a>')
  })

  it('shows the public photo, card, shape and organisation with no duplicate photo controls', () => {
    const html = render({ user: {
      ...user, avatarKey: 'abc123-thumb.webp', profileCard: 'editorial', avatarShape: 'square',
      company: 'Acme', jobTitle: 'Founder', companyUrl: 'https://acme.example',
    } })
    const card = profile(html)
    expect(card).toContain('data-card="editorial" data-shape="square"')
    expect(card).toContain('href="/daybound/card.css"')
    expect(card).toContain('/avatars/abc123-thumb.webp')
    expect(card).toContain('Founder')
    expect(card).toContain('href="https://acme.example"')
    expect(card).toContain('>Acme</a>')
    expect(html).not.toContain('/dashboard/settings/avatar')
  })

  it('uses the same current public URL for copying and viewing', () => {
    const card = profile(render())
    expect(card).toContain('daybound.test/grace</span>')
    expect(card).toContain('data-copy="https://daybound.test/grace"')
    expect(card).toContain('aria-label="Copy link for your booking page"')
    expect(card).toContain('href="https://daybound.test/grace" target="_blank" rel="noopener">View booking page')
  })

  it('preserves validation feedback for older forms without turning rejected values into links', () => {
    const html = render({
      errors: { avatar: 'PNG, JPEG or WebP images only', name: 'Name is required', slug: 'Invalid link', company_url: 'Invalid URL' },
      slugValue: 'wrong', companyUrlValue: 'javascript:alert(1)',
    })
    expect(html).toContain('data-section="profile"')
    const card = profile(html)
    for (const error of ['PNG, JPEG or WebP images only', 'Name is required', 'Invalid link', 'Invalid URL']) {
      expect(card).toContain(error)
    }
    expect(card).toContain('data-copy="https://daybound.test/grace"')
    expect(card).not.toContain('javascript:alert(1)')
  })

  it('shows the sign-in address read-only, and says it cannot be changed here', () => {
    const html = render()
    expect(html).toContain('Signed in as <code>grace@example.com</code>')
    expect(html).toContain('The sign-in address can&rsquo;t be changed here.')
    expect(html).not.toContain('name="email"')
  })

  it('renders a neutral ring, not the slug initial, when the name is blank', () => {
    const html = render({ user: { ...user, name: '' } })
    expect(html).not.toContain('>G<')
    expect(html).toContain('>?</div>')
    const badge = html.slice(html.lastIndexOf('<div aria-hidden="true"', html.indexOf('>?</div>')), html.indexOf('>?</div>'))
    expect(badge).toContain('var(--pu-paper-dim)')
    expect(badge).not.toContain('var(--pu-green-700)')
  })
})

describe('settings sections', () => {
  it('starts on Profile with links to the four sections and sensitive controls folded away', () => {
    const html = render()
    expect(html).toContain('data-section="profile"')
    for (const id of ['profile', 'appearance', 'notifications', 'account']) {
      expect(html).toContain('href="#' + id + '"')
      expect(html).toContain('class="db-pane" id="' + id + '"')
    }
    expect(html).toContain('<h1>Settings</h1>')
    expect(html.indexOf('<h1>Settings</h1>')).toBeLessThan(html.indexOf('id="profile"'))
    expect(html).toContain('<details id="background-media" class="db-control"')
    expect(html).toContain('<details class="db-delete">')
    expect(html.match(/class="db-control" name="booking-design" open/g)).toHaveLength(1)
  })

  it('escapes the description in the saved card', () => {
    const profileDescription = 'Design & research\n</textarea><script>bad()</script>'
    const html = render({ user: { ...user, profileDescription } })
    const escaped = 'Design &amp; research\n&lt;/textarea&gt;&lt;script&gt;bad()&lt;/script&gt;'
    expect(html).toContain(`<p class="db-bio">${escaped}</p>`)
    expect(html).not.toContain('<script>bad()')
    expect(html).toContain('data-card="studio" data-shape="circle"')
  })

  it('keeps the morning digest independent of profile updates', () => {
    const html = render({ user: { ...user, digestHour: 8 } })
    const digest = html.split('action="/dashboard/settings/digest"')[1]!.split('</form>')[0]!
    expect(profile(html)).not.toContain('name="digest_hour"')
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
    const account = render({ errors: { delete_account: 'Wrong address' } })
    expect(account).toContain('data-section="account"')
    expect(account).toContain('<details class="db-delete" open>')
  })
})
