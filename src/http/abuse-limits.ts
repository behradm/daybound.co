/**
 * Abuse-limit keys and numbers shared by the HTTP surfaces (ADR-0006 §3).
 *
 * Daybound runs as one shared install where strangers sign up, so a limit
 * that one person can step around by changing a detail they control (their
 * IPv6 address, a `+tag` on an email) is no limit. The helpers here turn the
 * raw request detail into the identity a limit should count.
 *
 * Pure: no Cloudflare imports, so the core test project covers it.
 */

import type { EngineConfig } from '../ports.js'

/** A limit: `limit` requests per `windowSeconds`, refilled continuously. */
export interface AbuseLimit {
  limit: number
  windowSeconds: number
}

/**
 * Public booking form: bookings per guest email address (canonical form, see
 * `canonicalGuestEmail`). A real guest books once, rarely twice in an hour;
 * someone using the form to mail a stranger from the operator's domain is
 * stopped after 3.
 */
export const BOOKING_GUEST_EMAIL_LIMIT: AbuseLimit = { limit: 3, windowSeconds: 3600 }

/**
 * Public booking form: bookings per event type. 30 an hour is far above what
 * any one booking link takes from real guests, and caps how many confirmation
 * emails one link can be made to send to addresses its host never chose.
 */
export const BOOKING_EVENT_TYPE_LIMIT: AbuseLimit = { limit: 30, windowSeconds: 3600 }

/**
 * REST `POST /bookings`: bookings per user, on top of the per-key request
 * limit. A key's user can mint several keys; this counts them together.
 */
export const API_BOOKING_USER_LIMIT: AbuseLimit = { limit: 60, windowSeconds: 3600 }
/** Contracts made through the REST API, per user across all keys: each one copies its PDFs. */
export const API_CONTRACT_USER_LIMIT: AbuseLimit = { limit: 120, windowSeconds: 3600 }

/**
 * Failed API authentications per client network. Counted only on failure,
 * and checked BEFORE the per-key-prefix limit, so random prefixes cannot each
 * buy a fresh bucket. A working integration never fails auth 30 times in ten
 * minutes.
 */
export const API_AUTH_FAILURE_IP_LIMIT: AbuseLimit = { limit: 30, windowSeconds: 600 }

/**
 * MCP settings changes (meeting types, hours, look, profile) per user, across
 * every key and connected app. A person changes settings a handful of times
 * a day; an agent stuck in a loop is stopped at 120 an hour.
 */
export const MCP_SETTINGS_USER_LIMIT: AbuseLimit = { limit: 120, windowSeconds: 3600 }

/**
 * Onboarding's brand import: company websites read per user. Each import
 * makes our servers request a page, its stylesheets and a few images, so a
 * host retrying a typo is fine and a script walking a list of sites is not.
 */
export const BRAND_IMPORT_USER_LIMIT: AbuseLimit = { limit: 12, windowSeconds: 3600 }

/**
 * Onboarding and Personalise: photos and logos stored per user. Each is
 * stored as it is chosen, before a save points the account at it, so one
 * nobody keeps stays in storage. A host trying a few pictures is fine; a
 * script filling the bucket is stopped at 30 an hour.
 */
export const IMAGE_UPLOAD_USER_LIMIT: AbuseLimit = { limit: 30, windowSeconds: 3600 }

/** Webhooks one user may register. */
export const MAX_WEBHOOKS_PER_USER = 10

/**
 * Largest request body an upload route accepts, checked on Content-Length
 * before the form is parsed. The image itself is capped at 5 MB
 * (`MAX_UPLOAD_BYTES`); the extra 1 MB is room for the multipart framing and
 * the other form fields.
 */
export const MAX_UPLOAD_REQUEST_BYTES = 6 * 1024 * 1024

/**
 * The same for a background video upload (`…/look/video`): the 20 MB file
 * (`MAX_VIDEO_BYTES`) plus 1 MB of multipart framing. Checked on
 * Content-Length before anything is read; a body that declares no length
 * is read through a counter that stops here.
 */
export const MAX_VIDEO_REQUEST_BYTES = 21 * 1024 * 1024

/** A contract's PDF: the 10 MB file plus the form around it. */
export const MAX_CONTRACT_REQUEST_BYTES = 10 * 1024 * 1024 + 100_000

/** The operator's override for `scope`, else the default. */
export function limitFor(config: Pick<EngineConfig, 'rateLimits'>, scope: string, fallback: AbuseLimit): AbuseLimit {
  const override = config.rateLimits?.[scope]
  return {
    limit: override?.limit ?? fallback.limit,
    windowSeconds: override?.windowSeconds ?? fallback.windowSeconds,
  }
}

/**
 * The rate-limit identity of a client address (the `cf-connecting-ip` value).
 *
 * IPv4 is used as-is. IPv6 is keyed by its /64 prefix: a single customer is
 * routinely handed a whole /64 (and often far more), so keying the full
 * address gives one person 2^64 separate buckets. An IPv4-mapped IPv6
 * address (`::ffff:1.2.3.4`) is keyed as the IPv4 address it carries.
 * Anything unparseable is returned unchanged, still a usable key.
 */
export function rateLimitIp(header: string | null | undefined): string {
  const raw = (header ?? '').trim()
  if (raw === '') return 'unknown'
  if (!raw.includes(':')) return raw
  const groups = parseIpv6(raw)
  if (!groups) return raw.toLowerCase()
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    return [groups[6]! >> 8, groups[6]! & 0xff, groups[7]! >> 8, groups[7]! & 0xff].join('.')
  }
  return `${groups.slice(0, 4).map((g) => g.toString(16)).join(':')}::/64`
}

/** Eight 16-bit groups, or null when `value` is not an IPv6 address. */
function parseIpv6(value: string): number[] | null {
  let s = value.toLowerCase()
  const zone = s.indexOf('%')
  if (zone >= 0) s = s.slice(0, zone)

  // A dotted IPv4 tail becomes the two groups it encodes.
  const lastColon = s.lastIndexOf(':')
  const tail = s.slice(lastColon + 1)
  if (tail.includes('.')) {
    const octets = tail.split('.')
    if (octets.length !== 4 || octets.some((o) => !/^\d{1,3}$/.test(o) || Number(o) > 255)) return null
    const n = octets.map(Number) as [number, number, number, number]
    s = `${s.slice(0, lastColon + 1)}${((n[0] << 8) | n[1]).toString(16)}:${((n[2] << 8) | n[3]).toString(16)}`
  }

  const halves = s.split('::')
  if (halves.length > 2) return null
  const toGroups = (part: string): string[] => (part === '' ? [] : part.split(':'))
  const head = toGroups(halves[0]!)
  const rest = halves.length === 2 ? toGroups(halves[1]!) : []
  const all = [...head, ...rest]
  if (all.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null
  if (halves.length === 1 && all.length !== 8) return null
  if (halves.length === 2 && all.length > 7) return null
  const fill = halves.length === 2 ? Array<string>(8 - all.length).fill('0') : []
  return [...head, ...fill, ...rest].map((g) => parseInt(g, 16))
}

/**
 * One guest address however it is written: lowercased, with any `+tag` on
 * the local part removed — `Victim+1@Example.com` and `victim@example.com`
 * reach the same inbox, so they share one limit.
 */
export function canonicalGuestEmail(email: string): string {
  const lower = email.trim().toLowerCase()
  const at = lower.lastIndexOf('@')
  if (at <= 0) return lower
  const local = lower.slice(0, at)
  const plus = local.indexOf('+')
  return `${plus > 0 ? local.slice(0, plus) : local}${lower.slice(at)}`
}
