import { escapeHtml } from '../booking.js'
import type { LandingPageOptions } from '../landing.js'
import { google, icon, outlook, sun } from './art.js'
import { embedding, preview } from './demos.js'
import { prices, TRIAL_PATH } from './pricing.js'
import { story } from './story.js'
import { LIVE_PRODUCTS, publishedPages } from '../site/catalog.js'
import { marketingFooter, marketingHeader, productPrint, productStatus } from './navigation.js'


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

/** What the product is, in plain words, and the 3 products with their status. */
function about(brand: string): string {
  const products = publishedPages().filter((page) => page.kind === 'product' && page.path !== '/products')
  return `<section class="db-story st-about" id="about" aria-labelledby="about-title">
    <h2 id="about-title">What is ${brand}?</h2>
    <p>${brand} is a booking app for one-person businesses and small teams. You design your own booking page, connect Google Calendar or Outlook, and share a link or add booking to your website. People pick a free time and you both get an invite. Contract signing and a private note taker are ${LIVE_PRODUCTS.signing && LIVE_PRODUCTS.notes ? 'part of it too' : 'on the way'}.</p>
    <p class="st-for">Good for ${publishedPages().filter((page) => page.kind === 'solution' && page.path !== '/solutions').map((page) => `<a href="${page.path}">${page.label.toLowerCase()}</a>`).join(', ').replace(/, (?=[^,]*$)/, ' and ')}.</p>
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
