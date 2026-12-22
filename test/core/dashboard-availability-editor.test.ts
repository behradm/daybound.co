import { describe, expect, it } from 'vitest'
import type { EventType, Schedule, Team, User, WeeklySchedule } from '../../src/core/domain/types.js'
import {
  MAX_RANGES_PER_DAY,
  parseOverrides,
  parseWeeklyDraft,
  scheduleForm,
  schedulesPage,
  type WeeklyDayDraft,
} from '../../src/http/pages/dashboard.js'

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

function emptyWeek(): WeeklySchedule {
  return [[], [], [], [], [], [], []]
}

function draftDay(overrides: Partial<WeeklyDayDraft> = {}): WeeklyDayDraft {
  return { enabled: false, ranges: [], ...overrides }
}

function draftWeek(mondayOverrides: Partial<WeeklyDayDraft>): WeeklyDayDraft[] {
  const days = [0, 1, 2, 3, 4, 5, 6].map(() => draftDay())
  days[1] = draftDay(mondayOverrides) // index 1 = Monday
  return days
}

const schedule: Schedule = {
  id: 'sch_1',
  userId: 'u_host',
  name: 'Working hours',
  isDefault: true,
  timezone: 'America/New_York',
  weekly: emptyWeek(),
  overrides: [],
}

const chrome = { brandName: 'Punctual', user, csrf: 'tok', emailDelivery: 'brevo' as const }

const team: Team = { id: 'team_1', name: 'Support Crew', slug: 'support', logoKey: null, createdAt: 0 }
const admin: User = { ...user, id: 'u_admin', name: 'Alice Ivanova', slug: 'alice', email: 'alice@example.com' }
const scope = { subject: user, team, basePath: `/dashboard/teams/${team.id}/members/${user.id}/availability` }

const teamEventType: EventType = {
  id: 'et_support',
  ownerUserId: null,
  ownerTeamId: team.id,
  schedulingType: 'collective',
  slug: 'support-call',
  title: 'Support call',
  description: '',
  durationMinutes: 30,
  slotIntervalMinutes: null,
  bufferBeforeMinutes: 0,
  bufferAfterMinutes: 0,
  minNoticeMinutes: 0,
  maxHorizonDays: 60,
  maxPerDay: null,
  locationType: 'google_meet',
  locationValue: null,
  questions: [],
  active: true,
  createdAt: 0,
  scheduleId: null,
}

describe('parseOverrides', () => {
  it('reads a day off and a day with hours', () => {
    expect(parseOverrides('2026-12-28\n2026-12-29 10:00-12:00')).toEqual([
      { date: '2026-12-28', windows: [] },
      { date: '2026-12-29', windows: [{ startMinute: 600, endMinute: 720 }] },
    ])
  })

  // A date that does not exist matches no calendar day: saved, the host's
  // "day off" would silently never apply. Found in the pt6 walkthrough.
  it('refuses a date that does not exist', () => {
    expect(parseOverrides('2026-02-30')).toBeNull()
    expect(parseOverrides('2026-13-01')).toBeNull()
    expect(parseOverrides('2026-04-31 10:00-12:00')).toBeNull()
    expect(parseOverrides('2028-02-29')).toEqual([{ date: '2028-02-29', windows: [] }])
  })
})

describe('parseWeeklyDraft', () => {
  it('saves a single range on an enabled day', () => {
    const { weekly, errors } = parseWeeklyDraft(
      draftWeek({ enabled: true, ranges: [{ start: '09:00', end: '17:00' }] }),
    )
    expect(errors).toEqual({})
    expect(weekly[1]).toEqual([{ startMinute: 540, endMinute: 1020 }])
  })

  it('saves multiple ranges on one day, e.g. a lunch-break split', () => {
    const { weekly, errors } = parseWeeklyDraft(
      draftWeek({
        enabled: true,
        ranges: [
          { start: '13:00', end: '17:00' },
          { start: '09:00', end: '12:00' },
        ],
      }),
    )
    expect(errors).toEqual({})
    // Sorted by start time regardless of input order.
    expect(weekly[1]).toEqual([
      { startMinute: 540, endMinute: 720 },
      { startMinute: 780, endMinute: 1020 },
    ])
  })

  it('round-trips 24:00 through the editor as 23:59', () => {
    const { weekly, errors } = parseWeeklyDraft(
      draftWeek({ enabled: true, ranges: [{ start: '09:00', end: '23:59' }] }),
    )
    expect(errors).toEqual({})
    expect(weekly[1]).toEqual([{ startMinute: 540, endMinute: 1440 }])
  })

  it('silently skips a range row where both times are blank', () => {
    const { weekly, errors } = parseWeeklyDraft(
      draftWeek({
        enabled: true,
        ranges: [
          { start: '09:00', end: '17:00' },
          { start: '', end: '' },
        ],
      }),
    )
    expect(errors).toEqual({})
    expect(weekly[1]).toEqual([{ startMinute: 540, endMinute: 1020 }])
  })

  it('rejects a range with only one time filled', () => {
    const { weekly, errors } = parseWeeklyDraft(draftWeek({ enabled: true, ranges: [{ start: '09:00', end: '' }] }))
    expect(errors['day-1']).toBe('Each range needs a start before its end')
    expect(weekly[1]).toEqual([])
  })

  it('rejects an inverted range (end before start)', () => {
    const { weekly, errors } = parseWeeklyDraft(
      draftWeek({ enabled: true, ranges: [{ start: '17:00', end: '09:00' }] }),
    )
    expect(errors['day-1']).toBe('Each range needs a start before its end')
    expect(weekly[1]).toEqual([])
  })

  it('ignores a disabled day\'s typed ranges entirely', () => {
    const { weekly, errors } = parseWeeklyDraft(
      draftWeek({ enabled: false, ranges: [{ start: '09:00', end: '17:00' }] }),
    )
    expect(errors).toEqual({})
    expect(weekly[1]).toEqual([])
  })
})

describe('scheduleForm weekly editor', () => {
  it('renders a switch and one empty range row for a day with no saved windows', () => {
    const html = scheduleForm({ brandName: 'Punctual', user, csrf: 'tok', emailDelivery: 'brevo', schedule })
    expect(html).toContain('name="day-1-enabled"')
    expect(html).toContain('name="day-1-start-0"')
    expect(html).not.toContain('day-1-enabled" class="pu-switch-input" checked')
  })

  it('preserves an in-progress weeklyDraft (e.g. after "+ Add range") instead of reverting to saved state', () => {
    const html = scheduleForm({
      brandName: 'Punctual',
      user,
      csrf: 'tok', emailDelivery: 'brevo',
      schedule,
      weeklyDraft: draftWeek({
        enabled: true,
        ranges: [
          { start: '09:00', end: '12:00' },
          { start: '', end: '' },
        ],
      }),
    })
    expect(html).toContain('name="day-1-start-0" value="09:00"')
    expect(html).toContain('name="day-1-start-1" value=""')
  })

  it('matches rest.ts\'s dayWindowSchema array cap, so a schedule saved with 12 windows via the API survives a dashboard save', () => {
    expect(MAX_RANGES_PER_DAY).toBe(12)
  })

  it('puts a hidden default-submit Save button before Sunday\'s "+ Add range", so pressing Enter anywhere saves rather than adding a row', () => {
    const html = scheduleForm({ brandName: 'Punctual', user, csrf: 'tok', emailDelivery: 'brevo', schedule })
    const hiddenSaveIndex = html.indexOf('class="pu-sr" tabindex="-1" formnovalidate')
    const firstAddRangeIndex = html.indexOf('name="add-range"')
    expect(hiddenSaveIndex).toBeGreaterThan(-1)
    expect(firstAddRangeIndex).toBeGreaterThan(-1)
    expect(hiddenSaveIndex).toBeLessThan(firstAddRangeIndex)
  })

  it('marks the real Save button formnovalidate, so a hidden disabled-day time input can never block submission', () => {
    const html = scheduleForm({ brandName: 'Punctual', user, csrf: 'tok', emailDelivery: 'brevo', schedule })
    expect(html).toContain('<button class="pu-btn" type="submit" form="schedule-editor" formnovalidate>Save schedule<span data-save-count aria-hidden="true"></span></button>')
  })

  it('keeps Save and Cancel in a bar that rises on a change, already up when a round trip holds unsaved hours', () => {
    const saved = scheduleForm({ ...chrome, schedule })
    expect(saved).toContain('<div class="db-savebar" data-save-bar="schedule-editor">')
    expect(saved).toContain('<a href="/dashboard/availability/sch_1">Cancel</a>')
    expect(saved).toContain('<form method="post" action="/dashboard/availability/sch_1" id="schedule-editor">')
    const draft = scheduleForm({ ...chrome, schedule, weeklyDraft: draftWeek({ enabled: true, ranges: [{ start: '09:00', end: '17:00' }] }) })
    expect(draft).toContain('<div class="db-savebar is-shown" data-save-bar="schedule-editor">')
    expect(saved).not.toContain('Unsaved changes')
  })

  it('confirms a save in a snack rather than a notice above the form', () => {
    const html = scheduleForm({ ...chrome, schedule, notice: 'Schedule saved' })
    expect(html).toMatch(/<p class="db-snack" role="status"><svg[^>]*>.*<\/svg>Schedule saved<\/p>/s)
    expect(html).not.toContain('<p class="pu-notice"')
  })

  it('leaves the top bar out, with a way back to the list', () => {
    const html = scheduleForm({ ...chrome, schedule })
    expect(html).not.toContain('<header class="pu-dash-header">')
    expect(html).toContain('<div class="db-page db-detail">')
    expect(html).toContain('<a class="sc-back" href="/dashboard/availability">')
  })

  it('puts the Default switch beside the title: fixed on the default, a field of the form on another', () => {
    const own = scheduleForm({ ...chrome, schedule: { ...schedule, isDefault: true } })
    expect(own).toMatch(/<label class="pu-switch sc-default" title="Switch on another schedule to make it the default">\s*<input class="pu-switch-input" type="checkbox" checked disabled>/)
    expect(own).not.toContain('pu-badge">Default')
    const other = scheduleForm({ ...chrome, schedule: { ...schedule, isDefault: false } })
    expect(other).toContain('<input class="pu-switch-input" type="checkbox" name="default">')
    expect(other).toMatch(/name="default">\s*<span class="pu-switch-track"[^]*?<\/span><\/span>Make default<\/label>/)
    expect(own).toMatch(/checked disabled>\s*<span class="pu-switch-track"[^]*?<\/span><\/span>Default<\/label>/)
    expect(scheduleForm({ ...chrome, schedule: { ...schedule, isDefault: false }, makeDefault: true }))
      .toContain('<input class="pu-switch-input" type="checkbox" name="default" checked>')
  })

  it('offers a Remove per range only once a day has more than one', () => {
    const one = scheduleForm({ ...chrome, schedule, weeklyDraft: draftWeek({ enabled: true, ranges: [{ start: '09:00', end: '17:00' }] }) })
    expect(one).not.toContain('name="remove-range"')

    const two = scheduleForm({
      ...chrome,
      schedule,
      weeklyDraft: draftWeek({ enabled: true, ranges: [{ start: '09:00', end: '12:00' }, { start: '13:00', end: '17:00' }] }),
    })
    expect(two).toContain('name="remove-range" value="1-0" formnovalidate')
    expect(two).toContain('name="remove-range" value="1-1" formnovalidate')
    expect(two).toContain('aria-label="Remove Monday range 2"')
    expect(two).not.toContain('clear both its times')
  })

  it('labels the overrides box like the other fields, with both forms in its placeholder and no zone note', () => {
    const html = scheduleForm({ ...chrome, schedule })
    expect(html).toContain('<label for="overrides" class="sc-overrides">Date overrides</label>\n    <textarea id="overrides"')
    expect(html).not.toContain('Date overrides</h2>')
    expect(html).not.toContain('A date on its own is a day off.')
    expect(html).not.toContain('read in this zone')
    expect(html).toContain('placeholder="2026-12-24&#10;2026-12-31 10:00-14:00"')
  })

  it('offers every timezone in one dropdown, with the saved one chosen', () => {
    const html = scheduleForm({ ...chrome, schedule: { ...schedule, timezone: 'Europe/London' } })
    const zones = html.match(/<select id="timezone"[^>]*>(.*?)<\/select>/s)![1]!
    expect(zones).toContain('<option value="Europe/London" selected>')
    expect(zones).toContain('<option value="Europe/Berlin">')
    expect(zones.match(/ selected>/g)).toHaveLength(1)
    expect(html).not.toContain('<datalist')
  })

  it('lays the week out from Monday, each day with a timeline on one shared axis', () => {
    const html = scheduleForm({ ...chrome, schedule })
    expect([...html.matchAll(/class="pu-day-row" data-day="(\d)"/g)].map((m) => m[1])).toEqual(['1', '2', '3', '4', '5', '6', '0'])
    expect(html.match(/<div class="sc-track" aria-hidden="true">/g)).toHaveLength(7)
    expect(html).toContain('data-axis="360 1320"')
    expect(html).toContain('<span style="left:0%">6:00</span>')
  })

  it('widens the timeline to hours typed outside the usual day', () => {
    const html = scheduleForm({ ...chrome, schedule, weeklyDraft: draftWeek({ enabled: true, ranges: [{ start: '05:00', end: '23:59' }] }) })
    expect(html).toContain('data-axis="240 1440"')
  })

  it('carries the on-behalf context strip when a team admin is editing', () => {
    const html = scheduleForm({ ...chrome, user: admin, schedule, scope })
    expect(html).toContain('<p class="pu-context-strip">Managing <b>Grace Hopper</b> · Support Crew · you are a team admin</p>')
    expect(scheduleForm({ ...chrome, schedule })).not.toContain('<p class="pu-context-strip">')
  })
})

describe('schedulesPage', () => {
  const evenings: Schedule = { ...schedule, id: 'sch_2', name: 'Evenings', isDefault: false, createdBy: admin.id }

  it('names the default schedule in the team-event "Default" option and lists the rest by plain name', () => {
    const html = schedulesPage({
      ...chrome,
      schedules: [schedule, evenings],
      teamEvents: [{ eventType: teamEventType, teamName: team.name, scheduleId: null }],
    })
    expect(html).toContain('<option value="" selected>Default (Working hours)</option>')
    expect(html).toContain('<option value="sch_1">Working hours</option>')
    expect(html).not.toContain('(default)')
    // Creating sits at the top, beside the heading; team events come after the list.
    expect(html.indexOf('action="/dashboard/availability/new"')).toBeLessThan(html.indexOf('<article'))
    expect(html).not.toContain('id="schedule-name"')
  })

  it('draws each schedule as the editor does, a row per day from Monday, with the hours in words above', () => {
    const weekly = emptyWeek()
    weekly[1] = [{ startMinute: 540, endMinute: 1020 }]
    weekly[0] = [{ startMinute: 600, endMinute: 720 }]
    const html = schedulesPage({ ...chrome, schedules: [{ ...schedule, weekly }] })
    expect([...html.matchAll(/<li(?: class="is-off")?><span class="sc-day">(\w+)<span>(\w*)<\/span><\/span>/g)].map((m) => `${m[1]}${m[2]}`)).toEqual([
      'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday',
    ])
    // On the editor's 06:00–22:00 axis, so the hours sit in the day around them.
    const lines = [0, 12.5, 25, 37.5, 50, 62.5, 75, 87.5, 100].map((at) => `<i style="left:${at}%"></i>`).join('')
    expect(html).toContain(`<div class="sc-track">${lines}<span class="sc-bar" style="left:18.75%;width:50%"><b>09:00–17:00</b></span></div>`)
    expect(html).toContain(`<li class="is-off"><span class="sc-day">Tue<span>sday</span></span><div class="sc-track">${lines}</div></li>`)
    expect(html).toContain(`<span class="sc-bar" style="left:25%;width:12.5%"><b>10:00–12:00</b></span>`)
    expect(html).toContain('<span style="left:0%">6:00</span>')
    expect(html).toContain('<a class="sc-glance" href="/dashboard/availability/sch_1" tabindex="-1" aria-hidden="true">')
    expect(html).toMatch(/<p class="sc-caption"><svg[^]*?<\/svg>2 days\/week &middot; ~10h total &middot; America\/New_York<\/p>/)
  })

  it('badges provenance neutrally and shows the context strip on a member\'s page', () => {
    const html = schedulesPage({ ...chrome, user: admin, schedules: [schedule, evenings], scope, creatorNames: { [admin.id]: admin.name } })
    expect(html).toContain('<p class="pu-context-strip">Managing <b>Grace Hopper</b> · Support Crew · you are a team admin</p>')
    expect(html).toContain('<span class="pu-badge pu-badge-neutral" title="A team admin created this schedule on your behalf">set up by Alice Ivanova</span>')
    expect(html).toContain('<div class="pu-card-title">')
  })

  it('switches the default on for one schedule, fixed while it is the only one, and on for another by a click', () => {
    const lone = schedulesPage({ ...chrome, schedules: [schedule] })
    expect(lone).toMatch(/title="Your only schedule is the default">\s*<input class="pu-switch-input" type="checkbox" checked disabled>/)
    const two = schedulesPage({ ...chrome, schedules: [schedule, evenings] })
    expect(two).toMatch(/action="\/dashboard\/availability\/sch_2\/set-default">[^]*?<input class="pu-switch-input" type="checkbox" data-autosubmit>.*Make default<\/label>/)
    expect(lone).toMatch(/checked disabled>.*Default<\/label>/)
    expect(two).not.toContain('pu-badge">Default')
    expect(two).toMatch(/action="\/dashboard\/availability\/sch_2\/delete">[^]*?type="submit" title="Delete" aria-label="Delete [^"]+"><svg[^>]*>[^]*?<\/svg><\/button>/)
  })
})
