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
 * Not here on purpose: a script `Content-Security-Policy`. The pages carry
 * inline scripts (the embed resize snippet, dashboard helpers), and a policy
 * that blocks them would break pages silently; that needs its own pass.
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

/** Paths served cross-origin to customers' pages, outside the booking routes. */
const FRAMEABLE_PATHS = new Set(['/embed.js'])

export function securityHeaders(baseUrl: string): MiddlewareHandler<{ Variables: FramingVars }> {
  const https = baseUrl.startsWith('https://')
  return async (c, next) => {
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
