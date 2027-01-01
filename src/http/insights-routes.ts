/**
 * pt26: the Insights page at /dashboard/insights. Mounted from
 * dashboard-routes.ts with one call, like polls and holidays.
 *
 * Who sees what is the overview's rule: a host's own event types and those
 * of their teams; only an admin may widen that to the whole instance. An
 * event type in the address that is outside that set is no choice at all.
 */

import type { Context, MiddlewareHandler } from 'hono'
import type { EnginePorts } from '../ports.js'
import type { App, Vars } from './dashboard-routes.js'
import { periodFrom, periodStart, type InsightsPeriod } from '../core/domain/insights.js'
import { buildInsightsPage, previousPeriod, previousViewsKept } from '../core/domain/insights-page.js'
import { isValidTimeZone } from '../core/time/zone.js'
import type { EventType } from '../core/domain/types.js'
import { insightsPage, type ViewsState } from './pages/insights-page.js'

type Env = Record<string, unknown>
type Ctx = Context<{ Bindings: Env; Variables: Vars }>

export interface InsightsPageDeps {
  ports: EnginePorts
  requireSession: MiddlewareHandler<{ Bindings: Env; Variables: Vars }>
}

/** D1 binds at most 100 values to a statement; an instance can have more event types than that. */
const IDS_PER_QUERY = 40

async function inChunks<T>(ids: string[], read: (ids: string[]) => Promise<T[]>): Promise<T[]> {
  const chunks: string[][] = []
  for (let i = 0; i < ids.length; i += IDS_PER_QUERY) chunks.push(ids.slice(i, i + IDS_PER_QUERY))
  return (await Promise.all(chunks.map(read))).flat()
}

export function mountInsightsPage(app: App, deps: InsightsPageDeps): void {
  const { ports, requireSession } = deps

  /** The signed-in host's own event types, then each of their teams', named as the overview names them. */
  async function ownEventTypes(c: Ctx): Promise<Array<{ eventType: EventType; ownerName: string }>> {
    const repos = c.get('repos')
    const user = c.get('user')
    const [own, memberships] = await Promise.all([repos.eventTypes.listForUser(user.id), repos.teams.memberships(user.id)])
    const out = own.map((eventType) => ({ eventType, ownerName: user.name || user.slug }))
    const teams = await Promise.all(
      memberships.map(async (m) => {
        const [team, eventTypes] = await Promise.all([repos.teams.byId(m.teamId), repos.eventTypes.listForTeam(m.teamId)])
        return team ? eventTypes.map((eventType) => ({ eventType, ownerName: team.name })) : []
      }),
    )
    return [...out, ...teams.flat()]
  }

  app.get('/dashboard/insights', requireSession, async (c) => {
    const repos = c.get('repos')
    const user = c.get('user')
    const now = ports.clock.now()
    const period = periodFrom(c.req.query('days'), now)
    const scope: 'mine' | 'instance' = user.role === 'admin' && c.req.query('scope') === 'instance' ? 'instance' : 'mine'
    const eventTypes =
      scope === 'instance'
        ? (await repos.eventTypes.listActiveWithOwners()).map((item) => ({ eventType: item.eventType, ownerName: item.owner.name }))
        : await ownEventTypes(c)
    const picked = eventTypes.find((e) => e.eventType.id === c.req.query('event'))
    const shown = picked ? [picked] : eventTypes
    const ids = shown.map((e) => e.eventType.id)

    const before = previousPeriod(period)
    const range = (p: InsightsPeriod) => ({ start: periodStart(p), end: p.until })
    const canRead = ids.length > 0 && Boolean(ports.insights?.canRead)
    const views = (p: InsightsPeriod) => (canRead ? ports.insights!.query(ids, p).catch(() => null) : Promise.resolve(null))
    const [bookings, outcomes, outcomesBefore, viewsNow, viewsBefore] = await Promise.all([
      inChunks(ids, (part) => repos.bookings.statsForEventTypes(part, range(period))),
      inChunks(ids, (part) => repos.bookings.outcomesForEventTypes(part, range(period))),
      inChunks(ids, (part) => repos.bookings.outcomesForEventTypes(part, range(before))),
      views(period),
      // Views from the period before a 90-day one are no longer kept: not asked for, never shown as a rise.
      previousViewsKept(period) ? views(before) : Promise.resolve(null),
    ])

    const viewsState: ViewsState = viewsNow
      ? 'ok'
      : !ports.insights?.enabled
        ? 'off'
        : !ports.insights.canRead
          ? 'no_token'
          : 'failed'

    return c.html(
      insightsPage({
        brandName: ports.config.brandName,
        user,
        csrf: c.get('csrf'),
        emailDelivery: ports.config.emailDelivery,
        ...(ports.config.emailProblem ? { emailProblem: ports.config.emailProblem } : {}),
        report: buildInsightsPage({
          period,
          timeZone: isValidTimeZone(user.tz) ? user.tz : 'UTC',
          eventTypes: shown,
          bookings,
          outcomes,
          views: viewsNow,
          before: { outcomes: outcomesBefore, views: viewsBefore },
        }),
        eventTypes,
        eventId: picked?.eventType.id ?? null,
        scope,
        views: viewsState,
      }),
    )
  })
}
