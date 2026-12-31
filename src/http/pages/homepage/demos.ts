import { icon, meet, print, studio } from './art.js'

const looks = [
  { id: 'ribbon', label: 'Motion', poster: print('ribbon'), clip: 'ribbon.mp4' },
  { id: 'casa', label: 'Photo', poster: '/daybound/casa.webp' },
  { id: 'sunset', label: 'Video', poster: '/daybound/sunset.webp', clip: 'sunset.mp4' },
  { id: 'tide', label: 'Graphic', poster: print('tide') },
  { id: 'minimal', label: 'Minimal', poster: '/daybound/minimal.svg' },
]

// Both interactive examples are local simulations. No names, emails or real slots.
function calendar(id: string) {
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
    <div class="review" hidden>
      <div class="tick">${icon('check', 26)}</div>
      <strong id="${id}-choice"></strong>
      <p id="${id}-note">Preview only. No meeting booked.</p>
      <button class="back" type="button" aria-describedby="${id}-choice ${id}-note">${icon('left', 16)} Change time</button>
    </div>
  </div>`
}

export function preview(): string {
  return `<div class="showcase">
    <section class="poster" aria-label="Interactive booking page preview" data-look="ribbon">
      <div class="paper" aria-hidden="true">
        ${looks.map(({ id, poster, clip }, i) => `
          <img data-scene="${id}" src="${poster}" alt="" ${i ? '' : 'class="active" fetchpriority="high"'}>
          ${clip ? `<video data-scene="${id}" ${i ? '' : 'class="active"'} muted loop playsinline preload="none" data-src="/daybound/${clip}"></video>` : ''}`).join('')}
      </div>
      <button class="expand" type="button" hidden aria-label="Full screen preview" aria-haspopup="dialog">
        ${icon('expand', 18)}${icon('close', 19)}
      </button>
      ${calendar('hero')}
      <div class="swatches" role="group" aria-label="Preview a style" hidden>
        ${looks.map(({ id, label, poster }, i) => `<button type="button" class="swatch" aria-label="${label} background"
          aria-pressed="${i === 0}" data-print="${id}"><img src="${poster}" alt=""><span>${label}</span></button>`).join('')}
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
      <h2 id="embeds-heading">Put your booking page on any website</h2>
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
