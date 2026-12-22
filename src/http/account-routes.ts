/**
 * "Your data" routes on the settings page: download everything the instance
 * holds about the signed-in host, or close their account
 * (core/domain/account.ts has the rules, adapters/d1/account.ts the delete).
 *
 * Mounted into the dashboard sub-app (`buildDashboardRoutes`) so it shares
 * the session middleware, the CSRF check and — the point — the ONE cancel
 * path: closing an account cancels upcoming bookings exactly the way the
 * host's own Cancel button does, guest email and calendar delete included.
 *
 * Order of the delete, and why:
 *  1. Checks that need no writes (confirmation address, blockers).
 *  2. Upcoming bookings: cancelled (hosted alone, or on a meeting type that
 *     goes with the account, whoever hosts it) or the host taken off
 *     (shared) — and for a shared one, its calendar event moved off the
 *     departing connection onto the new primary host's. The calendar work
 *     for each runs NOW rather than queued: the queued job would find the
 *     calendar connection already deleted and leave the event on the
 *     guest's calendar for good. The same is done for every other upcoming
 *     booking whose event sits under their connections (one they handed over
 *     earlier and no longer host).
 *  3. One D1 batch deletes everything else, re-checking every blocker inside
 *     itself. All or nothing: a failure leaves a whole account, never half.
 *  4. Best-effort clean-up that needs the rows gone first: the provider
 *     grant revoked, image files nobody else uses removed.
 */

import type { Context, MiddlewareHandler } from 'hono'
import type { EnginePorts, Repositories } from '../ports.js'
import type { App, Vars } from './dashboard-routes.js'
import type { Booking, CalendarConnection, User } from '../core/domain/types.js'
import {
  EXPORT_LIMIT_PER_HOUR,
  blobKeysFor,
  bookingHosts,
  buildAccountExport,
  confirmsEmail,
  deletionBlocker,
  exportFileName,
  type TeamStanding,
} from '../core/domain/account.js'
import { isVideoKey } from '../core/domain/media.js'
import { changeBookingHosts } from '../core/domain/booking-hosts.js'
import { serializeSessionCookie, sessionCookieOptions } from '../core/domain/auth-service.js'
import { handleOne } from '../adapters/queue/consumer.js'
import { closeAccountContracts } from '../adapters/signing.js'
import { notifyWebhooks } from '../adapters/notify.js'
import { errorPage, shellFoot, shellHead } from './pages/booking.js'
import { CONFIRM_EMAIL_FIELD, accountDeletedPage } from './pages/account.js'

type Env = Record<string, unknown>
type Ctx = Context<{ Bindings: Env; Variables: Vars }>

export const ACCOUNT_DELETED_PATH = '/dashboard/account-deleted'

/** The note in the guest's cancellation email. */
export const CLOSED_ACCOUNT_NOTE = 'Your host has closed their account, so this meeting is cancelled.'

export interface AccountRouteDeps {
  ports: EnginePorts
  requireSession: MiddlewareHandler<{ Bindings: Env; Variables: Vars }>
  csrfOk(c: Ctx, form: FormData): Promise<boolean>
  csrfRejected(c: Ctx): Response | Promise<Response>
  /** The dashboard's own cancel (dashboard-routes.ts `cancelBooking`). */
  cancelBooking(
    repos: Repositories,
    booking: Booking,
    by: { cancelledBy: 'host' | 'guest'; actor?: User; reason?: string },
  ): Promise<boolean>
  /**
   * The 15-minute rule: null when this session's sign-in is recent enough,
   * else the response that sends the person to sign in again and back to
   * Settings → Account, where they confirm again. Export and delete both
   * need it: a session can stay open for weeks, and an unattended browser
   * must not be enough to take all the data or close the account.
   */
  requireRecentSignIn(c: Ctx): Response | null
  /** The settings page with a message under the delete form. */
  settingsWithError(c: Ctx, message: string, status: 400 | 409): Promise<Response>
  secureCookies: boolean
}

export function mountAccountRoutes(app: App, deps: AccountRouteDeps): void {
  const { ports, requireSession, csrfOk, csrfRejected } = deps
  const brandName = ports.config.brandName

  // ===========================================================================
  // Download my data
  // ===========================================================================

  app.get('/dashboard/settings/export', requireSession, async (c) => {
    // Before the rate limit, so a refused request does not spend a download.
    const stale = deps.requireRecentSignIn(c)
    if (stale) return stale
    const user = c.get('user')
    const repos = c.get('repos')
    const limit = await ports.rateLimiter.check('account_export:user', user.id, EXPORT_LIMIT_PER_HOUR, 3600)
    if (!limit.allowed) {
      return c.html(
        shellHead({ title: 'Try again later', brandName }) +
          errorPage('Try again later', `You can download your data ${EXPORT_LIMIT_PER_HOUR} times an hour. Try again in a while.`) +
          shellFoot(),
        429,
      )
    }

    const [schedules, eventTypes, bookings, memberships, connections, apiKeys, webhooks, channels, polls, passkeys] = await Promise.all([
      repos.availability.listForUser(user.id),
      repos.eventTypes.listForUser(user.id),
      repos.bookings.listAllForHost(user.id),
      repos.teams.memberships(user.id),
      repos.connections.listForUser(user.id),
      repos.apiKeys.listForUser(user.id),
      repos.webhooks.listForUser(user.id),
      repos.channels.listForOwner('user', user.id),
      repos.polls.listForHost(user.id),
      repos.passkeys.listForUser(user.id),
    ])

    const eventTypeTitles: Record<string, string> = {}
    for (const et of eventTypes) eventTypeTitles[et.id] = et.title
    for (const id of new Set(bookings.map((b) => b.eventTypeId))) {
      if (eventTypeTitles[id] !== undefined) continue
      const et = await repos.eventTypes.byId(id)
      if (et) eventTypeTitles[id] = et.title
    }
    const teams = []
    for (const membership of memberships) {
      const team = await repos.teams.byId(membership.teamId)
      if (team) teams.push({ team, membership })
    }
    const pollsWithPeople = []
    for (const poll of polls) pollsWithPeople.push({ poll, participants: await repos.polls.participants(poll.id) })

    const contracts = []
    for (const kind of ['contract', 'template'] as const) {
      for (const { contract } of await repos.signing.listForUser(user.id, kind, 100_000)) {
        const full = await repos.signing.full(contract.id)
        if (full) contracts.push({ ...full, uploads: await repos.signing.uploads(contract.id), events: await repos.signing.events(contract.id) })
      }
    }

    const now = ports.clock.now()
    const received = await repos.teamInvites.listForEmail(user.email, now)
    // Sent ones are found through the teams the user is in; an invitation
    // can only be sent from a team's own page.
    const sent = []
    for (const m of memberships) {
      for (const inv of await repos.teamInvites.listForTeam(m.teamId)) {
        if (inv.invitedBy === user.id && inv.expiresAt > now) sent.push(inv)
      }
    }
    const teamNames: Record<string, string> = {}
    for (const { team } of teams) teamNames[team.id] = team.name
    for (const inv of [...received, ...sent]) {
      if (teamNames[inv.teamId] !== undefined) continue
      const team = await repos.teams.byId(inv.teamId)
      if (team) teamNames[inv.teamId] = team.name
    }

    const body = buildAccountExport({
      user, schedules, eventTypes, bookings, eventTypeTitles, teams, connections, apiKeys, passkeys, webhooks, channels,
      polls: pollsWithPeople, contracts, contractsDeletedAfterDays: (await repos.signing.deletionRule(user.id))?.days ?? null, invitations: { received, sent }, teamNames, now,
    })
    return new Response(JSON.stringify(body, null, 2), {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="${exportFileName(user, now)}"`,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    })
  })

  // ===========================================================================
  // Delete my account
  // ===========================================================================

  /** The user's teams with who else is in them — the blockers and the solo teams both come from this. */
  async function teamStandings(repos: Repositories, user: User): Promise<TeamStanding[]> {
    const out: TeamStanding[] = []
    for (const m of await repos.teams.memberships(user.id)) {
      const team = await repos.teams.byId(m.teamId)
      if (!team) continue
      const others = (await repos.teams.members(m.teamId)).filter((x) => x.userId !== user.id)
      out.push({
        team,
        role: m.role,
        others: others.length,
        otherAdmins: others.filter((x) => x.role === 'admin' || x.role === 'owner').length,
      })
    }
    return out
  }

  async function blocker(repos: Repositories, user: User): Promise<{ message: string | null; standings: TeamStanding[] }> {
    const admins = (await repos.users.listAll()).filter((u) => u.role === 'admin').length
    const standings = await teamStandings(repos, user)
    return { message: deletionBlocker(user, admins, standings), standings }
  }

  /** Cancel one upcoming booking the way the host's own Cancel button does, then its calendar delete, now. */
  async function cancelUpcoming(c: Ctx, booking: Booking): Promise<void> {
    const done = await deps.cancelBooking(c.get('repos'), booking, {
      cancelledBy: 'host',
      actor: c.get('user'),
      reason: CLOSED_ACCOUNT_NOTE,
    })
    if (done) await syncNow(booking.id, 'delete')
  }

  /**
   * Take a booking's calendar events off the departing user's connections.
   * The event lives under the organiser's connection, which goes with the
   * account — a later cancel would find no way to reach it and drop the id,
   * leaving it on the guest's calendar for good. So: delete it through
   * their connection now, forget the reference, and let the sync that
   * follows create it again under the new primary host's connection (or,
   * when no remaining host has a calendar, create nothing — Daybound's own
   * emails still tell the guest).
   */
  async function releaseCalendarEvents(c: Ctx, bookingId: string): Promise<void> {
    const user = c.get('user')
    const repos = c.get('repos')
    const booking = await repos.bookings.byId(bookingId)
    if (!booking) return
    const keep = { ...booking.externalEventIds }
    for (const [connId, externalId] of Object.entries(booking.externalEventIds)) {
      const conn = await repos.connections.byId(connId)
      if (!conn || conn.userId !== user.id) continue
      try {
        if (ports.calendars.available().includes(conn.provider)) await ports.calendars.get(conn.provider).deleteEvent(conn, externalId)
      } catch (err) {
        // The connection is deleted in a moment, so there is nothing to retry
        // through; the reference goes either way rather than point at nothing.
        console.error(`[punctual] account delete: removing calendar event for ${booking.id} failed`, err)
      }
      delete keep[connId]
    }
    if (Object.keys(keep).length !== Object.keys(booking.externalEventIds).length) {
      await repos.bookings.setExternalEventIds(booking.id, keep)
    }
  }

  /**
   * Free one upcoming booking of this host: cancel it when they are its only
   * host, otherwise take them off it and leave it standing for the others.
   * Then run its calendar work inline (see the file comment, step 2).
   */
  async function releaseUpcoming(c: Ctx, booking: Booking): Promise<void> {
    const user = c.get('user')
    const repos = c.get('repos')
    const cancel = () => cancelUpcoming(c, booking)

    if (bookingHosts(booking).every((id) => id === user.id)) return cancel()

    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await changeBookingHosts(ports, user, { bookingId: booking.id, remove: [user.id] }, repos)
      if (result.ok) {
        const eventType = await repos.eventTypes.byId(booking.eventTypeId)
        if (eventType) {
          await notifyWebhooks(
            ports,
            'booking.hosts_changed',
            { ...result.booking, hostUserIds: [...new Set([...result.booking.hostUserIds, user.id])] },
            eventType,
            { hostUserIds: result.booking.hostUserIds, hostsAdded: [], hostsRemoved: [user.id] },
          ).catch((err) => console.error('[punctual] account delete: host-change webhook failed to queue', err))
        }
        await releaseCalendarEvents(c, booking.id)
        await syncNow(booking.id, 'update')
        return
      }
      // Already cancelled or moved, or it has started: nothing upcoming to free.
      if (result.reason === 'not_found' || result.reason === 'past') return
      // Someone else changed the hosts a moment ago: read again and retry once.
      if (result.reason === 'stale') {
        const again = await repos.bookings.byId(booking.id)
        if (!again) return
        booking = again
        continue
      }
      break
    }
    // The domain would not take them off (a shared booking outside a team):
    // cancelling is the one remaining way to free it, and it tells the guest.
    return cancel()
  }

  /** The calendar.sync job for one booking, run now. Failures are logged, as the queue would. */
  async function syncNow(bookingId: string, action: 'delete' | 'update'): Promise<void> {
    try {
      await handleOne({ kind: 'calendar.sync', bookingId, action }, ports)
    } catch (err) {
      console.error(`[punctual] account delete: calendar ${action} failed for ${bookingId}`, err)
    }
  }

  /** Image keys that may become unused once the account is gone. */
  async function imageKeys(repos: Repositories, user: User, standings: TeamStanding[]): Promise<string[]> {
    const keys = new Set<string>()
    if (user.avatarKey) keys.add(user.avatarKey)
    if (user.bookingBackgroundImageKey) keys.add(user.bookingBackgroundImageKey)
    if (user.bookingLogoKey) keys.add(user.bookingLogoKey)
    for (const et of await repos.eventTypes.listForUser(user.id)) if (et.logoKey) keys.add(et.logoKey)
    for (const s of standings) {
      if (s.others > 0) continue
      if (s.team.logoKey) keys.add(s.team.logoKey)
      if (s.team.bookingBackgroundImageKey) keys.add(s.team.bookingBackgroundImageKey)
      if (s.team.bookingLogoKey) keys.add(s.team.bookingLogoKey)
      for (const et of await repos.eventTypes.listForTeam(s.team.id)) if (et.logoKey) keys.add(et.logoKey)
    }
    return [...keys]
  }

  /** Background video keys that may become unused once the account is gone: the user's own, and a sole-member team's. */
  function videoKeys(user: User, standings: TeamStanding[]): string[] {
    const keys = new Set<string>()
    if (isVideoKey(user.bookingVideoKey)) keys.add(user.bookingVideoKey)
    for (const s of standings) if (s.others === 0 && isVideoKey(s.team.bookingVideoKey)) keys.add(s.team.bookingVideoKey)
    return [...keys]
  }

  async function revokeGrant(conn: CalendarConnection): Promise<void> {
    const provider = ports.calendars.available().includes(conn.provider) ? ports.calendars.get(conn.provider) : null
    if (!provider?.revoke) return
    try {
      await provider.revoke(conn)
    } catch (err) {
      console.error(`[punctual] account delete: revoking connection ${conn.id} at ${conn.provider} failed`, err)
    }
  }

  app.post('/dashboard/settings/delete-account', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const stale = deps.requireRecentSignIn(c)
    if (stale) return stale
    const user = c.get('user')
    const repos = c.get('repos')

    if (!confirmsEmail(String(form.get(CONFIRM_EMAIL_FIELD) ?? ''), user)) {
      return deps.settingsWithError(c, `Type ${user.email} exactly to confirm. Nothing was deleted.`, 400)
    }
    const before = await blocker(repos, user)
    if (before.message) return deps.settingsWithError(c, before.message, 409)

    // ---- 2. upcoming bookings, through the normal cancel / host-change paths ----
    const now = ports.clock.now()
    const upcoming = (await repos.bookings.listAllForHost(user.id)).filter((b) => b.status === 'confirmed' && b.startUtc > now)
    // Bookings on a meeting type that goes with the account — a team where
    // they are the only member, or their own — are cancelled whoever hosts
    // them, a former member included: nobody is left to take them over.
    const doomed = new Set(await repos.account.upcomingBookingIdsOnDeletedEventTypes(user.id, now))
    for (const booking of upcoming) {
      if (doomed.has(booking.id)) await cancelUpcoming(c, booking)
      else await releaseUpcoming(c, booking)
      doomed.delete(booking.id)
    }
    for (const id of doomed) {
      const booking = await repos.bookings.byId(id)
      if (booking && booking.status === 'confirmed' && booking.startUtc > now) await cancelUpcoming(c, booking)
    }

    // Read before the rows go: the grants to revoke and the images to check.
    const connections = await repos.connections.listForUser(user.id)

    // Any upcoming booking whose calendar event is still under one of their
    // connections — including one they handed over earlier and no longer
    // host — moves to the host who stays, or loses its reference.
    for (const id of await repos.account.upcomingBookingIdsOnConnections(connections.map((x) => x.id), ports.clock.now())) {
      await releaseCalendarEvents(c, id)
      await syncNow(id, 'update')
    }
    const images = await imageKeys(repos, user, before.standings)
    const videos = videoKeys(user, before.standings)
    const contractFiles = await closeAccountContracts(ports, user)

    // ---- 3. everything else, in one batch that re-checks every blocker ----
    const outcome = await repos.account.deleteUser(user.id, ports.clock.now())
    if (outcome === 'refused') {
      const after = await blocker(repos, user)
      return deps.settingsWithError(
        c,
        after.message ??
          'Something changed while your account was being deleted (a new booking, or a team change), so it was not deleted. Any upcoming bookings already cancelled stay cancelled. Try again.',
        409,
      )
    }

    // ---- 4. best-effort clean-up ----
    for (const conn of connections) await revokeGrant(conn)
    for (const key of images) {
      try {
        if (await repos.account.imageInUse(key)) continue
        for (const k of blobKeysFor(key)) await ports.blobStorage.delete(k)
      } catch (err) {
        console.error(`[punctual] account delete: removing image ${key} failed`, err)
      }
    }

    for (const key of videos) {
      try {
        if (await repos.account.videoInUse(key)) continue
        await ports.blobStorage.delete(key)
      } catch (err) {
        console.error(`[punctual] account delete: removing video ${key} failed`, err)
      }
    }

    for (const key of contractFiles) {
      await ports.blobStorage.delete(key).catch((err) => console.error(`[daybound] account delete: removing contract file ${key} failed`, err))
    }

    c.header('set-cookie', serializeSessionCookie('', sessionCookieOptions(deps.secureCookies), 0))
    return c.redirect(ACCOUNT_DELETED_PATH, 302)
  })

  // No session: by the time anyone lands here there is no account to have one.
  app.get(ACCOUNT_DELETED_PATH, (c) => c.html(accountDeletedPage(brandName)))
}

