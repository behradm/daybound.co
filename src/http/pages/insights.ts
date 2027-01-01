/**
 * Insights on the overview: three numbers for the signed-in host's event
 * types, one to a row, with a link to the page that has the rest
 * (pages/insights-page.ts). No client script: the pickers are links.
 */

import type { InsightsReport } from '../../core/domain/insights.js'
import { DEFAULT_INSIGHT_DAYS, INSIGHT_PERIODS } from '../../core/domain/insights.js'
import type { EventType } from '../../core/domain/types.js'
import { escapeHtml } from './booking.js'
import { appIcon } from './dashboard-icons.js'
import { featurePrint } from './homepage/feature-art.js'

export interface InsightsSectionData {
  /** The signed-in host's own and their teams' event types, for the period in the address. */
  report: InsightsReport
  /** Views are being recorded (binding present) — decides which hint to show when they cannot be read. */
  viewsEnabled: boolean
  /** The overview's address with another period, keeping its other choices. */
  href(change: { days?: number }): string
}

/** What the event picker needs: the event types to choose from and the address for each choice. */
export interface EventPickerData {
  eventTypes: Array<{ eventType: EventType; ownerName: string }>
  /** The event type the address picks; null for all of them. */
  eventId: string | null
  /** 'mine' or, for an admin, 'instance'. */
  scope: 'mine' | 'instance'
  /** Show the choice as words beside the icon, where there is room for them. */
  labelled?: boolean
  href(change: { event: string | null }): string
}

function pct(v: number | null): string {
  return v === null ? '—' : `${Math.round(v * 100)}%`
}

function n(v: number): string {
  return v.toLocaleString('en-US')
}

/** All events, or one: a menu of links behind a filter icon, shown once there is a choice to make. */
export function eventPicker(d: EventPickerData): string {
  const types = [...d.eventTypes].sort((a, b) => a.eventType.title.localeCompare(b.eventType.title))
  if (types.length < 2) return ''
  const chosen = types.find((r) => r.eventType.id === d.eventId)
  const option = (event: string | null, label: string) =>
    `<a href="${d.href({ event })}"${event === (chosen?.eventType.id ?? null) ? ' aria-current="true"' : ''}>${label}</a>`
  const options = types.map((r) => {
    const owner = d.scope === 'instance' || r.eventType.ownerTeamId ? ` <span class="pu-muted">· ${escapeHtml(r.ownerName)}</span>` : ''
    return option(r.eventType.id, `${escapeHtml(r.eventType.title)}${owner}`)
  })
  const current = chosen ? escapeHtml(chosen.eventType.title) : 'All events'
  return `<details class="db-more db-pick${chosen ? ' db-pick-on' : ''}">
      <summary title="${current}">${appIcon('filter', 17)}<span class="pu-sr">Event type: ${d.labelled ? '' : current}</span>${d.labelled ? `<span class="db-pick-label">${current}</span>` : ''}</summary>
      <div>${option(null, 'All events')}${options.join('')}</div>
    </details>`
}

/** Why the views are missing, in the words of whoever can fix it. */
export function viewsSetupNote(viewsEnabled: boolean): string {
  return viewsEnabled
    ? `<p class="pu-notice">Views are being recorded but cannot be read back yet: set the <code>INSIGHTS_API_TOKEN</code> secret (an API token with <em>Account Analytics: Read</em>) and <code>CLOUDFLARE_ACCOUNT_ID</code> — see <a href="/docs/self-hosting">self-hosting</a>. Bookings below are complete.</p>`
    : `<p class="pu-notice">Page views are not being recorded on this deployment: add the <code>[[analytics_engine_datasets]]</code> binding from <code>wrangler.toml</code> — see <a href="/docs/self-hosting">self-hosting</a>. Bookings below are complete.</p>`
}

/** The overview's numbers: totals for the period, and the way to the Insights page. */
export function insightsSection(d: InsightsSectionData): string {
  const report = d.report
  const t = report.totals
  const periods = INSIGHT_PERIODS.map((days) => {
    const current = days === report.period.days ? ' aria-current="page"' : ''
    return `<a href="${d.href({ days })}"${current}>${days} days</a>`
  }).join('')
  const viewsNote = report.hasViews ? '' : viewsSetupNote(d.viewsEnabled)
  type Kpi = { icon: Parameters<typeof appIcon>[0]; label: string; value: string; also?: string }
  const booked: Kpi = { icon: 'booked', label: 'Booked', value: n(t.booked) }
  const moved: Kpi[] = [
    { icon: 'rescheduled', label: 'Rescheduled', value: n(t.rescheduled) },
    { icon: 'cancelled', label: 'Cancelled', value: n(t.cancelled) },
  ]
  // With views, the funnel's three; moved and cancelled ride under Booked. Without, bookings alone.
  const kpis: Kpi[] = report.hasViews
    ? [
        { icon: 'views', label: 'Page views', value: n(t.views) },
        { ...booked, also: `${n(t.rescheduled)} rescheduled · ${n(t.cancelled)} cancelled` },
        { icon: 'conversion', label: 'Conversion', value: pct(t.conversion) },
      ]
    : [booked, ...moved]
  const rows = kpis
    .map((k) => `<li class="pu-ins-kpi"><span class="db-orb db-orb-${k.icon}">${appIcon(k.icon, 20)}</span><span class="pu-ins-kpi-value">${k.value}</span><span class="pu-ins-kpi-label">${k.label}</span>${k.also ? `<span class="db-ins-also">${k.also}</span>` : ''}</li>`)
    .join('')
  const days = report.period.days
  const all = `/dashboard/insights${days === DEFAULT_INSIGHT_DAYS ? '' : `?days=${days}`}`
  return `<section class="db-insights" id="insights" data-swap aria-labelledby="insights-h">
  <div class="db-head">
    ${featurePrint('ai', 'head')}<h2 id="insights-h">Insights</h2>
    <div class="db-ins-filters">
      <nav class="db-seg" aria-label="Period">${periods}</nav>
    </div>
  </div>
  ${viewsNote}
  <ul class="db-ins-rows">${rows}</ul>
  <p class="db-ins-all"><a href="${all}">See all insights${appIcon('next', 14)}</a></p>
</section>`
}
