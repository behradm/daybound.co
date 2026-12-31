import { icon, meet, studio } from '../homepage/art.js'

// Illustrative only. The radio groups are local, with no form or submission.
// Booking uses the homepage sample week (Friday 18 June) and sample times.
function choices(name: string, label: string, options: string[], selected = 0): string {
  return `<div class="sc-options sc-${name}" role="group" aria-label="${label}">
    ${options.map((option, i) => `<label><input type="radio" name="sc-${name}"${i === selected ? ' checked' : ''}><span>${option}</span></label>`).join('')}
  </div>`
}

const call = `<div class="sc-row">${studio}<div><small>Bloom Studio</small><strong>Discovery call</strong></div></div>`

function booking(): string {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((day, i) => `<small>${day}</small> ${14 + i}`)
  return `<div class="sc-demo sc-calendar" role="group" aria-label="Booking preview only. No meeting will be booked.">
    <div class="sc-card">
      ${call}
      <div class="sc-row sc-duration">${icon('clock')} 30 min ${meet} Google Meet</div>
      <b>June</b>
      ${choices('days', 'Select a date in June', days, 2)}
      ${choices('times', 'Select a time', ['9:00 am', '1:30 pm', '3:00 pm'], 1)}
    </div>
  </div>`
}

const lines = '<div class="sc-lines" aria-hidden="true"><i></i><i></i><i></i></div>'

// An original flourish, never a person's signature.
const flourish = `<svg class="sc-ink" viewBox="0 0 260 90" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path pathLength="1" d="M25 51C59 15 89 6 79 15S3 95 25 73 148 2 131 15 33 82 56 77 147 17 144 32 91 80 96 65 116 38 116 48 109 74 134 54Q153 38 143 53T169 41Q154 66 172 53T190 43Q188 54 210 42T239 36M80 79Q168 55 246 58"/>
</svg>`

function signing(): string {
  return `<div class="sc-demo sc-agreement" role="group" aria-label="Contract signing preview">
    <div class="sc-card sc-paper" aria-hidden="true">
      <strong>Project agreement</strong>${lines}${lines}
    </div>
    <div class="sc-card sc-pad">
      <div class="sc-row"><b>Your signature</b>${choices('modes', 'Signature style preview', ['Type', 'Draw'], 1)}</div>
      <div class="sc-canvas" aria-hidden="true"><em>Daybound</em>${flourish}</div>
    </div>
  </div>`
}

function nda(): string {
  return `<div class="sc-demo sc-contract" role="group" aria-label="NDA after booking preview. Nothing will be sent.">
    <div class="sc-card sc-event">${call}${icon('calendar')}</div>
    <div class="sc-card sc-template">
      <div class="sc-wire" aria-hidden="true">${icon('down')}</div>
      <div class="sc-row">
        <div class="sc-page" aria-hidden="true">${lines}${flourish}</div>
        <div><small>Send contract</small><strong>Mutual NDA</strong></div>
      </div>
      ${choices('timing', 'When to send it', ['Right after booking', 'When the meeting ends'])}
    </div>
  </div>`
}

const lock = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
  <rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 15v2"/>
</svg>`

// One decorative waveform shared by the two note taker scenes.
function wave(): string {
  const bars = [3,5,8,4,11,19,12,23,29,25,11,17,8,4,6,9,13,9,6,16,24,30,16,9,5,
    4,7,17,11,24,21,30,22,10,5,8,12,8,4,3,7,13,21,12,25,15,7,5,3]
  return `<svg viewBox="0 0 296 68" class="sc-wave" aria-hidden="true">
    <defs><linearGradient id="sc-spectrum">
      <stop stop-color="#f43995"/><stop offset=".33" stop-color="#9632ff"/>
      <stop offset=".65" stop-color="#523df9"/><stop offset="1" stop-color="#00b6f2"/>
    </linearGradient></defs>
    <path d="${bars.map((h, i) => `M${4 + i * 6} ${34 - h}v${h * 2}`).join('')}" stroke="url(#sc-spectrum)" stroke-width="3.7" stroke-linecap="round"/>
  </svg>`
}

function notes(): string {
  return `<div class="sc-demo sc-notes" role="group" aria-label="Meeting notes preview">
    <div class="sc-card">
      <div class="sc-row sc-window"><i aria-hidden="true"></i><b>Meeting notes</b>${lock}</div>
      ${wave()}
      ${choices('views', 'View notes preview', ['Transcript', 'Summary'])}
      <div class="sc-copy" aria-hidden="true">${lines}${lines}</div>
    </div>
  </div>`
}

function mac(): string {
  return `<div class="sc-demo sc-mac" role="img" aria-label="Audio stays on your Mac">
    <div class="sc-screen">
      ${wave()}
      <span>${lock}</span>
      <b>On your Mac</b>
    </div>
  </div>`
}

export function showcase(path: string): string {
  switch (path) {
    case '/products/booking': return booking()
    case '/products/contract-signing':
    case '/products/contract-signing/audit-trail': return signing()
    case '/products/note-taker':
    case '/products/note-taker/in-person-meetings': return notes()
    case '/products/contract-signing/nda-after-booking': return nda()
    case '/products/note-taker/private-mac-transcription': return mac()
    default: return ''
  }
}
