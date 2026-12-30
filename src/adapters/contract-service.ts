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
 *
 * This is the ONLY way a customer cancels (pt9, Codex round 3): the Stripe
 * customer portal has no cancel button, and Settings → Billing → "Cancel
 * plan" sends the same inbox link to the account's own address. An end set anywhere else (the
 * Stripe Dashboard, the API, an old portal page) is never changed by
 * Daybound: support gets an alert to check the refund (`alertOutsideEnd`).
 * Every email here is stored before it is sent and retried by the cron
 * (`outbox.ts`).
 */

import { isEntitledStatus, formatMoney } from '../core/domain/billing.js'
import {
  addMonths,
  endOfDayBerlin,
  outsideEndEmail,
  partRefund as computePartRefund,
  partRefundEmail,
  type PaidPeriod,
  type PartRefund,
  noPlanEmail,
  receiptEmail,
  requestLinkEmail,
  REQUEST_TTL_DAYS,
  supportForwardEmail,
  unfinishedDeclarationEmail,
  unusedRefund,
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
import { syncSubscription, type BillingPort, type StripeEvent } from './billing-service.js'
import { deliver, queueEmail, sendDurably, type OutboxEmail } from './outbox.js'
import { DAYBOUND_CANCEL_COMMENT, type StripeSubscription } from './stripe.js'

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
 * before `notice.paidThrough` (the paid year's end, from its invoice).
 * Returns the end and whether anything changed.
 */
async function scheduleEnd(
  billing: BillingPort,
  sub: StripeSubscription,
  wishedEnd: string | null,
  notice?: { from: number; paidThrough: number } | null,
): Promise<{ endsAt: number | null; changed: boolean }> {
  const pe = notice?.paidThrough ?? periodEnd(sub)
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
  // The mark tells the webhook this end is Daybound's own (`alertOutsideEnd`).
  const mark = target === 'period_end' ? (pe ? String(Math.floor(pe / 1000)) : undefined) : String(target)
  const updated = await billing.stripe.scheduleCancel(sub.id, target, mark)
  return { endsAt: updated.cancel_at ? updated.cancel_at * 1000 : target === 'period_end' ? pe : target * 1000, changed: true }
}

/**
 * The period the subscription last paid for: its newest paid invoice that
 * starts or renews it (`subscription_create` / `subscription_cycle`, money
 * taken), with the service period from the invoice's own line. That end is
 * the ORIGINAL paid-through date: a `cancel_at` set later shortens only the
 * subscription's `current_period_end`, never a paid invoice. Seat changes
 * (`subscription_update`) never count. Null when nothing was paid.
 */
export async function paidPeriod(billing: BillingPort, subscriptionId: string): Promise<(PaidPeriod & { cycle: boolean }) | null> {
  const inv = (await billing.stripe.listPaidInvoices(subscriptionId))
    .filter((i) => (i.billing_reason === 'subscription_cycle' || i.billing_reason === 'subscription_create') && i.amount_paid > 0 && i.period_end && i.period_start)
    .sort((a, b) => b.period_end! - a.period_end!)[0]
  if (!inv) return null
  return {
    invoiceId: inv.id,
    amountPaidMinor: inv.amount_paid,
    currency: inv.currency,
    periodStart: inv.period_start! * 1000,
    periodEnd: inv.period_end! * 1000,
    cycle: inv.billing_reason === 'subscription_cycle',
  }
}

/**
 * A yearly plan that has renewed at least once (the terms' one-month notice
 * then applies), with its paid year still running at `now`: the year was
 * paid by a renewal invoice (`subscription_cycle`) whose period starts after
 * the first paid one (the trial's end, or the start). Returns that period,
 * or null.
 */
export async function renewedYearly(billing: BillingPort, sub: StripeSubscription, now: number): Promise<PaidPeriod | null> {
  if (sub.items?.data?.[0]?.price?.recurring?.interval !== 'year') return null
  const paid = await paidPeriod(billing, sub.id)
  if (!paid?.cycle || paid.periodEnd <= now) return null
  const firstPaid = Math.max(sub.start_date ?? sub.created ?? 0, sub.trial_end ?? 0) * 1000
  return paid.periodStart > firstPaid + 86_400_000 ? paid : null
}

/** Where an address stands for these forms: its account, when that account pays for a plan of its own. */
async function accountWithPlan(ports: EnginePorts, billing: BillingPort, email: string): Promise<{ id: string; email: string } | null> {
  const user = await ports.repositories({ consistency: 'bookmark' }).users.byEmail(email)
  if (!user) return null
  const record = await billing.store.get(user.id)
  return record?.subscriptionId && isEntitledStatus(record.status) ? { id: user.id, email: user.email } : null
}

/** Store a request with a fresh single-use link ('no_plan' when `account` is null); returns the confirm link's path and query. */
async function newRequest(
  ports: EnginePorts,
  billing: BillingPort,
  kind: DeclarationKind,
  email: string,
  account: { id: string } | null,
): Promise<{ id: string; link: string; expiresAt: number }> {
  const now = ports.clock.now()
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
  return { id, link: `${kind === 'cancel' ? CANCEL_PATH : WITHDRAW_PATH}/confirm?t=${encodeURIComponent(`${id}.${secret}`)}`, expiresAt }
}

/**
 * Step 1. Store the request and email the address: the confirm / keep link
 * when it has a plan, otherwise "no plan found". Changes nothing on any plan.
 * Throws only when the request cannot be stored. (This email is sent
 * directly, not stored: it carries the link's secret, which is never
 * stored; a lost one is asked for again on the same form.)
 */
export async function requestDeclaration(ports: EnginePorts, billing: BillingPort, kind: DeclarationKind, email: string): Promise<void> {
  const seller = sellerFrom(ports.config)
  const account = await accountWithPlan(ports, billing, email).catch((err) => {
    console.error('[daybound] contract request: account lookup failed; sending the link anyway', err)
    return { id: '', email } // the confirmation step checks again and forwards to support if needed
  })
  const req = await newRequest(ports, billing, kind, email, account)
  const now = ports.clock.now()
  const base = `${ports.config.baseUrl.replace(/\/$/, '')}${req.link}`
  const content = account
    ? requestLinkEmail(kind, seller, { confirm: base, keep: `${base}&keep=1` }, now, req.expiresAt)
    : noPlanEmail(kind, seller, email, now)
  try {
    await ports.email.send({ to: email, ...content })
  } catch (err) {
    console.error(`[daybound] contract request ${req.id}: email failed`, err)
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
 *
 * Durable order: the declaration is stored first (proof); after the Stripe
 * steps its emails are STORED, then the outcome is written, then the emails
 * are sent (the cron re-sends any that fail). Should anything stop the run
 * in between, the declaration stays 'received' and the cron tells support
 * (`alertUnfinished`).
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
        await billing.stripe.cancelSubscription(sub.id, 'withdrawal')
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
        const renewal = ordinary ? await renewedYearly(billing, sub, now) : null
        const end = await scheduleEnd(
          billing,
          sub,
          input.kind === 'cancel' ? input.wishedEnd : 'earliest',
          renewal ? { from: now, paidThrough: renewal.periodEnd } : null,
        )
        d.endsAt = end.endsAt
        d.outcome = input.kind === 'withdraw' ? 'late_withdrawal' : end.changed ? 'scheduled' : 'already_scheduled'
        const item = sub.items?.data?.[0]
        if (renewal && end.changed && d.endsAt && d.endsAt < renewal.periodEnd && item?.price?.unit_amount != null) {
          part = computePartRefund({
            invoiceId: renewal.invoiceId,
            invoicePaidMinor: renewal.amountPaidMinor,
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

  const emails: OutboxEmail[] = [
    { id: `${d.id}:receipt`, kind: 'declaration_receipt', to: d.email, toName: d.name, content: receiptEmail(d, seller, { trial, deadline, refundText, partRefund: part }) },
  ]
  if (part) emails.push({ id: `${d.id}:refund`, kind: 'refund_by_hand', to: seller.supportEmail, content: partRefundEmail(d, part) })
  if (forward.length) emails.push({ id: `${d.id}:forward`, kind: 'declaration_forward', to: seller.supportEmail, content: supportForwardEmail(d, seller, forward.join('; ')) })
  for (const e of emails) await queueEmail(ports, billing, e)

  await billing.contracts.updateDeclaration(d.id, {
    outcome: d.outcome,
    matchedUserId: d.matchedUserId,
    subscriptionId: d.subscriptionId,
    endsAt: d.endsAt,
    refundedMinor: d.refundedMinor,
    processedAt: ports.clock.now(),
  })

  let emailsSent = 0
  for (const e of emails) if (await deliver(ports, billing, e.id)) emailsSent++
  return { declaration: d, emailsSent }
}

/**
 * The cron: a confirmed declaration still 'received' 15 minutes on was
 * stopped mid-way (a crash, a database error): support is told once (the
 * email's id is the declaration's). Looks back 14 days, inside the 30 days
 * sent emails are kept, so it is never told twice.
 */
export async function alertUnfinished(ports: EnginePorts, billing: BillingPort, now: number): Promise<void> {
  for (const d of await billing.contracts.unfinishedDeclarations(now - 14 * 86_400_000, now - 15 * 60_000)) {
    await sendDurably(ports, billing, { id: `${d.id}:unfinished`, kind: 'declaration_unfinished', to: ports.config.supportEmail, content: unfinishedDeclarationEmail(d) })
  }
}

// ---------------------------------------------------------------------------
// Plans ended outside Daybound: an alert, nothing changed
// ---------------------------------------------------------------------------

/**
 * A Stripe webhook showing a plan Daybound did not end itself being set to
 * end (`customer.subscription.updated` whose `cancel_at` just changed to a
 * date) or cancelled at once (`customer.subscription.deleted`, not at a
 * date set earlier). Daybound's own ends are told apart by what it wrote in
 * the same Stripe call: `metadata.daybound_cancel` = the `cancel_at` it set,
 * or `cancellation_details.comment` "daybound:…" on an immediate cancel.
 * Stripe's own ends for non-payment are not cancellations and are skipped.
 *
 * Support gets "Plan ended outside Daybound — check refund: €X", worked out
 * from the ORIGINAL paid-through date (the paying invoice's period). The
 * plan's end date is never changed here. The alert's id is the subscription
 * and the Stripe event: each new end (cancel → keep → cancel) gets its own
 * alert, and a retried delivery stores it once. Decides from the event's own
 * snapshot (a later change has its own event). Throws when the alert cannot
 * be stored, so Stripe retries. Returns whether an alert was stored.
 */
export async function alertOutsideEnd(ports: EnginePorts, billing: BillingPort, event: StripeEvent): Promise<boolean> {
  const sub = event.data?.object as Partial<StripeSubscription> | undefined
  if (!sub || typeof sub.id !== 'string' || !sub.id.startsWith('sub_')) return false
  let endsAt: number
  let how: 'set' | 'now'
  if (event.type === 'customer.subscription.updated') {
    const before = event.data.previous_attributes ?? {}
    if (sub.cancel_at == null || !('cancel_at' in before)) return false // no new end in this change
    if (!isEntitledStatus(String(sub.status))) return false
    if (sub.metadata?.['daybound_cancel'] === String(sub.cancel_at)) return false // Daybound's own
    endsAt = sub.cancel_at * 1000
    how = 'set'
  } else if (event.type === 'customer.subscription.deleted') {
    const details = sub.cancellation_details ?? null
    if (details?.comment?.startsWith(DAYBOUND_CANCEL_COMMENT)) return false // Daybound's own, cancelled at once
    if (details?.reason === 'payment_failed' || details?.reason === 'payment_disputed') return false // Stripe ended it for not being paid
    const ended = sub.ended_at ?? sub.canceled_at ?? null
    if (!ended) return false
    // Daybound's own end date reached (its mark stays until "Keep my plan"), however long after it was set
    // and however late Stripe ran it. Ending BEFORE that date was someone else's doing.
    const mark = Number(sub.metadata?.['daybound_cancel'])
    if (Number.isFinite(mark) && mark > 0 && ended >= mark - 60) return false
    // Reached a date set earlier: that end was alerted (or was Daybound's) when it was set.
    if (sub.canceled_at && ended - sub.canceled_at > 3600) return false
    endsAt = ended * 1000
    how = 'now'
  } else {
    return false
  }

  // The Stripe account may be shared with other products, and Stripe sends
  // their events here too: only a subscription tied to a Daybound account counts.
  const userId = sub.metadata?.['daybound_user_id'] || (await billing.store.bySubscription(sub.id))?.userId || null
  if (!userId) return false

  const paid = await paidPeriod(billing, sub.id)
  const item = sub.items?.data?.[0]
  const user = await ports.repositories({ consistency: 'bookmark' }).users.byId(userId)
  const firstPaid = Math.max(sub.start_date ?? sub.created ?? 0, sub.trial_end ?? 0) * 1000
  const content = outsideEndEmail({
    subscriptionId: sub.id,
    eventId: event.id,
    customer: user ? { name: user.name || user.email, email: user.email } : null,
    how,
    endsAt,
    observedAt: ports.clock.now(),
    renewedYearly: item?.price?.recurring?.interval === 'year' && !!paid?.cycle && paid.periodStart > firstPaid + 86_400_000,
    paid,
    refund: unusedRefund(paid, endsAt, { interval: item?.price?.recurring?.interval ?? null, seats: item?.quantity ?? 1, unitMinor: item?.price?.unit_amount ?? null }),
  })
  await sendDurably(ports, billing, { id: `outside:${sub.id}:${event.id}`, kind: 'outside_end', to: ports.config.supportEmail, content })
  return true
}
