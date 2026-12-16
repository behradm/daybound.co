/**
 * Daybound: a local inbox for development.
 *
 * With no email provider configured, the console sender only logs each email
 * to the terminal running `npm run dev`. That left the sign-in page saying
 * "Check your inbox" while nothing ever arrived — the link was in a terminal
 * a designer never looks at. The console sender now also keeps the last
 * emails here, and `/dev/inbox` shows them.
 *
 * Only ever active when BOTH hold: emails are not being delivered (console
 * sender) AND the public origin is this machine (http://localhost or
 * 127.0.0.1). A deployed instance with a missing email key keeps its normal
 * behaviour — showing sign-in links on a public URL would let anyone sign in
 * as anyone.
 *
 * Memory only: the list is empty after the dev server restarts.
 */

import type { EmailDelivery } from '../../ports.js'

export interface LocalInboxEntry {
  at: number
  to: string
  subject: string
  text: string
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

export function isLocalInbox(config: { emailDelivery: EmailDelivery; baseUrl: string }): boolean {
  if (config.emailDelivery !== 'console') return false
  try {
    const url = new URL(config.baseUrl)
    return url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
  } catch {
    return false
  }
}
