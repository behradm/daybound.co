import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { RESERVED_SLUGS } from '../../src/core/domain/slugs.js'
import { landingPage } from '../../src/http/pages/landing.js'
import { isWaiting, publishedPages, SITE_PAGES, sitemapXml } from '../../src/http/pages/site/catalog.js'
import { renderSitePage } from '../../src/http/pages/site/layout.js'

const before = { booking: true, signing: false, notes: false }
const after = { booking: true, signing: true, notes: true }
const opts = { brandName: 'Daybound', baseUrl: 'https://example.test', supportEmail: 'help@example.test', trialPath: '/signup' }
const paths = new Set([...SITE_PAGES.map((page) => page.path), '/', '/docs', '/docs/mcp', '/docs/api', '/docs/self-hosting', '/dpa', '/privacy', '/terms', '/imprint', '/login', '/signup'])

describe('the public site (pt24)', () => {
  it('has the whole sitemap, each page once', () => {
    expect(new Set(SITE_PAGES.map((page) => page.path)).size).toBe(SITE_PAGES.length)
    expect(new Set(SITE_PAGES.map((page) => page.title)).size).toBe(SITE_PAGES.length)
    expect(SITE_PAGES).toHaveLength(24)
  })

  it.each(SITE_PAGES.map((page) => [page.path, page] as const))('%s: heading, description, links and files are sound', (path, page) => {
    for (const live of [before, after]) {
      const html = renderSitePage(page, { ...opts, live })
      expect(html.match(/<h1[ >]/g)).toHaveLength(1)
      expect(`${page.title} | Daybound`.length).toBeLessThanOrEqual(70)
      expect(page.description.length).toBeGreaterThan(70)
      expect(page.description.length).toBeLessThanOrEqual(165)
      expect(html).not.toMatch(/undefined|\[object|NaN/)
      const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
      expect(new Set(ids).size).toBe(ids.length)
      for (const [, href] of html.matchAll(/<a [^>]*href="(\/[^"#?]*)[^"]*"/g)) expect(paths, `${path} links to ${href}`).toContain(href)
      for (const [, file] of html.matchAll(/(?:src|href)="(\/daybound\/[^"]+)"/g)) expect(existsSync(`${import.meta.dirname}/../../assets${file}`), file).toBe(true)
      expect(RESERVED_SLUGS.has(path.split('/')[1]!)).toBe(true)
    }
  })

  it('pairs each product and feature with a preview and exposes its launch status', () => {
    for (const page of SITE_PAGES.filter((p) => p.kind === 'product' || p.kind === 'capability')) {
      const html = renderSitePage(page, { ...opts, live: before })
      expect(html, page.path).toContain('class="st-art"')
      expect(html.includes('<strong>Upcoming.</strong>'), page.path).toBe(!before[page.product])
    }
  })

  it('identifies our row or column and labels each value when comparisons stack', () => {
    for (const page of SITE_PAGES.filter((p) => p.kind === 'compare')) {
      const html = renderSitePage(page, opts)
      expect(html, page.path).toMatch(/class="st-own(-cell)?"/)
      const values = [...html.matchAll(/<td [^>]*>(.*?)<\/td>/gs)]
      expect(values.length, page.path).toBeGreaterThan(0)
      for (const [, value] of values) expect(value, page.path).toContain('class="st-cell-label" aria-hidden="true"')
    }
  })

  it('keeps launch pages out of menus, sitemap and search until their product is live', () => {
    const waiting = SITE_PAGES.filter((page) => isWaiting(page, before))
    expect(waiting).toHaveLength(9)
    const published = publishedPages(before)
    for (const page of waiting) {
      expect(sitemapXml(opts.baseUrl, before)).not.toContain(page.path)
      expect(landingPage(opts)).not.toContain(page.path)
      for (const other of published) expect(renderSitePage(other, { ...opts, live: before }), other.path).not.toContain(`href="${page.path}"`)
      const now = renderSitePage(page, { ...opts, live: before })
      expect(now).toContain('content="noindex"')
      expect(now).toContain('<strong>Upcoming.</strong>')
      expect(now).not.toContain('Start 14-day trial')
      const later = renderSitePage(page, { ...opts, live: after })
      expect(later).not.toContain('noindex')
      expect(later).not.toContain('<strong>Upcoming.</strong>')
      expect(sitemapXml(opts.baseUrl, after)).toContain(`<loc>https://example.test${page.path}</loc>`)
    }
  })

  it('lists every public article in both navigation and footer, following each launch', () => {
    for (const live of [before, after]) {
      const html = renderSitePage(SITE_PAGES[0]!, { ...opts, live })
      for (const section of ['header', 'footer']) {
        const part = html.split(`<${section}`)[1]!.split(`</${section}>`)[0]!
        for (const page of publishedPages(live)) expect(part, section).toContain(`href="${page.path}"`)
      }
      expect(html.match(/href="\/imprint"/g)).toHaveLength(1)
    }
  })

  it('resolves homepage menu and footer links into the public product sections', () => {
    const home = landingPage(opts)
    const nav = ['header', 'footer'].map(tag => home.split(`<${tag}`)[1]!.split(`</${tag}>`)[0]!)
    const pages = publishedPages(before)
    for (const page of pages) {
      for (const part of nav) expect(part, page.path).toContain(`href="${page.path}"`)
      if (!page.directory) continue
      const html = renderSitePage(page, { ...opts, live: before })
      const fragments = [...nav.join('').matchAll(/href="([^"#]+)#([^"]+)"/g)]
        .filter(([, path]) => path === page.path).map(([, , id]) => id)
      expect(fragments).toContain('features')
      for (const id of fragments) expect(html, page.path).toContain(`id="${id}"`)
    }
  })

  it('gives search engines the price, and no ratings', () => {
    const home = landingPage(opts)
    const facts = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(home)![1]!)
    const app = facts['@graph'].find((x: { '@type': string }) => x['@type'] === 'SoftwareApplication')
    expect(app.offers.map((o: { price: string }) => o.price)).toEqual(['4', '36'])
    expect(JSON.stringify(facts)).not.toMatch(/"(aggregateRating|review)"/)
    expect(home).toContain('<title>Booking Pages and Scheduling for Small Teams | Daybound</title>')
  })
})
