/**
 * Poll pages: the one a guest votes on, and the host's three.
 *
 * The guest page shows no other guest: no names, no counts, no tiers. Every
 * form works without script. Host tools progressively enhance those forms.
 */

import { appIcon } from './dashboard-icons.js'
import { featurePrint } from './homepage/feature-art.js'
import { pollExtras } from './poll-extras.js'
import { pollIntro } from './poll-intro.js'
import type { DashboardChrome } from './dashboard.js'
import { copyButton, csrfField, dashboardShell } from './dashboard.js'
import { avatarHtml, escapeHtml, locationLabel, shellFoot, shellHead, timezoneOptionsHtml } from './booking.js'
import type { EventType, Slot, User } from '../../core/domain/types.js'
import type { Poll, PollParticipant, PollResponse, RankedOption } from '../../core/domain/polls.js'
import { MAX_POLL_OPTIONS } from '../../core/domain/polls.js'
import { formatInZone, localDatesBetween, localDateString, offsetLabel, toWallClock } from '../../core/time/zone.js'

const dayLabel = (t: number, tz: string) => formatInZone(t, tz, { weekday: 'long', month: 'long', day: 'numeric' })
const shortDay = (t: number, tz: string) => formatInZone(t, tz, { weekday: 'short', month: 'short', day: 'numeric' })
const clock = (t: number, tz: string) => formatInZone(t, tz, { hour: 'numeric', minute: '2-digit' })

function byDay(starts: number[], tz: string): number[][] {
  const days = new Map<string, number[]>()
  for (const t of starts) {
    const key = localDateString(t, tz)
    if (!days.has(key)) days.set(key, [])
    days.get(key)!.push(t)
  }
  return [...days.values()]
}

// ---------------------------------------------------------------------------
// Guest
// ---------------------------------------------------------------------------

export interface PollPageData {
  brandName: string
  baseUrl: string
  poll: Poll
  host: User
  eventType: EventType
  tz: string
  /** The zone came from the network, not from the guest: the script may correct it. */
  tzGuessed: boolean
  /** Verified address, when this browser has one. */
  email?: string
  response?: PollResponse & { answeredAt?: number | null }
  error?: string
  saved?: boolean
  bookedStart?: number
}

function pollHead(d: PollPageData): string {
  const { host, poll } = d
  const name = host.name || host.slug
  const base = d.baseUrl.replace(/\/$/, '')
  return (
    shellHead({
      title: poll.title,
      description: `${name} is finding a time that works for everyone. Mark the times that suit you.`,
      brandName: d.brandName,
      og: { url: `${base}/p/${poll.id}`, image: `${base}/og/default.png` },
    }) +
    `<div class="pu-gp"><header class="pu-gp-head">
  <div class="pu-gp-host">${avatarHtml({ key: host.avatarKey, name, size: 44 })}<p><strong>${escapeHtml(name)}</strong>${
    host.company ? ` · ${escapeHtml(host.company)}` : ''
  }<br><span>is finding a time for</span></p></div>
  <h1>${escapeHtml(poll.title)}</h1>
  ${poll.message ? `<p class="pu-gp-msg">${escapeHtml(poll.message)}</p>` : ''}
  <p class="pu-gp-facts"><span>${d.eventType.durationMinutes} min</span>${poll.places.length === 0 ? `<span>${escapeHtml(locationLabel(d.eventType))}</span>` : ''}</p>
</header>`
  )
}

const pollFoot = (d: PollPageData) => '</div>' + shellFoot(true, false, d.host.company)

export function pollPage(d: PollPageData): string {
  const { poll, tz } = d
  if (poll.status !== 'open' && poll.status !== 'booking') {
    const when = d.bookedStart
      ? `<p class="pu-gp-set-label">The meeting is set</p><p class="pu-gp-set">${escapeHtml(dayLabel(d.bookedStart, tz))}<br>${escapeHtml(clock(d.bookedStart, tz))}</p><p class="pu-muted">${escapeHtml(tz.replace(/_/g, ' '))} time. The invitation is in your email.</p>`
      : '<p>This poll is closed.</p>'
    return pollHead(d) + `<section class="pu-card pu-gp-card">${when}</section>` + pollFoot(d)
  }
  const answer = (t: number) => d.response?.answers[String(t)]
  const minutes = d.eventType.durationMinutes
  const row = (t: number) => {
    const opt = (value: string, label: string, on: boolean) =>
      `<label class="pu-vote-${value}"><input type="radio" name="t_${t}" value="${value}"${on ? ' checked' : ''}><span>${label}</span></label>`
    // No answer reads as "no", so nothing starts selected: a guest sees
    // exactly what they chose, and a page with no clicks says so.
    return `<fieldset class="pu-gp-time">
  <legend class="pu-sr">${escapeHtml(dayLabel(t, tz))}, ${escapeHtml(clock(t, tz))}</legend>
  <p class="pu-gp-clock" aria-hidden="true"><strong>${escapeHtml(clock(t, tz))}</strong><span>to ${escapeHtml(clock(t + minutes * 60_000, tz))}</span></p>
  <span class="pu-vote">${opt('yes', 'Yes', answer(t) === 'yes')}${opt('maybe', 'If needed', answer(t) === 'maybe')}${opt('no', 'No', d.response?.answeredAt != null && !answer(t))}</span>
</fieldset>`
  }
  const places =
    poll.places.length > 0
      ? `<section class="pu-card pu-gp-card"><h2>Where would you like to meet?</h2>
${poll.places.map((p) => `<label class="pu-check"><input type="checkbox" name="place" value="${escapeHtml(p)}"${d.response?.places.includes(p) ? ' checked' : ''}> ${escapeHtml(p)}</label>`).join('\n')}</section>`
      : ''
  const who = d.email
    ? `<p class="pu-gp-as">Answering as <strong>${escapeHtml(d.email)}</strong></p><input type="hidden" name="email" value="${escapeHtml(d.email)}">`
    : `<label for="email">Your email</label><input id="email" name="email" type="email" autocomplete="email" required maxlength="254">
  <p class="pu-gp-small">We send a six-digit code to check it is you. No account needed.</p>`
  return (
    pollHead(d) +
    (d.saved ? '<p class="pu-gp-saved" role="status"><strong>Saved, thank you.</strong> You will get an invitation when the time is chosen. You can change your answers here until then.</p>' : '') +
    (d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : '') +
    `<form class="pu-gp-tz" method="get" action="/p/${poll.id}"><label for="pu-tz">Times in</label>
  <select id="pu-tz" name="tz" onchange="this.form.submit()">${timezoneOptionsHtml(tz)}</select>
  <noscript><button class="pu-btn pu-btn-ghost" type="submit">Set</button></noscript></form>
<form method="post" action="/p/${poll.id}">
  <input type="hidden" name="tz" value="${escapeHtml(tz)}">
  <p class="pu-gp-small">Mark every time that could work. Anything you leave counts as no.</p>
  ${byDay(poll.options, tz).map((day) => `<h2 class="pu-gp-day">${escapeHtml(dayLabel(day[0]!, tz))}</h2>${day.map(row).join('\n')}`).join('\n')}
  ${places}
  <section class="pu-card pu-gp-card">
  <label for="name" style="margin-top:0">Your name</label><input id="name" name="name" autocomplete="name" required maxlength="100" value="${escapeHtml(d.response?.name ?? '')}">
  ${who}
  <label for="note">Anything to add? <span class="pu-gp-opt">optional</span></label><textarea id="note" name="note" maxlength="500" rows="2">${escapeHtml(d.response?.note ?? '')}</textarea>
  <button class="pu-btn pu-gp-save" type="submit">${d.response?.answeredAt ? 'Update my times' : 'Save my times'}</button>
  </section>
</form>` +
    (d.tzGuessed
      ? `<script>try{var z=Intl.DateTimeFormat().resolvedOptions().timeZone;if(z&&z!==${JSON.stringify(tz)}&&!/[?&]tz=/.test(location.search))location.replace(location.pathname+'?tz='+encodeURIComponent(z))}catch(e){}</script>`
      : '') +
    pollFoot(d)
  )
}

/** The answers travel in the form, so nothing is stored for an address nobody has proven. */
export function pollCodePage(d: PollPageData & { email: string; response: PollResponse }): string {
  const r = d.response
  const hidden = (name: string, value: string) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`
  return (
    pollHead(d) +
    `<section class="pu-card pu-gp-card"><h2 style="margin-top:0">Check your email</h2>
<p>We sent a six-digit code to <strong>${escapeHtml(d.email)}</strong>. Enter it to save your times.</p>
<form method="post" action="/p/${d.poll.id}">
  ${hidden('email', d.email)}${hidden('tz', r.tz)}${hidden('name', r.name)}${hidden('note', r.note)}
  ${Object.entries(r.answers).map(([t, v]) => hidden(`t_${t}`, v)).join('')}${r.places.map((p) => hidden('place', p)).join('')}
  <label for="code">Code</label>
  <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required autofocus style="max-width:12rem;font-family:var(--pu-font-mono);font-size:1.25rem">
  ${d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : ''}
  <p style="margin-top:1.25rem"><button class="pu-btn" type="submit">Confirm</button></p>
</form>
<p class="pu-muted" style="font-size:.8125rem">Nothing there? Look in spam, or go back and check the address.</p></section>` +
    pollFoot(d)
  )
}

// ---------------------------------------------------------------------------
// Host
// ---------------------------------------------------------------------------

const pollStyle = '<link rel="stylesheet" href="/daybound/polls.css">'
const pollBack = `<a class="pl-back" href="/dashboard/polls">${appIcon('next', 16)}Polls</a>`

export function pollsPage(d: DashboardChrome & { polls: Poll[] }): string {
  const label = { open: 'Open', booking: 'Booking', booked: 'Booked', closed: 'Closed' }
  const action = `<a class="pu-btn" href="/dashboard/polls/new">${appIcon('plus')}New poll</a>`
  const list = d.polls.map((p, index) => {
    const dates = byDay(p.options, d.user.tz)
    return `<li><a href="/dashboard/polls/${escapeHtml(p.id)}">
      ${featurePrint('website', `pl${index}`)}
      <span><strong>${escapeHtml(p.title)}</strong>
        <small>${p.options.length} times · ${dates.length} ${dates.length === 1 ? 'day' : 'days'}</small></span>
      <span class="pl-state" data-state="${p.status}">${label[p.status]}</span>${appIcon('next')}
    </a></li>`
  }).join('')
  return dashboardShell.top(d, 'Polls', 'polls', { overview: true }) + pollStyle +
    `<div class="pl-home"><header><h1>Polls</h1>${list ? action : ''}</header>
    ${list ? `<ul class="pl-list">${list}</ul>` : pollIntro()}</div>` + dashboardShell.bottom(d.brandName)
}

export interface NewPollData extends DashboardChrome {
  eventTypes: EventType[]
  eventType?: EventType
  today: string
  maxDays: number
  from: string
  to: string
  slots?: Slot[]
  draft?: { title: string; message: string; places: string; invitees: string; starts: number[] }
  error?: string
}

const eventFacts = (e: EventType) => [`${e.durationMinutes} min`, escapeHtml(locationLabel(e))].filter(Boolean).join(' · ')

function eventChoice(e: EventType, selected: boolean): string {
  const facts = eventFacts(e)
  const title = e.title.trim().toLowerCase().replace(/\s/g, '') === `${e.durationMinutes}min` ? '' : escapeHtml(e.title)
  return `<option value="${escapeHtml(e.id)}" data-facts="${facts}"${selected ? ' selected' : ''}>${[title, facts].filter(Boolean).join(' · ')}</option>`
}

/** The exact same calendar is returned for a full page and for week navigation.
 * Calendar keys are host-local dates. Values submitted for a vote are instants. */
export function pollTimes(d: NewPollData): string {
  const tz = d.user.tz
  const error = d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : ''
  if (!d.eventType || !d.slots) return `<div data-poll-times>${error}</div>`

  const days = localDatesBetween(Date.parse(d.from), Date.parse(d.to), 'UTC')
  const slots = new Map(byDay(d.slots.map((s) => s.start), tz).map((day) => [localDateString(day[0]!, tz), day]))
  const stamp = (date: string, opts: Intl.DateTimeFormatOptions) => formatInZone(Date.parse(date), 'UTC', opts)
  const dayButtons = days.map((date) => {
    const free = slots.has(date)
    const name = dayLabel(Date.parse(date), 'UTC')
    return `<button type="button" data-day="${date}"${free ? ` aria-controls="day-${date}"` : ''} aria-pressed="false"
      aria-label="${escapeHtml(name)}${free ? '' : ', no free times'}"${free ? '' : ' disabled'}>
      <span>${stamp(date, { weekday: 'short' })}</span><b>${Number(date.slice(-2))}</b><i></i>
    </button>`
  }).join('')

  const panels = days.map((date) => {
    const starts = slots.get(date)
    if (!starts) return ''
    const groups = new Map<string, number[]>()
    const times = new Map<number, string>()
    const seen = new Set<string>()
    const repeats = new Set<string>()
    for (const t of starts) {
      const hour = toWallClock(t, tz).hour
      const part = hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening'
      if (!groups.has(part)) groups.set(part, [])
      groups.get(part)!.push(t)
      const time = clock(t, tz)
      if (seen.has(time)) repeats.add(time)
      seen.add(time)
      times.set(t, time)
    }
    const option = (t: number) => {
      // The repeated hour when the clocks go back needs an explicit offset.
      const time = times.get(t)!
      const text = escapeHtml(repeats.has(time) ? `${time} ${offsetLabel(t, tz)}` : time)
      return `<label><input class="pu-sr" type="checkbox" name="start" value="${t}"${d.draft?.starts.includes(t) ? ' checked' : ''}>
        <span>${appIcon('tick', 14)}<span>${text}</span></span></label>`
    }
    return `<section class="pl-day" data-date="${date}" data-label="${escapeHtml(shortDay(starts[0]!, tz))}" id="day-${date}">
      <h3>${escapeHtml(dayLabel(starts[0]!, tz))}</h3>
      ${[...groups].map(([part, group]) => `<fieldset><legend>${part}</legend>
        <div class="pl-hours">${group.map(option).join('')}</div></fieldset>`).join('')}
    </section>`
  }).join('')

  const first = days[0]!
  const last = days.at(-1)!
  const month = (date: string) => stamp(date, { month: 'short' })
  const caption = first.slice(0, 7) === last.slice(0, 7)
    ? stamp(first, { month: 'long', year: 'numeric' })
    : `${month(first)}${first.slice(0, 4) === last.slice(0, 4) ? '' : ' ' + first.slice(0, 4)} – ${month(last)} ${last.slice(0, 4)}`
  return `<div data-poll-times data-from="${first}" data-to="${last}" data-event="${escapeHtml(d.eventType.id)}">
    ${error}
    <div class="pl-calendar-nav" hidden>
      <button type="button" class="pl-month" aria-controls="pl-range" aria-expanded="false" title="Choose dates">
        ${appIcon('bookings', 16)}${caption}
      </button>
      <button type="button" data-move="today">Today</button>
      <button type="button" data-move="-7" aria-label="Previous week"${first <= d.today ? ' disabled' : ''}>${appIcon('next')}</button>
      <button type="button" data-move="7" aria-label="Next week">${appIcon('next')}</button>
    </div>
    <div class="pl-dates" hidden>${dayButtons}</div>
    ${d.slots.length ? panels : `<p class="pl-none">No free times here. Try another week or <a href="/dashboard/availability">check your availability</a>.</p>`}
  </div>`
}

export function newPollPage(d: NewPollData): string {
  const v = d.draft ?? { title: '', message: '', places: '', invitees: '', starts: [] }
  const head = dashboardShell.top(d, 'New poll', 'polls', { detail: true }) + pollStyle +
    `<link rel="stylesheet" href="/daybound/poll-extras.css">
    <div class="pl-builder">${pollBack}<h1>New poll</h1>`
  const foot = '</div>' + dashboardShell.bottom(d.brandName)
  if (!d.eventTypes.length) {
    return head + `<section class="pl-setup"><h2>Start with an event type</h2>
      <p>Your poll uses a personal event type for its meeting length, location and free times.</p>
      <a class="pu-btn" href="/dashboard/event-types/new">${appIcon('plus')}New event type</a></section>` + foot
  }
  const zone = escapeHtml(d.user.tz.replace(/_/g, ' '))
  // The standalone GET form also lets a host fetch a different range without JS.
  return head + `<form id="pl-search" method="get" action="/dashboard/polls/new"></form>
    <form id="pl-form" method="post" action="/dashboard/polls" data-today="${d.today}" data-limit="${MAX_POLL_OPTIONS}" data-days="${d.maxDays}">
      ${csrfField(d.csrf)}
      <input type="hidden" name="et" value="${escapeHtml(d.eventType?.id ?? '')}">
      <input type="hidden" name="from" value="${d.from}"><input type="hidden" name="to" value="${d.to}">
      <div class="pl-editor">
        <div class="pl-fields">
          <div><label for="title">Meeting name</label>
            <input id="title" name="title" required maxlength="120" placeholder="Design review" value="${escapeHtml(v.title)}"></div>
          <div><label for="et">Event type</label>
            <select id="et" form="pl-search" name="et" required>
              ${!d.eventType ? '<option value="" disabled>Choose an event type</option>' : ''}
              ${d.eventTypes.map((e) => eventChoice(e, e.id === d.eventType?.id)).join('')}
            </select></div>
        </div>
        <div class="pl-picker">
          <header><h2>Choose times</h2><span>${appIcon('globe', 15)}${zone}</span></header>
          <div id="pl-range" class="pl-range">
            <label><span>From</span><input type="date" form="pl-search" name="from" min="${d.today}" value="${d.from}" required></label>
            <label><span>To</span><input type="date" form="pl-search" name="to" min="${d.today}" value="${d.to}" required></label>
            <button type="submit" form="pl-search" class="pu-btn pu-btn-ghost">Show free times</button>
            <button type="button" data-cancel-range hidden>Cancel</button>
            <small>Choose a range of up to ${d.maxDays} days.</small>
          </div>
          <p data-feedback role="status"></p>
          ${pollTimes(d)}
        </div>
        <div class="pl-options">
          <h2>More options <span>Optional</span></h2>
          <details class="pl-extra"${v.message ? ' open' : ''}>
            <summary>${appIcon('message')}Message to guests</summary>
            <label for="message" class="pu-sr">Message to guests</label>
            <textarea id="message" name="message" rows="3" maxlength="1000" placeholder="What should everyone know before they vote?">${escapeHtml(v.message)}</textarea>
          </details>
          ${pollExtras(v)}
        </div>
      </div>
      <aside class="pl-review" id="poll-summary" aria-label="Poll summary">
        <div class="pl-recap">
          <div class="pl-recap-head">${featurePrint('website', 'recap')}<h2 data-title>${escapeHtml(v.title || 'Your poll')}</h2></div>
          <p data-summary-facts>${d.eventType ? eventFacts(d.eventType) : ''}</p>
          <div class="pl-count" hidden>
            <strong aria-live="polite"></strong><button type="button" data-clear>Clear all</button>
          </div>
          <div data-picks></div>
          <p data-guide>Choose at least two times, up to ${MAX_POLL_OPTIONS} over ${d.maxDays} days.</p>
          <p class="pl-hold">Creating a link holds these times until you book or close the poll.</p>
          <button type="submit" class="pu-btn">${appIcon('connections')}Create poll link</button>
          <p class="pl-note">You share the link. No emails are sent yet.</p>
        </div>
      </aside>
      <a href="#poll-summary" class="pl-jump" hidden><span></span>Review poll ${appIcon('next', 16)}</a>
    </form>
    <script type="module" src="/daybound/poll-extras.js"></script>
    <script type="module" src="/daybound/polls.js"></script>` + foot
}

export interface HostPollData extends DashboardChrome {
  baseUrl: string
  poll: Poll
  eventType: EventType | null
  participants: Array<PollParticipant & { link: string }>
  ranked: RankedOption[]
  /** When the poll is booked: the meeting's start, as it stands now. */
  bookedStart?: number
  /** Booked once, but that meeting was cancelled since. */
  bookingGone?: boolean
  error?: string
}

const TIERS = [['required', 'Must attend'], ['normal', 'Normal'], ['optional', 'Optional']] as const

/** A copy control for a value that is not on screen. Clipboard only; nothing happens without script. */
function copyLink(value: string, label: string): string {
  return `<button type="button" class="pu-pl-copy" data-copy="${escapeHtml(value)}" onclick="var b=this,f=function(){window.prompt('Copy this link',b.dataset.copy)};if(!navigator.clipboard){f();return}navigator.clipboard.writeText(b.dataset.copy).then(function(){b.textContent='Copied';setTimeout(function(){b.textContent='${escapeHtml(label)}'},1500)},f)">${escapeHtml(label)}</button>`
}

function initials(p: PollParticipant): string {
  const words = (p.name || p.email).replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean)
  return escapeHtml(((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase() || '?')
}

/**
 * The host's view of one poll: who answered and how, the times as a ranked
 * board, and the booking panel beside it. The time radios live in the
 * board but belong to the booking form, through the form attribute.
 */
export function hostPollPage(d: HostPollData): string {
  const { poll, participants } = d
  const tz = d.user.tz
  const url = `${d.baseUrl.replace(/\/$/, '')}/p/${poll.id}`
  const open = poll.status === 'open' || poll.status === 'booking'
  const answered = participants.filter((p) => p.answeredAt !== null)
  const total = participants.length
  const name = (p: PollParticipant) => escapeHtml(p.name || p.email)
  const minutes = d.eventType?.durationMinutes ?? 60
  const best = answered.length > 0 ? d.ranked[0]!.start : null
  const byStart = new Map(d.ranked.map((r) => [r.start, r]))
  const pct = (n: number) => (total === 0 ? 0 : Math.round((n / total) * 100))

  const status = poll.status === 'booked'
    ? '<span class="pu-badge">Booked</span>'
    : poll.status === 'closed'
      ? '<span class="pu-badge pu-badge-neutral">Closed</span>'
      : '<span class="pu-badge">Collecting answers</span>'
  const facts = [
    `${minutes} min`,
    d.eventType ? escapeHtml(locationLabel(d.eventType)) : null,
    `${poll.options.length} times`,
    escapeHtml(tz.replace(/_/g, ' ')),
  ].filter(Boolean).join(' · ')

  const row = (t: number) => {
    const r = byStart.get(t)!
    const yes = participants.filter((p) => p.answers[String(t)] === 'yes')
    const maybe = participants.filter((p) => p.answers[String(t)] === 'maybe')
    const chips = [
      ...yes.map((p) => `<span class="pu-pl-chip" title="${name(p)}: yes">${initials(p)}</span>`),
      ...maybe.map((p) => `<span class="pu-pl-chip pu-pl-chip-maybe" title="${name(p)}: if needed">${initials(p)}</span>`),
    ].join('')
    const tags = [
      t === best ? '<span class="pu-pl-tag pu-pl-tag-best">Best</span>' : '',
      answered.length > 0 && r.missingRequired.length > 0
        ? `<span class="pu-pl-tag pu-pl-tag-warn" title="Marked must attend">Without ${r.missingRequired.map(name).join(', ')}</span>`
        : '',
    ].join('')
    const control = open
      ? `<input type="radio" name="start" value="${t}" form="pu-book" required${t === best ? ' checked' : ''} aria-label="${escapeHtml(dayLabel(t, tz))}, ${escapeHtml(clock(t, tz))}" data-when="${escapeHtml(shortDay(t, tz))}, ${escapeHtml(clock(t, tz))}">`
      : ''
    return `<label class="pu-pl-opt${t === best ? ' pu-pl-opt-best' : ''}">${control}
  <span class="pu-pl-when"><strong>${escapeHtml(clock(t, tz))}</strong><span>${escapeHtml(clock(t + minutes * 60_000, tz))}</span></span>
  <span class="pu-pl-mid"><span class="pu-pl-bar" aria-hidden="true"><i class="pu-pl-yes" style="width:${pct(yes.length)}%"></i><i class="pu-pl-maybe" style="width:${pct(maybe.length)}%"></i></span>
    <span class="pu-pl-meta"><span>${yes.length} yes${maybe.length ? ` · ${maybe.length} if needed` : ''}</span>${tags}</span></span>
  <span class="pu-pl-chips">${chips}</span>
</label>`
  }

  const board = `<section class="pu-card pu-pl-board" aria-label="Times">
  <h2>Times</h2>
  ${answered.length === 0 ? '<p class="pu-muted pu-pl-hint">Nobody voted in this poll.</p>' : ''}
  ${byDay(poll.options, tz).map((day) => `<h3 class="pu-pl-day">${escapeHtml(dayLabel(day[0]!, tz))}</h3>${day.map(row).join('')}`).join('')}
  ${
    poll.places.length > 0
      ? `<p class="pu-muted pu-pl-hint">Places: ${poll.places.map((pl) => `${escapeHtml(pl)} ${participants.filter((p) => p.places.includes(pl)).length}`).join(' · ')}</p>`
      : ''
  }
</section>`

  const share = open
    ? `<section class="pl-share">
  <div><h2>${answered.length ? 'Share your poll' : 'Your poll is ready'}</h2>
    <p>Send this link to your guests.</p></div>
  <div class="pl-share-actions">
    <div class="pu-url"><input class="pu-url-input" readonly value="${escapeHtml(url)}" aria-label="Poll link">${copyButton(url)}</div>
    <a class="pl-preview" href="${escapeHtml(url)}" target="_blank" rel="noopener">${appIcon('preview', 16)}Preview poll</a>
  </div>
</section>`
    : ''

  const book = open && best !== null
    ? `<form id="pu-book" method="post" action="/dashboard/polls/${poll.id}/book" class="db-savebar is-shown pl-book">${csrfField(d.csrf)}
  <div>
    <strong data-book-when aria-live="polite">${escapeHtml(shortDay(best, tz))}, ${escapeHtml(clock(best, tz))}</strong>
    <input name="address" maxlength="300" aria-label="Address, if you meet in person" placeholder="In person? Address">
    <button class="pu-btn" type="submit" title="Everyone in People gets an invitation, answered or not. Nobody sees the others' addresses.">Book and invite ${total}</button>
  </div>
</form>`
    : ''

  const booked = poll.bookingId
    ? d.bookingGone
      ? `<section class="pu-card pu-pl-done"><h2>Cancelled</h2><p>The meeting from this poll was cancelled. <a href="/dashboard/bookings/${encodeURIComponent(poll.bookingId)}">See the booking</a></p></section>`
      : `<section class="pu-card pu-pl-done"><h2>Booked</h2>${
        d.bookedStart ? `<p><strong>${escapeHtml(dayLabel(d.bookedStart, tz))}, ${escapeHtml(clock(d.bookedStart, tz))}</strong></p>` : ''
      }<p><a href="/dashboard/bookings/${encodeURIComponent(poll.bookingId)}">Open the booking</a> to move or cancel it for everyone.</p></section>`
    : ''

  const person = (p: PollParticipant & { link: string }) => {
    const state = p.answeredAt === null
      ? '<span class="pu-pl-state pu-pl-state-wait">Waiting</span>'
      : `<span class="pu-pl-state">Answered ${escapeHtml(shortDay(p.answeredAt, tz))}</span>`
    const seg = TIERS.map(([value, label]) =>
      `<label><input type="radio" name="tier_${escapeHtml(p.email)}" value="${value}"${p.tier === value ? ' checked' : ''} onchange="this.form.requestSubmit()">${label}</label>`,
    ).join('')
    return `<li class="pu-pl-person">
  <span class="pu-pl-avatar" aria-hidden="true">${initials(p)}</span>
  <span class="pu-pl-who"><strong>${name(p)}</strong> ${state}<br><span class="pu-muted">${escapeHtml(p.email)}${p.listed ? '' : ' · not on your list'}</span>${p.note ? `<br><span class="pu-pl-note">“${escapeHtml(p.note)}”</span>` : ''}</span>
  <span class="pu-seg pu-pl-tier" role="radiogroup" aria-label="How important ${name(p)} is">${seg}</span>
  ${open ? copyLink(p.link, 'Copy personal link') : ''}
</li>`
  }

  const people =
    total === 0
      ? ''
      : `<form method="post" action="/dashboard/polls/${poll.id}/people" class="pu-card pu-pl-people">${csrfField(d.csrf)}
  <h2>People</h2>
  <p class="pu-pl-hint">Only you can see these priorities. Personal links skip email verification. Share each one only with its recipient.</p>
  <ul>${participants.map(person).join('')}</ul>
  <noscript><button class="pu-btn pu-btn-ghost" type="submit">Save importance</button></noscript>
</form>`

  return (
    dashboardShell.top(d, poll.title, 'polls', { detail: true }) + pollStyle + '<link rel="stylesheet" href="/daybound/save-bar.css">' + pollBack +
    `
<header class="pu-pl-head">
  <div><h1>${escapeHtml(poll.title)}</h1><p class="pu-muted">${facts}</p></div>
  ${status}
</header>
${d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : ''}
${share}${booked}
${total ? `<div class="pu-pl-progress" aria-label="${answered.length} of ${total} answered"><span style="width:${pct(answered.length)}%"></span></div>
<p class="pu-pl-hint">${answered.length} of ${total} answered</p>` : ''}
${open && !answered.length ? `<section class="pl-wait">
  <h2>Proposed times</h2><p>Once a guest votes, you can compare replies and book the meeting.</p>
  ${byDay(poll.options, tz).map((day) => `<div><h3>${escapeHtml(shortDay(day[0]!, tz))}</h3>
    ${day.map((t) => `<span>${escapeHtml(clock(t, tz))}</span>`).join('')}</div>`).join('')}
  ${poll.places.length ? `<p>Places to vote on · ${poll.places.map(escapeHtml).join(' · ')}</p>` : ''}
</section>${people}` : `<div class="pu-pl-layout">
  <div class="pu-pl-main">${board}${people}</div>
</div>${book}`}
${open ? `<form method="post" action="/dashboard/polls/${poll.id}/close" class="pu-pl-close">${csrfField(d.csrf)}<button class="pu-btn-plain" type="submit">Close the poll without booking</button></form>` : ''}` +
    dashboardShell.bottom(d.brandName)
  )
}
