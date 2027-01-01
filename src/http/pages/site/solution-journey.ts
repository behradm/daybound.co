import { escapeHtml } from '../booking.js'
import { icon } from '../homepage/art.js'
import { flourish, lines } from './showcase.js'
import type { Product, SiteContext } from './types.js'

const productInfo = {
  booking: ['Booking', '/products/booking'],
  signing: ['Contract signing', '/products/contract-signing'],
  notes: ['Note taker', '/products/note-taker'],
} as const

// Miniatures illustrate the example on the page. They never create a booking,
// submit a signature or request access to the visitor's microphone.
function drawing(path: string) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`
}

const tools = {
  booking: icon('calendar'),
  signing: drawing('M3 17 16 4q2-2 4 0t0 4L7 21l-5 1ZM14 6l4 4M13 21h8'),
  notes: drawing('M3 10v4M7.5 6v12M12 3v18M16.5 8v8M21 10v4'),
}
const bell = drawing('M4 17q2-3 2-8a6 6 0 0 1 12 0q0 5 2 8ZM10 20q2 2 4 0')
const wave = `<svg class="sj-wave" viewBox="0 0 214 36" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round">
  <path d="M2 16v4M22 12v12M42 4v28M62 16v4M82 10v16M102 4v28M122 10v16M142 6v24M162 3v30M182 14v8M202 10v16"/>
  <path d="M7 13v10M27 10v16M47 6v24M67 11v14M87 8v20M107 9v18M127 13v10M147 10v16M167 6v24M187 10v16M207 13v10"/>
  <path d="M12 9v18M32 7v22M52 10v16M72 7v22M92 14v8M112 12v12M132 10v16M152 6v24M172 9v18M192 7v22M212 16v4"/>
  <path d="M17 11v14M37 11v14M57 15v6M77 4v28M97 8v20M117 13v10M137 4v28M157 7v22M177 12v12M197 8v20"/>
</svg>`

function sheet(title: string, detail: string, tab: string, symbol: string, body = '') {
  return `<div class="sj-sheet">
    <span class="sj-emblem">${symbol}</span>
    <small>${detail}</small><b>${title}</b>${body}
    <span class="sj-chip">${icon('check')}${tab}</span>
  </div>`
}

function booking(title: string, detail: string, tab: string, photo = false) {
  const strip = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map(day => `<i>${day}</i>`).join('')
  return sheet(title, detail, tab, tools.booking, photo ? '<div class="sj-photo"></div>' : `<div class="sj-week">${strip}</div>`)
}

const reminder = (title: string, detail: string, tab: string) => sheet(title, detail, tab, bell)
function agreement(title: string, detail: string, tab: string, signed = false) {
  const field = signed ? flourish : '<div class="sj-blank">Signature</div>'
  return sheet(title, detail, tab, tools.signing, lines + field)
}

function roundRobin(title: string, assigned: string) {
  const person = drawing('M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 7 0 0 1 16 0')
  const turns = drawing('M3 9q5-8 17-1m-1-5 1 5-5 1M21 15q-5 8-17 1m1 5-1-5 5-1')
  const route = `<div class="sj-route"><i>${person}</i>${turns}<i>${person}${icon('check')}</i></div>`
  return sheet(title, 'Round robin', assigned, tools.booking, route)
}
const transcript = (title: string, detail: string) => sheet(title, detail, 'On your Mac', tools.notes, wave)
function summary(title: string, first: string, second: string, tab = 'Summary') {
  return sheet(title, 'Meeting notes', tab, tools.notes, `<div class="sj-items">
    <span>${icon('check')}${first}</span><span>${icon('check')}${second}</span>
  </div>`)
}

// Same order as each page's moments. Keep the artwork independent of the
// wording so that a copy change doesn't silently switch off an illustration.
const scenes = {
  overview: [
    booking('Discovery call', 'Choose a time', 'Invite sent'),
    transcript('On the call', 'Transcript'),
    agreement('Agreement', 'Booking guest', 'Sent'),
  ],
  consultants: [
    booking('Intro call', 'Thursday · 11:00', '3 answers'),
    agreement('NDA', 'Booking guest', 'Sent'),
    reminder('Intro call', 'Thursday · 11:00', 'Reminder sent'),
    transcript('Intro call', 'Transcript'),
    summary('Project goals', 'What to change', 'When it’s needed'),
    agreement('Project agreement', 'Your template', 'Client signs first'),
    booking('Project review', 'Tuesday or Thursday', '45 minutes'),
  ],
  agencies: [
    roundRobin('New client call', 'Next partner'),
    transcript('New client call', 'Transcript'),
    summary('Client brief', 'Project goals', 'Deadline and budget'),
    agreement('Client agreement', 'Studio template', 'Client signs first'),
    booking('Kick-off', 'Designer and project lead', 'Both free'),
    reminder('Kick-off', 'Same meeting', 'Co-host changed'),
  ],
  startups: [
    roundRobin('Product demo', 'Next founder'),
    agreement('NDA', 'Booking guest', 'Signed on mobile', true),
    reminder('Product demo', 'A day and an hour before', 'Reminders'),
    transcript('Product demo', 'Transcript'),
    summary('Product demo', 'Customer needs', 'Next steps'),
    agreement('Agreement', 'Your template', 'Everyone signed', true),
  ],
  coaches: [
    booking('Free first call', '20 minutes', 'Booked'),
    agreement('Coaching agreement', 'Cancellation terms', 'Payment link', true),
    reminder('Coaching session', 'A day before', 'Reminder sent'),
    transcript('Coaching session', 'Session notes'),
    summary('Coaching session', 'Goals', 'Next steps'),
    summary('Session search', 'Client plans', 'Source session', 'On your Mac'),
  ],
  recruiters: [
    booking('Client briefing', 'Job, salary and start date', 'Answers received'),
    transcript('Client briefing', 'Transcript'),
    agreement('Client agreement', 'Fee terms', 'Signed', true),
    roundRobin('First interview', 'Next recruiter'),
    reminder('First interview', 'An hour before', 'Reminder sent'),
    summary('First interview', 'Experience', 'Notice period'),
    booking('Final round', 'Team and client poll', 'Time agreed'),
  ],
  photographers: [
    booking('Planning call', 'Video or phone', '20 minutes', true),
    reminder('Shoot details', 'Place, date and group size', 'Answers received'),
    transcript('Planning call', 'Transcript'),
    agreement('Shoot agreement', 'Date and place', 'Payment link', true),
    agreement('Photo permission', 'On location', 'Signed on mobile', true),
    booking('Choosing photos', 'Video call', '45 minutes', true),
  ],
}

export function moments(
  c: SiteContext,
  caption: string,
  rows: Array<[moment: string, what: string, product: Product]>,
  audience: keyof typeof scenes,
): string {
  const id = `sj-${audience}`
  return `<article id="workday" class="sj-journey" aria-labelledby="${id}">
    <div class="sj-toolbar">
      <span id="${id}">${escapeHtml(caption)}</span>
      <div class="sj-controls" hidden>
        <button type="button" aria-label="Previous moment">${icon('left')}</button>
        <button type="button" aria-label="Next moment">${icon('right')}</button>
      </div>
    </div>
    <div class="sj-deck" style="--sj-count:${rows.length}">
      ${rows.map(([moment, what, product], i) => {
        const [name, path] = productInfo[product]
        const live = c.live[product]
        const panel = `${id}-${i}`
        return `<label class="sj-step">
          <input type="radio" name="${id}" aria-controls="${panel}" aria-describedby="${panel}-text"${i === 0 ? ' checked' : ''}>
          <span class="sj-index" aria-hidden="true">${i + 1}</span><span class="sj-title">${escapeHtml(moment)}</span>${icon('right', 18)}
        </label>
        <div class="sj-panel sj-${product}" id="${panel}">
          <div class="sj-art" aria-hidden="true">${scenes[audience][i]}</div>
          <div class="sj-detail" id="${panel}-text">
            <div class="sj-product"><a href="${path}">${tools[product]}${name}${icon('arrow', 16)}</a>
              <span class="st-status${live ? ' st-status-live' : ''}">${live ? 'Available now' : 'Upcoming'}</span>
            </div>
            <strong class="sj-mobile-title" aria-hidden="true">${escapeHtml(moment)}</strong>
            <p>${escapeHtml(what)}</p>
          </div>
        </div>`
      }).join('')}
    </div>
  </article>`
}
