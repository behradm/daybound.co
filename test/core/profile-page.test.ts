import { describe, expect, it } from 'vitest'
import type { EventType, Team, User } from '../../src/core/domain/types.js'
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

  it('carries the embed options and posts its step', () => {
    const embedOptions = embedOptionsFromQuery(new URLSearchParams('embed=1&hide_details=1&accent=%23aa0000'))
    const html = profilePage(data({ embed: true, embedOptions, guestTimezone: 'Europe/Berlin' }))
    expect(html).toContain('href="/grace/intro?tz=Europe%2FBerlin&amp;embed=1&amp;hide_details=1&amp;accent=%23aa0000"')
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
