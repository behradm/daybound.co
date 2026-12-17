/**
 * Cancellations (§ 312k BGB) and withdrawals (§ 356a BGB) through the public
 * forms (pt9), in two steps (Behrad 17.12.2026: "you insert your email, you
 * go to your inbox, confirm or keep"):
 *
 *   1. `requestDeclaration`: the address is stored with a single-use link's
 *      hash, and the link goes to that address only — or, when it has no
 *      plan, an email saying so. Nothing changes on any plan. The page the
 *      visitor sees is the same either way.
 *   2. `processDeclaration`, after the button on the confirmation page the
 *      link opens: the declaration is stored as typed, the account's plan is
 *      READ BACK from Stripe, and only then:
 *        - a cancellation sets the plan to end at the end of the paid period
 *          (or on a later day asked for), which "Keep my plan" undoes;
 *        - a withdrawal within 14 days of the order ends the plan now and
 *          refunds what was paid; a later one is an ordinary cancellation;
 *        - the receipt goes to the same address; anything that no longer
 *          matched, or failed, goes to SUPPORT_EMAIL for a person.
 */

import { isEntitledStatus, formatMoney } from '../core/domain/billing.js'
import {
  addMonths,
  endOfDayBerlin,
  partRefund as computePartRefund,
  partRefundEmail,
  type PartRefund,
  noPlanEmail,
  receiptEmail,
  requestLinkEmail,
  REQUEST_TTL_DAYS,
  supportForwardEmail,
  withdrawalDeadline,
  withinWithdrawalPeriod,
  CANCEL_PATH,
  WITHDRAW_PATH,
  type Declaration,
  type DeclarationInput,
  type DeclarationKind,
  type Seller,
} from '../core/domain/contracts.js'
import type { EnginePorts } from '../ports.js'
import { syncSubscription, type BillingPort } from './billing-service.js'
import type { PaidInvoice, StripeSubscription } from './stripe.js'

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

/**
 * Set the plan to end: at the period end, or on a later wished day. With
 * `notice` (a renewed yearly plan, see `renewedYearly`): one month after
 * `notice.from`, or a later wished day — whichever is later — when that is
 * before the period ends. Returns the end and whether anything changed.
 */
async function scheduleEnd(
  billing: BillingPort,
  sub: StripeSubscription,
  wishedEnd: string | null,
  notice?: { from: number } | null,
): Promise<{ endsAt: number | null; changed: boolean }> {
  const pe = periodEnd(sub)
  const wished = wishedEnd && wishedEnd !== 'earliest' ? endOfDayBerlin(wishedEnd) : null
  let target: 'period_end' | number = wished && pe && wished > pe ? Math.floor(wished / 1000) : 'period_end'
  let early = false
  if (notice && pe) {
    const at = Math.max(addMonths(notice.from, 1), wished ?? 0)
    if (at < pe) [target, early] = [Math.floor(at / 1000), true]
  }
  const existing = sub.cancel_at ? sub.cancel_at * 1000 : null
  // Already ending by then: nothing to change (an earlier end stays — it is the customer's).
  const covered = target === 'period_end' ? pe != null && existing! <= pe : early ? existing! <= target * 1000 : existing === target * 1000
  if (existing != null && covered) {
    return { endsAt: existing, changed: false }
  }
  // The mark tells the webhook this end is Daybound's own (`handleOutsideCancellation`).
  const mark = target === 'period_end' ? (pe ? String(Math.floor(pe / 1000)) : undefined) : String(target)
  const updated = await billing.stripe.scheduleCancel(sub.id, target, mark)
  return { endsAt: updated.cancel_at ? updated.cancel_at * 1000 : target === 'period_end' ? pe : target * 1000, changed: true }
}

/**
 * A yearly plan that has renewed at least once (the terms' one-month notice
 * then applies): its current yearly period started after the first paid one
 * — the trial's end, or the start — AND was paid by a renewal invoice
 * (`subscription_cycle`, created in this period). Returns that invoice and
 * the period, or null. Seat changes (`subscription_update`) never count.
 */
export async function renewedYearly(
  billing: BillingPort,
  sub: StripeSubscription,
): Promise<{ invoice: PaidInvoice; periodStart: number; periodEnd: number } | null> {
  const item = sub.items?.data?.[0]
  if (item?.price?.recurring?.interval !== 'year') return null
  const start = item.current_period_start
  const end = item.current_period_end
  if (!start || !end) return null
  const firstPaid = Math.max(sub.start_date ?? sub.created ?? 0, sub.trial_end ?? 0)
  if (start <= firstPaid + 86_400) return null
  const invoice = (await billing.stripe.listPaidInvoices(sub.id)).find(
    (i) => i.billing_reason === 'subscription_cycle' && i.amount_paid > 0 && i.created >= start - 86_400,
  )
  return invoice ? { invoice, periodStart: start * 1000, periodEnd: end * 1000 } : null
}

/** Where an address stands for these forms: its account, when that account pays for a plan of its own. */
async function accountWithPlan(ports: EnginePorts, billing: BillingPort, email: string): Promise<{ id: string; email: string } | null> {
  const user = await ports.repositories({ consistency: 'bookmark' }).users.byEmail(email)
  if (!user) return null
  const record = await billing.store.get(user.id)
  return record?.subscriptionId && isEntitledStatus(record.status) ? { id: user.id, email: user.email } : null
}

/**
 * Step 1. Store the request and email the address: the confirm / keep link
 * when it has a plan, otherwise "no plan found". Changes nothing on any plan.
 * Throws only when the request cannot be stored.
 */
export async function requestDeclaration(ports: EnginePorts, billing: BillingPort, kind: DeclarationKind, email: string): Promise<void> {
  const now = ports.clock.now()
  const seller = sellerFrom(ports.config)
  const account = await accountWithPlan(ports, billing, email).catch((err) => {
    console.error('[daybound] contract request: account lookup failed; sending the link anyway', err)
    return { id: '', email } // the confirmation step checks again and forwards to support if needed
  })
  const id = `req_${ports.crypto.randomToken(12)}`
  const secret = ports.crypto.randomToken(32)
  const expiresAt = now + REQUEST_TTL_DAYS * 86_400_000
  await billing.contracts.createRequest({
    id,
    kind,
    email,
    requestedAt: now,
    expiresAt,
    tokenHash: await ports.crypto.hash(secret),
    status: account ? 'pending' : 'no_plan',
    matchedUserId: account?.id || null,
    decidedAt: null,
    declarationId: null,
  })
  const base = `${ports.config.baseUrl.replace(/\/$/, '')}${kind === 'cancel' ? CANCEL_PATH : WITHDRAW_PATH}/confirm?t=${encodeURIComponent(`${id}.${secret}`)}`
  const content = account
    ? requestLinkEmail(kind, seller, { confirm: base, keep: `${base}&keep=1` }, now, expiresAt)
    : noPlanEmail(kind, seller, email, now)
  try {
    await ports.email.send({ to: email, ...content })
  } catch (err) {
    console.error(`[daybound] contract request ${id}: email failed`, err)
  }
}

/** The request a link names, when the link's secret matches. Expiry and use are checked by the caller. */
export async function requestFromLink(ports: EnginePorts, billing: BillingPort, token: string) {
  const dot = token.indexOf('.')
  if (dot <= 0) return null
  const request = await billing.contracts.request(token.slice(0, dot))
  if (!request) return null
  return (await ports.crypto.hash(token.slice(dot + 1))) === request.tokenHash ? request : null
}

export interface ProcessResult {
  declaration: Declaration
  emailsSent: number
}

/**
 * Step 2: the button on the confirmation page was pressed. `startedAt` is
 * when the person asked in step 1: a withdrawal asked for in time stays in
 * time, however long the email took to be opened.
 */
export async function processDeclaration(
  ports: EnginePorts,
  billing: BillingPort,
  input: DeclarationInput,
  from: { requestId: string; startedAt: number },
): Promise<ProcessResult> {
  const now = ports.clock.now()
  const seller = sellerFrom(ports.config)
  const d: Declaration = {
    ...input,
    id: `decl_${ports.crypto.randomToken(12)}`,
    requestId: from.requestId,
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
  let part: PartRefund | null = null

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
      const madeAt = (sub.created ?? 0) * 1000
      if (input.kind === 'withdraw' && sub.created && withinWithdrawalPeriod(madeAt, Math.min(from.startedAt, now))) {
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
        // A renewed yearly plan, cancelled the ordinary way (a late withdrawal is one): one month's notice.
        const ordinary = input.kind === 'withdraw' || input.cancelType !== 'extraordinary'
        const renewal = ordinary ? await renewedYearly(billing, sub) : null
        const end = await scheduleEnd(billing, sub, input.kind === 'cancel' ? input.wishedEnd : 'earliest', renewal ? { from: now } : null)
        d.endsAt = end.endsAt
        d.outcome = input.kind === 'withdraw' ? 'late_withdrawal' : end.changed ? 'scheduled' : 'already_scheduled'
        const item = sub.items?.data?.[0]
        if (renewal && end.changed && d.endsAt && d.endsAt < renewal.periodEnd && item?.price?.unit_amount != null) {
          part = computePartRefund({
            invoiceId: renewal.invoice.id,
            invoicePaidMinor: renewal.invoice.amount_paid,
            currency: item.price.currency,
            seats: item.quantity ?? 1,
            unitMinor: item.price.unit_amount,
            endsAt: d.endsAt,
            periodEnd: renewal.periodEnd,
          })
        }
        if (trial && sub.trial_end && d.endsAt && d.endsAt > sub.trial_end * 1000) trial = false
        if (input.kind === 'cancel' && input.cancelType === 'extraordinary') {
          forward.push('extraordinary cancellation: check the reason; the plan is set to end at the end of the paid period as a safeguard, end it earlier and refund the rest if the reason holds')
        }
      }
      await syncSubscription(billing, sub.id, ports.clock.now(), user.id, ports).catch((err) =>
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
  await send(d.email, receiptEmail(d, seller, { trial, deadline, refundText, partRefund: part }), d.name)
  if (part) await send(seller.supportEmail, partRefundEmail(d, part))
  if (forward.length) await send(seller.supportEmail, supportForwardEmail(d, seller, forward.join('; ')))
  return { declaration: d, emailsSent }
}

// ---------------------------------------------------------------------------
// One cancellation rule for every way a plan can be set to end
// ---------------------------------------------------------------------------

/**
 * A cancellation Daybound did not make — the Stripe customer portal ("Manage
 * billing"), or someone in the Stripe Dashboard — seen in a
 * `customer.subscription.updated` webhook. For a yearly plan that has
 * already renewed, the same rule as the cancel form applies: the plan ends
 * one month after the cancellation (an earlier end someone set is kept),
 * support gets "Refund by hand: €X" with the calculation, and the customer
 * gets the confirmation saying so. Recorded as a declaration (proof), once
 * per subscription year: the declaration id is the claim, and an
 * unfinished one is finished on Stripe's retry. Daybound's own
 * cancellations carry `metadata.daybound_cancel` = their `cancel_at` and
 * are left alone. Re-reads Stripe; throws on failure so the webhook retries.
 * Returns whether it acted.
 */
export async function handleOutsideCancellation(ports: EnginePorts, billing: BillingPort, subscriptionId: string): Promise<boolean> {
  const sub = await billing.stripe.getSubscription(subscriptionId)
  if (!isEntitledStatus(sub.status) || sub.cancel_at == null) return false
  const pe = periodEnd(sub)
  if (!pe || sub.cancel_at * 1000 > pe + 86_400_000) return false // ends after this year: not an end of the contract now
  const id = `decl_stripe_${sub.id}_${Math.floor(pe / 1000)}`
  const prior = await billing.contracts.declaration(id)
  if (prior && prior.outcome !== 'received') return false
  if (!prior && sub.metadata?.['daybound_cancel'] === String(sub.cancel_at)) return false
  const renewal = await renewedYearly(billing, sub)
  if (!renewal) return false
  const userId = sub.metadata?.['daybound_user_id'] || (await billing.store.bySubscription(sub.id))?.userId
  const user = userId ? await ports.repositories({ consistency: 'bookmark' }).users.byId(userId) : null
  if (!user) return false

  const now = ports.clock.now()
  const d: Declaration = prior ?? {
    id,
    requestId: null,
    kind: 'cancel',
    receivedAt: now,
    name: user.name || user.email,
    email: user.email,
    contract: 'Daybound plan (cancelled in Stripe: customer portal or Dashboard)',
    cancelType: 'ordinary',
    reason: null,
    wishedEnd: 'earliest',
    matchedUserId: user.id,
    subscriptionId: sub.id,
    outcome: 'received',
    endsAt: null,
    refundedMinor: null,
  }
  if (!prior && !(await billing.contracts.saveDeclaration(d))) return false // another delivery has it
  d.matchedUserId = user.id
  d.subscriptionId = sub.id

  const noticeEnd = addMonths(d.receivedAt, 1)
  let endsAt = sub.cancel_at * 1000
  if (endsAt > noticeEnd && noticeEnd < pe) {
    const at = Math.floor(noticeEnd / 1000)
    const updated = await billing.stripe.scheduleCancel(sub.id, at, String(at))
    endsAt = updated.cancel_at ? updated.cancel_at * 1000 : at * 1000
  }
  d.endsAt = endsAt
  d.outcome = 'scheduled'
  const item = sub.items?.data?.[0]
  const part =
    endsAt < renewal.periodEnd && item?.price?.unit_amount != null
      ? computePartRefund({
          invoiceId: renewal.invoice.id,
          invoicePaidMinor: renewal.invoice.amount_paid,
          currency: item.price.currency,
          seats: item.quantity ?? 1,
          unitMinor: item.price.unit_amount,
          endsAt,
          periodEnd: renewal.periodEnd,
        })
      : null
  await syncSubscription(billing, sub.id, ports.clock.now(), user.id, ports).catch((err) =>
    console.error(`[daybound] outside cancellation ${id}: could not re-read the subscription`, err),
  )
  await billing.contracts.updateDeclaration(d.id, {
    outcome: d.outcome,
    matchedUserId: d.matchedUserId,
    subscriptionId: d.subscriptionId,
    endsAt: d.endsAt,
    refundedMinor: null,
    processedAt: ports.clock.now(),
  })
  const seller = sellerFrom(ports.config)
  const send = async (to: string, content: { subject: string; text: string; html: string }, toName?: string) =>
    ports.email
      .send({ to, ...(toName ? { toName } : {}), ...content })
      .catch((err) => console.error(`[daybound] outside cancellation ${id}: email failed`, err))
  await send(d.email, receiptEmail(d, seller, { trial: false, partRefund: part }), d.name)
  if (part) await send(seller.supportEmail, partRefundEmail(d, part))
  return true
}
