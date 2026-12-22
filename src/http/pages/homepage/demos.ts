import { icon, ink, meet, print, studio } from './art.js'
import { featurePrint } from './feature-art.js'

const looks = [
  { id: 'ribbon', label: 'Motion', poster: print('ribbon'), clip: 'ribbon.mp4' },
  { id: 'alps', label: 'Landscape', poster: '/daybound/alpenglow.webp' },
  { id: 'pool', label: 'Pool', poster: '/daybound/library/video-02.webp', clip: 'library/video-02.mp4' },
  { id: 'casa', label: 'Casa', poster: '/daybound/casa.webp' },
  { id: 'tide', label: 'Tide', poster: print('tide') },
  { id: 'grove', label: 'Grove', poster: print('grove') },
  { id: 'sunset', label: 'Sunset', poster: '/daybound/sunset.webp', clip: 'sunset.mp4' },
]

export function palette() {
  return looks.map(({ id, label, poster }, i) => `<button type="button" class="swatch" aria-label="${label} background"
    aria-pressed="${i === 0}" data-print="${id}" title="${label}"><img src="${poster}" alt=""></button>`).join('')
}

export const introTop = `<span class="model-top">${studio}<span><small>Bloom Studio</small><strong>Discovery call</strong></span></span>`
const logo = `<span class="logo-group">${studio}Bloom Studio</span>`

// The two front cards show a static example until the guest opens a demo.
// Render the art on the server so the hero is complete even without scripts.
function stack() {
  return `<div class="stack" data-stage="both">
    <button class="float-card agenda" disabled aria-label="Try booking a discovery call" data-demo="book">
      ${introTop}
      <span class="duration">${icon('clock')} 30 min ${meet} Google Meet</span>
      <span class="navline"><b>June</b><span>${icon('left')}${icon('right')}</span></span>
      <span class="demo-days">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((day, i) =>
        `<span${i === 1 ? ' class="sel"' : ''}>${day}<b>${14 + i}</b></span>`).join('')}</span>
      <span class="times"><span class="sel">10:00 am</span><span>1:30 pm</span><span>4:00 pm</span></span>
    </button>
    <svg class="ornament" aria-hidden="true" viewBox="0 0 70 61" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"><path d="M7 33Q17 14 17 6M22 42 48 15M32 54Q46 48 64 48"/></svg>
    <svg class="swoop" aria-hidden="true" viewBox="0 0 153 94" fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round" stroke-width="3.7"><path d="M7 4C-1 67 70 103 80 46C86 9 16 55 65 76Q100 92 141 56M118 59Q134 58 142 54Q142 64 138 77"/></svg>
    <button class="float-card sheet" disabled aria-label="Try signing the sample agreement" data-demo="sign">
      ${logo}<strong class="sheet-title" data-title>Mutual NDA</strong>
      <span class="inklines"><span></span><span></span><span></span></span>
      <span class="signedline">${ink}<span class="status">${icon('check')}Signed</span></span>
      <span class="signature-note">Nina Park</span>
    </button>
  </div>`
}

const done = `<span class="done">${icon('check', 26)}</span>`

function signingDemo() {
  return `<div class="sim" data-stage="sent" hidden>
      ${done}<h3>Discovery call booked.</h3>
      <p class="desc"><span data-choice></span> · Google Meet</p>
      <div class="follow">${featurePrint('contracts', 'follow')}<div><b data-title></b><p data-timing></p></div></div>
      <button class="button" data-demo="advance">Preview signing ${icon('next')}</button>
      <p class="tip">Preview only. No invite or email sent.</p>
    </div>
    <div class="sim" data-stage="sign" hidden>
      ${logo}<h3 data-title></h3>
      <p class="desc">Prepared for Nina Park<span data-when></span></p>
      <p class="sample-text" data-clause></p>
      <button class="signbox" aria-pressed="false" aria-label="Apply sample signature">
        <span>${icon('pen', 16)} Add sample signature</span>${ink}
      </button>
      <small>Nina Park</small>
      <button class="button" data-demo="finish" disabled>Finish signing ${icon('next')}</button>
      <p class="tip">Sample only · No real signature or email</p>
    </div>
    <div class="sim" data-stage="upload" hidden>
      ${done}<h3>Agreement signed.</h3>
      <p class="desc">Bloom Studio also requested a copy of your ID.</p>
      <div class="mock-file">${icon('file')} Sample ID.pdf <small>Demo file</small></div>
      <button class="button" data-demo="upload">Attach sample file ${icon('upload')}</button>
      <button class="text-btn" data-demo="skip">Skip for now</button>
    </div>
    <div class="sim" data-stage="done" hidden>
      ${done}<h3>All done, Nina.</h3>
      <p class="desc">In a real signing, you and Bloom Studio each get a signed copy.</p>
      <div class="stepline" data-linked>Discovery call · <span data-choice></span>${icon('check')}</div>
      <div class="stepline"><span><span data-title></span> signed</span>${icon('check')}</div>
      <div class="stepline" data-file>File received ${icon('check')}</div>
      <a class="button" href="/dashboard/contracts">Open Contracts ${icon('arrow')}</a>
      <button class="text-btn" data-demo="book">${icon('repeat')} Replay demo</button>
    </div>`
}

// Both interactive examples are local simulations. No names, emails or real slots.
function calendar(id: 'hero' | 'web') {
  return `<div class="sample" role="group" aria-label="${id === 'hero' ? 'Booking preview' : 'Embedded booking preview'}">
    <div class="host">${studio}<div><p>Bloom Studio</p><h3>Discovery call</h3></div></div>
    <div class="meta"><span>${icon('clock', 16)}30 min</span><span>${meet}Google Meet</span></div>
    <div class="schedule">
      <div class="month"><strong aria-live="polite">Pick a day</strong>
        <div class="pagers" hidden>
          <button type="button" aria-label="Previous week">${icon('left', 18)}</button>
          <button type="button" aria-label="Next week">${icon('right', 18)}</button>
        </div>
      </div>
      <div class="days" role="group" aria-label="Select a date">
        ${['Mon','Tue','Wed','Thu','Fri'].map(d => `<span>${d}</span>`).join('')}
      </div>
      <div class="slots" role="group" aria-label="Select a time">
        <span>9:00 am</span><span>1:30 pm</span><span>3:00 pm</span>
      </div>
      <div class="zone">${icon('globe', 15)}<span>Local time</span></div>
    </div>
    ${id === 'hero' ? `<button class="button" data-demo="reserve">Book for <span></span>${icon('next')}</button>
      <p class="tip">Preview only. No meeting booked.</p>` : `<div class="review" hidden>
      <div class="tick">${icon('check', 26)}</div>
      <strong id="web-choice"></strong>
      <p id="web-note">Preview only. No meeting booked.</p>
      <button class="button follow-call" data-demo="from-web">Preview signing ${icon('next', 16)}</button>
      <button class="back" type="button" aria-describedby="web-choice web-note">${icon('left', 16)} Change time</button>
    </div>`}
  </div>`
}

export function preview(): string {
  return `<div class="showcase">
    <section class="poster" aria-label="Interactive booking and contract demo" data-look="ribbon">
      <div class="paper" aria-hidden="true">
        ${looks.map(({ id, poster, clip }, i) => `
          <img data-scene="${id}" src="${poster}" alt="" ${i ? '' : 'class="active" fetchpriority="high"'}>
          ${clip ? `<video data-scene="${id}" ${i ? '' : 'class="active"'} muted loop playsinline preload="none" data-src="/daybound/${clip}"></video>` : ''}`).join('')}
      </div>
      <button class="expand" type="button" hidden aria-label="Full screen preview" aria-haspopup="dialog">
        ${icon('expand', 18)}${icon('close', 19)}
      </button>
      <button class="exit" type="button" aria-label="Close demo" hidden>${icon('close', 19)}</button>
      <div class="scene">
        ${stack()}
        <div class="sim" data-stage="book" hidden>${calendar('hero')}</div>
        ${signingDemo()}
      </div>
      <div class="swatches" role="group" aria-label="Preview a style" hidden>
        ${palette()}
      </div>
      <button class="motion" type="button" aria-label="Play background" hidden>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
          <path class="play" d="M4 2.5 14 8l-10 5.5Z"/><path class="pause" d="M3 2h3.5v12H3zm6.5 0H13v12H9.5Z"/>
        </svg>
      </button>
    </section>
    <dialog class="cinema" aria-label="Full screen booking preview"></dialog>
  </div>`
}

const embeds = [
  ['launcher', 'Corner panel'],
  ['inline', 'Inline'],
  ['button', 'Button'],
  ['text', 'Text link'],
  ['badge', 'Floating button'],
]

export function embedding(): string {
  return `<section class="embeds" id="embeds" aria-labelledby="embeds-heading" hidden>
    <div class="embed-head">
      <h2 id="embeds-heading">Book anywhere.</h2>
      <p>Try five ways to let clients book without leaving your site.</p>
    </div>
    <div class="formats" role="group" aria-label="Try an embed">
      ${embeds.map(([id, label], i) => `<button type="button" data-format="${id}" aria-pressed="${i === 0}">${label}</button>`).join('')}
    </div>
    <div class="example" data-look="ribbon" data-format="launcher" data-state="welcome" role="group" aria-label="Sample studio website">
      <div class="site-copy">
        <div class="site-brand">${studio}Bloom Studio</div>
        <p>Spaces to<br>slow down.</p>
        <button class="site-cta" type="button" hidden>Book a call ${icon('arrow', 19)}</button>
      </div>
      <button class="floating" type="button" hidden>${icon('clock', 18)} Book a call</button>
      <button class="launcher" type="button" aria-label="Close corner panel" aria-expanded="true" aria-controls="embedded">
        ${icon('calendar', 24)}${icon('down', 24)}
      </button>
      <div class="embedded" id="embedded">
        <div class="welcome">
          <div class="welcome-art">${studio}</div>
          <p>Bloom Studio</p>
          <h3>Tell us about<br>your space.</h3>
          <button type="button">See available times ${icon('right', 19)}</button>
        </div>
        ${calendar('web')}
        <button class="dismiss" type="button" aria-label="Close booking preview">${icon('close', 18)}</button>
      </div>
    </div>
  </section>`
}
