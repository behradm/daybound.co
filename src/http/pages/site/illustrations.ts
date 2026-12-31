import { EMBED_STYLE_LABELS } from '../../embed-snippets.js'
import { escapeHtml } from '../booking.js'
import { art, icon, studio } from '../homepage/art.js'
import { productPrint } from '../homepage/content.js'
import { SITE_PAGES } from './catalog.js'
import type { SiteContext, SitePage } from './types.js'

/** Reuse the five homepage prints on the comparison covers and related links. */
export function paper(page: SitePage, index = 0): string {
  if (page.product === 'signing') return 'solar'
  if (page.product === 'notes') return 'prism'
  if (page.kind === 'pricing') return 'tide'
  return art[(index + page.path.length) % art.length] ?? 'ribbon'
}

function collection({ live }: SiteContext) {
  const products = SITE_PAGES.filter((p) => p.kind === 'product' && p.path !== '/products')
  return `<div class="st-collection">${products.map((p) =>
    `<a href="${p.path}">${productPrint(p.product)}<span>${p.label}
      <small class="st-tag${live[p.product] ? ' st-ready' : ''}">${live[p.product] ? 'Available now' : 'Upcoming'}</small></span>${icon('arrow')}</a>`,
  ).join('')}</div>`
}

function comparison(page: SitePage, { brand }: SiteContext) {
  const competitor = page.label.replace(/ alternatives?$/, '')
  return `<div class="st-duet st-paper-${paper(page)}" aria-hidden="true">
    <span>${escapeHtml(competitor)}</span>
    <span><img src="/daybound/mark.svg" alt="" width="42" height="38">${brand}</span>
    <i>vs</i>
  </div>`
}

// The controls affect the illustration alone and don't need any client script.
function designs() {
  return `<div class="st-design" role="group" aria-label="Preview a background">
    <div>${art.map((name, i) => `<label class="st-paper-${name}"><input type="radio" name="print" aria-label="${name}"${i === 0 ? ' checked' : ''}><span class="st-paper-${name}"></span></label>`).join('')}</div>
    <div class="st-pass">
      ${studio}<b>Bloom Studio</b>
      <span>30-minute intro call ${icon('right')}</span>
    </div>
  </div>`
}

function embeds() {
  return `<div class="st-embed st-paper-grove" role="group" aria-label="Preview an embed style">
    <div class="st-frame" aria-hidden="true">
      <div><i></i><i></i><i></i></div>
      ${studio}<b>Bloom Studio</b>
      <div class="st-placeholder"></div>
      <span>${icon('calendar')}30-minute intro call</span>
      <div class="st-dates">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((day, i) => `<div>${day}<b>${14 + i}</b></div>`).join('')}</div>
    </div>
    <div class="st-switch">${(['inline', 'button', 'badge'] as const).map((style, i) =>
      `<label><input type="radio" name="embed" value="${style}"${i === 0 ? ' checked' : ''}><span>${EMBED_STYLE_LABELS[style].name}</span></label>`,
    ).join('')}</div>
  </div>`
}

function assistant() {
  const requests = [
    ['What’s free on Thursday afternoon?', 'Reads the open times for a meeting type', 'calendar'],
    ['I’m off on Friday.', 'Closes that day in your schedule', 'clock'],
    ['Use the Aurora design on my page.', 'Changes your booking page', 'check'],
  ] as const
  return `<div class="st-chat st-paper-tide" role="group" aria-label="Example requests">
    ${requests.map(([question, answer, glyph], i) =>
      `<label><input type="radio" name="request"${i === 0 ? ' checked' : ''}>
        <span>${question}${icon('arrow')}</span><span>${icon(glyph)}${answer}</span></label>`,
    ).join('')}
  </div>`
}

export function illustration(page: SitePage, context: SiteContext): string {
  if (page.kind === 'compare') return comparison(page, context)
  switch (page.path) {
    case '/products': return collection(context)
    case '/products/booking/page-design': return designs()
    case '/products/booking/website-embeds': return embeds()
    case '/products/booking/ai-assistants': return assistant()
    default: return ''
  }
}
