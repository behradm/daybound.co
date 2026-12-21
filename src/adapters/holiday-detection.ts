/**
 * Finding a host's holiday country in their calendar list (pt14).
 *
 * The booking page never lists calendars: it reads the country stored here.
 * This runs at the moments the calendar list can change or is already in
 * hand — a calendar connected or reconnected, calendar choices saved, a
 * calendar disconnected, the Calendars page opened — and once for every
 * existing host from the scheduled job. Only calendar NAMES and ids are read.
 *
 * Never throws: a provider that cannot list calendars must not block a
 * connection, a save, or the scheduled job.
 */

import type { EnginePorts, Repositories } from '../ports.js'
import { detectCountryFromCalendars } from '../core/holidays/holidays.js'

type CalendarList = Array<{ id: string; name: string }>

/**
 * Look at the host's calendar lists and store what is found.
 *
 * `lists` — the lists already fetched by the caller (null where a list
 * failed); omitted, every connection is listed here. A holiday calendar found
 * in any list wins. "None followed" is only stored when EVERY list was read:
 * the calendar may sit in the one that failed, so a failure keeps the
 * country found earlier.
 */
export async function detectHolidayCountry(
  ports: EnginePorts,
  repos: Repositories,
  userId: string,
  lists?: Array<CalendarList | null>,
): Promise<void> {
  try {
    const got = lists ?? (await listAll(ports, repos, userId))
    const found = detectCountryFromCalendars(got.flatMap((l) => l ?? []))
    const complete = got.every((l) => l !== null)
    await repos.holidays.saveDetected(userId, found ?? (complete ? null : undefined), ports.clock.now())
  } catch (err) {
    console.warn('[daybound] holiday country detection failed:', err instanceof Error ? err.message : String(err))
  }
}

async function listAll(ports: EnginePorts, repos: Repositories, userId: string): Promise<Array<CalendarList | null>> {
  const connections = await repos.connections.listForUser(userId)
  return Promise.all(
    connections.map(async (conn) => {
      try {
        return await ports.calendars.get(conn.provider).listCalendars(conn)
      } catch {
        return null
      }
    }),
  )
}

/** Hosts checked per scheduled run: each costs one calendar-list call per connection. */
export const DETECTION_BATCH = 20

/** The one-time look for hosts that connected a calendar before pt14. */
export async function backfillHolidayCountries(ports: EnginePorts): Promise<void> {
  const repos = ports.repositories({ consistency: 'bookmark' })
  for (const userId of await repos.holidays.usersNeverChecked(DETECTION_BATCH)) {
    await detectHolidayCountry(ports, repos, userId)
  }
}
