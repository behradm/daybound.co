import { brandMark, escapeHtml } from '../booking.js'
import type { LandingPageOptions } from '../landing.js'
import { google, icon, outlook, sun } from './art.js'
import { embedding, preview } from './demos.js'
import { prices, TRIAL_PATH } from './pricing.js'
import { story } from './story.js'
import { LIVE_PRODUCTS, publishedPages } from '../site/catalog.js'
import type { SitePage } from '../site/types.js'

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

/** One menu of the header: a native disclosure, so it works without scripts. */
function menu(title: string, pages: SitePage[]): string {
  return `<details class="st-menu" name="site-menu"><summary>${title}</summary><div>${pages.map((page) =>
    `<a href="${page.path}">${page.label}${LIVE_PRODUCTS[page.product] ? '' : '<span class="st-tag">Upcoming</span>'}</a>`).join('')}</div></details>`
}

/** Guides about a rival stay useful before our own product is out, so they carry no tag. */
const guideLinks = (pages: SitePage[]) => pages.map((page) => `<a href="${page.path}">${page.label}</a>`).join('')

export function marketingHeader(opts: LandingPageOptions) {
  const brand = escapeHtml(opts.brandName)
  const pages = publishedPages()
  return `<header>
      <a class="wordmark" href="/" aria-label="${brand} home"><img src="/daybound/mark.svg" alt="" width="34" height="32">${escapeHtml(opts.brandName.toLowerCase())}</a>
      <nav id="sections" aria-label="Main">
        ${menu('Products', pages.filter((page) => page.kind === 'product'))}
        ${menu('Compare', pages.filter((page) => page.kind === 'compare'))}
        <details class="st-menu" name="site-menu"><summary>Guides</summary><div>${guideLinks(pages.filter((page) => page.kind === 'guide'))}</div></details>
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

/** What the product is, in plain words, and the 3 products with their status. */
function about(brand: string): string {
  const products = publishedPages().filter((page) => page.kind === 'product' && page.path !== '/products')
  return `<section class="db-story st-about" id="about" aria-labelledby="about-title">
    <h2 id="about-title">What is ${brand}?</h2>
    <p>${brand} is a booking app for one-person businesses and small teams. You design your own booking page, connect Google Calendar or Outlook, and share a link or add booking to your website. Clients pick a free time and you both get an invite. Contract signing and a private note taker are ${LIVE_PRODUCTS.signing && LIVE_PRODUCTS.notes ? 'part of it too' : 'on the way'}.</p>
    <ul>${products.map((page) => `<li><h3><a href="${page.path}">${page.label}</a>${LIVE_PRODUCTS[page.product] ? '' : '<span class="st-tag">Upcoming</span>'}</h3><p>${escapeHtml(page.lede)}</p></li>`).join('')}</ul>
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
