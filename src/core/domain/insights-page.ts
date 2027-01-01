/**
 * The Insights page (pt26): five blocks on top of the overview's report,
 * each answering one question for a host.
 *
 *   Steps                 how many page views turn into bookings
 *   Compared with before  whether it is getting better
 *   Meetings              which event type works best
 *   Popular times         which times get booked
 *   Sources               where page views come from
 *
 * Views are counted, not visitors: no view carries an id, so one person
 * opening the page twice is two views, and no number here says who went
 * from one step to the next.
 *
 * Everything here is arithmetic on what Daybound already stores: the
 * overview's report (`buildInsightsReport`) gives views, picks and booked,
 * so the page's totals equal the overview's by construction; "kept" and
 * the start times come from the bookings' reschedule chains.
 */

import { dayOfWeek, localDateString, toWallClock } from '../time/zone.js'
import {
  buildInsightsReport,
  type BookingDayStats,
  type InsightsPeriod,
  type InsightsReport,
  type InsightsRow,
  type InsightsViews,
} from './insights.js'
import type { EventType } from './types.js'

const DAY = 86_400_000

/**
 * New bookings made in a period (reschedule replacements are not new),
 * grouped by how each one stands NOW, at the end of its reschedule chain.
 */
export interface BookingOutcome {
  eventTypeId: string
  /** The meeting's start in its latest version: a moved booking counts where it ended up. */
  startUtc: number
  /** False when the latest version is cancelled: booked, moved, then cancelled is not kept. */
  kept: boolean
  count: number
}

/** Workers Analytics Engine keeps a view for about three months. */
export const VIEW_RETENTION_DAYS = 90

/**
 * The same number of days directly before, up to the same time of day:
 * the period moved back by its own length. A half-finished today is then
 * compared with the same half of the day `days` days earlier.
 */
export function previousPeriod(p: InsightsPeriod): InsightsPeriod {
  return { days: p.days, until: p.until - p.days * DAY }
}

/** Whether views from the whole period before are still kept. At 90 days they are not. */
export function previousViewsKept(p: InsightsPeriod): boolean {
  return p.days * 2 <= VIEW_RETENTION_DAYS
}

export interface InsightsStep {
  key: 'views' | 'confirms' | 'booked'
  /** Null when views cannot be read. */
  count: number | null
  /**
   * This count divided by the count of the step before, 0..1, never above 1
   * (a ratio of recorded actions, not of people who went on): a booking made through
   * an AI assistant, the API or a poll has no page view, so a later step
   * can be the larger one. Null for the first step, and when there is
   * nothing to divide by.
   */
  share: number | null
}

export interface InsightsChange {
  /** Null when it cannot be read. */
  now: number | null
  before: number | null
  /** (now - before) / before; null when either is missing or the earlier value is 0. */
  change: number | null
  /** Why `before` is missing: the views are too old to be kept, or cannot be read. */
  missing?: 'expired' | 'unreadable'
}

export interface InsightsMeetingRow extends InsightsRow {
  kept: number
}

export type InsightsSourceKind = 'site' | 'tag' | 'direct' | 'other'

export interface InsightsSourceRow {
  kind: InsightsSourceKind
  /** The referring site or the link's tag; empty for 'direct' and 'other'. */
  name: string
  count: number
  /** Of all page views, 0..1. */
  share: number
}

export interface InsightsPageReport {
  /** The overview's report for the same event types and period. */
  base: InsightsReport
  period: InsightsPeriod
  before: InsightsPeriod
  hasViews: boolean
  kept: number
  steps: InsightsStep[]
  compare: { views: InsightsChange; booked: InsightsChange; kept: InsightsChange }
  rows: InsightsMeetingRow[]
  times: {
    timeZone: string
    /** Kept bookings by the weekday their meeting starts on, Monday first. */
    weekdays: number[]
    /** Kept bookings by the hour their meeting starts in, 0..23. */
    hours: number[]
  }
  /** Rows add up to the page views. Null when views cannot be read. */
  sources: InsightsSourceRow[] | null
  /** No page views, no picks and no bookings in the period. */
  empty: boolean
}

/** How many named sources the page lists before the rest become "Other". */
export const SOURCE_ROWS = 8

/**
 * Page views per source, adding up to `pageViews`. A view with neither a
 * referring site nor a tagged link is "Direct or unknown", and so is
 * whatever the source counts leave unexplained. Past `SOURCE_ROWS` named
 * sources, the rest are "Other".
 */
export function sourceRows(sources: InsightsViews['sources'], pageViews: number): InsightsSourceRow[] {
  const named = sources.filter((s) => s.source !== '' && s.count > 0).sort((a, b) => b.count - a.count || a.source.localeCompare(b.source))
  const shown = named.slice(0, SOURCE_ROWS)
  const cut = named.length > shown.length
  const direct = sources.filter((s) => s.source === '').reduce((n, s) => n + s.count, 0)
  const listed = shown.reduce((n, s) => n + s.count, 0)
  const rest = Math.max(0, pageViews - listed - direct)
  const rows: Array<Omit<InsightsSourceRow, 'share'>> = shown.map((s) =>
    s.source.startsWith('utm:') ? { kind: 'tag', name: s.source.slice(4), count: s.count } : { kind: 'site', name: s.source, count: s.count },
  )
  const directCount = cut ? direct : direct + rest
  if (directCount > 0) rows.push({ kind: 'direct', name: '', count: directCount })
  if (cut && rest > 0) rows.push({ kind: 'other', name: '', count: rest })
  const total = rows.reduce((n, r) => n + r.count, 0)
  return rows.map((r) => ({ ...r, share: total > 0 ? r.count / total : 0 }))
}

function change(now: number | null, before: number | null, missing?: InsightsChange['missing']): InsightsChange {
  return {
    now,
    before,
    change: now !== null && before !== null && before > 0 ? (now - before) / before : null,
    ...(missing ? { missing } : {}),
  }
}

function share(count: number, of: number): number | null {
  return of > 0 ? Math.min(1, count / of) : null
}

/** Monday first: 0 = Monday … 6 = Sunday. */
function weekdayIndex(ts: number, timeZone: string): number {
  return (dayOfWeek(localDateString(ts, timeZone)) + 6) % 7
}

export function buildInsightsPage(input: {
  period: InsightsPeriod
  /** The signed-in host's time zone: Popular times are read in it. */
  timeZone: string
  eventTypes: Array<{ eventType: EventType; ownerName: string }>
  bookings: BookingDayStats[]
  outcomes: BookingOutcome[]
  views: InsightsViews | null
  before: {
    outcomes: BookingOutcome[]
    /** Views of the period before; null when they cannot be read or are no longer kept. */
    views: InsightsViews | null
  }
}): InsightsPageReport {
  const { period, timeZone } = input
  const base = buildInsightsReport({ period, eventTypes: input.eventTypes, bookings: input.bookings, views: input.views })
  const inScope = new Set(input.eventTypes.map((e) => e.eventType.id))
  const outcomes = input.outcomes.filter((o) => inScope.has(o.eventTypeId))
  const earlier = input.before.outcomes.filter((o) => inScope.has(o.eventTypeId))

  const keptByType = new Map<string, number>()
  const weekdays = Array.from({ length: 7 }, () => 0)
  const hours = Array.from({ length: 24 }, () => 0)
  for (const o of outcomes) {
    if (!o.kept) continue
    keptByType.set(o.eventTypeId, (keptByType.get(o.eventTypeId) ?? 0) + o.count)
    // One reading of the wall clock per start: correct on either side of a clock change.
    weekdays[weekdayIndex(o.startUtc, timeZone)]! += o.count
    hours[toWallClock(o.startUtc, timeZone).hour]! += o.count
  }
  const rows: InsightsMeetingRow[] = base.rows.map((r) => ({ ...r, kept: Math.min(r.booked, keptByType.get(r.eventType.id) ?? 0) }))
  const kept = rows.reduce((n, r) => n + r.kept, 0)

  const t = base.totals
  const hasViews = base.hasViews
  const steps: InsightsStep[] = [
    { key: 'views', count: hasViews ? t.views : null, share: null },
    { key: 'confirms', count: hasViews ? t.confirms : null, share: hasViews ? share(t.confirms, t.views) : null },
    { key: 'booked', count: t.booked, share: hasViews ? share(t.booked, t.confirms) : null },
  ]

  const count = (list: BookingOutcome[], keptOnly: boolean) => list.reduce((n, o) => n + (keptOnly && !o.kept ? 0 : o.count), 0)
  const viewsBefore = input.before.views
    ? input.before.views.daily.reduce((n, v) => n + (v.kind === 'page_view' && inScope.has(v.eventTypeId) ? v.count : 0), 0)
    : null
  const viewsChange = !hasViews
    ? change(null, null, 'unreadable')
    : !previousViewsKept(period)
      ? change(t.views, null, 'expired')
      : viewsBefore === null
        ? change(t.views, null, 'unreadable')
        : change(t.views, viewsBefore)

  return {
    base,
    period,
    before: previousPeriod(period),
    hasViews,
    kept,
    steps,
    compare: {
      views: viewsChange,
      booked: change(t.booked, count(earlier, false)),
      kept: change(kept, count(earlier, true)),
    },
    rows,
    times: { timeZone, weekdays, hours },
    sources: input.views ? sourceRows(input.views.sources, t.views) : null,
    empty: t.booked === 0 && (!hasViews || (t.views === 0 && t.confirms === 0)),
  }
}
