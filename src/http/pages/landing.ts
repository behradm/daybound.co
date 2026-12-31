/**
 * The homepage and comparison use Daybound styles. Documentation
 * keeps its existing typography and navigation.
 */

import { homepageContent } from './homepage/content.js'
import { prices } from './homepage/pricing.js'
import { brandMark, escapeHtml } from './booking.js'
import { pageCss, LANDING_CSS } from '../styles.js'

export interface LandingPageOptions {
  signupsOpen?: boolean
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

/** Exported for pages/docs.ts: the docs pages want the exact same page frame. */
export function shell(
  opts: { title: string; description: string; baseUrl: string; path?: string; homepage?: boolean; analyticsId?: string; brandName: string; noindex?: boolean; css?: string[]; jsonLd?: object },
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
${opts.noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${escapeHtml(url)}">`}
${opts.jsonLd ? `<script type="application/ld+json">${JSON.stringify(opts.jsonLd).replace(/</g, '\\u003c')}</script>` : ''}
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
  ? `<link rel="stylesheet" href="/daybound/home.css">
<link rel="stylesheet" href="/daybound/story.css">
<link rel="stylesheet" href="/daybound/showcase.css">
<link rel="stylesheet" href="/daybound/embeds.css">
<link rel="stylesheet" href="/daybound/pricing.css">
<link rel="stylesheet" href="/daybound/features.css">${(opts.css ?? []).map((file) => `\n<link rel="stylesheet" href="/daybound/${file}">`).join('')}`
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
    <a href="/products">Products</a>
    <a href="/pricing">Pricing</a>
    <a href="/calendly-alternative">Calendly alternatives</a>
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

/** Facts for search engines. No ratings: there are none to show. */
function homepageFacts(opts: LandingPageOptions): object {
  const url = `${opts.baseUrl.replace(/\/$/, '')}/`
  const offer = (name: string, price: number, unit: string) => ({
    '@type': 'Offer',
    name,
    price: String(price),
    priceCurrency: 'EUR',
    priceSpecification: { '@type': 'UnitPriceSpecification', price: String(price), priceCurrency: 'EUR', unitText: unit, valueAddedTaxIncluded: true },
  })
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Organization', '@id': `${url}#organization`, name: opts.brandName, url, logo: `${url}daybound/mark.svg`, ...(opts.operator ? { legalName: opts.operator } : {}) },
      { '@type': 'WebSite', '@id': `${url}#website`, name: opts.brandName, url, publisher: { '@id': `${url}#organization` } },
      {
        '@type': 'SoftwareApplication',
        name: opts.brandName,
        url,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        description: 'Booking pages and scheduling for one-person businesses and small teams.',
        publisher: { '@id': `${url}#organization` },
        offers: [offer('Monthly', prices.monthly, 'person per month'), offer('Yearly', prices.yearly, 'person per year')],
      },
    ],
  }
}

export function landingPage(opts: LandingPageOptions): string {
  return shell({
    title: `Booking Pages and Scheduling for Small Teams | ${opts.brandName}`,
    description: 'Personalise your booking page with photos, video and 20 designs. Try five website embeds, connect Google Calendar or Outlook and see one simple price per person.',
    baseUrl: opts.baseUrl,
    path: '/',
    homepage: true,
    brandName: opts.brandName,
    analyticsId: opts.analyticsId,
    css: ['site-nav.css'],
    jsonLd: homepageFacts(opts),
  }, homepageContent(opts))
}
