import { icon } from '../homepage/art.js'
import { a, table } from './blocks.js'
import type { Product, SiteContext } from './types.js'

/** Our assumption for each task, in minutes. Every page says that it is one. */
export const MINUTES: Record<Product, number> = { booking: 10, signing: 15, notes: 15 }

/** What each worked example counts in a month. `people` share the work. */
export const VOLUMES = {
  consultants: { people: 1, bookings: 8, contracts: 3, writeUps: 8 },
  agencies: { people: 5, bookings: 24, contracts: 5, writeUps: 24 },
  startups: { people: 1, bookings: 10, contracts: 4, writeUps: 10 },
  coaches: { people: 1, bookings: 24, contracts: 3, writeUps: 20 },
  recruiters: { people: 3, bookings: 60, contracts: 4, writeUps: 60 },
  photographers: { people: 1, bookings: 9, contracts: 5, writeUps: 6 },
}
export type Volume = (typeof VOLUMES)[keyof typeof VOLUMES]

export function duration(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return [hours ? `${hours} ${hours === 1 ? 'hour' : 'hours'}` : '', rest ? `${rest} minutes` : ''].filter(Boolean).join(' ')
}

export const bookingMinutes = (v: Volume) => v.bookings * MINUTES.booking
export const allMinutes = (v: Volume) => bookingMinutes(v) + v.contracts * MINUTES.signing + v.writeUps * MINUTES.notes

/** 1 separate tool for each job, per person a month in US dollars, paid monthly. */
const TOOLS = [
  { job: 'Booking', plan: 'Calendly Standard', dollars: 12 },
  { job: 'Contracts', plan: 'DocuSign Personal, 5 envelopes a month', dollars: 15 },
  { job: 'Meeting notes', plan: 'Granola, paid plan', dollars: 14 },
]
export const toolPrices: Array<[string, string]> = [
  ['Calendly pricing', 'https://calendly.com/pricing'],
  ['DocuSign pricing', 'https://ecom.docusign.com/en-US/plans-and-pricing/esignature'],
  ['Granola pricing', 'https://www.granola.ai/pricing'],
]
const toolTotal = (tools = TOOLS) => tools.reduce((sum, tool) => sum + tool.dollars, 0)

/** A team's total when 1 person sends every contract: 1 contract tool, the others for everyone. */
export const oneSenderTotal = (people: number) =>
  TOOLS.reduce((sum, tool) => sum + tool.dollars * (tool.job === 'Contracts' ? 1 : people), 0)

function toolsTable(people = 1): string {
  if (people === 1) {
    return table('3 separate tools for 1 person', ['Job', 'Tool and plan', 'Price, paid monthly'], [
      ...TOOLS.map(({ job, plan, dollars }) => [job, plan, `$${dollars} a month`]),
      ['Together', '3 subscriptions', `$${toolTotal()} a month`],
    ])
  }
  return table(`3 separate tools for ${people} people`, ['Job', 'Tool and plan', '1 person, paid monthly', `${people} people, paid monthly`], [
    ...TOOLS.map(({ job, plan, dollars }) => [job, plan, `$${dollars} a month`, `$${dollars * people} a month`]),
    ['Together', '3 subscriptions per person', `$${toolTotal()} a month`, `$${toolTotal() * people} a month`],
  ])
}

export function costElsewhere(people = 1): string {
  return `<div class="sx-receipt">${toolsTable(people)}</div>`
}

type Task = [task: string, count: number, unit: string, product: Product]
const tasks: Record<Product, string> = { booking: 'Bookings', signing: 'Contracts', notes: 'Write-ups' }
const upcoming = '<span class="st-status">Upcoming</span>'

function monthControl(c: SiteContext, [, count, , product]: Task) {
  const name = tasks[product]
  return `<div class="sx-control">
    <label for="sx-${product}"><span>${name}${c.live[product] ? '' : upcoming}</span>
      <small id="sx-hint-${product}">${MINUTES[product]} min each</small>
    </label>
    <div class="st-quantity">
      <button type="button" aria-label="Decrease ${name.toLowerCase()}" data-step="-1">−</button>
      <input id="sx-${product}" aria-label="${name} per month" aria-describedby="sx-hint-${product}" type="number" name="${product}"
        min="0" max="9999" value="${count}" data-minutes="${MINUTES[product]}" inputmode="numeric">
      <button type="button" aria-label="Increase ${name.toLowerCase()}" data-step="1">+</button>
    </div>
  </div>`
}

/** The original worked example stays unchanged when the visitor edits their month. */
export function timeTable(c: SiteContext, caption: string, rows: Task[]): string {
  const example = table(caption, ['Task', 'How often', 'Minutes saved each time', 'Saved a month'], [
    ...rows.map(([task, count, unit, product]) => [task, `${count} ${unit}`, String(MINUTES[product]), duration(count * MINUTES[product])]),
    ['Together', '', '', duration(rows.reduce((sum, [, count, , product]) => sum + count * MINUTES[product], 0))],
  ])
  return `<div class="sx-month">
    <form hidden aria-label="Estimate time saved each month" autocomplete="off">
      <div class="sx-fields">
        <div class="sx-edit"><b>Your month</b>
          <button type="reset"><svg width="17" height="17" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11a9 9 0 1 1 1 6M3 4v7h7"/></svg>Reset</button>
        </div>
        ${rows.map(row => monthControl(c, row)).join('')}
        <small>Estimates based on the minutes shown.</small>
      </div>
      <div class="sx-dial">
        <output aria-live="polite" aria-atomic="true" for="sx-booking sx-signing sx-notes">
          <span>With all 3${c.live.signing && c.live.notes ? '' : upcoming}</span>
          <b></b>
          <span>Booking alone</span>
          <strong></strong>
        </output>
      </div>
    </form>
    <details open><summary>${caption}${icon('down', 18)}</summary>${example}</details>
  </div>`
}

const examples: Array<[string, string, Volume]> = [
  ['/solutions/consultants', '1 consultant', VOLUMES.consultants],
  ['/solutions/coaches', '1 coach', VOLUMES.coaches],
  ['/solutions/photographers', '1 photographer', VOLUMES.photographers],
  ['/solutions/startups', '1 founder', VOLUMES.startups],
  ['/solutions/agencies', 'A studio of 5', VOLUMES.agencies],
  ['/solutions/recruiters', 'A firm of 3 recruiters', VOLUMES.recruiters],
]

/** Both scenarios use the same scale, so the difference remains visible when switching. */
export function timeComparison(c: SiteContext): string {
  const scenario = c.live.signing && c.live.notes ? '' : upcoming
  const longest = Math.max(...examples.map(([, , v]) => allMinutes(v)))
  const point = (v: Volume, minutes: number) =>
    `<span class="sx-chart" style="--sx-share:${(100 * minutes / longest).toFixed(3)}%;--sx-book:${(100 * bookingMinutes(v) / minutes).toFixed(3)}%;--sx-sign:${(100 * (bookingMinutes(v) + v.contracts * MINUTES.signing) / minutes).toFixed(3)}%">
      <i aria-hidden="true"></i><span>${duration(minutes)}</span>
    </span>`
  return `<div class="sx-compare">
    <div class="sx-switch" role="radiogroup" aria-label="Example months, side by side">
      <label><input type="radio" name="sx-scenario" value="book" checked><span>Booking alone</span></label>
      <label><input type="radio" name="sx-scenario" value="all"><span>All 3 ${scenario}</span></label>
    </div>
    <div class="sx-legend">
      <span>Booking</span><span>Contract signing${c.live.signing ? '' : upcoming}</span>
      <span>Note taker${c.live.notes ? '' : upcoming}</span>
    </div>
    ${table('Example months, side by side', ['Example', 'In a month', 'Saved with booking alone', 'Saved with all 3'], examples.map(([path, name, v]) => [
      a(path, name), `${v.bookings} bookings, ${v.contracts} contracts, ${v.writeUps} write-ups`,
      point(v, bookingMinutes(v)), point(v, allMinutes(v)),
    ]))}
  </div>`
}
