import { icon } from '../homepage/art.js'
import type { LiveProducts, Product, SitePage } from './types.js'

/** One set of audiences across navigation, the hub and the three products. */
export const SOLUTION_GROUPS = [
  { title: 'Working for yourself', paths: ['/solutions/consultants', '/solutions/coaches', '/solutions/photographers'] },
  { title: 'Working as a team', paths: ['/solutions/startups', '/solutions/agencies', '/solutions/recruiters'] },
] as const

type Profession = typeof SOLUTION_GROUPS[number]['paths'][number]
type Profile = {
  print: string
  mark: string
  summary: string
  title: string
  calls: string
  helps: string
  bookingDetail: string
  scenes: Record<Product, string>
}

const work: Record<Profession, Profile> = {
  '/solutions/consultants': {
    print: 'grove',
    mark: 'M1 12C1 6 6 1 12 1v11h11c0 6-5 11-11 11V12H1ZM1 23V12c6 0 11 5 11 11H1ZM12 1h11v11C17 12 12 7 12 1Z',
    summary: 'Budget, priorities and next steps',
    title: 'Freelancers and consultants',
    calls: 'Intro calls, project reviews',
    helps: 'Questions before the call, and your own design',
    bookingDetail: '3 questions',
    scenes: { booking: 'Intro call', signing: 'NDA before the intro call', notes: 'Client goals for the proposal' },
  },
  '/solutions/coaches': {
    print: 'prism',
    mark: 'M12 1a11 11 0 1 1 0 22 11 11 0 0 1 0-22Zm0 3a8 8 0 1 0 .01 16A8 8 0 0 0 12 4Zm0 2a6 6 0 1 1-.01 12A6 6 0 0 1 12 6Zm0 3a3 3 0 1 0 .01 6A3 3 0 0 0 12 9Z',
    summary: 'Session notes and next steps',
    title: 'Business and career coaches',
    calls: 'Free first calls, sessions',
    helps: 'Separate links for new and current clients',
    bookingDetail: '20 minutes',
    scenes: { booking: 'Free first call', signing: 'Coaching agreement', notes: 'Goals for the next session' },
  },
  '/solutions/photographers': {
    print: 'solar',
    mark: 'M9 0h6v7l5-5 4 4-6 6 6 6-4 4-5-5v7H9v-7l-5 5-4-4 6-6-6-6 4-4 5 5ZM12 9a3 3 0 1 0 .01 6A3 3 0 0 0 12 9Z',
    summary: 'Light, clothing and group pictures',
    title: 'Photographers and creatives',
    calls: 'Planning calls, studio visits',
    helps: 'Your own photo or video behind the page',
    bookingDetail: '20 minutes',
    scenes: { booking: 'Planning call', signing: 'Photo permission on location', notes: 'The client’s shot list' },
  },
  '/solutions/startups': {
    print: 'ribbon',
    mark: 'M10 0h4v7l5-5 3 3-5 5h7v4h-7l5 5-3 3-5-5v7h-4v-7l-5 5-3-3 5-5H0v-4h7L2 5l3-3 5 5Z',
    summary: 'Client questions and follow-up email',
    title: 'Early startups',
    calls: 'Demos, interviews, investor calls',
    helps: '1 demo link that the whole team shares',
    bookingDetail: 'Round robin',
    scenes: { booking: 'Product demo', signing: 'NDA after the booking', notes: 'Next steps from the demo' },
  },
  '/solutions/agencies': {
    print: 'tide',
    mark: 'M0 21 8 3h4L4 21Zm6 0 8-18h4l-8 18Zm6 0 8-18h4l-8 18Z',
    summary: 'Project goals, deadline and budget',
    title: 'Studios and agencies',
    calls: 'New client calls, project meetings',
    helps: 'Times when everyone you need is free',
    bookingDetail: 'Designer and lead',
    scenes: { booking: 'Kick-off', signing: 'Shared client agreement', notes: 'The brief for the designer' },
  },
  '/solutions/recruiters': {
    print: 'daybreak',
    mark: 'M1 3a9 9 0 0 1 0 18ZM23 3a9 9 0 0 0 0 18ZM12 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm0 12a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
    summary: 'Role requirements and start date',
    title: 'Recruiting firms',
    calls: 'First interviews, client briefings',
    helps: 'Interviews shared out by round robin',
    bookingDetail: 'Round robin',
    scenes: { booking: 'First interview', signing: 'Client agreement with fees', notes: 'Interview summary' },
  },
}

function monogram(job: Profile) {
  return `<svg class="so-mark" viewBox="0 0 24 24" aria-hidden="true">
    <path d="${job.mark}" fill="currentColor" fill-rule="evenodd"/>
  </svg>`
}

function tile(path: Profession) {
  const job = work[path]
  return `<span class="so-tile so-${job.print}" aria-hidden="true">${monogram(job)}</span>`
}

export function solutionsMenu(pages: SitePage[]): string {
  return `<div class="st-professions">${SOLUTION_GROUPS.map(({ title, paths }) =>
    `<div><strong>${title}</strong>${paths.map(path => {
      const page = pages.find(p => p.path === path)
      return page ? `<a href="${path}">${tile(path)}
        <span>${page.label}<small>${work[path].calls}</small></span>${icon('arrow', 17)}</a>` : ''
    }).join('')}</div>`,
  ).join('')}</div><a class="st-all" href="/solutions">All solutions ${icon('arrow', 17)}</a>`
}

export const PRODUCT_NAMES = { booking: 'Booking', signing: 'Contract signing', notes: 'Note taker' }
const products = ['booking', 'signing', 'notes'] as const

/** Small, self-contained product samples. No submission, recording or sending. */
function sample(job: Profile, product: Product): string {
  switch (product) {
    case 'booking':
      return `<div class="so-calendar">
        <div>${icon('calendar')} Thursday</div>
        <div role="radiogroup" aria-label="Example time on Thursday">
          ${['09:00', '11:00', '14:30'].map((time, i) => `<label>
            <input type="radio" name="so-time" value="${time}" ${i === 1 ? 'checked' : ''}>
            <span>${time}</span></label>`).join('')}
        </div>
      </div>`
    case 'signing':
      return `<div class="so-signature">
        <div>${appIcon(product)} Signature</div>
        <svg viewBox="0 0 188 52" fill="none" aria-hidden="true">
          <path d="M9 43C64 27 74 -16 43 15S16 64 64 25Q47 55 78 28C71 40 87 38 106 21Q94 43 144 29L177 24"
            stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round" pathLength="1"/>
        </svg>
      </div>`
    case 'notes':
      return `<div class="so-audio">
        <svg viewBox="0 0 288 40" stroke-width="3" stroke-linecap="round" aria-hidden="true">
          ${Array.from({length: 48}, (_, i) => {
            const h = 2 + Math.round(16 * Math.abs(Math.sin(i * .28) * Math.cos(i * 1.1)))
            return `<path d="M${i * 6 + 2} ${20 - h}v${2 * h}" />`
          }).join('')}
        </svg>
        <div>${job.summary}</div>
      </div>`
  }
}

export function solutionCover(path: string, live: LiveProducts): string {
  const role = SOLUTION_GROUPS.flatMap(g => [...g.paths]).find(p => p === path)
  if (!role) return ''
  const job = work[role]
  return `<div class="so-cover so-${job.print}">
    <div class="so-sample" role="group" aria-label="Product examples">
      <div aria-live="polite" aria-atomic="true">${products.map((product, i) =>
        `<div class="so-scene" ${i ? 'hidden' : ''}>
          <div class="so-app">${monogram(job)}<small>${PRODUCT_NAMES[product]}${product === 'booking' ? ' · ' + job.bookingDetail : ''}</small></div>
          <b>${job.scenes[product]}</b>
          ${sample(job, product)}
        </div>`).join('')}</div>
      <div class="so-switch" role="group" aria-label="Preview a product" hidden>
        ${products.map((product, i) => `<button type="button" aria-pressed="${i === 0}" aria-label="${PRODUCT_NAMES[product]}${live[product] ? '' : ' (upcoming)'}">
          ${appIcon(product)}<span>${product === 'signing' ? 'Signing' : PRODUCT_NAMES[product]}
            ${live.signing && live.notes ? '' : `<small class="${live[product] ? 'so-now' : 'so-later'}">${live[product] ? 'Available now' : 'Upcoming'}</small>`}</span>
        </button>`).join('')}
      </div>
    </div>
  </div>`
}

export function appIcon(product: Product) {
  if (product === 'booking') return icon('calendar')
  const d = product === 'signing'
    ? 'M4 17l1-5L16 1l5 5-11 11-6 1Zm9-13 5 5M3 22h18'
    : 'M2 10v4m4-8v12M10 2v20m4-16v12m4-10v8m4-6v4'
  return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="2" aria-hidden="true"><path d="${d}"/></svg>`
}

export function solutionIndex(): string {
  return `<section class="st-section so-index" aria-label="Who Daybound is for" id="work">
    <div class="so-heading">
      <h2>Find your kind of work</h2>
      <div class="so-filters" role="group" aria-label="Filter solutions" hidden>
        ${['All', ...SOLUTION_GROUPS.map(g => g.title)].map((title, i) =>
          `<button type="button" aria-pressed="${i === 0}">${title}</button>`).join('')}
      </div>
    </div>
    <div class="so-grid">${SOLUTION_GROUPS.map(({ paths }, i) =>
      paths.map(path => {
        const job = work[path]
        return `<a href="${path}" data-group="${i + 1}">
          <div class="so-print">${tile(path)}<span>${icon('arrow')}</span></div>
          <h3>${job.title}</h3>
          <dl><dt>What people book</dt><dd>${job.calls}</dd>
          <dt>What helps most</dt><dd>${job.helps}</dd></dl>
        </a>`
      }).join(''),
    ).join('')}</div>
  </section>`
}

/** Show the relevant use of this product even on a small screen or without JS. */
export function productSolutions(page: SitePage, live: LiveProducts): string {
  const product = page.product
  const heading = page.directory ? `${PRODUCT_NAMES[product]} in your workday${live[product] ? '' : ' <span class="st-tag">Upcoming</span>'}` : 'Solutions'
  return `<section class="db-story so-explore" id="solutions" aria-labelledby="so-title">
    <div class="so-heading"><h2 id="so-title">${heading}</h2>
      <a href="/solutions">All solutions ${icon('arrow', 18)}</a></div>
    <div class="so-roster">${SOLUTION_GROUPS.flatMap(({ paths }) => paths.map(path => {
      const job = work[path]
      const example = product === 'booking' ? `${job.scenes.booking} · ${job.bookingDetail}` : job.scenes[product]
      return `<a href="${path}">${tile(path)}
        <div><strong>${job.title}</strong><span>${page.directory ? example : job.calls}</span></div>${icon('arrow', 19)}</a>`
    })).join('')}</div>
  </section>`
}
