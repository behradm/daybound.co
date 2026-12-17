/**
 * Processing a cancellation (§ 312k BGB) or withdrawal (§ 356a BGB) sent
 * through the public forms (pt9). Nobody signs in, so nothing in the form is
 * trusted beyond the address it names:
 *
 *   - the declaration is stored first, as typed, with the time it arrived;
 *   - the address is matched to an account, and that account's plan is
 *     READ BACK from Stripe before anything changes;
 *   - a cancellation only ever sets the plan to end at the end of the paid
 *     period (or on a later day the person asked for), which the account
 *     owner can undo with "Keep my plan";
 *   - a withdrawal within 14 days of the order ends the plan now and refunds
 *     what was paid (nothing, during the trial); a later one is treated as an
 *     ordinary cancellation;
 *   - the address given always gets the receipt; the account's own address
 *     gets a notice with the way back whenever its plan was changed; anything
 *     that did not match, or failed, goes to SUPPORT_EMAIL for a person.
 *
 * The page the visitor sees afterwards is the same whatever happened here,
 * so the form never tells a stranger whether an address has an account.
 */

import { isEntitledStatus, formatMoney } from '../core/domain/billing.js'
import {
  endOfDayBerlin,
  ownerNoticeEmail,
  receiptEmail,
  supportForwardEmail,
  withdrawalDeadline,
  withinWithdrawalPeriod,
  type Declaration,
  type DeclarationInput,
  type Seller,
} from '../core/domain/contracts.js'
import type { EnginePorts } from '../ports.js'
import { syncSubscription, type BillingPort } from './billing-service.js'
import type { StripeSubscription } from './stripe.js'

export function sellerFrom(config: EnginePorts['config']): Seller {
  return {
    brandName: config.brandName,
    operator: config.legalOperator ?? config.brandName,
    address: config.legalDetails?.address ?? [],
    supportEmail: config.supportEmail,
    baseUrl: config.baseUrl,
  }
}

function periodEnd(sub: StripeSubscription): number | null {
  const end = sub.items?.data?.[0]?.current_period_end
  return end ? end * 1000 : sub.trial_end ? sub.trial_end * 1000 : null
}

/** Set the plan to end: at the period end, or on a later wished day. Returns the end and whether anything changed. */
async function scheduleEnd(billing: BillingPort, sub: StripeSubscription, wishedEnd: string | null): Promise<{ endsAt: number | null; changed: boolean }> {
  const pe = periodEnd(sub)
  const wished = wishedEnd && wishedEnd !== 'earliest' ? endOfDayBerlin(wishedEnd) : null
  const target: 'period_end' | number = wished && pe && wished > pe ? Math.floor(wished / 1000) : 'period_end'
  const existing = sub.cancel_at ? sub.cancel_at * 1000 : null
  if (existing != null && (target === 'period_end' ? pe != null && existing <= pe : existing === target * 1000)) {
    return { endsAt: existing, changed: false }
  }
  const updated = await billing.stripe.scheduleCancel(sub.id, target)
  return { endsAt: updated.cancel_at ? updated.cancel_at * 1000 : target === 'period_end' ? pe : target * 1000, changed: true }
}

export interface ProcessResult {
  declaration: Declaration
  emailsSent: number
}

export async function processDeclaration(ports: EnginePorts, billing: BillingPort, input: DeclarationInput): Promise<ProcessResult> {
  const now = ports.clock.now()
  const seller = sellerFrom(ports.config)
  const d: Declaration = {
    ...input,
    id: `decl_${ports.crypto.randomToken(12)}`,
    receivedAt: now,
    matchedUserId: null,
    subscriptionId: null,
    outcome: 'received',
    endsAt: null,
    refundedMinor: null,
  }
  // Proof first: whatever fails afterwards, the declaration and its time are kept.
  await billing.contracts.saveDeclaration(d)

  const forward: string[] = []
  let trial = false
  let deadline: number | null = null
  let refundText: string | null = null
  let ownerEmail: string | null = null

  try {
    const user = await ports.repositories({ consistency: 'bookmark' }).users.byEmail(input.email)
    const record = user ? await billing.store.get(user.id) : null
    const sub = record?.subscriptionId ? await billing.stripe.getSubscription(record.subscriptionId) : null
    if (!user || !sub || !isEntitledStatus(sub.status)) {
      d.outcome = 'manual'
      forward.push(user ? 'the account has no running plan in Stripe' : 'no account has this email address')
    } else {
      d.matchedUserId = user.id
      d.subscriptionId = sub.id
      ownerEmail = user.email
      const madeAt = (sub.created ?? 0) * 1000
      if (input.kind === 'withdraw' && sub.created && withinWithdrawalPeriod(madeAt, now)) {
        await billing.stripe.cancelSubscription(sub.id)
        d.outcome = 'withdrawn'
        d.endsAt = now
        try {
          const refund = await billing.stripe.refundSubscription(sub.id, `daybound-withdrawal:${d.id}`)
          d.refundedMinor = refund.refundedMinor
          refundText =
            refund.refundedMinor > 0
              ? `We have refunded ${formatMoney(refund.refundedMinor, refund.currency ?? 'eur')} to the card you paid with. It can take up to 10 days to show on your statement.`
              : 'You had not paid anything yet, so there is nothing to refund.'
        } catch (err) {
          console.error(`[daybound] withdrawal ${d.id}: refund failed`, err)
          refundText = 'We will refund everything you paid to the card you paid with, within 14 days.'
          forward.push('the plan was ended, but the automatic refund failed: refund every paid invoice of this subscription by hand')
        }
      } else {
        if (input.kind === 'withdraw') deadline = sub.created ? withdrawalDeadline(madeAt) : null
        trial = sub.status === 'trialing'
        const end = await scheduleEnd(billing, sub, input.kind === 'cancel' ? input.wishedEnd : 'earliest')
        d.endsAt = end.endsAt
        d.outcome = input.kind === 'withdraw' ? 'late_withdrawal' : end.changed ? 'scheduled' : 'already_scheduled'
        if (trial && sub.trial_end && d.endsAt && d.endsAt > sub.trial_end * 1000) trial = false
        if (input.kind === 'cancel' && input.cancelType === 'extraordinary') {
          forward.push('extraordinary cancellation: check the reason; the plan is set to end at the end of the paid period as a safeguard, end it earlier and refund the rest if the reason holds')
        }
      }
      await syncSubscription(billing, sub.id, ports.clock.now(), user.id).catch((err) =>
        console.error(`[daybound] declaration ${d.id}: could not re-read the subscription`, err),
      )
    }
  } catch (err) {
    console.error(`[daybound] declaration ${d.id} could not be processed automatically`, err)
    if (d.outcome !== 'withdrawn') d.outcome = 'manual'
    forward.push(`an automatic step failed (${err instanceof Error ? err.message.slice(0, 200) : 'unknown error'})`)
  }

  await billing.contracts.updateDeclaration(d.id, {
    outcome: d.outcome,
    matchedUserId: d.matchedUserId,
    subscriptionId: d.subscriptionId,
    endsAt: d.endsAt,
    refundedMinor: d.refundedMinor,
    processedAt: ports.clock.now(),
  })

  // Emails last, each on its own: one failing must not stop the others.
  let emailsSent = 0
  const send = async (to: string, content: { subject: string; text: string; html: string }, toName?: string) => {
    try {
      await ports.email.send({ to, ...(toName ? { toName } : {}), ...content })
      emailsSent++
    } catch (err) {
      console.error(`[daybound] declaration ${d.id}: email to ${to === seller.supportEmail ? 'support' : 'the customer'} failed`, err)
    }
  }
  await send(d.email, receiptEmail(d, seller, { trial, deadline, refundText }), d.name)
  if (ownerEmail && (d.outcome === 'scheduled' || d.outcome === 'withdrawn' || d.outcome === 'late_withdrawal')) {
    await send(ownerEmail, ownerNoticeEmail(d, seller, { trial }))
  }
  if (forward.length) await send(seller.supportEmail, supportForwardEmail(d, seller, forward.join('; ')))
  return { declaration: d, emailsSent }
}
