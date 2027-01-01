/**
 * The map of the public site (pt24): every product, solution, comparison and guide page
 * in one list. The router, the menus, the footer, "Read next" and
 * /sitemap.xml all read it, so a page added here is linked and listed.
 *
 * Launching a product is one change: set it to true in LIVE_PRODUCTS. That
 * removes "Upcoming", adds the product's waiting pages to the menus and the
 * sitemap, and lets search engines index them. Until then those pages answer
 * at their address, say "Upcoming", and carry noindex.
 */

import { capabilityPages, productPages } from './products.js'
import { bookingComparisons } from './compare-booking.js'
import { notesComparisons } from './compare-notes.js'
import { signingComparisons } from './compare-signing.js'
import { solutionPages } from './pages-solutions.js'
import { guidePages } from './guides.js'
import type { LiveProducts, SitePage } from './types.js'

export const LIVE_PRODUCTS: LiveProducts = { booking: true, signing: false, notes: false }

export const SITE_PAGES: readonly SitePage[] = [
  ...productPages,
  ...capabilityPages,
  ...solutionPages,
  ...bookingComparisons,
  ...signingComparisons,
  ...notesComparisons,
  ...guidePages,
]

export function sitePage(path: string): SitePage | undefined {
  return SITE_PAGES.find((page) => page.path === path)
}

/** Written, but waiting for its product: reachable, never linked or indexed. */
export function isWaiting(page: SitePage, live: LiveProducts = LIVE_PRODUCTS): boolean {
  return page.withLaunch === true && !live[page.product]
}

export function publishedPages(live: LiveProducts = LIVE_PRODUCTS): SitePage[] {
  return SITE_PAGES.filter((page) => !isWaiting(page, live))
}

const DOCS_PATHS = ['/docs', '/docs/mcp', '/docs/api', '/docs/self-hosting']

export function sitemapXml(baseUrl: string, live: LiveProducts = LIVE_PRODUCTS): string {
  const origin = baseUrl.replace(/\/$/, '')
  const paths = ['/', ...publishedPages(live).map((page) => page.path), ...DOCS_PATHS]
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((path) => `  <url><loc>${origin}${path}</loc></url>`).join('\n')}
</urlset>
`
}
