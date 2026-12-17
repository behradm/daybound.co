/**
 * Who may use Daybound, and who may be booked (pt9). In the core so every
 * place that decides a booking's hosts — the resolver, the commit, a host
 * change on an existing booking — applies the one rule without depending on
 * an adapter. Reads only the billing port (settings + store).
 */

import { isEntitledStatus, isExempt, type BillingStanding } from './billing.js'
import type { HostGate } from './hosts.js'
import type { EnginePorts } from '../../ports.js'

type BillingPort = NonNullable<EnginePorts['billing']>
type Person = { id: string; email: string }

/** Where this person stands — see `BillingStanding` in core/domain/billing.ts. */
export async function standingFor(billing: BillingPort | undefined, person: Person): Promise<BillingStanding> {
  if (!billing?.settings.enabled) return { kind: 'off' }
  if (isExempt(billing.settings, person.email)) return { kind: 'exempt' }
  const record = await billing.store.get(person.id)
  if (record && isEntitledStatus(record.status)) return { kind: 'paying', record }
  const payer = await billing.store.coveringPayer(person.id)
  if (payer) return { kind: 'covered', by: { name: payer.name, email: payer.email, teamName: payer.teamName } }
  return { kind: 'none', record }
}

/**
 * Who may be booked (pt9, Behrad's rule): a person who is exempt, pays, or
 * is covered by a PAYING manager of one of their teams. Being exempt covers
 * only that person, never their teammates. `undefined` with billing off:
 * everyone may be booked. Answers are kept for the life of the gate (one
 * request), so a page asking about the same person twice reads D1 once.
 */
export function hostGate(billing: BillingPort | undefined): HostGate | undefined {
  if (!billing?.settings.enabled) return undefined
  const seen = new Map<string, Promise<boolean>>()
  return (user) => {
    let answer = seen.get(user.id)
    if (!answer) {
      answer = standingFor(billing, { id: user.id, email: user.email }).then((s) => s.kind !== 'none')
      seen.set(user.id, answer)
    }
    return answer
  }
}

