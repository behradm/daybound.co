/**
 * Response security headers, set once for every route (Daybound security fix).
 *
 * Framing is denied everywhere except the pages a customer embeds on their own
 * site: the public booking page `/:owner/:event` (personal and team pages share
 * that route), its `/confirm` step (GET and the POST that renders "You're
 * booked"), and `/embed.js`. A booking route opts in with `allowFraming(c)`;
 * everything else — the dashboard, sign-in, the guest manage page, polls —
 * is `frame-ancestors 'none'` + `X-Frame-Options: DENY`, so it cannot be
 * clickjacked inside someone else's page. One narrower exception: a route
 * that itself sends `X-Frame-Options: SAMEORIGIN` with `frame-ancestors
 * 'self'` keeps them (the dashboard's embed preview, framed only by the
 * dashboard's own embed page).
 *
 * Scripts: REPORT-ONLY for now (`SCRIPT_POLICY_REPORT_ONLY`). The pages
 * still carry inline scripts and `onclick`/`onsubmit` handlers (the login
 * page's time-zone line, dashboard helpers, the analytics snippet), and an
 * enforced policy would break them silently. Report-only blocks nothing: the
 * browser only lists what the policy WOULD have blocked in its console, which
 * is the inventory for moving those scripts to files or hashes before the
 * policy is ever enforced. It does not touch framing: frame-ancestors is
 * ignored in a report-only policy, so the embed exceptions above are
 * unchanged.
 */

import type { MiddlewareHandler } from 'hono'

/** Context variable a frameable route sets. */
export type FramingVars = { frameable: boolean }

/** Mark this response as one a customer's page may show in an iframe. */
export function allowFraming(c: { set(key: 'frameable', value: boolean): void }): void {
  c.set('frameable', true)
}

/**
 * For a page this app shows inside its OWN pages only: framing by the same
 * origin, and by nobody else.
 */
export const SAME_ORIGIN_FRAME_HEADERS = {
  'x-frame-options': 'SAMEORIGIN',
  'content-security-policy': "frame-ancestors 'self'",
} as const

/**
 * The script policy we intend to enforce one day, sent as
 * `Content-Security-Policy-Report-Only` on every HTML page: scripts only from
 * this site (and Google's tag loader, when an analytics id is set), no
 * inline scripts or handlers, no plugins, no `<base>` rewriting.
 */
export const SCRIPT_POLICY_REPORT_ONLY =
  "script-src 'self' https://www.googletagmanager.com; object-src 'none'; base-uri 'self'"

/**
 * The report-only policy for Daybound's own payment page
 * (/dashboard/billing/pay, pt9) and nowhere else: the site's policy plus
 * exactly the Stripe.js hosts Stripe's CSP guide lists for Elements
 * (docs.stripe.com/security/guide): its script, its card and address frames
 * (and 3-D Secure on hooks.stripe.com), and its API. Not the Google Maps
 * hosts: those are only for an Address Element with one's own Maps key.
 *
 * The ENFORCED policy needs no change for Stripe: it holds only
 * `frame-ancestors`, which governs who may frame Daybound's page, not the
 * Stripe frames inside it; the payment page stays `frame-ancestors 'none'`.
 * The route sets this header itself; `securityHeaders` keeps a route's own
 * report-only header.
 */
export const PAYMENT_PAGE_POLICY_REPORT_ONLY =
  "script-src 'self' https://www.googletagmanager.com https://js.stripe.com https://*.js.stripe.com; " +
  'frame-src https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com; ' +
  "connect-src 'self' https://api.stripe.com; object-src 'none'; base-uri 'self'"

/** Paths served cross-origin to customers' pages, outside the booking routes. */
const FRAMEABLE_PATHS = new Set(['/embed.js'])

/**
 * The visitor came over plain http, said explicitly by the proxy in front
 * (Cloudflare sets `x-forwarded-proto`). The request URL alone is not enough:
 * behind a proxy that ends TLS itself it is always http, and redirecting on
 * it would loop.
 */
function cameOverHttp(req: { header(name: string): string | undefined; url: string }): boolean {
  return req.header('x-forwarded-proto') === 'http' && new URL(req.url).protocol === 'http:'
}

export function securityHeaders(baseUrl: string): MiddlewareHandler<{ Variables: FramingVars }> {
  const https = baseUrl.startsWith('https://')
  const host = new URL(baseUrl).host
  return async (c, next) => {
    // Plain http on our own address goes to https before anything runs. 308
    // keeps the method and body for anything that is not a page view.
    if (https && cameOverHttp(c.req)) {
      const url = new URL(c.req.url)
      if (url.host === host) {
        url.protocol = 'https:'
        return c.redirect(url.toString(), c.req.method === 'GET' || c.req.method === 'HEAD' ? 301 : 308)
      }
    }
    await next()
    const headers: Record<string, string> = {
      'x-content-type-options': 'nosniff',
    }
    if (https) headers['strict-transport-security'] = 'max-age=31536000; includeSubDomains'

    const existing = c.res.headers
    if (!existing.has('referrer-policy')) headers['referrer-policy'] = 'strict-origin-when-cross-origin'

    const path = c.req.path
    const frameable = c.get('frameable') === true || FRAMEABLE_PATHS.has(path)
    if (!frameable) {
      // A route may narrow itself to same-origin framing (the look picker's
      // preview in Settings, the embed builder's preview) by sending
      // SAMEORIGIN; that is still no framing by any other site. Anything
      // else, or nothing, is DENY.
      const sameOrigin = (existing.get('x-frame-options') ?? '').toUpperCase() === 'SAMEORIGIN'
      const ancestors = sameOrigin ? "frame-ancestors 'self'" : "frame-ancestors 'none'"
      headers['x-frame-options'] = sameOrigin ? 'SAMEORIGIN' : 'DENY'
      const csp = existing.get('content-security-policy')
      if (!csp) headers['content-security-policy'] = ancestors
      else if (!/frame-ancestors/i.test(csp)) headers['content-security-policy'] = `${csp}; ${ancestors}`
    }

    // Report-only: never blocks, so it cannot break a page or an embed.
    const html = (existing.get('content-type') ?? '').toLowerCase().startsWith('text/html')
    if (html && !existing.has('content-security-policy-report-only')) {
      headers['content-security-policy-report-only'] = SCRIPT_POLICY_REPORT_ONLY
    }

    // The guest manage page's URL carries the booking's token: never send it
    // on as a Referer, and never keep the page in a shared cache.
    if (path === '/booking' || path.startsWith('/booking/')) {
      headers['referrer-policy'] = 'no-referrer'
      headers['cache-control'] = 'no-store'
    }

    try {
      for (const [k, v] of Object.entries(headers)) existing.set(k, v)
    } catch {
      // A response with immutable headers (one passed through from fetch):
      // copy it, then set.
      const copy = new Response(c.res.body, c.res)
      for (const [k, v] of Object.entries(headers)) copy.headers.set(k, v)
      c.res = undefined
      c.res = copy
    }
  }
}
