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

export const lines = '<div class="sc-lines" aria-hidden="true"><i></i><i></i><i></i></div>'

// An original flourish, never a person's signature.
export const flourish = `<svg class="sc-ink" viewBox="0 0 260 90" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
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

export function nda(): string {
  const booked = `<span>${icon('calendar')}Booked</span>`
  const meeting = `<span>${meet}Call</span>`
  const signing = `<span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
    <rect x="2" y="5" width="20" height="14" rx="3"/><path d="m3 7 9 6 9-6"/>
  </svg>NDA sent</span><span class="sc-signed">${icon('check')}Signed</span>`
  return `<div class="sc-demo sc-contract" role="group" aria-label="NDA after booking preview. Nothing will be sent.">
    <div class="sc-card sc-template">
      <div class="sc-row">
        <div class="sc-page" aria-hidden="true">${lines}${flourish}</div>
        <div><small>Send contract</small><strong>Mutual NDA</strong></div>
      </div>
      ${choices('timing', 'When to send it', ['Right after booking', 'When the meeting ends'])}
      <div class="sc-wire" aria-hidden="true">${icon('down')}</div>
    </div>
    <div class="sc-flow" role="group" aria-label="Example timeline" aria-live="polite">
      <div class="sc-first">${booked}${signing}${meeting}</div>
      <div class="sc-second">${booked}${meeting}${signing}</div>
    </div>
  </div>`
}

const lock = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
  <rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 15v2"/>
</svg>`

// Times are excerpts from the audit trail article's sample history.
export function audit(certificateFirst = false): string {
  const events = [
    ['09:20', 'Sent'], ['13:42', 'Documents opened'], ['13:49', 'Signed'], ['14:05', 'Completed'],
  ]
  return `<div class="sc-demo sc-audit" role="group" aria-label="Sample signing record">
    ${choices('views', 'View signing record', ['Audit trail', 'Certificate'], certificateFirst ? 1 : 0)}
    <div class="sc-card sc-record" aria-live="polite">
      <div class="sc-first">
        <small>4 May · UTC</small>
        <strong>What happened</strong>
        <div class="sc-events">${events.map(([time, event]) => `<div><span>${time}</span>${event}</div>`).join('')}</div>
      </div>
      <div class="sc-second">
        <small>PDF</small>
        <strong>Signing certificate</strong>
        <div class="sc-certificate">
          <div>Documents${lines}</div>
          <div>People${lines}</div>
          <div>What happened${lines}</div>
          ${flourish}
        </div>
      </div>
      <span class="sc-seal" aria-hidden="true">${icon('check')}</span>
    </div>
  </div>`
}

// One decorative waveform shared by the note taker scenes.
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
  return `<div class="sc-demo sc-mac" role="group" aria-label="Where your meeting goes">
    ${choices('views', 'AI for summaries', ['Local AI', 'Online AI'])}
    <div class="sc-screen">
      ${wave()}
      <span>${lock}</span>
      <div aria-live="polite">
        <b class="sc-first">Audio and text stay on your Mac</b>
        <b class="sc-second">The AI gets the text, never the audio</b>
      </div>
    </div>
  </div>`
}

// Two turns of the page's written example, and the same exchange as notes.
function room(): string {
  return `<div class="sc-demo sc-room" role="group" aria-label="In-person meeting example">
    ${choices('views', 'Example notes', ['Transcript', 'Summary'])}
    <div class="sc-exchange" aria-live="polite">
      <div class="sc-card">
        <div class="sc-first"><b>Speaker 2</b>What would a beam cost?</div>
        <div class="sc-second"><b>Open</b>What a beam for the kitchen wall costs.</div>
      </div>
      <div class="sc-mic" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
          <rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3M9 22h6"/>
        </svg>${wave()}
      </div>
      <div class="sc-card">
        <div class="sc-first"><b>Speaker 1</b>I’ll ask the engineer and send you a price by Friday.</div>
        <div class="sc-second"><b>To do, Speaker 1</b>Ask the engineer and send a price by Friday.</div>
      </div>
    </div>
  </div>`
}

export function showcase(path: string): string {
  switch (path) {
    case '/products/booking': return booking()
    case '/products/contract-signing': return signing()
    case '/products/contract-signing/audit-trail': return audit()
    case '/products/note-taker': return notes()
    case '/products/note-taker/in-person-meetings': return room()
    case '/products/contract-signing/nda-after-booking': return nda()
    case '/products/note-taker/private-mac-transcription': return mac()
    default: return ''
  }
}
