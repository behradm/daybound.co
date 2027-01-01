import { icon } from '../homepage/art.js'
import { productPrint } from '../homepage/product-print.js'
import { table } from './blocks.js'
import type { SiteContext } from './types.js'

/** A meeting selector is an enhancement of the comparison. The server
 * always renders the complete table for readers and search engines. */
export function meetings(c: SiteContext, caption: string, headings: string[], rows: string[][]) {
  const products = ['booking', 'signing', 'notes'] as const
  const links = ['/products/booking', '/products/contract-signing', '/products/note-taker']
  const labels = ['Booking', 'Contract signing', 'Note taker']
  return `<div class="so-cases">
    <div class="so-picker" hidden>
      <div class="so-filters" role="group" aria-label="${headings[0]}">
        ${rows.map(([name], i) => `<button type="button" aria-pressed="${!i}">${name}</button>`).join('')}
      </div>
      <div class="so-triptych" aria-live="polite" aria-atomic="true">
        ${products.map((product, i) => `<a href="${links[i]}">
          ${productPrint(product)}
          <div><strong>${labels[i]}</strong>${c.live[product] ? '' : ' <span class="st-tag">Upcoming</span>'}
          <p></p></div>
        </a>`).join('')}
      </div>
    </div>
    <details class="st-reference" open><summary>${caption}</summary>${table(caption, headings, rows)}</details>
  </div>`
}

/** Each meeting type has a fixed duration, a place or audience, and a setup. */
export function appointmentList(caption: string, headings: string[], rows: string[][]) {
  return `<div class="so-appointments" role="group" aria-label="${caption}">${rows.map(([name, audience, setup]) =>
    `<div>
      <span>${icon('calendar', 22)}</span>
      <div><strong>${name}</strong><small aria-label="${headings[1]}">${audience}</small></div>
      <p>${setup}</p>
    </div>`,
  ).join('')}</div>`
}
