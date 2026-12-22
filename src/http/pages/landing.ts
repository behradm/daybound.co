/**
 * The homepage and comparison use Daybound styles. Documentation
 * keeps its existing typography and navigation.
 */

import { directory } from './homepage/directory.js'
import { homepageContent } from './homepage/content.js'
import { brandMark, escapeHtml } from './booking.js'
import { pageCss, LANDING_CSS } from '../styles.js'

export interface LandingPageOptions {
  signupsOpen?: boolean
  /** Alternate path when an existing host owns the features slug. */
  featuresPath?: string
  brandName: string
  baseUrl: string
  /** Path to a real, live booking page used for the "see a booking page" CTA. */
  demoPath?: string
  /**
   * The legal entity operating this deployment — same source as /privacy and
   * /terms (EngineConfig.legalOperator). Unset by default: a self-hosted
   * deployment run by nobody-in-particular has nothing honest to put here,
   * so the footer just omits the line rather than naming this repo's owner.
   */
  operator?: string
  /** GA4 measurement id (EngineConfig.analyticsId) — see `analyticsTag`. */
  analyticsId?: string
  /** Where "Start 14-day trial" leads: /coming-soon (the default) until BILLING_ENABLED, then /signup (pt9). */
  trialPath?: string
}

export interface CalendlyAlternativePageOptions {
  brandName: string
  baseUrl: string
  githubUrl?: string
  operator?: string
  analyticsId?: string
}

/**
 * Shared with pages/docs.ts, which owns the docs shell — one repo map (this
 * file) rather than two copies drifting.
 */
export const DEFAULT_GITHUB_URL = 'https://github.com/CCCrafts/punctual'

/**
 * A GA4 tag, gated behind `EngineConfig.analyticsId` — unset for every
 * deployment by default (see the doc comment on that field in ports.ts). A
 * malformed id (this is operator config, not request input, but defense in
 * depth costs nothing here) is dropped rather than interpolated into the
 * inline script.
 */
function analyticsTag(id: string | undefined): string {
  if (!id || !/^G-[A-Z0-9]+$/i.test(id)) return ''
  const safeId = escapeHtml(id)
  return `<script async src="https://www.googletagmanager.com/gtag/js?id=${safeId}"></script>
<script>
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${safeId}');
</script>`
}

/** Keep the interactive styles off the directory and documentation pages. */
function marketingStyles(path?: string) {
  const sheets = path === '/' ? ['home', 'showcase', 'embeds', 'pricing', 'features', 'story']
    : path === '/calendly-alternative' ? ['home', 'pricing'] : ['home', 'features']
  return sheets.map(name => `<link rel="stylesheet" href="/daybound/${name}.css">`).join('\n')
}

/** Exported for pages/docs.ts: the docs pages want the exact same page frame. */
export function shell(
  opts: { title: string; description: string; baseUrl: string; path?: string; homepage?: boolean; analyticsId?: string; brandName: string },
  body: string,
): string {
  const origin = opts.baseUrl.replace(/\/$/, '')
  const url = `${origin}${opts.path ?? ''}`
  const image = origin + (opts.homepage ? '/daybound/social.png' : '/og/default.png')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(opts.title)}</title>
<meta name="description" content="${escapeHtml(opts.description)}">
<meta name="color-scheme" content="${opts.homepage ? 'light' : 'light dark'}">
<meta name="theme-color" content="${opts.homepage ? '#faf9f6' : '#0E7C4C'}">
<link rel="icon" href="${opts.homepage ? '/daybound/mark.svg' : '/favicon.svg'}" type="image/svg+xml">
<link rel="canonical" href="${escapeHtml(url)}">
${analyticsTag(opts.analyticsId)}
<meta property="og:type" content="website">
<meta property="og:site_name" content="${escapeHtml(opts.brandName)}">
<meta property="og:url" content="${escapeHtml(url)}">
<meta property="og:title" content="${escapeHtml(opts.title)}">
<meta property="og:description" content="${escapeHtml(opts.description)}">
<meta property="og:image" content="${escapeHtml(image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(opts.title)}">
<meta name="twitter:description" content="${escapeHtml(opts.description)}">
<meta name="twitter:image" content="${escapeHtml(image)}">
<link rel="preload" href="/fonts/inter-variable.woff2" as="font" type="font/woff2" crossorigin>
${opts.homepage
  ? marketingStyles(opts.path)
  : `<link rel="preload" href="/fonts/schibstedgrotesk-600.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/ibmplexmono-400.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/ibmplexmono-600.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/ibmplexmono-700.woff2" as="font" type="font/woff2" crossorigin>
<style>${pageCss()}${LANDING_CSS}</style>`}
</head>
<body>
${body}
</body></html>`
}

/** Footer for the documentation pages. */
export function footer(githubUrl: string, operator: string | undefined, brandName: string): string {
  return `<footer class="pu-landing-footer">
  <nav aria-label="Footer">
    <a href="${escapeHtml(githubUrl)}">GitHub</a>
    <a href="/docs">Docs</a>
    <a href="/calendly-alternative">vs. Calendly</a>
    <a href="/privacy">Privacy</a>
    <a href="/terms">Terms</a>
    <a href="/imprint">Imprint</a>
  </nav>
  <p class="pu-muted" style="text-align:center;margin:0">
    <a class="pu-mark" href="/">${brandMark(brandName)}</a>
  </p>
  ${operator ? `<p class="pu-muted" style="text-align:center;margin:.35rem 0 0;font-size:.8125rem">${escapeHtml(operator)}</p>` : ''}
</footer>`
}

export function landingPage(opts: LandingPageOptions): string {
  return shell({
    title: `${opts.brandName} — Scheduling and electronic signatures`,
    description: 'Design your own booking page. Connect Google Calendar or Outlook and send contracts for signature with a booking or on their own. Both apps from €3 per person per month.',
    baseUrl: opts.baseUrl,
    path: '/',
    homepage: true,
    brandName: opts.brandName,
    analyticsId: opts.analyticsId,
  }, homepageContent(opts))
}

export function featuresPage(opts: LandingPageOptions): string {
  return shell({
    title: `All features — ${opts.brandName}`,
    description: 'Explore scheduling and contracts, from booking pages and calendar sync to PDF templates, signing, file requests, certificates, the REST API and MCP.',
    baseUrl: opts.baseUrl,
    path: opts.featuresPath ?? '/features',
    homepage: true,
    brandName: opts.brandName,
    analyticsId: opts.analyticsId,
  }, directory(opts))
}

/** Keep the standalone page qualitative. Dated prices are maintained in one
 * place on the homepage, alongside the links to the original price lists. */
export function calendlyAlternativePage(opts: CalendlyAlternativePageOptions): string {
  const brand = escapeHtml(opts.brandName)
  const rows = [
    ['Hosted pricing', '€4 per person a month, or €3 a month billed yearly, VAT included', 'Seat-based subscription for paid plans'],
    ['Branding', 'Logo, fonts, colour, photo and video', 'Logo, profile picture and embed colours'],
    ['On your site', 'Inline, pop-ups, floating button and corner panel', 'Inline, pop-ups and floating button'],
    ['License', 'MIT, open source', 'Proprietary'],
    ['Self-hosting', 'Available separately from hosted plans', 'Hosted by Calendly'],
  ]

  return shell({
    title: `${opts.brandName} vs Calendly`,
    description: 'Compare personalisation, website embeds and team pricing. See how each scheduling tool fits your website.',
    baseUrl: opts.baseUrl,
    path: '/calendly-alternative',
    homepage: true,
    brandName: opts.brandName,
    analyticsId: opts.analyticsId,
  }, `<div class="page">
    <header>
      <a class="wordmark" href="/"><img src="/daybound/mark.svg" alt="" width="34" height="32">${escapeHtml(opts.brandName.toLowerCase())}</a>
      <div class="actions"><a class="button" href="/#pricing">View pricing</a></div>
    </header>
    <main class="db-story db-compare db-alternative">
      <h1>${brand} vs Calendly</h1>
      <table aria-label="Comparison">
        <thead><tr><th scope="col">Feature</th><th scope="col">${brand}</th><th scope="col">Calendly</th></tr></thead>
        <tbody>${rows.map(([label, ours, theirs]) => `<tr><th scope="row">${label}</th><td>${ours}</td><td>${theirs}</td></tr>`).join('')}</tbody>
      </table>
      <p>Features vary by plan. <a href="https://calendly.com/help/embed-options-overview">Calendly embeds</a> ·
        <a href="https://calendly.com/pricing">Calendly pricing</a> · <a href="/#compare">Compare annual scheduling and signing costs</a></p>
    </main>
    <footer><a class="pu-mark" href="/">${brandMark(opts.brandName)}</a>
      ${opts.operator ? `<p>${escapeHtml(opts.operator)}</p>` : ''}
      <nav aria-label="Footer"><a href="/">Home</a><a href="/docs">Docs</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/imprint">Imprint</a></nav>
    </footer>
  </div>`)
}
