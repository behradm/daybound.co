/**
 * Daybound: a local inbox for development.
 *
 * With no email provider configured, the console sender only logs each email
 * to the terminal running `npm run dev`. That left the sign-in page saying
 * "Check your inbox" while nothing ever arrived — the link was in a terminal
 * a designer never looks at. The console sender now also keeps the last
 * emails here, and `/dev/inbox` shows them.
 *
 * Showing sign-in links on a public URL would let anyone sign in as anyone,
 * so it is only active when ALL of these hold:
 *   1. LOCAL_INBOX=1 is set explicitly (only .dev.vars does; wrangler.toml
 *      never does) — so a deployment missing BASE_URL, which falls back to
 *      http://localhost:8787 in src/index.ts, still cannot turn it on;
 *   2. emails are not being delivered (console sender);
 *   3. the configured origin is this machine (http://localhost, 127.0.0.1, [::1]);
 *   4. per request, the URL actually requested is on this machine too
 *      (checked in the /dev/inbox route).
 * When it is off, emails are not kept in memory at all.
 *
 * Memory only: the list is empty after the dev server restarts.
 */

import type { EmailDelivery } from '../../ports.js'

export interface LocalInboxEntry {
  at: number
  to: string
  subject: string
  text: string
  /**
   * The .ics invitations booking emails carry, base64 as sent. Kept so the
   * inbox can offer them for download: without them, nothing local showed
   * what a guest's calendar would receive.
   */
  attachments?: Array<{ filename: string; content: string; contentType: string }>
}

const MAX_ENTRIES = 50
const entries: LocalInboxEntry[] = []

export function recordLocalEmail(entry: LocalInboxEntry): void {
  entries.unshift(entry)
  if (entries.length > MAX_ENTRIES) entries.length = MAX_ENTRIES
}

/** Newest first. A copy, so a caller cannot reorder the store. */
export function localInboxEntries(): LocalInboxEntry[] {
  return entries.slice()
}

/** Test helper. */
export function clearLocalInbox(): void {
  entries.length = 0
}

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]'])

/** True for an http:// URL whose host is this machine. */
export function isLocalUrl(raw: string): boolean {
  try {
    const url = new URL(raw)
    return url.protocol === 'http:' && LOCAL_HOSTNAMES.has(url.hostname)
  } catch {
    return false
  }
}

/** Conditions 1–3 above; the route adds condition 4 per request. */
export function localInboxAllowed(opts: { optIn: string | undefined; emailDelivery: EmailDelivery; baseUrl: string }): boolean {
  return opts.optIn === '1' && opts.emailDelivery === 'console' && isLocalUrl(opts.baseUrl)
}

export function isLocalInbox(config: { localInbox?: boolean; emailDelivery: EmailDelivery; baseUrl: string }): boolean {
  return config.localInbox === true && config.emailDelivery === 'console' && isLocalUrl(config.baseUrl)
}
