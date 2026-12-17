/**
 * Where every "Start 14-day trial" button points until Stripe payments are
 * live (dev-docs pt9). Removed, or turned into a redirect to checkout, when
 * paid sign-up opens.
 */

import { escapeHtml } from './booking.js'
import { prices } from './homepage/pricing.js'

export function comingSoonPage(o: { brandName: string; supportEmail: string }): string {
  const b = escapeHtml(o.brandName)
  const email = escapeHtml(o.supportEmail)
  return `<article class="pu-card" style="max-width:32rem;margin:3rem auto">
  <h1>Sign-up opens soon</h1>
  <p>${b} is in a quiet launch. We are setting up payments now, and sign-up
  opens as soon as they are ready.</p>
  <p>When it opens: €${prices.monthly} per person a month, or €${prices.yearlyPerMonth} a
  month billed yearly, VAT included, with a 14-day free trial.</p>
  <p>Questions? <a href="mailto:${email}">${email}</a></p>
  <p style="margin-top:1.25rem"><a class="pu-btn pu-btn-ghost" href="/">Back to the homepage</a></p>
</article>`
}
