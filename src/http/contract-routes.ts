/**
 * Public routes for ending a paid plan (pt9), active only with billing on,
 * through the inbox (Behrad 17.12.2026: "you insert your email, you go to
 * your inbox, confirm or keep"):
 *
 *   GET/POST /cancel-contract           § 312k BGB "Cancel contracts here":
 *   GET/POST /withdraw-contract         § 356a BGB "Withdraw from contract here":
 *                                       the address only; a link goes to it
 *   GET/POST /<either>/confirm?t=…      the confirmation page the link opens:
 *                                       the legal fields and the button that acts
 *   GET      /<either>/confirm?t=…&keep=1, POST /<either>/keep
 *                                       "Keep my plan": the request is closed
 *
 * plus the footer links to both on every page of the site (`consumerLinks`).
 *
 * No sign-in. Abuse is held off by (1) a per-network and a per-address limit
 * on the first form, (2) a signed form token, so that form must have been
 * loaded from this site, (3) the first page being the same for every
 * address, and (4) nothing changing on a plan until someone with the
 * account's own inbox presses the button behind the emailed link — which
 * works once, for REQUEST_TTL_DAYS days.
 *
 * With billing off the routes fall through to whatever handled these paths
 * before (a 404), and no footer changes.
 */

import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { BUTTONS, CANCEL_PATH, LEGAL_TIME_ZONE, parseDeclarationForm, parseRequestEmail, WITHDRAW_PATH, type DeclarationKind } from '../core/domain/contracts.js'
import { processDeclaration, requestDeclaration, requestFromLink } from '../adapters/contract-service.js'
import { localDateString } from '../core/time/zone.js'
import type { EnginePorts } from '../ports.js'
import { limitFor, rateLimitIp, type AbuseLimit } from './abuse-limits.js'
import { declarationFormPage, declarationReceivedPage, keepPage, keptPage, linkUnusablePage, requestFormPage, requestSentPage } from './pages/contracts.js'
import { errorPage, escapeHtml, shellFoot, shellHead } from './pages/booking.js'

type Env = Record<string, unknown>

/** Sends per client network (both forms together, typos included). A person sends one, maybe a few after a typo. */
export const DECLARATION_IP_LIMIT: AbuseLimit = { limit: 10, windowSeconds: 3600 }
/** Requests naming one address: stops the form being used to fill a stranger's inbox. */
export const DECLARATION_EMAIL_LIMIT: AbuseLimit = { limit: 3, windowSeconds: 3600 }
/** How long a loaded form may be sent. Long enough to look up a contract, short enough that a token is not a standing pass. */
const TOKEN_TTL_MS = 6 * 3_600_000

async function formToken(ports: EnginePorts, kind: DeclarationKind): Promise<string> {
  const ts = String(ports.clock.now())
  return `${ts}.${await ports.crypto.sign(`declaration|${kind}|${ts}`)}`
}

async function tokenOk(ports: EnginePorts, kind: DeclarationKind, token: string): Promise<boolean> {
  const dot = token.indexOf('.')
  if (dot <= 0) return false
  const ts = token.slice(0, dot)
  const age = ports.clock.now() - Number(ts)
  if (!/^\d{10,16}$/.test(ts) || age < 0 || age > TOKEN_TTL_MS) return false
  return ports.crypto.verify(`declaration|${kind}|${ts}`, token.slice(dot + 1))
}

export function buildContractRoutes(ports: EnginePorts): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>()
  const brandName = ports.config.brandName
  const on = () => ports.billing?.settings.enabled === true

  const page = (c: Context, title: string, body: string, status: 200 | 400 | 429 = 200) => {
    c.header('cache-control', 'no-store')
    // The confirmation URLs carry the link's secret: never pass it on as a Referer.
    c.header('referrer-policy', 'no-referrer')
    return c.html(shellHead({ title: `${title} · ${brandName}`, brandName }) + body + shellFoot(), status)
  }

  for (const [path, kind] of [
    [CANCEL_PATH, 'cancel'],
    [WITHDRAW_PATH, 'withdraw'],
  ] as const) {
    const title = kind === 'cancel' ? 'Cancel your contract' : 'Withdraw from your contract'
    const today = () => localDateString(ports.clock.now(), LEGAL_TIME_ZONE)
    const requestForm = async (c: Context, extra: { email?: string; error?: string } = {}, status: 200 | 400 = 200) =>
      page(c, title, requestFormPage({ kind, token: await formToken(ports, kind), supportEmail: ports.config.supportEmail, ...extra }), status)

    // ---- Step 1: the address only ---------------------------------------
    app.get(path, async (c, next) => {
      if (!on()) return next()
      return requestForm(c)
    })

    app.post(path, async (c, next) => {
      const billing = ports.billing
      if (!billing || !on()) return next()
      const tooMany = () =>
        page(c, 'Too many requests', errorPage('Too many requests', `Please wait an hour and send the form again, or write to ${ports.config.supportEmail}.`), 429)
      const ip = rateLimitIp(c.req.header('cf-connecting-ip'))
      const ipLimit = limitFor(ports.config, 'declaration:ip', DECLARATION_IP_LIMIT)
      if (!(await ports.rateLimiter.check('declaration:ip', ip, ipLimit.limit, ipLimit.windowSeconds)).allowed) return tooMany()

      const body = await c.req.formData()
      const typed = String(body.get('email') ?? '').slice(0, 254)
      if (!(await tokenOk(ports, kind, String(body.get('token') ?? '')))) {
        return requestForm(c, { email: typed, error: 'This form was open too long or did not come from this site. Please send it again.' }, 400)
      }
      const email = parseRequestEmail(body)
      if (!email) return requestForm(c, { email: typed, error: 'Please enter the email address of your account.' }, 400)

      const emailLimit = limitFor(ports.config, 'declaration:email', DECLARATION_EMAIL_LIMIT)
      if (!(await ports.rateLimiter.check('declaration:email', email, emailLimit.limit, emailLimit.windowSeconds)).allowed) return tooMany()

      await requestDeclaration(ports, billing, kind, email)
      return page(c, 'Check your inbox', requestSentPage(kind))
    })

    // ---- Step 2: the link from the inbox ---------------------------------
    /** The pending, unexpired request this link belongs to, or null. */
    const usable = async (link: string) => {
      const billing = ports.billing!
      const request = await requestFromLink(ports, billing, link)
      if (!request || request.kind !== kind || request.status !== 'pending' || request.expiresAt <= ports.clock.now()) return null
      return request
    }
    const confirmPage = (c: Context, link: string, email: string, extra: { values?: Parameters<typeof declarationFormPage>[0]['values']; errors?: Record<string, string> } = {}, status: 200 | 400 = 200) =>
      page(c, title, declarationFormPage({ kind, link, email, today: today(), supportEmail: ports.config.supportEmail, ...extra }), status)
    const unusable = (c: Context) => page(c, 'Link no longer works', linkUnusablePage(kind), 400)

    app.get(`${path}/confirm`, async (c, next) => {
      if (!on()) return next()
      const link = c.req.query('t') ?? ''
      const request = await usable(link)
      if (!request) return unusable(c)
      if (c.req.query('keep') === '1') return page(c, 'Keep your plan', keepPage({ kind, link }))
      return confirmPage(c, link, request.email)
    })

    // Only this button acts on a plan.
    app.post(`${path}/confirm`, async (c, next) => {
      const billing = ports.billing
      if (!billing || !on()) return next()
      const body = await c.req.formData()
      const link = String(body.get('t') ?? '')
      const request = await usable(link)
      if (!request) return unusable(c)
      const parsed = parseDeclarationForm(kind, body, today(), request.email)
      if (!parsed.ok) return confirmPage(c, link, request.email, { values: parsed.input, errors: parsed.errors }, 400)
      // Single use: only the first press closes the request and goes on.
      if (!(await billing.contracts.closeRequest(request.id, 'confirmed', ports.clock.now()))) return unusable(c)
      const { declaration } = await processDeclaration(ports, billing, parsed.input, { requestId: request.id, startedAt: request.requestedAt })
      await billing.contracts.setRequestDeclaration(request.id, declaration.id)
      return page(
        c,
        kind === 'cancel' ? 'Cancellation received' : 'Withdrawal received',
        declarationReceivedPage({ input: parsed.input, receivedAt: declaration.receivedAt, reference: declaration.id }),
      )
    })

    app.post(`${path}/keep`, async (c, next) => {
      const billing = ports.billing
      if (!billing || !on()) return next()
      const body = await c.req.formData()
      const request = await usable(String(body.get('t') ?? ''))
      if (!request || !(await billing.contracts.closeRequest(request.id, 'kept', ports.clock.now()))) return unusable(c)
      return page(c, 'Nothing has changed', keptPage())
    })
  }
  return app
}

// ---------------------------------------------------------------------------
// The footer links
// ---------------------------------------------------------------------------

function link(path: string, label: { en: string; de: string }, newTab: boolean): string {
  return `<a href="${path}"${newTab ? ' target="_blank" rel="noopener"' : ''} data-consumer-link>${escapeHtml(label.en)} <span lang="de">(${escapeHtml(label.de)})</span></a>`
}

/**
 * "Cancel contracts here" and "Withdraw from contract here" next to the
 * Imprint link in every footer of the site: the public pages, the dashboard,
 * the documentation, the booking pages. Added on the way out, streaming
 * (HTMLRewriter), so the many footers stay as they are and a billing-off
 * site is byte-for-byte unchanged. Not on a booking page embedded in a
 * customer's own website: that page is the customer's, not this shop.
 */
export function consumerLinks(ports: EnginePorts): MiddlewareHandler {
  return async (c, next) => {
    await next()
    if (!ports.billing?.settings.enabled) return
    if (c.req.query('embed') === '1') return
    const res = c.res
    if (!(res.headers.get('content-type') ?? '').toLowerCase().startsWith('text/html')) return
    const cancel = (newTab: boolean) => link(CANCEL_PATH, BUTTONS.cancelLink, newTab)
    const withdraw = (newTab: boolean) => link(WITHDRAW_PATH, BUTTONS.withdrawLink, newTab)
    const dot = ' <span aria-hidden="true">·</span> '
    c.res = new HTMLRewriter()
      // The booking-page footer: "Privacy · Imprint", links open a new tab (the page may be framed).
      .on('p.pu-foot-legal > a[href="/imprint"]', {
        element(el) {
          el.after(` · ${cancel(true)} · ${withdraw(true)}`, { html: true })
        },
      })
      // An instance's own front page: links in one line, separated by dots.
      .on('footer.pu-home-foot a[href="/imprint"]', {
        element(el) {
          el.after(`${dot}${cancel(false)}${dot}${withdraw(false)}`, { html: true })
        },
      })
      // Every other footer is a <nav> of links: homepage, docs, comparison, dashboard.
      .on('nav a[href="/imprint"]', {
        element(el) {
          el.after(`${cancel(false)}${withdraw(false)}`, { html: true })
        },
      })
      .transform(res)
  }
}
