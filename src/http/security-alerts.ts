/**
 * "Was this you?" emails to the account owner when a way into the account
 * changes: a passkey added or removed, an API key created, an app connected
 * (core/email-templates.ts `accountChangeEmail` has the words).
 *
 * Sent through the queue, the same path as every other transactional email,
 * so a slow or failing mail provider retries there and never fails or slows
 * the change itself. A queue that refuses the message is logged and the
 * change still stands: the alert is a notice, not a gate.
 */

import type { EnginePorts } from '../ports.js'
import type { User } from '../core/domain/types.js'
import { describeUserAgent } from '../core/domain/auth-service.js'
import { accountChangeEmail, type AccountChange } from '../core/email-templates.js'

export async function sendAccountChangeAlert(
  ports: EnginePorts,
  user: User,
  change: AccountChange,
  detail: { name: string; access?: string; userAgent: string | null | undefined },
): Promise<void> {
  const mail = accountChangeEmail({
    brandName: ports.config.brandName,
    ...(ports.config.supportEmail ? { supportEmail: ports.config.supportEmail } : {}),
    change,
    name: detail.name,
    ...(detail.access ? { access: detail.access } : {}),
    at: ports.clock.now(),
    tz: user.tz,
    device: describeUserAgent(detail.userAgent),
    settingsUrl: `${ports.config.baseUrl.replace(/\/+$/, '')}/dashboard/settings#account`,
  })
  try {
    await ports.queue.send({
      kind: 'email',
      message: { to: user.email, toName: user.name, subject: mail.subject, html: mail.html, text: mail.text },
    })
  } catch (err) {
    console.error(`[punctual] account alert (${change}) for ${user.id} could not be queued`, err)
  }
}

/** "read" or "read and write", from a key's or grant's scopes. */
export function accessWords(scopes: readonly string[]): string {
  return scopes.includes('write') ? 'read and write' : 'read'
}
