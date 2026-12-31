import { LOOK_CORNERS, LOOK_FONTS, LOOK_PRESETS, lookArtCss, lookPreset } from '../../../core/domain/look-presets.js'
import { EMBED_STYLES, EMBED_STYLE_LABELS } from '../../embed-snippets.js'
import { escapeHtml } from '../booking.js'
import { art, icon, studio } from '../homepage/art.js'
import { productPrint } from '../homepage/navigation.js'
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

/** Use the same artwork, palette and local typefaces as the gallery below. */
function designs() {
  const first = lookPreset('ribbon')!
  const control = (label: string, name: string, options: string[]) => `<label>
    <span>${label}${icon('right')}</span>
    <select name="${name}">${options.join('')}</select>
  </label>`
  return `<div class="st-design pu-lt" role="group" aria-label="Booking page preview">
    <div class="pu-lt-art pu-lt-art-${first.id}" aria-hidden="true"><i></i><i></i><i></i></div>
    <div class="st-sample">
      <button type="button" aria-label="Previous design" hidden>${icon('left')}</button>
      <div class="st-pass pu-lt-mock-${first.id}" data-corners="soft">
        ${studio}<b class="pu-lt-h">Bloom Studio</b>
        <span>30-minute intro call ${icon('right')}</span>
      </div>
      <button type="button" aria-label="Next design" hidden>${icon('right')}</button>
    </div>
    <div class="st-dock" hidden>
      ${control('Design', 'design', LOOK_PRESETS.map((p) =>
        `<option value="${p.id}" data-font="${p.font}"${p === first ? ' selected' : ''}>${escapeHtml(p.name)}</option>`))}
      ${control('Font', 'font', LOOK_FONTS.map((font) =>
        `<option value="${font.id}" data-face="${escapeHtml(font.display)}" data-weight="${font.displayWeight}"${font.id === first.font ? ' selected' : ''}>${escapeHtml(font.name)}</option>`))}
      ${control('Corners', 'corners', LOOK_CORNERS.map((corner) =>
        `<option value="${corner.id}"${corner.id === 'soft' ? ' selected' : ''}>${corner.name}</option>`))}
    </div>
  </div>`
}

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']

/** A local sample only. No external iframe, booking requests or guest details. */
function embeds() {
  return `<div class="st-embed st-paper-grove" role="group" aria-label="Preview an embed style" data-style="inline">
    <div class="st-switch" role="group" aria-label="Embed style" hidden>
      ${EMBED_STYLES.map((style) =>
        `<label><input type="radio" name="embed" value="${style}"${style === 'inline' ? ' checked' : ''}><span>${EMBED_STYLE_LABELS[style].name}</span></label>`,
      ).join('')}
    </div>
    <div class="st-frame">
      <div class="st-browser"><i></i><i></i><i></i><span>Preview</span></div>
      <div class="st-brand">${studio}Bloom Studio</div>
      <div class="st-placeholder" aria-hidden="true"></div>
      <button class="st-trigger" type="button" aria-expanded="false" aria-controls="st-widget" aria-label="Book a call" hidden>
        ${icon('calendar')}<span>Book a call</span>
      </button>
      <div id="st-widget" role="group" aria-label="Preview only. No meeting booked.">
        <button type="button" class="st-dismiss" aria-label="Close preview" hidden>${icon('close')}</button>
        <div class="st-welcome" hidden>
          ${studio}<b>Bloom Studio</b>
          <button type="button">30-minute intro call ${icon('right')}</button>
        </div>
        <div class="st-picker">
          <b>${icon('clock')}30-minute intro call</b>
          <div class="st-dates" role="group" aria-label="Sample dates in June">
            ${weekdays.map((day, i) => `<label><input type="radio" name="day"${i === 2 ? ' checked' : ''}><span>${day}<b>${14 + i}</b></span></label>`).join('')}
          </div>
          <div class="st-times" role="group" aria-label="Sample times">
            ${['9:00 am', '1:30 pm', '3:00 pm'].map((time, i) => `<label><input type="radio" name="time"${i === 1 ? ' checked' : ''}><span>${time}</span></label>`).join('')}
          </div>
        </div>
      </div>
    </div>
  </div>`
}

function assistant() {
  const aurora = lookPreset('aurora')!
  const requests = [
    ['What’s free on Thursday afternoon?', 'Reads the open times for a meeting type',
      `<span class="st-free">${icon('clock')}Thu<b>1:30 pm</b><b>3:00 pm</b></span>`],
    ['I’m off on Friday.', 'Closes that day in your schedule',
      `<span class="st-week">${weekdays.map((day) => `<b>${day}${icon(day === 'Fri' ? 'close' : 'check')}</b>`).join('')}</span>`],
    ['Use the Aurora design on my page.', 'Changes your booking page',
      `<span class="st-aurora"><b>${studio}Bloom Studio</b></span>`],
  ] as const
  return `<div class="st-chat st-paper-tide" role="group" aria-label="Example requests">
    <style>${lookArtCss(aurora, '.st-aurora')}</style>
    ${requests.map(([question, answer, effect], i) =>
      `<label><input type="radio" name="request" aria-label="${question}" aria-describedby="st-result-${i}"${i === 0 ? ' checked' : ''}>
        <span>${question}${icon('arrow')}</span>
        <span id="st-result-${i}">${icon('check')}${answer}${effect}</span></label>`,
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
