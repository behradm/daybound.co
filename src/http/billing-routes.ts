/**
 * Billing over HTTP (pt9). Everything here is inert while BILLING_ENABLED is
 * off: /signup goes to /coming-soon, the dashboard is never gated, booking
 * pages never close, and no page changes.
 *
 *   GET  /signup?plan=monthly|yearly   public: remembers the plan, then the
 *                                      dashboard's plan page (sign-in first)
 *   POST /webhooks/stripe              Stripe's events, signature-checked
 *   GET  /dashboard/billing/plan       choose a plan
 *   POST /dashboard/billing/checkout   → Stripe Checkout
 *   GET  /dashboard/billing/done       back from Checkout
 *   POST /dashboard/billing/portal     → Stripe Customer Portal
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
  bookingsOpen,
  desiredSeats,
  handleStripeEvent,
  HANDLED_EVENTS,
  standingFor,
  syncSubscription,
  type StripeEvent,
} from '../adapters/billing-service.js'
import type { EnginePorts, Repositories } from '../ports.js'
import type { Team, User } from '../core/domain/types.js'
import { BILLING_TAB, billingSettingsPage, bookingsClosedPage, choosePlanPage, pastDueBanner } from './pages/billing.js'
import { errorPage, shellFoot, shellHead } from './pages/booking.js'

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
    return c.redirect(`/dashboard/billing/plan${isBillingPeriod(plan) ? `?plan=${plan}` : ''}`, 302)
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
 * The calm page a public booking page shows when its owner has no working
 * plan, or null when the page takes bookings (always, with billing off).
 */
export async function closedBookingPage(c: AnyCtx, ports: EnginePorts, host: User, team: Team | null): Promise<Response | null> {
  if (await bookingsOpen(ports.billing, host, team)) return null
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
const OPEN_WITHOUT_PLAN = [/^\/dashboard\/billing(\/|$)/, /^\/dashboard\/settings(\/|$)/, /^\/dashboard\/invite(\/|$)/]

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

    if (standing.kind === 'none' && !OPEN_WITHOUT_PLAN.some((re) => re.test(path))) {
      return c.redirect('/dashboard/billing/plan', c.req.method === 'GET' ? 302 : 303)
    }
    await next()
    if (c.req.method !== 'GET') return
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
      const priceId = await billing.stripe.resolvePrice(billing.settings.prices[period])
      if (!priceId) {
        console.error(`[daybound] no Stripe price for ${period} (${billing.settings.prices[period]}); run scripts/stripe-setup.mjs`)
        return c.html(await planPage(c, standing, 'Payments are not set up yet. Please try again later.', period), 503)
      }
      const record = standing.record
      const session = await billing.stripe.createCheckoutSession({
        priceId,
        quantity: people,
        userId: user.id,
        email: user.email,
        customerId: record?.customerId ?? null,
        successUrl: `${base(ports)}/dashboard/billing/done?session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${base(ports)}/dashboard/billing/plan?plan=${period}`,
        trialDays: record?.subscriptionId ? 0 : TRIAL_DAYS,
      })
      if (!session.url) throw new Error('Stripe returned a Checkout Session without a URL')
      return c.redirect(session.url, 303)
    } catch (err) {
      console.error('[daybound] Stripe Checkout could not start', err)
      return c.html(await planPage(c, standing, 'We could not reach our payment provider. Please try again in a minute.', period), 502)
    }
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
          await syncSubscription(billing, subId, ports.clock.now(), user.id)
        }
      } catch (err) {
        console.error('[daybound] could not read the finished Checkout Session; the webhook will record it', err)
      }
    }
    c.header('set-cookie', `${PLAN_COOKIE}=; Path=/; Max-Age=0`)
    return c.redirect('/dashboard/settings/billing?started=1', 302)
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
        ...(c.req.query('started') === '1' && standing.kind === 'paying' ? { notice: 'Thank you — your plan is set up.' } : {}),
      }),
    )
  })
}
