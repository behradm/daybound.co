/**
 * The composition root (ADR-0003 §1).
 *
 * `createEngine(ports)` is the ONLY way the engine is constructed. Nothing
 * inside reaches for a global binding, which is precisely what lets the cloud
 * control-plane supply tenant-scoped repositories without the engine knowing
 * tenants exist.
 */

import type { EnginePorts, Repositories, RequestScope } from './ports.js'
import { buildRouter } from './http/router.js'
import { bookingFootprint, computeSlots, explainDay, type DayExplanation, type HostAvailabilityInput } from './core/slots/engine.js'
import type { CalendarConnection, EventType, Interval, Schedule, Slot, User } from './core/domain/types.js'
import { combineBusy, partitionConnections } from './core/domain/booking-service.js'
import { hostSettings } from './core/domain/hosts.js'
import { localDateString, localTimeToInstant } from './core/time/zone.js'
import { needsReconnect } from './adapters/oauth.js'
import { closedHolidayDates, DEFAULT_HOLIDAY_SETTINGS, type HolidaySettings } from './core/holidays/holidays.js'

export interface Engine {
  fetch(request: Request, env: unknown, ctx: ExecutionContext): Promise<Response>
  /** Direct domain access for embedders and for the cloud control-plane. */
  slots: SlotService
}

export interface SlotService {
  forEventType(input: {
    eventType: EventType
    hostUsers: User[]
    range: Interval
    scope?: RequestScope
  }): Promise<Slot[]>
}

export interface EngineDeps {
  ports: EnginePorts
}

export function createEngine(ports: EnginePorts): Engine {
  const slots = createSlotService(ports)
  const app = buildRouter(ports, slots)

  return {
    fetch: async (request, env, ctx) => app.fetch(request, env as never, ctx),
    slots,
  }
}

/**
 * The schedule a host's slots are drawn from for one event type — shared by
 * BOTH the listing path (`createSlotService.forEventType` below) and the
 * commit-time re-check (`adapters/coordinator.ts`'s `buildHostInputs`). The
 * two used to disagree: a fix applied only here once left the commit path
 * still validating against the host's default schedule regardless of what
 * was assigned, so a guest booking a real, currently-listed slot on an
 * assigned schedule could 409, while a slot the assigned schedule never
 * offered could still commit. One function, one behavior, both call sites.
 *
 * `scheduleId` is only ever written for a personal event type
 * (dashboard-routes.ts/rest.ts refuse it on a team-owned one), so this needs
 * no `schedulingType` branch — for a team event it's always null and every
 * host falls through to their own default, unchanged. Scoped by `userId`
 * (not just the id) so an assigned schedule can never resolve to a
 * different host's row.
 */
export async function resolveSchedule(
  repos: Repositories,
  userId: string,
  scheduleId: string | null,
  /** The clock, for which years of public holidays to attach. */
  now: number,
): Promise<Schedule | null> {
  const [schedule, holidaySettings] = await Promise.all([
    (async () => {
      if (!scheduleId) return repos.availability.forUser(userId)
      const assigned = await repos.availability.byId(userId, scheduleId)
      return assigned ?? repos.availability.forUser(userId)
    })(),
    // A failed read of the holiday settings must not take the booking page
    // down with it: 'failed' makes the step below skip holidays.
    repos.holidays.forUser(userId).then(
      (v): HolidaySettings | null | 'failed' => v,
      (err: unknown) => failed(err),
    ),
  ])
  if (!schedule) return null
  if (holidaySettings === 'failed') return schedule
  try {
    return withHolidays(schedule, holidaySettings ?? DEFAULT_HOLIDAY_SETTINGS, now)
  } catch (err) {
    // Fail open: normal working hours, holidays not closed, and a log line.
    failed(err)
    return schedule
  }
}

function failed(err: unknown): 'failed' {
  console.error('[daybound] public holidays skipped, booking times shown without them:', err instanceof Error ? err.message : String(err))
  return 'failed'
}

/**
 * Attach the host's public holidays (pt13) to the schedule the slot engine
 * reads. Here, and only here, because both the listing and the commit-time
 * re-check resolve availability through `resolveSchedule` — a holiday can
 * never be hidden from the page yet still bookable through the API, or the
 * other way round. Covers the furthest a booking horizon can reach
 * (`maxHorizonDays` is capped at 730) plus a margin on each side.
 */
export function withHolidays(schedule: Schedule, settings: HolidaySettings, now: number): Schedule {
  const from = localDateString(now - 2 * DAY, schedule.timezone)
  const to = localDateString(now + HOLIDAY_REACH_DAYS * DAY, schedule.timezone)
  const holidays = closedHolidayDates(settings, schedule.timezone, from, to)
  return holidays.length === 0 ? schedule : { ...schedule, holidays }
}

const DAY = 86_400_000
const HOLIDAY_REACH_DAYS = 735

/**
 * Assembling a host's availability picture.
 *
 * Note where each input comes from, because it is the ADR-0006 §1 rule in
 * code: own bookings and holds are read from D1 (strongly consistent, and the
 * writes users notice immediately), external calendars from KV-cached freeBusy
 * (advisory, re-checked before commit).
 */
export function createSlotService(ports: EnginePorts): SlotService {
  return {
    async forEventType({ eventType, hostUsers, range, scope }) {
      const repos = ports.repositories(scope ?? { consistency: 'unconstrained' })
      const hostIds = hostUsers.map((u) => u.id)
      if (hostIds.length === 0) return []

      // computeSlots grids each availability window at its OWN unclipped
      // boundary and only filters candidate STARTS to `range` afterward (see
      // core/slots/engine.ts) — so a candidate's buffered footprint (its
      // start minus bufferBefore, its end plus bufferAfter) can legitimately
      // land outside `range` while the start itself stays inside it. Busy
      // data queried only for `range` would then miss real conflicts sitting
      // just outside it, and a listing could advertise a start that
      // deterministically 409s at commit. The exact bound: every candidate
      // start is itself within `range` (computeSlots filters on that), so its
      // footprint can extend earlier by at most bufferBefore, and later by at
      // most the event's own duration plus bufferAfter — `bookingFootprint`
      // applied to `range.start` and `range.end` pushed out by the duration.
      const busyRange = bookingFootprint(
        range.start,
        range.end + eventType.durationMinutes * 60_000,
        eventType,
      )

      const [busyByHost, holdsByHost, settings] = await Promise.all([
        repos.slotLocks.busyBuckets(hostIds, busyRange),
        repos.slotLocks.activeHolds(hostIds, busyRange, ports.clock.now()),
        hostSettings(repos, eventType),
      ])

      // Per-host reads run concurrently rather than in an await loop: with N
      // hosts the sequential version costs N x (availability + connections)
      // round trips, and round-trip count is what the latency budget is spent
      // on (ADR-0007, and the measurement in EventTypeRepository).
      const built = await Promise.all(
        hostUsers.map((user) =>
          assembleHostInput(ports, repos, {
            eventType, user, range, busyRange, settings,
            bookings: busyByHost.get(user.id) ?? [],
            holds: holdsByHost.get(user.id) ?? [],
          }),
        ),
      )
      const hosts = built.flatMap((b) => (b ? [b.input] : []))

      return computeSlots({ eventType, hosts, range, now: ports.clock.now() })
    },
  }
}

/** The external part of a host's busy time, one entry per calendar read. */
export interface CalendarBusy {
  connection: CalendarConnection
  busy: Interval[]
  /** Set when the calendar could not be read this time. */
  unreachable?: true
}

/**
 * One host's slot-engine input for one event type — the ONLY place it is
 * built, for the booking page, the API, the MCP tools, polls, and the
 * "why isn't this time offered?" view alike. Returns the busy time split by
 * where it came from as well, so the explanation can name the cause without a
 * second, drift-prone assembly.
 */
async function assembleHostInput(
  ports: EnginePorts,
  repos: Repositories,
  a: {
    eventType: EventType
    user: User
    range: Interval
    busyRange: Interval
    settings: Awaited<ReturnType<typeof hostSettings>>
    /** Daybound's own booked 5-minute buckets (slot_locks), buffers included. */
    bookings: number[]
    /** Buckets other guests are holding while they fill in the form. */
    holds: number[]
  },
): Promise<{ input: HostAvailabilityInput; calendars: CalendarBusy[]; bookings: Interval[]; holds: Interval[] } | null> {
  const { eventType, user } = a
  // A team host's per-event schedule (event_type_hosts) wins over
  // the event type's own scheduleId, which is only ever set for a
  // personal event type anyway; both fall through to the default.
  const own = a.settings.get(user.id)
  const [availability, calendars] = await Promise.all([
    resolveSchedule(repos, user.id, own?.scheduleId ?? eventType.scheduleId, ports.clock.now()),
    externalBusyByCalendar(ports, repos, user.id, a.busyRange),
  ])
  if (!availability) return null
  const perDay = await perDayCounts(repos, user, a.range, eventType, availability.timezone)
  return {
    input: {
      hostUserId: user.id,
      required: own?.required ?? true,
      availability,
      busy: combineBusy(a.bookings, a.holds, calendars.flatMap((c) => c.busy)),
      bookingsPerLocalDate: perDay,
    },
    calendars,
    bookings: combineBusy(a.bookings, [], []),
    holds: combineBusy([], a.holds, []),
  }
}

/** Everything the explanation view needs for one host on one host-local date. */
export interface HostDayExplanation {
  explanation: DayExplanation
  calendars: CalendarBusy[]
  bookings: Interval[]
  holds: Interval[]
  timezone: string
}

/**
 * "Why isn't this time offered?" (pt13) for the signed-in host on one date of
 * one event type they host. Reads exactly what the booking page reads (same
 * assembly, same busy range rule, same cache) and explains with the engine's
 * own per-candidate checks (`explainDay`).
 */
export async function explainHostDay(
  ports: EnginePorts,
  input: { eventType: EventType; user: User; date: string; scope?: RequestScope },
): Promise<HostDayExplanation | null> {
  const repos = ports.repositories(input.scope ?? { consistency: 'unconstrained' })
  const { eventType, user } = input
  const settings = await hostSettings(repos, eventType)
  // The day is in the HOST's zone: resolve the schedule first for it.
  const schedule = await resolveSchedule(repos, user.id, settings.get(user.id)?.scheduleId ?? eventType.scheduleId, ports.clock.now())
  if (!schedule) return null
  const range = dayRange(input.date, schedule.timezone)
  const busyRange = bookingFootprint(range.start, range.end + eventType.durationMinutes * 60_000, eventType)
  const [busyByHost, holdsByHost] = await Promise.all([
    repos.slotLocks.busyBuckets([user.id], busyRange),
    repos.slotLocks.activeHolds([user.id], busyRange, ports.clock.now()),
  ])
  const built = await assembleHostInput(ports, repos, {
    eventType, user, range, busyRange, settings,
    bookings: busyByHost.get(user.id) ?? [],
    holds: holdsByHost.get(user.id) ?? [],
  })
  if (!built) return null
  return {
    explanation: explainDay({ eventType, host: built.input, date: input.date, now: ports.clock.now() }),
    calendars: built.calendars,
    bookings: built.bookings,
    holds: built.holds,
    timezone: built.input.availability.timezone,
  }
}

/**
 * External calendar busy time, via the freeBusy cache.
 *
 * A cache miss or provider failure yields an EMPTY busy set, which means the
 * host may be offered a slot they are actually busy for. That is the correct
 * trade for a listing: the mandatory pre-commit re-check (ADR-0002 §2) catches
 * it, so the failure mode is a rare 409 rather than a booking page that breaks
 * whenever Google has a bad minute.
 */
async function externalBusyByCalendar(
  ports: EnginePorts,
  repos: ReturnType<EnginePorts['repositories']>,
  userId: string,
  range: Interval,
): Promise<CalendarBusy[]> {
  const connections = await repos.connections.listForUser(userId)
  const { read } = partitionConnections(connections)
  if (read.length === 0) return []

  const out: CalendarBusy[] = []
  for (const conn of read) {
    const key = `fb:${conn.id}:${range.start}:${range.end}`
    const cached = await ports.cache.get<Interval[]>(key)
    if (cached) {
      out.push({ connection: conn, busy: cached })
      continue
    }
    try {
      const provider = ports.calendars.get(conn.provider)
      const busy = await provider.getBusy(conn, range)
      // 60 s TTL — the spec's number, and also KV's own minimum.
      await ports.cache.put(key, busy, 60)
      out.push({ connection: conn, busy })
    } catch (err) {
      // Degrade to "no known busy time" rather than failing the page — but a
      // REVOKED grant must be recorded, or conflict checking silently switches
      // off and bookings land on top of real meetings with the connections
      // page still showing a green badge.
      if (needsReconnect(err)) {
        await repos.connections.updateSyncStatus(conn.id, 'needs_reconnect').catch(() => {})
      }
      out.push({ connection: conn, busy: [], unreachable: true })
    }
  }
  return out
}

/** Per-day booking counts, only when the event type actually caps them. */
async function perDayCounts(
  repos: ReturnType<EnginePorts['repositories']>,
  user: User,
  range: Interval,
  eventType: EventType,
  availabilityTz: string,
): Promise<Map<string, number> | undefined> {
  if (eventType.maxPerDay == null) return undefined
  const counts = new Map<string, number>()
  const bookings = await repos.bookings.listForHost(user.id, range)
  for (const b of bookings) {
    // Recomputed from `startUtc` in THIS host's own availability timezone —
    // never `b.localDate`. That column is stamped once, in the PRIMARY
    // host's timezone (booking-service.ts), so for a collective booking's
    // non-primary hosts it can name the wrong calendar day near a timezone
    // boundary and undercount their cap.
    const date = localDateString(b.startUtc, availabilityTz)
    counts.set(date, (counts.get(date) ?? 0) + 1)
  }
  return counts
}

/**
 * Which days in a month have any bookable slot.
 *
 * Computed from the same pipeline as the slot list so the calendar can never
 * show a day as available that then turns out to have nothing.
 */
export function daysWithSlots(slots: Slot[], timezone: string): Map<string, boolean> {
  const map = new Map<string, boolean>()
  for (const s of slots) map.set(localDateString(s.start, timezone), true)
  return map
}

/** The UTC range covering a host-local month. */
export function monthRange(month: string, timezone: string): Interval {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const first = `${y}-${String(m).padStart(2, '0')}-01`
  const nextMonth = new Date(Date.UTC(y, m, 1))
  const next = `${nextMonth.getUTCFullYear()}-${String(nextMonth.getUTCMonth() + 1).padStart(2, '0')}-01`
  return {
    start: localTimeToInstant(first, 0, timezone),
    end: localTimeToInstant(next, 0, timezone),
  }
}

/** The UTC range covering one host-local day — NOT start + 24h (DST). */
export function dayRange(date: string, timezone: string): Interval {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const next = new Date(Date.UTC(y, m - 1, d + 1))
  const nextDate = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`
  return {
    start: localTimeToInstant(date, 0, timezone),
    end: localTimeToInstant(nextDate, 0, timezone),
  }
}
