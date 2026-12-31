import { describe, expect, it } from 'vitest'
import { landingPage } from '../../src/http/pages/landing.js'
import { LIVE_PRODUCTS, sitePage } from '../../src/http/pages/site/catalog.js'
import { renderSitePage, type SitePageOptions } from '../../src/http/pages/site/layout.js'
import { docsIndexPage } from '../../src/http/pages/docs.js'

const render = (path: string, opts: Omit<SitePageOptions, 'supportEmail'>) =>
  renderSitePage(sitePage(path)!, { supportEmail: 'support@example.test', live: LIVE_PRODUCTS, ...opts })
const calendlyAlternativePage = (opts: Omit<SitePageOptions, 'supportEmail'>) => render('/calendly-alternative', opts)
const featuresPage = (opts: Omit<SitePageOptions, 'supportEmail'>) => render('/products/booking', opts)

describe('Daybound marketing page', () => {
  const opts = { brandName: 'Daybound', baseUrl: 'https://example.test' }

  it('links to sign-up instead of pitching self-hosting or GitHub stars', () => {
    const html = landingPage(opts)
    expect(html).toMatch(/<a\b[^>]*\bhref="\/login"/)
    expect(html).toContain('href="/docs/self-hosting"')
    expect(html.split('<main>')[1]!.split('</main>')[0]).not.toMatch(/self-host(?:ing| for \$0| on the free tier)|Star on GitHub/i)
  })

  it('keeps sign-in for existing accounts and sends every trial button to the coming-soon page (pt9)', () => {
    const html = landingPage({ ...opts, signupsOpen: false })
    expect(html).toContain('href="/login">Sign in')
    expect(html).not.toMatch(/Try Daybound|Create your page/)
    const trials = html.match(/<a class="button" href="[^"]*">Start 14-day trial/g) ?? []
    expect(trials.length).toBeGreaterThanOrEqual(4)
    for (const a of trials) expect(a).toContain('href="/coming-soon"')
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

  it('states the per-person prices, VAT and the trial consistently (pt9)', () => {
    const html = landingPage(opts)
    expect(html).toContain('Start 14-day trial')
    expect(html).toContain('<strong>€4</strong> / month')
    expect(html).toContain('<strong>€3</strong> / month')
    expect(html).toContain('€36 billed yearly, VAT included')
    expect(html).toContain('€36<small>Yearly</small>')
    expect(html).toContain('€216<small>Yearly</small>')
    expect(html).not.toMatch(/For up to 6 people|€72/)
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
    const script = html.slice(html.indexOf('<script>'), html.indexOf('</script>', html.indexOf('<script>')))
    expect(script).toContain("classList.add('pu-in')")
    // The gate belongs in CSS (styles.ts), not here — a `matchMedia` check
    // guarding `classList.add` would leave the clock at its pre-animation
    // opacity:0 forever under reduced motion instead of just appearing.
    expect(script).not.toContain('matchMedia')
  })
})

describe('calendlyAlternativePage', () => {
  const opts = { brandName: 'Punctual', baseUrl: 'https://example.test' }

  it('renders a comparison table with prices and a link to their source', () => {
    const html = calendlyAlternativePage(opts)
    expect(html).toContain('<table')
    expect(html).toContain('Calendly')
    expect(html).toContain('href="https://calendly.com/pricing"')
  })

  it('is linked from the landing page footer', () => {
    expect(landingPage(opts)).toContain('href="/calendly-alternative"')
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

// Check the public claims in the feature directory against the source.
// See dev-docs/evidence/pt7-DBA_Homepage_Features for the supporting references.
describe('feature highlights and directory', async () => {
  const { readFileSync } = await import('node:fs')
  const { featureGroups } = await import('../../src/http/pages/homepage/features.js')
  const { LOOK_PRESETS, LOOK_FONTS } = await import('../../src/core/domain/look-presets.js')
  const { EMBED_STYLES, EMBED_STYLE_OPTIONS } = await import('../../src/http/embed-snippets.js')
  const { CHANNEL_EVENTS } = await import('../../src/core/domain/chat-notify.js')
  const { DIGEST_HOURS } = await import('../../src/core/domain/digest.js')
  const { accountDataSection } = await import('../../src/http/pages/account.js')
  const { consentPage } = await import('../../src/http/pages/oauth.js')
  const source = (file: string) => readFileSync(`${import.meta.dirname}/../../${file}`, 'utf8')
  const code = {
    types: source('src/core/domain/types.ts'),
    dashboard: source('src/http/pages/dashboard.ts'),
    routes: source('src/http/dashboard-routes.ts'),
    router: source('src/http/router.ts'),
  }

  const opts = { brandName: 'Daybound', baseUrl: 'https://example.test' }
  const html = landingPage(opts)
  const section = featuresPage(opts)
  const from = section.indexOf('<section id="features"')
  const directory = section.slice(from, section.indexOf('st-more', from)) // the questions after it do name payments
  const entries = section.split('<article id="feature-').slice(1)
  const entry = (id: string) => {
    const found = entries.find(c => c.startsWith(`${id}" data-feature="${id}"`))
    expect(found, id).toBeDefined()
    return found!.split('</article>')[0]!.replace(/\s+/g, ' ')
  }

  it('previews five features after the pricing comparison, before the FAQ', () => {
    const start = html.indexOf('id="features"')
    expect(start).toBeGreaterThan(html.indexOf('id="pricing"'))
    expect(start).toBeGreaterThan(html.indexOf('id="compare"'))
    expect(start).toBeLessThan(html.indexOf('id="faq"'))
    const tour = html.slice(start, html.indexOf('</section>', start))
    expect(tour.match(/class="ft-panel"/g)).toHaveLength(5)
    expect(tour).toContain('AI assistant (MCP)')
    expect(tour).toContain('href="/docs/mcp"')
    expect(tour).toContain(`href="/products/booking" aria-label="See all ${entries.length} features"`)
    expect(html).not.toContain('data-feature=')
    for (const id of ['mcp', 'booking-rules', 'round-robin', 'polls', 'reminders']) {
      expect(tour).toContain(`href="/products/booking#feature-${id}"`)
      expect(tour).toContain(`id="preview-${id}"`)
      entry(id)
    }
  })

  it('makes all seven groups and 36 descriptions available without scripts', () => {
    const all = featureGroups.flatMap(g => g.features)
    expect(featureGroups).toHaveLength(7)
    expect(all).toHaveLength(36)
    expect(entries).toHaveLength(all.length)
    expect(section).toContain('rel="canonical" href="https://example.test/products/booking"')
    for (const group of featureGroups) {
      expect(section).toContain(`href="#${group.id}"`)
      expect(section).toContain(`id="group-${group.id}"`)
    }
    for (const f of all) {
      expect(entry(f.id)).toContain(`>${f.title}<`)
      expect(entry(f.id)).toMatch(/<p>[^<]{20,}<\/p>/)
    }
    for (const page of [html, section]) {
      const ids = [...page.matchAll(/\sid="([^"]+)"/g)].map(match => match[1])
      expect(new Set(ids).size).toBe(ids.length)
      for (const [, ref] of page.matchAll(/href="#([^"]+)"/g)) expect(ids).toContain(ref)
      expect(page).not.toMatch(/db-card|db-feature-art/)
    }
  })

  it('respects disabled signups, branding, escaping and analytics on the directory', () => {
    const closed = featuresPage({ ...opts, signupsOpen: false, brandName: '<Shop>', operator: 'A & B', analyticsId: 'G-ABC123' })
    expect(closed).not.toMatch(/Try Daybound|Start 14-day trial|<Shop>/)
    expect(closed).toContain('href="/login">Sign in')
    expect(closed).toContain('&lt;Shop&gt;')
    expect(closed).toContain('A &amp; B')
    expect(closed).toContain('gtag/js?id=G-ABC123')
    expect(section).not.toContain('googletagmanager.com')
  })

  it('never claims Zoom, Microsoft Teams, payments or iCal feeds', () => {
    expect(directory).not.toMatch(/zoom|stripe|payment|paid booking|\bical\b|microsoft teams|teams (?:link|meeting|call)/i)
    expect(code.types).toContain("LocationType = 'google_meet' | 'custom_link' | 'phone' | 'in_person'\n")
    expect(code.types).toContain("provider: 'google' | 'microsoft'")
  })

  // Your booking page
  it('meeting types: own link, length, description, questions and logo', () => {
    expect(entry('meeting-types')).toContain('own length, description and questions')
    expect(code.dashboard).toContain('<label for="questions">Custom questions</label>')
    expect(code.routes).toContain("app.post('/dashboard/event-types/:id/logo'")
  })
  it('looks: the count is the preset count, with a preview', () => {
    expect(entry('looks')).toContain(`one of ${LOOK_PRESETS.length} designs`)
    expect(LOOK_PRESETS).toHaveLength(20)
    expect(source('src/http/look-routes.ts')).toContain('app.get(`${base}/preview`')
  })
  it('brand: logo, the font count, colours and welcome line', () => {
    expect(entry('branding')).toContain(`one of ${LOOK_FONTS.length} fonts`)
    expect(LOOK_FONTS).toHaveLength(9)
    expect(code.dashboard).toContain("colour('accent', 'Accent colour'")
    const look = source('src/http/look-routes.ts')
    expect(look).toContain('app.post(`${base}/logo`')
    expect(look).toContain("Font, style and welcome text saved.")
  })
  it('background: photo upload and video upload exist', () => {
    entry('background')
    expect(code.routes).toContain("app.post('/dashboard/settings/look/image'")
    expect(source('src/http/look-routes.ts')).toContain('app.post(`${base}/video`')
  })
  it('profile: photo, job title, company with a link', () => {
    entry('profile')
    expect(code.types).toMatch(/jobTitle: string \| null/)
    expect(code.types).toContain('Optional https URL wrapped around the company name')
    expect(code.routes).toContain("app.post('/dashboard/settings/avatar'")
  })
  it('one page for all meetings, for people and teams', () => {
    expect(entry('all-meetings')).toContain('Teams get one too')
    expect(code.router).toContain('publicMeetingTypes(owner, types)')
    expect(code.router).toContain("owner = { kind: 'team'")
  })
  it('time zones: guests can switch', () => {
    entry('time-zones')
    expect(source('src/http/pages/booking.ts')).toContain('export function timezoneOptionsHtml')
  })
  it('link previews: name and meeting length', () => {
    expect(entry('link-previews')).toContain('your name and the meeting length')
    const og = source('src/http/og/render.ts')
    expect(og).toContain('Book ${input.durationMinutes} min')
    expect(og).toContain('with ${input.hostName}')
  })

  // Calendars and availability
  it('calendar sync: Google or Outlook, several accounts, conflict and write calendars', () => {
    expect(entry('calendar-sync')).toContain('Google Calendar or Outlook')
    expect(code.dashboard).toContain('<h2>Connect another calendar</h2>')
    expect(code.dashboard).toContain('Check these for conflicts')
    expect(code.dashboard).toContain('Add new bookings to</label>')
  })
  it('working hours: several schedules, days off and single-date changes', () => {
    entry('working-hours')
    expect(code.routes).toContain("app.post('/dashboard/availability/new'")
    expect(code.dashboard).toContain('Date overrides</label>')
    expect(code.dashboard).toContain('placeholder="2026-12-24&#10;2026-12-31 10:00-14:00"')
  })
  it('booking rules: buffers, notice, horizon, daily limit', () => {
    entry('booking-rules')
    for (const f of ['bufferBeforeMinutes', 'bufferAfterMinutes', 'minNoticeMinutes', 'maxHorizonDays', 'maxPerDay']) {
      expect(code.dashboard).toContain(`'${f}',`)
    }
  })
  it('where you meet: four places; Meet links only with Google', () => {
    expect(entry('meeting-places')).toContain('Choose Google Meet with Google Calendar connected')
    for (const label of ['Google Meet', 'Custom link', 'Phone call', 'In person']) expect(code.dashboard).toContain(`label: '${label}'`)
    expect(source('src/adapters/queue/consumer.ts')).toContain("createConference: eventType.locationType === 'google_meet'")
  })

  // On your website
  it('embeds: every style named exists, with its options', () => {
    for (const style of ['inline', 'button', 'text', 'badge', 'launcher']) expect(EMBED_STYLES).toContain(style)
    expect(entry('launcher')).toContain('Choose its text, colour and side')
    expect(EMBED_STYLE_OPTIONS.launcher).toEqual(['text', 'color', 'position'])
    expect(EMBED_STYLE_OPTIONS.badge).toEqual(['text', 'color', 'position'])
    expect(entry('popup-embed')).toContain('pick the button colour')
    expect(EMBED_STYLE_OPTIONS.button).toContain('color')
  })
  it('copy and paste: one meeting type or all, with preview and Copy code', () => {
    entry('embed-code')
    expect(code.routes).toContain("app.get('/dashboard/embed'")
    expect(code.routes).toContain("app.get('/dashboard/event-types/:id/embed'")
    expect(source('src/http/pages/embed-builder.ts')).toMatch(/data-embed-copy>[^\n]*<span>Copy code<\/span><\/button>/)
  })

  // Teams and groups
  it('teams: invites with consent, round robin weights, collective hosts, team look', () => {
    entry('team-invites')
    expect(source('src/core/domain/team-invites.ts')).toContain('becomes a member only after signing in with THAT address and pressing')
    expect(code.routes).toContain('/dashboard/teams/:id/members/:userId/availability')
    expect(code.types).toContain("SchedulingType = 'personal' | 'round_robin' | 'collective'")
    expect(code.types).toContain('rrWeight: number | null')
    expect(code.types).toContain('a required host must be free for a slot to exist at all')
    expect(code.routes).toContain("app.post('/dashboard/teams/:id/look'")
  })
  it('group polls: no account, must-attend, places, then book', () => {
    expect(entry('polls')).toContain('without making an account')
    const polls = source('src/core/domain/polls.ts')
    expect(polls).toContain('nothing here creates an account')
    expect(polls).toContain('MAX_POLL_PLACES')
    expect(source('src/http/pages/polls.ts')).toContain("['required', 'Must attend']")
    expect(source('src/http/poll-routes.ts')).toContain("app.post('/dashboard/polls/:id/book'")
  })

  // Bookings and reminders
  it('emails: every booking email carries the calendar invite', () => {
    expect(entry('emails')).toContain('booked, moved or cancelled')
    expect(source('src/adapters/email/index.ts')).toContain('Every booking email carries an .ics attachment')
  })
  it('reminders: a day and an hour before', () => {
    expect(entry('reminders')).toContain('a day and an hour before')
    const cron = source('src/adapters/scheduled.ts')
    expect(cron).toContain("label: '24h', from: now + DAY")
    expect(cron).toContain("label: '1h', from: now + HOUR")
  })
  it('reschedule, cancel and change hosts from guest links and the dashboard', () => {
    entry('reschedule')
    entry('co-hosts')
    for (const r of ["app.post('/booking/:id/cancel'", "app.post('/booking/:id/reschedule'",
      "app.post('/dashboard/bookings/:id/cancel'", "app.post('/dashboard/bookings/:id/reschedule'",
      "app.post('/dashboard/bookings/:id/hosts/add'", "app.post('/dashboard/bookings/:id/hosts/:userId/remove'"]) {
      expect(code.routes).toContain(r)
    }
  })
  it('morning summary: opt-in hour', () => {
    expect(entry('digest')).toContain('at an hour you choose')
    expect(DIGEST_HOURS.length).toBeGreaterThan(1)
  })
  it('Slack and Telegram: new, moved and cancelled, personal or team', () => {
    expect(entry('chat-alerts')).toContain('new, moved and cancelled bookings')
    const events = CHANNEL_EVENTS.map(e => e.value)
    for (const e of ['booking.created', 'booking.rescheduled', 'booking.cancelled']) expect(events).toContain(e)
    expect(code.routes).toContain("app.post('/dashboard/teams/:id/notifications'")
  })
  it('insights: booked, rescheduled and cancelled per meeting type', () => {
    expect(entry('insights')).toContain('booked, moved or cancelled, for each meeting type')
    const page = source('src/http/pages/insights.ts')
    expect(page).toContain('function eventPicker(')
    for (const total of ['booked', 'rescheduled', 'cancelled']) expect(page).toContain(`n(t.${total})`)
  })

  // AI assistant and developers
  it('MCP: plain name, assistants named, and the tools it claims', () => {
    const c = entry('mcp')
    expect(c).toContain('Connect your AI assistant (MCP)')
    expect(c).toContain('Claude, ChatGPT or another AI assistant')
    const tools = source('src/http/mcp/server.ts') + source('src/http/mcp/tools-bookings.ts') + source('src/http/mcp/tools-settings.ts')
    for (const t of ['list_bookings', 'create_booking', 'reschedule_booking', 'cancel_booking', 'update_event_type', 'update_schedule', 'update_booking_look']) {
      expect(tools).toContain(`name: '${t}'`)
    }
  })
  it('AI sign-in: OAuth consent with read only, and disconnect', () => {
    expect(entry('ai-sign-in')).toContain('Choose read only or read and change')
    const consent = consentPage({ brandName: 'Daybound', csrf: 'x', userEmail: 'a@b.test', clientName: 'Claude', redirectHost: 'claude.ai', wantsWrite: true, params: {} })
    expect(consent).toContain('<strong>Read only</strong>')
    expect(consent).toContain('<strong>Read and change</strong>')
    expect(code.routes).toContain("app.post('/dashboard/api-keys/apps/:id/delete'")
  })
  it('API keys: read or write scopes, REST API and webhooks', () => {
    entry('api')
    entry('webhooks')
    expect(code.dashboard).toContain("{ value: 'read', what: 'list event types, availability, bookings' }")
    expect(code.dashboard).toContain("{ value: 'write', what: 'create, reschedule, cancel bookings' }")
    expect(code.router).toContain("app.route('/api/v1'")
    expect(source('src/http/api/rest.ts')).toContain("app.post('/webhooks'")
  })

  // Your account
  it('sign-in: email link or passkey, sign out everywhere', () => {
    expect(entry('sign-in')).toContain('with a passkey')
    expect(entry('sign-in')).not.toMatch(/Google|Microsoft/)
    expect(code.dashboard).toContain('>Email me a link</button>')
    expect(code.routes).toContain("app.post('/logout/everywhere'")
  })
  it('data: export what the card lists, delete, MIT licence', () => {
    expect(entry('export')).toContain('profile, bookings, guest details and settings')
    const data = accountDataSection({ csrf: 'x', email: 'a@b.test', errors: {} })
    expect(data).toContain('your profile, bookings, guest details and settings')
    expect(data).toContain('href="/dashboard/settings/export"')
    entry('delete')
    expect(source('src/http/account-routes.ts')).toContain("app.post('/dashboard/settings/delete-account'")
    expect(entry('open-source')).toContain('MIT licence')
    expect(source('LICENSE')).toMatch(/^MIT License/)
  })
})
