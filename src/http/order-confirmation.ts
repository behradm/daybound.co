/**
 * The order confirmation email (§ 312f BGB, pt9): sent once per order, by
 * whichever comes first — Stripe's `checkout.session.completed` webhook or
 * the customer's return from the payment page. The order, the full terms
 * and the withdrawal instructions with the model form are IN the email: a
 * link alone is not a durable medium.
 */

import { orderConfirmationEmail } from '../core/domain/contracts.js'
import type { BillingPort } from '../adapters/billing-service.js'
import { sellerFrom } from '../adapters/contract-service.js'
import type { EnginePorts } from '../ports.js'
import { legalOptionsFrom, termsPage, withdrawalSection } from './pages/legal.js'

/** The terms as /terms shows them, without the page's card wrapper. */
function termsBody(ports: EnginePorts): string {
  return termsPage(legalOptionsFrom(ports.config))
    .replace(/^<article[^>]*>/, '')
    .replace(/<\/article>\s*$/, '')
}

/**
 * Send the confirmation for a finished order, unless it went out already.
 * Returns whether this call sent it. Throws when sending failed (after giving
 * the claim back), so a webhook answers 500 and Stripe retries.
 */
export async function sendOrderConfirmation(
  ports: EnginePorts,
  billing: BillingPort,
  checkoutSessionId: string,
  subscriptionId: string,
): Promise<boolean> {
  const order = await billing.contracts.order(checkoutSessionId)
  if (!order) return false // not started on Daybound's payment page
  if (!(await billing.contracts.claimConfirmation(checkoutSessionId, subscriptionId, ports.clock.now()))) return false
  try {
    const user = await ports.repositories({ consistency: 'bookmark' }).users.byId(order.userId)
    if (!user) return false
    if (order.termsAcceptedAt == null) {
      console.warn(`[daybound] order ${checkoutSessionId} finished without a recorded terms consent`)
    }
    const sub = await billing.stripe.getSubscription(subscriptionId)
    const legal = legalOptionsFrom(ports.config)
    const content = orderConfirmationEmail(
      {
        orderedAt: sub.created ? sub.created * 1000 : order.createdAt,
        period: order.period,
        seats: sub.items?.data?.[0]?.quantity ?? order.seats,
        unitAmount: sub.items?.data?.[0]?.price?.unit_amount ?? order.unitAmount,
        currency: sub.items?.data?.[0]?.price?.currency ?? order.currency,
        trialEnd: sub.status === 'trialing' && sub.trial_end ? sub.trial_end * 1000 : null,
        reference: subscriptionId,
      },
      sellerFrom(ports.config),
      termsBody(ports),
      withdrawalSection(legal),
      user.name,
    )
    await ports.email.send({ to: user.email, ...(user.name ? { toName: user.name } : {}), ...content })
    return true
  } catch (err) {
    await billing.contracts.releaseConfirmation(checkoutSessionId).catch(() => undefined)
    throw err
  }
}
