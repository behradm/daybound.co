/**
 * Public routes for ending a paid plan (pt9), active only with billing on:
 *
 *   GET/POST /cancel-contract     § 312k BGB "Cancel contracts here"
 *   GET/POST /withdraw-contract   § 356a BGB "Withdraw from contract here"
 *
 * plus the footer links to both on every page of the site (`consumerLinks`).
 *
 * No sign-in, by law: § 312k forbids extra hurdles. Abuse is held off
 * instead by (1) a per-network limit and a per-address limit, (2) a signed
 * form token, so the form must have been loaded from this site, (3) never
 * telling the visitor whether the address has an account — the page after
 * the button is the same either way — and (4) only ever changing a plan in a
 * way its owner can see and, for a cancellation, undo ("Keep my plan"),
 * with an email to the account's own address saying how.
 *
 * With billing off the routes fall through to whatever handled these paths
 * before (a 404), and no footer changes.
 */

import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { BUTTONS, CANCEL_PATH, LEGAL_TIME_ZONE, parseDeclarationForm, WITHDRAW_PATH, type DeclarationKind } from '../core/domain/contracts.js'
import { processDeclaration } from '../adapters/contract-service.js'
import { localDateString } from '../core/time/zone.js'
import type { EnginePorts } from '../ports.js'
import { limitFor, rateLimitIp, type AbuseLimit } from './abuse-limits.js'
import { declarationFormPage, declarationReceivedPage } from './pages/contracts.js'
import { errorPage, escapeHtml, shellFoot, shellHead } from './pages/booking.js'

type Env = Record<string, unknown>

/** Sends per client network (both forms together, typos included). A person sends one, maybe a few after a typo. */
export const DECLARATION_IP_LIMIT: AbuseLimit = { limit: 10, windowSeconds: 3600 }
/** Declarations naming one address: stops the form being used to fill a stranger's inbox. */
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
    c.header('referrer-policy', 'no-referrer')
    return c.html(
      shellHead({ title: `${title} · ${brandName}`, brandName, canonical: `${ports.config.baseUrl.replace(/\/$/, '')}${c.req.path}` }) + body + shellFoot(),
      status,
    )
  }

  for (const [path, kind] of [
    [CANCEL_PATH, 'cancel'],
    [WITHDRAW_PATH, 'withdraw'],
  ] as const) {
    const title = kind === 'cancel' ? 'Cancel your contract' : 'Withdraw from your contract'
    const today = () => localDateString(ports.clock.now(), LEGAL_TIME_ZONE)
    const form = async (c: Context, extra: { values?: Parameters<typeof declarationFormPage>[0]['values']; errors?: Record<string, string> } = {}, status: 200 | 400 = 200) =>
      page(
        c,
        title,
        declarationFormPage({ kind, token: await formToken(ports, kind), today: today(), supportEmail: ports.config.supportEmail, ...extra }),
        status,
      )

    app.get(path, async (c, next) => {
      if (!on()) return next()
      return form(c)
    })

    app.post(path, async (c, next) => {
      const billing = ports.billing
      if (!billing || !on()) return next()
      const tooMany = () =>
        page(
          c,
          'Too many requests',
          errorPage('Too many requests', `Please wait an hour and send the form again, or write to ${ports.config.supportEmail}.`),
          429,
        )
      const ip = rateLimitIp(c.req.header('cf-connecting-ip'))
      const ipLimit = limitFor(ports.config, 'declaration:ip', DECLARATION_IP_LIMIT)
      if (!(await ports.rateLimiter.check('declaration:ip', ip, ipLimit.limit, ipLimit.windowSeconds)).allowed) return tooMany()

      const body = await c.req.formData()
      const parsed = parseDeclarationForm(kind, body, today())
      if (!(await tokenOk(ports, kind, String(body.get('token') ?? '')))) {
        return form(c, { values: parsed.input, errors: { form: 'This form was open too long or did not come from this site. Please check your entries and send it again.' } }, 400)
      }
      if (!parsed.ok) return form(c, { values: parsed.input, errors: parsed.errors }, 400)

      const emailLimit = limitFor(ports.config, 'declaration:email', DECLARATION_EMAIL_LIMIT)
      if (!(await ports.rateLimiter.check('declaration:email', parsed.input.email, emailLimit.limit, emailLimit.windowSeconds)).allowed) return tooMany()

      const { declaration } = await processDeclaration(ports, billing, parsed.input)
      return page(
        c,
        kind === 'cancel' ? 'Cancellation received' : 'Withdrawal received',
        declarationReceivedPage({ input: parsed.input, receivedAt: declaration.receivedAt, reference: declaration.id }),
      )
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
