import { LOOK_PRESETS } from '../../../core/domain/look-presets.js'
import { icon, print } from './art.js'

// Per-person prices in euros, VAT included (decided 17.12.2026, pt9).
export const prices = {
  monthly: 4,
  yearlyPerMonth: 3,
  yearly: 36,
}

/** Where every trial button points until Stripe payments go live (pt9). */
export const TRIAL_PATH = '/coming-soon'

/** A card's trial link: the coming-soon page as is, or the sign-up with the period chosen (pt9). */
function trialHref(trialPath: string, kind: 'monthly' | 'yearly'): string {
  return trialPath === TRIAL_PATH ? TRIAL_PATH : `${trialPath}?plan=${kind}`
}

function priceCard(kind: 'monthly' | 'yearly', trialPath: string) {
  const monthly = kind === 'monthly'
  return `<article class="db-plan">
    <h3>${monthly ? 'Monthly' : 'Yearly'}</h3>
    <p>Per person${monthly ? '' : ', save 25%'}</p>
    <img alt="" src="${print(monthly ? 'ribbon' : 'tide')}" loading="lazy" width="180" height="180">
    <p class="db-amount"><strong>€${monthly ? prices.monthly : prices.yearlyPerMonth}</strong> / month</p>
    <p>${monthly ? 'Billed monthly' : `€${prices.yearly} billed yearly`}, VAT included</p>
    <a class="button" href="${trialHref(trialPath, kind)}">Start 14-day trial${icon('arrow', 18)}</a>
  </article>`
}

const yes = `<span role="img" aria-label="Yes">${icon('check')}</span>`
const unknown = '<span role="img" aria-label="Unverified">—</span>'

export function comparison(): string {
  const rows = [
    ['One person / year', `€${prices.yearly}<small>Yearly</small>`, '$120<small>Standard</small>', '€60<small>Pro</small>'],
    ['6 people / year', `€${prices.yearly * 6}<small>Yearly</small>`, '$1,152<small>Teams</small>', '€120<small>Executive</small>'],
    ['Free plan', 'Trial only', yes, yes],
    ['Custom branding', yes, yes, yes],
    ['Photo &amp; video backgrounds', yes, unknown, yes],
    ['Ready-made looks', String(LOOK_PRESETS.length), unknown, unknown],
    ['Inline booking', yes, yes, yes],
    ['Pop-ups &amp; floating buttons', yes, yes, unknown],
    ['Branded corner panel', yes, unknown, unknown],
  ]
  return `<section class="db-story db-compare" id="compare" aria-labelledby="compare-title">
    <h2 id="compare-title">How we compare</h2>
    <table aria-labelledby="compare-title" aria-describedby="compare-note">
      <thead><tr>
        <th scope="col">Feature</th>
        <th scope="col">Daybound</th>
        <th scope="col">Calendly</th>
        <th scope="col">TimeTuna</th>
      </tr></thead>
      <tbody>
        ${rows.map(([label, ...cells]) => `<tr>
          <th scope="row">${label}</th>
          ${cells.map(cell => `<td>${cell}</td>`).join('')}
        </tr>`).join('\n')}
      </tbody>
    </table>
    <p id="compare-note">A dash means we couldn’t verify the feature in the published guides. Features vary by plan.</p>
    <p>Annual prices checked on 16 December 2026.
      <a href="https://calendly.com/pricing">Calendly pricing</a> ·
      <a href="https://calendly.com/help/embed-options-overview">Calendly embeds</a> ·
      <a href="https://timetuna.com/">TimeTuna pricing</a> ·
      <a href="https://timetuna.com/docs/embed">TimeTuna embeds</a>
    </p>
  </section>`
}

/** The 2 price cards, on the homepage and on /pricing. */
export function plans(trialPath: string): string {
  return `<div class="db-plans">
      ${priceCard('monthly', trialPath)}
      ${priceCard('yearly', trialPath)}
    </div>`
}

export function pricing(_signupsOpen: boolean, trialPath: string = TRIAL_PATH): string {
  return `<section class="db-story db-pricing" id="pricing" aria-labelledby="pricing-title">
    <h2 id="pricing-title">Simple pricing</h2>
    <p>One price per person, every feature included. Try it free for 14 days.</p>
    ${plans(trialPath)}
  </section>
  ${comparison()}`
}
