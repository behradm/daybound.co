/**
 * pt14 pages: the "Public holidays" card on the Calendars page, and the
 * "Why isn't this time offered?" page.
 *
 * Self-contained on purpose: the Calendars page only gains one slot for the
 * card (`ConnectionsPageData.holidaySection`), so other work on dashboard.ts
 * merges cleanly.
 *
 * Nothing here shows the contents of a calendar event. Daybound reads
 * free/busy only, so a busy time is attributed to the calendar it came from —
 * never to an event title.
 */

import { csrfField, dashboardShell, type DashboardChrome } from './dashboard.js'
import { appIcon } from './dashboard-icons.js'
import { escapeHtml } from './booking.js'
import type { CalendarConnection, EventType, Interval } from '../../core/domain/types.js'
import type { HolidayDate, ResolvedHolidayCountry } from '../../core/holidays/holidays.js'
import type { DayExplanation, ExplainedCandidate } from '../../core/slots/engine.js'
import type { CalendarBusy } from '../../engine.js'
import { formatInZone } from '../../core/time/zone.js'

const MINUTE = 60_000

// ---------------------------------------------------------------------------
// The card on the Calendars page
// ---------------------------------------------------------------------------

export interface HolidaySectionData {
  csrf: string
  enabled: boolean
  /** The country the host picked by hand, or null for automatic. */
  chosenCountry: string | null
  chosenRegion: string | null
  resolved: ResolvedHolidayCountry
  resolvedCountryName: string | null
  countries: Array<{ code: string; name: string }>
  /** Regions of the picked country; empty when automatic or none exist. */
  regions: Array<{ code: string; name: string }>
  /** Public holidays in the next 12 months, before any are kept open. */
  upcoming: HolidayDate[]
  keepOpen: string[]
  saved?: boolean
}

export function holidaySection(d: HolidaySectionData): string {
  const countryOptions = [
    `<option value=""${d.chosenCountry === null ? ' selected' : ''}>Automatic${
      d.chosenCountry === null && d.resolvedCountryName ? ` (${escapeHtml(d.resolvedCountryName)})` : ''
    }</option>`,
    ...d.countries.map(
      (c) => `<option value="${escapeHtml(c.code)}"${d.chosenCountry === c.code ? ' selected' : ''}>${escapeHtml(c.name)}</option>`,
    ),
  ].join('')

  const region = d.regions.length && d.chosenCountry
    ? `<div class="cal-field" data-region>
        <label for="holiday-region">Region</label>
        <select id="holiday-region" name="region">
          <option value=""${d.chosenRegion === null ? ' selected' : ''}>National holidays only</option>
          ${d.regions.map(r => `<option value="${escapeHtml(r.code)}"${d.chosenRegion === r.code ? ' selected' : ''}>${escapeHtml(r.name)}</option>`).join('')}
        </select>
      </div>`
    : ''

  const keep = new Set(d.keepOpen)
  const next = d.upcoming[0]
  const count = d.upcoming.filter(h => keep.has(h.date)).length
  // The marker belongs to this exact list of checkboxes. With no list
  // (including a disabled holiday calendar), preserve the saved exceptions.
  const list = !d.enabled
    ? '<p class="cal-caption">Save to see upcoming holidays and choose which dates to keep open.</p>'
    : !d.resolved.country
      ? '<p>Choose a country to start blocking holidays.</p>'
      : !next
        ? '<p>No public holidays in the next 12 months.</p>'
        : `<details class="cal-dates">
          <summary>
            <span class="cal-next">
              <span class="cal-date" aria-hidden="true">${escapeHtml(formatInZone(Date.parse(next.date), 'UTC', { month: 'short' }, 'en-GB'))}<b>${escapeHtml(next.date.slice(-2))}</b></span>
              <span><small>Next holiday<span class="pu-sr">, ${escapeHtml(longDate(next.date))}</span></small><strong>${escapeHtml(next.name)}</strong></span>
            </span>
            <span class="cal-review">Review ${d.upcoming.length} holiday${d.upcoming.length === 1 ? '' : 's'}<span data-keep-count>${count ? ` · ${count} kept open` : ''}</span>${appIcon('next', 16)}</span>
          </summary>
          <input type="hidden" name="keep_listed" value="1">
          <fieldset>
            <legend>Next 12 months</legend>
            <p>Tick a holiday to keep your usual booking hours that day.</p>
            ${d.upcoming.map(h => `<label class="cal-day">
              <span><strong>${escapeHtml(h.name)}</strong><time datetime="${escapeHtml(h.date)}">${escapeHtml(longDate(h.date))}</time></span>
              <span class="cal-keep"><input name="keep" type="checkbox" value="${escapeHtml(h.date)}"${keep.has(h.date) ? ' checked' : ''}>Keep open</span>
            </label>`).join('')}
          </fieldset>
        </details>`

  return `<article id="holidays" class="cal-holidays">
    <h2>Public holidays and time off</h2>
    ${d.saved ? '<p class="pu-notice" role="status">Public holidays saved.</p>' : ''}
    <form method="post" action="/dashboard/holidays" data-cal-form id="cal-holidays">
      ${csrfField(d.csrf)}
      <label class="pu-switch" for="holiday-enabled">
        <span>Block public holidays</span>
        <input id="holiday-enabled" class="pu-switch-input" name="enabled" type="checkbox" role="switch" value="1"${d.enabled ? ' checked' : ''}>
        <span class="pu-switch-track" aria-hidden="true"><span class="pu-switch-thumb"></span></span>
      </label>
      <p class="cal-off">Your usual hours apply on public holidays.</p>
      <div class="cal-on">
        <div class="cal-field">
          <label for="holiday-country">Country</label>
          <select id="holiday-country" name="country">${countryOptions}</select>
          ${d.chosenCountry ? '' : `<p class="cal-caption" data-detection>${escapeHtml(d.resolved.explanation)} Choose a country to see regional options.</p>`}
        </div>
        ${region}
        <p data-location-change role="status" hidden></p>
        <div data-dates>${list}</div>
      </div>
      <div class="cal-actions">
        <button type="reset" class="pu-btn-plain">Cancel</button>
        <button class="pu-btn" type="submit">Save changes</button>
      </div>
    </form>
  </article>`
}

// ---------------------------------------------------------------------------
// "Why isn't this time offered?"
// ---------------------------------------------------------------------------

export interface WhyPageData extends DashboardChrome {
  eventTypes: EventType[]
  eventType: EventType | null
  date: string
  error?: string
  result?: {
    explanation: DayExplanation
    calendars: CalendarBusy[]
    bookings: Interval[]
    holds: Interval[]
    timezone: string
  }
}

export function whyNotOfferedPage(d: WhyPageData): string {
  const options = d.eventTypes
    .map((e) => `<option value="${escapeHtml(e.id)}"${d.eventType?.id === e.id ? ' selected' : ''}>${escapeHtml(e.title)}</option>`)
    .join('')

  const form = d.eventTypes.length === 0
    ? `<p class="pu-muted">You have no active meeting types yet.</p>`
    : `<form method="get" action="/dashboard/why-not-offered" class="pu-card" style="display:flex;gap:1rem;flex-wrap:wrap;align-items:flex-end">
    <div><label for="why-et">Meeting type</label>
      <select id="why-et" name="et">${options}</select></div>
    <div><label for="why-date">Day</label>
      <input id="why-date" name="date" type="date" value="${escapeHtml(d.date)}" required></div>
    <div><button class="pu-btn" type="submit">Show times</button></div>
  </form>`

  return (
    dashboardShell.top(d, 'Why isn’t this time offered?', 'connections') +
    `<section aria-label="Why a time is not offered">
  <p><a href="/dashboard/connections">&larr; Calendars</a></p>
  <h1>Why isn&rsquo;t this time offered?</h1>
  <p class="pu-muted">Pick a meeting type and a day. Every time your booking page could show is listed with the
     reason it is offered or not. It uses the same rules as your booking page, from your own calendars and hours.</p>
  ${form}
  ${d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : ''}
  ${d.result && d.eventType ? resultHtml(d.eventType, d.result) : ''}
</section>` +
    dashboardShell.bottom(d.brandName)
  )
}

function resultHtml(et: EventType, r: NonNullable<WhyPageData['result']>): string {
  const ex = r.explanation
  const notes: string[] = []
  if (ex.source.kind === 'holiday') {
    notes.push(`<strong>${escapeHtml(ex.source.name)}</strong> is a public holiday, so this day is closed. To keep it open, tick it under
      <a href="/dashboard/connections#holidays">Calendars &rarr; Public holidays</a>.`)
  } else if (ex.source.kind === 'override') {
    notes.push(`You set special hours for this date (a date override on your availability), so this day follows those hours instead of your weekly hours.`)
  }
  for (const cal of r.calendars) {
    if (cal.unreachable) {
      notes.push(`Your ${escapeHtml(calendarLabel(cal.connection))} could not be read just now, so meetings in it are not being
        checked. Times below may show as offered even if you are busy then.`)
    }
  }

  const header = `<h2 style="margin-top:2rem">${escapeHtml(formatInZone(Date.parse(`${ex.date}T12:00:00Z`), 'UTC', { dateStyle: 'full' }))}</h2>
  <p class="pu-muted" style="font-size:.8125rem">Times in ${escapeHtml(r.timezone)}, the time zone of your working hours.</p>`
  const noteHtml = notes.map((n) => `<p class="pu-notice" role="status">${n}</p>`).join('\n  ')

  if (ex.candidates.length === 0) {
    const why = ex.source.kind === 'override'
      ? 'Your date override for this day has no hours.'
      : ex.notWorkingDay
        ? 'This weekday is not a working day in your hours. Change your hours under Availability.'
        : 'No time of this length fits in your hours on this day.'
    return `${header}\n  ${noteHtml}\n  <p class="pu-card">${escapeHtml(why)}</p>`
  }

  const offered = ex.candidates.filter((c) => c.block === null).length
  const rows = ex.candidates
    .map((c) => `<tr>
      <td style="white-space:nowrap">${escapeHtml(formatInZone(c.start, r.timezone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }))}</td>
      <td>${c.block === null ? '<span class="pu-badge pu-badge-dot">Offered</span>' : '<span class="pu-badge pu-badge-dot pu-badge-danger">Not offered</span>'}</td>
      <td>${c.block === null ? '' : escapeHtml(reasonText(c, et, r))}</td>
    </tr>`)
    .join('')
  return `${header}
  ${noteHtml}
  <p>${offered} of ${ex.candidates.length} times offered.</p>
  <div class="pu-docs-table-wrap"><table class="pu-dash-table" style="width:100%">
    <thead><tr><th>Time</th><th>Status</th><th>Why</th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>`
}

/** The plain-words reason for one candidate, naming where busy time came from. */
export function reasonText(
  c: ExplainedCandidate,
  et: EventType,
  r: { calendars: CalendarBusy[]; bookings: Interval[]; holds: Interval[] },
): string {
  switch (c.block) {
    case null:
      return ''
    case 'holiday':
      return `Public holiday: ${c.holidayName ?? ''}.`
    case 'override':
      return 'Your date override for this day changes your hours.'
    case 'min_notice':
      return `Too soon: this meeting type needs ${duration(et.minNoticeMinutes)} notice.`
    case 'beyond_horizon':
      return `Too far ahead: this meeting type takes bookings up to ${et.maxHorizonDays} days ahead.`
    case 'max_per_day':
      return `Day is full: this meeting type allows ${et.maxPerDay} per day.`
    case 'busy': {
      const meeting = { start: c.start, end: c.end }
      const footprint = { start: c.start - et.bufferBeforeMinutes * MINUTE, end: c.end + et.bufferAfterMinutes * MINUTE }
      const direct = sourcesOverlapping(meeting, r)
      if (direct.length > 0) return `${direct.join(' ')}`
      const near = sourcesOverlapping(footprint, r)
      const gap = bufferWords(et)
      return near.length > 0
        ? `Too close to another meeting: this meeting type keeps ${gap} free. ${near.join(' ')}`
        : `Too close to another meeting: this meeting type keeps ${gap} free.`
    }
  }
}

function sourcesOverlapping(
  span: Interval,
  r: { calendars: CalendarBusy[]; bookings: Interval[]; holds: Interval[] },
): string[] {
  const out: string[] = []
  if (overlaps(span, r.bookings)) out.push('You already have a Daybound booking then.')
  for (const cal of r.calendars) {
    if (overlaps(span, cal.busy)) out.push(`Busy in your ${calendarLabel(cal.connection)}.`)
  }
  if (overlaps(span, r.holds)) out.push('Someone is booking this time right now.')
  return out
}

function overlaps(span: Interval, list: Interval[]): boolean {
  return list.some((b) => b.start < span.end && b.end > span.start)
}

function calendarLabel(conn: CalendarConnection): string {
  const provider = conn.provider === 'google' ? 'Google' : 'Microsoft'
  return conn.providerAccountEmail ? `${provider} calendar (${conn.providerAccountEmail})` : `${provider} calendar`
}

function bufferWords(et: EventType): string {
  const parts: string[] = []
  if (et.bufferBeforeMinutes > 0) parts.push(`${duration(et.bufferBeforeMinutes)} before`)
  if (et.bufferAfterMinutes > 0) parts.push(`${duration(et.bufferAfterMinutes)} after`)
  return parts.length > 0 ? parts.join(' and ') : 'time around it'
}

function duration(minutes: number): string {
  if (minutes % 1440 === 0 && minutes >= 1440) return plural(minutes / 1440, 'day')
  if (minutes % 60 === 0 && minutes >= 60) return plural(minutes / 60, 'hour')
  return plural(minutes, 'minute')
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

function longDate(date: string): string {
  return formatInZone(Date.parse(`${date}T12:00:00Z`), 'UTC', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }, 'en-GB')
}
