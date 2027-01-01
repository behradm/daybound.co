import { escapeHtml } from '../booking.js'
import { icon } from '../homepage/art.js'
import { marketingFooter, marketingHeader, productPrint } from '../homepage/navigation.js'
import { featureList } from '../homepage/directory.js'
import { TRIAL_PATH } from '../homepage/pricing.js'
import { shell, type LandingPageOptions } from '../landing.js'
import { PRODUCT_NAMES, appIcon, solutionCover, productSolutions } from './solution-directory.js'
import { illustration } from './illustrations.js'
import { showcase } from './showcase.js'
import { notesFeatures, signingFeatures } from './feature-lists.js'
import { CHECKED } from './blocks.js'
import { LIVE_PRODUCTS, isWaiting, sitePage } from './catalog.js'
import type { LiveProducts, SiteContext, SitePage } from './types.js'

export interface SitePageOptions extends LandingPageOptions {
  supportEmail: string
  live?: LiveProducts
}


/** Live product: start a trial. Upcoming: an email to support, so nothing pretends to be on sale. */
function callToAction(page: SitePage, opts: SitePageOptions, live: LiveProducts): string {
  if (live[page.product]) {
    if (opts.signupsOpen === false) return `<a class="button" href="/login">Sign in${icon('arrow', 19)}</a>`
    return `<a class="button" href="${escapeHtml(opts.trialPath ?? TRIAL_PATH)}">Start 14-day trial${icon('arrow', 19)}</a>`
  }
  const subject = encodeURIComponent(`Tell me when ${PRODUCT_NAMES[page.product].toLowerCase()} is live`)
  return `<a class="button" href="mailto:${escapeHtml(opts.supportEmail)}?subject=${subject}">Tell me when our ${PRODUCT_NAMES[page.product].toLowerCase()} is live${icon('arrow', 19)}</a>`
}

/** The searchable list for the page's product. */
function features(page: SitePage, live: LiveProducts): string {
  const linked = (path: string) => {
    const other = sitePage(path)
    return !other || !isWaiting(other, live)
  }
  if (page.product === 'booking') return featureList({ linked })
  const groups = page.product === 'signing' ? signingFeatures : notesFeatures
  return featureList({ groups, linked, note: live[page.product] ? 'All of them are in the first version.' : 'Planned for the first version. The list can still change before launch.' })
}

/** The trail above the heading: the page it belongs under, when there is one. */
function parentOf(page: SitePage): SitePage | undefined {
  if (!/^\/(products|solutions)\//.test(page.path)) return undefined
  return sitePage(page.path.slice(0, page.path.lastIndexOf('/')))
}

/** Titles and destinations come from the catalogue. Mark the kind of page
 * with an icon so repeated links are recognisable across the site. */
function nextLink(page: SitePage, live: LiveProducts) {
  const [paper, symbol] = nextArt(page)
  const status = !live[page.product] && page.kind !== 'guide' ? '<span class="st-tag">Upcoming</span>' : ''
  return `<li><a href="${page.path}">
    <span class="st-paper-${paper}" aria-hidden="true">${symbol}</span>
    <span>${page.label}${status}</span>${icon('arrow', 18)}
  </a></li>`
}

function nextArt(page: SitePage) {
  if (page.kind === 'compare') return ['grove', '<b>vs</b>']
  if (page.kind === 'pricing') return ['tide', '<b>€</b>']
  if (page.kind === 'guide') return ['solar', icon('menu')]
  if (page.path.endsWith('/ai-assistants')) return ['prism', '<b>✳</b>']
  if (page.path.endsWith('/website-embeds')) return ['tide', '<b>‹/›</b>']
  if (page.product === 'signing') return ['solar', appIcon('signing')]
  if (page.product === 'notes') return ['prism', appIcon('notes')]
  if (page.path.endsWith('/page-design')) return ['ribbon', '<b>Aa</b>']
  return ['ribbon', icon('calendar')]
}

export function renderSitePage(page: SitePage, opts: SitePageOptions): string {
  const live = opts.live ?? LIVE_PRODUCTS
  const upcoming = !live[page.product]
  const origin = opts.baseUrl.replace(/\/$/, '')
  const solution = page.kind === 'solution'
  const hub = page.path === '/solutions'
  const long = page.kind === 'capability' || page.kind === 'product' || (solution && !hub)
  const banner = (title: string, text: string, closing = false) => `<section class="st-callout${closing ? ' st-final' : ''}">
    ${productPrint(page.product)}
    <div><h2>${title}</h2><p>${text}</p></div>
    ${callToAction(page, opts, live)}
  </section>`
  const context: SiteContext = {
    brand: escapeHtml(opts.brandName),
    baseUrl: origin,
    trialPath: opts.trialPath ?? TRIAL_PATH,
    live,
    banner,
  }
  const parent = parentOf(page)
  const featuresAt = page.directory ? '' : page.kind === 'solution' ? '/products/booking' : parent?.path
  const trail = [{ label: 'Home', path: '/' }, ...(parent ? [parent] : []), page]
  const related = page.related
    .map((path) => sitePage(path))
    .filter((other): other is SitePage => other !== undefined && !isWaiting(other, live))

  const ending = `${page.more ? page.more(context) : ''}
    ${page.faq ? `<section class="st-faq st-section"><h2>Questions</h2><div>${page.faq.map(([question, answer]) => `<details><summary>${escapeHtml(question)}</summary><p>${escapeHtml(answer)}</p></details>`).join('')}</div></section>` : ''}
    ${page.sources ? `<section class="st-sources st-section"><div><h2>Sources</h2><p>Read on ${CHECKED} on each company’s own website. Prices are in US dollars unless another currency is shown, and tax may be added. Prices and limits change, so check the original before you buy.</p></div>
    <ul>${page.sources.map(([label, url]) => `<li><a href="${escapeHtml(url)}">${escapeHtml(label)}${icon('arrow', 16)}</a></li>`).join('')}</ul></section>` : ''}
    ${page.closing ? banner(...page.closing, true) : ''}`

  const preview = showcase(page.path)
  const art = solution ? solutionCover(page.path, live) : preview || illustration(page, context)
  return shell({
    title: `${page.title} | ${opts.brandName}`,
    description: page.description,
    baseUrl: opts.baseUrl,
    path: page.path,
    homepage: true,
    brandName: opts.brandName,
    analyticsId: opts.analyticsId,
    noindex: isWaiting(page, live),
    css: ['site-nav.css', 'site.css', 'site-data.css',
      ...(preview || page.path === '/products' ? ['site-showcase.css'] : []),
      ...(!preview && art && !solution ? ['site-illustrations.css'] : []),
      ...(page.css ?? []), ...(long || hub ? ['site-reader.css'] : []),
      ...(page.directory ? ['site-directory.css', `site-tour-${page.product}.css`] : []),
      ...(solution || page.kind === 'product' ? ['site-audiences.css'] : []),
      ...(solution ? ['site-solutions.css', 'site-solution-journey.css', 'site-solution-maths.css'] : [])],
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: trail.map((step, index) => ({
        '@type': 'ListItem', position: index + 1, name: step.label, item: `${origin}${step.path}`,
      })),
    },
  }, `<div class="page${page.directory ? ' ft-directory' : ''}" id="top">
    ${marketingHeader(opts, live)}
    <main class="st-read-${page.product}${long || hub ? ' st-read' : ''}${hub ? ' so-hub' : ''}">
      <div class="db-story st-page"><article class="st-story st-kind-${page.kind}">
        <div class="st-intro">
          ${parent ? `<p class="st-trail"><a href="${parent.path}">${icon('left', 16)}${parent.label}</a></p>` : ''}
          ${upcoming && page.kind !== 'guide' ? `<p class="st-soon"><strong>Upcoming.</strong> Our ${PRODUCT_NAMES[page.product].toLowerCase()} isn’t available yet. ${page.kind === 'compare' ? 'The other products on this page are.' : 'This page describes what we’re building.'}</p>` : ''}
          <h1>${escapeHtml(page.h1)}</h1>
          <p class="st-lede">${escapeHtml(page.lede)}</p>
          <p class="st-action">${callToAction(page, opts, live)}${solution && !hub ? `<a class="so-tour-link" href="#workday">See how it works ${icon('down', 17)}</a>` : ''}</p>
        </div>
        ${art ? `<div class="st-art">${art}</div>` : ''}
        ${long ? `</article></div>
          <nav class="st-rail" aria-label="On this page" hidden>
            <details><summary>${icon('menu')}<span>On this page</span>${icon('right', 16)}</summary><div></div></details>
            ${featuresAt !== undefined ? `<a href="${featuresAt}#features">All features${icon(page.directory ? 'down' : 'arrow', 16)}</a>` : ''}
            <a href="#top" aria-label="Back to top">${icon('down', 18)}</a>
            <i aria-hidden="true"></i>
          </nav>
          <div class="db-story st-page st-body"><article class="st-story st-kind-${page.kind}">` : ''}
        ${page.body(context)}
        ${page.path === '/products' ? productSolutions(page, live) : ''}
        ${page.directory ? '' : ending}
      </article></div>
      ${page.directory ? `${features(page, live)}
      ${productSolutions(page, live)}
      <div class="db-story st-page st-more"><div class="st-story st-kind-${page.kind}">${ending}</div></div>` : ''}
      ${related.length ? `<nav class="db-story st-next" aria-label="Read next"><h2>Read next</h2><ul>${related.map(other => nextLink(other, live)).join('')}</ul></nav>` : ''}
    </main>
    ${marketingFooter(opts, false, live)}
  </div>
  ${['features.js', ...(long ? ['site-reader.js'] : []), ...(page.js ?? []), ...(page.directory ? ['site-directory.js'] : []),
    ...(solution ? ['site-solutions.js', 'site-solution-journey.js', ...(!hub ? ['site-solution-maths.js'] : [])] : []),
    ...(page.kind === 'capability' && page.product === 'booking' ? ['site-play.js'] : [])].map((file) => `<script src="/daybound/${file}" defer></script>`).join('\n  ')}`)
}
