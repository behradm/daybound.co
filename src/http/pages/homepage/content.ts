import { brandMark, escapeHtml } from '../booking.js'
import type { LandingPageOptions } from '../landing.js'
import { google, icon, outlook, sun } from './art.js'
import { embedding, preview } from './demos.js'
import { prices, trialCta } from './pricing.js'
import { story } from './story.js'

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

function cta(opts: LandingPageOptions, text: string) {
  return `<a class="button" href="${opts.signupsOpen === false ? '/login' : escapeHtml(opts.trialPath ?? '/login')}">${opts.signupsOpen === false ? 'Sign in' : text}${icon('arrow', 19)}</a>`
}

export function marketingHeader(opts: LandingPageOptions, directory = false) {
  const brand = escapeHtml(opts.brandName)
  const home = directory ? '/' : ''
  const links = `
        <a href="${home}#embeds" hidden>Embeds</a>
        <a href="${home}#how">How it works</a>
        <a href="${home}#pricing">Pricing</a>
        <a href="${home}#compare">Compare</a>
        <a href="${directory ? '#top' : '#features'}"${directory ? ' aria-current="page"' : ''}>Features</a>
        <a href="${home}#faq">FAQs</a>`
  return `<header>
      <a class="wordmark" href="/" aria-label="${brand} home"><img src="/daybound/mark.svg" alt="" width="34" height="32">${escapeHtml(opts.brandName.toLowerCase())}</a>
      <nav id="sections" aria-label="Main">${links}${opts.signupsOpen === false ? '' : '<a class="phone-login" href="/login">Log in</a>'}</nav>
      <div class="actions">
        ${opts.signupsOpen === false ? '' : '<a href="/login">Log in</a>'}
        ${cta(opts, 'Try Daybound')}
        <button class="menu" type="button" hidden aria-expanded="false" aria-label="Toggle navigation" aria-controls="sections">${icon('menu', 23)}${icon('close', 23)}</button>
      </div>
    </header>`
}

export function marketingFooter(opts: LandingPageOptions, directory = false) {
  return `<footer>
      <div class="signature"><a class="pu-mark" href="/">${brandMark(opts.brandName)}</a>
        ${directory ? '' : '<span id="pu-hero-clock" aria-hidden="true"></span>'}</div>
      ${opts.operator ? `<p>${escapeHtml(opts.operator)}</p>` : ''}
      <nav aria-label="Footer">${directory ? '<a href="/">Home</a>' : `<a href="${escapeHtml(opts.featuresPath ?? '/features')}">All features</a>`}<a href="/dashboard">Dashboard</a><a href="/docs">Docs</a><a href="/calendly-alternative">vs. Calendly</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/imprint">Imprint</a></nav>
    </footer>`
}

export function homepageContent(opts: LandingPageOptions) {
  const brand = escapeHtml(opts.brandName)
  const trialPath = opts.trialPath ? escapeHtml(opts.trialPath) : undefined
  return `<div class="page landing" id="top">
    ${marketingHeader(opts)}
    <main>
      <section class="hero" aria-labelledby="headline">
        <div class="intro">
          <h1 id="headline">Booked.<br>Signed.${sun}<br>Beautifully yours.</h1>
          <p>Design your booking page with photos, video and colour. Send contracts for signature with a booking or on their own.</p>
          <div class="calls" hidden>
            <button type="button" class="button" data-demo="book">Try a booking ${icon('next')}</button>
            <button type="button" class="text-btn" data-demo="sign">${icon('pen')} Try signing</button>
          </div>
          <a class="price-link" href="#pricing">Both apps from €${prices.yearlyPerMonth} per person per month ${icon('down', 17)}</a>
          <div class="works">Works with <span>${google}Google Calendar</span><span>${outlook}Outlook</span></div>
        </div>
        ${preview()}
      </section>
      ${embedding()}
      ${liveDemo(opts.demoPath)}
      ${story(brand, escapeHtml(opts.featuresPath ?? '/features'), trialPath)}
      <section class="lastword"><h2>Make it yours.</h2>${trialCta(trialPath)}</section>
    </main>
    ${marketingFooter(opts)}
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
  <script src="/daybound/journey.js" defer></script>
  <script src="/daybound/features.js" defer></script>`
}
