/**
 * Billing settings from the environment (pt9). Kept out of src/index.ts so
 * the entry point gains one line.
 *
 *   BILLING_ENABLED          "1" switches payments on. Default off: the site
 *                            behaves exactly as before pt9 (trial buttons go
 *                            to /coming-soon, nobody is asked to pay).
 *   BILLING_EXEMPT_EMAILS    comma list of addresses that are free forever.
 *   STRIPE_SECRET_KEY        secret. Without it billing stays off whatever
 *                            BILLING_ENABLED says (and a warning is logged).
 *   STRIPE_WEBHOOK_SECRET    secret, the endpoint's whsec_… signing secret.
 *   STRIPE_PRICE_MONTHLY / _YEARLY   a price id or lookup key; default to the
 *                            lookup keys scripts/stripe-setup.mjs creates.
 *   STRIPE_PORTAL_CONFIGURATION      optional bpc_… id from the setup script.
 *   STRIPE_PUBLISHABLE_KEY   pk_… (not a secret): Stripe.js on Daybound's own
 *                            payment page (§ 312j BGB). Without it the page
 *                            says payments are not set up yet.
 */

import { DEFAULT_PRICE_LOOKUP_KEYS, parseEmailList, parseSwitch } from '../core/domain/billing.js'
import type { BillingPort } from './billing-service.js'
import { createD1BillingStore } from './d1/billing.js'
import { createD1ContractStore } from './d1/contracts.js'
import { createStripeApi } from './stripe.js'

export interface BillingEnv {
  BILLING_ENABLED?: string
  BILLING_EXEMPT_EMAILS?: string
  STRIPE_SECRET_KEY?: string
  STRIPE_WEBHOOK_SECRET?: string
  STRIPE_PRICE_MONTHLY?: string
  STRIPE_PRICE_YEARLY?: string
  STRIPE_PORTAL_CONFIGURATION?: string
  STRIPE_PUBLISHABLE_KEY?: string
}

export function billingFromEnv(env: BillingEnv, db: D1Database): { billing?: BillingPort } {
  const key = env.STRIPE_SECRET_KEY?.trim()
  const switchedOn = parseSwitch(env.BILLING_ENABLED)
  if (!key) {
    if (switchedOn) console.warn('[daybound] BILLING_ENABLED is on but STRIPE_SECRET_KEY is not set: billing stays OFF.')
    return {}
  }
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET?.trim()
  const portal = env.STRIPE_PORTAL_CONFIGURATION?.trim()
  const publishable = env.STRIPE_PUBLISHABLE_KEY?.trim()
  return {
    billing: {
      settings: {
        enabled: switchedOn,
        exemptEmails: parseEmailList(env.BILLING_EXEMPT_EMAILS),
        ...(webhookSecret ? { webhookSecret } : {}),
        prices: {
          monthly: env.STRIPE_PRICE_MONTHLY?.trim() || DEFAULT_PRICE_LOOKUP_KEYS.monthly,
          yearly: env.STRIPE_PRICE_YEARLY?.trim() || DEFAULT_PRICE_LOOKUP_KEYS.yearly,
        },
        ...(portal ? { portalConfiguration: portal } : {}),
        ...(publishable ? { publishableKey: publishable } : {}),
      },
      store: createD1BillingStore(db),
      contracts: createD1ContractStore(db),
      stripe: createStripeApi({ secretKey: key }),
    },
  }
}
