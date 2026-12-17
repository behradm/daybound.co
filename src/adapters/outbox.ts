/**
 * Emails that must not be lost (pt9, migration 0028): cancellations,
 * withdrawals, refunds to make by hand, duplicate subscriptions, plans ended
 * outside Daybound. Each is STORED first under a stable id, then sent; it is
 * marked sent only once the email provider accepted it. Whatever is still
 * open is sent again by the 5-minute cron (`deliverPending`), every run for a
 * day; then it is given up with an error log line (the row stays 30 days).
 *
 * The same email is never stored twice (the id is the claim), and never sent
 * by two workers at once (`claimEmail`). One case can send twice: the send
 * succeeded but marking it sent failed — it is then sent again after 10
 * minutes, which is better than not at all.
 */

import type { EnginePorts } from '../ports.js'
import type { BillingPort } from './billing-service.js'

export type OutboxPorts = Pick<EnginePorts, 'email' | 'clock'>

/** Tries before giving up: one a cron run (5 minutes) for a day. */
export const MAX_ATTEMPTS = 288
/** A claim older than this was a crash mid-send: taken over. */
const CLAIM_MS = 10 * 60_000
const KEEP_MS = 30 * 86_400_000

export interface OutboxEmail {
  /** Stable identity: the same id is stored and sent once. */
  id: string
  kind: string
  to: string
  toName?: string | null
  content: { subject: string; text: string; html: string }
}

/** Store the email (throws when it cannot be stored). Does not send it. */
export async function queueEmail(ports: OutboxPorts, billing: BillingPort, e: OutboxEmail): Promise<void> {
  await billing.contracts.queueEmail({
    id: e.id,
    kind: e.kind,
    to: e.to,
    toName: e.toName ?? null,
    subject: e.content.subject,
    text: e.content.text,
    html: e.content.html,
    createdAt: ports.clock.now(),
  })
}

/** Send a stored email now, unless it is sent, given up, or being sent. True when this call sent it. Never throws. */
export async function deliver(ports: OutboxPorts, billing: BillingPort, id: string): Promise<boolean> {
  const now = ports.clock.now()
  let e
  try {
    e = await billing.contracts.claimEmail(id, now, now - CLAIM_MS)
  } catch (err) {
    console.error(`[daybound] email ${id}: could not be claimed; the cron retries`, err)
    return false
  }
  if (!e) return false
  try {
    await ports.email.send({ to: e.to, ...(e.toName ? { toName: e.toName } : {}), subject: e.subject, text: e.text, html: e.html })
  } catch (err) {
    const giveUp = e.attempts >= MAX_ATTEMPTS
    if (giveUp) console.error(`[daybound] email ${id} (${e.kind}): GAVE UP after ${e.attempts} attempts — send it by hand`, err)
    else console.error(`[daybound] email ${id} (${e.kind}): send failed (attempt ${e.attempts}); the cron retries`, err)
    await billing.contracts
      .releaseEmail(id, err instanceof Error ? err.message : String(err), giveUp ? ports.clock.now() : null)
      .catch((e2) => console.error(`[daybound] email ${id}: could not record the failure`, e2))
    return false
  }
  await billing.contracts
    .markEmailSent(id, ports.clock.now())
    .catch((err) => console.error(`[daybound] email ${id}: sent, but not marked sent (it may go out again in 10 minutes)`, err))
  return true
}

/** Store, then send now. Throws only when it cannot be stored. True when sent now (otherwise the cron sends it). */
export async function sendDurably(ports: OutboxPorts, billing: BillingPort, e: OutboxEmail): Promise<boolean> {
  await queueEmail(ports, billing, e)
  return deliver(ports, billing, e.id)
}

/** The cron: send every open email (oldest first, 50 a run), then forget old sent ones. */
export async function deliverPending(ports: OutboxPorts, billing: BillingPort, now: number): Promise<void> {
  for (const id of await billing.contracts.dueEmails(now - CLAIM_MS, 50)) await deliver(ports, billing, id)
  await billing.contracts.pruneEmails(now - KEEP_MS)
}
