/**
 * Analytics (pt25): which public page, and which source, brings visits,
 * sign-ups, trials and paying customers. Totals only: no names, no emails.
 *
 * The charts are drawn here, as HTML and a little SVG, with no chart
 * library and no client script: the period picker is links, and the hover
 * read-out of a line chart is CSS. Every chart's numbers are also on the
 * page as text: a bar chart is a table, a line chart has one under it.
 */

import { INSIGHT_PERIODS } from '../../core/domain/insights.js'
import { OTHER, UNKNOWN, topRows, type AnalyticsReport, type AnalyticsRow, type TrafficBar, type TrafficReport } from '../../core/domain/site-analytics.js'
import { escapeHtml } from './booking.js'
import { dashboardShell, type DashboardChrome } from './dashboard.js'
import { appIcon } from './dashboard-icons.js'

export interface AnalyticsPageData extends DashboardChrome {
  report: AnalyticsReport
  /** Null when the charts' numbers could not be read. */
  traffic: TrafficReport | null
}

function n(v: number | null): string {
  return v === null ? '—' : v.toLocaleString('en-US')
}

/** `2026-12-03` as 03.12.2026, or 03.12. without the year. */
function date(day: string, year = true): string {
  const [y, m, d] = day.split('-')
  return `${d}.${m}.${year ? y : ''}`
}

function card(id: string, title: string, body: string): string {
  return `<section class="pu-card an-card" aria-labelledby="${id}">
  <h2 id="${id}">${title}</h2>
  ${body}
</section>`
}

// ---------------------------------------------------------------------------
// Tables (first version)
// ---------------------------------------------------------------------------

function table(first: string, rows: AnalyticsRow[]): string {
  const body = rows
    .map((r) => `<tr>
      <td>${escapeHtml(r.label)}${r.path && r.path !== r.label ? `<br><span class="pu-muted pu-time" style="font-size:.8125rem">${escapeHtml(r.path)}</span>` : ''}</td>
      <td class="pu-num">${n(r.visits)}</td><td class="pu-num">${n(r.signups)}</td><td class="pu-num">${n(r.trials)}</td><td class="pu-num">${n(r.paying)}</td>
    </tr>`)
    .join('\n')
  return `<div class="pu-docs-table-wrap" style="margin:0"><table class="pu-dash-table an-table">
    <thead><tr><th scope="col" style="text-align:left">${first}</th><th scope="col" class="pu-num">Visits</th><th scope="col" class="pu-num">Sign-ups</th><th scope="col" class="pu-num">Trials</th><th scope="col" class="pu-num">Paying</th></tr></thead>
    <tbody>${body}</tbody>
  </table></div>`
}

// ---------------------------------------------------------------------------
// Bars: a table whose second column draws the first number
// ---------------------------------------------------------------------------

interface BarRow {
  label: string
  path?: string
  /** What the bar's length shows; null draws no bar. */
  bar: number | null
  values: Array<number | null>
  /** Other and Unknown are remainders, drawn in grey. */
  rest?: boolean
}

function bars(first: string, columns: string[], rows: BarRow[]): string {
  const max = Math.max(1, ...rows.map((r) => r.bar ?? 0))
  const body = rows
    .map((r) => {
      const width = r.bar ? Math.max(1, (r.bar / max) * 100) : 0
      return `<tr>
      <th scope="row">${escapeHtml(r.label)}${r.path ? ` <span class="pu-muted pu-time an-path">${escapeHtml(r.path)}</span>` : ''}</th>
      <td class="an-bar-cell" aria-hidden="true">${width ? `<span class="an-bar${r.rest ? ' an-bar-rest' : ''}" style="width:${width.toFixed(2)}%"></span>` : ''}</td>
      ${r.values.map((v) => `<td class="pu-num">${n(v)}</td>`).join('')}
    </tr>`
    })
    .join('\n')
  return `<table class="an-bars an-bars-${columns.length}">
    <thead><tr><th scope="col">${first}</th><td aria-hidden="true"></td>${columns.map((c) => `<th scope="col" class="pu-num">${c}</th>`).join('')}</tr></thead>
    <tbody>${body}</tbody>
  </table>`
}

const trafficRows = (rows: TrafficBar[]): BarRow[] =>
  rows.map((r) => ({ label: r.label, ...(r.path ? { path: r.path } : {}), bar: r.count, values: [r.count], rest: r.key === OTHER || r.key === UNKNOWN }))

// ---------------------------------------------------------------------------
// Line chart
// ---------------------------------------------------------------------------

interface Line {
  /** What one point is, after its number: "visits". */
  unit: string
  /** The legend's name, when the chart has two lines. */
  name: string
  values: Array<number | null>
  /** The day each point belongs to, when it is not the column's own. */
  days?: string[]
  context?: boolean
  /** The points that may be too low: said beside the number, never by colour alone. */
  partial?: boolean[]
}

/** A round number at or above the largest value, whose half is a whole number too. */
function axisTop(max: number): number {
  if (max <= 4) return 4
  const power = 10 ** Math.floor(Math.log10(max))
  for (const step of power === 1 ? [1, 2, 4, 10] : [1, 2, 4, 5, 10]) if (max <= step * power) return step * power
  return 10 * power
}

function lineChart(label: string, days: string[], lines: Line[]): string {
  const count = days.length
  const top = axisTop(Math.max(0, ...lines.flatMap((l) => l.values.map((v) => v ?? 0))))
  const y = (v: number) => (v / top) * 100
  const x = (i: number) => i + 0.5
  const main = lines.find((l) => !l.context)!

  // One polyline per unbroken run of known days; a day that is not known breaks the line.
  const path = (line: Line): string => {
    const runs: string[][] = [[]]
    line.values.forEach((v, i) => {
      if (v === null) runs.push([])
      else runs[runs.length - 1]!.push(`${x(i)},${(100 - y(v)).toFixed(2)}`)
    })
    return runs
      .filter((run) => run.length > 1)
      .map((run) => `<polyline class="an-line${line.context ? ' an-line-context' : ''}" points="${run.join(' ')}" vector-effect="non-scaling-stroke"/>`)
      .join('')
  }
  const last = main.values.reduce<number>((at, v, i) => (v === null ? at : i), -1)
  const dot = last >= 0 ? `<i class="an-dot" style="left:${((x(last) / count) * 100).toFixed(2)}%;bottom:${y(main.values[last]!).toFixed(2)}%"></i>` : ''

  const cols = days
    .map((day, i) => {
      const value = main.values[i] ?? null
      const readout = lines
        .map((l) => {
          const v = l.values[i] ?? null
          const when = l.days ? ` on ${date(l.days[i]!)}` : ''
          return `<span><i class="an-key${l.context ? ' an-key-context' : ''}"></i><strong>${v === null ? 'Not counted' : n(v)}</strong>${v === null ? '' : ` ${l.unit}${when}${l.partial?.[i] ? ', incomplete' : ''}`}</span>`
        })
        .join('')
      return `<li class="${i < count / 2 ? 'an-col-left' : 'an-col-right'}"${value === null ? '' : ` style="--y:${y(value).toFixed(2)}%"`}><span class="an-tip"><b>${date(day)}</b>${readout}</span></li>`
    })
    .join('')

  const legend = lines.length > 1 ? `<ul class="an-legend">${lines.map((l) => `<li><i class="an-key${l.context ? ' an-key-context' : ''}"></i>${escapeHtml(l.name)}</li>`).join('')}</ul>` : ''
  const ticks = [top, top / 2, 0]
  const middle = days[Math.floor((count - 1) / 2)]!
  const rows = days
    .map((day, i) => `<tr><th scope="row">${date(day)}</th>${lines.map((l) => `<td class="pu-num">${(l.values[i] ?? null) === null ? 'Not counted' : n(l.values[i]!) + (l.partial?.[i] ? ' <span class="pu-muted">incomplete</span>' : '')}</td>`).join('')}</tr>`)
    .join('')

  return `<figure class="an-chart">
  ${legend}
  <div class="an-plot" role="img" aria-label="${escapeHtml(label)}. The numbers are in the table below.">
    ${ticks.map((t) => `<span class="an-tick" style="bottom:${y(t)}%">${n(t)}</span>`).join('')}
    <div class="an-area">
      ${ticks.map((t) => `<i class="an-rule" style="bottom:${y(t)}%"></i>`).join('')}
      <svg viewBox="0 0 ${count} 100" preserveAspectRatio="none" aria-hidden="true">${lines.filter((l) => l.context).map(path).join('')}${path(main)}</svg>
      ${dot}
      <ol class="an-cols" aria-hidden="true">${cols}</ol>
    </div>
  </div>
  <div class="an-axis" aria-hidden="true"><span>${date(days[0]!, false)}</span><span>${date(middle, false)}</span><span>${date(days[count - 1]!, false)}</span></div>
  <details class="an-data">
    <summary>Show the numbers</summary>
    <div class="pu-docs-table-wrap" style="margin:0"><table class="pu-dash-table">
      <thead><tr><th scope="col" style="text-align:left">Day</th>${lines.map((l) => `<th scope="col" class="pu-num">${escapeHtml(l.name)}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
  </details>
</figure>`
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

/** "12% more than in the 30 days before", in words: the direction is never colour alone. */
function change(visits: number, before: number | null, days: number): string {
  if (before === null) return ''
  const span = `the ${days} days before`
  if (before === 0) return visits === 0 ? `None in ${span} either` : `None in ${span}`
  const percent = Math.round(((visits - before) / before) * 100)
  if (percent === 0) return `The same as in ${span}`
  return `${Math.abs(percent).toLocaleString('en-US')}% ${percent > 0 ? 'more' : 'fewer'} than in ${span}`
}

function devices(parts: TrafficBar[]): string {
  const total = parts.reduce((sum, p) => sum + p.count, 0)
  const share = (p: TrafficBar) => Math.round((p.count / total) * 100)
  return `<div class="an-split" aria-hidden="true">${parts.map((p) => `<span class="an-part an-part-${p.key}" style="flex-grow:${p.count}"></span>`).join('')}</div>
  <ul class="an-split-list">${parts.map((p) => `<li><i class="an-swatch an-part-${p.key}"></i><span>${p.label}</span><strong>${n(p.count)}</strong><span class="pu-muted">${share(p)}%</span></li>`).join('')}</ul>`
}

export function analyticsPage(d: AnalyticsPageData): string {
  const { report, traffic } = d
  const t = report.totals
  const days = report.period.days
  const periods = INSIGHT_PERIODS.map(
    (p) => `<a href="/dashboard/analytics?days=${p}"${p === days ? ' aria-current="page"' : ''}>${p} days</a>`,
  ).join('')

  const partial = traffic?.visitorsPartial ?? []
  const missing = traffic?.visitorsMissing ?? []
  const left = missing.length === 1 ? `${date(missing[0]!)} is not counted` : `${missing.length} days are not counted`
  const incomplete = partial.length === 1 ? `${date(partial[0]!)} is incomplete` : `${partial.length} days are incomplete`
  // One reason on the card, the weightier one; both are spelled out under the chart.
  const visitorsNote = !traffic
    ? ''
    : traffic.visitors === null
      ? 'Not counted yet in these days'
      : [traffic.visitorsSince ? `Counted since ${date(traffic.visitorsSince)}` : 'Each day&rsquo;s visitors, added up', ...(missing.length ? [`Incomplete total: ${left}`] : partial.length ? [incomplete] : [])].join('. ')
  const visitsNote = !traffic || !report.hasVisits ? '' : traffic.visitsSince ? `Counted since ${date(traffic.visitsSince)}` : change(traffic.visits, traffic.before, days)
  const notCounted = 'Earlier days are not counted, which is not the same as none.'
  type Kpi = { orb: string; icon: Parameters<typeof appIcon>[0]; label: string; value: string; also?: string }
  const kpis: Kpi[] = [
    { orb: 'views', icon: 'analytics', label: 'Visits', value: n(t.visits), also: visitsNote },
    { orb: 'cancelled', icon: 'views', label: 'Unique visitors', value: n(traffic ? traffic.visitors : null), also: visitorsNote },
    { orb: 'conversion', icon: 'person', label: 'Sign-ups', value: n(t.signups) },
    { orb: 'rescheduled', icon: 'availability', label: 'Trials', value: n(t.trials) },
    { orb: 'booked', icon: 'tick', label: 'Paying', value: n(t.paying) },
  ]
  const totals = kpis
    .map((k) => `<li class="pu-ins-kpi"><span class="db-orb db-orb-${k.orb}">${appIcon(k.icon, 20)}</span><span class="pu-ins-kpi-value">${k.value}</span><span class="pu-ins-kpi-label">${k.label}</span>${k.also ? `<span class="db-ins-also">${k.also}</span>` : ''}</li>`)
    .join('')

  const empty = report.byPage.length === 0 && report.bySource.length === 0 && (!traffic || (traffic.visits === 0 && !traffic.pages?.length))
  const charts = report.hasVisits && traffic
  const sections: string[] = []

  if (empty) {
    sections.push(`<section class="pu-card an-card"><p class="pu-muted" style="margin:0">${report.hasVisits ? 'No visits or sign-ups' : 'No sign-ups'} in the last ${days} days.</p></section>`)
  } else {
    if (charts) {
      const dayList = traffic.days.map((day) => day.day)
      const compared = traffic.before !== null
      const visitLines: Line[] = [
        ...(compared ? [{ unit: 'visits', name: `The ${days} days before`, values: traffic.days.map((day) => day.before), days: traffic.days.map((_, i) => beforeDay(dayList[0]!, i - days)), context: true }] : []),
        { unit: 'visits', name: compared ? `Last ${days} days` : 'Visits', values: traffic.days.map((day) => day.visits) },
      ]
      const visitorChart =
        traffic.visitors === null
          ? '<p class="pu-muted an-none">Unique visitors weren&rsquo;t counted yet in these days. They show here from the first day they are.</p>'
          : lineChart(`Unique visitors per day, last ${days} days`, dayList, [{ unit: 'visitors', name: 'Unique visitors', values: traffic.days.map((day) => day.visitors), partial: traffic.days.map((day) => day.partial) }]) +
            (traffic.visitorsSince ? `<p class="pu-muted an-foot">Unique visitors are counted since ${date(traffic.visitorsSince)}. ${notCounted}</p>` : '') +
            (partial.length
              ? `<p class="pu-muted an-foot">${incomplete}${partial.length === 1 ? '' : ', marked in the numbers below'}: unique visitors could not be counted for the whole day, so the real number may be higher.</p>`
              : '') +
            (missing.length
              ? `<p class="pu-muted an-foot">${left}: no page view on ${missing.length === 1 ? 'that day' : 'them'} could be matched to a visitor. The total leaves ${missing.length === 1 ? 'it' : 'them'} out, so it is incomplete.</p>`
              : '')
      sections.push(`<div class="an-pair">
${card(
  'an-visits',
  'Visits per day',
  lineChart(`Visits per day, last ${days} days${compared ? `, against the ${days} days before` : ''}`, dayList, visitLines) +
    (traffic.visitsSince ? `<p class="pu-muted an-foot">Visits are counted since ${date(traffic.visitsSince)}. ${notCounted}</p>` : '') +
    (compared ? '' : `<p class="pu-muted an-foot">No comparison with the ${days} days before: visits weren&rsquo;t counted for all of them${days === 90 ? ', and they are kept for 3 months' : ''}.</p>`),
)}
${card('an-visitors', 'Unique visitors per day', visitorChart)}
</div>`)
    }

    const channelBars = report.hasVisits
      ? bars('Channel', ['Visits', 'Sign-ups'], report.byChannel.map((r) => ({ label: r.label, bar: r.visits, values: [r.visits, r.signups] })))
      : ''
    sections.push(
      card(
        'an-channels',
        'Channels',
        `${channelBars}
  <h3 class="an-sub">Sources</h3>
  ${table('Source', report.bySource)}`,
      ),
    )

    const top = Math.max(t.visits ?? 0, t.signups, 1)
    const step = (label: string, value: number | null): string => `<tr>
      <th scope="row">${label}</th>
      <td class="an-bar-cell" aria-hidden="true">${value ? `<span class="an-bar" style="width:${Math.max(1, (value / top) * 100).toFixed(2)}%"></span>` : ''}</td>
      <td class="pu-num">${n(value)}</td>
    </tr>`
    sections.push(
      card(
        'an-steps',
        'Steps',
        `<table class="an-bars an-bars-1">
    <thead><tr><th scope="col">Step</th><td aria-hidden="true"></td><th scope="col" class="pu-num">Count</th></tr></thead>
    <tbody>${step('Visits', t.visits)}${step('Sign-ups', t.signups)}${step('Trials', t.trials)}${step('Paying', t.paying)}</tbody>
  </table>
  <p class="pu-muted an-foot">Each step is a count for these ${days} days, not the same people followed from one step to the next. A sign-up can belong to a visit from before them.</p>`,
      ),
    )

    const firstPages = report.hasVisits
      ? bars(
          'First page',
          ['Visits', 'Sign-ups'],
          topRows(report.byPage).map((r) => ({ label: r.label, ...(r.path && r.path !== r.label ? { path: r.path } : {}), bar: r.visits, values: [r.visits, r.signups], rest: r.key === OTHER || r.key === UNKNOWN })),
        ) + `<details class="an-data"><summary>All first pages, with trials and paying</summary>${table('First page', report.byPage)}</details>`
      : table('First page', report.byPage)
    const viewed = !charts
      ? ''
      : card(
          'an-viewed',
          'Most viewed pages',
          traffic.pages === null
            ? '<p class="pu-muted an-none">Page views weren&rsquo;t counted yet in these days.</p>'
            : (traffic.pages.length ? bars('Page', ['Page views'], trafficRows(traffic.pages)) : '<p class="pu-muted an-none">No page views in these days.</p>') +
                (traffic.viewsSince ? `<p class="pu-muted an-foot">Page views are counted since ${date(traffic.viewsSince)}.</p>` : ''),
        )
    sections.push(`<div class="an-pair">
${card('an-pages', 'First pages and the sign-ups they bring', firstPages)}
${viewed}
</div>`)

    if (charts && traffic.visits > 0) {
      sections.push(`<div class="an-pair">
${card('an-countries', 'Countries', bars('Country', ['Visits'], trafficRows(traffic.countries)))}
${card('an-devices', 'Phone or computer', devices(traffic.devices) + '<p class="pu-muted an-foot">Share of visits. Tablets count as phones.</p>')}
</div>`)
    }
  }

  const notice = !report.hasVisits
    ? '<p class="pu-notice" role="status">Visits can&rsquo;t be loaded right now. Sign-ups, trials and paying are shown.</p>'
    : !traffic
      ? '<p class="pu-notice" role="status">The charts can&rsquo;t be loaded right now. The tables are shown.</p>'
      : ''

  return (
    dashboardShell.top(d, 'Analytics', 'analytics') +
    `<section class="db-insights an-page" aria-label="Analytics">
  <div class="db-head">
    <h1 style="margin:0">Analytics</h1>
    <div class="db-ins-filters"><nav class="db-seg" aria-label="Period">${periods}</nav></div>
  </div>
  <p class="pu-muted">Which page and which source bring visits, sign-ups, trials and paying customers. Totals only.</p>
  ${notice}
  <ul class="db-ins-rows an-totals">${totals}</ul>
  ${sections.join('\n')}
  <ul class="pu-muted an-notes">
    <li>A visit is one arrival on a public page from outside. The first page is where it started; the source is the site it came from, or the campaign tag in the link.</li>
    <li>Unique visitors are counted per day. The same person counts once on a day and again on another day, so a period shows its days added up. No cookie is used: a visitor is told apart by a code made from the IP address, the browser and a random value that is deleted when the day is over. The IP address is not stored in these counts.</li>
    <li>A page view is one public page opened by someone who isn&rsquo;t signed in. Crawlers and pages a browser loads ahead are left out, as for visits.</li>
    <li>Channels. Search: a search engine&rsquo;s address, as the referring site or as the tag in the link (google.com). AI assistants: ChatGPT, Claude, Perplexity and the like, by their address or their name. Tagged links: a campaign tag that is a word and not an address, such as newsletter or google, unless it names an AI assistant. Direct: no referring site and no tag. Other sites: everything else, including a tag that is another site&rsquo;s address.</li>
    <li>Trials and Paying belong to the sign-ups of this period: a trial is a sign-up that started a plan, paying is one whose plan is active now.</li>
    <li>Unknown: a sign-up that came without a first page or source, or a visit from before countries and devices were counted.</li>
    <li>Days are UTC days, and today is still running. Sign-ups from before this page went live aren&rsquo;t included.</li>
  </ul>
</section>` +
    dashboardShell.bottom(d.brandName)
  )
}

/** The day `offset` days from `day`, both `YYYY-MM-DD`. */
function beforeDay(day: string, offset: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10)
}
