import { appIcon } from './dashboard-icons.js'

// A fictional host's view. The three illustrations share the same meeting
// and times so the reader can follow a single decision from start to finish.
const steps = [
  ['Pick a few times', 'Choose from your free slots. Daybound holds them while the poll is open.'],
  ['Share one link', 'Guests vote in their own time zone without an account. Only you see the votes.'],
  ['Book the best time', 'Compare replies and confirm a time. Everyone gets a calendar invite.'],
] as const

function cursors(): string {
  const pointer = '<svg viewBox="0 0 32 36" aria-hidden="true"><path fill="currentColor" stroke="white" stroke-width="2" stroke-linejoin="round" d="M3 3 30 19 16 22 9 34Z"/></svg>'
  return `<span class="pl-cursor">${pointer}<b>Mia</b></span><span class="pl-cursor">${pointer}<b>Leo</b></span>`
}

function faces(): string {
  const heads = [
    '<circle fill="#ffc48b" cx="20" cy="20" r="20"/><path d="M0 22V0H40V22Q28 22 24 11Q16 21 0 22"/>',
    '<circle fill="#b9acff" cx="20" cy="20" r="20"/><path d="M0 20V0H40V19Q34 10 31 16Q27 11 22 16Q14 11 12 16Q5 13 0 20"/>',
    '<circle fill="#fe99b8" cx="20" cy="20" r="20"/><path d="M0 21V0H40V25Q33 17 30 10L32 16H11L11 12Q8 19 0 21"/>',
  ]
  return `<span class="pl-faces">${heads.map((head) =>
    `<svg viewBox="0 0 40 40" fill="#282125">${head}<circle cx="16" cy="23" r="1.5"/><circle cx="26" cy="23" r="1.5"/><path d="M19 28q2.5 3 5.5 0" fill="none" stroke="#282125" stroke-width="1.5" stroke-linecap="round"/></svg>`,
  ).join('')}</span>`
}

export function pollIntro(): string {
  const options = [['Tue', '10:00 am', 2], ['Wed', '2:00 pm', 3], ['Thu', '3:30 pm', 1]] as const
  const samples = [
    `<div class="pl-mini-grid">${['Tue', 'Wed', 'Thu'].map((day, i) =>
      `<div><b>${day}</b>${['10:00', '11:30', '2:00', '3:30'].map((time, j) => `<span class="${[0, 2, 3][i] === j ? 'chosen' : ''}">${time}</span>`).join('')}</div>`,
    ).join('')}</div>`,
    `<div class="pl-votes">${options.map(([day, time, count]) =>
      `<div><span>${day} · ${time}</span><i style="--votes:${count}"></i><b>${count}/3</b></div>`,
    ).join('')}</div>`,
    `<div class="pl-confirmed"><span>${appIcon('tick', 34)}</span><b>Wednesday at 2:00 pm</b>Invitations sent</div>`,
  ]
  return `<section class="pl-intro" aria-labelledby="poll-guide">
    <div class="pl-explain">
      <h2 id="poll-guide">Find a time that works for everyone.</h2>
      <fieldset><legend class="pu-sr">Explore how a meeting poll works</legend>
        ${steps.map(([title, detail], i) => `<label>
          <input type="radio" name="example" value="${i}" class="pu-sr"${i === 1 ? ' checked' : ''}>
          <span aria-hidden="true">${i + 1}</span><span><strong>${title}</strong>${detail}</span>
        </label>`).join('')}
      </fieldset>
      <a class="pu-btn" href="/dashboard/polls/new">${appIcon('plus')}New poll</a>
    </div>
    <div class="pl-poster" aria-hidden="true">
      <div class="pl-paper">
        <div class="pl-sample-head"><span>Design review<small>30 min · Google Meet</small></span>${faces()}</div>
        ${samples.map((sample, i) => `<div class="pl-scene pl-scene-${i}">${sample}</div>`).join('')}
      </div>
      ${cursors()}
    </div>
  </section>`
}
