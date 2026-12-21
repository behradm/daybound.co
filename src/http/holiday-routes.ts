/**
 * pt13 dashboard routes: public-holiday settings and the "Why isn't this time
 * offered?" page. Mounted from dashboard-routes.ts with one call, like polls.
 */

import type { Context, MiddlewareHandler } from 'hono'
import type { EnginePorts, Repositories } from '../ports.js'
import type { App, Vars } from './dashboard-routes.js'
import { explainHostDay } from '../engine.js'
import type { User } from '../core/domain/types.js'
import {
  countryName,
  DEFAULT_HOLIDAY_SETTINGS,
  detectCountryFromCalendars,
  holidayCountries,
  holidayRegions,
  isKnownCountry,
  isKnownRegion,
  publicHolidaysBetween,
  resolveHolidayCountry,
} from '../core/holidays/holidays.js'
import { localDateString, parseLocalDate } from '../core/time/zone.js'
import { holidaySection, whyNotOfferedPage } from './pages/holidays.js'

type Env = Record<string, unknown>
type Ctx = Context<{ Bindings: Env; Variables: Vars }>

const DAY = 86_400_000

export interface HolidayDashboardDeps {
  ports: EnginePorts
  requireSession: MiddlewareHandler<{ Bindings: Env; Variables: Vars }>
  csrfOk(c: Ctx, form: FormData): Promise<boolean>
  csrfRejected(c: Ctx): Response | Promise<Response>
  advanceBookmark(c: Ctx): Promise<void>
}

/**
 * The "Public holidays" card for the Calendars page. Also records a country
 * found in the host's calendar list (a Google holiday calendar they follow),
 * so the booking page can use it without listing calendars on every view.
 * Only calendar names are read — never event contents.
 */
export async function holidaySectionFor(
  ports: EnginePorts,
  repos: Repositories,
  user: User,
  csrf: string,
  /** The calendar lists already fetched for the page; empty when a list failed. */
  calendarLists: Array<Array<{ id: string; name: string }>>,
  saved: boolean,
): Promise<string> {
  const now = ports.clock.now()
  let settings = (await repos.holidays.forUser(user.id)) ?? DEFAULT_HOLIDAY_SETTINGS
  const listed = calendarLists.filter((l) => l.length > 0)
  // Only update from lists that actually loaded: a provider having a bad
  // minute must not wipe a country found earlier.
  if (listed.length > 0) {
    const found = detectCountryFromCalendars(listed.flat())
    const country = found?.country ?? null
    const from = found?.from ?? null
    if (country !== settings.detectedCountry || from !== settings.detectedFrom) {
      await repos.holidays.saveDetected(user.id, country, from, now).catch((err: unknown) => {
        console.warn('[daybound] could not record the detected holiday country:', err instanceof Error ? err.message : String(err))
      })
      settings = { ...settings, detectedCountry: country, detectedFrom: from }
    }
  }

  const schedule = await repos.availability.forUser(user.id)
  const tz = schedule?.timezone ?? user.tz
  const resolved = resolveHolidayCountry(settings, tz)
  const today = localDateString(now, tz)
  const yearOn = localDateString(now + 365 * DAY, tz)
  return holidaySection({
    csrf,
    enabled: settings.enabled,
    chosenCountry: settings.country,
    chosenRegion: settings.region,
    resolved,
    resolvedCountryName: resolved.country ? countryName(resolved.country) : null,
    countries: holidayCountries(),
    regions: settings.country ? holidayRegions(settings.country) : [],
    upcoming: resolved.country ? publicHolidaysBetween(resolved.country, resolved.region, today, yearOn) : [],
    keepOpen: settings.keepOpen,
    saved,
  })
}

export function mountHolidayDashboard(app: App, deps: HolidayDashboardDeps): void {
  const { ports, requireSession, csrfOk, csrfRejected, advanceBookmark } = deps

  app.post('/dashboard/holidays', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const repos = c.get('repos')
    const user = c.get('user')
    const now = ports.clock.now()
    const current = (await repos.holidays.forUser(user.id)) ?? DEFAULT_HOLIDAY_SETTINGS

    const countryRaw = String(form.get('country') ?? '').trim().toUpperCase()
    const country = countryRaw !== '' && isKnownCountry(countryRaw) ? countryRaw : null
    const regionRaw = String(form.get('region') ?? '').trim()
    // A region is only kept with the country it belongs to: switching country
    // drops the old one instead of applying, say, Bavaria to France.
    const region = country && regionRaw !== '' && isKnownRegion(country, regionRaw) ? regionRaw : null

    // The page lists the next 12 months; ticks outside that window are kept
    // as they were (still future ones only), so saving never forgets a
    // choice the page did not show.
    const schedule = await repos.availability.forUser(user.id)
    const tz = schedule?.timezone ?? user.tz
    const today = localDateString(now, tz)
    const yearOn = localDateString(now + 365 * DAY, tz)
    const resolved = resolveHolidayCountry({ ...current, country, region }, tz)
    const shown = new Set(
      resolved.country ? publicHolidaysBetween(resolved.country, resolved.region, today, yearOn).map((h) => h.date) : [],
    )
    const ticked = form.getAll('keep').map(String).filter((d) => shown.has(d))
    const kept = current.keepOpen.filter((d) => d >= today && !shown.has(d))

    await repos.holidays.save(
      user.id,
      {
        enabled: form.get('enabled') === '1',
        country,
        region,
        keepOpen: [...new Set([...ticked, ...kept])].sort(),
      },
      now,
    )
    await advanceBookmark(c)
    return c.redirect('/dashboard/connections?holidays=saved#holidays', 302)
  })

  app.get('/dashboard/why-not-offered', requireSession, async (c) => {
    const repos = c.get('repos')
    const user = c.get('user')
    const now = ports.clock.now()
    // Personal meeting types the host owns. A team type's times also depend
    // on teammates' calendars, which this page does not read.
    const eventTypes = (await repos.eventTypes.listForUser(user.id)).filter((e) => e.active && e.ownerUserId === user.id)
    const schedule = await repos.availability.forUser(user.id)
    const today = localDateString(now, schedule?.timezone ?? user.tz)
    const etParam = c.req.query('et')
    const eventType = etParam === undefined ? (eventTypes[0] ?? null) : (eventTypes.find((e) => e.id === etParam) ?? null)
    const dateParam = c.req.query('date')
    const validDate = dateParam !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) && parseLocalDate(dateParam) !== null
    const date = validDate ? dateParam : today

    const chrome = {
      brandName: ports.config.brandName,
      user,
      csrf: c.get('csrf'),
      emailDelivery: ports.config.emailDelivery,
      ...(ports.config.emailProblem ? { emailProblem: ports.config.emailProblem } : {}),
    }
    if (etParam !== undefined && !eventType) {
      return c.html(whyNotOfferedPage({ ...chrome, eventTypes, eventType: null, date, error: 'That meeting type is not one of yours, or it is switched off.' }), 404)
    }
    if (dateParam !== undefined && !validDate) {
      return c.html(whyNotOfferedPage({ ...chrome, eventTypes, eventType, date, error: 'Pick a valid day.' }), 400)
    }
    if (!eventType || etParam === undefined) {
      return c.html(whyNotOfferedPage({ ...chrome, eventTypes, eventType, date }))
    }
    const result = await explainHostDay(ports, { eventType, user, date, scope: { consistency: 'bookmark' } })
    if (!result) {
      return c.html(whyNotOfferedPage({ ...chrome, eventTypes, eventType, date, error: 'You have no working hours yet. Set them under Availability.' }))
    }
    return c.html(whyNotOfferedPage({ ...chrome, eventTypes, eventType, date, result }))
  })
}
