/**
 * pt13 — public holidays by country, country detection, and the
 * "why isn't this time offered?" explanation.
 */

import Holidays from 'date-holidays'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { TIMEZONE_COUNTRY } from '../../src/core/holidays/timezone-countries.js'
import {
  closedHolidayDates,
  countryFromGoogleHolidayCalendarId,
  countryFromTimezone,
  DEFAULT_HOLIDAY_SETTINGS,
  detectCountryFromCalendars,
  holidayCountries,
  holidayRegions,
  intlTimezoneAdapter,
  publicHolidaysBetween,
  publicHolidaysInYear,
  resolveHolidayCountry,
  type HolidaySettings,
} from '../../src/core/holidays/holidays.js'
import {
  computeSlots,
  explainDay,
  isSlotStillValid,
  type HostAvailabilityInput,
} from '../../src/core/slots/engine.js'
import type { Availability, EventType, WeeklySchedule } from '../../src/core/domain/types.js'
import { localDateString, localTimeToInstant } from '../../src/core/time/zone.js'

const MINUTE = 60_000
const DAY = 86_400_000

const settings = (over: Partial<HolidaySettings> = {}): HolidaySettings => ({ ...DEFAULT_HOLIDAY_SETTINGS, ...over })

describe('public holiday data', () => {
  it('lists the United Kingdom 2026 public holidays, substitute day included', () => {
    const dates = publicHolidaysInYear('GB', null, 2026).map((h) => h.date)
    expect(dates).toContain('2026-12-25')
    expect(dates).toContain('2026-12-26')
    expect(dates).toContain('2026-12-28')
    // The August bank holiday differs between England and Scotland: national only leaves it out.
    expect(dates).not.toContain('2026-08-31')
    expect(publicHolidaysInYear('GB', 'ENG', 2026).map((h) => h.date)).toContain('2026-08-31')
  })

  it('keeps only public days and names them in English', () => {
    const de = publicHolidaysInYear('DE', null, 2026)
    expect(de.map((h) => h.date)).toEqual([
      '2026-01-01', '2026-04-03', '2026-04-06', '2026-05-01', '2026-05-14',
      '2026-05-25', '2026-10-03', '2026-12-25', '2026-12-26',
    ])
    // Christmas Eve is a bank day in Germany, not a public holiday.
    expect(de.map((h) => h.date)).not.toContain('2026-12-24')
    expect(de.find((h) => h.date === '2026-12-25')?.name).toBe('Christmas Day')
    // A region adds its own days (Bavaria: Epiphany, Corpus Christi, ...).
    expect(publicHolidaysInYear('DE', 'BY', 2026).length).toBeGreaterThan(de.length)
  })

  it('returns holidays across a year boundary, both ends inclusive', () => {
    const dates = publicHolidaysBetween('GB', null, '2026-12-25', '2027-01-01').map((h) => h.date)
    expect(dates).toEqual(['2026-12-25', '2026-12-26', '2026-12-28', '2027-01-01'])
  })

  it('knows every country and its regions, and nothing for an unknown code', () => {
    expect(holidayCountries().length).toBeGreaterThan(150)
    expect(holidayRegions('GB').map((r) => r.code)).toContain('SCT')
    expect(holidayRegions('XX')).toEqual([])
    expect(publicHolidaysInYear('XX', null, 2026)).toEqual([])
  })

  it('the Intl time-zone adapter gives the same dates as the library default', () => {
    // Workers have no Temporal, which the library uses by default. Where this
    // runtime has it, both must agree; the adapter is what production uses.
    const T = (globalThis as { Temporal?: unknown }).Temporal
    for (const code of ['GB', 'DE', 'US', 'AU', 'NZ', 'JP', 'IR', 'IN', 'BR', 'IL']) {
      const ours = publicHolidaysInYear(code, null, 2027).map((h) => h.date)
      expect(ours.length).toBeGreaterThan(0)
      if (T) {
        const theirs = new Holidays(code, { languages: ['en'] })
          .getHolidays(2027, 'en')
          .filter((h) => h.type === 'public')
          .map((h) => h.date.slice(0, 10))
        expect(ours).toEqual([...new Set(theirs)].sort())
      }
    }
  })

  it('the adapter handles fixed offsets and named zones in both directions', () => {
    expect(intlTimezoneAdapter.toTimezone('2026-12-25 00:00', '+08:00').toISOString()).toBe('2026-12-24T16:00:00.000Z')
    expect(intlTimezoneAdapter.toTimezone('2026-07-01 00:00:00', 'Europe/London').toISOString()).toBe('2026-06-30T23:00:00.000Z')
    expect(intlTimezoneAdapter.fromTimezone(new Date('2026-12-24T16:00:00Z'), '+08:00')).toMatchObject({ year: 2026, month: 12, day: 25, hour: 0 })
    expect(intlTimezoneAdapter.fromTimezone(new Date('2026-06-30T23:00:00Z'), 'Europe/London')).toMatchObject({ month: 7, day: 1, hour: 0 })
  })
})

describe('which country applies', () => {
  it('reads the country from Google holiday calendar ids', () => {
    expect(countryFromGoogleHolidayCalendarId('en.german#holiday@group.v.calendar.google.com')).toBe('DE')
    expect(countryFromGoogleHolidayCalendarId('en.uk#holiday@group.v.calendar.google.com')).toBe('GB')
    expect(countryFromGoogleHolidayCalendarId('en.usa#holiday@group.v.calendar.google.com')).toBe('US')
    expect(countryFromGoogleHolidayCalendarId('de.german#holiday@group.v.calendar.google.com')).toBe('DE')
    expect(countryFromGoogleHolidayCalendarId('en.de#holiday@group.v.calendar.google.com')).toBe('DE')
    expect(countryFromGoogleHolidayCalendarId('en.german%23holiday@group.v.calendar.google.com')).toBe('DE')
    // Religious calendars name no country; other calendars are not holiday calendars.
    expect(countryFromGoogleHolidayCalendarId('en.christian#holiday@group.v.calendar.google.com')).toBeNull()
    expect(countryFromGoogleHolidayCalendarId('e_2_en#weeknum@group.v.calendar.google.com')).toBeNull()
    expect(countryFromGoogleHolidayCalendarId('behrad@example.com')).toBeNull()
  })

  it('picks the first country holiday calendar in the list, with its name', () => {
    expect(
      detectCountryFromCalendars([
        { id: 'me@example.com', name: 'me@example.com' },
        { id: 'e_2_en#weeknum@group.v.calendar.google.com', name: 'Week Numbers' },
        { id: 'en.german#holiday@group.v.calendar.google.com', name: 'Holidays in Germany' },
        { id: 'en.uk#holiday@group.v.calendar.google.com', name: 'Holidays in United Kingdom' },
      ]),
    ).toEqual({ country: 'DE', from: 'Holidays in Germany' })
    expect(detectCountryFromCalendars([{ id: 'me@example.com', name: 'Me' }])).toBeNull()
  })

  it('maps working-hours time zones to countries, shared zones to the main one', () => {
    expect(countryFromTimezone('Europe/London')).toBe('GB')
    expect(countryFromTimezone('Europe/Berlin')).toBe('DE')
    expect(countryFromTimezone('Europe/Warsaw')).toBe('PL')
    expect(countryFromTimezone('Europe/Rome')).toBe('IT')
    expect(countryFromTimezone('America/New_York')).toBe('US')
    expect(countryFromTimezone('UTC')).toBeNull()
    expect(countryFromTimezone('Not/AZone')).toBeNull()
  })

  it('never gives a zone another country\'s holidays (Codex round 1: Qatar had become Bahrain)', () => {
    expect(countryFromTimezone('Asia/Qatar')).toBeNull()
    expect(countryFromTimezone('Asia/Bahrain')).toBe('BH')
    expect(countryFromTimezone('Asia/Kuwait')).toBeNull()
    expect(countryFromTimezone('Europe/Vatican')).toBe('VA')
    expect(countryFromTimezone('Europe/Busingen')).toBe('DE')
    expect(countryFromTimezone('Asia/Calcutta')).toBe('IN')
    const qatar = resolveHolidayCountry(settings(), 'Asia/Qatar')
    expect(qatar).toMatchObject({ country: null, source: 'none' })
    expect(qatar.explanation).toContain('Pick one')
    // Every country in the map is one the library has holidays for.
    const known = new Set(holidayCountries().map((c) => c.code))
    for (const [zone, c] of Object.entries(TIMEZONE_COUNTRY)) expect(known.has(c), zone).toBe(true)
    // Every zone the time-zone picker offers is either mapped to its own
    // country or deliberately absent; none falls through to a guess.
    for (const zone of Intl.supportedValuesOf('timeZone')) {
      const c = countryFromTimezone(zone)
      expect(c === null || known.has(c), zone).toBe(true)
    }
  })

  it('the checked-in map is exactly what the generator makes from the IANA zone.tab', () => {
    const tab = '/usr/share/zoneinfo/zone.tab'
    if (!existsSync(tab)) return
    const fresh = execFileSync(process.execPath, ['scripts/gen-timezone-countries.mjs', tab], { encoding: 'utf8' })
    // Same zone→country for every zone the tab names (a newer tab may add zones).
    const parse = (src: string) => Object.fromEntries([...src.matchAll(/'([^']+)': '([A-Z]{2})'/g)].map((m) => [m[1], m[2]]))
    const ours = parse(readFileSync('src/core/holidays/timezone-countries.ts', 'utf8'))
    for (const [zone, c] of Object.entries(parse(fresh))) expect(ours[zone], zone).toBe(c)
  })

  it('order: chosen, then calendar, then time zone, then none', () => {
    const tz = 'Europe/London'
    expect(resolveHolidayCountry(settings({ country: 'FR', detectedCountry: 'DE' }), tz)).toMatchObject({ country: 'FR', source: 'chosen' })
    const cal = resolveHolidayCountry(settings({ detectedCountry: 'DE', detectedFrom: 'Holidays in Germany' }), tz)
    expect(cal).toMatchObject({ country: 'DE', source: 'calendar', region: null })
    expect(cal.explanation).toContain('Holidays in Germany')
    expect(resolveHolidayCountry(settings(), tz)).toMatchObject({ country: 'GB', source: 'timezone' })
    expect(resolveHolidayCountry(settings(), 'UTC')).toMatchObject({ country: null, source: 'none' })
  })

  it('a region only applies with a chosen country it belongs to', () => {
    expect(resolveHolidayCountry(settings({ country: 'GB', region: 'SCT' }), null).region).toBe('SCT')
    expect(resolveHolidayCountry(settings({ country: 'FR', region: 'SCT' }), null).region).toBeNull()
  })

  it('switched off, or kept open, closes nothing', () => {
    const tz = 'Europe/London'
    expect(closedHolidayDates(settings({ enabled: false }), tz, '2026-12-01', '2026-12-31')).toEqual([])
    const kept = closedHolidayDates(settings({ keepOpen: ['2026-12-28'] }), tz, '2026-12-01', '2026-12-31').map((h) => h.date)
    expect(kept).toEqual(['2026-12-25', '2026-12-26'])
  })
})

// ---------------------------------------------------------------------------
// The slot engine
// ---------------------------------------------------------------------------

function weekdays(windows: Array<{ startMinute: number; endMinute: number }>): WeeklySchedule {
  return [[], windows, windows, windows, windows, windows, []] as WeeklySchedule
}

function availability(tz: string, over: Partial<Availability> = {}): Availability {
  return { userId: 'h1', timezone: tz, weekly: weekdays([{ startMinute: 9 * 60, endMinute: 17 * 60 }]), overrides: [], ...over }
}

function eventType(over: Partial<EventType> = {}): EventType {
  return {
    id: 'et1', ownerUserId: 'h1', ownerTeamId: null, schedulingType: 'personal', slug: '30min',
    title: '30 min', description: '', durationMinutes: 30, slotIntervalMinutes: null,
    bufferBeforeMinutes: 0, bufferAfterMinutes: 0, minNoticeMinutes: 0, maxHorizonDays: 400,
    maxPerDay: null, locationType: 'google_meet', locationValue: null, questions: [], active: true,
    createdAt: 0, scheduleId: null, ...over,
  }
}

function dayOf(date: string, tz: string) {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const n = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)
  return { start: localTimeToInstant(date, 0, tz), end: localTimeToInstant(n, 0, tz) }
}

const NOW = Date.parse('2026-12-01T00:00:00Z')

function hostWith(tz: string, s: HolidaySettings, over: Partial<HostAvailabilityInput> = {}, av: Partial<Availability> = {}): HostAvailabilityInput {
  const base = availability(tz, av)
  const holidays = closedHolidayDates(s, tz, '2026-11-01', '2027-12-31')
  return { hostUserId: 'h1', availability: { ...base, holidays }, busy: [], ...over }
}

describe('holidays in the slot engine', () => {
  it('closes a public holiday that falls on a working day, and only that day', () => {
    const tz = 'Europe/London'
    const h = hostWith(tz, settings())
    const et = eventType()
    expect(computeSlots({ eventType: et, hosts: [h], range: dayOf('2026-12-28', tz), now: NOW })).toEqual([])
    expect(computeSlots({ eventType: et, hosts: [h], range: dayOf('2026-12-29', tz), now: NOW }).length).toBe(16)
  })

  it('switched off or kept open, the holiday is bookable again', () => {
    const tz = 'Europe/London'
    const et = eventType()
    const off = hostWith(tz, settings({ enabled: false }))
    const kept = hostWith(tz, settings({ keepOpen: ['2026-12-28'] }))
    expect(computeSlots({ eventType: et, hosts: [off], range: dayOf('2026-12-28', tz), now: NOW }).length).toBe(16)
    expect(computeSlots({ eventType: et, hosts: [kept], range: dayOf('2026-12-28', tz), now: NOW }).length).toBe(16)
  })

  it('a date override on the holiday wins: the host set those hours on purpose', () => {
    const tz = 'Europe/London'
    const h = hostWith(tz, settings(), {}, { overrides: [{ date: '2026-12-28', windows: [{ startMinute: 10 * 60, endMinute: 11 * 60 }] }] })
    expect(computeSlots({ eventType: eventType(), hosts: [h], range: dayOf('2026-12-28', tz), now: NOW }).length).toBe(2)
  })

  it('the booking-time re-check refuses a holiday too', () => {
    const tz = 'Europe/London'
    const h = hostWith(tz, settings())
    const et = eventType()
    expect(isSlotStillValid(h, et, localTimeToInstant('2026-12-28', 10 * 60, tz), NOW)).toBe(false)
    expect(isSlotStillValid(h, et, localTimeToInstant('2026-12-29', 10 * 60, tz), NOW)).toBe(true)
  })

  it('closes the HOST-local date, whatever day it is for the guest', () => {
    // Auckland is 13 hours ahead in December. Its holidays are closed on
    // Auckland's own dates, so a London guest's evening of the 24th (already
    // the 25th in Auckland) shows nothing, while Auckland working days still
    // show up on what is the previous date for that guest.
    const tz = 'Pacific/Auckland'
    const h = hostWith(tz, settings({ country: 'NZ' }))
    const closed = closedHolidayDates(settings({ country: 'NZ' }), tz, '2026-12-01', '2026-12-31').map((x) => x.date)
    expect(closed).toContain('2026-12-25')
    const slots = computeSlots({
      eventType: eventType(),
      hosts: [h],
      range: { start: Date.parse('2026-12-20T00:00:00Z'), end: Date.parse('2027-01-10T00:00:00Z') },
      now: NOW,
    })
    const hostDates = new Set(slots.map((s) => localDateString(s.start, tz)))
    for (const d of closed) expect(hostDates.has(d)).toBe(false)
    // Every slot is still on a working day in Auckland, even though in UTC
    // (and for a London guest) many of them sit on the previous date.
    expect(slots.some((s) => localDateString(s.start, 'Europe/London') !== localDateString(s.start, tz))).toBe(true)
    expect(hostDates.has('2026-12-29')).toBe(true)
  })
})

describe('why is this time not offered', () => {
  const tz = 'Europe/London'

  function offeredStarts(h: HostAvailabilityInput, et: EventType, date: string, now = NOW): number[] {
    return computeSlots({ eventType: et, hosts: [h], range: dayOf(date, tz), now }).map((s) => s.start)
  }
  function explainedOffered(h: HostAvailabilityInput, et: EventType, date: string, now = NOW): number[] {
    return explainDay({ eventType: et, host: h, date, now }).candidates.filter((c) => c.block === null).map((c) => c.start)
  }

  it('offers exactly what the booking page offers, across many situations', () => {
    const busy = [{ start: localTimeToInstant('2026-12-29', 10 * 60, tz), end: localTimeToInstant('2026-12-29', 11 * 60, tz) }]
    const cases: Array<{ h: HostAvailabilityInput; et: EventType; date: string; now?: number }> = [
      { h: hostWith(tz, settings()), et: eventType(), date: '2026-12-28' },
      { h: hostWith(tz, settings()), et: eventType(), date: '2026-12-29' },
      { h: hostWith(tz, settings(), { busy }), et: eventType(), date: '2026-12-29' },
      { h: hostWith(tz, settings(), { busy }), et: eventType({ bufferBeforeMinutes: 15, bufferAfterMinutes: 15 }), date: '2026-12-29' },
      { h: hostWith(tz, settings(), { bookingsPerLocalDate: new Map([['2026-12-29', 3]]) }), et: eventType({ maxPerDay: 3 }), date: '2026-12-29' },
      { h: hostWith(tz, settings()), et: eventType({ minNoticeMinutes: 5 * 60 }), date: '2026-12-29', now: localTimeToInstant('2026-12-29', 8 * 60, tz) },
      { h: hostWith(tz, settings()), et: eventType({ maxHorizonDays: 28 }), date: '2026-12-29' },
      { h: hostWith(tz, settings(), {}, { overrides: [{ date: '2026-12-30', windows: [{ startMinute: 13 * 60, endMinute: 14 * 60 }] }] }), et: eventType(), date: '2026-12-30' },
      { h: hostWith(tz, settings()), et: eventType({ durationMinutes: 45, slotIntervalMinutes: 15 }), date: '2026-12-31' },
      { h: hostWith(tz, settings()), et: eventType(), date: '2027-01-02' },
    ]
    for (const c of cases) {
      expect(explainedOffered(c.h, c.et, c.date, c.now)).toEqual(offeredStarts(c.h, c.et, c.date, c.now))
    }
  })

  it('names the holiday for every time it closed', () => {
    const ex = explainDay({ eventType: eventType(), host: hostWith(tz, settings()), date: '2026-12-28', now: NOW })
    expect(ex.source).toEqual({ kind: 'holiday', name: 'Boxing Day (substitute day)' })
    expect(ex.candidates).toHaveLength(16)
    expect(ex.candidates.every((c) => c.block === 'holiday' && c.holidayName === 'Boxing Day (substitute day)')).toBe(true)
  })

  it('labels busy, notice, cap, horizon and override reasons', () => {
    const busy = [{ start: localTimeToInstant('2026-12-29', 10 * 60, tz), end: localTimeToInstant('2026-12-29', 11 * 60, tz) }]
    const ex = explainDay({ eventType: eventType(), host: hostWith(tz, settings(), { busy }), date: '2026-12-29', now: NOW })
    expect(ex.candidates.filter((c) => c.block === 'busy').map((c) => c.start)).toEqual([
      localTimeToInstant('2026-12-29', 10 * 60, tz), localTimeToInstant('2026-12-29', 10 * 60 + 30, tz),
    ])

    const soon = explainDay({ eventType: eventType({ minNoticeMinutes: 120 }), host: hostWith(tz, settings()), date: '2026-12-29', now: localTimeToInstant('2026-12-29', 9 * 60, tz) })
    expect(soon.candidates.slice(0, 4).map((c) => c.block)).toEqual(['min_notice', 'min_notice', 'min_notice', 'min_notice'])
    expect(soon.candidates[5]!.block).toBeNull()

    const full = explainDay({ eventType: eventType({ maxPerDay: 2 }), host: hostWith(tz, settings(), { bookingsPerLocalDate: new Map([['2026-12-29', 2]]) }), date: '2026-12-29', now: NOW })
    expect(full.candidates.every((c) => c.block === 'max_per_day')).toBe(true)

    const far = explainDay({ eventType: eventType({ maxHorizonDays: 7 }), host: hostWith(tz, settings()), date: '2026-12-29', now: NOW })
    expect(far.candidates.every((c) => c.block === 'beyond_horizon')).toBe(true)

    const over = explainDay({
      eventType: eventType(),
      host: hostWith(tz, settings(), {}, { overrides: [{ date: '2026-12-30', windows: [{ startMinute: 13 * 60, endMinute: 14 * 60 }] }] }),
      date: '2026-12-30', now: NOW,
    })
    expect(over.source).toEqual({ kind: 'override' })
    expect(over.candidates.filter((c) => c.block === null)).toHaveLength(2)
    expect(over.candidates.filter((c) => c.block === 'override')).toHaveLength(14)
  })

  it('says when the weekday is not a working day', () => {
    const ex = explainDay({ eventType: eventType(), host: hostWith(tz, settings()), date: '2027-01-02', now: NOW })
    expect(ex.notWorkingDay).toBe(true)
    expect(ex.candidates).toEqual([])
  })

  it('every candidate block is a minute-exact engine decision (no drift over a month)', () => {
    const h = hostWith(tz, settings(), {
      busy: [{ start: localTimeToInstant('2027-01-05', 9 * 60 + 10, tz), end: localTimeToInstant('2027-01-05', 9 * 60 + 50, tz) }],
    })
    const et = eventType({ bufferAfterMinutes: 10, minNoticeMinutes: 60 * 24 * 3 })
    for (let t = Date.parse('2026-12-20T12:00:00Z'); t < Date.parse('2027-01-20T12:00:00Z'); t += DAY) {
      const date = localDateString(t, tz)
      expect(explainedOffered(h, et, date)).toEqual(offeredStarts(h, et, date))
    }
    void MINUTE
  })
})
