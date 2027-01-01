/**
 * The Insights page (pt26): five blocks, one question each, for the event
 * types and period the address picks. The numbers are made in
 * core/domain/insights-page.ts; this file only words and draws them.
 *
 * No client script and no chart library: the controls are links and a bar
 * is a `<span>` with a width. Every bar has its count beside it as text,
 * so the page reads the same without colour and through a screen reader.
 */

import { DEFAULT_INSIGHT_DAYS, INSIGHT_PERIODS, periodStart, type InsightsPeriod } from '../../core/domain/insights.js'
import type { InsightsChange, InsightsPageReport, InsightsSourceRow } from '../../core/domain/insights-page.js'
import type { EventType } from '../../core/domain/types.js'
import { formatInZone, offsetLabel } from '../../core/time/zone.js'
import { escapeHtml } from './booking.js'
import { appIcon } from './dashboard-icons.js'
import { dashboardShell, type DashboardChrome } from './dashboard.js'
import { featurePrint } from './homepage/feature-art.js'
import { eventPicker, viewsSetupNote } from './insights.js'

/** 'ok', or why the views are missing: not recorded, no token to read them, or the read failed just now. */
export type ViewsState = 'ok' | 'off' | 'no_token' | 'failed'

export interface InsightsPageData extends DashboardChrome {
  report: InsightsPageReport
  /** Every event type in scope: the picker lists them. `report` covers the picked one, or all. */
  eventTypes: Array<{ eventType: EventType; ownerName: string }>
  eventId: string | null
  /** 'mine' or, for an admin, 'instance'. */
  scope: 'mine' | 'instance'
  views: ViewsState
}

const insightsStyle = '<link rel="stylesheet" href="/daybound/insights.css">'
const DASH = '—'
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

function n(v: number): string {
  return v.toLocaleString('en-US')
}

function count(v: number | null): string {
  return v === null ? DASH : n(v)
}

function pct(v: number): string {
  return `${Math.round(v * 100)}%`
}

function plural(v: number, one: string, many = `${one}s`): string {
  return `${n(v)} ${v === 1 ? one : many}`
}

/** A bar as wide as `value` is of `max`. Decoration: the number stands beside it as text. */
function bar(value: number | null, max: number): string {
  const width = value === null || max <= 0 ? 0 : Math.max(value > 0 ? 2 : 0, Math.round((value / max) * 100))
  return `<span class="in-bar" aria-hidden="true"><span style="width:${width}%"></span></span>`
}

/** The UTC days a period covers, e.g. "3 Dec 2026 – 1 Jan 2027". */
function dayRange(p: InsightsPeriod): string {
  const day = (ts: number) => formatInZone(ts, 'UTC', { day: 'numeric', month: 'short', year: 'numeric' }, 'en-GB')
  return `${day(periodStart(p))} – ${day(p.until)}`
}

function hourLabel(hour: number): string {
  return `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`
}

function block(id: string, title: string, question: string, body: string, wide = false): string {
  return `<section class="pu-card in-block${wide ? ' in-wide' : ''}" aria-labelledby="in-${id}">
  <h2 id="in-${id}">${title}</h2>
  <p class="in-q">${question}</p>
  ${body}
</section>`
}

const VIEWS_MISSING = 'Page views can’t be read right now.'

function stepsBlock(r: InsightsPageReport): string {
  // Counts of recorded views and bookings. No view carries a visitor, so nothing here says who went on to the next step.
  const label = { views: 'Page views', confirms: 'Times picked', booked: 'Booked' }
  const of = { views: '', confirms: 'of page views', booked: 'of times picked' }
  const max = Math.max(0, ...r.steps.map((s) => s.count ?? 0))
  const rows = r.steps
    .map((s) => {
      // Without views there is no step before to take a share of: the note below says so once.
      const share = s.key === 'views' || !r.hasViews ? '' : `<span class="in-step-share">${s.share === null ? DASH : `${pct(s.share)} ${of[s.key]}`}</span>`
      return `<li><span class="in-step-label">${label[s.key]}</span><span class="in-step-count">${count(s.count)}</span>${bar(s.count, max)}${share}</li>`
    })
    .join('')
  const note = r.hasViews
    ? 'These count views and bookings, not people: 1 person can open the page more than once. Some bookings don’t come through the page (AI assistant, API, polls), so a count can be bigger than the one before it. A share never shows more than 100%.'
    : `${VIEWS_MISSING} Bookings are complete.`
  return block('steps', 'Steps', 'How many page views turn into bookings?', `<ol class="in-steps">${rows}</ol>\n  <p class="in-note">${note}</p>`)
}

function changeText(c: InsightsChange): string {
  if (c.now === null) return VIEWS_MISSING
  if (c.missing === 'expired') return 'Page views are kept for about 3 months, so there is nothing earlier to compare with.'
  if (c.before === null) return 'The earlier page views can’t be read right now.'
  const before = `${n(c.before)} before`
  if (c.change === null) return before
  if (c.now === c.before) return `No change · ${before}`
  const moved = Math.round(Math.abs(c.change) * 100)
  return `${c.change > 0 ? 'Up' : 'Down'} ${moved < 1 ? 'less than 1' : n(moved)}% · ${before}`
}

function compareBlock(r: InsightsPageReport): string {
  const rows = (
    [
      ['Page views', r.compare.views],
      ['Booked', r.compare.booked],
      ['Kept', r.compare.kept],
    ] as const
  )
    .map(([label, c]) => `<li><span class="in-cmp-label">${label}</span><span class="in-cmp-now">${count(c.now)}</span><span class="in-cmp-change">${changeText(c)}</span></li>`)
    .join('')
  return block(
    'compare',
    'Compared with before',
    'Is it getting better?',
    `<ul class="in-cmp">${rows}</ul>
  <p class="in-note">Before is the ${r.period.days} days directly before, ${dayRange(r.before)}, up to the same time of day. Kept is a booking that isn’t cancelled now.</p>`,
  )
}

function meetingsBlock(d: InsightsPageData): string {
  const r = d.report
  const views = (v: number) => (r.hasViews ? n(v) : DASH)
  const conversion = (v: number | null) => (v === null ? DASH : pct(v))
  const cells = (row: { views: number; booked: number; kept: number; conversion: number | null }) =>
    `<td role="cell" data-label="Page views">${views(row.views)}</td><td role="cell" data-label="Booked">${n(row.booked)}</td><td role="cell" data-label="Kept">${n(row.kept)}</td><td role="cell" data-label="Conversion">${conversion(row.conversion)}</td>`
  const rows = r.rows
    .map((row) => {
      const owner = d.scope === 'instance' || row.eventType.ownerTeamId ? ` <span class="pu-muted">· ${escapeHtml(row.ownerName)}</span>` : ''
      return `<tr role="row"><th role="rowheader" scope="row">${escapeHtml(row.eventType.title)}${owner}</th>${cells(row)}</tr>`
    })
    .join('')
  const total =
    r.rows.length > 1
      ? `<tfoot role="rowgroup"><tr role="row"><th role="rowheader" scope="row">All ${n(r.rows.length)}</th>${cells({ ...r.base.totals, kept: r.kept })}</tr></tfoot>`
      : ''
  return block(
    'meetings',
    'Meetings',
    'Which meeting works best?',
    `<table class="in-table" role="table">
    <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Event type</th><th role="columnheader" scope="col">Page views</th><th role="columnheader" scope="col">Booked</th><th role="columnheader" scope="col">Kept</th><th role="columnheader" scope="col">Conversion</th></tr></thead>
    <tbody role="rowgroup">${rows}</tbody>
    ${total}
  </table>
  <p class="in-note">Conversion is booked divided by page views.${r.hasViews ? '' : ` ${VIEWS_MISSING}`}</p>`,
    true,
  )
}

function bars(rows: Array<{ label: string; value: number }>, unit: string): string {
  const max = Math.max(0, ...rows.map((row) => row.value))
  return `<ul class="in-bars">${rows
    .map((row) => `<li><span class="in-bars-label">${row.label}</span>${bar(row.value, max)}<span class="in-bars-count">${n(row.value)}<span class="pu-sr"> ${row.value === 1 ? unit : `${unit}s`}</span></span></li>`)
    .join('')}</ul>`
}

function timesBlock(d: InsightsPageData, now: number): string {
  const { weekdays, hours, timeZone } = d.report.times
  const zone = `${escapeHtml(timeZone)} (${escapeHtml(offsetLabel(now, timeZone))})`
  if (d.report.kept === 0) {
    return block('times', 'Popular times', 'Which times get booked?', `<p class="in-none">No kept bookings in this period.</p>`, true)
  }
  // From the first hour with a meeting to the last: the empty hours between them are part of the picture.
  const first = hours.findIndex((v) => v > 0)
  const last = hours.length - 1 - [...hours].reverse().findIndex((v) => v > 0)
  const byHour = hours.slice(first, last + 1).map((value, i) => ({ label: hourLabel(first + i), value }))
  return block(
    'times',
    'Popular times',
    'Which times get booked?',
    `<div class="in-times">
    <div><h3>By weekday</h3>${bars(weekdays.map((value, i) => ({ label: WEEKDAYS[i]!, value })), 'meeting')}</div>
    <div><h3>By hour</h3>${bars(byHour, 'meeting')}</div>
  </div>
  <p class="in-note">When the ${plural(d.report.kept, 'kept booking')} made in this period ${d.report.kept === 1 ? 'starts' : 'start'}, in your time zone: ${zone}.</p>`,
    true,
  )
}

function sourceLabel(s: InsightsSourceRow): string {
  if (s.kind === 'direct') return 'Direct or unknown'
  if (s.kind === 'other') return 'Other'
  return `${escapeHtml(s.name)}${s.kind === 'tag' ? ' <span class="pu-muted">· tagged link</span>' : ''}`
}

function sourcesBlock(r: InsightsPageReport): string {
  const title = 'Sources'
  const question = 'Where do page views come from?'
  if (r.sources === null) return block('sources', title, question, `<p class="in-none"><span class="in-dash">${DASH}</span> ${VIEWS_MISSING}</p>`, true)
  if (r.sources.length === 0) return block('sources', title, question, `<p class="in-none">No page views in this period.</p>`, true)
  const max = Math.max(...r.sources.map((s) => s.count))
  const rows = r.sources
    .map((s) => `<li><span class="in-bars-label">${sourceLabel(s)}</span>${bar(s.count, max)}<span class="in-bars-count">${n(s.count)} <span class="in-share">${pct(s.share)}</span></span></li>`)
    .join('')
  return block(
    'sources',
    title,
    question,
    `<ul class="in-bars in-sources">${rows}</ul>
  <p class="in-note">${plural(r.base.totals.views, 'page view')} in all. A source is the site a page view came from, or the tag on the link that led to it. Without either, the page view is direct or unknown.</p>`,
    true,
  )
}

function viewsNote(d: InsightsPageData): string {
  if (d.views === 'ok' || d.eventTypes.length === 0) return ''
  if (d.views === 'failed') return `<p class="pu-notice">${VIEWS_MISSING} Blocks that need them show a dash. Booking numbers are complete.</p>`
  // How to switch views on is the admin's to act on; anyone else only needs to know why there are dashes.
  if (d.user.role === 'admin') return viewsSetupNote(d.views === 'no_token')
  return `<p class="pu-notice">Page views aren’t available here, so blocks that need them show a dash. Booking numbers are complete.</p>`
}

export function insightsPage(d: InsightsPageData): string {
  const r = d.report
  const href = (change: { days?: number; scope?: 'mine' | 'instance'; event?: string | null }): string => {
    const next = { days: r.period.days as number, scope: d.scope, event: d.eventId, ...change }
    const query = new URLSearchParams()
    if (next.days !== DEFAULT_INSIGHT_DAYS) query.set('days', String(next.days))
    if (next.scope !== 'mine') query.set('scope', next.scope)
    if (next.event) query.set('event', next.event)
    const search = query.toString()
    return escapeHtml(`/dashboard/insights${search ? `?${search}` : ''}`)
  }
  const periods = INSIGHT_PERIODS.map((days) => `<a href="${href({ days })}"${days === r.period.days ? ' aria-current="page"' : ''}>${days} days</a>`).join('')
  const scopes =
    d.user.role === 'admin'
      ? `<p class="db-ins-scope">Showing ${
          d.scope === 'mine'
            ? `<strong>my event types</strong> · <a href="${href({ scope: 'instance' })}">whole instance</a>`
            : `<a href="${href({ scope: 'mine' })}">my event types</a> · <strong>whole instance</strong>`
        }</p>`
      : ''
  const chosen = d.eventTypes.find((e) => e.eventType.id === d.eventId)
  const what = chosen ? escapeHtml(chosen.eventType.title) : d.eventTypes.length === 1 ? escapeHtml(d.eventTypes[0]!.eventType.title) : `All ${n(d.eventTypes.length)} event types`

  let body: string
  if (d.eventTypes.length === 0) {
    body = `<div class="db-clear in-empty">
    <div><strong>No event types yet.</strong><p>${
      d.scope === 'instance' ? 'Numbers appear here once someone on this instance has an event type.' : 'Numbers appear here once you have an event type and its page gets views.'
    }</p></div>
    ${d.scope === 'instance' ? '' : `<a class="pu-btn db-add" href="/dashboard/event-types/new">${appIcon('plus')}<span>New event type</span></a>`}
  </div>`
  } else if (r.empty) {
    const before = r.compare.booked.before ?? 0
    const viewsBefore = r.compare.views.before ?? 0
    body = `<div class="db-clear in-empty">
    <div><strong>Nothing in the last ${r.period.days} days.</strong><p>${
      r.hasViews ? 'No page views and no bookings in this period.' : `No bookings in this period. ${VIEWS_MISSING}`
    } Try a longer period, or share your booking link.</p></div>
  </div>
  ${before > 0 || viewsBefore > 0 ? `<div class="in-grid">${compareBlock(r)}</div>` : ''}`
  } else {
    body = `<div class="in-grid">
  ${stepsBlock(r)}
  ${compareBlock(r)}
  ${meetingsBlock(d)}
  ${timesBlock(d, r.period.until)}
  ${sourcesBlock(r)}
</div>`
  }

  return (
    dashboardShell.top(d, 'Insights', 'insights', { overview: true }) +
    insightsStyle +
    `<div class="in-page">
  <header class="in-top">
    <div class="in-title">${featurePrint('ai', 'head')}<h1>Insights</h1></div>
    <div class="db-ins-filters">
      ${eventPicker({ eventTypes: d.eventTypes, eventId: d.eventId, scope: d.scope, labelled: true, href })}
      <nav class="db-seg" aria-label="Period">${periods}</nav>
    </div>
  </header>
  ${scopes}
  ${d.eventTypes.length === 0 ? '' : `<p class="in-sub">${what} · ${dayRange(r.period)}, days in UTC</p>`}
  ${viewsNote(d)}
  ${body}
</div>` +
    dashboardShell.bottom(d.brandName)
  )
}
