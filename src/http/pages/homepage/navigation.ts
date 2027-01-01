import { brandMark, escapeHtml } from '../booking.js'
import type { LandingPageOptions } from '../landing.js'
import { LIVE_PRODUCTS, publishedPages } from '../site/catalog.js'
import type { LiveProducts, Product, SitePage } from '../site/types.js'
import { SOLUTION_GROUPS } from '../site/pages-solutions.js'
import { icon } from './art.js'

export function productStatus(page: SitePage, live = LIVE_PRODUCTS): string {
  return page.kind === 'guide' || live[page.product] ? '' : ' <span class="st-tag">Upcoming</span>'
}

const docs = [
  ['/docs', 'Docs'], ['/docs/api', 'REST API'], ['/docs/mcp', 'MCP'], ['/docs/self-hosting', 'Self-hosting'],
] as const

function disclosure(name: string, title: string, content: string) {
  return `<details class="st-menu st-menu-${name}" name="site-menu">
    <summary>${title}${icon('right', 14)}</summary>
    <div class="st-flyout">${content}</div>
  </details>`
}

function links(pages: SitePage[]) {
  return pages.map(p => `<a href="${p.path}">${p.label}</a>`).join('')
}

function products(pages: SitePage[], live: LiveProducts) {
  // While deeper articles wait for launch, jump into the public product tour.
  const inside = {
    booking: [],
    signing: [['prepare', 'Prepare a contract'], ['sign', 'For the person who signs'], ['proof', 'Proof and storage']],
    notes: [['record', 'Record'], ['transcript', 'Transcript'], ['summary', 'Summary']],
  }
  return `<div class="st-shelves">${pages.filter(p => p.directory).map(p => {
    const children = pages.filter(q => q.kind === 'capability' && q.product === p.product)
    return `<div>
      <a class="st-cover" href="${p.path}">${productPrint(p.product)}
        <strong>${p.label}${productStatus(p, live)}</strong></a>
      <div class="st-sublinks">${children.length ? links(children) : inside[p.product].map(([id, label]) =>
        `<a href="${p.path}#${id}">${label}</a>`).join('')}
        <a href="${p.path}#features">All features${icon('arrow', 15)}</a>
      </div>
    </div>`
  }).join('')}</div>
  <a class="st-all" href="/products">All products ${icon('arrow', 17)}</a>`
}

function library(pages: SitePage[], compare: boolean) {
  const groups = compare
    ? pages.filter(p => p.directory).map(product => ({
      title: product.label, content: links(pages.filter(p => p.kind === 'compare' && p.product === product.product)),
    })).filter(group => group.content)
    : [
      { title: 'Guides', content: links(pages.filter(p => p.kind === 'guide')) },
      { title: 'Documentation', content: docs.map(([url, label]) => `<a href="${url}">${label}</a>`).join('') },
    ]
  return `<div class="st-library">
    <span class="st-sleeve" aria-hidden="true">${compare ? '<b>vs</b>' : icon('link', 38)}</span>
    ${groups.map(g => `<div class="st-sublinks"><strong>${g.title}</strong>${g.content}</div>`).join('')}
  </div>`
}

/** Who it's for, split by whether you work alone or with others. */
function solutions(pages: SitePage[]) {
  return `<div class="st-library">
    <span class="st-sleeve" aria-hidden="true">${icon('calendar', 38)}</span>
    ${SOLUTION_GROUPS.map(({ title, paths }) => `<div class="st-sublinks"><strong>${title}</strong>${
      links(paths.flatMap(path => pages.filter(p => p.path === path)))}</div>`).join('')}
  </div>
  <a class="st-all" href="/solutions">All solutions ${icon('arrow', 17)}</a>`
}

export function marketingHeader(opts: LandingPageOptions, live = LIVE_PRODUCTS) {
  const brand = escapeHtml(opts.brandName)
  const pages = publishedPages(live)
  const login = opts.signupsOpen === false ? '' : '<a href="/login">Log in</a>'
  return `<header class="st-header">
    <a class="wordmark" href="/" aria-label="${brand} home"><img src="/daybound/mark.svg" alt="" width="34" height="32">${escapeHtml(opts.brandName.toLowerCase())}</a>
    <nav id="sections" aria-label="Main">
      ${disclosure('products', 'Products', products(pages, live))}
      ${disclosure('solutions', 'Solutions', solutions(pages))}
      ${disclosure('compare', 'Compare', library(pages, true))}
      ${disclosure('resources', 'Resources', library(pages, false))}
      <a href="/pricing">Pricing</a>
      ${login ? '<a class="phone-login" href="/login">Log in</a>' : ''}
    </nav>
    <div class="actions">
      ${login}
      <a class="button" href="/login">${login ? `Try ${brand}` : 'Sign in'}${icon('arrow', 19)}</a>
      <button class="menu" type="button" hidden aria-expanded="false" aria-label="Toggle navigation" aria-controls="sections">${icon('menu', 23)}${icon('close', 23)}</button>
    </div>
  </header>`
}

export function marketingFooter(opts: LandingPageOptions, home = false, live = LIVE_PRODUCTS) {
  const pages = publishedPages(live)
  const group = (title: string, content: string) => `<div><strong>${title}</strong>${content}</div>`
  const children = pages.filter(p => p.kind === 'capability')
  // Billing adds cancellation and withdrawal after Imprint at response time.
  return `<footer class="st-footer">
    <nav aria-label="Footer">
      <div class="st-map">
        ${group('Products', `<a href="/products">All products</a>${pages.filter(p => p.directory).map(p =>
          `<a href="${p.path}">${p.label}${productStatus(p, live)}</a>`).join('')}
          <a href="/pricing">Pricing</a>`)}
        ${group('Features', `<a href="/products/booking#features">All features</a>${links(children)}`)}
        ${group('Solutions', links(pages.filter(p => p.kind === 'solution')))}
        ${group('Compare', links(pages.filter(p => p.kind === 'compare')))}
        ${group('Guides', links(pages.filter(p => p.kind === 'guide')))}
        ${group('Documentation', docs.map(([url, label]) => `<a href="${url}">${label}</a>`).join(''))}
      </div>
      <div class="st-legal">
        <a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/dpa">Data processing agreement</a><a href="/imprint">Imprint</a>
      </div>
    </nav>
    <div class="st-salute">
      <a class="pu-mark" href="/">${brandMark(opts.brandName)}</a>
      <button class="st-dial" type="button" aria-label="Change clock design" hidden>
        <svg viewBox="0 0 100 100" aria-hidden="true" fill="none" stroke="white" stroke-linecap="round">
          <circle cx="50" cy="50" r="44" stroke-width="2.8" pathLength="60" stroke-dasharray=".1 4.9"/>
          <path d="M50 50V26" stroke-width="5"/><path d="M50 50V15" stroke-width="3"/>
          <circle cx="50" cy="50" r="2" fill="#141412" stroke="none"/>
        </svg>
      </button>
    </div>
    <div class="st-colophon">
      <span ${home ? 'id="pu-hero-clock"' : 'class="st-now"'} aria-hidden="true"></span>
      ${opts.operator ? `<p>${escapeHtml(opts.operator)}</p>` : ''}
      <a href="#top">Back to top ${icon('down', 16)}</a>
    </div>
  </footer>`
}

/** Decorative prints, with the signing field in the editor's own colours. */
const artwork: Record<Product, string> = {
  booking: `<rect x="34" y="16" width="132" height="124" rx="18" fill="white"/>
    <path d="M58 14v15m84-15v15" stroke="#151512" stroke-width="7" stroke-linecap="round"/>
    <path d="M34 43h132" stroke="#e2e1de"/>
    <path d="M53 62h94M53 82h94M53 102h94M53 122h94" stroke="#d7d6d3" stroke-width="8" stroke-linecap="round" stroke-dasharray="0 15.6"/>
    <g class="st-tick"><circle cx="115" cy="82" r="16" fill="#141412"/>
    <path d="m108 82 5 5 9-10" fill="none" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></g>`,
  signing: `<path d="M55 8h73l27 27v102q0 10-10 10H55q-10 0-10-10V18Q45 8 55 8" fill="white"/>
    <path d="M128 8v18q0 9 9 9h18" fill="#e2e1de"/>
    <path d="M62 34h36" stroke="#141412" stroke-width="7" stroke-linecap="round"/>
    <path d="M62 56h75M62 68h75M62 80h47" stroke="#dbdad7" stroke-width="4" stroke-linecap="round"/>
    <rect x="60" y="96" width="80" height="34" rx="4" stroke="#6943ed" fill="#efedff"/>
    <path class="st-script" d="M69 121c17-8 36-25 23-19s-19 31 1 14 0 15 13 0 1 11 13-1q4-3 11-2"
      fill="none" stroke="#151512" stroke-width="2.6" stroke-linecap="round" pathLength="1"/>`,
  notes: `<rect x="12" y="27" width="176" height="102" rx="19" fill="white"/>
    <g class="st-sound" stroke-linecap="round" stroke-width="5" stroke="#5d2af0">
      <path d="M30 65v6m28-22v38m28-26v14m28-18v22m28-33v44m28-26v8"/>
      <path d="M37 60v16m28-16v16m28-19v22m28-33v44m28-36v28"/>
      <path d="M44 56v24m28-11v-2m28-17v36m28-31v26m28-20v14"/>
      <path d="M51 46v44m28-28v12m28-27v42m28-29v16m28-17v18"/>
    </g>
    <path d="M32 108h136" stroke="#e2e1de" stroke-width="4" stroke-linecap="round"/>
    <path d="M32 108h57" stroke="#151512" stroke-width="4" stroke-linecap="round"/>
    <circle cx="89" cy="108" r="5" fill="#151512"/>`,
}

export function productPrint(product: Product): string {
  return `<span class="st-print st-${product}" aria-hidden="true">
    <svg viewBox="0 0 200 155">${artwork[product]}</svg>
    <span>${icon('arrow', 19)}</span>
  </span>`
}
