/**
 * Booking visibility over MCP: `list_bookings` and `get_booking`.
 *
 * **Who sees what.** Exactly the bookings `/dashboard/bookings/:id` opens for
 * the same person: the ones they attend (primary host or co-host), plus every
 * booking made through an event type of a team they manage — a team admin,
 * or the instance admin for every team. A plain team member sees only the
 * team bookings they attend, as on the dashboard. Anything else is answered
 * as "not found", never "forbidden", so an id is not an oracle.
 *
 * **Times.** Every instant is given in UTC (ISO-8601) and rendered in the
 * host's own timezone, because "10:00" means nothing without its zone and the
 * model will otherwise guess.
 */

import { z } from 'zod'
import type { Booking, EventType, User } from '../../core/domain/types.js'
import type { BookingSearchView, Repositories } from '../../ports.js'
import { formatInZone, isValidTimeZone } from '../../core/time/zone.js'
import { dayRange } from '../../engine.js'
import { API_SCOPE_READ, toInstant } from '../api/rest.js'
import { defineTool, managedTeamIds, managesTeam, text, toolError, trimSlash, type Tool, type ToolDeps } from './common.js'

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
const MAX_PAGE = 100

const dateOrInstant = z.union([z.string().min(1).max(64), z.number()])

const listBookingsArgs = z
  .object({
    status: z.enum(['upcoming', 'past', 'cancelled', 'all']).default('upcoming'),
    from: dateOrInstant.optional(),
    to: dateOrInstant.optional(),
    eventTypeId: z.string().min(1).max(128).optional(),
    guest: z.string().trim().min(1).max(200).optional(),
    timezone: z.string().refine(isValidTimeZone, 'not an IANA timezone name, e.g. "Europe/Berlin"').optional(),
    limit: z.number().int().min(1).max(MAX_PAGE).default(25),
    cursor: z.string().min(1).max(300).optional(),
  })
  .strict()

const getBookingArgs = z.object({ bookingId: z.string().min(1).max(128) }).strict()

/** A day (`2026-12-21`, in `zone`) or an instant; `end` picks the day's end for an inclusive "to". */
function boundary(value: string | number, zone: string, end: boolean): number | null {
  if (typeof value === 'string' && DATE_ONLY.test(value.trim())) {
    try {
      const range = dayRange(value.trim(), zone)
      return end ? range.end : range.start
    } catch {
      return null
    }
  }
  return toInstant(value)
}

function encodeCursor(b: Booking): string {
  return btoa(JSON.stringify([b.startUtc, b.id])).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function decodeCursor(cursor: string): { startUtc: number; id: string } | null {
  try {
    const padded = cursor.replace(/-/g, '+').replace(/_/g, '/')
    const parsed: unknown = JSON.parse(atob(padded + '='.repeat((4 - (padded.length % 4)) % 4)))
    if (!Array.isArray(parsed) || parsed.length !== 2) return null
    const [startUtc, id] = parsed as [unknown, unknown]
    if (typeof startUtc !== 'number' || !Number.isFinite(startUtc) || typeof id !== 'string' || id.length > 128) return null
    return { startUtc, id }
  } catch {
    return null
  }
}

/** Cached lookups for one call: many rows share an event type or a host. */
function lookups(repos: Repositories) {
  const eventTypes = new Map<string, EventType | null>()
  const users = new Map<string, User | null>()
  return {
    async eventType(id: string): Promise<EventType | null> {
      if (!eventTypes.has(id)) eventTypes.set(id, await repos.eventTypes.byId(id))
      return eventTypes.get(id) ?? null
    },
    async user(id: string): Promise<User | null> {
      if (!users.has(id)) users.set(id, await repos.users.byId(id))
      return users.get(id) ?? null
    },
  }
}

/** The booking's meeting link: the provider-minted one, else the event type's own link. */
function meetingLink(booking: Booking, eventType: EventType | null): string | null {
  if (booking.conferenceUrl) return booking.conferenceUrl
  if (eventType?.locationType === 'custom_link' && eventType.locationValue) return eventType.locationValue
  return null
}

function when(ts: number, zone: string): string {
  return formatInZone(ts, zone, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

async function hostNames(booking: Booking, look: ReturnType<typeof lookups>): Promise<string[]> {
  const ids = booking.hostUserIds.length > 0 ? booking.hostUserIds : [booking.hostUserId]
  const names: string[] = []
  for (const id of ids) {
    const host = await look.user(id)
    if (host) names.push(host.name || host.slug)
  }
  return names
}

/**
 * The dashboard's access rule for one booking (`hostBookingAccess`): the
 * user attends it, or manages the team that owns its event type.
 */
export async function bookingVisibleTo(
  repos: Repositories,
  user: User,
  booking: Booking,
  eventType: EventType | null,
): Promise<boolean> {
  if (booking.hostUserId === user.id || booking.hostUserIds.includes(user.id)) return true
  if (!eventType?.ownerTeamId) return false
  if (!(await repos.teams.byId(eventType.ownerTeamId))) return false
  return managesTeam(repos, user, eventType.ownerTeamId)
}

const listBookings = defineTool({
  def: {
    name: 'list_bookings',
    title: 'List bookings',
    description: [
      'List the bookings you can see in your dashboard: your own meetings (as host or co-host), plus every booking of a team you are an admin of.',
      'status: "upcoming" (default, soonest first), "past" or "all" (newest first), "cancelled".',
      'Filter by from/to (a day like "2026-12-21" in your timezone, or an ISO time like "2026-12-21T09:00:00Z"; "to" includes that whole day),',
      'eventTypeId (from list_event_types), or guest (part of a guest name or email, e.g. "ana" or "@acme.com").',
      'Returns up to `limit` rows and a `nextCursor`; pass it back as `cursor` with the same filters for the next page. Use get_booking for one booking in full.',
    ].join(' '),
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['upcoming', 'past', 'cancelled', 'all'], description: 'Which bookings. Defaults to "upcoming".' },
        from: { type: 'string', description: 'Earliest start: "2026-12-21" (that day in your timezone) or ISO-8601 with an offset.' },
        to: { type: 'string', description: 'Latest start: "2026-12-31" (includes that whole day) or ISO-8601 with an offset (exclusive).' },
        eventTypeId: { type: 'string', description: 'Only bookings of this event type, e.g. "evt_a1b2c3d4e5f6".' },
        guest: { type: 'string', description: 'Part of the guest\'s name or email, case-insensitive.' },
        timezone: { type: 'string', description: 'IANA zone for the `local` times, e.g. "America/New_York". Defaults to your own timezone.' },
        limit: { type: 'integer', minimum: 1, maximum: MAX_PAGE, description: 'Rows per page, 1–100. Defaults to 25.' },
        cursor: { type: 'string', description: 'The `nextCursor` from the previous page.' },
      },
      required: [],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    scope: API_SCOPE_READ,
  },
  schema: listBookingsArgs,
  async run(deps: ToolDeps, input: z.infer<typeof listBookingsArgs>) {
    const { repos, user } = deps.auth
    const zone = input.timezone ?? user.tz
    let from: number | undefined
    let to: number | undefined
    if (input.from !== undefined) {
      const v = boundary(input.from, zone, false)
      if (v === null) return toolError('`from` is not a date. Use "2026-12-21" or ISO-8601 with an offset, e.g. "2026-12-21T09:00:00Z".')
      from = v
    }
    if (input.to !== undefined) {
      const v = boundary(input.to, zone, true)
      if (v === null) return toolError('`to` is not a date. Use "2026-12-31" or ISO-8601 with an offset, e.g. "2026-12-31T18:00:00Z".')
      to = v
    }
    if (from !== undefined && to !== undefined && to <= from) return toolError('`to` must be after `from`.')
    let after: { startUtc: number; id: string } | undefined
    if (input.cursor !== undefined) {
      const decoded = decodeCursor(input.cursor)
      if (!decoded) return toolError('That cursor is not one this tool returned. Call list_bookings again without `cursor`.')
      after = decoded
    }

    const found = await repos.bookings.search({
      userId: user.id,
      managedTeamIds: await managedTeamIds(repos, user),
      allTeams: user.role === 'admin',
      view: input.status as BookingSearchView,
      now: deps.ports.clock.now(),
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
      ...(input.eventTypeId ? { eventTypeId: input.eventTypeId } : {}),
      ...(input.guest ? { guest: input.guest } : {}),
      ...(after ? { after } : {}),
      limit: input.limit + 1,
    })
    const page = found.slice(0, input.limit)
    const look = lookups(repos)
    const rows = []
    for (const b of page) {
      const et = await look.eventType(b.eventTypeId)
      rows.push({
        bookingId: b.id,
        status: b.status,
        title: b.group?.title || et?.title || 'Meeting',
        eventTypeId: b.eventTypeId,
        start: new Date(b.startUtc).toISOString(),
        end: new Date(b.endUtc).toISOString(),
        local: when(b.startUtc, zone),
        guestName: b.guestName,
        guestEmail: b.guestEmail,
        ...(b.group ? { guestCount: b.group.guests.length } : {}),
        hosts: await hostNames(b, look),
        meetingLink: meetingLink(b, et),
      })
    }
    return text({
      status: input.status,
      timezone: zone,
      returned: rows.length,
      bookings: rows,
      nextCursor: found.length > input.limit && page.length > 0 ? encodeCursor(page[page.length - 1]!) : null,
      ...(rows.length === 0 ? { note: 'No bookings match. Try status "all", a wider date range, or fewer filters.' } : {}),
    })
  },
})

const getBooking = defineTool({
  def: {
    name: 'get_booking',
    title: 'Get one booking',
    description:
      'Everything about one booking: guest, their answers to your questions, status, times in UTC and in your timezone and the guest\'s, hosts, meeting link, and what it was rescheduled from or to. bookingId comes from list_bookings, e.g. "1f0c9e7a-…".',
    inputSchema: {
      type: 'object',
      properties: { bookingId: { type: 'string', description: 'The `bookingId` from list_bookings.' } },
      required: ['bookingId'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    scope: API_SCOPE_READ,
  },
  schema: getBookingArgs,
  async run(deps: ToolDeps, input: z.infer<typeof getBookingArgs>) {
    const { repos, user } = deps.auth
    const booking = await repos.bookings.byId(input.bookingId)
    const eventType = booking ? await repos.eventTypes.byId(booking.eventTypeId) : null
    if (!booking || !(await bookingVisibleTo(repos, user, booking, eventType))) {
      return toolError(`No booking with id "${input.bookingId}". Call list_bookings for valid ids.`)
    }
    const look = lookups(repos)
    const base = trimSlash(deps.ports.config.baseUrl)
    // Every saved answer, exactly as the dashboard's booking page shows it
    // (bookingDetailPage): labelled by today's question when its id still
    // exists, by the stored id when the question was since edited away. A
    // host who changes a meeting type's questions must not lose what earlier
    // guests answered.
    const labels = new Map((eventType?.questions ?? []).map((q) => [q.id, q.label]))
    const answers = Object.entries(booking.answers).map(([id, value]) => ({ questionId: id, question: labels.get(id) ?? id, answer: value }))
    const canChange = booking.status === 'confirmed' && (booking.hostUserId === user.id || booking.hostUserIds.includes(user.id))
    return text({
      bookingId: booking.id,
      status: booking.status,
      title: booking.group?.title || eventType?.title || 'Meeting',
      eventType: eventType
        ? { id: eventType.id, title: eventType.title, durationMinutes: eventType.durationMinutes }
        : { id: booking.eventTypeId, deleted: true },
      start: new Date(booking.startUtc).toISOString(),
      end: new Date(booking.endUtc).toISOString(),
      startEpochMs: booking.startUtc,
      hostTimezone: user.tz,
      startInHostTimezone: when(booking.startUtc, user.tz),
      guestTimezone: booking.guestTimezone,
      startInGuestTimezone: isValidTimeZone(booking.guestTimezone) ? when(booking.startUtc, booking.guestTimezone) : null,
      guest: { name: booking.guestName, email: booking.guestEmail },
      ...(booking.group
        ? { group: { title: booking.group.title, guests: booking.group.guests.map((g) => ({ name: g.name, email: g.email, timezone: g.tz })) } }
        : {}),
      answers,
      hosts: await hostNames(booking, look),
      location: eventType ? { type: eventType.locationType, value: eventType.locationValue } : null,
      meetingLink: meetingLink(booking, eventType),
      rescheduledFrom: booking.rescheduleOf,
      rescheduledTo: booking.rescheduledTo,
      cancelledAt: booking.cancelledAt === null ? null : new Date(booking.cancelledAt).toISOString(),
      bookedAt: new Date(booking.createdAt).toISOString(),
      dashboardUrl: `${base}/dashboard/bookings/${encodeURIComponent(booking.id)}`,
      manage: canChange
        ? 'You can move it with reschedule_booking (pick a time from get_available_slots) or cancel it with cancel_booking; the guest is emailed either way. The guest\'s own manage link is only in their email.'
        : booking.status === 'confirmed'
          ? 'You see this booking as a team admin; open dashboardUrl to change it.'
          : `This booking is ${booking.status}; it cannot be changed.`,
    })
  },
})

export const BOOKING_TOOLS: Tool[] = [listBookings, getBooking]
