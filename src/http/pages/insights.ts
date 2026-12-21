/**
 * Insights on the overview: the booking funnel for the signed-in host — or,
 * for an admin, the whole instance. Numbers first, for every event type or
 * the one picked above them, then one small chart and the sources. No client
 * script: the chart is inline SVG and the pickers are links.
 */

import type { InsightsReport } from '../../core/domain/insights.js'
import { INSIGHT_PERIODS } from '../../core/domain/insights.js'
import { escapeHtml } from './booking.js'
import { appIcon } from './dashboard-icons.js'

export interface InsightsSectionData {
  /** Every event type in scope: the picker lists them, the overview's cards count from them. */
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

/** Views as light bars, bookings as dark bars on the same day; the taller series sets the scale. */
function chart(report: InsightsReport): string {
  const days = report.days
  if (days.length === 0) return ''
  const max = Math.max(1, ...days.map((d) => Math.max(d.views, d.booked)))
  const W = 720
  const H = 120
  const pad = 2
  const bw = (W - pad * (days.length - 1)) / days.length
  const bars = days
    .map((d, i) => {
      const x = i * (bw + pad)
      const vh = (d.views / max) * (H - 4)
      const bh = (d.booked / max) * (H - 4)
      return (
        `<g><title>${d.day}: ${d.views} views, ${d.booked} booked</title>` +
        `<rect class="pu-ins-bar-views" x="${x.toFixed(2)}" y="${(H - vh).toFixed(2)}" width="${bw.toFixed(2)}" height="${vh.toFixed(2)}"/>` +
        `<rect class="pu-ins-bar-booked" x="${x.toFixed(2)}" y="${(H - bh).toFixed(2)}" width="${bw.toFixed(2)}" height="${bh.toFixed(2)}"/></g>`
      )
    })
    .join('')
  const first = days[0]!.day
  const last = days[days.length - 1]!.day
  return `<figure class="pu-ins-chart">
  <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Views and bookings per day, ${first} to ${last}">${bars}</svg>
  <figcaption class="pu-muted"><span class="pu-ins-key pu-ins-key-views"></span> views <span class="pu-ins-key pu-ins-key-booked"></span> bookings · ${first} → ${last}, days in UTC</figcaption>
</figure>`
}

/** All events, or one: a menu of links, shown once there is a choice to make. */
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
  return `<details class="db-more db-pick">
      <summary><span class="pu-sr">Event type: </span>${chosen ? escapeHtml(chosen.eventType.title) : 'All events'}${appIcon('next', 14)}</summary>
      <div>${option(null, 'All events')}${options.join('')}</div>
    </details>`
}

/** The overview's numbers: totals and a chart for the period, and where visitors came from. */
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
  type Kpi = [Parameters<typeof appIcon>[0], string, string]
  const viewed: Kpi[] = report.hasViews ? [['views', 'Page views', n(t.views)], ['availability', 'Picked a time', n(t.confirms)]] : []
  const converted: Kpi[] = report.hasViews ? [['conversion', 'Conversion', pct(t.conversion)]] : []
  const kpis: Kpi[] = [
    ...viewed,
    ['booked', 'Booked', n(t.booked)],
    ...converted,
    ['rescheduled', 'Rescheduled', n(t.rescheduled)],
    ['cancelled', 'Cancelled', n(t.cancelled)],
  ]
  const tiles = kpis
    .map(([icon, label, value]) => `<div class="pu-ins-kpi">${appIcon(icon, 16)}<span class="pu-ins-kpi-value">${value}</span><span class="pu-ins-kpi-label">${label}</span></div>`)
    .join('')
  const sources =
    report.hasViews && report.sources.length > 0
      ? `<section class="pu-card" aria-labelledby="ins-sources">
  <h3 id="ins-sources">Where visitors came from</h3>
  <p class="pu-muted" style="font-size:.8125rem">Referring site, or the <code>utm_source</code> on the link. Direct visits and visits from this site are not listed.</p>
  <table class="pu-dash-table" style="min-width:0"><tbody>${report.sources
    .map((s) => `<tr><td>${escapeHtml(s.source)}</td><td class="pu-num">${n(s.count)}</td></tr>`)
    .join('')}</tbody></table>
</section>`
      : ''
  return `<section class="db-insights" id="insights" aria-labelledby="insights-h">
  <div class="db-section-heading">
    <h2 id="insights-h">Insights</h2>
    <div class="db-ins-filters">
      ${eventPicker(d)}
      <nav class="db-seg" aria-label="Period">${periods}</nav>
    </div>
  </div>
  ${scopes}
  ${viewsNote}
  <div class="pu-card db-ins-totals">
    <div class="pu-ins-kpis">${tiles}</div>
    ${report.hasViews ? chart(report) : ''}
  </div>
  ${sources ? `<div class="db-ins-more">${sources}</div>` : ''}
</section>`
}
