import { brandMark, escapeHtml } from '../booking.js'
import type { LandingPageOptions } from '../landing.js'
import { google, icon, outlook, sun } from './art.js'
import { embedding, preview } from './demos.js'
import { prices, TRIAL_PATH } from './pricing.js'
import { story } from './story.js'
import { LIVE_PRODUCTS, publishedPages } from '../site/catalog.js'
import type { Product, SitePage } from '../site/types.js'

function liveDemo(path?: string): string {
  // A real booking requires a configured local event. The separate sample
  // picker never touches the host's calendar.
  const match = /^\/([a-z0-9]+(?:-[a-z0-9]+)*)\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(path ?? '')
  if (!match) return ''
  return `<section aria-label="Live demo" class="demo">
    <h2>Book a real meeting</h2>
    <a href="${match[0]}">See a booking page</a>
    <script src="/embed.js" data-user="${match[1]}" data-event="${match[2]}" data-height="560"></script>
  </section>`
}

/** "Start 14-day trial" — goes to the coming-soon page until payments are live (pt9: `trialPath`). */
function trialCta(opts: LandingPageOptions) {
  return `<a class="button" href="${escapeHtml(opts.trialPath ?? TRIAL_PATH)}">Start 14-day trial${icon('arrow', 19)}</a>`
}

function cta(opts: LandingPageOptions, text: string) {
  return `<a class="button" href="/login">${opts.signupsOpen === false ? 'Sign in' : text}${icon('arrow', 19)}</a>`
}

/** Guides about a rival stay useful before our own product is out, so they carry no tag. */
function productStatus(page: SitePage): string {
  return page.kind === 'guide' || LIVE_PRODUCTS[page.product] ? '' : ' <span class="st-tag">Upcoming</span>'
}

const menuGlyphs = {
  booking: 'M6 5h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3ZM8 3v4m8-4v4M3 10h18m-12 5 2 2 4-4',
  signing: 'M3 21h18M5 17l1-4L16 3a2.8 2.8 0 0 1 4 4L10 17H5Zm9-12 4 4',
  notes: 'M3 10v4m4.5-8v12M12 3v18m4.5-13v8M21 10v4',
  all: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
}

/** A native disclosure so the links also work without scripts. */
function menu(title: string, pages: SitePage[]): string {
  const links = pages.map((page) => {
    const glyph = page.path === '/products' ? 'all' : page.product
    const tile = page.kind === 'product' ? `<span class="st-glyph st-${glyph}" aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
        stroke-linecap="round" stroke-linejoin="round"><path d="${menuGlyphs[glyph]}"/></svg></span>` : ''
    return `<a href="${page.path}">${tile}${page.label}${productStatus(page)}${icon('right', 16)}</a>`
  })
  return `<details class="st-menu" name="site-menu"><summary>${title}${icon('right', 15)}</summary>
    <div>${links.join('')}</div></details>`
}

export function marketingHeader(opts: LandingPageOptions) {
  const brand = escapeHtml(opts.brandName)
  const pages = publishedPages()
  return `<header>
      <a class="wordmark" href="/" aria-label="${brand} home"><img src="/daybound/mark.svg" alt="" width="34" height="32">${escapeHtml(opts.brandName.toLowerCase())}</a>
      <nav id="sections" aria-label="Main">
        ${menu('Products', pages.filter((page) => page.kind === 'product'))}
        ${menu('Compare', pages.filter((page) => page.kind === 'compare'))}
        ${menu('Guides', pages.filter((page) => page.kind === 'guide'))}
        <a href="/pricing">Pricing</a>
        <a href="/docs">Docs</a>
        ${opts.signupsOpen === false ? '' : '<a class="phone-login" href="/login">Log in</a>'}</nav>
      <div class="actions">
        ${opts.signupsOpen === false ? '' : '<a href="/login">Log in</a>'}
        ${cta(opts, `Try ${brand}`)}
        <button class="menu" type="button" hidden aria-expanded="false" aria-label="Toggle navigation" aria-controls="sections">${icon('menu', 23)}${icon('close', 23)}</button>
      </div>
    </header>`
}

export function marketingFooter(opts: LandingPageOptions, home = false) {
  return `<footer>
      <div class="signature"><a class="pu-mark" href="/">${brandMark(opts.brandName)}</a>
        ${home ? '<span id="pu-hero-clock" aria-hidden="true"></span>' : ''}</div>
      ${opts.operator ? `<p>${escapeHtml(opts.operator)}</p>` : ''}
      <nav aria-label="Footer"><a href="/products">Products</a><a href="/products/booking#features">All features</a><a href="/pricing">Pricing</a><a href="/docs">Docs</a><a href="/calendly-alternative">Calendly alternatives</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/imprint">Imprint</a></nav>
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

/** What the product is, in plain words, and the 3 products with their status. */
function about(brand: string): string {
  const products = publishedPages().filter((page) => page.kind === 'product' && page.path !== '/products')
  return `<section class="db-story st-about" id="about" aria-labelledby="about-title">
    <h2 id="about-title">What is ${brand}?</h2>
    <p>${brand} is a booking app for one-person businesses and small teams. You design your own booking page, connect Google Calendar or Outlook, and share a link or add booking to your website. Clients pick a free time and you both get an invite. Contract signing and a private note taker are ${LIVE_PRODUCTS.signing && LIVE_PRODUCTS.notes ? 'part of it too' : 'on the way'}.</p>
    <ul>${products.map((page) => `<li>
      ${productPrint(page.product)}
      <h3><a href="${page.path}">${page.label}${productStatus(page)}</a></h3>
      <p>${escapeHtml(page.lede)}</p>
    </li>`).join('')}</ul>
  </section>`
}

export function homepageContent(opts: LandingPageOptions) {
  const brand = escapeHtml(opts.brandName)
  return `<div class="page" id="top">
    ${marketingHeader(opts)}
    <main>
      <section class="hero" aria-labelledby="headline">
        <div class="intro">
          <h1 id="headline">Scheduling,<br>as personal<br>as you are.${sun}</h1>
          <p>Design your booking page with photos, video and your own branding. Share a link or let clients book on your site.</p>
          <div class="calls">
            ${trialCta(opts)}
            <a class="learn" href="#pricing">From €${prices.yearlyPerMonth}/month ${icon('down', 17)}</a>
          </div>
          <div class="sync">Works with <span>${google}Google Calendar</span><span>${outlook}Outlook</span></div>
        </div>
        ${preview()}
      </section>
      ${about(brand)}
      ${embedding()}
      ${liveDemo(opts.demoPath)}
      ${story(brand, opts.signupsOpen !== false, '/products/booking', opts.trialPath)}
      <section class="end"><h2>Make it yours.</h2>${trialCta(opts)}</section>
    </main>
    ${marketingFooter(opts, true)}
  </div>
  <script>
    (function(){
      var el = document.getElementById('pu-hero-clock');
      function tick() {
        el.textContent = new Date().toLocaleTimeString('en-GB', {hour:'2-digit', minute:'2-digit'});
      }
      tick();
      el.classList.add('pu-in');
      setInterval(tick, 15000);
    })();
  </script>
  <script src="/daybound/preview.js" defer></script>
  <script src="/daybound/features.js" defer></script>`
}
