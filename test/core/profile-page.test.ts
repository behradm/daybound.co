import { describe, expect, it } from 'vitest'
import type { EventType, Team, User } from '../../src/core/domain/types.js'
import { lookOf } from '../../src/core/domain/booking-look.js'
import { embedOptionsFromQuery } from '../../src/http/embed-options.js'
import { profilePage, publicMeetingTypes, type ProfilePageData } from '../../src/http/pages/profile.js'

const host: User = {
  id: 'u_host', email: 'grace@example.com', name: 'Grace <script>alert(1)</script>', tz: 'UTC', slug: 'grace',
  avatarKey: null, company: 'Acme & Co', jobTitle: null, companyUrl: null, role: 'member', createdAt: 0,
}
const team: Team = { id: 't_1', name: 'Sales', slug: 'sales', logoKey: null, createdAt: 0 } as Team

function et(patch: Partial<EventType>): EventType {
  return {
    id: 'et_1', ownerUserId: 'u_host', ownerTeamId: null, schedulingType: 'personal', slug: 'intro', title: 'Intro call',
    description: '', durationMinutes: 30, slotIntervalMinutes: null, bufferBeforeMinutes: 0, bufferAfterMinutes: 0,
    minNoticeMinutes: 0, maxHorizonDays: 60, maxPerDay: null, locationType: 'phone', locationValue: null, questions: [],
    active: true, createdAt: 0, scheduleId: null, ...patch,
  }
}

describe('which meeting types a public page lists', () => {
  const types = [
    et({ id: 'a' }),
    et({ id: 'hidden', active: false }),
    et({ id: 'someone-else', ownerUserId: 'u_other' }),
    et({ id: 'teams', ownerUserId: null, ownerTeamId: 't_1', schedulingType: 'round_robin' }),
    et({ id: 'other-team', ownerUserId: null, ownerTeamId: 't_2', schedulingType: 'round_robin' }),
    et({ id: 'team-hidden', ownerUserId: null, ownerTeamId: 't_1', active: false }),
  ]
  it("a host's: their own active personal ones only", () => {
    expect(publicMeetingTypes({ kind: 'user', user: host }, types).map((t) => t.id)).toEqual(['a'])
  })
  it("a team's: the team's own active ones only", () => {
    expect(publicMeetingTypes({ kind: 'team', team }, types).map((t) => t.id)).toEqual(['teams'])
  })
})

describe('the page', () => {
  const data = (patch: Partial<ProfilePageData> = {}): ProfilePageData => ({
    owner: { kind: 'user', user: host }, ownerSlug: 'grace',
    eventTypes: [et({ title: 'Talk <now>', description: '"quoted" & <b>bold</b>' })],
    brandName: 'Daybound', baseUrl: 'https://book.example/', guestTimezone: null, look: null,
    embed: false, embedOptions: null, panel: false, ...patch,
  })

  it('escapes every host and meeting type value', () => {
    const html = profilePage(data())
    expect(html).not.toContain('<script>alert(1)')
    expect(html).toContain('Grace &lt;script&gt;')
    expect(html).toContain('Talk &lt;now&gt;')
    expect(html).toContain('&quot;quoted&quot; &amp; &lt;b&gt;bold&lt;/b&gt;')
    expect(html).toContain('Acme &amp; Co')
  })

  it.each([
    ['studio', 'portrait'],
    ['folio', 'circle'],
    ['editorial', 'arch'],
    ['portrait', 'square'],
    ['minimal', 'rounded'],
  ] as const)('renders the %s card independently of the %s photo shape', (profileCard, avatarShape) => {
    const user = {
      ...host, profileCard, avatarShape, avatarKey: `${'a'.repeat(64)}-thumb.webp`,
      profileDescription: 'Research & design.\n</p><script>bad()</script>',
    }
    const html = profilePage(data({ owner: { kind: 'user', user } }))
    expect(html).toContain(`data-card="${profileCard}" data-shape="${avatarShape}"`)
    expect(html).toContain(`src="/avatars/${user.avatarKey}"`)
    expect(html).toContain('<p class="db-bio">Research &amp; design.\n&lt;/p&gt;&lt;script&gt;bad()&lt;/script&gt;</p>')
    expect(html).not.toContain('<script>bad()')
    expect(html).toContain('<h1 class="pu-host-name">Grace &lt;script&gt;')
    expect(html).toContain('href="/grace/intro?first=1"')
  })

  it('keeps links usable without scripts and waits for the guest to choose before loading availability', () => {
    const html = profilePage(data())
    expect(html).toContain('data-card="studio" data-shape="circle"')
    expect(html).not.toContain('class="db-bio"')
    expect(html).toContain('href="/grace/intro?first=1"')
    expect(html).not.toContain('aria-label="Availability"')
    expect(html).not.toContain('src="/daybound/availability.js"')
    const teaser = profilePage(data({ embed: true, panel: true }))
    expect(teaser).toContain('href="/grace/intro?embed=1"')
    expect(teaser).not.toContain('src="/daybound/availability.js"')
    expect(teaser).not.toContain('aria-label="Availability"')
  })

  it('lets guests find a type in a long list and distinguishes identical titles by link', () => {
    const eventTypes = Array.from({ length: 12 }, (_, i) => et({ slug: `design-${i}`, title: i < 2 ? 'Design' : `Workshop ${i}` }))
    const html = profilePage(data({ eventTypes }))
    expect(html).toContain('data-meeting-search')
    expect(html).toContain(' · /design-0</span>')
    expect(html).toContain(' · /design-1</span>')
    expect(html).not.toContain(' · /design-2</span>')
    expect(html).not.toContain('db-availability')
    expect(profilePage(data({ eventTypes: eventTypes.slice(0, 2) }))).not.toContain('data-meeting-search')
  })

  it('uses the active theme, colour or library poster on the cover, without duplicating video playback', () => {
    const look = { bookingPreset: 'ribbon', bookingBackground: '#accdef', bookingMedia: 'video-04' }
    const cover = (fields: Parameters<typeof lookOf>[0]) => {
      const html = profilePage(data({ look: lookOf(fields) }))
      return html.split('class="db-cover"')[1]!.split('</div>')[0]!
    }
    expect(cover({ bookingPreset: 'ribbon' })).toContain('class="db-print"')
    expect(cover({ ...look, bookingMedia: null })).toContain('background:#accdef')
    expect(cover(look)).toContain('src="/daybound/library/video-04.webp"')
    expect(cover(look)).not.toContain('<video')
  })

  it('carries the embed options and posts its step', () => {
    const embedOptions = embedOptionsFromQuery(new URLSearchParams('embed=1&hide_details=1&accent=%23aa0000'))
    const html = profilePage(data({ embed: true, embedOptions, guestTimezone: 'Europe/Berlin' }))
    expect(html).toContain('href="/grace/intro?first=1&amp;tz=Europe%2FBerlin&amp;embed=1&amp;hide_details=1&amp;accent=%23aa0000"')
    expect(html).toContain(`s:'profile'`)
    expect(html).toContain('.pu-event-header>:not(.pu-meta)')
    expect(profilePage(data({ embed: true, embedOptions, panel: true }))).toContain(`s:'teaser'`)
  })

  it("a team page is never headed by the instance's logo or brand", () => {
    const instanceLogo = `${'ab'.repeat(32)}-thumb.webp`
    const owner = { kind: 'team', team, companyLogo: { key: instanceLogo, shape: 'circle' } } as unknown as ProfilePageData['owner']
    const shown = profilePage(data({ owner, ownerSlug: 'sales' }))
    expect(shown).toContain('<h1 class="pu-host-name">Sales</h1>')
    expect(shown).not.toContain(`/avatars/${instanceLogo}`)
    // A team that hides its name is not renamed to the instance's brand.
    const hidden = profilePage(data({ owner: { kind: 'team', team: { ...team, showName: false } }, ownerSlug: 'sales' }))
    expect(hidden).not.toContain('<h1 class="pu-host-name">Daybound</h1>')
    expect(hidden).not.toContain('Sales')
    expect(hidden).toContain('<h1>Choose a meeting type</h1>')
  })
})
