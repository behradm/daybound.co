import { describe, expect, it } from 'vitest'
import { calendlyAlternativePage, landingPage } from '../../src/http/pages/landing.js'
import { docsIndexPage } from '../../src/http/pages/docs.js'

describe('Daybound marketing page', () => {
  const opts = { brandName: 'Daybound', baseUrl: 'https://example.test' }

  it('links to sign-up instead of pitching self-hosting or GitHub stars', () => {
    const html = landingPage(opts)
    expect(html).toMatch(/<a\b[^>]*\bhref="\/login"/)
    expect(html).not.toMatch(/self-host(?:ing| for \$0| on the free tier)|Star on GitHub/i)
  })

  it('shows only sign-in calls to action when public registration is closed', () => {
    const html = landingPage({ ...opts, signupsOpen: false })
    expect(html).toContain('href="/login">Sign in')
    expect(html).not.toMatch(/Try Daybound|Start 14-day trial|Create your page/)
  })

  it('gives the preview a still image and defers the video request to the motion preference check', () => {
    const html = landingPage(opts)
    expect(html).toContain('src="/daybound/ribbon.svg"')
    expect(html).toContain('data-src="/daybound/ribbon.mp4"')
    expect(html).toContain('<video data-scene="ribbon" class="active"')
    expect(html).not.toMatch(/<video[^>]+ src=|<video[^>]+autoplay/)
    expect(html).toContain('aria-label="Play background"')
    expect(html).toContain('Preview only. No meeting booked.')
    expect(html).toContain('content="https://example.test/daybound/social.png"')
    expect(docsIndexPage(opts)).not.toContain('/daybound/')
  })

  it('states both annual totals, the trial and the six-person cap consistently', () => {
    const html = landingPage(opts)
    expect(html).toContain('Start 14-day trial')
    expect(html).toContain('For up to 6 people')
    for (const [plan, month, year] of [['Solo', 3, 36], ['Team', 6, 72]]) {
      expect(html).toContain(`<strong>€${month}</strong> / month`)
      expect(html).toContain(`€${year} billed yearly`)
      expect(html).toContain(`€${year}<small>${plan}</small>`)
    }
    expect(html).toContain('Trial only')
    expect(html).toContain('https://calendly.com/pricing')
    expect(html).toContain('https://timetuna.com/')
    expect(html + calendlyAlternativePage(opts)).not.toMatch(/Get started free|Free, forever|self-host for \$0/)
  })

  it('keeps the two sample calendars separate from real bookings', () => {
    const html = landingPage(opts)
    expect(html).toContain('src="/daybound/casa.webp"')
    expect(html).toContain('data-src="/daybound/sunset.mp4"')
    expect(html).toContain('aria-label="Full screen preview"')
    for (const format of ['launcher', 'inline', 'button', 'text', 'badge']) {
      expect(html).toContain(`button type="button" data-format="${format}"`)
    }
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1])
    expect(new Set(ids).size).toBe(ids.length)
    expect(html).not.toContain('<form')
    expect(html.match(/No meeting booked/g)).toHaveLength(2)
  })

  it('escapes the configured brand and operator wherever they appear', () => {
    const html = landingPage({ ...opts, brandName: 'Day <b> & "Co"', operator: 'Studio <i> & "Co"' })
    expect(html).toContain('Day &lt;b&gt; &amp; &quot;Co&quot;')
    expect(html).toContain('Studio &lt;i&gt; &amp; &quot;Co&quot;')
    expect(html).not.toMatch(/Day <b>|Studio <i>/i)
  })
})

/**
 * Regression: a fresh or self-hosted deployment has no host/event type
 * seeded yet. `landingPage` used to fall back to a hardcoded demo identity
 * (/serge/30min), which made every such deployment's own homepage embed a
 * 404ing iframe and link to a booking page that doesn't exist. There is no
 * safe default demo — it must come from the deployment's own config, and the
 * page must degrade gracefully without one.
 */
describe('landingPage without a configured demo', () => {
  const opts = { brandName: 'Punctual', baseUrl: 'https://example.test' }

  it('does not embed a live demo iframe', () => {
    const html = landingPage(opts)
    expect(html).not.toContain('embed.js')
    expect(html).not.toContain('Live demo')
  })

  it('does not link to a "see a booking page" CTA', () => {
    const html = landingPage(opts)
    expect(html).not.toContain('See a booking page')
  })
})

describe('landingPage with a configured demo', () => {
  const opts = { brandName: 'Punctual', baseUrl: 'https://example.test', demoPath: '/serge/30min' }

  it('embeds the live demo for the configured host/event', () => {
    const html = landingPage(opts)
    expect(html).toContain('data-user="serge"')
    expect(html).toContain('data-event="30min"')
  })

  it('links the CTA to the same demo path', () => {
    const html = landingPage(opts)
    expect(html).toContain('href="/serge/30min">See a booking page')
  })

  it('supports hyphens in both the host and event slugs', () => {
    const html = landingPage({ ...opts, demoPath: '/my-team/intro-call' })
    expect(html).toContain('href="/my-team/intro-call"')
    expect(html).toContain('data-user="my-team"')
    expect(html).toContain('data-event="intro-call"')
  })

  it.each([
    'https://host/foo/bar',
    '//evil',
    'javascript:alert(1)',
    '/team/intro" onclick="alert(1)',
    '/team/intro/extra',
  ])('omits the demo link and embed for an invalid path %s', (demoPath) => {
    const html = landingPage({ ...opts, demoPath })
    expect(html).not.toContain('See a booking page')
    expect(html).not.toContain('embed.js')
    expect(html).not.toContain(demoPath)
  })
})

/**
 * The footer's operator line uses the same EngineConfig.legalOperator source
 * as /privacy and /terms — unset by default, so a self-hosted deployment run
 * by nobody-in-particular doesn't name this repo's owner as its own operator.
 */
describe('footer operator line', () => {
  const base = { brandName: 'Punctual', baseUrl: 'https://example.test' }

  it('omits the operator line when unset', () => {
    // Not a bare "not.toContain('CCCrafts')": the default GitHub link
    // (github.com/CCCrafts/punctual) legitimately contains that substring
    // regardless of the operator setting.
    expect(landingPage(base)).not.toContain('Creative Content Crafts (CCCrafts)')
    expect(docsIndexPage(base)).not.toContain('Creative Content Crafts (CCCrafts)')
  })

  it('shows the configured operator on both the landing and docs footers', () => {
    const opts = { ...base, operator: 'Creative Content Crafts (CCCrafts)' }
    expect(landingPage(opts)).toContain('Creative Content Crafts (CCCrafts)')
    expect(docsIndexPage(opts)).toContain('Creative Content Crafts (CCCrafts)')
  })

  it('the footer wordmark is this deployment\'s own brand, linking home', () => {
    // Daybound: the product is the deployment, so the mark is the configured
    // brand and links to "/" — not to the upstream project's site.
    for (const html of [landingPage(base), docsIndexPage(base)]) {
      expect(html).toContain(`<a class="pu-mark" href="/">${base.brandName.toLowerCase()}<span>:</span></a>`)
      expect(html).not.toContain('https://punctual.sh')
    }
  })
})

/**
 * The hero clock is decorative and JS-only (a live tick can't be
 * server-rendered) — it must never gate on `prefers-reduced-motion` in the
 * script itself, only in CSS. Gating in JS would leave the element at its
 * pre-animation `opacity:0` forever for exactly the users who need it to
 * just appear (see styles.ts's `.pu-hero-clock` / `.pu-in` rules).
 */
describe('landingPage hero clock', () => {
  const opts = { brandName: 'Punctual', baseUrl: 'https://example.test' }

  it('renders the clock element and always applies the entrance class', () => {
    const html = landingPage(opts)
    expect(html).toContain('id="pu-hero-clock"')
    const script = html.slice(html.indexOf('<script>'), html.indexOf('</script>'))
    expect(script).toContain("classList.add('pu-in')")
    // The gate belongs in CSS (styles.ts), not here — a `matchMedia` check
    // guarding `classList.add` would leave the clock at its pre-animation
    // opacity:0 forever under reduced motion instead of just appearing.
    expect(script).not.toContain('matchMedia')
  })
})

describe('calendlyAlternativePage', () => {
  const opts = { brandName: 'Punctual', baseUrl: 'https://example.test' }

  it('renders a comparison table covering license and self-hosting', () => {
    const html = calendlyAlternativePage(opts)
    expect(html).toContain('MIT, open source')
    expect(html).toContain('Self-hosting')
    expect(html).toContain('Calendly')
  })

  it('is linked from the landing page footer', () => {
    expect(landingPage(opts)).toContain('href="/calendly-alternative"')
  })

  it('describes Calendly pricing qualitatively, not with a specific figure', () => {
    // The whole point of a comparison page is that every claim is checkable
    // by the reader — a specific dollar figure for a competitor is the one
    // claim that goes stale and gets caught, so the page must stick to
    // qualitative, durable claims (see calendlyAlternativePage's doc comment).
    expect(calendlyAlternativePage(opts)).toContain('Seat-based subscription')
  })
})

/**
 * GA4 analytics on the marketing/docs pages — off by default (EngineConfig.
 * analyticsId is unset), so a self-hosted deployment never gets a
 * third-party script injected and never one pointed at this project's own
 * GA property.
 */
describe('marketing/docs page analytics', () => {
  const base = { brandName: 'Punctual', baseUrl: 'https://example.test' }

  it('loads no tracking script when unconfigured', () => {
    expect(landingPage(base)).not.toContain('googletagmanager.com')
    expect(calendlyAlternativePage(base)).not.toContain('googletagmanager.com')
    expect(docsIndexPage(base)).not.toContain('googletagmanager.com')
  })

  it('loads the configured GA4 tag when set', () => {
    const opts = { ...base, analyticsId: 'G-XGF46TP8S1' }
    const html = landingPage(opts)
    expect(html).toContain('https://www.googletagmanager.com/gtag/js?id=G-XGF46TP8S1')
    expect(html).toContain("gtag('config', 'G-XGF46TP8S1');")
  })

  it('drops a malformed id instead of interpolating it into the inline script', () => {
    const html = landingPage({ ...base, analyticsId: "'); alert(1); //" })
    expect(html).not.toContain('googletagmanager.com')
    expect(html).not.toContain('alert(1)')
  })
})
