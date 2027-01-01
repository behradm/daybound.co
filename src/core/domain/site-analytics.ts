/**
 * Visitor analytics for the public pages (pt25): which page, and which
 * source, brings visits, sign-ups, trials and paying customers.
 *
 * Three parts meet here. A VISIT is one arrival on a public page from
 * outside, counted in the same stream as booking page views
 * (adapters/insights). The visit's first page and source then travel in the
 * address of the links the visitor clicks (two parameters, added by a script
 * at the moment of the click) up to the sign-up form, and are kept with the
 * new account (`signup_sources`). The Analytics page joins the two.
 *
 * The second version adds PAGE VIEWS (every public page a signed-out person
 * opens), the visit's country and device class, and UNIQUE VISITORS: the
 * first page view of a visitor on a UTC day. A visitor is told apart by a
 * code, the hash of a random value that lives for that day only, the site,
 * the IP address and the browser's user agent. The code is checked against
 * the day's codes and never leaves that list; the IP address and the user
 * agent are never stored.
 *
 * No cookie, no browser storage, no stored IP address, nothing kept with an
 * account: a visit is a page, a source, a country and "phone or computer".
 */

import { periodStart, type InsightsPeriod } from './insights.js'

/** The stream's kind and index for a visit. Booking views use their event type's id as the index, so their queries never see these rows. */
export const SITE_VISIT_KIND = 'site_visit'
/** One public page opened by a signed-out person: the arrival's page and every page after it. */
export const SITE_VIEW_KIND = 'site_view'
export const SITE_VISIT_INDEX = 'site'

/** The two address parameters that carry the first page and the source between public pages. */
export const FIRST_PAGE_PARAM = 'fp'
export const SOURCE_PARAM = 'fs'

export const UNKNOWN = 'unknown'
export const DIRECT = 'direct'
/** A visitor who came from one of this deployment's own booking pages. The page's address is never kept. */
export const BOOKING_PAGE = 'booking-page'
/** Rows left out of a cut list, added back so the totals still add up. */
export const OTHER = 'other'

const FIXED_PAGES: ReadonlyArray<readonly [path: string, label: string]> = [
  ['/', 'Homepage'],
  ['/docs', 'Docs'],
  ['/docs/self-hosting', 'Docs: self-hosting'],
  ['/docs/api', 'Docs: API'],
  ['/docs/mcp', 'Docs: MCP'],
  ['/privacy', 'Privacy'],
  ['/terms', 'Terms'],
  ['/imprint', 'Imprint'],
  ['/dpa', 'Data processing agreement'],
  ['/coming-soon', 'Coming soon'],
  ['/signup', 'Sign-up'],
]

/** Own pages a visitor moves between: coming from one of them is not an arrival. */
const OWN_AREAS = /^\/(?:login|signup|dashboard|auth|oauth|logout|cancel-contract|withdraw-contract|dev)(?:\/|$)/

/** The one list of public pages: what is counted, what a first page may be, and what the report names. */
export interface PublicPages {
  /** Every public page's path. */
  readonly paths: readonly string[]
  has(path: string): boolean
  /** The page's name for the report; the path itself for one that is no longer listed. */
  label(path: string): string
}

/** `sitePages` are the product, comparison and guide pages (http/pages/site/catalog.ts). */
export function publicPages(sitePages: ReadonlyArray<{ path: string; label: string }>): PublicPages {
  const labels = new Map<string, string>(FIXED_PAGES)
  for (const page of sitePages) if (!labels.has(page.path)) labels.set(page.path, page.label)
  return {
    paths: [...labels.keys()],
    has: (path) => labels.has(path),
    label: (path) => labels.get(path) ?? path,
  }
}

/** A source as it is stored: lowercase letters, digits, `.`, `-`, `_`, at most 80. Anything else is null. */
export function cleanSource(raw: string | null | undefined): string | null {
  const value = (raw ?? '').trim().toLowerCase().replace(/^www\./, '')
  return /^[a-z0-9._-]{1,80}$/.test(value) ? value : null
}

export interface SignupSource {
  firstPage: string
  source: string
}

/** What a sign-up form sent, made safe to store: a first page only from the list, a clean source, otherwise Unknown. */
export function signupSourceFrom(pages: PublicPages, firstPage: string | null | undefined, source: string | null | undefined): SignupSource {
  return {
    firstPage: firstPage != null && pages.has(firstPage) ? firstPage : UNKNOWN,
    source: cleanSource(source) ?? UNKNOWN,
  }
}

function hostOf(url: string): string {
  return new URL(url).hostname.toLowerCase().replace(/^www\./, '')
}

/**
 * The arrival this request is, or null when it is not one.
 *
 * Not an arrival: a page outside the list, an address that already carries
 * the first page and source (the visitor clicked a link on one of our
 * pages), or a referrer that is one of this deployment's own public pages,
 * its dashboard, sign-in or sign-up. Any other page of this deployment is a
 * booking page, and counts as the source `booking-page`.
 *
 * The source is the `utm_source` on the link when it has one, else the
 * referring site, else `direct`.
 */
export function siteArrival(
  pages: PublicPages,
  request: { url: URL; referer: string | null | undefined },
  baseUrl: string,
): SignupSource | null {
  const path = request.url.pathname
  if (!pages.has(path)) return null
  const q = request.url.searchParams
  if (q.has(FIRST_PAGE_PARAM) || q.has(SOURCE_PARAM)) return null

  let from: string | null = null
  if (request.referer) {
    try {
      const referer = new URL(request.referer)
      const host = hostOf(request.referer)
      if (host === hostOf(baseUrl) || host === request.url.hostname.toLowerCase().replace(/^www\./, '')) {
        if (pages.has(referer.pathname) || OWN_AREAS.test(referer.pathname)) return null
        from = BOOKING_PAGE
      } else {
        from = cleanSource(host)
      }
    } catch {
      from = null
    }
  }
  return { firstPage: path, source: cleanSource(q.get('utm_source')) ?? from ?? DIRECT }
}

/**
 * Whether an arrival is counted as a visit: a person's page load, signed
 * out. `hasSession` is the cookie's presence only; nothing is looked up.
 */
export function countsAsVisit(request: { method: string; userAgent: string | null; purpose: string | null; secPurpose: string | null; hasSession: boolean }, isBot: (agent: string | null) => boolean): boolean {
  if (request.method !== 'GET') return false
  if (isBot(request.userAgent)) return false
  if (/prefetch|prerender/i.test(`${request.purpose ?? ''} ${request.secPurpose ?? ''}`)) return false
  return !request.hasSession
}

/** What is kept about the visitor with a visit or a page view: a country code and a device class, '' when unknown. */
export interface VisitDetail {
  country: string
  device: string
}

/**
 * One page view. `coded`: a visitor code could be made for it. `newVisitor`:
 * it is that visitor's first page view of the UTC day. A page view without
 * a code counts as a page view and as nobody's first.
 */
export interface SiteView extends VisitDetail {
  page: string
  coded: boolean
  newVisitor: boolean
}

/** Where a day's random value is kept (the KV namespace, never the database). */
export function visitorSaltKey(day: string): string {
  return `visitor-salt:${day}`
}

export const PHONE = 'phone'
export const COMPUTER = 'computer'

/** Phone (tablets included) or computer, from the user agent. Only this word is kept, never the user agent. */
export function deviceClass(userAgent: string | null | undefined): string {
  if (!userAgent || userAgent.trim() === '') return ''
  return /Mobi|Android|iPhone|iPad|iPod/i.test(userAgent) ? PHONE : COMPUTER
}

/** A two-letter country code as Cloudflare reports it; '' for none, `XX` (unknown) and `T1` (Tor). */
export function cleanCountry(raw: string | null | undefined): string {
  const value = (raw ?? '').trim().toUpperCase()
  return /^[A-Z]{2}$/.test(value) && value !== 'XX' ? value : ''
}

/** The UTC day of a moment, `YYYY-MM-DD`: the day a visitor is unique within. */
export function utcDay(at: number): string {
  return new Date(at).toISOString().slice(0, 10)
}

/**
 * A visitor's code for one day: SHA-256 of the day's random value, the
 * site, the IP address and the user agent. Without the day's value, which
 * is deleted when the day is over, the code cannot be worked out again.
 */
export async function visitorCode(salt: string, site: string, ip: string, userAgent: string): Promise<string> {
  const bytes = new TextEncoder().encode([salt, site, ip, userAgent].join('\n'))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Who may open the Analytics page: an admin, or someone an admin switched it on for. */
export function canSeeAnalytics(user: { role: 'admin' | 'member'; canViewAnalytics?: boolean }): boolean {
  return user.role === 'admin' || user.canViewAnalytics === true
}

// ---------------------------------------------------------------------------
// The report
// ---------------------------------------------------------------------------

/** Visits read back from the stream, per first page and source. */
export interface SiteVisitCount {
  page: string
  source: string
  count: number
}

/** New accounts of a period, per first page and source, with how many started a subscription and how many pay now. */
export interface SignupCount {
  firstPage: string
  source: string
  signups: number
  trials: number
  paying: number
}

export interface AnalyticsRow {
  key: string
  label: string
  /** The page's address, on the first-page table only. */
  path?: string
  /** Null when visits could not be read. */
  visits: number | null
  signups: number
  trials: number
  paying: number
}

export interface AnalyticsReport {
  period: InsightsPeriod
  /** False when visits could not be read: no binding, no token, or the read failed. */
  hasVisits: boolean
  totals: Omit<AnalyticsRow, 'key' | 'label' | 'path'>
  byPage: AnalyticsRow[]
  bySource: AnalyticsRow[]
  /** The five channels, always all of them, in their fixed order. */
  byChannel: AnalyticsRow[]
}

/** The five channels a visit's source belongs to, in the order they are shown. */
export type Channel = 'search' | 'ai' | 'sites' | 'tagged' | 'direct'
export const CHANNELS: ReadonlyArray<readonly [key: Channel, label: string]> = [
  ['search', 'Search'],
  ['ai', 'AI assistants'],
  ['sites', 'Other sites'],
  ['tagged', 'Tagged links'],
  ['direct', 'Direct'],
]

const sub = '(?:[a-z0-9-]+\\.)*'
const site = (hosts: string, bare?: string): RegExp => new RegExp(`^(?:${hosts}${bare ? `|${bare}` : ''})$`)

/**
 * The one list of known sites: the name each is shown under, and the
 * channel of the search engines and AI assistants. Whole hosts only:
 * `notgoogle.com` is not Google, and Gemini, listed first, is not Google.
 * A name without a dot is a campaign tag (`utm_source=google`), matched so
 * the source table shows one row.
 */
const SOURCE_GROUPS: ReadonlyArray<readonly [label: string, match: RegExp, channel?: Channel]> = [
  ['Gemini', site('gemini\\.google\\.com|bard\\.google\\.com', 'gemini'), 'ai'],
  ['ChatGPT', site('chatgpt\\.com|chat\\.openai\\.com', 'chatgpt'), 'ai'],
  ['Claude', site('claude\\.ai', 'claude'), 'ai'],
  ['Perplexity', site('perplexity\\.ai', 'perplexity'), 'ai'],
  ['Copilot', site('copilot\\.microsoft\\.com|copilot\\.com', 'copilot'), 'ai'],
  ['Mistral', site('chat\\.mistral\\.ai', 'mistral'), 'ai'],
  ['DeepSeek', site(`${sub}deepseek\\.com`, 'deepseek'), 'ai'],
  ['Grok', site('grok\\.com|x\\.ai', 'grok'), 'ai'],
  ['Meta AI', site('meta\\.ai'), 'ai'],
  ['You.com', site('you\\.com'), 'ai'],
  ['Phind', site('phind\\.com', 'phind'), 'ai'],
  ['Poe', site('poe\\.com'), 'ai'],
  ['Duck.ai', site('duck\\.ai'), 'ai'],
  ['Google', site(`${sub}google\\.(?:[a-z]{2,3}|com?\\.[a-z]{2})`, 'google'), 'search'],
  ['Bing', site(`${sub}bing\\.com`, 'bing'), 'search'],
  ['DuckDuckGo', site(`${sub}duckduckgo\\.com`, 'duckduckgo'), 'search'],
  ['Yahoo', site(`${sub}search\\.yahoo\\.(?:com|co\\.jp)`, 'yahoo'), 'search'],
  ['Ecosia', site('ecosia\\.org', 'ecosia'), 'search'],
  ['Brave', site('search\\.brave\\.com', 'brave'), 'search'],
  ['Startpage', site('startpage\\.com', 'startpage'), 'search'],
  ['Yandex', site('yandex\\.(?:[a-z]{2,3}|com\\.[a-z]{2})|ya\\.ru', 'yandex'), 'search'],
  ['Baidu', site(`${sub}baidu\\.com`, 'baidu'), 'search'],
  ['Qwant', site('qwant\\.com', 'qwant'), 'search'],
  ['Kagi', site('kagi\\.com', 'kagi'), 'search'],
  ['Naver', site('search\\.naver\\.com', 'naver'), 'search'],
  ['Seznam', site('search\\.seznam\\.cz', 'seznam'), 'search'],
  ['Mojeek', site('mojeek\\.com', 'mojeek'), 'search'],
  ['LinkedIn', site(`${sub}linkedin\\.com|lnkd\\.in`, 'linkedin')],
  ['Reddit', site(`${sub}reddit\\.com`, 'reddit')],
  ['X', site(`${sub}twitter\\.com|${sub}x\\.com|t\\.co`, 'twitter|x')],
  ['YouTube', site(`${sub}youtube\\.com|youtu\\.be`, 'youtube')],
]

/**
 * The channel of a stored source. Direct: no referring site and no tag. AI
 * assistants: a listed assistant, also by its tag, because assistants tag
 * their own links (`utm_source=chatgpt.com`). Search: a listed search
 * engine's site. Tagged links: any other source without a dot, which only a
 * campaign tag can be (a site's name always has one), so `utm_source=google`
 * on an advert is a tagged link, not a search. Everything else, booking
 * pages included, is another site.
 */
export function channelOf(source: string): Channel {
  if (source === DIRECT) return 'direct'
  if (source === BOOKING_PAGE || source === OTHER || source === UNKNOWN) return 'sites'
  const group = SOURCE_GROUPS.find(([, match]) => match.test(source))
  if (group?.[2] === 'ai') return 'ai'
  if (!source.includes('.')) return 'tagged'
  return group?.[2] ?? 'sites'
}

/** The name a stored source is shown under, and the key its rows are grouped by. */
export function sourceGroup(source: string): { key: string; label: string } {
  if (source === UNKNOWN) return { key: UNKNOWN, label: 'Unknown' }
  if (source === DIRECT) return { key: DIRECT, label: 'Direct' }
  if (source === BOOKING_PAGE) return { key: BOOKING_PAGE, label: 'Booking page' }
  if (source === OTHER) return { key: OTHER, label: 'Other' }
  for (const [label, match] of SOURCE_GROUPS) if (match.test(source)) return { key: `group:${label}`, label }
  return { key: source, label: source }
}

/** The most rows a table shows; the rest are summed into "Other". */
export const ANALYTICS_ROW_LIMIT = 50

function table(rows: Iterable<AnalyticsRow>, hasVisits: boolean): AnalyticsRow[] {
  // Most visits first: it is the number the bars draw, so a list never looks
  // out of order. Without visits the order is what is left: paying, trials, sign-ups.
  const sorted = [...rows].sort(
    (a, b) => (b.visits ?? 0) - (a.visits ?? 0) || b.paying - a.paying || b.trials - a.trials || b.signups - a.signups || a.label.localeCompare(b.label),
  )
  // "Other" is a remainder, never a row to rank: it goes last, and the cut rows join it.
  const other = sorted.find((r) => r.key === OTHER)
  const named = sorted.filter((r) => r.key !== OTHER)
  const kept = named.slice(0, ANALYTICS_ROW_LIMIT)
  const cut = named.slice(ANALYTICS_ROW_LIMIT)
  if (!other && cut.length === 0) return kept
  const rest: AnalyticsRow = other ?? { key: OTHER, label: 'Other', visits: hasVisits ? 0 : null, signups: 0, trials: 0, paying: 0 }
  for (const r of cut) {
    if (rest.visits !== null) rest.visits += r.visits ?? 0
    rest.signups += r.signups
    rest.trials += r.trials
    rest.paying += r.paying
  }
  return [...kept, rest]
}

/**
 * Visits and sign-ups of one period, by first page and by source. Trials and
 * paying belong to the period's sign-ups. Each table's rows add up to the
 * totals: both are built from the same counts.
 */
export function buildAnalyticsReport(input: {
  period: InsightsPeriod
  pages: PublicPages
  visits: SiteVisitCount[] | null
  signups: SignupCount[]
}): AnalyticsReport {
  const hasVisits = input.visits !== null
  const byPage = new Map<string, AnalyticsRow>()
  const bySource = new Map<string, AnalyticsRow>()
  const totals = { visits: hasVisits ? 0 : null, signups: 0, trials: 0, paying: 0 } as AnalyticsReport['totals']
  const byChannel = new Map<Channel, AnalyticsRow>(
    CHANNELS.map(([key, label]) => [key, { key, label, visits: hasVisits ? 0 : null, signups: 0, trials: 0, paying: 0 }]),
  )
  const channelRow = (source: string): AnalyticsRow => byChannel.get(channelOf(source))!

  const pageRow = (path: string): AnalyticsRow => {
    let row = byPage.get(path)
    if (!row) {
      const named = path === UNKNOWN ? 'Unknown' : path === OTHER ? 'Other' : null
      row = { key: path, label: named ?? input.pages.label(path), ...(named ? {} : { path }), visits: hasVisits ? 0 : null, signups: 0, trials: 0, paying: 0 }
      byPage.set(path, row)
    }
    return row
  }
  const sourceRow = (source: string): AnalyticsRow => {
    const { key, label } = sourceGroup(source)
    let row = bySource.get(key)
    if (!row) {
      row = { key, label, visits: hasVisits ? 0 : null, signups: 0, trials: 0, paying: 0 }
      bySource.set(key, row)
    }
    return row
  }

  for (const v of input.visits ?? []) {
    if (!(v.count > 0)) continue
    for (const row of [pageRow(v.page || UNKNOWN), sourceRow(v.source || UNKNOWN), channelRow(v.source || UNKNOWN)]) row.visits = (row.visits ?? 0) + v.count
    totals.visits = (totals.visits ?? 0) + v.count
  }
  for (const s of input.signups) {
    for (const row of [pageRow(s.firstPage || UNKNOWN), sourceRow(s.source || UNKNOWN), channelRow(s.source || UNKNOWN), totals]) {
      row.signups += s.signups
      row.trials += s.trials
      row.paying += s.paying
    }
  }
  return {
    period: input.period,
    hasVisits,
    totals,
    byPage: table(byPage.values(), hasVisits),
    bySource: table(bySource.values(), hasVisits),
    byChannel: [...byChannel.values()],
  }
}

/** The period's bounds for the sign-up query: the same days the visits cover. */
export function analyticsRange(period: InsightsPeriod): { since: number; until: number } {
  return { since: periodStart(period), until: period.until }
}

// ---------------------------------------------------------------------------
// Charts (second version): days, unique visitors, pages, countries, devices
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000

/** Where the period before starts: as many days again, straight before the period. */
export function previousPeriodStart(period: InsightsPeriod): number {
  return periodStart(period) - period.days * DAY_MS
}

/** What the stream gives back for the charts. Days are UTC, `YYYY-MM-DD`. */
export interface SiteTraffic {
  /** Visits per day, from the start of the period before. */
  visitsByDay: Array<{ day: string; count: number }>
  /** Page views per day of the period: all of them, those that were a visitor's first of the day, and those a visitor code was made for. */
  viewsByDay: Array<{ day: string; views: number; visitors: number; coded: number }>
  /** Page views of the period per page, most viewed first; may be cut. */
  viewsByPage: Array<{ page: string; views: number }>
  /** Visits of the period per country and device class; '' is a visit from before these were recorded. */
  visitsByPlace: Array<{ country: string; device: string; count: number }>
  /** Visits were already being counted before the period before began. */
  reachesBack: boolean
}

export interface TrafficDay {
  day: string
  /** Null on a day from before visits were counted: not counted is not the same as none. */
  visits: number | null
  /** The same day of the period before; null when that period is not compared. */
  before: number | null
  /** Null on a day from before unique visitors were counted, and on a day none of whose page views got a visitor code. */
  visitors: number | null
  /** The day's unique visitors may be too low: it is the day counting began, or some of its page views went without a visitor code. */
  partial: boolean
}

export interface TrafficBar {
  key: string
  label: string
  path?: string
  count: number
}

export interface TrafficReport {
  days: TrafficDay[]
  visits: number
  /** Visits of the period before; null when the data does not reach back that far. */
  before: number | null
  /** The day visits are counted from, when it is after the period's first day; else null. */
  visitsSince: string | null
  /** The sum of each day's unique visitors; null when none of the period's days has them. */
  visitors: number | null
  /** The same as `visitsSince`, for unique visitors. */
  visitorsSince: string | null
  /** The days whose unique visitors may be too low (`TrafficDay.partial`). */
  visitorsPartial: string[]
  /** The days since unique visitors are counted that have none all the same: page views, but no visitor code. The total leaves them out. */
  visitorsMissing: string[]
  /** The same as `visitsSince`, for page views. */
  viewsSince: string | null
  /** Null when page views were not counted in the period. */
  pages: TrafficBar[] | null
  countries: TrafficBar[]
  devices: TrafficBar[]
}

/** The most bars a chart shows; the rest are summed into "Other". */
export const TRAFFIC_BAR_LIMIT = 8

/** The first rows of a table for its bar chart, with the rest summed into "Other": the bars add up to the table's total. */
export function topRows(rows: AnalyticsRow[], limit = TRAFFIC_BAR_LIMIT): AnalyticsRow[] {
  const named = rows.filter((r) => r.key !== OTHER)
  const rest = [...named.slice(limit), ...rows.filter((r) => r.key === OTHER)]
  if (rest.length === 0) return named
  const other: AnalyticsRow = { key: OTHER, label: 'Other', visits: rest.some((r) => r.visits !== null) ? 0 : null, signups: 0, trials: 0, paying: 0 }
  for (const r of rest) {
    if (other.visits !== null) other.visits += r.visits ?? 0
    other.signups += r.signups
    other.trials += r.trials
    other.paying += r.paying
  }
  return [...named.slice(0, limit), other]
}

function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code
  } catch {
    return code
  }
}

/** Biggest first, at most `TRAFFIC_BAR_LIMIT`, then Other (the cut rows), then Unknown: the bars add up to the total. */
function ranked(rows: TrafficBar[], other = 0): TrafficBar[] {
  const named = rows.filter((r) => r.key !== UNKNOWN && r.count > 0).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
  const unknown = rows.filter((r) => r.key === UNKNOWN).reduce((n, r) => n + r.count, 0)
  const rest = named.slice(TRAFFIC_BAR_LIMIT).reduce((n, r) => n + r.count, 0) + other
  return [
    ...named.slice(0, TRAFFIC_BAR_LIMIT),
    ...(rest > 0 ? [{ key: OTHER, label: 'Other', count: rest }] : []),
    ...(unknown > 0 ? [{ key: UNKNOWN, label: 'Unknown', count: unknown }] : []),
  ]
}

/**
 * The charts' numbers for one period.
 *
 * A day from before counting began is not counted (null), never 0; a day
 * since then without a visit is 0. Counting began on the earlier of two
 * days: the first day that has a row, and the day the 5-minute job first
 * ran (`countingSince`, kept in the database). The rows alone are not
 * enough: they are deleted after 3 months, and on a quiet site the first
 * row left is later than the day counting began. Visits were counted by the
 * first version already, so their rows can start before `countingSince`;
 * page views and unique visitors start with it.
 *
 * The period before is compared only when a visit was counted before it
 * began: a period that is partly or wholly missing would read as growth.
 * A day whose page views all went without a visitor code has no unique
 * visitors (null), and the period's total leaves it out (`visitorsMissing`);
 * a day with some such page views, and the day counting began, may have
 * too few (`partial`): a page view without a code can belong to someone
 * who was counted. A visit without a country or a device
 * class is from before they were recorded, and is shown as Unknown.
 */
export function buildTrafficReport(input: { period: InsightsPeriod; pages: PublicPages; traffic: SiteTraffic; countingSince?: string | null }): TrafficReport {
  const { period, traffic } = input
  const start = periodStart(period)
  const visits = new Map(traffic.visitsByDay.map((r) => [r.day, r.count]))
  const views = new Map(traffic.viewsByDay.map((r) => [r.day, r]))
  const firstOf = (days: string[]): string | null => days.sort()[0] ?? null
  const earlier = (...days: Array<string | null>): string | null => firstOf(days.filter((d): d is string => d !== null))
  const marked = input.countingSince ?? null
  // '' is before every day: a visit was counted before the period before began.
  const firstVisitDay = traffic.reachesBack ? '' : firstOf(traffic.visitsByDay.filter((r) => r.count > 0).map((r) => r.day))
  const firstViewDay = firstOf(traffic.viewsByDay.filter((r) => r.views > 0).map((r) => r.day))
  const firstCodedDay = firstOf(traffic.viewsByDay.filter((r) => r.coded > 0).map((r) => r.day))
  const lastDay = utcDay(start + (period.days - 1) * DAY_MS)
  // With nothing to go by, counting is known to run today: this page reads it.
  const visitsFrom = earlier(firstVisitDay, marked) ?? lastDay
  const viewsFrom = earlier(firstViewDay, marked)
  const visitorsFrom = earlier(firstCodedDay, marked)
  const visitorsOn = (day: string): number | null => {
    if (visitorsFrom === null || day < visitorsFrom) return null
    const row = views.get(day)
    return row && row.views > 0 && !(row.coded > 0) ? null : (row?.visitors ?? 0)
  }

  const days: TrafficDay[] = []
  for (let i = 0; i < period.days; i += 1) {
    const day = utcDay(start + i * DAY_MS)
    const row = views.get(day)
    const visitors = visitorsOn(day)
    days.push({
      day,
      visits: day < visitsFrom ? null : (visits.get(day) ?? 0),
      before: traffic.reachesBack ? (visits.get(utcDay(start + (i - period.days) * DAY_MS)) ?? 0) : null,
      visitors,
      partial: visitors !== null && (day === visitorsFrom || (row !== undefined && row.coded < row.views)),
    })
  }
  const total = days.reduce((n, d) => n + (d.visits ?? 0), 0)
  const firstDay = days[0]!.day
  const since = (from: string | null): string | null => (from !== null && from > firstDay && from <= lastDay ? from : null)

  const pageViews = traffic.viewsByPage.filter((r) => r.views > 0)
  const allViews = traffic.viewsByDay.reduce((n, r) => n + r.views, 0)
  const cut = Math.max(0, allViews - pageViews.reduce((n, r) => n + r.views, 0))

  const countries = new Map<string, number>()
  const devices = new Map<string, number>()
  for (const row of traffic.visitsByPlace) {
    if (!(row.count > 0)) continue
    const country = cleanCountry(row.country) || UNKNOWN
    const device = row.device === PHONE || row.device === COMPUTER ? row.device : UNKNOWN
    countries.set(country, (countries.get(country) ?? 0) + row.count)
    devices.set(device, (devices.get(device) ?? 0) + row.count)
  }
  const deviceBar = (key: string, label: string): TrafficBar[] => (devices.get(key) ? [{ key, label, count: devices.get(key)! }] : [])

  return {
    days,
    visits: total,
    before: traffic.reachesBack ? days.reduce((n, d) => n + (d.before ?? 0), 0) : null,
    visitsSince: since(visitsFrom),
    visitors: days.some((d) => d.visitors !== null) ? days.reduce((n, d) => n + (d.visitors ?? 0), 0) : null,
    visitorsSince: since(visitorsFrom),
    visitorsPartial: days.filter((d) => d.partial).map((d) => d.day),
    visitorsMissing: days.filter((d) => d.visitors === null && visitorsFrom !== null && d.day >= visitorsFrom).map((d) => d.day),
    viewsSince: since(viewsFrom),
    pages:
      viewsFrom === null || viewsFrom > lastDay
        ? null
        : ranked(
            pageViews.map((r) => ({ key: r.page, label: input.pages.label(r.page), ...(input.pages.label(r.page) !== r.page ? { path: r.page } : {}), count: r.views })),
            cut,
          ),
    countries: ranked([...countries].map(([key, count]) => ({ key, label: key === UNKNOWN ? 'Unknown' : countryName(key), count }))),
    // A fixed order, so a part keeps its colour whatever its size.
    devices: [...deviceBar(PHONE, 'Phone'), ...deviceBar(COMPUTER, 'Computer'), ...deviceBar(UNKNOWN, 'Unknown')],
  }
}
