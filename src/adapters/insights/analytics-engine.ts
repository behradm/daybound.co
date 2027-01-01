/**
 * Page and confirm views on Workers Analytics Engine.
 *
 * Writes go through the `INSIGHTS` binding (`[[analytics_engine_datasets]]`
 * in wrangler.toml) and cost nothing per request. Reads go through the
 * Analytics Engine SQL API, which needs the account id and an API token
 * with Account Analytics Read — optional, because a self-hoster may not
 * want to mint one; without it `query` returns null and the Insights page
 * shows the bookings half with a note on how to get the views.
 *
 * Column layout (one row per view):
 *   blob1 kind · blob2 eventTypeId · blob3 ownerUserId · blob4 ownerTeamId
 *   blob5 referer host · blob6 utm_source · blob7 utm_medium · blob8 utm_campaign
 *   blob9 embed ('1' | '0') · double1 1 · index1 eventTypeId
 *
 * A visit to a public page (pt25, core/domain/site-analytics.ts) is a row in
 * the same dataset with the same columns: blob1 'site_visit' · blob2 the
 * page's path · blob5 the source · the rest empty · index1 'site'. Every
 * booking query filters on `index1 IN (<event type ids>)`, so it can never
 * pick one up.
 *
 * The second version adds, on the same index: blob10 the visit's country
 * code · blob11 'phone' | 'computer' (both empty on visits from before it),
 * and a row per page view: blob1 'site_view' · blob2 the page's path ·
 * blob10, blob11 as above · double2 1 when it is the visitor's first page
 * view of the UTC day · double3 1 when a visitor code could be made for it
 * at all. Unique visitors are the sum of double2, weighted
 * like every count here: a COUNT(DISTINCT) over a code would be wrong as
 * soon as the rows are sampled, and all of these share one index.
 */

import { periodStart, type InsightEvent, type InsightKind, type InsightsViews } from '../../core/domain/insights.js'
import { OTHER, SITE_VIEW_KIND, SITE_VISIT_INDEX, SITE_VISIT_KIND, previousPeriodStart, type SiteTraffic, type SiteVisitCount } from '../../core/domain/site-analytics.js'
import type { InsightsPort } from '../../ports.js'

export interface AnalyticsEngineInsightsOptions {
  dataset?: AnalyticsEngineDataset
  datasetName: string
  accountId?: string
  apiToken?: string
  fetch?: typeof globalThis.fetch
}

const SQL_API = 'https://api.cloudflare.com/client/v4/accounts'
/** For both queries together: the dashboard home waits on the views, so a slow SQL API costs only them, never the page. */
const QUERY_TIMEOUT_MS = 3000
/** Sources read back per query; the '' source (no referring site, no tagged link) is one of them. */
const SOURCE_LIMIT = 50
/** Pages times sources. Far above what a real site produces; junk campaign tags are what could reach it. */
const SITE_VISIT_ROW_LIMIT = 5000
/** Pages, and countries times device classes: both lists are short by nature. */
const SITE_CHART_ROW_LIMIT = 1000
/** Rows are kept 3 months; nothing older can answer "were visits counted before?". */
const RETENTION_DAYS = 92

/** AE's SQL dialect has no parameters; the ids are ours (`et_…`), but quoted defensively all the same. */
function sqlString(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}

export function createAnalyticsEngineInsights(opts: AnalyticsEngineInsightsOptions): InsightsPort {
  const fetchImpl = opts.fetch ?? globalThis.fetch
  const canRead = Boolean(opts.accountId && opts.apiToken)

  async function sql<T>(query: string, signal: AbortSignal): Promise<T[] | null> {
    try {
      const res = await fetchImpl(`${SQL_API}/${encodeURIComponent(opts.accountId!)}/analytics_engine/sql`, {
        method: 'POST',
        headers: { authorization: `Bearer ${opts.apiToken}`, 'content-type': 'text/plain' },
        body: query,
        signal,
      })
      if (!res.ok) {
        console.error(`[punctual] insights query failed: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`)
        return null
      }
      const body = (await res.json()) as { data?: T[] }
      return body.data ?? []
    } catch (err) {
      console.error('[punctual] insights query failed', err)
      return null
    }
  }

  return {
    enabled: opts.dataset !== undefined,
    canRead,
    record(event: InsightEvent) {
      if (!opts.dataset) return
      try {
        opts.dataset.writeDataPoint({
          blobs: [event.kind, event.eventTypeId, event.ownerUserId ?? '', event.ownerTeamId ?? '', event.referer, event.utmSource, event.utmMedium, event.utmCampaign, event.embed ? '1' : '0'],
          doubles: [1],
          indexes: [event.eventTypeId],
        })
      } catch (err) {
        // Never let a metric take a page down.
        console.error('[punctual] insights write failed', err)
      }
    },
    async query(eventTypeIds, period) {
      if (!canRead || eventTypeIds.length === 0) return null
      const ids = eventTypeIds.map(sqlString).join(',')
      const since = `toDateTime(${Math.floor(periodStart(period) / 1000)})`
      const until = `toDateTime(${Math.floor(period.until / 1000)})`
      const table = opts.datasetName
      const signal = AbortSignal.timeout(QUERY_TIMEOUT_MS)
      const [daily, sources] = await Promise.all([
        sql<{ kind: string; event_type_id: string; day: string; n: string | number }>(
          `SELECT blob1 AS kind, blob2 AS event_type_id, toStartOfInterval(timestamp, INTERVAL '1' DAY) AS day, SUM(_sample_interval) AS n
           FROM ${table}
           WHERE timestamp >= ${since} AND timestamp < ${until} AND index1 IN (${ids})
           GROUP BY kind, event_type_id, day`,
          signal,
        ),
        sql<{ source: string; n: string | number }>(
          `SELECT if(blob6 != '', format('utm:{}', blob6), blob5) AS source, SUM(_sample_interval) AS n
           FROM ${table}
           WHERE timestamp >= ${since} AND timestamp < ${until} AND index1 IN (${ids}) AND blob1 = 'page_view'
           GROUP BY source ORDER BY n DESC LIMIT ${SOURCE_LIMIT}`,
          signal,
        ),
      ])
      if (daily === null) return null
      const views: InsightsViews = {
        daily: daily
          .filter((r) => r.kind === 'page_view' || r.kind === 'confirm_view')
          .map((r) => ({ eventTypeId: r.event_type_id, day: String(r.day).slice(0, 10), kind: r.kind as InsightKind, count: Number(r.n) })),
        sources: (sources ?? []).map((r) => ({ source: r.source, count: Number(r.n) })),
      }
      return views
    },
    recordSiteVisit(visit, detail) {
      if (!opts.dataset) return
      try {
        opts.dataset.writeDataPoint({
          blobs: [SITE_VISIT_KIND, visit.firstPage, '', '', visit.source, '', '', '', '0', detail?.country ?? '', detail?.device ?? ''],
          doubles: [1],
          indexes: [SITE_VISIT_INDEX],
        })
      } catch (err) {
        console.error('[punctual] insights write failed', err)
      }
    },
    async siteVisits(period) {
      if (!canRead) return null
      const where = `timestamp >= toDateTime(${Math.floor(periodStart(period) / 1000)}) AND timestamp < toDateTime(${Math.floor(period.until / 1000)})
           AND index1 = ${sqlString(SITE_VISIT_INDEX)} AND blob1 = ${sqlString(SITE_VISIT_KIND)}`
      const signal = AbortSignal.timeout(QUERY_TIMEOUT_MS)
      // The total is asked for separately: if the grouped rows are ever cut
      // at the limit, the remainder is reported as "other" instead of lost.
      const [rows, total] = await Promise.all([
        sql<{ page: string; source: string; n: string | number }>(
          `SELECT blob2 AS page, blob5 AS source, SUM(_sample_interval) AS n
           FROM ${opts.datasetName}
           WHERE ${where}
           GROUP BY page, source ORDER BY n DESC LIMIT ${SITE_VISIT_ROW_LIMIT}`,
          signal,
        ),
        sql<{ n: string | number }>(`SELECT SUM(_sample_interval) AS n FROM ${opts.datasetName} WHERE ${where}`, signal),
      ])
      if (rows === null || total === null) return null
      const visits: SiteVisitCount[] = rows.map((r) => ({ page: String(r.page), source: String(r.source), count: Number(r.n) }))
      const rest = Number(total[0]?.n ?? 0) - visits.reduce((n, v) => n + v.count, 0)
      if (rest > 0) visits.push({ page: OTHER, source: OTHER, count: rest })
      return visits
    },
    recordSiteView(view) {
      if (!opts.dataset) return
      try {
        opts.dataset.writeDataPoint({
          blobs: [SITE_VIEW_KIND, view.page, '', '', '', '', '', '', '0', view.country, view.device],
          doubles: [1, view.newVisitor ? 1 : 0, view.coded ? 1 : 0],
          indexes: [SITE_VISIT_INDEX],
        })
      } catch (err) {
        console.error('[punctual] insights write failed', err)
      }
    },
    async siteTraffic(period) {
      if (!canRead) return null
      const at = (ms: number) => `toDateTime(${Math.floor(ms / 1000)})`
      const before = previousPeriodStart(period)
      const site = `index1 = ${sqlString(SITE_VISIT_INDEX)}`
      const visit = `${site} AND blob1 = ${sqlString(SITE_VISIT_KIND)}`
      const view = `${site} AND blob1 = ${sqlString(SITE_VIEW_KIND)}`
      const inPeriod = `timestamp >= ${at(periodStart(period))} AND timestamp < ${at(period.until)}`
      const day = `toStartOfInterval(timestamp, INTERVAL '1' DAY) AS day`
      const table = opts.datasetName
      const signal = AbortSignal.timeout(QUERY_TIMEOUT_MS)
      type N = string | number
      const [visitsByDay, viewsByDay, viewsByPage, visitsByPlace, earlier] = await Promise.all([
        sql<{ day: string; n: N }>(
          `SELECT ${day}, SUM(_sample_interval) AS n FROM ${table}
           WHERE timestamp >= ${at(before)} AND timestamp < ${at(period.until)} AND ${visit} GROUP BY day`,
          signal,
        ),
        sql<{ day: string; views: N; visitors: N; coded: N }>(
          `SELECT ${day}, SUM(_sample_interval) AS views, SUM(_sample_interval * double2) AS visitors, SUM(_sample_interval * double3) AS coded FROM ${table}
           WHERE ${inPeriod} AND ${view} GROUP BY day`,
          signal,
        ),
        sql<{ page: string; n: N }>(
          `SELECT blob2 AS page, SUM(_sample_interval) AS n FROM ${table}
           WHERE ${inPeriod} AND ${view} GROUP BY page ORDER BY n DESC LIMIT ${SITE_CHART_ROW_LIMIT}`,
          signal,
        ),
        sql<{ country: string; device: string; n: N }>(
          `SELECT blob10 AS country, blob11 AS device, SUM(_sample_interval) AS n FROM ${table}
           WHERE ${inPeriod} AND ${visit} GROUP BY country, device ORDER BY n DESC LIMIT ${SITE_CHART_ROW_LIMIT}`,
          signal,
        ),
        sql<{ n: N }>(
          `SELECT SUM(_sample_interval) AS n FROM ${table}
           WHERE timestamp >= ${at(before - RETENTION_DAYS * 86_400_000)} AND timestamp < ${at(before)} AND ${visit}`,
          signal,
        ),
      ])
      if (visitsByDay === null || viewsByDay === null || viewsByPage === null || visitsByPlace === null || earlier === null) return null
      const traffic: SiteTraffic = {
        visitsByDay: visitsByDay.map((r) => ({ day: String(r.day).slice(0, 10), count: Number(r.n) })),
        viewsByDay: viewsByDay.map((r) => ({ day: String(r.day).slice(0, 10), views: Number(r.views), visitors: Math.round(Number(r.visitors)), coded: Math.round(Number(r.coded)) })),
        viewsByPage: viewsByPage.map((r) => ({ page: String(r.page), views: Number(r.n) })),
        visitsByPlace: visitsByPlace.map((r) => ({ country: String(r.country ?? ''), device: String(r.device ?? ''), count: Number(r.n) })),
        reachesBack: Number(earlier[0]?.n ?? 0) > 0,
      }
      return traffic
    },
  }
}
