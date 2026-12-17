/**
 * Who hosts an event type.
 *
 * A personal event type: its owner. A team event type: the explicit host
 * set from `event_type_hosts` when the admin has picked one, otherwise every
 * current member of the team — all required, on their default schedules,
 * which is exactly what the table's absence meant before it existed.
 *
 * One resolver, used by the booking page, the dashboard, the REST API and
 * the MCP server alike. It used to be three private copies that agreed by
 * luck; the host set now carries per-host settings, and three copies would
 * have disagreed about those within a week.
 */

import type { Repositories } from '../../ports.js'
import type { Booking, EventType, EventTypeHost, User } from './types.js'

/**
 * Whether a person may be booked right now (pt9: their own plan — see
 * `hostGate` in adapters/billing-service.ts). Absent = everyone may, which
 * is what billing off means.
 */
export type HostGate = (user: User) => Promise<boolean>

export interface ResolvedHost {
  user: User
  /** See `EventTypeHost.required`. Always true for personal and implicit sets. */
  required: boolean
  /** The schedule this event type draws from for this host; null = their default. */
  scheduleId: string | null
  /** Effective round-robin weight: the per-event override, else the team weight. */
  rrWeight: number
}

/**
 * The hosts of `eventType`, in display order. `fallback` is the user the
 * caller already has in hand (the page's owner, the key's user); it is the
 * answer for a personal event type and the answer of last resort for a
 * team with nobody in it, so a booking page never renders with zero hosts.
 *
 * With a `gate`, only people who may be booked are kept (`gateHosts`), and
 * the answer may be EMPTY: the event type takes no bookings.
 */
export async function resolveHosts(
  repos: Repositories,
  eventType: EventType,
  fallback: User,
  gate?: HostGate,
): Promise<ResolvedHost[]> {
  const all = await resolveAllHosts(repos, eventType, fallback)
  return gate ? gateHosts(eventType, all, gate) : all
}

/**
 * Keep only the hosts who may be booked (pt9). A collective event needs
 * every REQUIRED host in the meeting, so one required host who may not be
 * booked closes it (empty answer); optional hosts who may not be booked are
 * simply left out. Round robin and personal: whoever may be booked.
 */
export async function gateHosts(eventType: EventType, hosts: ResolvedHost[], gate: HostGate): Promise<ResolvedHost[]> {
  const ok = await Promise.all(hosts.map((h) => gate(h.user)))
  if (eventType.schedulingType === 'collective' && hosts.some((h, i) => h.required && !ok[i])) return []
  return hosts.filter((_, i) => ok[i])
}

async function resolveAllHosts(repos: Repositories, eventType: EventType, fallback: User): Promise<ResolvedHost[]> {
  if (!eventType.ownerTeamId) {
    let owner: User | null = fallback
    if (eventType.ownerUserId && eventType.ownerUserId !== fallback.id) {
      owner = (await repos.users.byId(eventType.ownerUserId)) ?? fallback
    }
    return [{ user: owner, required: true, scheduleId: eventType.scheduleId, rrWeight: 1 }]
  }

  const [members, explicit] = await Promise.all([
    repos.teams.members(eventType.ownerTeamId),
    repos.eventTypeHosts.forEventType(eventType.id),
  ])
  const weightOf = new Map(members.map((m) => [m.userId, m.rrWeight]))

  // An explicit row for someone no longer on the team is skipped rather
  // than trusted: the membership is what makes a person bookable through
  // the team's page, and removeMemberGuarded keeps the two in step anyway.
  const chosen: Array<{ userId: string; required: boolean; scheduleId: string | null; rrWeight: number }> =
    explicit.length > 0
      ? explicit
          .filter((h) => weightOf.has(h.userId))
          .map((h) => ({
            userId: h.userId,
            required: h.required,
            scheduleId: h.scheduleId,
            rrWeight: h.rrWeight ?? weightOf.get(h.userId) ?? 1,
          }))
      : members.map((m) => ({ userId: m.userId, required: true, scheduleId: null, rrWeight: m.rrWeight }))

  const out: ResolvedHost[] = []
  for (const h of chosen) {
    const user = await repos.users.byId(h.userId)
    if (user) out.push({ user, required: h.required, scheduleId: h.scheduleId, rrWeight: h.rrWeight })
  }
  return out.length > 0 ? out : [{ user: fallback, required: true, scheduleId: null, rrWeight: 1 }]
}

/** The users alone — what the slot service and the coordinator are handed. */
export function hostUsers(hosts: ResolvedHost[]): User[] {
  return hosts.map((h) => h.user)
}

/**
 * Per-host settings keyed by user id, for the two places that assemble
 * availability from a list of ids (the slot service and the commit path)
 * and need to know, per host, which schedule and whether required.
 */
export async function hostSettings(
  repos: Repositories,
  eventType: EventType,
): Promise<Map<string, Pick<EventTypeHost, 'required' | 'scheduleId' | 'rrWeight'>>> {
  if (!eventType.ownerTeamId) return new Map()
  const rows = await repos.eventTypeHosts.forEventType(eventType.id)
  return new Map(rows.map((h) => [h.userId, { required: h.required, scheduleId: h.scheduleId, rrWeight: h.rrWeight }]))
}

/**
 * Who a rescheduled booking is booked with.
 *
 * - personal: the owner, as always;
 * - round robin, untouched since booking (one host, from the pool): the
 *   whole pool — the coordinator re-picks at commit time, so a slot the
 *   pool can serve is a slot the caller can move to;
 * - anything a person has edited (a round-robin handoff to a colleague, a
 *   co-host added, someone removed): the booking's own hosts. A human's
 *   decision about who is on this meeting outlives a move. That includes
 *   an optional host taken off a collective booking — they are not brought
 *   back because the calendar happens to be free at the new time; nothing
 *   distinguishes "removed" from "was busy", and the removal is the case
 *   that was asked for.
 *
 * `fallback` stands in for a personal event type's owner, as in `resolveHosts`.
 *
 * With a `gate` (pt9), the same rule as a new booking: nobody who may not be
 * booked is carried over, and an EMPTY answer means the meeting cannot be
 * moved (a collective one whose required host may not be booked, or nobody
 * left who may be).
 */
export async function hostsForReschedule(
  repos: Repositories,
  eventType: EventType,
  booking: Booking,
  fallback: User,
  gate?: HostGate,
): Promise<User[]> {
  const resolved = await resolveHosts(repos, eventType, fallback, gate)
  const pool = hostUsers(resolved)
  if (gate && pool.length === 0) return []
  if (eventType.schedulingType === 'personal') return pool
  const own = booking.hostUserIds.length > 0 ? booking.hostUserIds : [booking.hostUserId]
  if (eventType.schedulingType === 'round_robin' && own.length === 1 && pool.some((u) => u.id === own[0])) return pool
  const same = pool.length === own.length && pool.every((u) => own.includes(u.id))
  if (same) return pool
  const users: User[] = []
  for (const id of own) {
    const u = pool.find((p) => p.id === id) ?? (await repos.users.byId(id))
    if (u && (!gate || pool.some((p) => p.id === u.id) || (await gate(u)))) users.push(u)
  }
  return users.length > 0 ? users : pool
}
