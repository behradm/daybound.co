import { google, icon, ink, outlook, studio } from './art.js'
import { featurePrint } from './feature-art.js'
import { featureCount } from './features.js'

// These are local, fictional examples. The controls only change their own preview.
const tick = `<span class="ft-done">${icon('check', 15)}</span>`

function signing() {
  return `<div class="ft-sheet trail">
    <div class="ft-line">${studio}Bloom Studio</div>
    <div class="trail-row">${icon('calendar')}<span>Discovery call<small>Nina Park · 30 min</small></span></div>
    <div class="trail-row">${icon('clock')}<span>When the meeting ends<small>Send Mutual NDA</small></span></div>
    <div class="trail-row">${icon('check')}<span>Signed copy received<small>Signing certificate available</small></span>${ink}</div>
    <button class="ft-action" type="button" data-demo="sign" hidden>Try signing ${icon('right', 17)}</button>
  </div>`
}

function assistant() {
  const requests = [
    ['Has Nina signed the NDA?', 'Agreement signed', 'Mutual NDA with Nina', '', '3:00 pm'],
    ['Move my call with Maya to 3 pm.', 'Meeting moved', 'Discovery call with Maya', '11:00 am', '3:00 pm'],
    ['When’s my next call with Leo?', 'Next meeting', 'Project review with Leo', '', '4:30 pm'],
    ['Book a call with Nina for 5 pm.', 'Meeting booked', 'Intro call with Nina', '', '5:00 pm'],
  ]
  return `<div class="ft-chat">
    <div aria-live="polite" aria-atomic="true">${requests.map(([prompt, status, title, old, time], i) => `
      <div class="ft-answer"${i ? ' hidden' : ''}>
        <div class="ft-question">${prompt}</div>
        <div class="ft-sheet">
          <div class="ft-line"><img src="/daybound/mark.svg" alt="" width="24" height="22">${status}${tick}</div>
          <strong>${title}</strong>
          <div class="ft-time">${icon('calendar')}Friday, 18 June<span></span>${old ? `<s>${old}</s>` : ''}<b>${time}</b></div>
        </div>
      </div>`).join('')}
    </div>
    <button class="ft-another" type="button" data-next hidden>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 5v6h-6m6 0a8 8 0 1 0-2 7"/></svg>Try another request
    </button>
  </div>`
}

function hours() {
  return `<div class="ft-sheet ft-hours">
    <div class="ft-line">Friday, 18 June<span class="ft-end">${google}${outlook}</span></div>
    <div class="ft-slot">9:00<span>Client call</span></div>
    <div class="ft-slot ft-break">9:30<span>15 min break</span></div>
    <div class="ft-slot"><time>9:45</time><span>Next available time</span></div>
    <button type="button" role="switch" aria-checked="true" data-break hidden>15 min between calls<i></i></button>
  </div>`
}

function team() {
  const people = ['Maya Reed', 'Leo Park', 'Nina Roy']
  return `<div class="ft-sheet ft-team">
    <div class="ft-line">Discovery call<span class="ft-end">Round robin</span></div>
    <div aria-live="polite">${people.map((name, i) => `<div class="ft-host">
      <span class="ft-face">${name.slice(0, 1)}</span>${name}
      <b${i ? ' hidden' : ''}>Next host ${icon('check')}</b>
    </div>`).join('')}</div>
    <button class="ft-action" type="button" data-next-host hidden>Simulate a booking ${icon('right')}</button>
  </div>`
}

function poll() {
  return `<div class="ft-sheet ft-poll">
    <div class="ft-line">Team lunch<span class="ft-end">3 voters</span></div>
    <div class="ft-ballot">${['Wed 16', 'Thu 17', 'Fri 18'].map((day, i) => `
      <button type="button" data-votes="${[1, 2, 1][i]}" aria-pressed="${i === 1}">
        ${day}<span>12:30 pm</span><i>${icon('check', 18)}</i>
        <b>${['1 vote', '3 votes', '1 vote'][i]}</b>
      </button>`).join('')}</div>
    <div class="ft-hint">Pick the days that work for you.</div>
  </div>`
}

function reminders() {
  return `<div class="ft-sheet ft-notices">
    <div class="ft-line">Discovery call<span class="ft-end">${icon('clock', 16)} 30 min</span></div>
    ${[['When booked', 'Calendar invitation'], ['1 day before', 'First reminder'], ['1 hour before', 'Final reminder']].map(([time, title]) =>
      `<div class="ft-note">${tick}<div><small>${time}</small><strong>${title}</strong></div></div>`).join('')}
  </div>`
}

const highlightsList = [
  {
    key: 'signing', print: 'contracts', label: 'Contracts', short: 'Sign',
    title: 'From a booked call to a signed agreement.',
    copy: 'Pick a contract for any meeting type. Send it when the client books or when the call is scheduled to end. Track signatures and file requests together.',
    link: 'Explore contracts', scene: signing,
  },
  {
    key: 'mcp', print: 'ai', label: 'AI assistant (MCP)', short: 'AI + MCP',
    title: 'Just ask your AI assistant.',
    copy: 'Connect Claude or ChatGPT through MCP. Ask what’s free, move a meeting or find out who still needs to sign.',
    link: 'Connect your assistant', href: '/docs/mcp', scene: assistant,
  },
  {
    key: 'booking-rules', print: 'availability', label: 'Availability', short: 'Hours',
    title: 'Leave room between calls.',
    copy: 'Set your hours and build in breaks. Guests only see times that fit your Google and Outlook calendars.',
    link: 'Explore booking rules', scene: hours,
  },
  {
    key: 'round-robin', print: 'teams', label: 'Team scheduling', short: 'Teams',
    title: 'Take turns or meet together.',
    copy: 'Rotate new bookings across your team. For shared calls, offer only times when every required host can join.',
    link: 'Explore team scheduling', scene: team,
  },
  {
    key: 'polls', print: 'website', label: 'Group polls', short: 'Polls',
    title: 'Find a time that works for everyone.',
    copy: 'Send a few options and let guests vote without an account. Pick the best time and book it.',
    link: 'Explore group polls', scene: poll,
  },
  {
    key: 'reminders', print: 'bookings', label: 'Reminders', short: 'Reminders',
    title: 'Give guests a heads-up.',
    copy: 'Guests get a calendar invitation when they book, then an email a day and an hour before you meet.',
    link: 'Explore reminders', scene: reminders,
  },
] as const

/** The normal links still reach the directory without JavaScript. */
export function highlights(path: string) {
  return `<section class="section-space ft-tour" id="features" aria-labelledby="features-title">
    <h2 id="features-title">Behind every booking<br>and signature.</h2>
    <a class="button ft-index-link" href="${path}" aria-label="See all ${featureCount} features"><span>See all </span>${featureCount} features${icon('arrow', 18)}</a>
    <div class="ft-tabs" aria-label="Feature previews">
      ${highlightsList.map(({ key, print, label, short }) =>
        `<a id="tab-${key}" href="${path}#feature-${key}" aria-label="${label}">${featurePrint(print, 'tab')}<span>${label}</span><span>${short}</span></a>`).join('')}
    </div>
    <div class="ft-panels">
      ${highlightsList.map((item, index) => `<div class="ft-panel" id="preview-${item.key}"${index ? ' hidden' : ''}>
        <div class="ft-intro">
          <h3>${item.title}</h3>
          <p>${item.copy}</p>
          <a href="${item.key === 'signing' ? `${path}#contracts` : 'href' in item ? item.href : `${path}#feature-${item.key}`}">${item.link}${icon('arrow', 16)}</a>
        </div>
        <div class="ft-scene" role="group" aria-label="${item.label} example">
          <div class="ft-sky" aria-hidden="true"></div>
          ${item.scene()}
        </div>
      </div>`).join('')}
    </div>
  </section>`
}
