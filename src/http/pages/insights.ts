/**
 * Insights on the overview: the booking funnel for the signed-in host — or,
 * for an admin, the whole instance. Three numbers, one to a row, for every
 * event type or the one picked above them, then the sources. No client
 * script: the pickers are links.
 */

import type { InsightsReport } from '../../core/domain/insights.js'
import { INSIGHT_PERIODS } from '../../core/domain/insights.js'
import { escapeHtml } from './booking.js'
import { appIcon } from './dashboard-icons.js'
import { featurePrint } from './homepage/feature-art.js'

export interface InsightsSectionData {
  /** Every event type in scope: the picker lists them. */
  report: InsightsReport
  /** The numbers for the one event type the address picks, shown instead of `report`'s. */
  focus?: { eventTypeId: string; report: InsightsReport }
  /** 'mine' or, for an admin, 'instance'. */
  scope: 'mine' | 'instance'
  /** Views are being recorded (binding present) — decides which hint to show when they cannot be read. */
  viewsEnabled: boolean
  /** Only an admin may widen the numbers to the whole instance. */
  isAdmin: boolean
  /** The overview's address with another period, scope or event type (null: all), keeping its other choices. */
  href(change: { days?: number; scope?: 'mine' | 'instance'; event?: string | null }): string
}

function pct(v: number | null): string {
  return v === null ? '—' : `${Math.round(v * 100)}%`
}

function n(v: number): string {
  return v.toLocaleString('en-US')
}

/** All events, or one: a menu of links behind a filter icon, shown once there is a choice to make. */
function eventPicker(d: InsightsSectionData): string {
  const types = [...d.report.rows].sort((a, b) => a.eventType.title.localeCompare(b.eventType.title))
  if (types.length < 2) return ''
  const chosen = types.find((r) => r.eventType.id === d.focus?.eventTypeId)
  const option = (event: string | null, label: string) =>
    `<a href="${d.href({ event })}"${event === (chosen?.eventType.id ?? null) ? ' aria-current="true"' : ''}>${label}</a>`
  const options = types.map((r) => {
    const owner = d.scope === 'instance' || r.eventType.ownerTeamId ? ` <span class="pu-muted">· ${escapeHtml(r.ownerName)}</span>` : ''
    return option(r.eventType.id, `${escapeHtml(r.eventType.title)}${owner}`)
  })
  const current = chosen ? escapeHtml(chosen.eventType.title) : 'All events'
  return `<details class="db-more db-pick${chosen ? ' db-pick-on' : ''}">
      <summary title="${current}">${appIcon('filter', 17)}<span class="pu-sr">Event type: ${current}</span></summary>
      <div>${option(null, 'All events')}${options.join('')}</div>
    </details>`
}

/** The overview's numbers: totals for the period, and where visitors came from. */
export function insightsSection(d: InsightsSectionData): string {
  const report = d.focus?.report ?? d.report
  const t = report.totals
  const periods = INSIGHT_PERIODS.map((days) => {
    const current = days === report.period.days ? ' aria-current="page"' : ''
    return `<a href="${d.href({ days })}"${current}>${days} days</a>`
  }).join('')
  const scopes = d.isAdmin
    ? `<p class="db-ins-scope">Showing ${
        d.scope === 'mine'
          ? `<strong>my event types</strong> · <a href="${d.href({ scope: 'instance' })}">whole instance</a>`
          : `<a href="${d.href({ scope: 'mine' })}">my event types</a> · <strong>whole instance</strong>`
      }</p>`
    : ''
  const viewsNote = report.hasViews
    ? ''
    : d.viewsEnabled
      ? `<p class="pu-notice">Views are being recorded but cannot be read back yet: set the <code>INSIGHTS_API_TOKEN</code> secret (an API token with <em>Account Analytics: Read</em>) and <code>CLOUDFLARE_ACCOUNT_ID</code> — see <a href="/docs/self-hosting">self-hosting</a>. Bookings below are complete.</p>`
      : `<p class="pu-notice">Page views are not being recorded on this deployment: add the <code>[[analytics_engine_datasets]]</code> binding from <code>wrangler.toml</code> — see <a href="/docs/self-hosting">self-hosting</a>. Bookings below are complete.</p>`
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
  const sources =
    report.hasViews && report.sources.length > 0
      ? `<section class="pu-card" aria-labelledby="ins-sources">
  <h3 id="ins-sources">Where visitors came from</h3>
  <p class="pu-muted pu-ins-note">Referring site, or the <code>utm_source</code> on the link. Direct visits and visits from this site are not listed.</p>
  <table class="pu-dash-table" style="min-width:0"><tbody>${report.sources
    .map((s) => `<tr><td>${escapeHtml(s.source)}</td><td class="pu-num">${n(s.count)}</td></tr>`)
    .join('')}</tbody></table>
</section>`
      : ''
  return `<section class="db-insights" id="insights" data-swap aria-labelledby="insights-h">
  <div class="db-head">
    ${featurePrint('ai', 'head')}<h2 id="insights-h">Insights</h2>
    <div class="db-ins-filters">
      ${eventPicker(d)}
      <nav class="db-seg" aria-label="Period">${periods}</nav>
    </div>
  </div>
  ${scopes}
  ${viewsNote}
  <ul class="db-ins-rows">${rows}</ul>
  ${sources}
</section>`
}
