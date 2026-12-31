import { escapeHtml } from '../booking.js'
import { icon } from '../homepage/art.js'
import { marketingFooter, marketingHeader } from '../homepage/content.js'
import { featureList } from '../homepage/directory.js'
import { TRIAL_PATH } from '../homepage/pricing.js'
import { shell, type LandingPageOptions } from '../landing.js'
import { CHECKED } from './blocks.js'
import { LIVE_PRODUCTS, isWaiting, sitePage } from './catalog.js'
import type { LiveProducts, SiteContext, SitePage } from './types.js'

export interface SitePageOptions extends LandingPageOptions {
  supportEmail: string
  live?: LiveProducts
}

const PRODUCT_NAMES = { booking: 'Booking', signing: 'Contract signing', notes: 'Note taker' } as const

/** Live product: start a trial. Upcoming: an email to support, so nothing pretends to be on sale. */
function callToAction(page: SitePage, opts: SitePageOptions, live: LiveProducts): string {
  if (live[page.product]) {
    if (opts.signupsOpen === false) return `<a class="button" href="/login">Sign in${icon('arrow', 19)}</a>`
    return `<a class="button" href="${escapeHtml(opts.trialPath ?? TRIAL_PATH)}">Start 14-day trial${icon('arrow', 19)}</a>`
  }
  const subject = encodeURIComponent(`Tell me when ${PRODUCT_NAMES[page.product].toLowerCase()} is live`)
  return `<a class="button" href="mailto:${escapeHtml(opts.supportEmail)}?subject=${subject}">Tell me when our ${PRODUCT_NAMES[page.product].toLowerCase()} is live${icon('arrow', 19)}</a>`
}

/** The trail above the heading: the page it belongs under, when there is one. */
function parentOf(page: SitePage): SitePage | undefined {
  if (page.path === '/products' || !page.path.startsWith('/products/')) return undefined
  return sitePage(page.path.slice(0, page.path.lastIndexOf('/')))
}

export function renderSitePage(page: SitePage, opts: SitePageOptions): string {
  const live = opts.live ?? LIVE_PRODUCTS
  const upcoming = !live[page.product]
  const origin = opts.baseUrl.replace(/\/$/, '')
  const context: SiteContext = {
    brand: escapeHtml(opts.brandName),
    baseUrl: origin,
    trialPath: opts.trialPath ?? TRIAL_PATH,
    live,
  }
  const parent = parentOf(page)
  const trail = [{ label: 'Home', path: '/' }, ...(parent ? [parent] : []), page]
  const related = page.related
    .map((path) => sitePage(path))
    .filter((other): other is SitePage => other !== undefined && !isWaiting(other, live))

  return shell({
    title: `${page.title} | ${opts.brandName}`,
    description: page.description,
    baseUrl: opts.baseUrl,
    path: page.path,
    homepage: true,
    brandName: opts.brandName,
    analyticsId: opts.analyticsId,
    noindex: isWaiting(page, live),
    css: ['site.css', ...(page.css ?? [])],
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: trail.map((step, index) => ({
        '@type': 'ListItem', position: index + 1, name: step.label, item: `${origin}${step.path}`,
      })),
    },
  }, `<div class="page${page.directory ? ' ft-directory' : ''}" id="top">
    ${marketingHeader(opts)}
    <main>
      <div class="db-story db-compare db-alternative st-page"><article>
        ${parent ? `<p class="st-trail"><a href="${parent.path}">${parent.label}</a></p>` : ''}
        ${upcoming && page.kind !== 'guide' ? `<p class="st-soon"><strong>Upcoming.</strong> Our ${PRODUCT_NAMES[page.product].toLowerCase()} isn’t available yet. ${page.kind === 'compare' ? 'The other products on this page are.' : 'This page describes what we’re building.'}</p>` : ''}
        <h1>${escapeHtml(page.h1)}</h1>
        <p class="st-lede">${escapeHtml(page.lede)}</p>
        <p>${callToAction(page, opts, live)}</p>
        ${page.body(context)}
        ${page.faq ? `<section class="st-faq"><h2>Questions</h2>${page.faq.map(([question, answer]) => `<details><summary>${escapeHtml(question)}</summary><p>${escapeHtml(answer)}</p></details>`).join('')}</section>` : ''}
        ${page.sources ? `<section><h2>Sources</h2><p>Read on ${CHECKED} on each company’s own website. Prices are in US dollars unless another currency is shown, and tax may be added. Prices and limits change, so check the original before you buy.</p>
        <ul>${page.sources.map(([label, url]) => `<li><a href="${escapeHtml(url)}">${escapeHtml(label)}</a></li>`).join('')}</ul></section>` : ''}
      </article></div>
      ${page.directory ? featureList() : ''}
      ${related.length ? `<nav class="db-story st-page st-next" aria-label="Read next"><h2>Read next</h2><ul>${related.map((other) => `<li><a href="${other.path}">${other.label}</a></li>`).join('')}</ul></nav>` : ''}
    </main>
    ${marketingFooter(opts)}
  </div>
  ${['features.js', ...(page.js ?? [])].map((file) => `<script src="/daybound/${file}" defer></script>`).join('\n  ')}`)
}
