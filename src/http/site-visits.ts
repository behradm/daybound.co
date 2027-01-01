/**
 * Visitor analytics on the public pages (pt25, core/domain/site-analytics.ts):
 * counting an arrival, and the small script that carries its first page and
 * source in the address of the links a visitor clicks.
 *
 * The rules live in one place, `siteArrival`. The server decides whether a
 * request is an arrival and from where, counts it, and hands the same answer
 * to the page's script as two attributes. The script has no rules of its
 * own: it only keeps what it is given, in memory, and adds it to links.
 */

import { sessionCookieNamesToRead } from '../core/domain/auth-service.js'
import { isLikelyBot } from '../core/domain/insights.js'
import {
  FIRST_PAGE_PARAM,
  SOURCE_PARAM,
  cleanCountry,
  countsAsVisit,
  deviceClass,
  publicPages,
  siteArrival,
  signupSourceFrom,
  utcDay,
  visitorCode,
  visitorSaltKey,
  type SignupSource,
  type VisitDetail,
} from '../core/domain/site-analytics.js'
import type { EnginePorts } from '../ports.js'
import { escapeHtml } from './pages/booking.js'
import { SITE_PAGES } from './pages/site/catalog.js'

/** The one list of public pages, for counting, validation and the report. */
export const PUBLIC_PAGES = publicPages(SITE_PAGES)

export const VISIT_SCRIPT_PATH = '/visit.js'

/** Runs work after the response has gone out, where the runtime can; the work must not reject. */
export type Defer = (work: Promise<unknown>) => void

/** `waitUntil` of a request's context. Outside a Worker (a test calling the router directly) the work simply runs on. */
export function deferOn(c: { executionCtx: { waitUntil(work: Promise<unknown>): void } }): Defer {
  return (work) => {
    try {
      c.executionCtx.waitUntil(work)
    } catch {
      void work
    }
  }
}

/**
 * The arrival this request is (null when it is not one), counted as a visit
 * when a signed-out person made it; the page itself is counted as a page
 * view. Call it only for a page that is about to be served. Never throws,
 * and the page view is counted through `defer`, after the response: a
 * metric must not cost anyone the page or slow it down.
 */
export function noteVisit(ports: EnginePorts, request: Request, defer: Defer = (work) => void work): SignupSource | null {
  try {
    const url = new URL(request.url)
    const arrival = siteArrival(PUBLIC_PAGES, { url, referer: request.headers.get('referer') }, ports.config.baseUrl)
    if (!ports.insights?.enabled || !PUBLIC_PAGES.has(url.pathname)) return arrival
    // Presence only: a signed-in person's own browsing is not a visit, and
    // nothing is looked up to find out who they are.
    const cookies = (request.headers.get('cookie') ?? '').split(';').map((part) => part.trim())
    const secure = ports.config.baseUrl.startsWith('https://')
    const counts = countsAsVisit(
      {
        method: request.method,
        userAgent: request.headers.get('user-agent'),
        purpose: request.headers.get('purpose'),
        secPurpose: request.headers.get('sec-purpose'),
        hasSession: sessionCookieNamesToRead(secure).some((name) => cookies.some((part) => part.startsWith(`${name}=`) && part.length > name.length + 1)),
      },
      isLikelyBot,
    )
    if (!counts) return arrival
    // Kept about the visitor: the country Cloudflare names and "phone" or
    // "computer". The IP address and the user agent themselves are not.
    const cf = (request as { cf?: { country?: unknown } }).cf?.country
    const detail: VisitDetail = {
      country: cleanCountry(typeof cf === 'string' ? cf : request.headers.get('cf-ipcountry')),
      device: deviceClass(request.headers.get('user-agent')),
    }
    if (arrival) ports.insights.recordSiteVisit(arrival, detail)
    defer(notePageView(ports, request, url.pathname, detail))
    return arrival
  } catch (err) {
    console.error('[punctual] visit not counted', err)
    return null
  }
}

/**
 * Counts one page view, and whether it is this visitor's first of the UTC
 * day. Never rejects. When the visitor's code cannot be made (no address,
 * no random value for the day, or the database did not answer) the page
 * view still counts, marked as one without a code: unique visitors come
 * out lower or unknown, never wrong the other way.
 */
async function notePageView(ports: EnginePorts, request: Request, page: string, detail: VisitDetail): Promise<void> {
  let first: boolean | null = null
  try {
    first = await firstViewToday(ports, request)
  } catch (err) {
    // The message only: it names a table or a timeout, never the request.
    console.error('[punctual] visitor not counted:', err instanceof Error ? err.message : 'unknown error')
  }
  try {
    ports.insights?.recordSiteView({ page, ...detail, coded: first !== null, newVisitor: first === true })
  } catch (err) {
    console.error('[punctual] page view not counted', err)
  }
}

/**
 * Whether this is the visitor's first page view of the UTC day; null when
 * no code can be made. The IP address and the user agent are read here,
 * hashed with the day's random value, and dropped: this code does not
 * store them, write them to a log or pass them on. (The hosting provider's
 * own request log is another matter: /privacy, "Technical data".)
 *
 * The day's random value is only read here, never made: the 5-minute job
 * (adapters/scheduled.ts) puts it in place a day ahead, so every server
 * finds the same one from the day's first moment.
 */
async function firstViewToday(ports: EnginePorts, request: Request): Promise<boolean | null> {
  const ip = request.headers.get('cf-connecting-ip')
  const agent = request.headers.get('user-agent')
  if (!ip || !agent) return null
  const day = utcDay(ports.clock.now())
  const salt = await ports.cache.get<string>(visitorSaltKey(day))
  if (typeof salt !== 'string' || salt === '') return null
  const code = await visitorCode(salt, new URL(ports.config.baseUrl).host, ip, agent)
  return await ports.repositories({ consistency: 'bookmark' }).siteVisitors.firstToday(day, code)
}

/** The first page and source a request's address carries, made safe; null when it carries neither. */
export function carriedSource(query: (name: string) => string | undefined): SignupSource | null {
  const page = query(FIRST_PAGE_PARAM)
  const source = query(SOURCE_PARAM)
  if (page === undefined && source === undefined) return null
  return signupSourceFrom(PUBLIC_PAGES, page, source)
}

/** `&fp=…&fs=…` for a redirect that passes the note on; '' without one. */
export function sourceQuery(source: SignupSource | null): string {
  if (!source) return ''
  return `&${FIRST_PAGE_PARAM}=${encodeURIComponent(source.firstPage)}&${SOURCE_PARAM}=${encodeURIComponent(source.source)}`
}

/** The script tag, with this visit's first page and source when the request was an arrival. */
export function visitScriptTag(arrival: SignupSource | null = null): string {
  const data = arrival ? ` data-page="${escapeHtml(arrival.firstPage)}" data-source="${escapeHtml(arrival.source)}"` : ''
  return `<script src="${VISIT_SCRIPT_PATH}" defer${data}></script>`
}

/** A public page with the script before `</body>`. */
export function withVisitScript(html: string, arrival: SignupSource | null): string {
  const at = html.lastIndexOf('</body>')
  if (at < 0) return html
  return `${html.slice(0, at)}${visitScriptTag(arrival)}\n${html.slice(at)}`
}

/**
 * The script itself. It reads the two parameters from the address (or, on
 * an arrival, the tag's attributes), removes them from the address bar, and
 * adds them to a link at the moment it is clicked, opened in a new tab or
 * followed from the keyboard: only to links that stay on this site's public
 * pages, /signup and /login. Nothing is stored: no cookie, no localStorage,
 * no sessionStorage. A full page load starts from the address again.
 */
export function visitScript(): string {
  const pages = JSON.stringify([...PUBLIC_PAGES.paths, '/login'])
  return `(function () {
  var PAGES = ${pages}
  var FP = ${JSON.stringify(FIRST_PAGE_PARAM)}, FS = ${JSON.stringify(SOURCE_PARAM)}
  var here, page, source
  try {
    here = new URL(location.href)
    page = here.searchParams.get(FP)
    source = here.searchParams.get(FS)
    if (page !== null || source !== null) {
      here.searchParams.delete(FP)
      here.searchParams.delete(FS)
      history.replaceState(history.state, '', here.pathname + here.search + here.hash)
    }
  } catch (e) { return }
  var tag = document.currentScript
  if (page === null && source === null && tag) {
    page = tag.getAttribute('data-page')
    source = tag.getAttribute('data-source')
  }
  if (!page && !source) return
  function carry(event) {
    var target = event.target
    var link = target && target.closest ? target.closest('a[href]') : null
    if (!link) return
    var to
    try { to = new URL(link.href, location.href) } catch (e) { return }
    if (to.origin !== location.origin || PAGES.indexOf(to.pathname) < 0) return
    // A link to a place on this same page only scrolls.
    if (to.hash && to.pathname === location.pathname && to.search === location.search) return
    if (page) to.searchParams.set(FP, page)
    if (source) to.searchParams.set(FS, source)
    link.href = to.href
  }
  ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'contextmenu', 'auxclick', 'click'].forEach(function (name) {
    document.addEventListener(name, carry, true)
  })
})()
`
}
