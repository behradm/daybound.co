/**
 * Public holidays by country (pt13).
 *
 * Pure apart from a per-isolate memo: no Cloudflare imports, no clock. The
 * holiday data is the date-holidays library, bundled — no outside service, so
 * a booking page never waits on (or breaks with) a third party.
 *
 * Only days the library labels `public` close a host's booking times. Bank
 * holidays that are not public, observances (e.g. Christmas Eve in Germany)
 * and optional days do not.
 *
 * A holiday closes the host-local DATE it falls on, in the time zone of the
 * host's working hours — the same way a date override with no hours does
 * (core/slots/engine.ts). The library's own instants are in the country's
 * zone; the date is what a host means by "25 December is a holiday", so the
 * date is what is kept.
 */

import Holidays from 'date-holidays'
import { TIMEZONE_COUNTRY } from './timezone-countries.js'
import { toWallClock, wallClockToInstant, type WallClock } from '../time/zone.js'

/**
 * date-holidays 4 converts time zones with the `Temporal` global by default.
 * Cloudflare Workers have no `Temporal` (Node does, which is why a plain Node
 * check passes), so every holiday lookup on the Worker threw. This adapter
 * does the same two conversions with `Intl`, through the slot engine's own
 * zone code — one implementation of time-zone rules in the whole app.
 * The library hands either an IANA zone or a fixed offset such as `+08:00`.
 */
const OFFSET = /^([+-])(\d{2}):?(\d{2})$/

function offsetMs(timezone: string): number | null {
  const m = OFFSET.exec(timezone)
  if (!m) return null
  const ms = (Number(m[2]) * 60 + Number(m[3])) * 60_000
  return m[1] === '-' ? -ms : ms
}

function parseWall(dateStr: string): WallClock {
  const m = /^(-?\d{1,6})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(dateStr)
  if (!m) throw new Error(`holiday date not understood: ${dateStr}`)
  return {
    year: Number(m[1]), month: Number(m[2]), day: Number(m[3]),
    hour: Number(m[4] ?? 0), minute: Number(m[5] ?? 0), second: Number(m[6] ?? 0),
  }
}

export const intlTimezoneAdapter = Object.freeze({
  toTimezone(dateStr: string, timezone: string): Date {
    const wc = parseWall(dateStr)
    const fixed = offsetMs(timezone)
    if (fixed !== null) {
      return new Date(Date.UTC(wc.year, wc.month - 1, wc.day, wc.hour, wc.minute, wc.second) - fixed)
    }
    return new Date(wallClockToInstant(wc, timezone))
  },
  fromTimezone(dateUTC: Date, timezone: string): WallClock {
    const fixed = offsetMs(timezone)
    if (fixed !== null) {
      const t = new Date(dateUTC.getTime() + fixed)
      return {
        year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate(),
        hour: t.getUTCHours(), minute: t.getUTCMinutes(), second: t.getUTCSeconds(),
      }
    }
    return toWallClock(dateUTC.getTime(), timezone)
  },
})

const LIB_OPTIONS = { languages: ['en'], timezoneAdapter: intlTimezoneAdapter }

/** One closed date, `YYYY-MM-DD`, with the holiday's English name. */
export interface HolidayDate {
  date: string
  name: string
}

/** What the host chose. Absent row = the defaults below. */
export interface HolidaySettings {
  /** Default true: holidays close the booking page unless the host says no. */
  enabled: boolean
  /** ISO 3166-1 alpha-2, chosen by hand. Null = automatic. */
  country: string | null
  /** The library's state/region code within `country` (e.g. `ENG`, `BY`). */
  region: string | null
  /** The country last found in the host's calendar list, if any. */
  detectedCountry: string | null
  /** Human words for where `detectedCountry` came from (a calendar's name). */
  detectedFrom: string | null
  /** Holiday dates (`YYYY-MM-DD`) the host keeps open. */
  keepOpen: string[]
}

export const DEFAULT_HOLIDAY_SETTINGS: HolidaySettings = {
  enabled: true,
  country: null,
  region: null,
  detectedCountry: null,
  detectedFrom: null,
  keepOpen: [],
}

export type CountrySource = 'chosen' | 'calendar' | 'timezone' | 'none'

export interface ResolvedHolidayCountry {
  country: string | null
  /** Only ever applied together with a chosen country. */
  region: string | null
  source: CountrySource
  /** Plain words for the host: why this country. */
  explanation: string
}

const DAY = 86_400_000

let countryNames: Record<string, string> | null = null

/** Every country the library knows, code -> English name. */
export function holidayCountries(): Array<{ code: string; name: string }> {
  countryNames ??= new Holidays(LIB_OPTIONS).getCountries('en')
  return Object.entries(countryNames)
    .map(([code, name]) => ({ code, name }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function isKnownCountry(code: string): boolean {
  countryNames ??= new Holidays(LIB_OPTIONS).getCountries('en')
  return Object.prototype.hasOwnProperty.call(countryNames, code)
}

export function countryName(code: string): string {
  countryNames ??= new Holidays(LIB_OPTIONS).getCountries('en')
  return countryNames[code] ?? code
}

/** The regions (states, nations) of one country, code -> English name. */
export function holidayRegions(country: string): Array<{ code: string; name: string }> {
  if (!isKnownCountry(country)) return []
  const states = new Holidays(LIB_OPTIONS).getStates(country, 'en') ?? {}
  return Object.entries(states)
    .map(([code, name]) => ({ code, name }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function isKnownRegion(country: string, region: string): boolean {
  return holidayRegions(country).some((r) => r.code === region)
}

const yearMemo = new Map<string, HolidayDate[]>()

/**
 * The public holidays of one country (and optional region) in one calendar
 * year. Memoised per isolate: the library recomputes rules on every call and
 * the answer for a past or future year never changes.
 */
export function publicHolidaysInYear(country: string, region: string | null, year: number): HolidayDate[] {
  const key = `${country}|${region ?? ''}|${year}`
  const hit = yearMemo.get(key)
  if (hit) return hit
  if (!isKnownCountry(country)) return []
  const hd = region && isKnownRegion(country, region)
    ? new Holidays(country, region, LIB_OPTIONS)
    : new Holidays(country, LIB_OPTIONS)
  const out: HolidayDate[] = []
  const seen = new Set<string>()
  for (const h of hd.getHolidays(year, 'en') ?? []) {
    if (h.type !== 'public') continue
    const first = h.date.slice(0, 10)
    // A multi-day holiday closes every date it covers; a one-day one, its own.
    const days = Math.max(1, Math.round((h.end.getTime() - h.start.getTime()) / DAY))
    for (let i = 0; i < days; i++) {
      const date = addDays(first, i)
      if (seen.has(date)) continue
      seen.add(date)
      out.push({ date, name: h.name })
    }
  }
  out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  if (yearMemo.size > 2000) yearMemo.clear()
  yearMemo.set(key, out)
  return out
}

/** Public holidays between two `YYYY-MM-DD` dates, both inclusive. */
export function publicHolidaysBetween(
  country: string,
  region: string | null,
  from: string,
  to: string,
): HolidayDate[] {
  const y1 = Number(from.slice(0, 4))
  const y2 = Number(to.slice(0, 4))
  const out: HolidayDate[] = []
  for (let y = y1; y <= y2; y++) {
    for (const h of publicHolidaysInYear(country, region, y)) {
      if (h.date >= from && h.date <= to) out.push(h)
    }
  }
  return out
}

/**
 * Which country's holidays apply to a host, and why.
 *
 * Order: the host's own choice; then a holiday calendar they subscribe to in
 * Google (found when the Calendars page lists their calendars); then the
 * country of their working hours' time zone. A region only applies to a
 * country the host chose — a detected country has no region to go with it.
 */
export function resolveHolidayCountry(settings: HolidaySettings, scheduleTimezone: string | null): ResolvedHolidayCountry {
  if (settings.country && isKnownCountry(settings.country)) {
    const region = settings.region && isKnownRegion(settings.country, settings.region) ? settings.region : null
    return { country: settings.country, region, source: 'chosen', explanation: 'You chose this country.' }
  }
  if (settings.detectedCountry && isKnownCountry(settings.detectedCountry)) {
    return {
      country: settings.detectedCountry,
      region: null,
      source: 'calendar',
      explanation: settings.detectedFrom
        ? `Detected from your calendar “${settings.detectedFrom}”.`
        : 'Detected from a holiday calendar you follow.',
    }
  }
  const fromZone = scheduleTimezone ? countryFromTimezone(scheduleTimezone) : null
  if (fromZone) {
    return {
      country: fromZone,
      region: null,
      source: 'timezone',
      explanation: `Detected from the time zone of your working hours (${scheduleTimezone}).`,
    }
  }
  return {
    country: null,
    region: null,
    source: 'none',
    explanation: 'No country found. Pick one to close your public holidays.',
  }
}

/**
 * The dates a host's public holidays close, between two `YYYY-MM-DD` dates.
 * Empty when the host switched holidays off or no country applies. Dates the
 * host keeps open are left out.
 */
export function closedHolidayDates(
  settings: HolidaySettings,
  scheduleTimezone: string | null,
  from: string,
  to: string,
): HolidayDate[] {
  if (!settings.enabled) return []
  const { country, region } = resolveHolidayCountry(settings, scheduleTimezone)
  if (!country) return []
  const keep = new Set(settings.keepOpen)
  return publicHolidaysBetween(country, region, from, to).filter((h) => !keep.has(h.date))
}

export function countryFromTimezone(timezone: string): string | null {
  return TIMEZONE_COUNTRY[timezone] ?? null
}

/**
 * Google's public-holiday calendars are named `<language>.<place>#holiday@
 * group.v.calendar.google.com` — e.g. `en.german#holiday@…` for Germany,
 * `en.uk#holiday@…` for the United Kingdom. Newer ones use the two-letter
 * country code as the place (`en.de#holiday@…`). Religious calendars
 * (`christian`, `jewish`, `islamic`, …) name no country and are ignored.
 */
const GOOGLE_HOLIDAY_PLACES: Readonly<Record<string, string>> = {
  australian: 'AU', austrian: 'AT', brazilian: 'BR', bulgarian: 'BG', canadian: 'CA',
  china: 'CN', croatian: 'HR', czech: 'CZ', danish: 'DK', dutch: 'NL', finnish: 'FI',
  french: 'FR', german: 'DE', greek: 'GR', hong_kong: 'HK', hungarian: 'HU',
  indian: 'IN', indonesian: 'ID', irish: 'IE', italian: 'IT', japanese: 'JP',
  latvian: 'LV', lithuanian: 'LT', malaysia: 'MY', mexican: 'MX', new_zealand: 'NZ',
  norwegian: 'NO', philippines: 'PH', polish: 'PL', portuguese: 'PT', romanian: 'RO',
  russian: 'RU', saudiarabian: 'SA', singapore: 'SG', slovak: 'SK', slovenian: 'SI',
  sa: 'ZA', south_korea: 'KR', spain: 'ES', swedish: 'SE', taiwan: 'TW', turkish: 'TR',
  uk: 'GB', ukrainian: 'UA', usa: 'US', vietnamese: 'VN', be: 'BE', ch: 'CH',
}

export function countryFromGoogleHolidayCalendarId(id: string): string | null {
  const decoded = id.replace(/%23/gi, '#').toLowerCase()
  const m = /^[a-z]{2,3}(?:-[a-z]{2})?\.([a-z_]+)#holiday@group\.v\.calendar\.google\.com$/.exec(decoded)
  if (!m) return null
  const place = m[1]!
  const named = GOOGLE_HOLIDAY_PLACES[place]
  if (named) return named
  if (/^[a-z]{2}$/.test(place)) {
    const code = place.toUpperCase()
    return isKnownCountry(code) ? code : null
  }
  return null
}

/** The first country-holiday calendar in a calendar list, if any. */
export function detectCountryFromCalendars(
  calendars: Array<{ id: string; name: string }>,
): { country: string; from: string } | null {
  for (const cal of calendars) {
    const country = countryFromGoogleHolidayCalendarId(cal.id)
    if (country && isKnownCountry(country)) return { country, from: cal.name }
  }
  return null
}

function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`
}
