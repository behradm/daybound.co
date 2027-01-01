/**
 * Analytics (pt25): which public page, and which source, brings visits,
 * sign-ups, trials and paying customers. Totals only: no names, no emails.
 * No client script: the period picker is links.
 */

import { INSIGHT_PERIODS } from '../../core/domain/insights.js'
import type { AnalyticsReport, AnalyticsRow } from '../../core/domain/site-analytics.js'
import { escapeHtml } from './booking.js'
import { dashboardShell, type DashboardChrome } from './dashboard.js'
import { appIcon } from './dashboard-icons.js'

export interface AnalyticsPageData extends DashboardChrome {
  report: AnalyticsReport
}

function n(v: number | null): string {
  return v === null ? '—' : v.toLocaleString('en-US')
}

function table(id: string, title: string, first: string, rows: AnalyticsRow[]): string {
  const body = rows
    .map((r) => `<tr>
      <td>${escapeHtml(r.label)}${r.path && r.path !== r.label ? `<br><span class="pu-muted pu-time" style="font-size:.8125rem">${escapeHtml(r.path)}</span>` : ''}</td>
      <td class="pu-num">${n(r.visits)}</td><td class="pu-num">${n(r.signups)}</td><td class="pu-num">${n(r.trials)}</td><td class="pu-num">${n(r.paying)}</td>
    </tr>`)
    .join('\n')
  return `<section class="pu-card" aria-labelledby="${id}" style="margin-bottom:1.25rem">
  <h2 id="${id}">${title}</h2>
  <div class="pu-docs-table-wrap" style="margin:0"><table class="pu-dash-table an-table">
    <thead><tr><th scope="col" style="text-align:left">${first}</th><th scope="col" class="pu-num">Visits</th><th scope="col" class="pu-num">Sign-ups</th><th scope="col" class="pu-num">Trials</th><th scope="col" class="pu-num">Paying</th></tr></thead>
    <tbody>${body}</tbody>
  </table></div>
</section>`
}

export function analyticsPage(d: AnalyticsPageData): string {
  const { report } = d
  const t = report.totals
  const days = report.period.days
  const periods = INSIGHT_PERIODS.map(
    (p) => `<a href="/dashboard/analytics?days=${p}"${p === days ? ' aria-current="page"' : ''}>${p} days</a>`,
  ).join('')
  type Kpi = { orb: string; icon: Parameters<typeof appIcon>[0]; label: string; value: string }
  const kpis: Kpi[] = [
    { orb: 'views', icon: 'views', label: 'Visits', value: n(t.visits) },
    { orb: 'conversion', icon: 'person', label: 'Sign-ups', value: n(t.signups) },
    { orb: 'rescheduled', icon: 'availability', label: 'Trials', value: n(t.trials) },
    { orb: 'booked', icon: 'tick', label: 'Paying', value: n(t.paying) },
  ]
  const totals = kpis
    .map((k) => `<li class="pu-ins-kpi"><span class="db-orb db-orb-${k.orb}">${appIcon(k.icon, 20)}</span><span class="pu-ins-kpi-value">${k.value}</span><span class="pu-ins-kpi-label">${k.label}</span></li>`)
    .join('')
  const empty = report.byPage.length === 0 && report.bySource.length === 0
  const tables = empty
    ? `<section class="pu-card" style="margin-bottom:1.25rem"><p class="pu-muted" style="margin:0">${report.hasVisits ? 'No visits or sign-ups' : 'No sign-ups'} in the last ${days} days.</p></section>`
    : `${table('an-pages', 'By first page', 'First page', report.byPage)}
${table('an-sources', 'By source', 'Source', report.bySource)}`

  return (
    dashboardShell.top(d, 'Analytics', 'analytics') +
    `<section class="db-insights" aria-label="Analytics">
  <div class="db-head">
    <h1 style="margin:0">Analytics</h1>
    <div class="db-ins-filters"><nav class="db-seg" aria-label="Period">${periods}</nav></div>
  </div>
  <p class="pu-muted">Which page and which source bring visits, sign-ups, trials and paying customers. Totals only.</p>
  ${report.hasVisits ? '' : '<p class="pu-notice" role="status">Visits can&rsquo;t be loaded right now. Sign-ups, trials and paying are shown.</p>'}
  <ul class="db-ins-rows an-totals" style="margin-bottom:1.25rem">${totals}</ul>
  ${tables}
  <ul class="pu-muted" style="font-size:.875rem;padding-left:1.1rem;margin:0">
    <li>A visit is one arrival on a public page from outside. The first page is where it started; the source is the site it came from, or the campaign tag in the link.</li>
    <li>Trials and Paying belong to the sign-ups of this period: a trial is a sign-up that started a plan, paying is one whose plan is active now.</li>
    <li>Direct: no referring site and no campaign tag. Unknown: the sign-up came without a first page or source.</li>
    <li>Sign-ups from before this page went live aren&rsquo;t included.</li>
  </ul>
</section>` +
    dashboardShell.bottom(d.brandName)
  )
}
