/** Small HTML builders shared by the site's pages. Cells and items are HTML. */

/** The day the facts about other companies were read on their own websites. */
export const CHECKED = '31 December 2026'

export function table(caption: string, head: string[], rows: string[][]): string {
  return `<div class="st-table"><table aria-label="${caption}">
    <thead><tr>${head.map((cell) => `<th scope="col">${cell}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(([first, ...cells]) => `<tr><th scope="row">${first}</th>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('\n')}</tbody>
  </table></div>`
}

export function section(title: string, ...html: string[]): string {
  return `<section><h2>${title}</h2>${html.join('\n')}</section>`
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

/** Shown by price-calculator.js; the page's price table covers the case without scripts. */
export function calculator(plans: PlanPrice[], sends?: string): string {
  return `<form class="st-calculator" data-plans='${JSON.stringify(plans).replace(/'/g, '&#39;').replace(/</g, '&lt;')}' hidden>
    <label>People <input name="people" type="number" min="1" max="1000" value="1" inputmode="numeric"></label>
    <label>Plan <select name="plan">${plans.map((plan, index) => `<option value="${index}">${plan.name}</option>`).join('')}</select></label>
    ${sends ? `<label>${sends} <input name="sends" type="number" min="0" max="100000" value="5" inputmode="numeric"></label>` : ''}
    <label>Billing <select name="billing"><option value="yearly">Yearly</option><option value="monthly">Monthly</option></select></label>
    <output aria-live="polite"></output>
  </form>`
}
