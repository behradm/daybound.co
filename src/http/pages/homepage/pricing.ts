import { icon, print } from './art.js'

// Monthly equivalents in euros. Daybound bills once a year.
function plan(name: string, monthly: number, people: number) {
  return { name, monthly, annual: monthly * 12, people }
}

export const plans = {
  solo: plan('Solo', 3, 1),
  team: plan('Team', 6, 6),
}

function priceCard(rate: ReturnType<typeof plan>, signupsOpen: boolean) {
  const solo = rate.people === 1
  return `<article class="db-plan">
    <h3>${rate.name}</h3>
    <p>${solo ? 'For one person' : `For up to ${rate.people} people`}</p>
    <img alt="" src="${print(solo ? 'ribbon' : 'tide')}" loading="lazy" width="180" height="180">
    <p class="db-amount"><strong>€${rate.monthly}</strong> / month</p>
    <p>€${rate.annual} billed yearly${solo ? '' : ' for the whole team'}</p>
    <a class="button" href="/login">${signupsOpen ? 'Start 14-day trial' : 'Sign in'}${icon('arrow', 18)}</a>
  </article>`
}

const yes = `<span role="img" aria-label="Yes">${icon('check')}</span>`
const unknown = '<span role="img" aria-label="Unverified">—</span>'

export function comparison(): string {
  const rows = [
    ['One person / year', `€${plans.solo.annual}<small>Solo</small>`, '$120<small>Standard</small>', '€60<small>Pro</small>'],
    ['6 people / year', `€${plans.team.annual}<small>Team</small>`, '$1,152<small>Teams</small>', '€120<small>Executive</small>'],
    ['Free plan', 'Trial only', yes, yes],
    ['Custom branding', yes, yes, yes],
    ['Photo &amp; video backgrounds', yes, unknown, yes],
    ['Ready-made looks', '10', unknown, unknown],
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

export function pricing(signupsOpen: boolean): string {
  return `<section class="db-story db-pricing" id="pricing" aria-labelledby="pricing-title">
    <h2 id="pricing-title">Simple pricing</h2>
    <p>Both plans include every feature.${signupsOpen ? ' Try it for 14 days without a card.' : ''}</p>
    <div class="db-plans">
      ${priceCard(plans.solo, signupsOpen)}
      ${priceCard(plans.team, signupsOpen)}
    </div>
  </section>
  ${comparison()}`
}
