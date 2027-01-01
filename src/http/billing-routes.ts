/**
 * Billing over HTTP (pt9). Everything here is inert while BILLING_ENABLED is
 * off: /signup goes to /coming-soon, the dashboard is never gated, booking
 * pages never close, and no page changes.
 *
 *   GET  /signup?plan=monthly|yearly   public: remembers the plan, then the
 *                                      dashboard's plan page (sign-in first)
 *   POST /webhooks/stripe              Stripe's events, signature-checked
 *   GET  /dashboard/billing/plan       choose a plan
 *   POST /dashboard/billing/checkout   starts the order (a Checkout Session in
 *                                      Stripe's `elements` mode) → the pay page
 *   GET  /dashboard/billing/pay        Daybound's own payment page (§ 312j BGB)
 *   POST /dashboard/billing/consent    records the ticked terms box
 *   GET  /dashboard/billing/done       back from the payment page
 *   POST /dashboard/billing/resume     "Keep my plan": undo a scheduled end
 *   POST /dashboard/billing/cancel     "Cancel plan": the public form's first
 *                                      step for the account's own address
 *                                      (a link to its inbox)
 *   POST /dashboard/billing/portal     → Stripe Customer Portal (card and
 *                                      invoices only; no cancelling there)
 *   GET  /dashboard/settings/billing   the billing section of Settings
 *
 * The dashboard gate and the past-due banner are one middleware
 * (`mountBillingRoutes`), so the dashboard's own routes stay untouched.
 */

import { Hono, type Context, type MiddlewareHandler } from 'hono'
import {
  isBillingPeriod,
  isEntitledStatus,
  TRIAL_DAYS,
  verifyStripeSignature,
  type BillingPeriod,
  type BillingStanding,
} from '../core/domain/billing.js'
import {
  alreadySubscribed,
  bookingsOpen,
  desiredSeats,
  handleStripeEvent,
  HANDLED_EVENTS,
  standingFor,
  syncSubscription,
  type StripeEvent,
} from '../adapters/billing-service.js'
import type { EnginePorts, Repositories } from '../ports.js'
import type { EventType, Team, User } from '../core/domain/types.js'
import { BILLING_TAB, billingSettingsPage, bookingsClosedPage, choosePlanPage, pastDueBanner, paymentPage } from './pages/billing.js'
import { errorPage, shellFoot, shellHead } from './pages/booking.js'
import { TERMS_VERSION } from '../core/domain/contracts.js'
import { sendOrderConfirmation } from './order-confirmation.js'
import { alertOutsideEnd, requestDeclaration } from '../adapters/contract-service.js'
import { PAYMENT_PAGE_POLICY_REPORT_ONLY } from './security-headers.js'
import { DECLARATION_EMAIL_LIMIT } from './contract-routes.js'
import { limitFor } from './abuse-limits.js'
import { carriedSource, deferOn, noteVisit, sourceQuery } from './site-visits.js'

type Env = Record<string, unknown>
// The dashboard app's types, loosely: this file must not import
// dashboard-routes.ts (which imports it).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyCtx = Context<any>
/** The dashboard app as this file sees it: the session middleware has set `user` and `csrf`. */
type BillingApp = Hono<{ Bindings: Env; Variables: { user: User; csrf: string } }>

const PLAN_COOKIE = 'daybound_plan'
const MAX_WEBHOOK_BYTES = 1_000_000

function cookieValue(header: string | undefined, name: string): string | null {
  for (const part of (header ?? '').split(';')) {
    const eq = part.indexOf('=')
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim()
  }
  return null
}

function base(ports: EnginePorts): string {
  return ports.config.baseUrl.replace(/\/$/, '')
}

// ===========================================================================
// Public: /signup and the webhook
// ===========================================================================

export function buildBillingPublicRoutes(ports: EnginePorts): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>()
  const secure = ports.config.baseUrl.startsWith('https://')

  // Every "Start 14-day trial" button when billing is on (homepage).
  app.get('/signup', (c) => {
    if (!ports.billing?.settings.enabled) return c.redirect('/coming-soon', 302)
    const plan = c.req.query('plan')
    if (isBillingPeriod(plan)) {
      // Remembered across the email sign-in, which always lands on /dashboard.
      c.header('set-cookie', `${PLAN_COOKIE}=${plan}; Path=/; SameSite=Lax; Max-Age=3600; HttpOnly${secure ? '; Secure' : ''}`)
    }
    // Through the sign-in page in its trial form (pt14): a signed-out
    // visitor sees "Start your 14-day trial", not a bare "Sign in"; a
    // signed-in one is sent straight on to the plan page from there.
    // pt25: the visit's first page and source go on to the sign-in form. A
    // click on one of our pages carries them in the address; someone who
    // arrives here from outside starts a visit on this page. Either way it
    // is a page view.
    const arrival = noteVisit(ports, c.req.raw, deferOn(c))
    const source = carriedSource((name) => c.req.query(name)) ?? arrival
    return c.redirect(`/login?trial=1${isBillingPeriod(plan) ? `&plan=${plan}` : ''}${sourceQuery(source)}`, 302)
  })

  app.post('/webhooks/stripe', async (c) => {
    const billing = ports.billing
    if (!billing?.settings.webhookSecret) return c.json({ error: 'not_configured' }, 404)
    const declared = Number(c.req.header('content-length') ?? '')
    if (Number.isFinite(declared) && declared > MAX_WEBHOOK_BYTES) return c.json({ error: 'too_large' }, 413)
    const raw = await c.req.text()
    if (raw.length > MAX_WEBHOOK_BYTES) return c.json({ error: 'too_large' }, 413)

    const check = await verifyStripeSignature(raw, c.req.header('stripe-signature'), billing.settings.webhookSecret, ports.clock.now())
    if (!check.ok) return c.json({ error: 'invalid_signature', reason: check.reason }, 400)

    let event: StripeEvent
    try {
      event = JSON.parse(raw) as StripeEvent
    } catch {
      return c.json({ error: 'invalid_json' }, 400)
    }
    if (typeof event?.id !== 'string' || typeof event?.type !== 'string') return c.json({ error: 'invalid_event' }, 400)
    if (!HANDLED_EVENTS.has(event.type)) return c.json({ received: true, ignored: true })

    // Once per event id: a retried or duplicated delivery is acknowledged
    // and skipped. The claim is undone when processing fails, so Stripe's
    // retry gets a real second attempt.
    if (!(await billing.store.claimEvent(event.id, event.type, ports.clock.now()))) {
      return c.json({ received: true, duplicate: true })
    }
    try {
      await handleStripeEvent(ports, billing, event)
      // pt9: customers cancel only through Daybound's own flow. A plan set to
      // end or cancelled anywhere else (Stripe Dashboard, API, an old portal
      // page) is left as it is; support gets an alert to check the refund.
      await alertOutsideEnd(ports, billing, event)
      // § 312f BGB: the order confirmation, once per order (the return from
      // the payment page may have sent it already).
      const obj = event.data?.object ?? {}
      if (event.type === 'checkout.session.completed' && obj['mode'] === 'subscription' && typeof obj['id'] === 'string') {
        const subId = typeof obj['subscription'] === 'string' ? obj['subscription'] : null
        if (subId) await sendOrderConfirmation(ports, billing, obj['id'], subId)
      }
    } catch (err) {
      await billing.store.releaseEvent(event.id).catch(() => undefined)
      console.error(`[daybound] Stripe event ${event.type} ${event.id} failed`, err)
      return c.json({ error: 'processing_failed' }, 500)
    }
    return c.json({ received: true })
  })

  return app
}

/**
 * The calm page a public booking page shows when none of its hosts may be
 * booked (for a collective event: when a required host may not — see
 * `gateHosts`), or null when the page takes bookings (always, with billing
 * off).
 */
export async function closedBookingPage(
  c: AnyCtx,
  ports: EnginePorts,
  repos: Repositories,
  eventType: EventType,
  host: User,
  team: Team | null,
): Promise<Response | null> {
  if (await bookingsOpen(ports.billing, repos, eventType, host)) return null
  return c.html(bookingsClosedPage(ports.config.brandName, team ? team.name : host.name), 200)
}

// ===========================================================================
// Dashboard: the gate, the banner, and the billing pages
// ===========================================================================

export interface BillingRouteDeps {
  ports: EnginePorts
  requireSession: MiddlewareHandler
  csrfOk(c: AnyCtx, form: FormData): Promise<boolean>
  csrfRejected(c: AnyCtx): Response | Promise<Response>
  /** The visitor's session without redirecting (dashboard-routes.ts `optionalSession`). */
  optionalSession(c: AnyCtx): Promise<{ user: User; repos: Repositories; csrf: string } | null>
}

/** What an account without a plan may still open: billing, Settings (incl. delete account and export), team invitations. */
// Analytics (pt25) is for whoever was given the right, with or without a plan of their own; the route checks the right.
const OPEN_WITHOUT_PLAN = [/^\/dashboard\/billing(\/|$)/, /^\/dashboard\/settings(\/|$)/, /^\/dashboard\/invite(\/|$)/, /^\/dashboard\/analytics$/]

/**
 * Onboarding comes BEFORE the plan for a new account (pt14, Behrad
 * 21.12.2026: "We get them to design their calendar. Then we ask them to
 * pick their plan."). Open while the account has not finished or skipped
 * it; finishing or skipping (onboarded_at set) closes these and the plan
 * page comes next. The success page (/dashboard/welcome/done) is not here:
 * with no plan the booking link it shows is not taking bookings yet, so the
 * plan page replaces it.
 */
const ONBOARDING_BEFORE_PLAN = /^\/dashboard\/welcome(\/(?:skip|image|brand|preview|site|backdrops\.css))?$/

/** The overview's note after Checkout (the Settings page shows its own). */
const STARTED_NOTICE = 'Thank you — your plan is set up. We have emailed you the order confirmation with the terms.'

/** The notice after Settings → Billing → "Cancel plan". */
function cancelNotice(state: string | undefined, email: string): { notice: string } | Record<string, never> {
  if (state === 'sent') return { notice: `Check your inbox: we have sent a link to ${email}. Your plan changes only when you confirm there.` }
  if (state === 'limited') return { notice: 'We have sent you several links already. Please use the newest one in your inbox, or try again in an hour.' }
  if (state === 'failed') return { notice: 'We could not start the cancellation. Please try again in a minute, or use the link at the bottom of the page.' }
  return {}
}

function isDashboardPath(path: string): boolean {
  return path === '/dashboard' || path.startsWith('/dashboard/')
}

/** Insert `html` right after the first `marker` in an HTML response; the response unchanged when the marker is absent. */
async function injectAfter(c: AnyCtx, marker: string | RegExp, html: string): Promise<void> {
  const res = c.res
  if (res.status !== 200 || !(res.headers.get('content-type') ?? '').includes('text/html')) return
  const body = await res.clone().text()
  const m = typeof marker === 'string' ? body.indexOf(marker) : body.search(marker)
  if (m < 0) return
  const len = typeof marker === 'string' ? marker.length : (body.match(marker)?.[0].length ?? 0)
  const at = m + len
  const headers = new Headers(res.headers)
  headers.delete('content-length')
  c.res = new Response(body.slice(0, at) + html + body.slice(at), { status: res.status, headers })
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mountBillingRoutes(dashboardApp: Hono<any>, deps: BillingRouteDeps): void {
  const app = dashboardApp as unknown as BillingApp
  const { ports, requireSession, csrfOk, csrfRejected, optionalSession } = deps
  const brandName = ports.config.brandName
  const chrome = (c: AnyCtx) => ({
    brandName,
    user: c.get('user') as User,
    csrf: c.get('csrf') as string,
    emailDelivery: ports.config.emailDelivery,
    ...(ports.config.emailProblem ? { emailProblem: ports.config.emailProblem } : {}),
  })

  // The gate and the banner. Registered before every dashboard route, and a
  // no-op unless billing is switched on.
  app.use('*', async (c, next) => {
    const billing = ports.billing
    const path = c.req.path
    if (!billing?.settings.enabled || !isDashboardPath(path)) return next()
    const auth = await optionalSession(c)
    if (!auth) return next() // requireSession sends them to /login
    const standing = await standingFor(billing, auth.user)

    const onboarding = auth.user.onboardedAt == null && ONBOARDING_BEFORE_PLAN.test(path)
    if (standing.kind === 'none' && !onboarding && !OPEN_WITHOUT_PLAN.some((re) => re.test(path))) {
      return c.redirect('/dashboard/billing/plan', c.req.method === 'GET' ? 302 : 303)
    }
    await next()
    if (c.req.method !== 'GET') return
    if (path === '/dashboard' && c.req.query('started') === '1' && standing.kind === 'paying') {
      await injectAfter(c, '<main id="workspace" tabindex="-1">', `<div role="status" class="pu-notice" style="margin:0 0 1.25rem" data-billing-started><p style="margin:0">${STARTED_NOTICE}</p></div>`)
    }
    if (standing.kind === 'paying' && standing.record.status === 'past_due') {
      await injectAfter(c, '<main id="workspace" tabindex="-1">', pastDueBanner(auth.csrf))
    }
    if (path === '/dashboard/settings') {
      await injectAfter(c, /<nav class="db-tabs" aria-label="Settings sections">(?:(?!<\/nav>)[\s\S])*/, BILLING_TAB)
    }
    return undefined
  })

  const disabled = (c: AnyCtx) => c.redirect('/dashboard', 302)

  app.get('/dashboard/billing/plan', requireSession, async (c) => {
    const billing = ports.billing
    if (!billing?.settings.enabled) return disabled(c)
    const user = c.get('user') as User
    const standing = await standingFor(billing, user)
    if (standing.kind !== 'none') return c.redirect('/dashboard/settings/billing', 302)
    return c.html(await planPage(c, standing))
  })

  async function planPage(c: AnyCtx, standing: Extract<BillingStanding, { kind: 'none' }>, error?: string, period?: BillingPeriod): Promise<string> {
    const billing = ports.billing!
    const user = c.get('user') as User
    const asked = c.req.query('plan') ?? cookieValue(c.req.header('cookie'), PLAN_COOKIE)
    const record = standing.record
    return choosePlanPage({
      ...chrome(c),
      preferred: period ?? (isBillingPeriod(asked) ? asked : 'monthly'),
      people: await desiredSeats(billing, user),
      trial: !record?.subscriptionId,
      ended: !!record?.subscriptionId && !isEntitledStatus(record.status),
      ...(error ? { error } : {}),
    })
  }

  app.post('/dashboard/billing/checkout', requireSession, async (c) => {
    const billing = ports.billing
    if (!billing?.settings.enabled) return disabled(c)
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const user = c.get('user') as User
    const standing = await standingFor(billing, user)
    if (standing.kind !== 'none') return c.redirect('/dashboard/settings/billing', 303)

    const period = String(form.get('period') ?? '')
    if (!isBillingPeriod(period)) return c.html(await planPage(c, standing, 'Pick monthly or yearly.'), 400)
    const asked = Number(form.get('people'))
    const people = Number.isInteger(asked) && asked >= 1 && asked <= 999 ? asked : await desiredSeats(billing, user)

    try {
      // pt9: never a second subscription — also not one paid a moment ago in another tab.
      if (await alreadySubscribed(billing, user.id, ports.clock.now(), ports)) return c.redirect('/dashboard/settings/billing', 303)
      const price = await billing.stripe.getPrice(billing.settings.prices[period])
      if (!price || price.unit_amount == null || !billing.settings.publishableKey) {
        console.error(
          `[daybound] payments not set up: ${!price ? `no Stripe price for ${period} (${billing.settings.prices[period]}); run scripts/stripe-setup.mjs` : !billing.settings.publishableKey ? 'STRIPE_PUBLISHABLE_KEY is not set' : 'the price has no amount'}`,
        )
        return c.html(await planPage(c, standing, 'Payments are not set up yet. Please try again later.', period), 503)
      }
      const record = standing.record
      const trialDays = record?.subscriptionId ? 0 : TRIAL_DAYS
      const session = await billing.stripe.createCheckoutSession({
        priceId: price.id,
        quantity: people,
        userId: user.id,
        email: user.email,
        customerId: record?.customerId ?? null,
        returnUrl: `${base(ports)}/dashboard/billing/done?session_id={CHECKOUT_SESSION_ID}`,
        trialDays,
      })
      if (!session.client_secret) throw new Error('Stripe returned a Checkout Session without a client secret')
      await billing.contracts.createOrder({
        checkoutSessionId: session.id,
        userId: user.id,
        period,
        seats: people,
        unitAmount: price.unit_amount,
        currency: price.currency,
        trialDays,
        createdAt: ports.clock.now(),
      })
      return c.redirect(`/dashboard/billing/pay?session=${encodeURIComponent(session.id)}`, 303)
    } catch (err) {
      console.error('[daybound] Stripe Checkout could not start', err)
      return c.html(await planPage(c, standing, 'We could not reach our payment provider. Please try again in a minute.', period), 502)
    }
  })

  // Daybound's own payment page (§ 312j BGB): the order summary and the
  // "order with obligation to pay" button are Daybound's; the card and
  // address fields are Stripe's, inside it.
  app.get('/dashboard/billing/pay', requireSession, async (c) => {
    const billing = ports.billing
    if (!billing?.settings.enabled) return disabled(c)
    const user = c.get('user') as User
    const standing = await standingFor(billing, user)
    if (standing.kind !== 'none') return c.redirect('/dashboard/settings/billing', 302)
    const id = c.req.query('session') ?? ''
    const order = /^cs_[A-Za-z0-9_]+$/.test(id) ? await billing.contracts.order(id) : null
    if (!order || order.userId !== user.id || !billing.settings.publishableKey) return c.redirect('/dashboard/billing/plan', 302)
    let session
    try {
      session = await billing.stripe.getCheckoutSession(id)
    } catch (err) {
      console.error('[daybound] could not read the Checkout Session for the payment page', err)
      return c.html(await planPage(c, standing, 'We could not reach our payment provider. Please try again in a minute.', order.period), 502)
    }
    if (session.status === 'complete') return c.redirect(`/dashboard/billing/done?session_id=${encodeURIComponent(id)}`, 302)
    if (session.status !== 'open' || !session.client_secret || session.client_reference_id !== user.id) {
      return c.html(await planPage(c, standing, 'That payment page has expired. Please start again.', order.period), 200)
    }
    const now = ports.clock.now()
    c.header('cache-control', 'no-store')
    c.header('content-security-policy-report-only', PAYMENT_PAGE_POLICY_REPORT_ONLY)
    return c.html(
      paymentPage({
        ...chrome(c),
        period: order.period,
        seats: order.seats,
        unitAmount: order.unitAmount,
        currency: order.currency,
        firstCharge: order.trialDays > 0 ? now + order.trialDays * 86_400_000 : null,
        publishableKey: billing.settings.publishableKey,
        clientSecret: session.client_secret,
        sessionId: id,
        baseUrl: ports.config.baseUrl,
      }),
    )
  })

  // The ticked terms box, recorded before Stripe confirms the order.
  app.post('/dashboard/billing/consent', requireSession, async (c) => {
    const billing = ports.billing
    if (!billing?.settings.enabled) return c.json({ error: 'not_found' }, 404)
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return c.json({ error: 'csrf' }, 403)
    if (form.get('terms') !== 'accepted') return c.json({ error: 'terms_not_accepted' }, 400)
    const user = c.get('user') as User
    const id = String(form.get('session') ?? '')
    if (!/^cs_[A-Za-z0-9_]+$/.test(id)) return c.json({ error: 'invalid_session' }, 400)
    // pt9: a plan already running (or paid a moment ago in another tab) — this tab must not pay again.
    try {
      if (await alreadySubscribed(billing, user.id, ports.clock.now(), ports, id)) return c.json({ error: 'already_subscribed' }, 409)
    } catch (err) {
      console.error('[daybound] could not check for an existing plan before payment', err)
      return c.json({ error: 'unavailable' }, 503)
    }
    const ok = await billing.contracts.acceptTerms(id, user.id, TERMS_VERSION, ports.clock.now())
    return ok ? c.json({ ok: true }) : c.json({ error: 'unknown_order' }, 404)
  })

  // Back from Checkout. The webhook records the subscription too; reading
  // it here as well means the customer never lands on "choose a plan"
  // because the webhook is a few seconds behind.
  app.get('/dashboard/billing/done', requireSession, async (c) => {
    const billing = ports.billing
    if (!billing?.settings.enabled) return disabled(c)
    const user = c.get('user') as User
    const id = c.req.query('session_id') ?? ''
    if (/^cs_[A-Za-z0-9_]+$/.test(id)) {
      try {
        const session = await billing.stripe.getCheckoutSession(id)
        const subId = typeof session.subscription === 'string' ? session.subscription : null
        if (session.client_reference_id === user.id && subId) {
          await syncSubscription(billing, subId, ports.clock.now(), user.id, ports)
          // § 312f BGB, once: the webhook may have sent it already.
          await sendOrderConfirmation(ports, billing, id, subId).catch((err) =>
            console.error('[daybound] order confirmation not sent on return; the webhook retries it', err),
          )
        }
      } catch (err) {
        console.error('[daybound] could not read the finished Checkout Session; the webhook will record it', err)
      }
    }
    c.header('set-cookie', `${PLAN_COOKIE}=; Path=/; Max-Age=0`)
    // Into the dashboard (pt14, Behrad: "we get their payment, then they go in").
    return c.redirect('/dashboard?started=1', 302)
  })

  // "Cancel plan": the public form's first step for the account's own
  // address (Behrad: "you insert your email, you go to your inbox, confirm or
  // keep") — the link goes to that inbox; nothing changes until its button.
  app.post('/dashboard/billing/cancel', requireSession, async (c) => {
    const billing = ports.billing
    if (!billing?.settings.enabled) return disabled(c)
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const user = c.get('user') as User
    const record = await billing.store.get(user.id)
    if (!record?.subscriptionId || !isEntitledStatus(record.status)) return c.redirect('/dashboard/settings/billing', 303)
    // The same limit per address as the public form (3 an hour).
    const limit = limitFor(ports.config, 'declaration:email', DECLARATION_EMAIL_LIMIT)
    if (!(await ports.rateLimiter.check('declaration:email', user.email, limit.limit, limit.windowSeconds)).allowed) {
      return c.redirect('/dashboard/settings/billing?cancel=limited', 303)
    }
    try {
      await requestDeclaration(ports, billing, 'cancel', user.email)
    } catch (err) {
      console.error('[daybound] could not start a cancellation from Settings', err)
      return c.redirect('/dashboard/settings/billing?cancel=failed', 303)
    }
    return c.redirect('/dashboard/settings/billing?cancel=sent', 303)
  })

  // "Keep my plan": undo a scheduled end, whether set by Daybound's own
  // cancellation or in Stripe. Read from Stripe, never from the form.
  app.post('/dashboard/billing/resume', requireSession, async (c) => {
    const billing = ports.billing
    if (!billing?.settings.enabled) return disabled(c)
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const user = c.get('user') as User
    const record = await billing.store.get(user.id)
    if (!record?.subscriptionId) return c.redirect('/dashboard/settings/billing', 303)
    try {
      const sub = await billing.stripe.getSubscription(record.subscriptionId)
      if (isEntitledStatus(sub.status) && (sub.cancel_at_period_end || sub.cancel_at != null)) {
        await billing.stripe.resume(sub)
      }
      await syncSubscription(billing, sub.id, ports.clock.now(), user.id, ports)
    } catch (err) {
      console.error('[daybound] could not resume the plan', err)
      return c.redirect('/dashboard/settings/billing?resume=failed', 303)
    }
    return c.redirect('/dashboard/settings/billing?resumed=1', 303)
  })

  app.post('/dashboard/billing/portal', requireSession, async (c) => {
    const billing = ports.billing
    if (!billing?.settings.enabled) return disabled(c)
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const user = c.get('user') as User
    const record = await billing.store.get(user.id)
    if (!record?.customerId) return c.redirect('/dashboard/settings/billing', 303)
    try {
      const portal = await billing.stripe.createPortalSession({
        customerId: record.customerId,
        returnUrl: `${base(ports)}/dashboard/settings/billing`,
        ...(billing.settings.portalConfiguration ? { configuration: billing.settings.portalConfiguration } : {}),
        // The banner's button opens straight on "update your card".
        ...(form.get('flow') === 'card' && record.subscriptionId && isEntitledStatus(record.status) ? { flow: 'payment_method_update' as const } : {}),
      })
      return c.redirect(portal.url, 303)
    } catch (err) {
      console.error('[daybound] Stripe Customer Portal could not open', err)
      return c.html(
        shellHead({ title: 'Billing unavailable', brandName }) +
          errorPage('Billing is unavailable right now', 'We could not reach our payment provider. Please try again in a minute.') +
          shellFoot(),
        502,
      )
    }
  })

  app.get('/dashboard/settings/billing', requireSession, async (c) => {
    const billing = ports.billing
    if (!billing?.settings.enabled) return c.redirect('/dashboard/settings', 302)
    const user = c.get('user') as User
    const standing = await standingFor(billing, user)
    const record = standing.kind === 'paying' ? standing.record : standing.kind === 'none' ? standing.record : await billing.store.get(user.id)
    return c.html(
      billingSettingsPage({
        ...chrome(c),
        standing,
        record,
        ...(c.req.query('started') === '1' && standing.kind === 'paying'
          ? { notice: STARTED_NOTICE }
          : c.req.query('resumed') === '1' && standing.kind === 'paying' && !standing.record.cancelAtPeriodEnd
            ? { notice: 'Your plan carries on. Nothing else changes.' }
            : c.req.query('resume') === 'failed'
              ? { notice: 'We could not reach our payment provider. Please try again in a minute.' }
              : cancelNotice(c.req.query('cancel'), user.email)),
      }),
    )
  })
}
