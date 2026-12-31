/** Small HTML builders shared by the site's pages. Cells and items are HTML. */

/** The day the facts about other companies were read on their own websites. */
export const CHECKED = '31 December 2026'

/** Mark the product heading explicitly, whether it is a link, a row or a column. */
export const featured = (html: string) => ({ html })
type Cell = string | ReturnType<typeof featured>

export function table(caption: string, head: Cell[], rows: Cell[][]): string {
  const title = (cell: Cell) => typeof cell === 'string' ? cell : cell.html
  const heading = (cell: Cell) => typeof cell === 'string' ? '' : ' class="st-own-cell"'
  const mobileLabel = (label: Cell) => label ? `<span class="st-cell-label" aria-hidden="true">${title(label)}</span>` : ''
  const value = (cell: Cell) => {
    if (cell === 'Upcoming') return `<span class="st-status">${cell}</span>`
    if (cell === 'Available now') return `<span class="st-status st-status-live">${cell}</span>`
    return title(cell)
  }
  // Explicit roles keep the column and row associations when CSS stacks the cells on phones.
  return `<div class="st-table"><table role="table" aria-label="${caption}">
    <thead role="rowgroup"><tr role="row">${head.map((cell) => `<th scope="col" role="columnheader"${heading(cell)}>${title(cell)}</th>`).join('')}</tr></thead>
    <tbody role="rowgroup">${rows.map(([first = '', ...cells]) => `<tr role="row"${typeof first === 'string' ? '' : ' class="st-own"'}>
      <th scope="row" role="rowheader">${mobileLabel(head[0] ?? '')}<span>${title(first)}</span></th>
      ${cells.map((cell, index) => {
        const label = head[index + 1] ?? ''
        return `<td role="cell"${heading(label)}>${mobileLabel(label)}<span>${value(cell)}</span></td>`
      }).join('')}
    </tr>`).join('\n')}</tbody>
  </table></div>`
}

export function section(title: string, ...html: string[]): string {
  return `<section class="st-section"><h2>${title}</h2><div class="st-copy">${html.join('\n')}</div></section>`
}

export const p = (...html: string[]): string => html.map((text) => `<p>${text}</p>`).join('')
export const list = (...items: string[]): string => `<ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul>`
export const steps = (...items: string[]): string => `<ol>${items.map((item) => `<li>${item}</li>`).join('')}</ol>`
export const a = (path: string, text: string): string => `<a href="${path}">${text}</a>`

/** Prices per person per month, in US dollars. `max` is the most people a plan allows. */
export interface PlanPrice {
  name: string
  monthly: number
  yearly: number
  max?: number
  /** Most documents a month, on a plan that can't go over. */
  sendsMax?: number
  /** Documents included per person, and the price of each one above that. */
  extra?: { perYear: number; perMonth: number; yearly: number; monthly: number }
}

function quantity(name: string, label: string, min: number, max: number, value: number): string {
  return `<div>
    <label for="st-${name}">${label}</label>
    <div class="st-quantity">
      <button type="button" aria-label="Decrease ${label.toLowerCase()}" data-step="-1">−</button>
      <input id="st-${name}" name="${name}" type="number" min="${min}" max="${max}" value="${value}" inputmode="numeric">
      <button type="button" aria-label="Increase ${label.toLowerCase()}" data-step="1">+</button>
    </div>
  </div>`
}

/** Shown by price-calculator.js; the page's price table covers the case without scripts. */
export function calculator(plans: PlanPrice[], sends?: string): string {
  return `<form class="st-calculator" data-plans='${JSON.stringify(plans).replace(/'/g, '&#39;').replace(/</g, '&lt;')}' hidden>
    <div class="st-controls">
      <label>Plan <select name="plan">${plans.map((plan, index) => `<option value="${index}">${plan.name}</option>`).join('')}</select></label>
      ${quantity('people', 'People', 1, 1000, 1)}
      ${sends ? quantity('sends', sends, 0, 100000, 5) : ''}
      <fieldset><legend>Billing</legend>
        <div class="st-billing">
          <label><input type="radio" name="billing" value="yearly" checked><span>Yearly</span></label>
          <label><input type="radio" name="billing" value="monthly"><span>Monthly</span></label>
        </div>
      </fieldset>
    </div>
    <div class="st-quote"><output aria-live="polite" aria-atomic="true"></output></div>
  </form>`
}
