/**
 * The empty home renders a checklist, not a "nothing here" line. Steps are
 * links to the page that completes them; a completed step carries the filled
 * dot, an open one the ring, and a screen reader hears which is which.
 */

import { describe, expect, it } from 'vitest'
import type { Schedule, User } from '../../src/core/domain/types.js'
import { dashboardHome, type DashboardHomeData } from '../../src/http/pages/dashboard.js'
import { EMPTY_OVERVIEW } from './overview-fixture.js'

const user: User = {
  id: 'u_host',
  email: 'grace@example.com',
  name: 'Grace Hopper',
  tz: 'UTC',
  slug: 'grace',
  avatarKey: null,
  company: null,
  jobTitle: null,
  companyUrl: null,
  role: 'member',
  createdAt: 0,
}

function schedule(overrides: Partial<Schedule> = {}): Schedule {
  return {
    id: 'sch_default',
    userId: user.id,
    name: 'Working hours',
    isDefault: true,
    timezone: 'UTC',
    weekly: [[], [{ startMinute: 540, endMinute: 1020 }], [{ startMinute: 540, endMinute: 1020 }],
      [{ startMinute: 540, endMinute: 1020 }], [{ startMinute: 540, endMinute: 1020 }],
      [{ startMinute: 540, endMinute: 1020 }], []],
    overrides: [],
    ...overrides,
  }
}

function home(overrides: Partial<DashboardHomeData> = {}): string {
  return dashboardHome({
    brandName: 'Punctual',
    user,
    csrf: 'tok',
    emailDelivery: 'brevo',
    eventTypes: [],
    ...EMPTY_OVERVIEW,
    baseUrl: 'https://punctual.test',
    hasCalendarConnection: false,
    defaultSchedule: schedule(),
    ...overrides,
  })
}

/** Search the highlighted action or an individual entry in the checklist. */
function step(html: string, label: string): string {
  const at = html.indexOf(`>${label}</a>`)
  expect(at, `step "${label}" is rendered`).toBeGreaterThan(-1)
  const focus = html.indexOf('<div class="db-setup-focus">')
  const more = html.indexOf('<details class="db-checklist">', focus)
  if (at > focus && at < more) return html.slice(focus, more)
  const start = html.lastIndexOf('<li', at)
  return html.slice(start, html.indexOf('</li>', at))
}

describe('first-run checklist', () => {
  it('replaces the empty-state line and links each step to its page', () => {
    const html = home()
    expect(html).toContain('Get set up')
    expect(html).not.toContain('No event types yet')
    expect(step(html, 'Add your name')).toContain('href="/dashboard/personalise#profile"')
    expect(step(html, 'Connect a calendar')).toContain('href="/dashboard/connections"')
    expect(step(html, 'Check your hours')).toContain('href="/dashboard/availability/sch_default"')
    expect(step(html, 'Create an event type')).toContain('href="/dashboard/event-types/new"')
    // The first outstanding step is the primary action, and the agenda is always available.
    expect(html.indexOf('Connect a calendar')).toBeLessThan(html.indexOf('Add your name'))
    // The global New menu also works before the first event is created.
    const setup = html.slice(html.indexOf('Get set up'))
    expect(setup.match(/href="\/dashboard\/event-types\/new"/g)).toHaveLength(1)
    expect(html).toContain('href="/dashboard/contracts?new=1"')
    expect(html).toContain('href="/dashboard/contracts?tab=templates&amp;new=1"')
    expect(html).toContain('id="contracts-h"')
    expect(html).toContain('href="/dashboard/personalise#look"')
    expect(html).not.toContain('db-hide-setup')
    expect(html.indexOf('Upcoming')).toBeGreaterThan(html.indexOf('Get set up'))
  })

  it('gives the last step one action and keeps the other links under progress', () => {
    const html = home({ canConnectCalendar: false, defaultSchedule: schedule({ timezone: 'Europe/London' }) })
    const focus = step(html, 'Create an event type')
    expect(focus).toContain('Let’s get your first booking.')
    expect(focus).not.toContain('Add your name')
    const more = html.slice(html.indexOf('<details class="db-checklist">'), html.indexOf('class="db-resume"'))
    expect(more).toContain('2 of 3 complete')
    expect(more).toContain('Check your hours')
    expect(more).toContain('Add your name')
    expect(more).not.toContain('Create an event type')
  })

  it('offers the saved look once inside setup, after the counted steps', () => {
    const html = home({ user: { ...user, bookingMedia: 'video-02' } })
    const start = html.indexOf('<section class="db-box db-setup"')
    const setup = html.slice(start, html.indexOf('</section>', start))
    expect(setup).toContain('1 of 4 complete')
    expect(setup.indexOf('Continue personalising')).toBeGreaterThan(setup.indexOf('</ol>'))
    expect(setup.slice(setup.indexOf('class="db-resume"'))).toContain('/daybound/library/video-02.webp')
    expect(html.match(/Continue personalising/g)).toHaveLength(1)
    expect(html.slice(0, start)).not.toContain('db-resume')
  })

  it('uses the host’s local day, escapes their name and counts completed steps', () => {
    const html = home({
      now: Date.UTC(2026, 11, 16, 1),
      user: { ...user, name: '  <Grace> Hopper', tz: 'America/New_York' },
      hasCalendarConnection: true,
    })
    expect(html).toContain('Tuesday 15 December')
    expect(html).toContain('Hello, &lt;Grace&gt;.')
    expect(html).toContain('2 of 4 complete')
    expect(html).not.toContain('data-copy="https://punctual.test/grace"')
    expect(home({ user: { ...user, name: '  ' } })).toContain('<h1>Welcome.</h1>')
  })

  it('marks name and calendar done from the data the route passes', () => {
    const html = home({ hasCalendarConnection: true })
    expect(step(html, 'Add your name')).toContain('pu-setup-done')
    expect(step(html, 'Add your name')).toContain('— done')
    expect(step(html, 'Connect a calendar')).toContain('pu-setup-done')

    const blank = home({ user: { ...user, name: '' }, hasCalendarConnection: false })
    expect(step(blank, 'Add your name')).not.toContain('pu-setup-done')
    expect(step(blank, 'Add your name')).toContain('— to do')
    expect(step(blank, 'Connect a calendar')).not.toContain('pu-setup-done')
  })

  it('names the default schedule and its timezone, and treats a UTC default as unchecked', () => {
    const utc = home()
    expect(step(utc, 'Check your hours')).toContain('Currently Mon–Fri 09:00–17:00 UTC.')
    expect(step(utc, 'Check your hours')).not.toContain('pu-setup-done')

    const kyiv = home({ defaultSchedule: schedule({ timezone: 'Europe/Kyiv' }) })
    expect(step(kyiv, 'Check your hours')).toContain('Mon–Fri 09:00–17:00 Europe/Kyiv')
    expect(step(kyiv, 'Check your hours')).toContain('pu-setup-done')
  })

  it('still describes irregular hours honestly rather than inventing a range', () => {
    const irregular = schedule({
      timezone: 'America/New_York',
      weekly: [[], [{ startMinute: 540, endMinute: 720 }], [], [{ startMinute: 780, endMinute: 1020 }], [], [], []],
    })
    expect(step(home({ defaultSchedule: irregular }), 'Check your hours')).toContain('Currently Mon, Wed America/New_York.')
  })

  it('does not pre-tick event creation or ask for an unavailable calendar provider', () => {
    const html = home({ canConnectCalendar: false })
    expect(step(html, 'Create an event type')).not.toContain('pu-setup-done')
    expect(html).not.toContain('Connect a calendar')
    expect(html).toContain('1 of 3 complete')
  })
})
