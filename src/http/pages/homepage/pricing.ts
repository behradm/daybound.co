import { icon } from './art.js'
import { featurePrint } from './feature-art.js'

// Shared with checkout. All Daybound prices include VAT.
export const prices = {
  monthly: 4,
  yearlyPerMonth: 3,
  yearly: 36,
}

export const TRIAL_PATH = '/coming-soon'

export function trialCta(path: string = TRIAL_PATH) {
  return `<a class="button" href="${path}">Start 14-day trial${icon('next', 19)}</a>`
}

function rate(kind: 'monthly' | 'yearly', trialPath: string) {
  const yearly = kind === 'yearly'
  const path = trialPath === TRIAL_PATH ? TRIAL_PATH : `${trialPath}?plan=${kind}`
  return `<a href="${path}" class="rate">
    <h3>${yearly ? 'Yearly <em>Save 25%</em>' : 'Monthly'}</h3>
    <div class="costline"><b>€${yearly ? prices.yearlyPerMonth : prices.monthly}</b><span>per person <br>per month</span></div>
    <p>€${yearly ? prices.yearly : prices.monthly} billed ${kind}</p>
  </a>`
}

// Annual totals in each provider's own currency. Render both scenarios on
// the server so that the rates, plan names and qualifications stay together.
function annualCosts(seats: 1 | 6, brand: string) {
  const solo = seats === 1
  const calendly = seats * 12 * (solo ? 10 : 16)
  const docusign = seats * 12 * (solo ? 10 : 25)
  const usd = (n: number) => '$' + n.toLocaleString('en-US')
  return `<div id="prices-${seats}"${solo ? '' : ' hidden'}>
    <div class="price-grid">
      <article class="combined">
        <h3><img src="/daybound/mark.svg" width="32" height="30" alt="">${brand}</h3>
        <div class="pay-line"><span>${featurePrint('bookings', 'price-' + seats)}Scheduling</span><strong>Included</strong></div>
        <div class="pay-line"><span>${featurePrint('contracts', 'price-' + seats)}Contracts</span><strong>Included</strong></div>
        <div class="sum-line"><div><strong>€${prices.yearly * seats}</strong><span>per year</span></div></div>
      </article>
      <article class="separate">
        <h3>Calendly <span>+</span> Docusign</h3>
        <div class="pay-line"><span>Calendly <small>${solo ? 'Standard' : 'Teams'}</small></span><strong>${usd(calendly)}</strong></div>
        <div class="pay-line"><span>Docusign <small>${solo ? 'Personal' : 'Standard'}</small></span><strong>${usd(docusign)}</strong></div>
        <div class="sum-line"><div><strong>${usd(calendly + docusign)}</strong><span>per year</span></div></div>
      </article>
    </div>
    <p class="basis">${solo
      ? 'One person with multiple meeting types. Calendly Free covers one event type. Docusign Personal includes five envelopes a month.'
      : 'Six people, each with a Calendly Teams seat and a Docusign Standard seat. Fewer senders would cost less.'}
      Annual billing, paid upfront. ${brand} includes VAT. US list prices for Calendly and Docusign exclude applicable tax. Features and limits differ.</p>
  </div>`
}

/** The caller passes the HTML-escaped brand and billing path. */
export function pricing(brand: string, trialPath: string = TRIAL_PATH): string {
  return `<section class="offer section-space" id="pricing" aria-labelledby="pricing-title">
    <div class="price-lead">
      <h2 id="pricing-title">Two apps.<br>One subscription.</h2>
      <div class="inclusions">
        <span>${featurePrint('bookings', 'rate')}Scheduling</span>
        ${icon('plus', 16)}
        <span>${featurePrint('contracts', 'rate')}Contracts</span>
      </div>
    </div>
    <div class="ratecard">
      <div class="rates">
        <div class="rate-options">${rate('yearly', trialPath)}${rate('monthly', trialPath)}</div>
        ${trialCta(trialPath)}
        <p>VAT included</p>
      </div>
    </div>
  </section>
  <section class="compare section-space" id="compare" aria-labelledby="compare-title">
    <div class="compare-head">
      <h2 id="compare-title">How we compare</h2>
      <div class="tabs" role="group" aria-label="People using both apps" hidden>
        <button data-seats="1" aria-controls="prices-1" aria-pressed="true">Just me</button>
        <button data-seats="6" aria-controls="prices-6" aria-pressed="false">Team of 6</button>
      </div>
    </div>
    <p class="compare-copy">What would you pay for scheduling and signatures if you bought them separately?</p>
    <div id="prices" aria-live="polite">${annualCosts(1, brand)}${annualCosts(6, brand)}</div>
    <div class="sources">
      <a target="_blank" rel="noopener" href="https://calendly.com/pricing">Calendly pricing ${icon('arrow', 15)}</a>
      <a target="_blank" rel="noopener" href="https://www.docusign.com/blog/docusign-plans-and-pricing">Docusign pricing ${icon('arrow', 15)}</a>
    </div>
  </section>`
}
