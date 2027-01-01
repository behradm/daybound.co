/**
 * HTTP routing (spec §5.1).
 *
 * Two consistency worlds meet here, and keeping them straight is the point:
 *
 *   public booking pages → `unconstrained`, reading the nearest replica,
 *     because listings are advisory and the commit path arbitrates
 *   host dashboard + commits → `bookmark`, because a host must never read a
 *     replica older than their own last write
 *
 * (ADR-0007 §2.)
 */

import { Hono, type Context } from 'hono'
import { isLocalInbox, isLocalUrl, localInboxEntries } from '../adapters/email/local-inbox.js'
import { localInboxPage } from './pages/local-inbox.js'
import { streamPage } from './streaming.js'
import { buildApiRoutes } from './api/rest.js'
import { buildMcpRoutes } from './mcp/server.js'
import { buildOAuthRoutes } from './oauth-routes.js'
import { buildEmbedRoutes } from './embed.js'
import { buildDashboardRoutes } from './dashboard-routes.js'
import { buildPollRoutes } from './poll-routes.js'
import { buildOgRoutes } from './og/route.js'
import { buildAvatarRoutes } from './avatars/route.js'
import { dpaPage, imprintPage, legalOptionsFrom, privacyPage, termsPage } from './pages/legal.js'
import { comingSoonPage } from './pages/coming-soon.js'
import { buildBillingPublicRoutes, closedBookingPage } from './billing-routes.js'
import { hostGate } from '../adapters/billing-service.js'
import { buildContractRoutes, consumerLinks } from './contract-routes.js'
import { landingPage } from './pages/landing.js'
import { SITE_PAGES, sitemapXml } from './pages/site/catalog.js'
import { VISIT_SCRIPT_PATH, deferOn, noteVisit, visitScript, withVisitScript } from './site-visits.js'
import { renderSitePage, type SitePageOptions } from './pages/site/layout.js'
import { parseSignupPolicy } from '../core/domain/auth-flows.js'
import { instanceHomePage } from './pages/home.js'
import { HOME_KEYS, homeFeatured, homeGroups, homeItems, parseHomeSettings, withTeamPeople } from '../core/domain/home.js'
import { COMPANY_LOGO_KEY, COMPANY_LOGO_SHAPE, companyLogoFrom } from '../core/domain/media.js'
import { insightEventFor, isLikelyBot, refererHost, type InsightKind } from '../core/domain/insights.js'
import { docsApiPage, docsIndexPage, docsMcpPage, docsSelfHostingPage } from './pages/docs.js'
import type { EnginePorts, Repositories, RequestScope } from '../ports.js'
import { BOOKING_EVENT_TYPE_LIMIT, BOOKING_GUEST_EMAIL_LIMIT, canonicalGuestEmail, limitFor, rateLimitIp } from './abuse-limits.js'
import { allowFraming, securityHeaders, type FramingVars } from './security-headers.js'
import type { SlotService } from '../engine.js'
import { daysWithSlots, monthRange } from '../engine.js'
import type { EventType, User } from '../core/domain/types.js'
import { hostUsers as hostUsers_, resolveHosts as resolveEventTypeHosts } from '../core/domain/hosts.js'
import { bookingLookFor, lookForRequest } from '../core/domain/booking-look.js'
import { embedLook, embedOptionsFromForm, embedOptionsFromQuery } from './embed-options.js'
import { embedTeaser } from './pages/embed-panel.js'
import { profilePage, publicMeetingTypes, type ProfileOwner } from './pages/profile.js'
import { validateSlug } from '../core/domain/slugs.js'
import { isValidTimeZone, localDateString } from '../core/time/zone.js'
import {
  bookedConfirmation,
  confirmForm,
  displayCompany,
  embedQuery,
  errorPage,
  eventHeader,
  monthGrid,
  setFooterBrand,
  shellFoot,
  shellHead,
  slotList,
  slotTakenPage,
  type BookingPageData,
  hostsRow,
  joinNames,
} from './pages/booking.js'

type Env = Record<string, unknown>

/**
 * One funnel event per page load (core/domain/insights.ts): fire-and-forget,
 * never for a crawler, never when the deployment has no insights binding.
 */
function recordView(ports: EnginePorts, request: Request, kind: InsightKind, eventType: EventType, embed: boolean): void {
  if (!ports.insights?.enabled) return
  if (isLikelyBot(request.headers.get('user-agent'))) return
  const url = new URL(request.url)
  const referer = request.headers.get('referer')
  // The dashboard's "Embed on your website" preview frames the real page; a
  // host trying styles is not a visitor.
  if (embed && referer && refererHost(referer, ports.config.baseUrl) === '') {
    try {
      if (new URL(referer).pathname.startsWith('/dashboard/')) return
    } catch {
      // not a URL: count it as usual
    }
  }
  // A page view is the ARRIVAL. The booking page has no client script, so
  // every day and month on the calendar is a full GET of the same page;
  // counting those made a guest who looked at three days before booking
  // read as 25% conversion (caught by review). A same-site referer, or a
  // calendar parameter on the URL, means the visitor was already here.
  if (kind === 'page_view') {
    // "Already here" means THIS page: a visitor who came from the instance's
    // own front page or another host's page is an arrival (caught by review).
    let samePage = false
    if (referer) {
      try {
        const from = new URL(referer)
        samePage = refererHost(referer, ports.config.baseUrl) === '' && from.pathname === url.pathname
      } catch {
        samePage = false
      }
    }
    if (samePage || url.searchParams.has('date') || url.searchParams.has('month')) return
  }
  ports.insights.record(insightEventFor(kind, eventType, { referer, url, embed }, ports.config.baseUrl))
}

export function buildRouter(ports: EnginePorts, slots: SlotService): Hono<{ Bindings: Env; Variables: FramingVars }> {
  setFooterBrand(ports.config.brandName)
  const app = new Hono<{ Bindings: Env; Variables: FramingVars }>()
  const publicScope: RequestScope = { consistency: 'unconstrained' }

  // First, so it wraps every route below, the sub-apps and the 404s
  // (security-headers.ts): nosniff, referrer policy, HSTS on https, and no
  // framing except the embeddable booking pages, which call allowFraming.
  app.use('*', securityHeaders(ports.config.baseUrl))
  // pt9: "Cancel contracts here" / "Withdraw from contract here" in every
  // footer, with billing on only (contract-routes.ts).
  app.use('*', consumerLinks(ports))

  // `ok` stays a pure liveness signal — a deployment deliberately running
  // without an email provider (local dev, a first boot) is UP, and flipping
  // `ok` to false for it would train whoever wired the monitor to ignore the
  // field. Degradations that are invisible from the outside go in `warnings`
  // instead, so a monitor can alert on `warnings.length > 0` and a human can
  // curl this and immediately see what is silently not happening.
  app.get('/health', (c) => {
    const warnings: string[] = []
    if (ports.config.emailProblem) warnings.push(`email_provider_unavailable: ${ports.config.emailProblem}`)
    if (ports.config.emailDelivery === 'console') {
      // The cause named honestly: with EMAIL_PROVIDER set, the keys may well
      // be there — it is the named sender that cannot be used.
      const cause = ports.config.emailProblem
        ? 'the sender named by EMAIL_PROVIDER cannot be used (see email_provider_unavailable)'
        : 'no [[send_email]] binding, RESEND_API_KEY or BREVO_API_KEY'
      warnings.push(
        `email_not_configured: ${cause} — booking confirmations, ` +
          'reschedule and cancellation notices and reminders are logged, not delivered',
      )
    }
    return c.json({
      ok: true,
      service: 'punctual',
      emailDelivery: ports.config.emailDelivery,
      warnings,
    })
  })

  // The feature list moved into /products/booking (pt24). An existing bookable
  // /features profile keeps its URL, embeds and meeting links.
  app.get('/features', async (c) => {
    const legacyProfile = await readProfile(ports.repositories(publicScope), 'features')
    if (!legacyProfile) return c.redirect('/products/booking', 301)
    const denied = await bookingPageRateLimited(ports, c)
    return denied ?? renderProfile(c, legacyProfile)
  })

  const siteOptions = async (repos = ports.repositories(publicScope), signups?: string | undefined): Promise<SitePageOptions> => {
    const stored = signups ?? (await repos.settings.getMany(['signups'])).signups
    return {
      signupsOpen: (ports.config.signupPolicy ?? parseSignupPolicy(stored ?? undefined)).mode === 'open',
      brandName: ports.config.brandName,
      baseUrl: ports.config.baseUrl,
      supportEmail: ports.config.supportEmail,
      ...(ports.config.demoBookingPath ? { demoPath: ports.config.demoBookingPath } : {}),
      ...(ports.config.legalOperator ? { operator: ports.config.legalOperator } : {}),
      ...(ports.config.analyticsId ? { analyticsId: ports.config.analyticsId } : {}),
      ...(ports.billing?.settings.enabled ? { trialPath: '/signup' } : {}),
    }
  }
  // A public page (pt25, site-visits.ts): an arrival from outside is counted
  // as a visit, and the page gets the script that carries its first page and
  // source on to the sign-up form. `private`, because an arrival's page
  // names its source: it must never sit in a shared cache.
  const publicPage = (c: Context, html: string): Response => {
    const arrival = noteVisit(ports, c.req.raw, deferOn(c))
    return c.html(withVisitScript(html, arrival), 200, { 'cache-control': 'private, no-cache' })
  }
  app.get(VISIT_SCRIPT_PATH, (c) =>
    c.body(visitScript(), 200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=3600' }),
  )
  for (const page of SITE_PAGES) {
    app.get(page.path, async (c) => publicPage(c, renderSitePage(page, await siteOptions())))
  }
  app.get('/sitemap.xml', (c) =>
    c.body(sitemapXml(ports.config.baseUrl), 200, {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    }),
  )

  app.get('/', async (c) => {
    const repos = ports.repositories(publicScope)
    const values = await repos.settings.getMany([...HOME_KEYS, COMPANY_LOGO_KEY, COMPANY_LOGO_SHAPE, 'signups'])

    // The instance decides what its front page is (core/domain/home.ts):
    // the Punctual landing, or an index of its own booking links.
    const home = parseHomeSettings(values)
    if (home.mode === 'index') {
      const items = await withTeamPeople(repos, homeItems(home, await repos.eventTypes.listActiveWithOwners()))
      const featured = homeFeatured(home, items)
      return c.html(
        instanceHomePage({
          brandName: ports.config.brandName,
          baseUrl: ports.config.baseUrl,
          title: home.title,
          intro: home.intro,
          website: home.website,
          contactEmail: home.contactEmail,
          companyLogo: companyLogoFrom(values[COMPANY_LOGO_KEY], values[COMPANY_LOGO_SHAPE]),
          featured,
          groups: homeGroups(items, featured),
          ...(ports.config.legalOperator ? { operator: ports.config.legalOperator } : {}),
        }),
      )
    }
    return publicPage(c, landingPage(await siteOptions(repos, values.signups)))
  })
  app.get('/docs', (c) =>
    publicPage(
      c,
      docsIndexPage({
        brandName: ports.config.brandName,
        baseUrl: ports.config.baseUrl,
        ...(ports.config.legalOperator ? { operator: ports.config.legalOperator } : {}),
        ...(ports.config.analyticsId ? { analyticsId: ports.config.analyticsId } : {}),
      }),
    ),
  )
  app.get('/docs/self-hosting', (c) =>
    publicPage(
      c,
      docsSelfHostingPage({
        brandName: ports.config.brandName,
        baseUrl: ports.config.baseUrl,
        ...(ports.config.legalOperator ? { operator: ports.config.legalOperator } : {}),
        ...(ports.config.analyticsId ? { analyticsId: ports.config.analyticsId } : {}),
      }),
    ),
  )
  app.get('/docs/api', (c) =>
    publicPage(
      c,
      docsApiPage({
        brandName: ports.config.brandName,
        baseUrl: ports.config.baseUrl,
        ...(ports.config.legalOperator ? { operator: ports.config.legalOperator } : {}),
        ...(ports.config.analyticsId ? { analyticsId: ports.config.analyticsId } : {}),
      }),
    ),
  )
  app.get('/docs/mcp', (c) =>
    publicPage(
      c,
      docsMcpPage({
        brandName: ports.config.brandName,
        baseUrl: ports.config.baseUrl,
        ...(ports.config.legalOperator ? { operator: ports.config.legalOperator } : {}),
        ...(ports.config.analyticsId ? { analyticsId: ports.config.analyticsId } : {}),
      }),
    ),
  )
  // Programmatic surfaces. Mounted before the /:userSlug/:eventSlug catch-all
  // so a host cannot claim the slug "api" and shadow them.
  app.route('/api/v1', buildApiRoutes(ports, slots))
  // The MCP sub-app registers its handlers at '/', so it mounts at '/mcp'.
  app.route('/mcp', buildMcpRoutes(ports, slots))
  // OAuth for MCP connectors (Claude, ChatGPT): /.well-known metadata and
  // /oauth/*. Before the dashboard and the two-segment booking catch-all.
  app.route('/', buildOAuthRoutes(ports))
  app.route('/', buildEmbedRoutes(ports))

  // Microsoft's publisher-domain check: names the Entra app this deployment
  // connects Outlook calendars with. The client id is public (it is in every
  // sign-in URL). Read from the deployment's own credentials, so a self-hoster
  // publishes their app and not ours; 404 without a Microsoft app.
  app.get('/.well-known/microsoft-identity-association.json', (c) => {
    const microsoft = ports.oauth.forProvider('microsoft')
    if (!microsoft) return c.notFound()
    return c.json({ associatedApplications: [{ applicationId: microsoft.clientId }] })
  })

  // Dashboard, auth and guest-manage routes. Mount order is load-bearing:
  // `/:userSlug/:eventSlug` below swallows ANY two-segment path, so
  // `/dashboard/event-types` would resolve as a booking page for a host called
  // "dashboard" if this came after it.
  // Payments (pt9): /signup and POST /webhooks/stripe. Inert unless configured.
  app.route('/', buildBillingPublicRoutes(ports))
  // § 312k / § 356a BGB: /cancel-contract and /withdraw-contract, no sign-in. Inert unless billing is on.
  app.route('/', buildContractRoutes(ports))
  app.route('/', buildDashboardRoutes(ports, slots))
  // /p/:id, the page a poll's guests vote on. No host can claim the slug: they are two characters or more.
  app.route('/', buildPollRoutes(ports))

  // Google's OAuth verification checks that both URLs resolve and describe the
  // handling of the scopes actually requested; a missing or generic page is a
  // common rejection. Registered before the /:userSlug/:eventSlug catch-all.
  // The actual data controller — Google's OAuth verification checks this
  // against the real legal entity behind the app, and "Punctual" (the
  // brand name) alone is not one. Deployment-configured (LEGAL_OPERATOR),
  // not hardcoded: this file ships to every self-hoster, and hardcoding
  // one company's name here would put it on every deployment's own
  // privacy policy regardless of who actually operates it.
  const legal = () => legalOptionsFrom(ports.config)
  app.get('/privacy', (c) =>
    publicPage(
      c,
      shellHead({
        title: `Privacy · ${ports.config.brandName}`,
        brandName: ports.config.brandName,
        canonical: `${ports.config.baseUrl.replace(/\/$/, '')}/privacy`,
      }) +
        privacyPage(legal()) +
        shellFoot(),
    ),
  )
  app.get('/imprint', (c) =>
    publicPage(
      c,
      shellHead({
        title: `Imprint · ${ports.config.brandName}`,
        brandName: ports.config.brandName,
        canonical: `${ports.config.baseUrl.replace(/\/$/, '')}/imprint`,
      }) +
        imprintPage(legal()) +
        shellFoot(),
    ),
  )
  app.get('/coming-soon', (c) => {
    // 302, not 301: it is the fallback again if payments are switched off.
    if (ports.billing?.settings.enabled) return c.redirect('/pricing', 302)
    return publicPage(
      c,
      shellHead({
        title: `Sign-up opens soon · ${ports.config.brandName}`,
        brandName: ports.config.brandName,
        canonical: `${ports.config.baseUrl.replace(/\/$/, '')}/coming-soon`,
      }) +
        comingSoonPage({ brandName: ports.config.brandName, supportEmail: ports.config.supportEmail }) +
        shellFoot(),
    )
  })
  app.get('/dpa', (c) =>
    publicPage(
      c,
      shellHead({
        title: `Data processing agreement · ${ports.config.brandName}`,
        brandName: ports.config.brandName,
        canonical: `${ports.config.baseUrl.replace(/\/$/, '')}/dpa`,
      }) +
        dpaPage(legal()) +
        shellFoot(),
    ),
  )
  app.get('/terms', (c) =>
    publicPage(
      c,
      shellHead({
        title: `Terms · ${ports.config.brandName}`,
        brandName: ports.config.brandName,
        canonical: `${ports.config.baseUrl.replace(/\/$/, '')}/terms`,
      }) +
        termsPage(legal()) +
        shellFoot(),
    ),
  )

  // What a crawler may fetch at all. Indexing itself is decided per page
  // (`PageChrome.canonical`, pages/booking.ts): a page that must NOT appear
  // in results says `noindex` in its head, and a crawler can only read that
  // if it is allowed to fetch the page — which is why the embedded booking
  // page is not listed here. Disallowed are the areas that hold nothing for
  // a crawler: the dashboard, sign-in, the API, guest manage links (their
  // URLs carry a token), and the confirm step — one URL per slot, which
  // crawlers enumerated by the thousand; its noindex had weeks to be read
  // before this rule, and the slot links say nofollow besides.
  app.get('/robots.txt', (c) =>
    c.body(
      // Anchored, because robots rules are prefixes and the longest match
      // wins: a bare `Disallow: /auth` would also hide a host whose slug is
      // `author`, and `/mcp` one called `mcpherson` (caught by review).
      [
        'User-agent: *',
        'Disallow: /dashboard/',
        'Disallow: /dashboard$',
        'Disallow: /login$',
        'Disallow: /auth/',
        'Disallow: /api/',
        'Disallow: /mcp/',
        'Disallow: /mcp$',
        'Disallow: /booking/',
        'Disallow: /*/confirm$',
        'Disallow: /*/confirm?',
        'Allow: /',
        '',
        `Sitemap: ${ports.config.baseUrl.replace(/\/$/, '')}/sitemap.xml`,
        '',
      ].join('\n'),
      200,
      { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' },
    ),
  )

  app.get('/favicon.svg', (c) =>
    c.body(FAVICON, 200, {
      'content-type': 'image/svg+xml',
      'cache-control': 'public, max-age=86400',
    }),
  )

  // /og/:userSlug/:eventSlug.png. Three path segments, so it never
  // collides with the two-segment catch-all below regardless of mount order —
  // registered here anyway for the same reason as everything else above it.
  app.route('/', buildOgRoutes(ports))

  // /avatars/:key — single segment under a reserved first path
  // component, so it never collides with the two-segment catch-all below
  // either. `avatars` is reserved in `core/domain/slugs.ts` for this reason.
  app.route('/', buildAvatarRoutes(ports))

  // Daybound: local inbox for development. Two path segments, so it must be
  // registered before the booking-page catch-all below. 404 everywhere except
  // a localhost instance with no email provider (adapters/email/local-inbox.ts).
  app.get('/dev/inbox', (c) => {
    if (!isLocalInbox(ports.config) || !isLocalUrl(c.req.url)) return c.notFound()
    return c.html(localInboxPage(ports.config.brandName, localInboxEntries()), 200, {
      'cache-control': 'no-store',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
    })
  })

  // -------------------------------------------------------------------------
  // Booking page: /:userSlug/:eventSlug
  // -------------------------------------------------------------------------
  app.get('/:userSlug/:eventSlug', async (c) => {
    allowFraming(c)
    const denied = await bookingPageRateLimited(ports, c)
    if (denied) return denied

    const { userSlug, eventSlug } = c.req.param()
    return renderCalendar(c, userSlug, eventSlug, false)
  })

  // A single-type profile and an explicit meeting link share the exact same
  // calendar, including billing gates, availability, timezone and embed options.
  async function renderCalendar(
    c: Context<{ Bindings: Env; Variables: FramingVars }>, userSlug: string, eventSlug: string, fromProfile: boolean,
  ) {
    const repos = ports.repositories(publicScope)
    // One round trip, not two awaits — see EventTypeRepository.bookingPageContext.
    const ctx = await repos.eventTypes.bookingPageContext(userSlug, eventSlug)
    if (!ctx) return notFound(c, ports)
    const { host, eventType, team } = ctx
    // pt9: no host who may be booked → no bookings (billing on only).
    const closed = await closedBookingPage(c, ports, repos, eventType, host, team)
    if (closed) return closed
    const embed = c.req.query('embed') === '1'
    const embedOptions = embed ? embedOptionsFromQuery(new URL(c.req.url).searchParams) : null
    // The team's look on a team page, the host's on a personal one — with
    // an embed's own colours on top (embed-options.ts).
    const look = lookForRequest(embedLook(bookingLookFor({ eventType, host, team }), embedOptions), c.req.raw.headers)

    const guestTimezone = resolveGuestTimezone(c.req.query('tz'), c.req.raw, host.tz)
    recordView(ports, c.req.raw, 'page_view', eventType, embed)
    const currentMonth = localDateString(ports.clock.now(), host.tz).slice(0, 7)
    // The floor `clampMonth` snaps back to, below: the EARLIER of
    // the two parties' current months, not just the host's. A guest near the
    // opposite extreme of the date line from the host can have their own
    // "today" fall a calendar month behind the host's — Kiritimati (UTC+14)
    // already on Sep 1 while Los Angeles (UTC-7) is still on Aug 31 — and a
    // host-only floor clamped exactly that guest's default "today" away,
    // onto a month grid with no cell for it. This leaves the CEILING
    // (maxHorizonDays) anchored purely to the host's month below, unchanged:
    // that is a host-local scheduling constraint, not something a guest's
    // timezone should stretch or shrink.
    const guestCurrentMonth = localDateString(ports.clock.now(), guestTimezone).slice(0, 7)
    const monthFloor = guestCurrentMonth < currentMonth ? guestCurrentMonth : currentMonth
    // Clamp to the event type's own horizon. Without this, walking ?month=
    // forever mints a new freeBusy cache key each time and forces one live
    // provider call per connection per request — which burns the deployment's
    // Google/Graph quota and eventually degrades conflict checking for every
    // host on it.
    const dateParam = validDate(c.req.query('date'))
    const monthParam = validMonth(c.req.query('month'))
    // No `?date=` AND no `?month=` means a fresh page load (every calendar/
    // day link the page itself renders always includes at least one of
    // them), which used to leave the day list unset and render "Pick a day
    // to see available times" even when today has open slots right there in
    // the calendar. Defaulting to the GUEST's own today — not the host's —
    // matches what `daysWithSlots`/the day filter below are already keyed
    // on, so the auto-selected day always lines up with a real bucket in
    // that map instead of occasionally landing on a host-local date the
    // guest-local calendar never marks.
    //
    // Guarded on `monthParam` too (caught by review): the Previous/Next
    // month links carry `?month=` alone, no `?date=`. Defaulting
    // unconditionally there re-applied THIS month's "today" as the selected
    // date against a DIFFERENT month's slot set, rendering a bogus "No times
    // available on this day" instead of just the calendar for browsing.
    const requestedDate = dateParam ?? (monthParam ? undefined : localDateString(ports.clock.now(), guestTimezone))
    // A selected date decides the month. Slots are computed for ONE month and
    // the day view filters that set, so taking the month from `?month=` alone
    // meant picking any day outside the current month returned "No times
    // available" — the calendar offered days it then refused to show.
    const month = clampMonth(
      monthParam ?? requestedDate?.slice(0, 7) ?? currentMonth,
      monthFloor,
      currentMonth,
      eventType.maxHorizonDays,
    )
    // Dropped when the clamp moved the calendar off the selected day's own
    // month (caught by review). `currentMonth` is HOST-local while the
    // default above is GUEST-local, so on a date-line split at a month
    // boundary — host already on Sep 1, guest still on Aug 31 — the clamp
    // pulls the calendar to September while the day list would still be
    // filtering for August 31. Rendering a day panel for a month the
    // calendar beside it isn't showing is worse than falling back to "pick
    // a day": the slots it lists are unreachable from the visible grid.
    const selectedDate = requestedDate?.slice(0, 7) === month ? requestedDate : undefined

    // A guest who opened a meeting from the profile starts on the earliest
    // bookable day. Never move an explicit date or month.
    const firstDay = !dateParam && !monthParam && (fromProfile || c.req.query('first') === '1')

    // Flush the shell and the event header before touching D1 for slots: TTFB
    // then measures edge render rather than a replica round trip (ADR-0007 §3).
    // The header is safe to emit early because it comes from the context read
    // we already have.
    const headerData: BookingPageData = {
      design: look,
      hasOtherMeetings: ctx.hasOtherMeetings,
      host,
      team,
      brandName: ports.config.brandName,
      ownerSlug: userSlug,
      eventType,
      month,
      daysWithSlots: new Map(),
      selectedDate,
      firstDay,
      guestTimezone,
      baseUrl: ports.config.baseUrl,
      embed,
      embedOptions,
    }

    // A team that hides its name is not renamed to the instance's brand: the
    // brand is the operator's, not the customer's (pt6 walkthrough).
    const pageTitle = team?.showName === false ? eventType.title : `${eventType.title} · ${team ? team.name : host.name || host.slug}`

    // The corner launcher's panel opens on a teaser in the host's look, then
    // goes to the times (embed.ts, pages/embed-panel.ts). Embedded copy only.
    if (embed && c.req.query('view') === 'panel') {
      const hosts = await resolveEventTypeHosts(repos, eventType, host, hostGate(ports.billing))
      const timesHref =
        `/${encodeURIComponent(userSlug)}/${encodeURIComponent(eventSlug)}` +
        `?tz=${encodeURIComponent(guestTimezone)}${embedQuery(headerData)}`
      return c.html(
        shellHead({
          title: pageTitle,
          description: eventType.description || undefined,
          brandName: ports.config.brandName,
          look,
          // The launcher's teaser greets the guest with the look's welcome
          // headline and note before the times (Behrad: "see the video or
          // their design pop up, they click, and see the available dates").
          welcome: true,
          embed: embedOptions,
        }) +
          eventHeader(headerData) +
          hostsRow({ ...headerData, hosts }) +
          embedTeaser(timesHref) +
          shellFoot(true, true, displayCompany(headerData), 'teaser'),
      )
    }

    const head =
      shellHead({
        title: pageTitle,
        description: eventType.description || undefined,
        brandName: ports.config.brandName,
        // The one link that's actually meant to be shared — a host posts it
        // in an email signature or a chat app, so it's the one page in the
        // whole engine worth unfurling. /og/:userSlug/:eventSlug.png
        // renders "Book N min with {host}" on first hit and falls back to the
        // static default card on any failure — see src/http/og/route.ts.
        og: {
          url: `${ports.config.baseUrl.replace(/\/$/, '')}/${userSlug}/${eventSlug}`,
          image: `${ports.config.baseUrl.replace(/\/$/, '')}/og/${userSlug}/${eventSlug}.png`,
        },
        // Indexed under the bare URL only. A crawler that arrived through
        // `?date=…&tz=…` (every day link on the calendar) folds back into
        // this one result; the embedded copy (`?embed=1`, an iframe on the
        // host's own site) is not a page in its own right and is left out.
        ...(embed ? {} : { canonical: `${ports.config.baseUrl.replace(/\/$/, '')}/${userSlug}/${eventSlug}` }),
        look,
        // The welcome headline and note greet the guest here, and so in the
        // embedded copy too; the later steps carry the logo only.
        welcome: true,
        embed: embedOptions,
      }) + eventHeader(headerData)

    return streamPage(head, async () => {
      const resolved = await resolveEventTypeHosts(repos, eventType, host, hostGate(ports.billing))
      const hostUsers = hostUsers_(resolved)

      // Month view drives the calendar; a selected day narrows the slot list.
      // The calendar and the day filter both key on guestTimezone, but slots
      // are generated for a HOST-local month — so a guest far enough from the
      // host's offset can have a local month edge that spills a day outside
      // the host-local month's UTC range. Padding the query window by a day
      // on each side covers that edge without changing what "month" means for
      // the host-local scheduling constraints (per-day cap, max horizon).
      const DAY_MS = 24 * 60 * 60 * 1000
      const hostMonthRange = monthRange(month, host.tz)
      const monthSlots = await slots.forEventType({
        eventType,
        hostUsers,
        range: { start: hostMonthRange.start - DAY_MS, end: hostMonthRange.end + DAY_MS },
        scope: publicScope,
      })

      const available = daysWithSlots(monthSlots, guestTimezone)
      const day = firstDay
        ? [...available.keys()].filter(date => date.slice(0, 7) === month).sort()[0] ?? selectedDate
        : selectedDate
      const daySlots = day
        ? monthSlots.filter((s) => localDateString(s.start, guestTimezone) === day)
        : undefined

      const data: BookingPageData = {
        ...headerData,
        hosts: resolved,
        // Keyed on guestTimezone to match the day filter above — otherwise a
        // day the calendar marks bookable can filter to zero slots (or vice
        // versa) once the guest's local date diverges from the host's.
        daysWithSlots: available,
        selectedDate: day,
        slots: daySlots,
      }

      return `${hostsRow(data)}<div class="pu-grid">${monthGrid(data)}${slotList(data)}</div>`
    }, shellFoot(true, embed, displayCompany(headerData)))
  }

  // -------------------------------------------------------------------------
  // Confirm form
  // -------------------------------------------------------------------------
  app.get('/:userSlug/:eventSlug/confirm', async (c) => {
    allowFraming(c)
    const denied = await bookingPageRateLimited(ports, c)
    if (denied) return denied

    const repos = ports.repositories(publicScope)
    const { userSlug, eventSlug } = c.req.param()
    const ctx = await repos.eventTypes.bookingPageContext(userSlug, eventSlug)
    if (!ctx) return notFound(c, ports)
    const { host, eventType, team } = ctx
    // pt9: no host who may be booked → no bookings (billing on only).
    const closed = await closedBookingPage(c, ports, repos, eventType, host, team)
    if (closed) return closed
    const embed = c.req.query('embed') === '1'
    const embedOptions = embed ? embedOptionsFromQuery(new URL(c.req.url).searchParams) : null
    const look = lookForRequest(embedLook(bookingLookFor({ eventType, host, team }), embedOptions), c.req.raw.headers)

    const start = Number(c.req.query('start'))
    if (!Number.isSafeInteger(start) || Math.abs(start) > 8.64e15) return notFound(c, ports)
    const guestTimezone = resolveGuestTimezone(c.req.query('tz'), c.req.raw, host.tz)
    recordView(ports, c.req.raw, 'confirm_view', eventType, embed)

    const data: BookingPageData = {
      host,
      team,
      brandName: ports.config.brandName,
      hosts: await resolveEventTypeHosts(repos, eventType, host, hostGate(ports.billing)),
      ownerSlug: userSlug,
      eventType,
      month: localDateString(start, host.tz).slice(0, 7),
      daysWithSlots: new Map(),
      guestTimezone,
      baseUrl: ports.config.baseUrl,
      embed,
      embedOptions,
      confirmStart: start,
    }

    // An embed's prefill (Calendly's `prefill`): typed in for the guest, still theirs to change.
    const prefill: Record<string, string> = {}
    if (embedOptions) {
      for (const [id, v] of embedOptions.answers) prefill[id] = v
      if (embedOptions.name) prefill['name'] = embedOptions.name
      if (embedOptions.email) prefill['email'] = embedOptions.email
    }

    const html =
      shellHead({ title: `Confirm · ${eventType.title}`, brandName: ports.config.brandName, look, embed: embedOptions }) +
      eventHeader(data) +
      hostsRow(data) +
      confirmForm(data, start, { values: prefill }) +
      shellFoot(true, embed, displayCompany(data), 'confirm')
    return c.html(html)
  })

  // -------------------------------------------------------------------------
  // Commit — the only place a booking is written
  // -------------------------------------------------------------------------
  app.post('/:userSlug/:eventSlug/confirm', async (c) => {
    allowFraming(c)
    const { userSlug, eventSlug } = c.req.param()
    const ip = rateLimitIp(c.req.header('cf-connecting-ip'))

    // Abuse limit, not a plan quota (ADR-0006 §3).
    const limit = await ports.rateLimiter.check('booking:ip', ip, 10, 3600)
    if (!limit.allowed) {
      return c.html(
        shellHead({ title: 'Too many requests', brandName: ports.config.brandName }) +
          errorPage('Too many bookings', 'Please wait a little and try again.') +
          shellFoot(),
        429,
        { 'retry-after': String(Math.ceil((limit.resetAt - ports.clock.now()) / 1000)) },
      )
    }

    // The commit path reads its own writes.
    const repos = ports.repositories({ consistency: 'bookmark' })
    const ctx = await repos.eventTypes.bookingPageContext(userSlug, eventSlug)
    if (!ctx) return notFound(c, ports)
    const { host, eventType, team } = ctx
    // pt9: no host who may be booked → no bookings (billing on only).
    const closed = await closedBookingPage(c, ports, repos, eventType, host, team)
    if (closed) return closed

    const form = await c.req.formData()
    const start = Number(form.get('start'))
    // Finite is not enough: 1e20 passes and then throws inside Intl, which
    // surfaces as a bare 500. 8.64e15 is the JS Date range.
    if (!Number.isSafeInteger(start) || Math.abs(start) > 8.64e15) return notFound(c, ports)
    const guestTimezone = resolveGuestTimezone(String(form.get('tz') ?? ''), c.req.raw, host.tz)
    const name = String(form.get('name') ?? '').trim()
    const email = String(form.get('email') ?? '').trim()
    // Daybound security fix: the public form never takes a hold id. Nothing in
    // the public flow creates one, and accepting it let anyone with a poll
    // link (holds are named `poll:<pollId>`) book a held time and wipe the
    // poll's hold (test/workers/public-hold.test.ts).
    const holdId: string | undefined = undefined
    // The form posts to a query-string-free action, so embed state only
    // survives as the hidden field `confirmForm` renders — see booking.ts.
    const embed = form.get('embed') === '1'
    const embedOptions = embed ? embedOptionsFromForm(form) : null
    const look = lookForRequest(embedLook(bookingLookFor({ eventType, host, team }), embedOptions), c.req.raw.headers)

    const answers: Record<string, string> = {}
    for (const [k, v] of form.entries()) {
      if (k.startsWith('q_')) answers[k.slice(2)] = String(v)
    }

    const data: BookingPageData = {
      host,
      team,
      brandName: ports.config.brandName,
      hosts: await resolveEventTypeHosts(repos, eventType, host, hostGate(ports.billing)),
      ownerSlug: userSlug,
      eventType,
      month: localDateString(start, host.tz).slice(0, 7),
      daysWithSlots: new Map(),
      guestTimezone,
      baseUrl: ports.config.baseUrl,
      embed,
      embedOptions,
      confirmStart: start,
    }

    const { validateAnswers, isValidEmail, pickDeclaredAnswers } = await import(
      '../core/domain/booking-service.js'
    )
    const declared = pickDeclaredAnswers(eventType, answers)
    const errors = validateAnswers(eventType, declared)
    if (name === '') errors['name'] = 'Please tell us your name'
    // REST and MCP both cap this at 200; the public form did not. An oversized
    // name pushes the queued email past Cloudflare's 128 KB message limit, and
    // BOTH confirmations are lost while the slot stays booked.
    else if (name.length > 200) errors['name'] = 'Please use 200 characters or fewer'
    if (!isValidEmail(email)) errors['email'] = 'Please enter a valid email address'

    if (Object.keys(errors).length > 0) {
      return c.html(
        shellHead({ title: `Confirm · ${eventType.title}`, brandName: ports.config.brandName, look, embed: embedOptions }) +
          eventHeader(data) +
          // `declared` (not raw `answers`): a stale-form submission that
          // posted under the built-in q_agenda key while the event type's
          // effective question has a different id needs to reappear under
          // THAT id, or confirmForm's `values[q.id]` lookup renders it as
          // empty and the guest's typed text looks lost on the error page.
          confirmForm(data, start, { errors, values: { name, email, ...declared }, holdId }) +
          shellFoot(true, embed, displayCompany(data), 'confirm'),
        400,
      )
    }

    // Every booking mails the address typed into this form, from the
    // operator's domain. Bounded per address (any +tag is the same inbox) and
    // per booking link, so the form cannot be used to mail strangers in bulk
    // from rotating networks. Checked after validation: a typo costs nothing.
    for (const [scope, id, fallback] of [
      ['booking:guest_email', canonicalGuestEmail(email), BOOKING_GUEST_EMAIL_LIMIT],
      ['booking:event_type', eventType.id, BOOKING_EVENT_TYPE_LIMIT],
    ] as const) {
      const { limit: max, windowSeconds } = limitFor(ports.config, scope, fallback)
      const check = await ports.rateLimiter.check(scope, id, max, windowSeconds)
      if (!check.allowed) {
        return c.html(
          shellHead({ title: 'Too many requests', brandName: ports.config.brandName }) +
            errorPage('Too many bookings', 'Please wait a little and try again.') +
            shellFoot(true, embed, displayCompany(data), 'confirm'),
          429,
          { 'retry-after': String(Math.max(1, Math.ceil((check.resetAt - ports.clock.now()) / 1000))) },
        )
      }
    }

    const hostUsers = data.hosts ? hostUsers_(data.hosts) : [host]
    const outcome = await ports.coordinator.book(host.id, {
      eventTypeId: eventType.id,
      hostUserIds: hostUsers.map((u) => u.id),
      start,
      end: start + eventType.durationMinutes * 60_000,
      guestName: name,
      guestEmail: email,
      guestTimezone,
      answers: declared,
      holdId,
      idempotencyKey: c.req.header('idempotency-key') ?? undefined,
    })

    if (!outcome.ok) {
      // A listed slot can be lost — replicas lag, and round-robin listings are
      // advisory about who. Expected, so it reads as a step, not a failure.
      const body =
        outcome.reason === 'slot_taken' || outcome.reason === 'outside_availability'
          ? slotTakenPage(data, localDateString(start, guestTimezone))
          : errorPage('Could not complete booking', outcome.detail ?? 'Please try another time.')
      return c.html(
        shellHead({ title: 'Time unavailable', brandName: ports.config.brandName, look, embed: embedOptions }) +
          eventHeader(data) +
          body +
          shellFoot(true, embed, displayCompany(data), 'confirm'),
        409,
      )
    }

    // Without the token this button is a 400 — the "Reschedule or cancel"
    // link on the just-booked page was dead.
    const manageUrl =
      `${ports.config.baseUrl}/booking/${outcome.booking.id}` +
      (outcome.manageToken ? `?token=${encodeURIComponent(outcome.manageToken)}` : '')
    return c.html(
      shellHead({ title: 'Booked', brandName: ports.config.brandName, look, embed: embedOptions }) +
        bookedConfirmation({
          eventTitle: eventType.title,
          // Who actually attends — the round-robin pick, or the required
          // hosts plus the optional ones that were free — not the page's
          // representative member.
          hostName: joinNames(
            outcome.booking.hostUserIds
              .map((id) => hostUsers.find((u) => u.id === id))
              .filter((u): u is User => u !== undefined)
              .map((u) => u.name || u.slug),
          ) || host.name || host.slug,
          start: outcome.booking.startUtc,
          guestTimezone,
          manageUrl,
          embed,
        }) +
        shellFoot(true, embed, displayCompany(data), 'booked'),
    )
  })

  // -------------------------------------------------------------------------
  // A host's or a team's meeting types: /:slug (Daybound pt2, pages/profile.ts)
  // -------------------------------------------------------------------------
  // Fixed routes win. Every first segment the router answers is reserved
  // for new slugs (test/workers/embeds.test.ts).
  app.get('/:ownerSlug', async (c) => {
    const slug = c.req.param('ownerSlug')
    if (!validateSlug(slug).ok || slug !== slug.toLowerCase()) return notFound(c, ports)
    const denied = await bookingPageRateLimited(ports, c)
    if (denied) return denied

    const profile = await readProfile(ports.repositories(publicScope), slug)
    return profile ? renderProfile(c, profile) : notFound(c, ports)
  })

  async function readProfile(repos: Repositories, slug: string) {
    let owner: ProfileOwner | null = null
    let types: EventType[] = []
    // On the marketing pages neither owner normally exists. Start both
    // indexed lookups alongside settings, without adding a round trip.
    const [user, existingTeam] = await Promise.all([
      repos.users.bySlug(slug),
      slug === 'features' ? repos.teams.bySlug(slug) : undefined,
    ])
    if (user) {
      owner = { kind: 'user', user }
      types = await repos.eventTypes.listForUser(user.id)
    } else {
      const team = existingTeam === undefined ? await repos.teams.bySlug(slug) : existingTeam
      if (team) {
        owner = { kind: 'team', team }
        types = await repos.eventTypes.listForTeam(team.id)
      }
    }
    // Nothing bookable is the same answer as nobody: the page does not
    // confirm that an account exists unless it has something to offer.
    const eventTypes = owner ? publicMeetingTypes(owner, types) : []
    return owner && eventTypes.length > 0 ? { slug, owner, eventTypes } : null
  }

  function renderProfile(
    c: Context<{ Bindings: Env; Variables: FramingVars }>,
    { slug, owner, eventTypes }: { slug: string; owner: ProfileOwner; eventTypes: EventType[] },
  ) {
    allowFraming(c)
    const embed = c.req.query('embed') === '1'
    const panel = embed && c.req.query('view') === 'panel'
    if (!panel && eventTypes.length === 1) return renderCalendar(c, slug, eventTypes[0]!.slug, true)
    const embedOptions = embed ? embedOptionsFromQuery(new URL(c.req.url).searchParams) : null
    const look = lookForRequest(embedLook(
      bookingLookFor({
        eventType: { ownerTeamId: owner.kind === 'team' ? owner.team.id : null },
        host: owner.kind === 'user' ? owner.user : null,
        team: owner.kind === 'team' ? owner.team : null,
      }),
      embedOptions,
    ), c.req.raw.headers)
    const tz = c.req.query('tz')
    return c.html(
      profilePage({
        owner,
        ownerSlug: slug,
        eventTypes,
        brandName: ports.config.brandName,
        baseUrl: ports.config.baseUrl,
        guestTimezone: tz && isValidTimeZone(tz) ? tz : null,
        look,
        embed,
        embedOptions,
        panel,
      }),
    )
  }

  app.notFound((c) => notFound(c, ports))

  return app
}

// ---------------------------------------------------------------------------


/**
 * The guest's timezone.
 *
 * Explicit query parameter wins, then Cloudflare's `cf.timezone` (free, no
 * client JS, no round trip), then the host's zone as a last resort. An invalid
 * IANA name is rejected rather than passed to Intl, where it would throw deep
 * inside slot rendering.
 */
function resolveGuestTimezone(param: string | undefined, req: Request, fallback: string): string {
  if (param && isValidTimeZone(param)) return param
  const cf = (req as { cf?: { timezone?: string } }).cf?.timezone
  if (cf && isValidTimeZone(cf)) return cf
  return fallback
}

function validMonth(v: string | undefined): string | undefined {
  return v && /^\d{4}-\d{2}$/.test(v) ? v : undefined
}

/**
 * Keep `month` inside [floorMonth, horizonAnchorMonth + horizonDays];
 * anything else snaps back.
 *
 * The floor and the horizon anchor are deliberately separate parameters
 *, not the same "current month" used for both: the floor exists so
 * a guest's own default "today" is never clamped away by a HOST-local month
 * that has already ticked over across a date-line split (host already on
 * Sep 1, guest still on Aug 31) — the caller passes it the earlier of the
 * two parties' current months. The ceiling stays anchored purely to the
 * host's month regardless, because `maxHorizonDays` is a host-local
 * scheduling constraint (how far out the host accepts bookings), not
 * something a guest's timezone should be able to stretch or shrink.
 */
export function clampMonth(month: string, floorMonth: string, horizonAnchorMonth: string, horizonDays: number): string {
  if (month < floorMonth) return floorMonth
  const [cy, cm] = horizonAnchorMonth.split('-').map(Number) as [number, number]
  const last = new Date(Date.UTC(cy, cm - 1 + Math.ceil(Math.max(0, horizonDays) / 28), 1))
  const lastMonth = `${last.getUTCFullYear()}-${String(last.getUTCMonth() + 1).padStart(2, '0')}`
  return month > lastMonth ? lastMonth : month
}

function validDate(v: string | undefined): string | undefined {
  return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined
}

/** Hono's `c.html` can return a promise, so the helper mirrors that. */
function notFound(c: Context<{ Bindings: Env; Variables: FramingVars }>, ports: EnginePorts): Response | Promise<Response> {
  return c.html(
    shellHead({ title: 'Not found', brandName: ports.config.brandName }) +
      errorPage('Not found', 'That booking page does not exist.') +
      shellFoot(),
    404,
  )
}

/**
 * Abuse limit on the public booking-page GETs (ADR-0006 §3 — same philosophy
 * as the POST confirm route's `booking:ip` check above: uniform per
 * deployment, generous enough that no real guest ever meets it, tunable
 * upward by the operator).
 *
 * These are unauthenticated, D1-reading endpoints with no limit at all
 * before this change. Month-walking is already clamped to the event type's
 * horizon, so this is no longer an amplification vector into freeBusy calls
 * — but the page render itself still costs a real `bookingPageContext` read
 * (and, for the calendar view, a month of slot computation) per request, and
 * an attacker or bot can otherwise hammer it for free.
 *
 * 120 requests/minute/IP: a real guest browsing a calendar, flipping months
 * and reloading does not sustain anywhere near 2 requests/sec for a full
 * minute, while a script hammering the page hits this quickly. That is
 * roughly 700x the POST route's 10/hour limit, deliberately — GET traffic
 * from one guest across an embed, a shared link opened by several tabs, or a
 * flaky connection retrying is normal in a way that repeated booking
 * *attempts* are not.
 */
async function bookingPageRateLimited(
  ports: EnginePorts,
  c: Context<{ Bindings: Env; Variables: FramingVars }>,
): Promise<Response | Promise<Response> | undefined> {
  const ip = rateLimitIp(c.req.header('cf-connecting-ip'))
  const limit = await ports.rateLimiter.check('booking_page:ip', ip, 120, 60)
  if (limit.allowed) return undefined
  return c.html(
    shellHead({ title: 'Too many requests', brandName: ports.config.brandName }) +
      errorPage('Too many requests', 'Please wait a little and try again.') +
      shellFoot(),
    429,
    { 'retry-after': String(Math.ceil((limit.resetAt - ports.clock.now()) / 1000)) },
  )
}

/** The colon mark on an ink tile (docs/branding). Inline to avoid an asset fetch. */
const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
<rect width="32" height="32" rx="7" fill="#0F1512"/>
<rect x="13" y="9" width="6" height="6" rx="2" fill="#1FC16B"/>
<rect x="13" y="19" width="6" height="6" rx="2" fill="#1FC16B"/>
</svg>`
