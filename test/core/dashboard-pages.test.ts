/**
 * Pure rendering of the dashboard chrome, the calendars page and the API
 * keys page — the markup decisions that a screenshot audit found wrong and
 * that nothing else pins down: which controls a broken connection offers,
 * what the copy says when there is no provider, where the one-time key is
 * shown, and what the shell says to a host who has no name yet.
 */

import { describe, expect, it } from 'vitest'
import type { ApiKey, CalendarConnection, User } from '../../src/core/domain/types.js'
import { apiKeysPage, connectionsPage, loginPage, revokeKeyPage, settingsPage } from '../../src/http/pages/dashboard.js'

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

const chrome = { brandName: 'Punctual', user, csrf: 'tok', emailDelivery: 'resend' as const }

function connection(patch: Partial<CalendarConnection> = {}): CalendarConnection {
  return {
    id: 'cal_1',
    userId: user.id,
    provider: 'google',
    providerAccountEmail: 'grace@gmail.example',
    encryptedTokens: 'cipher',
    keyVersion: 1,
    calendarIdsRead: ['primary'],
    calendarIdWrite: 'primary',
    syncStatus: 'ok',
    createdAt: 0,
    ...patch,
  }
}

const listed = [{ id: 'primary', name: 'grace@gmail.example', primary: true }]

describe('dashboard chrome', () => {
  it('lays the header out from the stylesheet, not an inline style the phone rule cannot beat', () => {
    const html = apiKeysPage({ ...chrome, keys: [] })
    expect(html).toContain('<header class="pu-dash-header">')
    expect(html).toContain('<nav class="db-dock" aria-label="Dashboard">')
    expect(html).toContain('<form class="pu-dash-signout" method="post" action="/logout">')
  })

  it('puts the pages in the dock and the account under the profile menu, role-aware, and leaves public login alone', () => {
    const html = apiKeysPage({ ...chrome, keys: [] })
    expect(html.match(/<nav class="db-dock"/g)).toHaveLength(1)
    const bar = html.slice(html.indexOf('<nav class="db-dock"'), html.indexOf('</nav>'))
    expect(bar).toContain('href="/dashboard/personalise"')
    expect(bar).toContain('href="/dashboard/availability"')
    expect(bar).toContain('href="/dashboard/polls"')
    expect(bar).not.toContain('/dashboard/bookings')
    expect(bar).toContain('href="/dashboard/insights"')
    // Account pages sit in the menu, which shows where you are.
    const menu = html.slice(html.indexOf('<details class="db-me'), html.indexOf('</details>'))
    expect(menu).toContain('<details class="db-me db-me-here">')
    expect(menu).toContain('href="/dashboard/api-keys" aria-current="page"')
    for (const page of ['connections', 'teams', 'settings']) expect(menu).toContain(`href="/dashboard/${page}"`)
    expect(menu).toContain('action="/logout"')
    expect(html).not.toContain('href="/dashboard/admin"')
    expect(html).toContain('href="/daybound/dashboard.css"')
    expect(html).toContain('src="/daybound/dashboard.js"')
    const admin = apiKeysPage({ ...chrome, user: { ...user, role: 'admin' }, keys: [] })
    expect(admin).toContain('href="/dashboard/admin"')
    const login = loginPage({ brandName: 'Daybound' })
    expect(login).not.toContain('/daybound/dashboard.')
    expect(login).not.toContain('daybound.theme')
  })

  it('nudges hosts with a blank name towards Personalise', () => {
    const nameless = { ...chrome, user: { ...user, name: '' } }
    const html = apiKeysPage({ ...nameless, keys: [] })
    expect(html).toContain('Add your name so guests know who they are booking with')
    expect(html).toContain('href="/dashboard/personalise#profile"')

    expect(apiKeysPage({ ...chrome, keys: [] })).not.toContain('Add your name')
    // Whitespace is not a name either.
    expect(apiKeysPage({ ...nameless, user: { ...user, name: '   ' }, keys: [] })).toContain('Add your name')
  })

  it('does not nudge on Settings itself — the profile already links to Personalise', () => {
    expect(settingsPage({ channels: [], ...chrome, user: { ...user, name: '' }, baseUrl: 'https://punctual.test' })).not.toContain('Add your name')
  })

  it('renders a status notice as a neutral strip, not a success badge', () => {
    const html = connectionsPage({ ...chrome, connections: [], availableProviders: [], notice: 'Calendar connected.' })
    expect(html).toContain('<p class="pu-notice" role="status">Calendar connected.</p>')
  })
})

describe('the email banner', () => {
  it('shows nothing when mail flows as configured, the misrouting when a named sender is unusable, the outage when nothing sends', async () => {
    const { settingsPage } = await import('../../src/http/pages/dashboard.js')
    const base = { ...chrome, baseUrl: 'https://punctual.test' }
    expect(settingsPage({ channels: [], ...base, emailDelivery: 'brevo' })).not.toContain('role="alert" class="pu-callout"')
    const misrouted = settingsPage({ channels: [], ...base, emailDelivery: 'resend', emailProblem: 'EMAIL_PROVIDER="sendgrid" is not one of cloudflare, resend, brevo, console; using resend' })
    expect(misrouted).toContain('Email is not going where you configured it to.')
    expect(misrouted).toContain('EMAIL_PROVIDER=&quot;sendgrid&quot;')
    const down = settingsPage({ channels: [], ...base, emailDelivery: 'console', emailProblem: 'EMAIL_PROVIDER=brevo but the BREVO_API_KEY secret is not set — emails are logged, not sent' })
    expect(down).toContain('Email is not configured — no one is receiving confirmations.')
    expect(down).toContain('BREVO_API_KEY secret is not set')
  })
})

describe('calendars page', () => {
  it('titles the connect card by how many calendars are already connected', () => {
    expect(connectionsPage({ ...chrome, connections: [], availableProviders: ['google'] })).toContain(
      '<h2>Connect a calendar</h2>',
    )
    expect(
      connectionsPage({
        ...chrome,
        connections: [{ connection: connection(), calendars: listed }],
        availableProviders: ['google'],
      }),
    ).toContain('<h2>Connect another calendar</h2>')
  })

  it('tells a host without a provider who can fix it, and where', () => {
    const html = connectionsPage({ ...chrome, connections: [], availableProviders: [] })
    expect(html).toContain('This deployment has no Google or Microsoft credentials yet')
    expect(html).toContain('href="/docs/self-hosting"')
    expect(html).toContain('otherwise ask your admin')
    expect(html).not.toContain("Set the provider's")
  })

  it('explains an un-enabled calendar API instead of showing an empty picker', () => {
    // The whole point of the message: the grant is fine, so the host's obvious
    // move (reconnect) returns them right here. Say so, and say what does work.
    const html = connectionsPage({
      ...chrome,
      connections: [
        {
          connection: connection(),
          calendars: [],
          problem: 'Enable the Google Calendar API for the Cloud project that owns your OAuth client: https://console.cloud.google.com/apis/library/calendar-json.googleapis.com',
        },
      ],
      availableProviders: ['google'],
    })
    expect(html).toContain('Could not list calendars')
    expect(html).toContain('Reconnecting will not help')
    expect(html).toContain('console.cloud.google.com/apis/library/calendar-json.googleapis.com')
    expect(html).toContain('role="alert"')
  })

  it('says nothing extra when the picker is simply empty', () => {
    // No `problem` means we do not know why, and inventing a cause would send
    // the host to a console setting that may be perfectly correct.
    const html = connectionsPage({
      ...chrome,
      connections: [{ connection: connection(), calendars: [] }],
      availableProviders: ['google'],
    })
    expect(html).not.toContain('Could not list calendars')
    expect(html).not.toContain('Reconnecting will not help')
  })

  it('offers only Reconnect and Disconnect on a connection that needs reconnecting', () => {
    const html = connectionsPage({
      ...chrome,
      connections: [{ connection: connection({ syncStatus: 'needs_reconnect' }), calendars: [] }],
      availableProviders: ['google'],
    })
    expect(html).toContain('href="/auth/google/start?purpose=calendar"')
    expect(html).toContain('action="/dashboard/connections/cal_1/disconnect"')
    expect(html).toContain('Needs reconnect')
    // The form would promise a Save that cannot work until the tokens are back.
    expect(html).not.toContain('Check these for conflicts')
    expect(html).not.toContain('>Save<')
    expect(html).not.toContain('action="/dashboard/connections/cal_1"')
  })

  it('keeps the form on a healthy connection, with Disconnect as a ghost on the Save row', () => {
    const html = connectionsPage({
      ...chrome,
      connections: [{ connection: connection(), calendars: listed }],
      availableProviders: ['google'],
    })
    expect(html).toContain('Check these for conflicts')
    expect(html).toContain('(primary)')
    expect(html).toContain('pu-btn pu-btn-ghost pu-btn-ghost-danger" type="submit" form="disconnect-cal_1"')
    expect(html).toContain('<form id="disconnect-cal_1" method="post" action="/dashboard/connections/cal_1/disconnect"')
    expect(html).not.toContain('pu-btn pu-btn-danger')
  })

  it('names a stored calendar id honestly when the provider would not list calendars', () => {
    const html = connectionsPage({
      ...chrome,
      connections: [{ connection: connection({ syncStatus: 'error', calendarIdsRead: ['work@x'] }), calendars: [] }],
      availableProviders: ['google'],
    })
    expect(html).toContain('work@x <span class="pu-muted">&mdash; could not list calendars</span>')
    expect(html).toContain('Sync error')
  })

  it.each([
    { listing: 'partial', calendars: listed },
    { listing: 'unavailable', calendars: [] },
  ])('preserves Google conflict and write-only choices when the listing is $listing', ({ calendars }) => {
    const saved = connection({ calendarIdsRead: ['primary', 'team@x'], calendarIdWrite: 'bookings@x' })
    const html = connectionsPage({
      ...chrome,
      connections: [{ connection: saved, calendars }],
      availableProviders: ['google'],
    })
    const reads = (html.match(/<input\b[^>]*>/g) ?? [])
      .filter((tag) => tag.includes('name="read"') && /\schecked\b/.test(tag) && !/\sdisabled\b/.test(tag))
      .map((tag) => tag.match(/value="([^"]*)"/)?.[1])
    expect(reads.sort()).toEqual(['primary', 'team@x'])
    const write = html.match(/<select\b[^>]*name="write"[^>]*>[\s\S]*?<\/select>/)?.[0]
    const selected = write?.match(/<option\b[^>]*\sselected\b[^>]*>/g)
    expect(selected).toHaveLength(1)
    expect(selected?.[0]).toContain('value="bookings@x"')
  })

  it('explains Microsoft mailbox checks without editable read controls and still offers a write destination', () => {
    const html = connectionsPage({
      ...chrome,
      connections: [{ connection: connection({ provider: 'microsoft' }), calendars: listed }],
      availableProviders: ['microsoft'],
    })
    expect(html).toMatch(/mailbox/i)
    expect(html).not.toContain('name="read"')
    const write = html.match(/<select\b[^>]*name="write"[^>]*>[\s\S]*?<\/select>/)?.[0]
    expect(write).not.toMatch(/<select\b[^>]*\sdisabled\b/)
    expect(write).toContain('value=""')
    expect(write).toContain('value="primary"')
  })

  it('keeps save and disconnect as separate CSRF-protected posts for each account', () => {
    const accounts = [connection(), connection({ id: 'cal_2', providerAccountEmail: 'other@x' })]
    const html = connectionsPage({
      ...chrome,
      connections: accounts.map((account) => ({ connection: account, calendars: listed })),
      availableProviders: ['google'],
    })
    const forms = html.match(/<form\b[^>]*>[\s\S]*?<\/form>/g) ?? []
    for (const { id } of accounts) {
      const path = '/dashboard/connections/' + id
      const save = forms.find((form) => form.includes('action="' + path + '"'))
      const disconnect = forms.find((form) => form.includes('action="' + path + '/disconnect"'))
      expect(save).not.toBe(disconnect)
      for (const form of [save, disconnect]) {
        expect(form).toContain('method="post"')
        const token = form?.match(/<input\b[^>]*name="csrf"[^>]*>/)?.[0]
        expect(token).toContain('value="' + chrome.csrf + '"')
      }
      expect(disconnect).toContain('id="disconnect-' + id + '"')
      expect(html).toContain('form="disconnect-' + id + '"')
    }
  })

  it('draws sync state with a dot as well as a colour, from the status tokens', () => {
    const ok = connectionsPage({ ...chrome, connections: [{ connection: connection(), calendars: listed }], availableProviders: [] })
    expect(ok).toContain('<span class="pu-badge pu-badge-dot">Connected</span>')
    const broken = connectionsPage({
      ...chrome,
      connections: [{ connection: connection({ syncStatus: 'needs_reconnect' }), calendars: [] }],
      availableProviders: [],
    })
    expect(broken).toContain('<span class="pu-badge pu-badge-dot pu-badge-danger">Needs reconnect</span>')
    expect(broken).not.toContain('class="pu-badge" style=')
  })
})

describe('API keys page', () => {
  const key: ApiKey = {
    id: 'key_1',
    userId: user.id,
    prefix: 'abc123',
    hashSha256: 'h',
    name: 'Zapier integration',
    scopes: ['read'],
    lastUsedAt: null,
    createdAt: 0,
  }

  it('offers scopes as two ticked checkboxes, never a text field', () => {
    const html = apiKeysPage({ ...chrome, keys: [] })
    expect(html).toContain('id="scope-read" name="scopes" type="checkbox" value="read" checked')
    expect(html).toContain('id="scope-write" name="scopes" type="checkbox" value="write" checked')
    expect(html).toContain('list event types, availability, bookings')
    expect(html).toContain('create, reschedule, cancel bookings')
    expect(html).not.toContain('<input id="scopes"')
  })

  it('echoes a failed submit: the typed name and the scopes that were ticked', () => {
    const html = apiKeysPage({
      ...chrome,
      keys: [],
      nameValue: 'Laptop',
      scopesValue: ['write'],
      errors: { scopes: 'Pick at least one scope' },
    })
    expect(html).toContain('value="Laptop"')
    expect(html).toContain('value="read">')
    expect(html).toContain('value="write" checked')
    expect(html).toContain('Pick at least one scope')
  })

  it('shows the one-time key whole, in a breakable block, with the header it goes in', () => {
    const raw = 'pk_abc123_' + 'x'.repeat(48)
    const html = apiKeysPage({ ...chrome, keys: [key], newKey: raw })
    expect(html).toContain(`<code id="new-key" class="pu-key">${raw}</code>`)
    expect(html).toContain('Authorization: Bearer &lt;key&gt;')
    expect(html).toContain('href="/docs/api"')
    expect(html).not.toContain(`value="${raw}"`)
  })

  it('asks before revoking with script, and links to a page that asks without it', () => {
    const html = apiKeysPage({ ...chrome, keys: [key] })
    expect(html).toContain(
      'onsubmit="return confirm(&quot;Revoke Zapier integration? Anything using it stops working immediately.&quot;)"',
    )
    expect(html).toContain('href="/dashboard/api-keys/key_1/revoke"')
    expect(html).toContain('action="/dashboard/api-keys/key_1/delete"')
  })

  it('the confirm page names the key and posts to the same revoke action', () => {
    const html = revokeKeyPage({ ...chrome, apiKey: key })
    expect(html).toContain('Revoke Zapier integration?')
    expect(html).toContain('pk_abc123')
    expect(html).toContain('<form method="post" action="/dashboard/api-keys/key_1/delete"')
    expect(html).toContain('name="csrf" value="tok"')
    expect(html).toContain('href="/dashboard/api-keys"')
  })
})
