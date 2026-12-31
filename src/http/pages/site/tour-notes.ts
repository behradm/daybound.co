import { icon, meet } from '../homepage/art.js'

// Illustrations of the two written examples in pages-notes. No media capture,
// timers or API calls. Controls change only their own scene.
function scene(name: string, label: string, content: string): string {
  return `<div class="nt-scene nt-${name}" role="group" aria-label="${label} preview">${content}</div>`
}

function options(name: string, label: string, first: string, second: string): string {
  return `<div class="nt-options" role="group" aria-label="${label}">
    <label><input type="radio" name="nt-${name}" checked><span>${first}</span></label>
    <label><input type="radio" name="nt-${name}"><span>${second}</span></label>
  </div>`
}

function wave(heights: number[]): string {
  const d = heights.map((h, i) => `M${3 + 6 * i} ${24 - h}v${2 * h}`).join('')
  return `<svg viewBox="0 0 ${6 * heights.length} 48" aria-hidden="true"><path d="${d}" stroke="currentColor" stroke-width="3.6" stroke-linecap="round"/></svg>`
}

const firstWave = wave([3,5,10,8,2,6,12,16,22,10,6,13,7,3,7,12,18,9,13,6,4,2,5,3])
const secondWave = wave([2,4,3,8,15,12,18,21,14,9,7,13,6,3,8,4,7,12,8,10,5,4,2,3])

const record = scene('record', 'Automatic start', `
  <div class="nt-card">
    <div class="nt-meeting">${meet}<b>Google Meet</b>${icon('calendar')}</div>
    <div class="nt-dial" aria-hidden="true">
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="46"/>
        <circle cx="50" cy="50" r="46" pathLength="1" stroke-dasharray="1"/>
      </svg>
      <span><i>5</i><i>4</i><i>3</i><i>2</i><i>1</i><i>${icon('check')}</i></span>
    </div>
    <b>5-second countdown</b>
    <label class="nt-toggle"><input type="checkbox">
      <span>Try countdown</span><span>Reset preview</span>
    </label>
  </div>`)

const voices = scene('voices', 'Speaker labels', `
  <div class="nt-card">
    ${options('speaker', 'Highlight a speaker', 'Maya', 'You')}
    <div class="nt-lines">
      <div><b>Maya</b>The logo is fine. The colours feel cold to me.</div>
      <div><b>You</b>I can bring 2 warmer versions. Would Thursday work?</div>
      <div><b>Maya</b>Thursday is good. And please send the invoice to Leo, not to me.</div>
    </div>
  </div>`)

const summary = scene('summary', 'Summary templates', `
  <div class="nt-card">
    ${options('template', 'Example summary format', 'General', 'Project planning')}
    <div class="nt-sheet" aria-live="polite">
      <div>
        <b>Decided</b>The logo stays as it is.
        <b>To do, you</b>2 versions with warmer colours by Thursday. Send the invoice to Leo.
      </div>
      <div>
        <b>Thursday</b>2 versions with warmer colours.
        <b>Invoice</b>Send the invoice to Leo.
      </div>
    </div>
  </div>`)

const ask = scene('ask', 'Meeting question', `
  <div class="nt-thread">
    <div class="nt-question">Which invoices did I promise to send this week?</div>
    <div class="nt-card">
      <b>Send the invoice to Leo.</b>
      <label class="nt-toggle"><input type="checkbox">
        <span>${icon('link')} What was said ${icon('right')}</span>
      </label>
      <div class="nt-quote"><b>Maya</b>“And please send the invoice to Leo, not to me.”</div>
    </div>
  </div>`)

const room = scene('room', 'In-person meeting', `
  <div class="nt-card">
    <div class="nt-tracks" aria-hidden="true">
      <div>${firstWave}${secondWave}</div>
      <div>${secondWave}</div>
    </div>
    ${options('room', 'Show a voice from the room', 'Speaker 1', 'Speaker 2')}
    <div class="nt-quotes" aria-live="polite">
      <div>“I’ll ask the engineer and send you a price by Friday.”</div>
      <div>“What would a beam cost?”</div>
    </div>
  </div>`)

export const notesScenes = { record, voices, summary, ask, room }
