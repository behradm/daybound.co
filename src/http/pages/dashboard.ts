/**
 * The host dashboard (spec §5.1).
 *
 * Same rendering model as the public booking page: server-rendered template
 * strings, no component framework, no client bundle. The dashboard has no
 * <100 ms TTFB budget (ADR-0005 §2) — it is here for a different reason. Every
 * screen below is a form that submits to a URL, so the whole product works with
 * JavaScript disabled, degrades to plain HTML on a bad connection, and stays
 * auditable: what a POST does is visible in the markup that produced it.
 *
 * Two rules hold across this file and are load-bearing rather than stylistic:
 *
 *  - EVERY interpolation of user-controlled text goes through `escapeHtml`.
 *    Host names, event titles, calendar names and provider account addresses
 *    are all attacker-influenceable in a self-hosted deployment.
 *  - EVERY form that mutates carries the double-submit CSRF token (ADR-0005
 *    §5). The two exceptions are documented at their call sites: the login form
 *    (no session exists yet, so there is nothing to derive a token from) and
 *    the guest manage forms (no session and no ambient authority — the signed
 *    manage token IS the credential, exactly as on the booking page).
 *
 * Text formats (weekly windows, date overrides, custom questions) are defined
 * here together with their parsers. Rendering and parsing of one wire format
 * belong in one place; splitting them across the page and the route is how the
 * two silently diverge.
 */

import { isManagingRole } from '../../core/domain/teams.js'
import type { CompanyLogo,
  ApiKey,
  Booking,
  CalendarConnection,
  DateOverride,
  DayWindow,
  EventType,
  EventTypeHost,
  LogoShape,
  EventTypeQuestion,
  Schedule,
  Slot,
  Team,
  TeamInvite,
  TeamMember,
  User,
  WeeklySchedule,
} from '../../core/domain/types.js'
import type { BookingListView, CalendarProviderName, EmailDelivery, OAuthGrantListing } from '../../ports.js'
import type { HostChangeFailure } from '../../core/domain/booking-hosts.js'
import { HOME_INTRO_MAX, HOME_TITLE_MAX, type HomeSettings } from '../../core/domain/home.js'
import { CHANNEL_EVENTS, type NotificationChannel } from '../../core/domain/chat-notify.js'
import { guestsOf, meetingFor } from '../../core/domain/group-meeting.js'
import { DIGEST_HOURS } from '../../core/domain/digest.js'
import { EDITOR_HOURS, MONDAY_FIRST, axisPercent, hourTicks, weekAxis, windowSpan } from '../../core/domain/week-view.js'
import type { ZoneTraffic } from '../../adapters/insights/zone-analytics.js'
import { slotStateClassName } from '../../core/slot-state.js'
import { slugify } from '../../core/domain/booking-service.js'
import { formatInZone, localDateString, offsetLabel, parseLocalDate } from '../../core/time/zone.js'
import type { ResolvedHost } from '../../core/domain/hosts.js'
import { accountDataSection, DELETE_ERROR_KEY } from './account.js'
import { passkeySignInSection, passkeysSection, type PasskeyPanelData } from './passkeys.js'
import { CALENDARS } from './calendar-providers.js'
import { appIcon, personaliseMark } from './dashboard-icons.js'
import { signInShell } from './sign-in.js'
import { eventPreview } from './event-editor.js'
import { publicMeetingTypes } from './profile.js'
import { AVATAR_SHAPES, PROFILE_CARDS, PROFILE_DESCRIPTION_MAX } from '../../core/domain/profile-card.js'
import { LOOK_MEDIA } from '../../core/domain/look-media.js'
import { avatarHtml, businessCard, businessCardStyle, escapeHtml, hostsSentence, joinNames, logoHtml, shellFoot, shellHead } from './booking.js'
import { HEADLINE_MAX, LOOK_PICKER_DEFAULTS, NOTE_MAX, lookLogoUrl, lookOf, lookVideoUrl, parseHexColor, type BookingLook, type LookFields } from '../../core/domain/booking-look.js'
import { LOOK_CORNERS, LOOK_FONTS, LOOK_PRESETS, lookArtCss, lookFont, lookPreset } from '../../core/domain/look-presets.js'
import { eventThumb, type EventThumb } from '../../core/domain/event-thumb.js'
import { lookTilesCss } from '../look-render.js'
import { DEFAULT_INSIGHT_DAYS } from '../../core/domain/insights.js'
import { insightsSection, type InsightsSectionData } from './insights.js'

// ---------------------------------------------------------------------------
// Chrome
// ---------------------------------------------------------------------------

/** Form field carrying the double-submit token. Routes read the same name. */
export const CSRF_FIELD = 'csrf'

export type NavKey = 'events' | 'polls' | 'availability' | 'teams' | 'connections' | 'keys' | 'settings' | 'admin'

type NavLink = { key: NavKey; href: string; label: string }

/** The top bar. Bookings and insights live on the overview. */
const NAV: ReadonlyArray<NavLink> = [
  { key: 'events', href: '/dashboard', label: 'Overview' },
  { key: 'availability', href: '/dashboard/availability', label: 'Availability' },
  { key: 'polls', href: '/dashboard/polls', label: 'Polls' },
]

/** Under the profile menu, each with its icon: the account and how it is wired up. */
const ACCOUNT_NAV: ReadonlyArray<NavLink & { key: Exclude<NavKey, 'events'> }> = [
  { key: 'connections', href: '/dashboard/connections', label: 'Calendars' },
  { key: 'teams', href: '/dashboard/teams', label: 'Teams' },
  { key: 'keys', href: '/dashboard/api-keys', label: 'API keys' },
  { key: 'settings', href: '/dashboard/settings', label: 'Settings' },
  { key: 'admin', href: '/dashboard/admin', label: 'Admin' },
]

/** Common shape of every authenticated page. */
export interface DashboardChrome {
  brandName: string
  user: User
  /** Double-submit token for this session (ADR-0005 §5). */
  csrf: string
  /**
   * `EngineConfig.emailDelivery`. When `'console'`, `shellTop` renders a
   * standing warning: this instance is not delivering ANY mail, and a host
   * whose guests get no confirmation needs to know that whether or not they
   * are the admin who can fix it.
   *
   * REQUIRED, deliberately. It was optional for exactly one review cycle,
   * and in that cycle `/dashboard/settings` was already silently missing it
   * — a page that looks healthy while mail goes nowhere, which is the very
   * failure this banner exists to catch. Optional made the warning something
   * each new page has to REMEMBER; required makes forgetting a compile
   * error. Guest-facing pages (the manage page, the login page) are
   * unaffected: they do not carry `DashboardChrome` and must not show an
   * operator's config problems to a booker.
   */
  emailDelivery: EmailDelivery
  /** See `EngineConfig.emailProblem`: the named provider could not be used. */
  emailProblem?: string
}

/**
 * The one degradation that is invisible from the product itself: bookings
 * commit, calendars sync, the dashboard looks healthy, and every guest gets
 * nothing. Deliberately not dismissible and not admin-gated.
 */
function emailWarningBanner(chrome: DashboardChrome): string {
  if (chrome.emailDelivery !== 'console' && !chrome.emailProblem) return ''
  if (chrome.emailProblem && chrome.emailDelivery !== 'console') {
    // Named provider unusable, mail going through something else: say so,
    // it is a misconfiguration even though mail is flowing.
    return `<div role="alert" class="pu-callout" style="margin:0 0 1.25rem">
  <p style="margin:0"><strong>Email is not going where you configured it to.</strong> ${escapeHtml(chrome.emailProblem)}
    &mdash; see <a href="/docs/self-hosting">self-hosting</a>.</p>
</div>`
  }
  return `<div role="alert" class="pu-callout" style="margin:0 0 1.25rem">
  <details class="db-delivery">
    <summary><strong>Email is not configured — no one is receiving confirmations.</strong></summary>
    <p>${chrome.emailProblem ? `${escapeHtml(chrome.emailProblem)}.` : ''}
    Bookings are being saved and synced to calendars, but every confirmation, reschedule notice,
    cancellation and reminder is written to the log instead of sent. Add a
    <code>[[send_email]]</code> binding for Cloudflare Email Service, or set
    <code>RESEND_API_KEY</code> or <code>BREVO_API_KEY</code> as a secret, then redeploy
    &mdash; see <a href="/docs/self-hosting">self-hosting</a>.</p>
  </details>
</div>`
}

export function csrfField(csrf: string): string {
  return `<input type="hidden" name="${CSRF_FIELD}" value="${escapeHtml(csrf)}">`
}

/**
 * Head + primary navigation. A `detail` page (an editor with its own way
 * back) leaves the top bar out.
 *
 * Sign-out is a POST, not a link: a GET that destroys a session can be fired by
 * any `<img>` on any page on the internet, and the CSRF token cannot travel on
 * a link the user might bookmark.
 */
function shellTop(
  chrome: DashboardChrome,
  title: string,
  active: NavKey | null,
  layout: { overview?: boolean; detail?: boolean } = {},
): string {
  const { user, brandName } = chrome
  const current = (key: NavKey) => (key === active ? ' aria-current="page"' : '')
  const links = NAV.map(({ key, href, label }) => `<a class="pu-nav-link" href="${href}"${current(key)}>${label}</a>`).join('\n      ')
  const account = ACCOUNT_NAV.filter((item) => item.key !== 'admin' || user.role === 'admin')
  const accountLinks = account
    .map(({ key, href, label }) => `<a href="${href}"${current(key)}>${appIcon(key, 18)}${label}</a>`)
    .join('\n        ')
  const name = user.name.trim()

  return (
    shellHead({ title: `${title} · ${brandName}`, brandName, themeColor: '#faf9f6', dashboard: active === 'settings' ? 'settings' : true }) +
    `<a class="db-skip" href="#workspace">Skip to content</a>
${layout.detail ? '' : `<header class="pu-dash-header">
  <div class="db-bar">
    <a class="db-brand" href="/dashboard"><img src="/daybound/mark.svg" width="26" height="24" alt="">${escapeHtml(brandName.toLowerCase())}</a>
    <nav class="pu-nav" aria-label="Dashboard">
      ${links}
    </nav>
    <a class="db-personalise" href="/dashboard/personalise">${personaliseMark(18)}<span>Personalise</span></a>
    <details class="db-me${account.some((item) => item.key === active) ? ' db-me-here' : ''}">
      <summary>
        ${avatarHtml({ key: user.avatarKey, name: user.name, size: 32, alt: '' })}
        <span class="pu-sr">${name ? `Account menu for ${escapeHtml(name)}` : 'Account menu'}</span><span class="db-me-name" aria-hidden="true">${escapeHtml(name.split(/\s+/)[0] || 'Account')}</span>${appIcon('next', 14)}
      </summary>
      <div class="db-me-menu">
        <p class="db-me-who"><strong>${escapeHtml(name || 'Your profile')}</strong><span><span class="pu-sr">Signed in as </span>${escapeHtml(user.email)}</span></p>
        ${accountLinks}
        <form class="pu-dash-signout" method="post" action="/logout">
          ${csrfField(chrome.csrf)}
          <button type="submit">${appIcon('logout', 18)}Sign out</button>
        </form>
      </div>
    </details>
  </div>
</header>`}
<div class="db-page${layout.overview ? ' db-overview' : ''}${layout.detail ? ' db-detail' : ''}">
<main id="workspace" tabindex="-1">` +
    emailWarningBanner(chrome) +
    blankNameNotice(chrome, active)
  )
}

/**
 * A host with no name is "?" on their booking page and an empty line in
 * every confirmation. Settings makes the field required, but an account
 * created by magic link never visited Settings — so the nudge rides the
 * chrome. Not on Settings itself: the form there already says it.
 */
function blankNameNotice(chrome: DashboardChrome, active: NavKey | null): string {
  if (chrome.user.name.trim() !== '' || active === 'settings') return ''
  return `<p class="pu-notice">Add your name so guests know who they are booking with &mdash;
  <a href="/dashboard/settings">Settings</a></p>`
}

function shellBottom(brandName: string): string {
  return `</main>
<footer class="pu-dash-foot">
  <a href="/">${escapeHtml(brandName)} ${appIcon('preview', 13)}</a>
  <nav aria-label="Dashboard footer">
    <button class="db-theme" type="button" aria-pressed="false" hidden>Dark mode</button>
    <a href="/docs">Docs</a>
    <a href="/docs/api">API</a>
    <a href="/docs/mcp">MCP</a>
    <a href="/privacy">Privacy</a>
    <a href="/terms">Terms</a>
    <a href="/imprint">Imprint</a>
  </nav>
</footer>
</div></div>
</body></html>`
}

/** A status strip. Not an error — errors use `.pu-err` — and not a success badge either. */
function notice(message: string): string {
  return `<p class="pu-notice" role="status">${escapeHtml(message)}</p>`
}

/** A confirmation that fades away on its own: for a save that leaves nothing else to read. */
export function snack(message: string): string {
  return `<p class="db-snack" role="status">${appIcon('tick', 16)}${escapeHtml(message)}</p>`
}

function fieldError(id: string, errors: Record<string, string>): string {
  const err = errors[id]
  return err ? `<p class="pu-err" id="err-${escapeHtml(id)}">${escapeHtml(err)}</p>` : ''
}

/** `aria-describedby` only when there is something to describe. */
function describedBy(id: string, errors: Record<string, string>): string {
  return errors[id] ? ` aria-describedby="err-${escapeHtml(id)}"` : ''
}

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------

export interface LoginPageData {
  brandName: string
  /** True after a magic link request — identical for known and unknown addresses. */
  sent?: boolean
  /** Daybound: running on this machine with no email provider — point at /dev/inbox. */
  localInbox?: boolean
  error?: string
  /** A failed passkey sign-in, shown beside the passkey button rather than the email field. */
  passkeyError?: string
  /** Echoed back only on a malformed address, never on the neutral "sent" state. */
  email?: string
  /**
   * True when anyone may create an account here. The page then says so:
   * a magic link is sign-in and sign-up at once, and a stranger reading
   * "Sign in" alone goes looking for a register button that does not exist.
   * States the instance's policy, never anything about a given address.
   */
  signupsOpen?: boolean
  /**
   * A sensitive action sent the person here because their sign-in is too
   * old (the 15-minute rule): say why, and that they come straight back.
   */
  again?: boolean
  /**
   * The visitor came from "Start 14-day trial" (/signup) and is signed out:
   * say what the email link does on the way to the trial (pt14).
   */
  trial?: boolean
}

/** Settings → Account after a "sign in again" detour (REAUTH_TARGETS.account). */
export const SIGNED_IN_AGAIN_NOTICE =
  'You signed in again. For the next 15 minutes you can download your data, delete your account, add or remove passkeys and end all access. Do it again below.'

/** Why a sensitive action needs a fresh sign-in, and the way to get one, for the pages that hold such actions. */
function reauthCallout(target: 'account' | 'api-keys', what: string): string {
  return `<div class="pu-callout" role="note" data-reauth style="margin:0 0 1rem">
      <p style="margin:0">${what} needs a sign-in from the last 15 minutes, to keep your account safe if someone else uses this browser.
      <a href="/login?again=${target}">Sign in again</a> with your email link or a passkey and you come straight back here.</p>
    </div>`
}

/**
 * The sign-in page.
 *
 * No CSRF token, deliberately. A double-submit token is derived from the
 * session id hash (ADR-0005 §5) and there is no session here — that is the
 * point of the page. What a forged submit could achieve is sending the victim
 * a login email they did not ask for, which the email itself flags with the
 * requesting IP and user agent (ADR-0005 §3), and which per-email and per-IP
 * rate limits bound (ADR-0006 §3). The token would add a cookie round trip and
 * no security.
 *
 * The success state says nothing about whether the address has an account. Any
 * branch here is an enumeration oracle, so the copy carries no address at all.
 *
 * One inline script fills a hidden `tz` field from the browser's own zone,
 * so a new account's default hours are 09:00–17:00 where the host actually is
 * instead of UTC. It is an enhancement, not a dependency: with script off the
 * field submits empty and the flow falls back exactly as before.
 *
 * Two ways in, nothing else: the email link, and a passkey (pt8). Google and
 * Microsoft only connect calendars, after sign-in. The passkey button is
 * shown by its script in browsers that support passkeys, and the email field
 * carries `webauthn` so the browser can offer saved passkeys as autofill.
 */
export function loginPage(d: LoginPageData): string {
  if (d.sent) {
    return signInShell(d.brandName, `<h1>Check your inbox</h1>
      <p>If that address can sign in, a link is on its way. It works once and expires in 15 minutes.</p>${
        d.localInbox
          ? '<p>Running locally. Your link is in the <a href="/dev/inbox">local inbox</a>.</p>'
          : ''
      }
      <a class="secondary" href="/login">Back to sign in</a>`)
  }

  const heading = d.trial && !d.again
    ? `<h1>Start your 14-day trial</h1>
      <p data-trial>${d.signupsOpen
        ? 'We&rsquo;ll email you a one-time link. It creates your account, or signs you in if you already have one.'
        : 'New accounts are by invitation at the moment. If you have an account, we&rsquo;ll email you a one-time sign-in link.'
      } First you design your booking page, then you pick a plan. Your first plan starts with 14 days free; nothing is charged before they end.</p>`
    : d.again
    ? `<h1>Confirm it&rsquo;s you</h1>
      <p data-again>This step needs a sign-in from the last 15 minutes. Sign in again and you&rsquo;ll come straight back to finish.</p>`
    : `<h1>${d.signupsOpen ? 'Sign in or create an account' : 'Sign in'}</h1>
      <p>${d.signupsOpen
        ? 'We&rsquo;ll email you a one-time link to sign in, and the same link creates your account if you are new.'
        : 'We&rsquo;ll email you a one-time sign-in link.'
      }</p>`

  return signInShell(d.brandName, `${heading}
  <form method="post" action="/login">
    <label for="email">Email</label>
    <input id="email" name="email" type="email" required aria-required="true" autocomplete="email webauthn"
           inputmode="email" placeholder="you@example.com" value="${escapeHtml(d.email ?? '')}"${d.error ? ' aria-invalid="true" aria-describedby="err-email"' : ''}>
    ${d.error ? `<p class="pu-err" role="alert" id="err-email">${escapeHtml(d.error)}</p>` : ''}
    <input type="hidden" name="tz" id="login-tz" value="">
    <script>try{document.getElementById('login-tz').value=Intl.DateTimeFormat().resolvedOptions().timeZone||''}catch(e){}</script>
    <button class="primary" type="submit">Email me a link</button>
  </form>
  ${passkeySignInSection(d.passkeyError)}
  <p class="legal">By continuing, you agree to the <a href="/terms">terms of service</a> and the <a href="/dpa">data processing agreement</a>. See our <a href="/privacy">privacy policy</a>.</p>`)
}

export interface ConfirmSignInPageData {
  brandName: string
  /** The address the link signs in as — shown so a person sent someone else's link can tell. */
  email: string
  /** The link's own token, posted back to redeem it. */
  token: string
  /** Binds the POST to this browser's GET (see the sign-in routes). */
  nonce: string
  /** The path the link was opened at, so the form posts back to the same one. */
  action: '/auth/callback' | '/auth/verify'
}

/**
 * What opening an emailed sign-in link shows: one button, no automatic
 * redemption. Mail scanners fetch links but do not submit forms, so the link
 * survives them; and a person sent someone else's link sees whose account it
 * is before anything happens.
 */
export function confirmSignInPage(d: ConfirmSignInPageData): string {
  // The address on a line of its own, broken only before the @ when it cannot fit.
  const [local, domain] = [d.email.slice(0, d.email.lastIndexOf('@')), d.email.slice(d.email.lastIndexOf('@'))]
  return signInShell(d.brandName, `<h1 class="pu-who">Sign in as <span>${escapeHtml(local)}<wbr>${escapeHtml(domain)}?</span></h1>
  <p>If you did not ask for this link, close this page. Nothing happens until you continue.</p>
  <form method="post" action="${d.action}">
    <input type="hidden" name="token" value="${escapeHtml(d.token)}">
    <input type="hidden" name="nonce" value="${escapeHtml(d.nonce)}">
    <button class="primary" type="submit">Continue</button>
  </form>`)
}

function providerLabel(p: CalendarProviderName): string {
  return p === 'google' ? 'Google' : 'Microsoft'
}

// ---------------------------------------------------------------------------
// Home — event types and what is coming up
// ---------------------------------------------------------------------------

/** One page of the overview's bookings, in one of the three views. */
export interface OverviewBookings {
  view: BookingListView
  rows: BookingListRow[]
  page: number
  /** There is a page after this one. */
  more: boolean
}

/**
 * One row of the home list. The owner slug travels WITH the event type rather
 * than being derived from the signed-in user, because a team-owned event's
 * public link starts with the TEAM's slug — using the user's slug there would
 * print a URL that 404s.
 */
export interface EventTypeListItem {
  eventType: EventType
  /** First path segment of the public link: the user's slug, or the owning team's. */
  ownerSlug: string
  /** Set for team-owned rows, so the card can say whose event this is. */
  teamName?: string
  /**
   * False for a team-owned row the signed-in user may only look at — they
   * host it but are not one of the team's admins (core/domain/teams.ts).
   * The card then says so instead of offering an Edit link that 404s.
   */
  canEdit?: boolean
}

export interface DashboardHomeData extends DashboardChrome {
  /** Render the heading and timezone at the instant used to select bookings. */
  now?: number
  eventTypes: EventTypeListItem[]
  bookings: OverviewBookings
  insights: Omit<InsightsSectionData, 'href' | 'isAdmin'>
  /** Public origin, so the copyable URL is the one a guest would receive. */
  baseUrl: string
  notice?: string
  /**
   * Inputs to the first-run checklist, which only renders while there are
   * no event types. Required rather than optional for the same reason as
   * `emailDelivery`: a route that forgets them would silently render every
   * step as "to do" for a host who has already done them.
   */
  hasCalendarConnection: boolean
  /** The host's default schedule — null only if the login backfill has not run yet. */
  defaultSchedule: Schedule | null
}

export function dashboardHome(d: DashboardHomeData): string {
  const now = d.now ?? Date.now()
  const date = formatInZone(now, d.user.tz, { weekday: 'long', month: 'long', day: 'numeric' }, 'en-GB')
  const firstName = d.user.name.trim().split(/\s+/)[0]
  const profile = `${trimSlash(d.baseUrl)}/${encodeURIComponent(d.user.slug)}`
  const published = publicMeetingTypes(
    { kind: 'user', user: d.user },
    d.eventTypes.map((row) => row.eventType),
  ).length > 0
  const thumb = eventThumb(lookOf(d.user))
  const art = thumb.backdrop?.kind === 'art'
    ? `<style>${lookArtCss(thumb.backdrop.preset, '.db-thumb-art')}.db-thumb-art{--k:${thumb.backdrop.preset.art.tileK * 1.6}px}</style>`
    : ''
  const events = d.eventTypes.length === 0
    ? setupChecklist(d)
    : `<section class="db-box" aria-labelledby="events-h">
    <div class="db-section-heading">
      <h2 id="events-h">Event types</h2>
    </div>
    ${art}<div class="db-event-list">${d.eventTypes.map((item, index) => eventTypeCard(d, item, index, thumb)).join('\n')}</div>
  </section>`

  const href = (change: Partial<OverviewState>, anchor: string) => overviewHref(overviewState(d), change, anchor)
  const showInsights = d.eventTypes.length > 0 || d.user.role === 'admin'

  return (
    shellTop(d, 'Dashboard', 'events', { overview: true }) +
    (d.notice ? notice(d.notice) : '') +
    `<div class="db-hello">
    <div>
      <h1>${firstName ? `Hello, ${escapeHtml(firstName)}.` : 'Welcome.'}</h1>
      <p>${escapeHtml(date)}<span class="db-zone" title="Times in ${escapeHtml(d.user.tz)}">${appIcon('globe', 15)}${escapeHtml(d.user.tz)} (${escapeHtml(offsetLabel(now, d.user.tz))})</span></p>
    </div>
    ${published || d.eventTypes.length > 0 ? `<div class="db-profile">
      ${published ? `<a class="db-link" href="${escapeHtml(profile)}" target="_blank" rel="noopener" title="Open your booking page">${escapeHtml(profile.replace(/^https?:\/\//i, ''))} ${appIcon('preview', 15)}</a>
      ${quickCopy(profile, 'your booking page')}` : ''}
      ${d.eventTypes.length > 0 ? `<a class="pu-btn db-add" href="/dashboard/event-types/new">${appIcon('plus')}<span>New event type</span></a>` : ''}
    </div>` : ''}
  </div>
  <div class="db-columns">
    ${events}
    ${agenda(d, href)}
  </div>` +
    (showInsights
      ? insightsSection({ ...d.insights, isAdmin: d.user.role === 'admin', href: (change) => href(change, 'insights') })
      : '') +
    shellBottom(d.brandName)
  )
}

/**
 * The empty home: a checklist instead of a "nothing here" line.
 *
 * A muted "No event types yet" told a new host what was missing but not
 * what to do first, and the two things that silently make a booking page
 * wrong — hours read in the wrong timezone, no calendar checked for
 * conflicts — live on other tabs they had no reason to visit. Each step is
 * a link to the page that completes it; the ring/dot marks are the product's
 * own slot vocabulary (open ring = still to do, filled dot = done).
 *
 * "Check your hours" counts as done once the default schedule is in any
 * timezone but UTC: UTC is what the backfill falls back to when nothing told
 * it where the host is, so anything else means someone actually chose it.
 */
function setupChecklist(d: DashboardHomeData): string {
  const schedule = d.defaultSchedule
  const steps: Array<{ href: string; label: string; detail: string; done: boolean }> = [
    {
      href: '/dashboard/settings',
      label: 'Add your name',
      detail: 'Guests see it on your booking page and in every email.',
      done: d.user.name.trim().length > 0,
    },
    {
      href: '/dashboard/connections',
      label: 'Connect a calendar',
      detail: 'So busy time is never offered, and bookings land where you look.',
      done: d.hasCalendarConnection,
    },
    {
      href: schedule ? `/dashboard/availability/${encodeURIComponent(schedule.id)}` : '/dashboard/availability',
      label: 'Check your hours',
      detail: schedule ? `Currently ${hoursSummary(schedule)}.` : 'Set the hours guests may book.',
      done: schedule !== null && schedule.timezone !== 'UTC',
    },
    {
      href: '/dashboard/event-types/new',
      label: 'Create an event type',
      detail: 'Your booking page goes live with the first one.',
      done: false,
    },
  ]
  const items = steps
    .map(
      (s) => `<li class="pu-setup-step${s.done ? ' pu-setup-done' : ''}">
        <span class="pu-setup-mark" aria-hidden="true"></span>
        <div><a href="${escapeHtml(s.href)}">${escapeHtml(s.label)}</a><span class="pu-sr">${s.done ? ' — done' : ' — to do'}</span><br>
          <span class="pu-muted" style="font-size:.8125rem">${escapeHtml(s.detail)}</span></div>
      </li>`,
    )
    .join('\n      ')
  return `<section class="db-box" aria-labelledby="setup-title">
  <div class="db-setup-heading">
    <h2 id="setup-title">Get set up</h2>
    <span class="pu-muted">${steps.filter((step) => step.done).length} of ${steps.length} complete</span>
  </div>
  <ol class="pu-setup-steps">
      ${items}
  </ol>
  <a class="pu-btn" href="/dashboard/event-types/new">Create an event type</a>
</section>`
}

const DAY_ABBREVIATIONS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/**
 * "Mon–Fri 09:00–17:00 UTC" for the checklist. The timezone is the point of
 * the line — a host reading their own hours next to a zone they never chose
 * is what sends them to fix it — so it is always stated, even when the days
 * and times are too irregular to compress into one range.
 */
function hoursSummary(s: Schedule): string {
  const active = s.weekly.map((windows, day) => ({ day, windows })).filter((x) => x.windows.length > 0)
  if (active.length === 0) return `no hours set, ${s.timezone}`
  const first = active[0]!.windows[0]!
  const uniform = active.every(
    (x) => x.windows.length === 1 && x.windows[0]!.startMinute === first.startMinute && x.windows[0]!.endMinute === first.endMinute,
  )
  const contiguous = active.every((x, i) => i === 0 || x.day === active[i - 1]!.day + 1)
  const days =
    active.length === 1
      ? DAY_ABBREVIATIONS[active[0]!.day]!
      : contiguous
        ? `${DAY_ABBREVIATIONS[active[0]!.day]}–${DAY_ABBREVIATIONS[active[active.length - 1]!.day]}`
        : active.map((x) => DAY_ABBREVIATIONS[x.day]).join(', ')
  const times = uniform ? ` ${minutesToTime(first.startMinute)}–${minutesToTime(first.endMinute)}` : ''
  return `${days}${times} ${s.timezone}`
}

/**
 * One-tap copy for a `.pu-url` value. Inline handler, same minimal-island
 * policy as the timezone picker's `onchange` — no shared script to load, and
 * the page works without it (the input still select-alls on click).
 * `navigator.clipboard` only EXISTS in a secure context — on plain http from
 * a non-localhost origin (a LAN IP, an untls'd proxy) it is `undefined` and
 * calling it throws synchronously, before any promise a `.catch` could see —
 * so the guard has to come first; both failure paths land on the same
 * select-the-input fallback rather than a button that silently does nothing.
 */
export function copyButton(value: string): string {
  return `<button type="button" class="pu-btn pu-btn-ghost pu-copy" data-copy="${escapeHtml(value)}"
    onclick="var b=this,f=function(){var i=b.parentElement.querySelector('input');i.focus();i.select()};if(navigator.clipboard){navigator.clipboard.writeText(b.dataset.copy).then(function(){b.textContent='Copied';setTimeout(function(){b.textContent='Copy'},1500)}).catch(f)}else{f()}">Copy</button>`
}

/** The URL remains selectable in the link menu even without clipboard access. */
function quickCopy(url: string, label: string): string {
  const title = `Copy link for ${escapeHtml(label)}`
  return `<button type="button" class="db-copy" hidden data-copy="${escapeHtml(url)}" title="${title}" aria-label="${title}">
    ${appIcon('copy', 16)}${appIcon('tick', 16)}<span aria-live="polite">Copy link</span>
  </button>`
}

const COVERS = ['ribbon', 'tide', 'solar', 'prism', 'grove'] as const

/**
 * The meeting's booking page in miniature: the host's background behind a
 * small card, as a guest first sees it. A team's meeting wears the team's
 * look, which the overview does not load, so it gets one of the prints.
 */
function eventThumbnail(d: DashboardHomeData, item: EventTypeListItem, index: number, thumb: EventThumb): string {
  const et = item.eventType
  const own = et.ownerTeamId ? null : thumb.backdrop
  const backdrop = !own
    ? `<div class="db-thumb-bg" style="background-image:url(/daybound/${COVERS[index % COVERS.length]}.svg)"></div>`
    : own.kind === 'art'
      ? '<div class="db-thumb-bg db-thumb-art"><i></i><i></i><i></i></div>'
      : own.kind === 'image'
        ? `<div class="db-thumb-bg" style="background-image:url(&quot;${escapeHtml(own.url)}&quot;)"></div>`
        : `<div class="db-thumb-bg" style="background:${own.colour}"></div>`
  const colours = own ? thumb : eventThumb(null)
  const logo = lookLogoUrl(d.user.bookingLogoKey)
  const mark = et.logoKey
    ? logoHtml({ key: et.logoKey, shape: et.logoShape, name: et.title, size: 26, alt: '' })
    : logo && !et.ownerTeamId
      ? `<img class="db-mini-logo" src="${logo}" alt="" height="26">`
      : avatarHtml({ key: d.user.avatarKey, name: d.user.name, size: 26, alt: '' })
  const who = item.teamName ?? (d.user.company || d.user.name)
  return `<div class="db-thumb" aria-hidden="true">
    ${backdrop}
    <div class="db-mini" style="--mini-card:${colours.card};--mini-ink:${colours.ink};--mini-soft:${colours.soft};--mini-accent:${colours.accent}">
      <div class="db-mini-head">${mark}<p>${who ? `<span>${escapeHtml(who)}</span>` : ''}<b>${escapeHtml(et.title)}</b></p></div>
      <p class="db-mini-days"><i></i><i class="on"></i><i></i><i></i><i></i></p>
    </div>
  </div>`
}

function eventTypeCard(d: DashboardHomeData, item: EventTypeListItem, index: number, thumb: EventThumb): string {
  const et = item.eventType
  const name = escapeHtml(et.title)
  const url = `${trimSlash(d.baseUrl)}/${encodeURIComponent(item.ownerSlug)}/${encodeURIComponent(et.slug)}`
  const editor = `/dashboard/event-types/${encodeURIComponent(et.id)}`
  const edit = item.canEdit === false
    ? '<span class="pu-muted">Managed by the team&rsquo;s admins</span>'
    : `<a href="${editor}">Edit</a><a href="${editor}/embed">Embed</a>`
  const title = item.canEdit === false ? name : `<a href="${editor}" title="Edit ${name}">${name}</a>`
  const location = et.locationType === 'custom_link' ? 'Online' : locationLabel(et)
  const counted = d.insights.report.rows.find((row) => row.eventType.id === et.id)
  const tags = [
    `${et.durationMinutes} min`,
    location,
    ...(item.teamName ? [item.teamName !== location ? `${item.teamName} · ${schedulingLabel(et)}` : schedulingLabel(et)] : []),
    ...(counted ? [`${counted.booked} booked in ${d.insights.report.period.days} days`] : []),
  ]
  return `<article class="db-et">
  ${eventThumbnail(d, item, index, thumb)}
  <div class="db-et-body">
  <div class="db-et-head">
    <h3>${title}${et.active ? '' : '<span class="db-hidden">Hidden</span>'}</h3>
    <div class="db-et-actions">
      ${et.active ? quickCopy(url, et.title) : ''}
      <details class="db-more" name="event-actions">
        <summary title="Event options">${appIcon('more', 20)}<span class="pu-sr">Options for ${name}</span></summary>
        <div>
          ${edit}
          ${et.active ? `<a target="_blank" rel="noopener" href="${escapeHtml(url)}">Preview</a>` : ''}
          <input readonly value="${escapeHtml(url)}" onclick="this.select()" aria-label="Public link for ${name}">
        </div>
      </details>
    </div>
  </div>
  <ul class="db-tags">${tags.map((tag) => `<li>${escapeHtml(tag)}</li>`).join('')}</ul>
  </div>
</article>`
}

// Reuse formatters across a host's list. Dates and start times must cross
// midnight together, especially if the guest booked from a different zone.
function bookingFormatter(timeZone: string) {
  const month = new Intl.DateTimeFormat('en-US', { timeZone, month: 'short' })
  const day = new Intl.DateTimeFormat('en-US', { timeZone, day: 'numeric' })
  const week = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' })
  const clock = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' })
  return (ts: number) => ({
    date: `<time class="db-date" datetime="${new Date(ts).toISOString()}"><span>${escapeHtml(month.format(ts))}</span>${escapeHtml(day.format(ts))}</time>`,
    weekday: escapeHtml(week.format(ts)),
    time: escapeHtml(clock.format(ts)),
  })
}

/** What the overview's address carries: the bookings view and page, the insights period, scope and event type. */
interface OverviewState {
  view: BookingListView
  page: number
  days: number
  scope: 'mine' | 'instance'
  event: string | null
}

function overviewState(d: DashboardHomeData): OverviewState {
  return {
    view: d.bookings.view,
    page: d.bookings.page,
    days: d.insights.report.period.days,
    scope: d.insights.scope,
    event: d.insights.focus?.eventTypeId ?? null,
  }
}

/** The overview with one choice changed and the rest kept; defaults stay out of the address. */
function overviewHref(state: OverviewState, change: Partial<OverviewState>, anchor: string): string {
  const next = { ...state, ...change }
  const query = new URLSearchParams()
  if (next.view !== 'upcoming') query.set('view', next.view)
  if (next.page > 1) query.set('page', String(next.page))
  if (next.days !== DEFAULT_INSIGHT_DAYS) query.set('days', String(next.days))
  if (next.scope !== 'mine') query.set('scope', next.scope)
  if (next.event) query.set('event', next.event)
  const search = query.toString()
  return escapeHtml(`/dashboard${search ? `?${search}` : ''}#${anchor}`)
}

const BOOKING_VIEWS: ReadonlyArray<{ key: BookingListView; label: string; empty: string; hint: string }> = [
  { key: 'upcoming', label: 'Upcoming', empty: 'Nothing booked yet.', hint: 'New bookings will appear here.' },
  { key: 'past', label: 'Past', empty: 'No meetings have happened yet.', hint: 'Meetings move here once they are over.' },
  { key: 'cancelled', label: 'Cancelled', empty: 'Nothing has been cancelled.', hint: 'Cancelled bookings will appear here.' },
]

/**
 * Every booking the signed-in host attends, one view and one page at a time.
 * Tabs and pages are links, so the list works without scripts and each view
 * has an address.
 */
function agenda(d: DashboardHomeData, href: (change: Partial<OverviewState>, anchor: string) => string): string {
  const { view, rows, page, more } = d.bookings
  const active = BOOKING_VIEWS.find((v) => v.key === view) ?? BOOKING_VIEWS[0]!
  const tabs = BOOKING_VIEWS.map((v) => {
    const current = v.key === view ? ' aria-current="page"' : ''
    return `<a href="${href({ view: v.key, page: 1 }, 'bookings')}"${current}>${v.label}</a>`
  }).join('')
  const formatSlot = bookingFormatter(d.user.tz)
  const list = rows.length === 0
    ? `<div class="db-clear">${appIcon('bookings', 27)}<strong>${escapeHtml(active.empty)}</strong>
        <span>${escapeHtml(active.hint)}</span></div>`
    : `<ul class="pu-upcoming">${rows.map((row) => agendaRow(row, formatSlot)).join('\n')}</ul>`
  const pages = page > 1 || more
    ? `<nav class="db-pages" aria-label="Pages of ${active.label.toLowerCase()} bookings">
        ${page > 1 ? `<a rel="prev" href="${href({ page: page - 1 }, 'bookings')}">${appIcon('next', 14)}Previous</a>` : '<span></span>'}
        <span>Page ${page}</span>
        ${more ? `<a rel="next" href="${href({ page: page + 1 }, 'bookings')}">Next${appIcon('next', 14)}</a>` : '<span></span>'}
      </nav>`
    : ''
  return `<section class="db-box db-agenda" id="bookings" aria-labelledby="bookings-h">
      <h2 class="pu-sr" id="bookings-h">Bookings</h2>
      <nav class="db-section-heading db-views" aria-label="Bookings">${tabs}</nav>
      ${list}
      ${pages}
    </section>`
}

function agendaRow(row: BookingListRow, formatSlot: ReturnType<typeof bookingFormatter>): string {
  const b = row.booking
  const when = formatSlot(b.startUtc)
  const coHosts = row.coHostNames.length > 0 ? ` · with ${escapeHtml(joinNames(row.coHostNames))}` : ''
  return `<li>
    <a class="pu-booking-link" href="/dashboard/bookings/${encodeURIComponent(b.id)}">
      ${when.date}
      <span class="db-appointment">
        <strong>${escapeHtml(b.guestName)}</strong>
        <span>${when.weekday}, ${when.time} · ${escapeHtml(row.eventTitle)}${coHosts}</span>
        <span class="pu-sr">${escapeHtml(b.guestEmail)}</span>
      </span>${appIcon('next', 16)}
    </a>
  </li>`
}

function schedulingLabel(et: EventType): string {
  switch (et.schedulingType) {
    case 'round_robin':
      return 'Round robin'
    case 'collective':
      return 'Collective'
    default:
      return 'Personal'
  }
}

function locationLabel(et: EventType): string {
  switch (et.locationType) {
    case 'google_meet':
      return 'Google Meet'
    case 'phone':
      return 'Phone call'
    case 'in_person':
      return et.locationValue ?? 'In person'
    default:
      return et.locationValue ?? 'Online'
  }
}

// ---------------------------------------------------------------------------
// Event type form
// ---------------------------------------------------------------------------

export interface EventTypeFormData extends DashboardChrome {
  /** Absent for a create. On a failed create the route passes the draft back. */
  eventType?: EventType
  /**
   * Teams the host belongs to — the owner choices beside "Me (personal)".
   * When empty the owner/scheduling selects are not rendered at all, and the
   * route forces a personal event: a host with no teams has nothing to choose.
   */
  teams?: Team[]
  /**
   * The raw question text as typed. Set when it failed to parse — the draft's
   * `questions` are empty in that case, and re-rendering from them would erase
   * exactly the text the host has to correct.
   */
  questionsText?: string
  /**
   * The host's own schedules — the "Availability schedule" choices beside
   * "Default". Same precedent as `teams` above: when there's only the one
   * default, the select is not rendered at all, since a one-option dropdown
   * offers nothing a host with no other schedule could meaningfully choose.
   */
  schedules?: Schedule[]
  /**
   * The owning team's members, as host choices — rendered only when the
   * event type is team-owned and saved (a create lands on the edit page so
   * the block has a team to list). See `hostsFields`.
   */
  hostChoices?: HostChoice[]
  /** Set after a create redirected here: the page says what to do next. */
  notice?: string
  /** Set after a save redirected here. */
  saved?: boolean
  errors?: Record<string, string>
}

/** One team member as a possible host of the event type being edited. */
export interface HostChoice {
  user: User
  /** The member's own schedules, for the per-event schedule select — an admin sees their names (core/domain/teams.ts). */
  schedules: Schedule[]
  /** The stored row, or null when the event type has no explicit set (then every member is a required host on their default). */
  row: EventTypeHost | null
  /** Whether this member hosts the event type as things stand. */
  selected: boolean
  /** Weight from the team, shown as the placeholder for a per-event override. */
  teamWeight: number
  /**
   * What the admin has on the form, unsaved — set on a re-render round trip
   * (move up/down, select all/none) and shown in place of `row`/`selected`,
   * so a reorder does not revert the attendance and schedules typed above it.
   */
  draft?: HostDraft
}

/** The Hosts block as submitted, echoed verbatim on a round trip that does not save. */
export interface HostDraft {
  selected: boolean
  required: boolean
  scheduleId: string | null
  /** The weight as typed: a round trip is a preview, not a save, so a half-typed value is not validated yet. */
  weightText: string
}

const LOCATION_OPTIONS: ReadonlyArray<{ value: EventType['locationType']; label: string }> = [
  { value: 'google_meet', label: 'Google Meet' },
  { value: 'custom_link', label: 'Custom link' },
  { value: 'phone', label: 'Phone call' },
  { value: 'in_person', label: 'In person' },
]

/**
 * Inputs in the order they appear on the page, so the first errored one can
 * take `autofocus` — a host who submits from the bottom of a long form and
 * lands back at the top otherwise has to hunt for what went wrong. `hosts`
 * is absent on purpose: its error belongs to a block, not to one control.
 */
const EVENT_TYPE_FIELD_ORDER: readonly string[] = [
  'title',
  'slug',
  'durationMinutes',
  'locationType',
  'locationValue',
  'description',
  'owner',
  'schedulingType',
  'scheduleId',
  'minNoticeMinutes',
  'maxHorizonDays',
  'bufferBeforeMinutes',
  'bufferAfterMinutes',
  'slotIntervalMinutes',
  'maxPerDay',
  'questions',
]

function autofocusAttr(id: string, errors: Record<string, string>): string {
  return EVENT_TYPE_FIELD_ORDER.find((f) => errors[f] !== undefined) === id ? ' autofocus' : ''
}

/** Everything the notice at the top of the form counts. The delete form has its own message. */
function formErrorCount(errors: Record<string, string>): number {
  return Object.keys(errors).filter((k) => k !== 'delete').length
}

/**
 * An image with Upload and Remove, the profile photo's pattern reused for
 * an event type's or a team's logo: one control that submits on change,
 * a real button without scripts, Remove only when there is something to
 * remove. Lives OUTSIDE any other form (nested forms are not HTML).
 */
function logoPanel(o: { csrf: string; action: string; key: string | null; shape?: LogoShape | null; name: string; errorKey: string; errors: Record<string, string>; hint: string }): string {
  const shape: LogoShape = o.shape ?? 'circle'
  // Only offered once there is a logo to shape. Radios submit on change,
  // with a real button without scripts; the route re-renders the page.
  const shapeForm = o.key
    ? `<form method="post" action="${escapeHtml(o.action)}-shape" class="pu-logo-shape" style="margin:.5rem 0 0">
          ${csrfField(o.csrf)}
          <span class="pu-muted" style="font-size:.8125rem">Shown as</span>
          <label style="display:inline-flex;align-items:center;gap:.3rem;margin:0 .75rem 0 .5rem;font-weight:400"><input type="radio" name="shape" value="circle"${shape === 'circle' ? ' checked' : ''} onchange="this.form.submit()"> a circle</label>
          <label style="display:inline-flex;align-items:center;gap:.3rem;margin:0;font-weight:400"><input type="radio" name="shape" value="natural"${shape === 'natural' ? ' checked' : ''} onchange="this.form.submit()"> its own proportions</label>
          <noscript><button class="pu-btn pu-btn-ghost" type="submit" style="margin-left:.5rem;padding:.2rem .5rem;font-size:.8125rem">Apply</button></noscript>
        </form>`
    : ''
  return `<div class="pu-profile-photo pu-logo-panel">
      ${logoHtml({ key: o.key, shape, name: o.name, size: 72 })}
      <div>
        <form method="post" action="${escapeHtml(o.action)}" enctype="multipart/form-data" style="margin:0">
          ${csrfField(o.csrf)}
          <label class="pu-btn pu-btn-ghost pu-file-btn">${o.key ? 'Replace logo' : 'Upload logo'}
            <input type="file" name="logo" accept="image/png,image/jpeg,image/webp" class="pu-sr"
                   aria-label="Choose a logo" onchange="this.form.submit()"${describedBy(o.errorKey, o.errors)}>
          </label>
          <noscript><button class="pu-btn" type="submit" style="margin-top:.5rem">Upload</button></noscript>
        </form>
        ${
          o.key
            ? `<form method="post" action="${escapeHtml(o.action)}/delete" style="margin:.35rem 0 0">
          ${csrfField(o.csrf)}
          <button class="pu-btn-plain" type="submit">Remove</button>
        </form>`
            : ''
        }
        ${shapeForm}
        <p class="pu-muted" style="font-size:.8125rem;margin:.35rem 0 0">${o.hint} PNG, JPEG or WebP, up to 5 MB.</p>
        ${fieldError(o.errorKey, o.errors)}
      </div>
    </div>`
}

export function eventTypeForm(d: EventTypeFormData): string {
  const et = d.eventType
  const errors = d.errors ?? {}
  const teams = d.teams ?? []
  // A failed create returns a draft with no id. Keep posting to create in that case.
  const editing = Boolean(et?.id)
  const action = editing ? `/dashboard/event-types/${encodeURIComponent(et!.id)}` : '/dashboard/event-types'
  const heading = editing ? 'Edit event type' : 'New event type'
  const ownerTeam = teams.find((t) => t.id === et?.ownerTeamId)
  const prefix = ownerTeam?.slug ?? d.user.slug
  const slugPreview = et?.slug && /^[a-z0-9-]+$/.test(et.slug) ? escapeHtml(et.slug) : '&lt;slug&gt;'
  const errorCount = formErrorCount(errors)
  const errorNotice = errorCount === 0 ? '' : `<div class="pu-callout pu-form-errors" role="alert">Fix the ${
    errorCount === 1 ? 'field' : `${errorCount} fields`
  } marked below.</div>`
  const openOnError = (...ids: string[]): string => ids.some((id) => errors[id]) ? ' open' : ''
  const feedback = (id: string) => describedBy(id, errors) + autofocusAttr(id, errors)
  const numberField = (
    id: string, label: string, help: string, attrs: string, value: number | null | undefined, unit = 'min', placeholder = ' ',
  ): string => `<div class="ev-number">
        <label for="${id}">${label}</label>
        <input id="${id}" name="${id}" type="number" ${attrs} placeholder="${placeholder}"
               value="${escapeHtml(String(value ?? ''))}"${feedback(id)}>
        ${fieldError(id, errors)}
        <span aria-hidden="true">${unit}</span>
        <p class="pu-help">${help}</p>
      </div>`

  const whoHosts = [ownershipFields(d, teams, errors), hostsFields(d, errors), scheduleField(d, errors)]
    .join('\n    ').trim()
  const defaultSchedule = d.schedules?.find((s) => s.isDefault) ?? d.schedules?.[0]
  const timingKeys = ['slotIntervalMinutes', 'bufferBeforeMinutes', 'bufferAfterMinutes', 'minNoticeMinutes', 'maxHorizonDays', 'maxPerDay']
  const hostsDraft = d.hostChoices?.some((h) => h.draft) ?? false
  const openHosts = hostsDraft || (d.hostChoices?.length && d.notice)
    ? ' open' : openOnError('owner', 'schedulingType', 'hosts', 'scheduleId')

  return (
    shellTop(d, heading, 'events', { overview: true, detail: true }) +
    `<link rel="stylesheet" href="/daybound/event-editor.css">
<link rel="stylesheet" href="/daybound/save-bar.css">
<script type="module" src="/daybound/event-editor.js"></script>
<section class="ev-editor" aria-label="${heading}">
  <a class="ev-back" href="/dashboard">${appIcon('next', 15)} Event types</a>
  <div class="ev-header">
    <h1>${heading}</h1>
    <div>
      <label class="ev-visible pu-switch">
        <input class="pu-switch-input" id="active" name="active" type="checkbox" value="1" form="event-editor"${et === undefined || et.active ? ' checked' : ''}>
        <span class="pu-switch-track" aria-hidden="true"><span class="pu-switch-thumb"></span></span>
        <span>Visible on the booking page</span>
      </label>
      ${editing ? `<a class="pu-btn pu-btn-ghost" href="${action}/embed">${appIcon('embed', 16)}Embed on your website</a>` : ''}
    </div>
  </div>
  ${d.notice ? notice(d.notice) : ''}
  ${d.saved ? snack('Changes saved') : ''}
  ${errorNotice}

  <form method="post" action="${escapeHtml(action)}" class="pu-et-form" id="event-editor">
    ${csrfField(d.csrf)}
    <div class="ev-fields">
      <fieldset class="ev-basics">
        <legend>Basics</legend>
        <label for="title">Event name</label>
        <input id="title" name="title" required aria-required="true" maxlength="120" placeholder="30 min intro call"
               value="${escapeHtml(et?.title ?? '')}"${feedback('title')}>
        ${fieldError('title', errors)}

        <details class="ev-url"${openOnError('slug')}>
          <summary>${appIcon('connections', 15)}<span data-url>Booking link</span><span class="ev-underline">Edit</span><span class="ev-underline">Done</span></summary>
          <label for="slug">Custom link ending</label>
          <input id="slug" name="slug" maxlength="60" pattern="[a-z0-9\\-]+" autocapitalize="off" spellcheck="false" placeholder=" "
                 value="${escapeHtml(et?.slug ?? '')}"${feedback('slug')}>
          ${fieldError('slug', errors)}
          <p class="pu-help"><span data-address>Booked at <code>/${escapeHtml(prefix)}/${slugPreview}</code>.</span>
            Leave blank to use the title. Use lowercase letters, numbers and hyphens.</p>
        </details>
      </fieldset>
      <fieldset class="ev-duration">
        <legend>Duration</legend>
        <div class="ev-times" role="group" aria-label="Duration in minutes" hidden></div>
        ${numberField('durationMinutes', 'Length in minutes', 'Choose a multiple of 5 minutes.', 'min="5" max="1440" step="5" required aria-required="true"', et?.durationMinutes ?? 30)}
      </fieldset>
      <fieldset class="ev-place">
        <legend>Where</legend>
        <label for="locationType">Location</label>
        <select id="locationType" name="locationType"${feedback('locationType')}>
          ${LOCATION_OPTIONS.map((o) =>
            `<option value="${o.value}"${(et?.locationType ?? 'google_meet') === o.value ? ' selected' : ''}>${escapeHtml(o.label)}</option>`,
          ).join('\n          ')}
        </select>
        ${fieldError('locationType', errors)}
        <div class="pu-loc-wrap">
          <label for="locationValue">Location details</label>
          <input id="locationValue" name="locationValue" maxlength="500" placeholder=" " value="${escapeHtml(et?.locationValue ?? '')}"${feedback('locationValue')}>
          ${fieldError('locationValue', errors)}
          <noscript><p class="pu-help">Enter your meeting URL, phone number or address.</p></noscript>
        </div>
      </fieldset>
      <div>
        <label for="description">Description <span class="db-optional">Optional</span></label>
        <textarea id="description" name="description" rows="3" maxlength="2000" placeholder="What should guests expect?"${feedback('description')}>${escapeHtml(et?.description ?? '')}</textarea>
        ${fieldError('description', errors)}
      </div>

      <div class="ev-options">
        ${whoHosts ? `<details class="ev-row" data-hosts${openHosts}>
          <summary>${appIcon('teams', 20)}<span>Hosts &amp; availability<small data-host-summary></small></span>${appIcon('next', 17)}</summary>
          <fieldset>
            <legend>Who hosts</legend>
            ${whoHosts}
            <p class="pu-help" data-owner-note hidden>Every member of the new team will host this event. Choose individual hosts after saving.</p>
          </fieldset>
        </details>` : `<a class="ev-row" href="/dashboard/availability" target="_blank" rel="noopener">
          ${appIcon('bookings', 20)}<span>Availability<small>${defaultSchedule ? weeklyHoursSummary(defaultSchedule) : 'Edit your working hours'}</small></span>${appIcon('preview', 16)}
        </a>`}
        <details class="ev-row" data-timing${openOnError(...timingKeys)}>
          <summary>${appIcon('availability', 20)}<span>Booking rules<small data-rule-summary>Notice, buffers and daily limits</small></span>${appIcon('next', 17)}</summary>
          <fieldset>
            <legend>Booking rules</legend>
            <div class="ev-rule-grid">
              ${numberField('minNoticeMinutes', 'Minimum notice', 'How soon a guest can book.', 'min="0" max="43200" step="1"', et?.minNoticeMinutes ?? 60)}
              ${numberField('maxHorizonDays', 'Booking window', 'How far ahead guests can book.', 'min="1" max="730"', et?.maxHorizonDays ?? 60, 'days')}
              ${numberField('bufferBeforeMinutes', 'Buffer before', 'Time for preparation.', 'min="0" max="240" step="5"', et?.bufferBeforeMinutes ?? 0)}
              ${numberField('bufferAfterMinutes', 'Buffer after', 'Time to wrap up.', 'min="0" max="240" step="5"', et?.bufferAfterMinutes ?? 0)}
              ${numberField('slotIntervalMinutes', 'Start times every', 'Leave blank to match duration.', 'min="5" max="1440" step="5"', et?.slotIntervalMinutes)}
              ${numberField('maxPerDay', 'Daily limit', 'Maximum bookings per host.', 'min="1" max="100"', et?.maxPerDay, '', 'Unlimited')}
            </div>
            <p class="ev-example" data-example hidden></p>
          </fieldset>
        </details>

        <details class="ev-row" data-questions${openOnError('questions')}>
          <summary>${appIcon('polls', 20)}<span>Guest questions<small data-count>Name and email are included</small></span>${appIcon('next', 17)}</summary>
          <fieldset>
            <legend>Questions</legend>
            <div data-raw-questions>
              <label for="questions">Custom questions</label>
              <textarea id="questions" name="questions" rows="5"${feedback('questions')}
                        placeholder="Company | text | required&#10;Topic | select | optional | Sales, Support">${escapeHtml(d.questionsText ?? formatQuestions(et?.questions ?? []))}</textarea>
              ${fieldError('questions', errors)}
              <p class="pu-help">One question per line, parts split by <code>|</code>: label | type | required or optional | options.
                Use text, textarea or select. Separate choices with commas.</p>
            </div>
            <div data-builder hidden>
              <div data-question-list></div>
              <button type="button" class="pu-btn pu-btn-ghost" data-add>${appIcon('plus', 16)} Add question</button>
              <template>
                <div class="ev-question">
                  <div class="ev-question-head">
                    <label><span>Question <span></span></span><input data-label required maxlength="200" placeholder="What company are you with?"></label>
                    <button type="button" data-remove title="Remove question">${appIcon('close')}</button>
                  </div>
                  <div class="ev-answer">
                    <label><span>Answer type</span><select data-type>
                      <option value="text">Short answer</option>
                      <option value="textarea">Long answer</option>
                      <option value="select">Dropdown</option>
                    </select></label>
                    <label><input type="checkbox" data-required> Required</label>
                  </div>
                  <label data-choices hidden><span>Choices, separated by commas</span><input placeholder="Sales, Support, Other"></label>
                </div>
              </template>
            </div>
          </fieldset>
        </details>
      </div>
    </div>

    <aside class="ev-side" aria-label="Event summary">
      ${eventPreview(d.user, teams, et)}
    </aside>
  </form>
  ${editing ? `<div class="ev-management">
    <details class="ev-row"${openOnError('logo')}>
      <summary>${appIcon('brush', 20)}<span>Event logo<small>Customise this event&rsquo;s booking page</small></span>${appIcon('next', 17)}</summary>
      ${logoPanel({ csrf: d.csrf, action: action + '/logo', key: et!.logoKey ?? null, shape: et!.logoShape ?? null, name: et!.title, errorKey: 'logo', errors, hint: 'Save other changes before updating your logo. Square works best.' })}
    </details>
    <details class="ev-row ev-delete"${openOnError('delete')}>
      <summary>Delete this event type${appIcon('next', 17)}</summary>
      <form method="post" action="${action}/delete">
        ${csrfField(d.csrf)}
        <p>Only events with no upcoming bookings can be deleted. Turn off visibility to stop new bookings and keep existing meetings.</p>
        ${fieldError('delete', errors)}
        <button class="pu-btn pu-btn-danger" type="submit">Delete event type</button>
      </form>
    </details>
  </div>` : ''}
</section>
${saveBar({
  form: 'event-editor',
  cancel: editing ? action : '/dashboard',
  save: editing ? 'Save changes' : 'Create event type',
  // Nothing is saved yet: a new event type, or a draft sent back to fix or to finish the hosts.
  shown: !editing || errorCount > 0 || hostsDraft,
})}` +
    shellBottom(d.brandName)
  )
}

/**
 * Cancel and Save for a long form, in a bar along the bottom of the window.
 * With scripts it rises only once the form differs from how the page loaded
 * (save-bar.js), unless `shown` says the page already holds unsaved work.
 * Cancel goes back to the saved page; the bar sits outside the form and
 * submits it by id.
 */
export function saveBar(o: { form: string; cancel: string; save: string; shown: boolean; noValidate?: boolean }): string {
  return `<div class="db-savebar${o.shown ? ' is-shown' : ''}" data-save-bar="${o.form}">
  <div>
    <a href="${escapeHtml(o.cancel)}">Cancel</a>
    <button class="pu-btn" type="submit" form="${o.form}"${o.noValidate ? ' formnovalidate' : ''}>${o.save}<span data-save-count aria-hidden="true"></span></button>
  </div>
</div>`
}

/**
 * The owner and scheduling selects, rendered only when the host has a team to
 * offer. No client JS: the scheduling column is hidden by a stylesheet rule
 * keyed on the owner select's checked option (`.pu-sched-wrap`), and the
 * SERVER remains the source of truth — with owner "me" the scheduling value
 * is ignored and forced to 'personal' (readEventTypeForm), so a stale or
 * crafted scheduling value cannot make a personal event round-robin.
 */
function ownershipFields(d: EventTypeFormData, teams: Team[], errors: Record<string, string>): string {
  // No teams, no selects — but a crafted POST naming a team the user is not
  // in still needs its refusal VISIBLE, or the 400 renders with no explanation.
  if (teams.length === 0) return fieldError('owner', errors)
  const et = d.eventType
  const teamOptions = teams
    .map(
      (t) =>
        `<option value="${escapeHtml(t.id)}"${et?.ownerTeamId === t.id ? ' selected' : ''}>${escapeHtml(t.name)}</option>`,
    )
    .join('\n      ')
  return `<div class="pu-grid" style="grid-template-columns:repeat(auto-fit,minmax(11rem,1fr));gap:0 1rem">
      <div>
        <label for="owner">Owner</label>
        <select id="owner" name="owner"${describedBy('owner', errors)}${autofocusAttr('owner', errors)}>
      <option value=""${et?.ownerTeamId ? '' : ' selected'}>Me (personal)</option>
      ${teamOptions}
    </select>
        ${fieldError('owner', errors)}
      </div>
      <div class="pu-sched-wrap">
        <label for="schedulingType">Scheduling</label>
        <select id="schedulingType" name="schedulingType"${describedBy('schedulingType', errors)}${autofocusAttr('schedulingType', errors)}>
      <option value="round_robin"${et?.schedulingType === 'collective' ? '' : ' selected'}>Round robin</option>
      <option value="collective"${et?.schedulingType === 'collective' ? ' selected' : ''}>Collective</option>
    </select>
        ${fieldError('schedulingType', errors)}
        <p class="pu-help">Round robin: one host takes each booking. Collective: every host attends.</p>
      </div>
    </div>`
}

/**
 * The hosts of a team-owned event type: who, in what order, required or
 * optional (collective) or weighted (round-robin), and which of THEIR
 * schedules this event type draws from. The route reads the whole block
 * back and replaces the set atomically. The alternate mode's controls stay
 * inert in a template until the host changes the scheduling select.
 *
 * One `.pu-host-row` grid per host rather than a table: a table's columns
 * cannot stack, and on a phone three columns of controls squeeze each to a
 * few characters. The stylesheet collapses the row to one column under
 * 640px; the field names are the contract with `readHostsForm` and stay put.
 *
 * Ordering, select all/none: `formnovalidate` submit buttons the route
 * answers with a re-render of the same form, unsaved — the no-JS round trip
 * the schedule editor's "+ Add range" established. The rendered order IS
 * the stored order on save, so the rows carry no position field.
 *
 * Rendered only with `hostChoices` — an edit of a team-owned event type. A
 * create has no saved team to list yet, so it lands on the edit page.
 */
function hostsFields(d: EventTypeFormData, errors: Record<string, string>): string {
  const choices = d.hostChoices
  const et = d.eventType
  if (!et || !choices || choices.length === 0) return fieldError('hosts', errors)
  const collective = et.schedulingType === 'collective'
  const explicit = choices.some((c) => c.row !== null)
  const views = choices.map(hostView)
  const ticked = views.filter((v) => v.selected)
  const weightTotal = ticked.reduce((sum, v) => sum + v.weight, 0)

  const rows = views
    .map((v, i) => {
      const c = v.choice
      const uid = escapeHtml(c.user.id)
      const name = c.user.name || c.user.slug
      const scheduleOptions = c.schedules
        .map(
          (sch) =>
            `<option value="${escapeHtml(sch.id)}"${v.scheduleId === sch.id ? ' selected' : ''}>${escapeHtml(sch.name)}${sch.isDefault ? ' (default)' : ''}</option>`,
        )
        .join('')
      // The share is of the ticked hosts only: an unticked row takes none,
      // and saying "25%" beside it would promise a booking it never gets.
      const share =
        !collective && v.selected && weightTotal > 0
          ? `<span class="pu-host-share">&asymp; ${Math.round((v.weight / weightTotal) * 100)}%</span>`
          : ''
      const attendance = `<select name="host-${uid}-mode" aria-label="${escapeHtml(name)}: required or optional">
            <option value="required"${v.required ? ' selected' : ''}>Required</option>
            <option value="optional"${v.required ? '' : ' selected'}>Optional</option>
          </select>`
      const weight = `<span class="pu-host-weight"><input name="host-${uid}-weight" type="number" min="1" max="100" aria-label="${escapeHtml(name)}: round-robin weight"
                 value="${escapeHtml(v.weightText)}" placeholder="${c.teamWeight}">${share}</span>`
      // The first row cannot go up nor the last down: a disabled button says
      // so where a no-op round trip would only reload the page.
      const move = `<div class="pu-host-move">
          <button type="submit" name="host-move" value="${uid}:up" formnovalidate class="pu-host-move-btn"
                  aria-label="Move ${escapeHtml(name)} up" title="Move up"${i === 0 ? ' disabled' : ''}>&#9650;</button>
          <button type="submit" name="host-move" value="${uid}:down" formnovalidate class="pu-host-move-btn"
                  aria-label="Move ${escapeHtml(name)} down" title="Move down"${i === views.length - 1 ? ' disabled' : ''}>&#9660;</button>
        </div>`
      return `<div class="pu-host-row">
        <label class="pu-host-name">
          <input type="checkbox" name="host-${uid}" value="on"${v.selected ? ' checked' : ''}>
          ${avatarHtml({ key: c.user.avatarKey, name, size: 28 })}
          <span>${escapeHtml(name)}</span></label>
        <div>
          <span class="ev-host-label" data-mode-heading>${collective ? 'Attendance' : 'Weight'}</span>
          ${collective ? attendance : weight}
          <template data-alternative-mode>${collective ? weight : attendance}</template>
        </div>
        <div><span class="ev-host-label">Availability schedule</span><select name="host-${uid}-schedule" aria-label="${escapeHtml(name)}: schedule for this event type">
            <option value=""${v.scheduleId === null ? ' selected' : ''}>Default</option>${scheduleOptions}
          </select>
          <span class="pu-host-sched-note">${hostScheduleNote(c, v.scheduleId)}</span></div>
        ${move}
      </div>`
    })
    .join('\n')

  // The same sentence the booking page prints, from the same function, over
  // the hosts as they stand on THIS form — stored on a GET, as submitted on
  // a round trip — so the admin reads what a guest will read before saving.
  const previewHosts: ResolvedHost[] = ticked.map((v) => ({
    user: v.choice.user,
    required: v.required,
    scheduleId: v.scheduleId,
    rrWeight: v.weight,
  }))
  // The same function as the booking page, with the same team, so the
  // preview cannot drift from what guests see.
  const sentence = hostsSentence({ eventType: et, hosts: previewHosts, team: d.teams?.find((t) => t.id === et.ownerTeamId) ?? null })
  const preview = `<p class="pu-host-preview">Guests will see: ${
    sentence === '' ? '<em>nobody yet &mdash; tick at least one host</em>' : sentence
  }</p>`

  // Links in a new tab: navigating away mid-form would drop every unsaved
  // edit above. The booking page is the team's, so the address uses the
  // team slug; a slug that failed validation gets no link, since the error
  // above already quotes it and the page would only 404.
  const teamSlug = (d.teams ?? []).find((t) => t.id === et.ownerTeamId)?.slug
  const previewLink =
    teamSlug && /^[a-z0-9-]+$/.test(et.slug)
      ? ` &middot; <a href="/${escapeHtml(teamSlug)}/${escapeHtml(et.slug)}" target="_blank" rel="noopener">Preview booking page (opens in a new tab)</a>`
      : ''

  return `<fieldset class="pu-fs" data-host-list="${escapeHtml(et.ownerTeamId ?? '')}">
      <legend>Hosts</legend>
      <!-- Implicit submission (Enter in any field) activates the FIRST submit
           button in tree order — without this it would be a host's "move up"
           button, reordering instead of saving. Same device as the schedule
           editor's "+ Add range". -->
      <button type="submit" class="pu-sr" tabindex="-1">Save changes</button>
      <p class="pu-help" style="margin:0 0 .5rem">
        <span data-collective${collective ? '' : ' hidden'}>Every required host must be free. Optional hosts join when they can.</span>
        <span data-round-robin${collective ? ' hidden' : ''}>One selected host takes each booking. A higher weight takes a proportionally larger share. Leave it blank to use the team weight.</span>
        ${
          explicit
            ? 'This event type has its own host list; new team members are not added to it automatically.'
            : 'Every team member hosts this event type until you change the list below; new members join it automatically.'
        }
        Guests see the hosts in this order.</p>
      <div class="pu-host-tools">
        <button type="submit" name="host-select" value="all" formnovalidate class="pu-btn pu-btn-ghost">Select all</button>
        <button type="submit" name="host-select" value="none" formnovalidate class="pu-btn pu-btn-ghost">Select none</button>
      </div>
      <div class="pu-host-row pu-host-head" aria-hidden="true">
        <span>Host</span><span data-mode-heading>${collective ? 'Attendance' : 'Weight'}</span><span>Schedule for this event type</span><span>Order</span>
      </div>
      ${rows}
      ${fieldError('hosts', errors)}
      <div data-saved-hosts>${preview}</div>
      <p class="pu-help" data-host-count hidden></p>
      <p class="pu-help"><a href="/dashboard/teams" target="_blank" rel="noopener">Manage member schedules (opens in a new tab)</a>${previewLink}</p>
    </fieldset>`
}

/** One host row's values as the form should show them: the unsaved draft when there is one, else the stored row. */
interface HostView {
  choice: HostChoice
  selected: boolean
  required: boolean
  scheduleId: string | null
  weightText: string
  /** The weight the share is computed from: a valid typed override, else the team weight. */
  weight: number
}

function hostView(choice: HostChoice): HostView {
  const draft = choice.draft
  const weightText = draft ? draft.weightText : choice.row?.rrWeight == null ? '' : String(choice.row.rrWeight)
  const typed = Number(weightText.trim())
  const weight = weightText.trim() !== '' && Number.isInteger(typed) && typed >= 1 && typed <= 100 ? typed : choice.teamWeight
  return {
    choice,
    selected: draft ? draft.selected : choice.selected,
    required: draft ? draft.required : choice.row?.required !== false,
    scheduleId: draft ? draft.scheduleId : (choice.row?.scheduleId ?? null),
    weightText,
    weight,
  }
}

/**
 * What the selected schedule amounts to, beside the select: "Default" on
 * its own says nothing about whose hours those are, and an admin assigning
 * a schedule by name deserves to see what they are assigning. A choice the
 * member's list no longer has (deleted since) falls back to their default,
 * which is what the engine draws from in that case.
 */
function hostScheduleNote(choice: HostChoice, scheduleId: string | null): string {
  const chosen =
    (scheduleId !== null ? choice.schedules.find((s) => s.id === scheduleId) : undefined) ??
    choice.schedules.find((s) => s.isDefault) ??
    choice.schedules[0]
  return chosen ? weeklyHoursSummary(chosen) : ''
}

const SHORT_DAYS: readonly string[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/**
 * "Mon–Fri 09:00–17:00 · Europe/Kyiv" when every working day keeps the same
 * hours — the common case, and the one worth reading at a glance. Days
 * with differing hours fall back to `scheduleSummary`'s count-and-total,
 * which stays honest without listing seven lines beside one select.
 */
function weeklyHoursSummary(s: Schedule): string {
  const active = s.weekly.map((windows, day) => ({ day, windows })).filter((d) => d.windows.length > 0)
  if (active.length === 0) return 'No hours set'
  const hours = (windows: DayWindow[]): string =>
    windows.map((w) => `${minutesToTime(w.startMinute)}\u2013${minutesToTime(w.endMinute)}`).join(', ')
  const first = hours(active[0]!.windows)
  if (!active.every((d) => hours(d.windows) === first)) return scheduleSummary(s)
  const days = active.map((d) => d.day)
  const contiguous = days.every((day, i) => i === 0 || day === days[i - 1]! + 1)
  const label =
    days.length === 1
      ? SHORT_DAYS[days[0]!]!
      : contiguous
        ? `${SHORT_DAYS[days[0]!]}\u2013${SHORT_DAYS[days[days.length - 1]!]}`
        : days.map((day) => SHORT_DAYS[day]).join(', ')
  return `${label} ${first} \u00b7 ${escapeHtml(s.timezone)}`
}

/**
 * Like the scheduling select, this works without client JS. The value
 * is ignored server-side (readEventTypeForm) for a
 * team-owned draft — a team event type has multiple hosts and no single
 * schedule fits all of them (engine.ts). Rendered only when the host has
 * more than their one default schedule to choose from, same "nothing
 * meaningful to choose" precedent as `teams` having none.
 */
function scheduleField(d: EventTypeFormData, errors: Record<string, string>): string {
  const schedules = d.schedules ?? []
  if (schedules.length <= 1) return fieldError('scheduleId', errors)
  const et = d.eventType
  const options = schedules
    .map(
      (s) =>
        `<option value="${escapeHtml(s.id)}"${et?.scheduleId === s.id ? ' selected' : ''}>${escapeHtml(s.name)}${s.isDefault ? ' (default)' : ''}</option>`,
    )
    .join('\n      ')
  return `<div data-personal-schedule><label for="scheduleId">Availability schedule</label>
    <select id="scheduleId" name="scheduleId"${describedBy('scheduleId', errors)}${autofocusAttr('scheduleId', errors)}>
      <option value=""${et?.scheduleId ? '' : ' selected'}>Default</option>
      ${options}
    </select>
    ${fieldError('scheduleId', errors)}
    <p class="pu-help">These are the hours you offer for this event.</p></div>`
}

// ---------------------------------------------------------------------------
// Availability
// ---------------------------------------------------------------------------

const DAY_NAMES: readonly string[] = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
]

/** Enough to cover most hosts without shipping the whole tz database. */
const COMMON_ZONES: readonly string[] = [
  'UTC',
  'Europe/London',
  'Europe/Dublin',
  'Europe/Lisbon',
  'Europe/Madrid',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Warsaw',
  'Europe/Kyiv',
  'Europe/Istanbul',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Sao_Paulo',
]

/** A short, honest readout — not a redesign; the visual widget itself is the weekly-hours editor. */
function scheduleSummary(s: Schedule): string {
  const activeDays = s.weekly.filter((day) => day.length > 0).length
  if (activeDays === 0) return 'No hours set'
  const totalMinutes = s.weekly.reduce(
    (sum, day) => sum + day.reduce((daySum, w) => daySum + (w.endMinute - w.startMinute), 0),
    0,
  )
  const hours = Math.round(totalMinutes / 6) / 10 // one decimal, e.g. "37.5h"
  return `${activeDays} day${activeDays === 1 ? '' : 's'}/week &middot; ~${hours}h total &middot; ${escapeHtml(s.timezone)}`
}

function hourLabel(minute: number): string {
  return `${minute / 60}:00`
}

/**
 * A schedule's week as the editor draws it: a row per day from Monday, the
 * hours across. The chart is a mouse shortcut to the editor, hidden from
 * assistive tech: the caption above it says the same in words, and the
 * card's Edit button is the keyboard path.
 */
function weekGlance(s: Schedule, href: string): string {
  const axis = weekAxis(s.weekly, EDITOR_HOURS)
  const ticks = hourTicks(axis, 9).map((m) => ({ at: axisPercent(axis, m), label: hourLabel(m) }))
  const lines = ticks.map((t) => `<i style="left:${t.at}%"></i>`).join('')
  const days = MONDAY_FIRST.map((day) => {
    const windows = s.weekly[day]!
    const bars = windows
      .map((w) => {
        const { offset, size } = windowSpan(axis, w)
        return `<span class="sc-bar" style="left:${offset}%;width:${size}%"><b>${minutesToTime(w.startMinute)}–${minutesToTime(w.endMinute)}</b></span>`
      })
      .join('')
    const name = DAY_NAMES[day]!
    // The rest of the name drops on phones, leaving Mon, Tue…
    return `<li${windows.length === 0 ? ' class="is-off"' : ''}><span class="sc-day">${name.slice(0, 3)}<span>${name.slice(3)}</span></span><div class="sc-track">${lines}${bars}</div></li>`
  }).join('')
  return `<a class="sc-glance" href="${href}" tabindex="-1" aria-hidden="true">
    <div class="sc-hours"><div>${ticks.map((t) => `<span style="left:${t.at}%">${t.label}</span>`).join('')}</div></div>
    <ol>${days}</ol>
  </a>`
}

/**
 * Whose schedules a page is about. Absent = the signed-in user's own. Set
 * when a team admin is on a member's availability page (core/domain/teams.ts):
 * every link and form action then hangs off `basePath` instead of
 * /dashboard/availability, and the page says whose hours these are.
 */
export interface ScheduleScope {
  subject: User
  basePath: string
  team: Team
}

/** One team event type the signed-in user hosts, and which of their schedules it draws from. */
export interface TeamEventChoice {
  eventType: EventType
  teamName: string
  /** The host's current per-event schedule; null = their default. */
  scheduleId: string | null
}

export interface SchedulesPageData extends DashboardChrome {
  schedules: Schedule[]
  scope?: ScheduleScope
  /** Personal page only: the "Team events" section. Absent or empty = not rendered. */
  teamEvents?: TeamEventChoice[]
  /**
   * Display names for `Schedule.createdBy` ids that are NOT the subject —
   * the "set up by …" badge. An id missing here (creator since deleted)
   * renders as "a team admin".
   */
  creatorNames?: Record<string, string>
  errors?: Record<string, string>
  notice?: string
}

/**
 * "set up by Alice" — for a schedule someone other than its owner created.
 * Empty for the owner's own rows. Neutral, not the green success badge:
 * provenance is information, and green next to "Default" reads as a state.
 */
function setUpByBadge(s: Schedule, subjectId: string, creatorNames: Record<string, string> | undefined): string {
  if (!s.createdBy || s.createdBy === subjectId) return ''
  const name = creatorNames?.[s.createdBy]
  return `<span class="pu-badge pu-badge-neutral" title="A team admin created this schedule on your behalf">set up by ${escapeHtml(name ?? 'a team admin')}</span>`
}

/**
 * The one line every on-behalf page carries, list and editor alike, so an
 * admin who has three members' tabs open can tell them apart at a glance.
 * Neutral colours on purpose: nothing is wrong, and the danger palette
 * would make routine admin work look like an incident.
 */
function contextStrip(scope: ScheduleScope): string {
  return `<p class="pu-context-strip">Managing <b>${escapeHtml(scope.subject.name || scope.subject.slug)}</b> · ${escapeHtml(scope.team.name)} · you are a team admin</p>`
}

export function schedulesPage(d: SchedulesPageData): string {
  const errors = d.errors ?? {}
  const base = d.scope?.basePath ?? '/dashboard/availability'
  const subject = d.scope?.subject ?? d.user
  const whose = d.scope ? `${escapeHtml(subject.name || subject.slug)}'s` : 'your'
  const cards = d.schedules
    .map((s) => {
      const id = encodeURIComponent(s.id)
      // A schedule that's the default, or the host's only one, has nothing
      // a Delete button could do but fail — hiding it here matches the
      // "only member" precedent on the Teams page rather than offering a
      // control that can only 400. Deleting on a member's behalf is not
      // offered at all: an admin sets availability up, the member decides
      // what of theirs goes away.
      const canDelete = !d.scope && !s.isDefault && d.schedules.length > 1
      const track = '<span class="pu-switch-track" aria-hidden="true"><span class="pu-switch-thumb"></span></span>'
      // The default can only be handed on, never switched off: there is always one.
      const defaultSwitch = s.isDefault
        ? `<label class="pu-switch sc-default" title="${d.schedules.length === 1 ? 'Your only schedule is the default' : 'Switch on another schedule to make it the default'}">
      <input class="pu-switch-input" type="checkbox" checked disabled>${track}Default</label>`
        : `<form method="post" action="${base}/${id}/set-default">
      ${csrfField(d.csrf)}
      <label class="pu-switch sc-default"><input class="pu-switch-input" type="checkbox" onchange="this.form.submit()">${track}Make default</label>
      <noscript><button class="pu-btn pu-btn-ghost" type="submit">Set as default</button></noscript>
    </form>`
      return `<article class="pu-card sc-card">
  <div class="sc-card-head">
    <div class="pu-card-title">
      <h2>${escapeHtml(s.name)}</h2>${setUpByBadge(s, subject.id, d.creatorNames)}
      <p class="sc-caption">${appIcon('availability', 15)}${weeklyHoursSummary(s)}</p>
    </div>
    <div class="sc-card-actions">
      ${defaultSwitch}
      <a href="${base}/${id}" class="pu-btn pu-btn-ghost">${appIcon('edit', 15)}Edit</a>
      <form method="post" action="${base}/${id}/duplicate">
        ${csrfField(d.csrf)}
        <button class="pu-btn pu-btn-ghost" type="submit">${appIcon('copy', 15)}Duplicate</button>
      </form>
      ${
        canDelete
          ? `<form method="post" action="${base}/${id}/delete">
        ${csrfField(d.csrf)}
        <button class="pu-btn pu-btn-ghost" type="submit">${appIcon('trash', 15)}Delete</button>
      </form>`
          : ''
      }
    </div>
  </div>
  ${weekGlance(s, `${base}/${id}`)}
  ${fieldError(`schedule-${s.id}`, errors)}
</article>`
    })
    .join('\n')

  const heading = d.scope
    ? `<p><a href="/dashboard/teams" class="pu-muted">&larr; Teams</a></p>
  <h1>${escapeHtml(subject.name || subject.slug)}&rsquo;s availability</h1>
  ${contextStrip(d.scope)}
  <p class="pu-muted">${escapeHtml(subject.name || subject.slug)} sees every schedule here on their own Availability page,
    marked with who set it up, and can change it at any time.</p>`
    : `<h1>Availability</h1>`

  // The follow-the-default option says WHICH schedule that is right now, so
  // a host with three schedules does not have to scroll up to check. The
  // named options carry no "(default)" suffix: picking the default by name
  // pins it, which is a different choice from following whatever is default.
  const defaultName = d.schedules.find((s) => s.isDefault)?.name
  const teamEvents =
    !d.scope && d.teamEvents && d.teamEvents.length > 0
      ? `<section class="pu-card" aria-label="Team events" style="margin-top:1.5rem">
    <h2>Team events</h2>
    <p class="pu-muted" style="font-size:.8125rem;margin:.25rem 0 .75rem">
      Team event types you host, and which of your schedules each one draws from. A team admin may have
      set these up; you can change them at any time.</p>
    <div style="display:grid;gap:.75rem">
      ${d.teamEvents
        .map((te) => {
          const id = escapeHtml(te.eventType.id)
          const options = d.schedules
            .map(
              (sch) =>
                `<option value="${escapeHtml(sch.id)}"${te.scheduleId === sch.id ? ' selected' : ''}>${escapeHtml(sch.name)}</option>`,
            )
            .join('')
          return `<form method="post" action="/dashboard/availability/team-events/${encodeURIComponent(te.eventType.id)}"
            style="display:flex;gap:.75rem;align-items:center;flex-wrap:wrap;margin:0">
        ${csrfField(d.csrf)}
        <label for="team-event-${id}" style="margin:0;flex:1 1 12rem">${escapeHtml(te.eventType.title)}
          <span class="pu-muted" style="font-size:.8125rem"> · ${escapeHtml(te.teamName)} · ${te.eventType.schedulingType === 'collective' ? 'collective' : 'round robin'}</span></label>
        <select id="team-event-${id}" name="scheduleId">
          <option value=""${te.scheduleId ? '' : ' selected'}>Default${defaultName ? ` (${escapeHtml(defaultName)})` : ''}</option>${options}
        </select>
        <button class="pu-btn pu-btn-ghost" type="submit" style="padding:.3rem .6rem;font-size:.8125rem">Save</button>
        ${fieldError(`team-event-${te.eventType.id}`, errors)}
      </form>`
        })
        .join('\n')}
    </div>
  </section>`
      : ''

  return (
    shellTop(d, d.scope ? `${subject.name || subject.slug} · Availability` : 'Availability', d.scope ? 'teams' : 'availability') +
    '<link rel="stylesheet" href="/daybound/schedule.css"><link rel="stylesheet" href="/daybound/save-bar.css">' +
    (d.notice ? snack(d.notice) : '') +
    `<section aria-label="Availability schedules">
  <div class="sc-page-head">
    <div>${heading}</div>
    <form method="post" action="${base}/new" title="Starts as a copy of ${whose} default schedule's hours">
      ${csrfField(d.csrf)}
      <button class="pu-btn db-add" type="submit">${appIcon('plus')}<span>New schedule</span></button>
    </form>
  </div>
  ${d.scope ? '' : utcDefaultCallout(d.schedules, base)}
  <div class="sc-cards">${cards}</div>
  ${teamEvents}
</section>` +
    shellBottom(d.brandName)
  )
}

/**
 * A default schedule still in UTC is almost never a choice — it is the
 * backfill's fallback when nothing told it where the host is — and a host
 * who reads "09:00–17:00" on this page has no way to see that those numbers
 * mean something else where they live. Rendered only on the host's own
 * page: a team admin managing a member's hours cannot know the member's
 * zone either.
 */
function utcDefaultCallout(schedules: Schedule[], basePath: string): string {
  const fallback = schedules.find((s) => s.isDefault && s.timezone === 'UTC')
  if (!fallback) return ''
  return `<div class="pu-callout pu-callout-warn" role="note" style="margin:0 0 1rem">
    <p style="margin:0">Your hours are read in UTC. Set your timezone so 09:00 means 09:00 where you are
      &mdash; edit <a href="${basePath}/${encodeURIComponent(fallback.id)}">${escapeHtml(fallback.name)}</a>.</p>
  </div>`
}

export interface ScheduleFormData extends DashboardChrome {
  schedule: Schedule
  /** See `SchedulesPageData.scope`. */
  scope?: ScheduleScope
  /** Echo of a failed rename, same reasoning as settingsPage's slugValue. */
  nameValue?: string
  errors?: Record<string, string>
  notice?: string
  /**
   * Raw day-editor state from a round trip — a rejected save, or a no-JS
   * "+ Add range" submit — overrides deriving rows from `schedule.weekly`
   * when present, so the host's in-progress typing (including a freshly
   * added, still-empty range) survives the re-render instead of reverting
   * to whatever was last actually saved.
   */
  weeklyDraft?: WeeklyDayDraft[]
  /**
   * Same reasoning as `weeklyDraft`, for the free-text overrides box: on a
   * "+ Add range" round trip the typed text hasn't been validated yet (that
   * only happens on an actual save), so it's echoed as raw text rather than
   * parsed-then-reformatted — a half-finished line would otherwise silently
   * revert to whatever was last saved, with no error to explain why.
   */
  overridesText?: string
  /** A round trip's Default switch, turned on but not saved yet. */
  makeDefault?: boolean
}

export function scheduleForm(d: ScheduleFormData): string {
  const errors = d.errors ?? {}
  const id = encodeURIComponent(d.schedule.id)
  const base = d.scope?.basePath ?? '/dashboard/availability'
  const subjectName = d.scope ? d.scope.subject.name || d.scope.subject.slug : ''
  const banner = d.scope ? contextStrip(d.scope) : ''
  const draft = d.weeklyDraft ?? weeklyDraftFromSchedule(d.schedule.weekly)
  const axis = weekAxis(parseWeeklyDraft(draft).weekly, EDITOR_HOURS)
  const ticks = hourTicks(axis, 9).map((m) => ({ at: axisPercent(axis, m), label: hourLabel(m) }))
  const gridLines = ticks.map((t) => `<i style="left:${t.at}%"></i>`).join('')
  const rows = MONDAY_FIRST.map((index) => dayRow(index, DAY_NAMES[index]!, draft[index]!, errors, gridLines)).join('\n    ')

  const zones = [...new Set([d.schedule.timezone, ...COMMON_ZONES])]
  // As on the list, the default can only be handed on; here the switch saves with the rest.
  const defaultSwitch = `<label class="pu-switch sc-default"${d.schedule.isDefault ? ' title="Switch on another schedule to make it the default"' : ''}>
      <input class="pu-switch-input" type="checkbox"${d.schedule.isDefault ? ' checked disabled' : ` name="default"${d.makeDefault ? ' checked' : ''}`}>
      <span class="pu-switch-track" aria-hidden="true"><span class="pu-switch-thumb"></span></span>${d.schedule.isDefault ? 'Default' : 'Make default'}</label>`

  return (
    shellTop(d, `${d.schedule.name} · Availability`, d.scope ? 'teams' : 'availability', { detail: true }) +
    `<link rel="stylesheet" href="/daybound/schedule.css">
<link rel="stylesheet" href="/daybound/save-bar.css">
<script type="module" src="/daybound/schedule.js"></script>` +
    (d.notice ? snack(d.notice) : '') +
    `<section class="sc-editor" aria-label="Edit schedule">
  <a class="sc-back" href="${base}">${appIcon('next', 15)} ${d.scope ? `${escapeHtml(subjectName)}&rsquo;s schedules` : 'All schedules'}</a>
  <form method="post" action="${base}/${id}" id="schedule-editor">
    ${csrfField(d.csrf)}
    <!-- Implicit submission (pressing Enter in any field) activates the FIRST
         submit button in tree order — without this, that would be Monday's
         "+ Add range" button, silently appending an empty row instead of
         saving. formnovalidate matches the real Save button below: every
         field is validated server-side with fieldError output regardless. -->
    <button type="submit" class="pu-sr" tabindex="-1" formnovalidate>Save schedule</button>

    <div class="sc-editor-head">
      <h1>${escapeHtml(d.schedule.name)}</h1>
      ${defaultSwitch}
    </div>
    ${banner}

    <div class="sc-fields">
      <div>
        <label for="schedule-name">Name</label>
        <input id="schedule-name" name="name" required aria-required="true" maxlength="120"
               value="${escapeHtml(d.nameValue ?? d.schedule.name)}"${describedBy('schedule-name', errors)}>
        ${fieldError('schedule-name', errors)}
      </div>
      <div>
        <label for="timezone">Timezone</label>
        <input id="timezone" name="timezone" list="pu-zones" required aria-required="true" class="pu-tz-input"
               placeholder="Start typing a city, e.g. Europe/Kyiv" autocomplete="off"
               value="${escapeHtml(d.schedule.timezone)}"${describedBy('timezone', errors)}>
        ${fieldError('timezone', errors)}
      </div>
    </div>
    <datalist id="pu-zones">
      ${zones.map((z) => `<option value="${escapeHtml(z)}"></option>`).join('\n      ')}
    </datalist>

    <div class="pu-week-editor sc-week" data-axis="${axis.startMinute} ${axis.endMinute}" data-max="${MAX_RANGES_PER_DAY}">
      <div class="sc-head"><h2 class="sc-title">Weekly hours</h2></div>
      <div class="sc-hours" aria-hidden="true"><div>${ticks.map((t) => `<span style="left:${t.at}%">${t.label}</span>`).join('')}</div></div>
      ${rows}
    </div>

    <label for="overrides" class="sc-overrides">Date overrides</label>
    <textarea id="overrides" name="overrides" class="pu-overrides" rows="5"
              placeholder="2026-12-24&#10;2026-12-31 10:00-14:00"${describedBy('overrides', errors)}>${escapeHtml(d.overridesText ?? formatOverrides(d.schedule.overrides))}</textarea>
    ${fieldError('overrides', errors)}
  </form>
</section>
${saveBar({
  form: 'schedule-editor',
  cancel: `${base}/${id}`,
  save: 'Save schedule',
  // A round trip (+ Add range, Remove, a refused save) holds what is not saved yet.
  shown: d.weeklyDraft !== undefined,
  // A day switched off after its (hidden, still-invalid) time inputs were
  // partially typed would otherwise block submission entirely — the browser
  // can't report on a display:none control it can't focus. Server-side
  // validation already covers every field.
  noValidate: true,
})}` +
    shellBottom(d.brandName)
  )
}

/** One day's editor state — the switch position and whatever's typed in its range rows, as raw strings. */
export interface DayRangeDraft {
  start: string
  end: string
}
export interface WeeklyDayDraft {
  enabled: boolean
  ranges: DayRangeDraft[]
}

/**
 * A day may hold this many ranges at once (a lunch-break split is 2; this is
 * headroom, not an expected count) — bounds how large "+ Add range" can grow
 * a single day and how many `day-N-start-I`/`day-N-end-I` pairs the route
 * handler will ever read back, regardless of what a crafted POST claims.
 *
 * Must match `rest.ts`'s `dayWindowSchema` array cap (`.max(12)`): a schedule
 * saved with 12 windows on one day via the REST API or MCP is still this
 * user's default schedule, and a lower cap here would silently drop windows
 * 9-12 the moment the host next saves this form from the dashboard.
 */
export const MAX_RANGES_PER_DAY = 12

function weeklyDraftFromSchedule(weekly: WeeklySchedule): WeeklyDayDraft[] {
  return weekly.map((windows) => ({
    enabled: windows.length > 0,
    ranges: windows.map((w) => ({ start: minutesToTimeInput(w.startMinute), end: minutesToTimeInput(w.endMinute) })),
  })) as WeeklyDayDraft[]
}

/**
 * Same mapping as `minutesToTime`, except the end-of-day case: a native
 * `<input type="time">` cannot hold "24:00" (its own valid range tops out at
 * 23:59), so an end minute of 1440 renders as "23:59" here — and
 * `parseWeeklyDraft` below maps that string back to 1440 on the way in, so a
 * window that runs to midnight (settable via the REST API/MCP, which use raw
 * minutes and have no such ceiling) round-trips through the editor exactly,
 * not truncated by a minute.
 *
 * Accepted tradeoff, not an oversight: a host who types exactly "23:59"
 * meaning THAT minute, not midnight, gets 1440 anyway — indistinguishable in
 * the widget's own value space from a schedule that already ended at
 * midnight. Rejected as unfixable within a native time input (which refuses
 * "24:00" outright) and not worth a bespoke midnight checkbox for a value no
 * host has a real reason to pick over a round number or midnight itself.
 */
function minutesToTimeInput(minutes: number): string {
  return minutes >= 24 * 60 ? '23:59' : minutesToTime(minutes)
}

/**
 * One day's switch + its range rows. Always renders at least one range row,
 * even for a day with zero saved windows, so there is always something for
 * "+ Add range" to build from and something for a newly-enabled day to fill
 * in — an enabled day with a genuinely empty row is simply not yet finished,
 * the same state a fresh "day off" toggled on would start from.
 *
 * "Remove" appears only once a day has two or more rows: with one, the
 * switch already is the way to take a day off, and a Remove that leaves an
 * empty row behind would be a slower spelling of "clear both times". Both
 * buttons are `formnovalidate` submits the route answers with a re-render,
 * never a save — see `saveSchedule` in dashboard-routes.ts.
 *
 * The switch and the ranges are siblings inside `.pu-day-row`, not nested —
 * `:has()` in styles.ts is what shows/hides the ranges off the checkbox's
 * `:checked` state, and that needs no JavaScript at all to work.
 *
 * `.sc-track` stays empty and hidden until schedule.js draws the ranges on it
 * as draggable bars; the time inputs remain what the form posts.
 */
function dayRow(index: number, name: string, day: WeeklyDayDraft, errors: Record<string, string>, gridLines: string): string {
  const fid = `day-${index}`
  const ranges = day.ranges.length > 0 ? day.ranges : [{ start: '', end: '' }]
  const canAddMore = day.ranges.length < MAX_RANGES_PER_DAY
  const removable = ranges.length > 1
  const rangeRows = ranges
    .map(
      (r, i) => `<div class="pu-range-row">
        <input type="time" name="${fid}-start-${i}" value="${escapeHtml(r.start)}" aria-label="${escapeHtml(name)} range ${i + 1} start">
        <span aria-hidden="true">&ndash;</span>
        <input type="time" name="${fid}-end-${i}" value="${escapeHtml(r.end)}" aria-label="${escapeHtml(name)} range ${i + 1} end">${
          removable
            ? `
        <button class="pu-btn pu-btn-ghost pu-remove-range" type="submit" name="remove-range" value="${index}-${i}" formnovalidate
                aria-label="Remove ${escapeHtml(name)} range ${i + 1}">Remove</button>`
            : ''
        }
      </div>`,
    )
    .join('\n      ')

  return `<div class="pu-day-row" data-day="${index}">
    <label class="pu-switch">
      <input type="checkbox" name="${fid}-enabled" class="pu-switch-input"${day.enabled ? ' checked' : ''}>
      <span class="pu-switch-track" aria-hidden="true"><span class="pu-switch-thumb"></span></span>
      <span class="pu-day-name">${escapeHtml(name)}</span>
    </label>
    <div class="sc-track" aria-hidden="true">${gridLines}</div>
    <div class="pu-day-ranges">
      ${rangeRows}
      ${
        canAddMore
          ? `<button class="pu-btn pu-btn-ghost pu-add-range" type="submit" name="add-range" value="${index}" formnovalidate>+ Add range</button>`
          : ''
      }
      ${fieldError(fid, errors)}
    </div>
  </div>`
}

/**
 * `readWeeklyDraftFromForm`'s output, resolved into real minutes — the write
 * side of the pair above, same "rendered and parsed side by side" reasoning
 * as `formatWindows`/`parseWindows`.
 *
 * A range row where BOTH times are blank is a still-empty "+ Add range" row,
 * not an error — skipped silently. Exactly one of the two blank, or either
 * one unparseable, or the end not after the start, IS an error: rejected
 * rather than repaired, same reasoning as `parseWindows`'s own doc comment —
 * silently dropping a range a host thinks they set would make them believe
 * they are bookable when they are not. A disabled day ignores whatever its
 * rows hold, same as the old format's blank-line-means-day-off.
 */
export function parseWeeklyDraft(draft: WeeklyDayDraft[]): { weekly: WeeklySchedule; errors: Record<string, string> } {
  const weekly = emptyWeekSchedule()
  const errors: Record<string, string> = {}
  for (let day = 0; day < 7; day++) {
    const { enabled, ranges } = draft[day]!
    if (!enabled) continue

    const windows: DayWindow[] = []
    for (const r of ranges) {
      const start = r.start.trim()
      const end = r.end.trim()
      if (start === '' && end === '') continue // an unused row, not a day off

      const startMinute = timeToMinutes(start)
      // "23:59" is the editor's stand-in for "24:00" (see `minutesToTimeInput`).
      const endMinute = end === '23:59' ? 24 * 60 : timeToMinutes(end)
      if (startMinute === null || endMinute === null || endMinute <= startMinute) {
        errors[`day-${day}`] = 'Each range needs a start before its end'
        continue
      }
      // Snap INWARD to the 5-minute bucket grid, same as `parseWindows` —
      // never widens availability beyond what the host set.
      const snappedStart = Math.ceil(startMinute / 5) * 5
      const snappedEnd = Math.floor(endMinute / 5) * 5
      if (snappedEnd <= snappedStart) {
        errors[`day-${day}`] = 'Each range needs a start before its end'
        continue
      }
      windows.push({ startMinute: snappedStart, endMinute: snappedEnd })
    }
    if (!errors[`day-${day}`]) weekly[day] = windows.sort((a, b) => a.startMinute - b.startMinute)
  }
  return { weekly, errors }
}

function emptyWeekSchedule(): WeeklySchedule {
  return [[], [], [], [], [], [], []]
}

// ---------------------------------------------------------------------------
// Teams
// ---------------------------------------------------------------------------

export interface TeamMemberView {
  member: TeamMember
  /** Null when the user row is gone; the id is then the only label left. */
  user: User | null
}

export interface TeamView {
  team: Team
  members: TeamMemberView[]
  /** Whether the signed-in user manages this team (core/domain/teams.ts): a team admin, or the instance admin. */
  canManage: boolean
  /** True on the instance admin's view of a team they are not on — the card says so, since "why do I see this" is a fair question. */
  viaInstanceAdmin?: boolean
  /** The team's Slack / Telegram channels; filled for managers only. */
  channels?: NotificationChannel[]
  /** The team's invitations, expired ones included; filled for managers only. */
  invites?: TeamInviteView[]
}

export interface TeamInviteView {
  invite: TeamInvite
  /** Past its expiry: listed so the admin can send it again or remove it, but the link no longer works. */
  expired: boolean
}

/** An unexpired invitation addressed to the signed-in user, with what they need to decide. */
export interface InvitationForYou {
  invite: TeamInvite
  teamName: string
  inviterName: string
}

export interface TeamsPageData extends DashboardChrome {
  /** Teams the signed-in user belongs to, with their full member lists. */
  teams: TeamView[]
  /** Invitations waiting for the signed-in user to accept or decline. */
  invitations?: InvitationForYou[]
  /** Echo of a failed create, same reasoning as settingsPage's slugValue. */
  nameValue?: string
  slugValue?: string
  /** Echo of a failed invite submit, scoped to one team's form. */
  addValues?: { teamId: string; email: string; weight: string }
  /** Echo of a failed rename / re-slug submit, scoped to one team's settings form. */
  editValues?: { teamId: string; name: string; slug: string; showName: boolean }
  channelDraft?: { teamId: string; kind?: string; webhookUrl?: string; chatId?: string; events?: string[] }
  /** The team whose look was just changed or refused — its settings open on render. */
  lookTeamId?: string
  errors?: Record<string, string>
  notice?: string
}

export function teamsPage(d: TeamsPageData): string {
  const errors = d.errors ?? {}
  const cards =
    d.teams.length === 0
      ? `<p class="pu-muted">No teams yet. Create one below, then pick it as the owner of an event type.</p>`
      : d.teams.map((view) => teamCard(d, view)).join('\n')

  return (
    shellTop(d, 'Teams', 'teams') +
    (d.notice ? notice(d.notice) : '') +
    // The look picker's styles and script, once for every team's panel.
    (d.teams.some((view) => view.canManage) ? lookPickerAssets() : '') +
    invitationsForYou(d) +
    `<section aria-label="Teams">
  <h1>Teams</h1>
  <p class="pu-muted">A team owns round-robin and collective event types, booked at
    /&lt;team-slug&gt;/&lt;event&gt;. Team admins manage members and the team's event types, and can
    set up each member's availability on their behalf. Deleting a team is not supported here yet.</p>
  <div style="display:grid;gap:1rem;grid-template-columns:minmax(0,1fr)">${cards}</div>
  <form class="pu-card" method="post" action="/dashboard/teams" style="margin-top:1.5rem">
    ${csrfField(d.csrf)}
    <h2>Create a team</h2>
    <label for="team-name">Name</label>
    <input id="team-name" name="name" required aria-required="true" maxlength="120" placeholder=" "
           value="${escapeHtml(d.nameValue ?? '')}"${describedBy('team-name', errors)}>
    ${fieldError('team-name', errors)}
    <label for="team-slug">URL slug</label>
    <input id="team-slug" name="slug" required aria-required="true" maxlength="40" pattern="[a-z0-9\-]+" placeholder=" "
           value="${escapeHtml(d.slugValue ?? '')}"${describedBy('team-slug', errors)}>
    ${fieldError('team-slug', errors)}
    <p class="pu-muted" style="font-size:.8125rem;margin:.25rem 0 0">
      Lowercase letters, numbers and hyphens, 2&ndash;40 characters. It becomes the first part of the
      team's booking links: /&lt;slug&gt;/&lt;event&gt;. You join as its first member and admin.</p>
    <div style="margin-top:1.25rem"><button class="pu-btn" type="submit">Create team</button></div>
  </form>
</section>` +
    shellBottom(d.brandName)
  )
}

/**
 * Invitations addressed to the signed-in user. Accept and Decline post the
 * invitation's id; the server checks it is addressed to this account, so
 * the id carries no authority of its own.
 */
function invitationsForYou(d: TeamsPageData): string {
  const list = d.invitations ?? []
  if (list.length === 0) return ''
  const small = 'padding:.3rem .6rem;font-size:.8125rem'
  const items = list
    .map(
      (i) => `<li style="display:flex;gap:.75rem;align-items:center;flex-wrap:wrap;padding:.5rem 0;border-top:1px solid var(--pu-line)">
      <span><strong>${escapeHtml(i.teamName)}</strong> <span class="pu-muted">&mdash; invited by ${escapeHtml(i.inviterName)}
        as ${i.invite.role === 'member' ? 'a member' : 'an admin'}, until ${escapeHtml(formatInZone(i.invite.expiresAt, d.user.tz, { dateStyle: 'medium' }))}</span></span>
      <span style="display:flex;gap:.5rem;margin-left:auto">
        <form method="post" action="/dashboard/invite/accept" style="margin:0">
          ${csrfField(d.csrf)}
          <input type="hidden" name="invite" value="${escapeHtml(i.invite.id)}">
          <button class="pu-btn" type="submit" style="${small}">Accept</button>
        </form>
        <form method="post" action="/dashboard/invite/decline" style="margin:0">
          ${csrfField(d.csrf)}
          <input type="hidden" name="invite" value="${escapeHtml(i.invite.id)}">
          <button class="pu-btn pu-btn-ghost" type="submit" style="${small}">Decline</button>
        </form>
      </span>
    </li>`,
    )
    .join('\n')
  return `<section class="pu-card" aria-label="Invitations for you" style="margin-bottom:1.5rem">
  <h2>Invitations for you</h2>
  <p class="pu-muted" style="margin:0 0 .25rem">You join a team only if you accept.</p>
  <ul style="list-style:none;margin:0;padding:0">${items}</ul>
</section>`
}

/** A managing admin's view of the team's invitations: who, until when, and Send again / Revoke. */
function teamInvitesTable(d: TeamsPageData, view: TeamView): string {
  const invites = view.invites ?? []
  if (!view.canManage || invites.length === 0) return ''
  const teamId = encodeURIComponent(view.team.id)
  const small = 'padding:.3rem .6rem;font-size:.8125rem'
  const rows = invites
    .map(({ invite, expired }) => {
      const when = escapeHtml(formatInZone(invite.expiresAt, d.user.tz, { dateStyle: 'medium' }))
      return `<tr>
        <td>${escapeHtml(invite.email)}</td>
        <td>${invite.role === 'member' ? '<span class="pu-muted">Member</span>' : '<span class="pu-badge">Admin</span>'}</td>
        <td>${invite.rrWeight}</td>
        <td>${expired ? `<span class="pu-muted">Expired ${when}</span>` : `Waiting &mdash; until ${when}`}</td>
        <td><div style="display:flex;gap:.5rem;flex-wrap:wrap;align-items:center">
          <form method="post" style="margin:0" action="/dashboard/teams/${teamId}/members">
            ${csrfField(d.csrf)}
            <input type="hidden" name="email" value="${escapeHtml(invite.email)}">
            <input type="hidden" name="weight" value="${invite.rrWeight}">
            <button class="pu-btn pu-btn-ghost" type="submit" style="${small}">Send again</button>
          </form>
          <form method="post" style="margin:0" action="/dashboard/teams/${teamId}/invites/${encodeURIComponent(invite.id)}/revoke">
            ${csrfField(d.csrf)}
            <button class="pu-btn pu-btn-ghost" type="submit" style="${small}">Revoke</button>
          </form>
        </div></td>
      </tr>`
    })
    .join('\n')
  return `<h3 style="margin:1.25rem 0 .35rem;font-size:1rem">Invitations</h3>
  <div class="pu-docs-table-wrap"><table class="pu-dash-table pu-invites" style="width:100%;min-width:34rem">
    <thead><tr><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Weight</th><th scope="col">Status</th><th scope="col"></th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>
  <p class="pu-muted" style="font-size:.8125rem;margin:.5rem 0 0">Send again emails a new link; the earlier one stops working.</p>`
}

function teamCard(d: TeamsPageData, view: TeamView): string {
  const team = view.team
  const teamId = encodeURIComponent(team.id)
  const errors = d.errors ?? {}
  const add = d.addValues?.teamId === team.id ? d.addValues : { teamId: team.id, email: '', weight: '1' }
  const adminCount = view.members.filter((m) => isManagingRole(m.member.role)).length
  const small = 'padding:.3rem .6rem;font-size:.8125rem'
  // Leave: for anyone ON the team, whatever their role. Not offered where
  // it can only fail — the only member, the last admin — same rule as the
  // Remove button. A required-host refusal is not knowable from this data;
  // the server answers that one with its reason.
  const mine = view.members.find((m) => m.member.userId === d.user.id)
  const leaveForm =
    mine && view.members.length > 1 && !(isManagingRole(mine.member.role) && adminCount <= 1)
      ? `<form method="post" action="/dashboard/teams/${teamId}/leave" style="margin:.75rem 0 0">
    ${csrfField(d.csrf)}
    <button class="pu-btn pu-btn-ghost" type="submit" style="${small}">Leave team</button>
  </form>`
      : ''

  const rows = view.members
    .map((m) => {
      const you = m.member.userId === d.user.id ? ' <span class="pu-muted">(you)</span>' : ''
      const label = `${escapeHtml(m.user ? m.user.name || m.user.slug : m.member.userId)}${you}`
      const email = m.user?.email ?? ''
      const uid = encodeURIComponent(m.member.userId)
      const isAdmin = isManagingRole(m.member.role)
      const role = isAdmin ? '<span class="pu-badge">Admin</span>' : '<span class="pu-muted">Member</span>'
      if (!view.canManage) {
        return `<tr>
        <td>${label}${email ? `<br><span class="pu-muted" style="font-size:.8125rem">${escapeHtml(email)}</span>` : ''}</td>
        <td>${role}</td>
        <td>${m.member.rrWeight}</td>
        <td></td>
      </tr>`
      }
      // Buttons that can only fail are not offered: the only member gets no
      // Remove, the only admin gets neither Remove nor "Make member". The
      // server refuses both anyway (removeMemberGuarded, setRole), so this
      // is about not lying, same as the admin page's last-admin row. The
      // footnote under the table says why, once, instead of a label in
      // every affected row.
      const onlyMember = view.members.length <= 1
      const onlyAdmin = isAdmin && adminCount <= 1
      const roleAction = onlyAdmin
        ? ''
        : `<form method="post" style="margin:0" action="/dashboard/teams/${teamId}/members/${uid}/role">
            ${csrfField(d.csrf)}
            <input type="hidden" name="role" value="${isAdmin ? 'member' : 'admin'}">
            <button class="pu-btn pu-btn-ghost" type="submit" style="${small}">${isAdmin ? 'Make member' : 'Make admin'}</button>
          </form>`
      const removeAction =
        onlyMember || onlyAdmin
          ? ''
          : `<form method="post" style="margin:0"
            action="/dashboard/teams/${teamId}/members/${uid}/remove">
            ${csrfField(d.csrf)}
            <button class="pu-btn pu-btn-ghost" type="submit" style="${small}">Remove</button>
          </form>`
      return `<tr>
        <td>${label}${email ? `<br><span class="pu-muted" style="font-size:.8125rem">${escapeHtml(email)}</span>` : ''}</td>
        <td>${role}</td>
        <td>${m.member.rrWeight}</td>
        <td><div style="display:flex;gap:.5rem;flex-wrap:wrap;align-items:center">
          <a class="pu-btn pu-btn-ghost" style="${small}" href="/dashboard/teams/${teamId}/members/${uid}/availability">Set availability</a>
          ${roleAction}
          ${removeAction}
        </div></td>
      </tr>`
    })
    .join('\n')

  const addForm = view.canManage
    ? `<form method="post" action="/dashboard/teams/${teamId}/members" style="margin-top:1rem">
    ${csrfField(d.csrf)}
    <div class="pu-grid" style="grid-template-columns:repeat(auto-fit,minmax(11rem,1fr));gap:0 1rem">
      <div>
        <label for="email-${escapeHtml(team.id)}">Invite by email</label>
        <input id="email-${escapeHtml(team.id)}" name="email" type="email" required aria-required="true" placeholder=" "
               inputmode="email" value="${escapeHtml(add.email)}"${describedBy(`email-${team.id}`, errors)}>
        ${fieldError(`email-${team.id}`, errors)}
      </div>
      <div>
        <label for="weight-${escapeHtml(team.id)}">Round-robin weight</label>
        <input id="weight-${escapeHtml(team.id)}" name="weight" type="number" min="1" max="100" placeholder=" "
               value="${escapeHtml(add.weight)}"${describedBy(`weight-${team.id}`, errors)}>
        ${fieldError(`weight-${team.id}`, errors)}
      </div>
    </div>
    <p class="pu-muted" style="font-size:.8125rem;margin:.25rem 0 0">
      We email them a link. They join only after they accept, signed in with that address; the link
      works for 7 days. A higher weight takes a proportionally larger share of round-robin bookings.
      Entering someone already on the team changes their weight and sends nothing.</p>
    ${fieldError(`invites-${team.id}`, errors)}
    <div style="margin-top:.75rem"><button class="pu-btn" type="submit">Send invitation</button></div>
  </form>`
    : `<p class="pu-muted" style="font-size:.8125rem;margin:1rem 0 0">
    Members, weights and the team's event types are managed by its admins. Your own availability is
    under <a href="/dashboard/availability">Availability</a>.</p>`

  // The inline min-width duplicates .pu-dash-table on purpose: the table
  // must not squeeze even before the stylesheet applies.
  const edit = d.editValues?.teamId === team.id ? d.editValues : { teamId: team.id, name: team.name, slug: team.slug, showName: team.showName !== false }
  const settings = view.canManage
    ? `<details class="pu-team-settings"${d.editValues?.teamId === team.id || d.channelDraft?.teamId === team.id || d.lookTeamId === team.id ? ' open' : ''}>
    <summary>Team settings — name, address, visibility, look</summary>
    <form method="post" action="/dashboard/teams/${teamId}" style="margin-top:.5rem">
      ${csrfField(d.csrf)}
      <div class="pu-grid" style="grid-template-columns:repeat(auto-fit,minmax(11rem,1fr));gap:0 1rem">
        <div>
          <label for="team-name-${escapeHtml(team.id)}">Name</label>
          <input id="team-name-${escapeHtml(team.id)}" name="name" required aria-required="true" maxlength="120" placeholder=" "
                 value="${escapeHtml(edit.name)}"${describedBy(`team-name-${team.id}`, errors)}>
          ${fieldError(`team-name-${team.id}`, errors)}
        </div>
        <div>
          <label for="team-slug-${escapeHtml(team.id)}">URL slug</label>
          <input id="team-slug-${escapeHtml(team.id)}" name="slug" required aria-required="true" maxlength="40" pattern="[a-z0-9\\-]+" placeholder=" "
                 value="${escapeHtml(edit.slug)}"${describedBy(`team-slug-${team.id}`, errors)}>
          ${fieldError(`team-slug-${team.id}`, errors)}
          <p class="pu-muted" style="font-size:.8125rem;margin:.25rem 0 0">Changing it breaks every booking link already shared — there is no redirect from /${escapeHtml(team.slug)}.</p>
        </div>
      </div>
      <label class="pu-team-showname" style="display:flex;gap:.5rem;align-items:flex-start;margin:.25rem 0 0;font-weight:400">
        <input type="checkbox" name="show_name" value="1"${edit.showName ? ' checked' : ''} style="margin-top:.2rem">
        <span>Show the team name to guests <span class="pu-muted">— in parentheses after the hosts' names, and in the page title. Off, the page carries only the company logo.</span></span>
      </label>
      <div style="margin-top:.75rem"><button class="pu-btn pu-btn-ghost" type="submit">Save team</button></div>
    </form>
    <h3 style="margin:1.25rem 0 .35rem;font-size:1rem">Booking page look</h3>
    <p class="pu-muted" style="font-size:.875rem;margin:0 0 .5rem">This team&rsquo;s look on its event types&rsquo; booking pages: a ready-made look, or its own colours, background, logo, font and welcome text. Members&rsquo; own looks don&rsquo;t apply to them.</p>
    ${lookPanel({ csrf: d.csrf, action: `/dashboard/teams/${teamId}/look`, fields: team, errors, suffix: `-${team.id}`, focus: d.lookTeamId === team.id, ...(d.notice ? { notice: d.notice } : {}) })}
    <h3 style="margin:1.25rem 0 .35rem;font-size:1rem">Notifications</h3>
    <p class="pu-muted" style="font-size:.875rem;margin:0 0 .5rem">Every booking of this team's event types, posted to a Slack channel or a Telegram chat.</p>
    ${channelsPanel({ csrf: d.csrf, action: `/dashboard/teams/${teamId}/notifications`, channels: view.channels ?? [], errorKey: `channel-${team.id}`, errors, draft: d.channelDraft?.teamId === team.id ? d.channelDraft : undefined, idPrefix: `ch-${team.id}` })}
  </details>`
    : ''

  return `<article class="pu-card">
  <div class="pu-card-title">
    <h2>${escapeHtml(team.name)}</h2>${view.viaInstanceAdmin ? '<span class="pu-badge pu-badge-neutral">Instance admin view</span>' : ''}
    <span class="pu-time pu-muted pu-card-title-action" style="margin-left:auto">/${escapeHtml(team.slug)}</span>
  </div>
  ${fieldError(`members-${team.id}`, errors)}
  <div class="pu-docs-table-wrap"><table class="pu-dash-table pu-members" style="width:100%;min-width:34rem">
    <thead><tr><th scope="col">Member</th>
      <th scope="col">Role</th>
      <th scope="col">Weight</th><th scope="col"></th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>
  ${view.canManage ? `<p class="pu-muted" style="font-size:.8125rem;margin:.5rem 0 0">A team's last admin can't be demoted or removed.</p>` : ''}
  ${leaveForm}
  ${teamInvitesTable(d, view)}
  ${addForm}
  ${settings}
</article>`
}

// ---------------------------------------------------------------------------
// The invite link's page
// ---------------------------------------------------------------------------

/**
 * What `/dashboard/invite?token=…` shows. Only `ready` — signed in as the
 * invited address — names the team or the inviter. Every other state shows
 * nothing about the team: someone holding a forwarded or leaked link learns
 * no more than the link itself says.
 */
export type TeamInvitePageData =
  /** Unknown, expired, used or replaced — one state for all four, so the page is no oracle. */
  | { state: 'invalid'; brandName: string; chrome?: DashboardChrome }
  | { state: 'signed_out'; brandName: string; signupsOpen: boolean; localInbox?: boolean }
  | { state: 'wrong_account'; chrome: DashboardChrome }
  | { state: 'ready'; chrome: DashboardChrome; invite: TeamInvite; teamName: string; inviterName: string }

export function teamInvitePage(d: TeamInvitePageData): string {
  const small = 'margin:0'
  if (d.state === 'ready') {
    const role = d.invite.role === 'member' ? 'a member' : 'an admin'
    const until = formatInZone(d.invite.expiresAt, d.chrome.user.tz, { dateStyle: 'medium' })
    return (
      shellTop(d.chrome, 'Team invitation', 'teams') +
      `<section class="pu-card" style="max-width:32rem">
  <h1>Join ${escapeHtml(d.teamName)}?</h1>
  <p>${escapeHtml(d.inviterName)} invited you to join ${escapeHtml(d.teamName)} as ${role}.
    You join only if you accept.</p>
  <p class="pu-muted" style="font-size:.875rem">This invitation works until ${escapeHtml(until)}.</p>
  <div style="display:flex;gap:.75rem;flex-wrap:wrap;margin-top:1.25rem">
    <form method="post" action="/dashboard/invite/accept" style="${small}">
      ${csrfField(d.chrome.csrf)}
      <input type="hidden" name="invite" value="${escapeHtml(d.invite.id)}">
      <button class="pu-btn" type="submit">Accept</button>
    </form>
    <form method="post" action="/dashboard/invite/decline" style="${small}">
      ${csrfField(d.chrome.csrf)}
      <input type="hidden" name="invite" value="${escapeHtml(d.invite.id)}">
      <button class="pu-btn pu-btn-ghost" type="submit">Decline</button>
    </form>
  </div>
</section>` +
      shellBottom(d.chrome.brandName)
    )
  }
  if (d.state === 'wrong_account') {
    return (
      shellTop(d.chrome, 'Team invitation', 'teams') +
      `<section class="pu-card" style="max-width:32rem">
  <h1>This invitation is for a different email address</h1>
  <p class="pu-muted">You are signed in as ${escapeHtml(d.chrome.user.email)}. Sign out, then sign in with the
    address the invitation was sent to.</p>
  <form method="post" action="/logout" style="margin-top:1.25rem">
    ${csrfField(d.chrome.csrf)}
    <button class="pu-btn pu-btn-ghost" type="submit">Sign out</button>
  </form>
</section>` +
      shellBottom(d.chrome.brandName)
    )
  }
  const invalidBody = `<h1>This invitation can't be used</h1>
  <p class="pu-muted">It has expired, was already used, was replaced by a newer one, or was sent to a different
    email address. Ask a team admin to invite you again.</p>`
  if (d.state === 'invalid' && d.chrome) {
    return shellTop(d.chrome, 'Team invitation', 'teams') + `<section class="pu-card" style="max-width:32rem">${invalidBody}</section>` + shellBottom(d.chrome.brandName)
  }
  const mark = `<a class="pu-mark" href="/" style="display:inline-block;margin-bottom:1rem">${escapeHtml(d.brandName.toLowerCase())}<span>:</span></a>`
  const body =
    d.state === 'invalid'
      ? `${mark}\n  ${invalidBody}`
      : `${mark}
  <h1>You have a team invitation</h1>
  <p class="pu-muted">Sign in with the email address this invitation was sent to${
    d.signupsOpen ? ' &mdash; or create an account with it: the sign-in link does both' : ''
  }. Then open this link again, or find the invitation under Teams.</p>${
    d.localInbox
      ? `
  <p class="pu-muted">Running locally: emails are not sent. Your sign-in link will be in the <a href="/dev/inbox">local inbox</a>.</p>`
      : ''
  }
  <p style="margin-top:1.25rem"><a class="pu-btn" href="/login">${d.signupsOpen ? 'Sign in or create an account' : 'Sign in'}</a></p>`
  return (
    shellHead({ title: `Team invitation · ${d.brandName}`, brandName: d.brandName }) +
    `<section class="pu-card" style="max-width:26rem;margin:3rem auto">${body}</section>` +
    shellFoot()
  )
}

// ---------------------------------------------------------------------------
// Calendar connections
// ---------------------------------------------------------------------------

export interface ConnectionView {
  connection: CalendarConnection
  /**
   * Calendars the provider lists. Empty when the provider could not be reached
   * — the page then falls back to showing the stored ids, so a host with a
   * broken connection can still see and fix what is selected.
   */
  calendars: Array<{ id: string; name: string; primary: boolean }>
  /**
   * Set when the list is empty because the provider's calendar API is not
   * enabled for this deployment's cloud project — a misconfiguration the
   * operator fixes in a console, not by reconnecting. Carries the fix itself,
   * since an empty picker gives the host nothing to act on and the obvious
   * guess (reconnect) leads straight back here.
   */
  problem?: string
}

export interface ConnectionsPageData extends DashboardChrome {
  connections: ConnectionView[]
  /** The "Public holidays" card (pt14, pages/holidays.ts), already rendered. */
  holidaySection?: string
  /** Providers with credentials configured in this deployment. */
  availableProviders: CalendarProviderName[]
  notice?: string
}

export function connectionsPage(d: ConnectionsPageData): string {
  const empty = !d.connections.length
  const providers = CALENDARS.filter(p => d.availableProviders.includes(p.id))
  const connect = providers.length
    ? `<div class="cal-buttons">${providers.map(p =>
        `<a class="pu-btn pu-btn-ghost" href="/auth/${p.id}/start?purpose=calendar">${p.logo}Connect ${p.name}</a>`,
      ).join('')}</div>
      <p class="cal-caption">Calendar access is separate from signing in.</p>`
    : `<div class="cal-offline">
        <strong>${appIcon('info', 17)}Calendar sync is unavailable here</strong>
        <p>You can still take bookings. Ask your admin to enable Google Calendar or Outlook.</p>
        <details><summary>Setup instructions ${appIcon('next', 14)}</summary>
          <p>This deployment has no Google or Microsoft credentials yet. If you run it, see
          <a href="/docs/self-hosting">calendar provider setup</a>, otherwise ask your admin.</p>
        </details>
      </div>`

  const accounts = empty
    ? `<div class="cal-empty">
         <div class="cal-art" aria-hidden="true">
           <div class="cal-week">${['M', 'T', 'W', 'T', 'F'].map(day => `<span>${day}</span>`).join('')}</div>
           ${CALENDARS.map(p => `<span class="cal-orbit cal-${p.id}">${p.logo}</span>`).join('')}
         </div>
         <div class="cal-start">
           <h2>Connect a calendar</h2>
           <p>Keep busy times off your booking page and add new meetings to your calendar automatically.</p>
           ${connect}
         </div>
       </div>`
    : `<div class="cal-accounts">
        <details class="cal-add">
          <summary>${appIcon('plus', 17)}<h2>Connect another calendar</h2></summary>
          ${connect}
        </details>
        ${d.connections.map(view => connectionCard(d, view)).join('')}
      </div>`

  return (
    shellTop(d, 'Calendars', 'connections') +
    `<link rel="stylesheet" href="/daybound/calendars.css">
    <script defer src="/daybound/calendars.js"></script>
    <section class="cal" aria-label="Connected calendars">
      <header class="cal-title">
        <h1>Calendars</h1>
        <a href="/dashboard/why-not-offered">${appIcon('availability', 17)}Why isn&rsquo;t a time offered?${appIcon('next', 15)}</a>
      </header>
      ${d.notice ? notice(d.notice) : ''}
      <div class="cal-layout">
        <div class="cal-primary">
          ${accounts}
          <details class="cal-explain">
            <summary>${appIcon('info', 16)}How do calendar events affect availability?${appIcon('next', 15)}</summary>
            <p>Out-of-office events and events marked Busy block bookings on calendars you check for conflicts.
            Events marked Free leave those times open. In Google Calendar, all-day events are Free by default.</p>
          </details>
        </div>
        ${d.holidaySection ?? ''}
      </div>
    </section>` +
    shellBottom(d.brandName)
  )
}

function connectionCard(d: ConnectionsPageData, view: ConnectionView): string {
  const c = view.connection
  const id = encodeURIComponent(c.id)
  const key = escapeHtml(c.id)
  const provider = CALENDARS.find(p => p.id === c.provider)!
  const account = escapeHtml(c.providerAccountEmail || 'Unknown account')
  const heading = `<span class="cal-logo">${provider.logo}</span>
    <span class="cal-name"><strong>${provider.name}</strong><span>${account}</span></span>
    ${syncBadge(c)}`
  // Keep the destructive POST completely separate from the settings form.
  const disconnect = `<details class="cal-disconnect">
      <summary>Disconnect account</summary>
      <p>Daybound will stop checking this account and adding new bookings to it.</p>
      <form id="disconnect-${key}" method="post" action="/dashboard/connections/${id}/disconnect">
        ${csrfField(d.csrf)}
        <button class="pu-btn pu-btn-ghost pu-btn-ghost-danger" type="submit" form="disconnect-${key}">Disconnect</button>
      </form>
    </details>`

  if (c.syncStatus === 'needs_reconnect') {
    return `<article class="cal-account">
      <div class="cal-identity">${heading}</div>
      <div class="cal-body">
        <p class="cal-warning" role="alert">Access was revoked or expired. Reconnect to check busy times and add new bookings.</p>
        <a class="pu-btn" href="/auth/${c.provider}/start?purpose=calendar">Reconnect ${escapeHtml(providerLabel(c.provider))}</a>
        ${disconnect}
      </div>
    </article>`
  }

  const problem = view.problem
    ? `Could not list calendars from ${escapeHtml(providerLabel(c.provider))}. Reconnecting will not help &mdash; ${escapeHtml(view.problem)}`
    : c.syncStatus === 'error' ? 'Calendar sync failed. New bookings may be missing from this account.' : ''

  // Provider results can be partial. Keep every previously selected id,
  // including a destination that was never selected for conflict checks.
  const microsoft = c.provider === 'microsoft'
  const read = microsoft ? [] : c.calendarIdsRead
  const known = new Set(view.calendars.map(cal => cal.id))
  const stored = new Set(c.calendarIdWrite ? [...read, c.calendarIdWrite] : read)
  const calendars = [
    ...view.calendars,
    ...[...stored].filter(cid => !known.has(cid)).map(cid => ({ id: cid, name: cid, primary: false })),
  ]
  const readRows = calendars.map((cal, i) => {
    const inputId = `read-${key}-${i}`
    const note = !known.has(cal.id) ? '&mdash; could not list calendars' : cal.primary ? '(primary)' : ''
    return `<label class="pu-check" for="${inputId}">
      <input id="${inputId}" name="read" type="checkbox" value="${escapeHtml(cal.id)}"${read.includes(cal.id) ? ' checked' : ''}>
      <span>${escapeHtml(cal.name)}${note ? ` <span class="pu-muted">${note}</span>` : ''}</span>
    </label>`
  }).join('')
  const options = calendars.map(cal =>
    `<option value="${escapeHtml(cal.id)}"${c.calendarIdWrite === cal.id ? ' selected' : ''}>${escapeHtml(cal.name)}${known.has(cal.id) ? '' : ' (saved ID)'}</option>`,
  ).join('')
  const destination = calendars.find(cal => cal.id === c.calendarIdWrite)
  const summary = microsoft ? 'Mailbox checked' : read.length ? `${read.length} calendar${read.length === 1 ? '' : 's'} checked` : 'Conflict checks off'
  const sameProvider = d.connections.filter(v => v.connection.provider === c.provider).length > 1

  return `<details class="cal-account"${d.connections.length === 1 || problem ? ' open' : ''}>
    <summary class="cal-identity">
      ${heading}${appIcon('next', 18)}
      <span class="cal-summary">${summary} · ${destination ? `Bookings in ${escapeHtml(destination.name)}` : 'Bookings off'}</span>
      <span class="cal-unsaved" hidden>Unsaved changes</span>
    </summary>
    <div class="cal-body">
      ${problem ? `<p role="alert" class="cal-warning">${problem}</p>` : ''}
      <form id="save-${key}" data-cal-form method="post" action="/dashboard/connections/${id}">
        ${csrfField(d.csrf)}
        <fieldset>
          <legend>Check these for conflicts</legend>
          ${microsoft
            ? `<p class="cal-fixed">${appIcon('tick', 16)}Outlook automatically checks the connected mailbox for busy times.</p>`
            : `<p>Busy times on selected calendars won&rsquo;t appear on your booking page.</p>
              ${calendars.length > 6 ? `<details class="cal-all">
                <summary>Choose calendars <span data-selected-count>${read.length} of ${calendars.length}</span>${appIcon('next', 16)}</summary>
                <div class="cal-choices">${readRows}</div>
              </details>` : `<div class="cal-choices">${readRows || '<p>No calendars to list.</p>'}</div>`}`}
        </fieldset>
        <div class="cal-field">
          <label for="write-${key}">Add new bookings to</label>
          <select id="write-${key}" name="write">
            <option value=""${c.calendarIdWrite === null ? ' selected' : ''}>Don&rsquo;t add bookings</option>
            ${options}
          </select>
          ${sameProvider ? '<p class="cal-caption">Daybound creates the event on the first available account for this provider and invites the others.</p>' : ''}
        </div>
        <div class="cal-actions">
          <button type="reset" class="pu-btn-plain">Cancel</button>
          <button class="pu-btn" type="submit">Save changes</button>
        </div>
      </form>
      ${disconnect}
    </div>
  </details>`
}

function syncBadge(c: CalendarConnection): string {
  if (c.syncStatus === 'ok') return '<span class="pu-badge pu-badge-dot">Connected</span>'
  const label = c.syncStatus === 'needs_reconnect' ? 'Needs reconnect' : 'Sync error'
  return `<span class="pu-badge pu-badge-dot pu-badge-danger">${label}</span>`
}

// ---------------------------------------------------------------------------
// API keys
// ---------------------------------------------------------------------------

export interface ApiKeysPageData extends DashboardChrome {
  keys: ApiKey[]
  /**
   * The raw key, rendered EXACTLY once immediately after creation (ADR-0005
   * §7). Only its SHA-256 is stored, so this string cannot be produced again by
   * anyone, including us.
   */
  newKey?: string
  /** Echoed on a failed submit so the host does not retype the name. */
  nameValue?: string
  /** Scopes ticked on a failed submit; both by default. */
  scopesValue?: readonly string[]
  errors?: Record<string, string>
  /** Apps connected with OAuth (an MCP connector such as Claude or ChatGPT). */
  apps?: OAuthGrantListing[]
  /** Whether the session's sign-in is recent enough to create a key (the 15-minute rule); the route enforces it. */
  recentSignIn?: boolean
}

/**
 * The whole scope vocabulary the form offers, with the words a host needs
 * to choose. Mirrors `API_SCOPE_READ`/`API_SCOPE_WRITE` in the REST layer;
 * the route accepts nothing outside this list.
 */
export const API_KEY_SCOPES: ReadonlyArray<{ value: string; what: string }> = [
  { value: 'read', what: 'list event types, availability, bookings' },
  { value: 'write', what: 'create, reschedule, cancel bookings' },
]

export function apiKeysPage(d: ApiKeysPageData): string {
  const errors = d.errors ?? {}
  const ticked = d.scopesValue ?? API_KEY_SCOPES.map((s) => s.value)
  const scopeRows = API_KEY_SCOPES.map(
    (s) => `<label class="pu-check" for="scope-${s.value}">
      <input id="scope-${s.value}" name="scopes" type="checkbox" value="${s.value}"${ticked.includes(s.value) ? ' checked' : ''}>
      <span><strong>${s.value}</strong> &mdash; ${s.what}</span>
    </label>`,
  ).join('\n    ')

  const list =
    d.keys.length === 0
      ? '<p class="pu-muted">No API keys yet.</p>'
      : `<ul style="list-style:none;padding:0;margin:0;display:grid;gap:.75rem">
      ${d.keys.map((k) => apiKeyRow(d, k)).join('\n      ')}
    </ul>`

  return (
    shellTop(d, 'API keys', 'keys') +
    (d.newKey
      ? `<section class="pu-card" role="alert" aria-label="Your new API key"
    style="border-color:var(--pu-green-700);margin-bottom:1.5rem">
  <h2>Copy your key now</h2>
  <p><strong>This is the only time it will be shown.</strong> We store only a hash of it, so if you lose it
     you will have to create a new one.</p>
  <h3 style="font-size:.875rem;margin:1rem 0 .35rem">New API key</h3>
  <code id="new-key" class="pu-key">${escapeHtml(d.newKey)}</code>
  <div class="pu-form-row" style="justify-content:flex-start">
    ${revealCopyButton(d.newKey)}
    <span class="pu-muted" style="font-size:.8125rem">Send it as <code>Authorization: Bearer &lt;key&gt;</code>
      &mdash; see the <a href="/docs/api">API docs</a>.</span>
  </div>
</section>`
      : '') +
    `<section aria-label="API keys">
  <h1>API keys</h1>
  <p class="pu-muted">Keys authenticate the REST API and the MCP server. An agent's authority is exactly its key's scopes.</p>
  ${list}
  ${connectedApps(d)}
  <form class="pu-card" method="post" action="/dashboard/api-keys" style="margin-top:1.5rem">
    ${csrfField(d.csrf)}
    <h2>Create a key</h2>
    ${d.recentSignIn === false ? reauthCallout('api-keys', 'Creating a key') : ''}
    <label for="name">Name</label>
    <input id="name" name="name" required aria-required="true" maxlength="80"
           placeholder="Laptop CLI" value="${escapeHtml(d.nameValue ?? '')}"${describedBy('name', errors)}>
    ${fieldError('name', errors)}
    <fieldset style="border:0;padding:0;margin:1rem 0 0"${describedBy('scopes', errors)}>
      <legend style="font-size:.875rem;font-weight:600;padding:0">Scopes</legend>
      ${scopeRows}
      <p class="pu-muted" style="font-size:.8125rem;margin:.25rem 0 0">Grant the fewest that work.</p>
    </fieldset>
    ${fieldError('scopes', errors)}
    <div style="margin-top:1.25rem"><button class="pu-btn" type="submit">Create key</button></div>
  </form>
</section>` +
    shellBottom(d.brandName)
  )
}

function apiKeyRow(d: ApiKeysPageData, k: ApiKey): string {
  const created = formatInZone(k.createdAt, d.user.tz, { month: 'short', day: 'numeric', year: 'numeric' })
  const used =
    k.lastUsedAt === null
      ? 'never used'
      : `last used ${formatInZone(k.lastUsedAt, d.user.tz, { month: 'short', day: 'numeric' })}`
  const keyId = encodeURIComponent(k.id)
  return `<li class="pu-card" style="display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap">
        <div>
          <strong>${escapeHtml(k.name || 'Unnamed key')}</strong><br>
          <span class="pu-time pu-muted">pk_${escapeHtml(k.prefix)}…</span>
          <span class="pu-muted">· created ${escapeHtml(created)} · ${escapeHtml(used)}</span>
        </div>
        <form method="post" action="/dashboard/api-keys/${keyId}/delete" style="margin:0"
              onsubmit="return confirm(${escapeHtml(JSON.stringify(revokePrompt(k)))})">
          ${csrfField(d.csrf)}
          <a class="pu-btn pu-btn-danger" href="/dashboard/api-keys/${keyId}/revoke"
             onclick="var f=this.closest('form');if(f&&f.requestSubmit){f.requestSubmit();return false}"
             style="padding:.4rem .8rem;font-size:.875rem">Revoke</a>
        </form>
      </li>`
}

function revokePrompt(k: ApiKey): string {
  return `Revoke ${k.name || 'this key'}? Anything using it stops working immediately.`
}

/**
 * The one-time key's copy control. `copyButton` selects a sibling input as
 * its no-clipboard fallback; the key is a block of text here, so the
 * fallback selects that block instead — the host can still copy by hand.
 */
function revealCopyButton(value: string): string {
  return `<button type="button" class="pu-btn pu-btn-ghost pu-copy" data-copy="${escapeHtml(value)}"
    onclick="var b=this,f=function(){var e=document.getElementById('new-key'),s=window.getSelection(),r=document.createRange();r.selectNodeContents(e);s.removeAllRanges();s.addRange(r)};if(navigator.clipboard){navigator.clipboard.writeText(b.dataset.copy).then(function(){b.textContent='Copied';setTimeout(function(){b.textContent='Copy'},1500)}).catch(f)}else{f()}">Copy</button>`
}

export interface RevokeKeyPageData extends DashboardChrome {
  apiKey: ApiKey
}

/**
 * The no-script path of the revoke confirmation. With script, the row's
 * `confirm()` asks before the POST; without it, the row's control is a
 * plain link that lands here and the question is a page. Both end at the
 * same POST.
 */
export function revokeKeyPage(d: RevokeKeyPageData): string {
  const k = d.apiKey
  return (
    shellTop(d, 'Revoke API key', 'keys') +
    `<section class="pu-card" aria-labelledby="revoke-title" style="max-width:36rem">
  <h1 id="revoke-title" style="font-size:1.25rem">Revoke ${escapeHtml(k.name || 'this key')}?</h1>
  <p>Anything using it stops working immediately. There is no undo &mdash; a key is only ever shown once, so a
     revoked key can only be replaced by a new one.</p>
  <p class="pu-muted"><span class="pu-time">pk_${escapeHtml(k.prefix)}&hellip;</span></p>
  <form method="post" action="/dashboard/api-keys/${encodeURIComponent(k.id)}/delete" class="pu-form-row" style="justify-content:flex-start">
    ${csrfField(d.csrf)}
    <button class="pu-btn pu-btn-danger" type="submit">Revoke key</button>
    <a class="pu-btn pu-btn-ghost" href="/dashboard/api-keys">Keep it</a>
  </form>
</section>` +
    shellBottom(d.brandName)
  )
}

// ---------------------------------------------------------------------------
// Settings — the host's own slug
// ---------------------------------------------------------------------------

type LookGroup = 'preset' | 'colours' | 'media' | 'logo' | 'text'

export interface SettingsPageData extends DashboardChrome {
  section?: 'profile' | 'appearance' | 'notifications' | 'account'
  lookGroup?: LookGroup
  /**
   * What the slug field shows. Defaults to the current slug. Set to the raw
   * typed value on a failed submit, same reasoning as `readEventTypeForm`:
   * discarding a bad value here would silently clear the field the host needs
   * to fix.
   */
  slugValue?: string
  /** Same reasoning as `slugValue`, for the profile form's Name field. */
  nameValue?: string
  /** Same reasoning as `slugValue`, for the profile form's Position field. */
  jobTitleValue?: string
  /** Same reasoning as `slugValue`, for the profile form's Company field. */
  companyValue?: string
  /** Same reasoning as `slugValue`, for the profile form's Company link field. */
  companyUrlValue?: string
  /** Public origin, so "View your booking page" opens the address a guest would use. */
  baseUrl: string
  /** The host's own Slack / Telegram channels (core/domain/chat-notify.ts). */
  channels: NotificationChannel[]
  channelDraft?: { kind?: string; webhookUrl?: string; chatId?: string; events?: string[] }
  errors?: Record<string, string>
  notice?: string
  /** Reopen Appearance after a personal look action. */
  lookFocus?: boolean
  /** Settings → Account → Passkeys. Every route that renders Settings passes it. */
  passkeys?: PasskeyPanelData
}


/**
 * Slack / Telegram notification channels for one owner — a host's own on
 * Settings, a team's inside its settings. List with delete and "Send a
 * test", then the form to add one. The destination is a secret: shown
 * once as the masked label, never read back.
 */
export function channelsPanel(o: {
  csrf: string
  /** POST target for a new channel; delete and test post to /dashboard/notifications/:id/… */
  action: string
  channels: NotificationChannel[]
  errorKey: string
  errors: Record<string, string>
  /** Field values to refill after a failed submit. */
  draft?: { kind?: string; webhookUrl?: string; chatId?: string; events?: string[] }
  idPrefix: string
}): string {
  const p = o.idPrefix
  const draft = o.draft ?? {}
  const kind = draft.kind ?? 'slack'
  const ticked = new Set(draft.events ?? CHANNEL_EVENTS.map((e) => e.value))
  const list =
    o.channels.length === 0
      ? ''
      : `<ul style="list-style:none;padding:0;margin:0 0 1rem;display:grid;gap:.5rem">${o.channels
          .map(
            (ch) => `<li style="display:flex;align-items:center;gap:.75rem;flex-wrap:wrap">
      <span><strong>${escapeHtml(ch.label)}</strong> <span class="pu-muted">— ${ch.events.map((e) => CHANNEL_EVENTS.find((c) => c.value === e)?.label ?? e).join(', ') || 'no events'}</span></span>
      <form method="post" action="/dashboard/notifications/${encodeURIComponent(ch.id)}/test" style="margin:0 0 0 auto">${csrfField(o.csrf)}<button class="pu-btn pu-btn-ghost" type="submit" style="padding:.25rem .6rem;font-size:.8125rem">Send a test</button></form>
      <form method="post" action="/dashboard/notifications/${encodeURIComponent(ch.id)}/delete" style="margin:0">${csrfField(o.csrf)}<button class="pu-btn-plain" type="submit">Remove</button></form>
    </li>`,
          )
          .join('')}</ul>`
  const events = CHANNEL_EVENTS.map(
    (e) => `<label style="display:inline-flex;align-items:center;gap:.3rem;margin:0 1rem .25rem 0;font-weight:400"><input type="checkbox" name="events" value="${e.value}"${ticked.has(e.value) ? ' checked' : ''}> ${e.label}</label>`,
  ).join('')
  return `${list}
  <details class="pu-channel-add"${o.errors[o.errorKey] ? ' open' : ''}>
    <summary>Add a Slack or Telegram channel${o.errorKey === 'channel' ? appIcon('next', 16) : ''}</summary>
    <form method="post" action="${escapeHtml(o.action)}" style="margin-top:.75rem">
      ${csrfField(o.csrf)}
      ${fieldError(o.errorKey, o.errors)}
      <fieldset style="border:0;padding:0;margin:0 0 .75rem">
        <legend class="pu-sr">Service</legend>
        <label style="display:inline-flex;align-items:center;gap:.3rem;margin-right:1rem;font-weight:400"><input type="radio" name="kind" value="slack"${kind === 'slack' ? ' checked' : ''}> Slack</label>
        <label style="display:inline-flex;align-items:center;gap:.3rem;font-weight:400"><input type="radio" name="kind" value="telegram"${kind === 'telegram' ? ' checked' : ''}> Telegram</label>
      </fieldset>
      <div data-service="slack">
        <label for="${p}-webhook">Slack incoming webhook URL</label>
        <input id="${p}-webhook" name="webhook_url" type="url" inputmode="url" maxlength="300" placeholder="https://hooks.slack.com/services/T…/B…/…" value="${escapeHtml(draft.webhookUrl ?? '')}" autocomplete="off">
        <p class="pu-muted" style="font-size:.8125rem;margin:.25rem 0 .75rem">In Slack, open Incoming Webhooks under Apps. Add a channel and paste its URL here.</p>
      </div>
      <div data-service="telegram">
        <div class="pu-grid" style="grid-template-columns:repeat(auto-fit,minmax(12rem,1fr));gap:0 1rem">
          <div>
            <label for="${p}-token">Telegram bot token</label>
            <input id="${p}-token" name="bot_token" type="password" maxlength="100" placeholder="123456789:AAH…" autocomplete="off">
          </div>
          <div>
            <label for="${p}-chat">Telegram chat id</label>
            <input id="${p}-chat" name="chat_id" maxlength="40" placeholder="-1001234567890 or @channel" value="${escapeHtml(draft.chatId ?? '')}" autocomplete="off">
          </div>
        </div>
        <p class="pu-muted" style="font-size:.8125rem;margin:.25rem 0 .75rem">Create a bot with @BotFather and add it to your chat. Find the chat ID with @userinfobot or getUpdates.</p>
      </div>
      <p style="font-weight:600;margin:0 0 .25rem">Tell me about</p>
      <div>${events}</div>
      <div style="margin-top:.75rem"><button class="pu-btn" type="submit">Add channel</button></div>
    </form>
  </details>`
}

/**
 * Styles and behaviour for the look picker, once per page however many
 * panels it holds (Settings has one; Teams has one per managed team).
 *
 * Scripted previews and saves use the same validated overrides. Without
 * JavaScript each group still submits its own standard form.
 */
export function lookPickerAssets(): string {
  const css =
    lookTilesCss() +
    `
.pu-look-h{font-weight:600;margin:1.25rem 0 .4rem}
.pu-look-hint{font-size:.8125rem;margin:.25rem 0 0}
.pu-lt-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(8.75rem,1fr));gap:.9rem .75rem;margin-top:.6rem}
.pu-lt{appearance:none;-webkit-appearance:none;border:0;background:none;padding:0;margin:0;font:inherit;color:inherit;text-align:left;
  cursor:pointer;display:flex;flex-direction:column;gap:.35rem;min-width:0}
.pu-lt:focus-visible{outline:none}
.pu-lt-view{position:relative;display:block;aspect-ratio:4/3;border-radius:12px;overflow:hidden;border:1px solid var(--pu-line);
  transition:transform .15s ease,box-shadow .15s ease}
.pu-lt:hover .pu-lt-view{transform:translateY(-2px);box-shadow:0 8px 20px rgba(0,0,0,.18)}
.pu-lt:focus-visible .pu-lt-view{outline:3px solid var(--pu-border-focus);outline-offset:2px}
.pu-lt[aria-pressed=true] .pu-lt-view{outline:3px solid var(--pu-green-fill);outline-offset:2px}
.pu-lt-mock{position:absolute;left:50%;top:50%;width:150px;height:104px;margin:-52px 0 0 -75px;transform:scale(.62);
  padding:14px;display:flex;flex-direction:column;gap:7px;box-sizing:border-box}
.pu-lt-h{display:block;font-size:26px;line-height:1}
.pu-lt-l{display:block;height:5px;width:80%;border-radius:3px;background:var(--lt-line)}
.pu-lt-l+.pu-lt-l{width:55%}
.pu-lt-b{display:block;margin-top:auto;height:16px;width:54px;border-radius:var(--lt-r);background:var(--lt-fill)}
.pu-lt-name{font-weight:600;font-size:.875rem;line-height:1.2}
.pu-lt[aria-pressed=true] .pu-lt-name::after{content:" · in use";font-weight:400;color:var(--pu-green-700)}
.pu-lt-tag{font-size:.75rem;line-height:1.3;color:var(--pu-text-secondary)}
.pu-lt-none .pu-lt-view{display:flex;align-items:center;justify-content:center;background:var(--pu-surface-sunken);
  color:var(--pu-text-secondary);font-size:.8125rem;border-style:dashed}
.pu-look-frame{position:relative;height:560px;overflow:hidden;border:1px solid var(--pu-line);border-radius:var(--pu-radius-lg);
  background:var(--pu-surface-sunken)}
.pu-look-frame iframe{display:block;border:0;width:100%;height:100%;transform-origin:0 0}
.pu-look-modes{display:flex;gap:.4rem;margin:0 0 .5rem}
.pu-look-modes button{padding:.25rem .7rem;font-size:.8125rem}
.pu-look-modes button[aria-pressed=true]{border-color:var(--pu-green-fill);color:var(--pu-green-700)}
@media (prefers-reduced-motion:reduce){.pu-lt-view{transition:none}.pu-lt:hover .pu-lt-view{transform:none}}
`
  return `<style>${css}</style><link rel="stylesheet" href="/daybound/studio.css">
    <script defer src="/daybound/studio.js"></script>`
}

// Each control still works as an ordinary POST without JS. With JS, edits
// share one preview and only changed fields are submitted to /design.
const colourPairs = [
  ['Poppy', '#d03e20', '#ffe8d9'], ['Plum', '#58245f', '#ecdaf6'],
  ['Lido', '#004ea8', '#c4e7fc'], ['Moss', '#285337', '#e3edcc'],
  ['Honey', '#352409', '#ffce56'], ['Graphite', '#151514', '#e7e6e1'],
] as const

export function lookPanel(o: {
  csrf: string
  action: string
  fields: LookFields
  errors: Record<string, string>
  suffix: string
  editor?: LookGroup
  focus?: boolean
  notice?: string
}): string {
  const accent = parseHexColor(o.fields.bookingAccent)
  const background = parseHexColor(o.fields.bookingBackground)
  const look = lookOf(o.fields)
  const imageKey = look?.backgroundImageKey ?? null
  const preset = lookPreset(look?.preset)
  const presetFont = preset ? lookFont(preset.font) : null
  const fontId = look?.font ?? ''
  const logoUrl = lookLogoUrl(look?.logoKey)
  const videoUrl = lookVideoUrl(look?.videoKey)
  const action = escapeHtml(o.action)
  const hint = 'font-size:.8125rem;margin:.25rem 0 0'
  const colour = (field: 'accent' | 'background', label: string, help: string, value: string | null): string => {
    const id = `look-${field}${o.suffix}`
    const swatches = colourPairs.map((pair) => pair[field === 'accent' ? 1 : 2])
    return `<div class="db-paint" data-paint="${field}">
      <label for="${escapeHtml(id)}">${label}</label>
      <div class="db-tint">
        <input type="color" id="${escapeHtml(id)}" name="${field}" value="${value ?? LOOK_PICKER_DEFAULTS[field]}"
          data-initial="${value ?? ''}" data-look-live${describedBy(id, o.errors)}>
        <input type="text" data-hex class="db-enhanced" aria-label="${label} hex code" maxlength="7"
          autocomplete="off" spellcheck="false" placeholder="#RRGGBB">
        <button type="submit" class="pu-btn-plain${value ? '' : ' db-enhanced'}" name="remove" value="${field}">Reset</button>
      </div>
      <div class="db-swatches db-enhanced">
        ${[...swatches, '#ffffff', '#121212'].map(c => `<button type="button" value="${c}" style="--chip:${c}" aria-label="Set ${label.toLowerCase()} to ${c}"></button>`).join('')}
      </div>
      <p class="pu-muted" style="${hint}">${help}</p>
      ${fieldError(id, o.errors)}
    </div>`
  }
  const imageId = `look-image${o.suffix}`
  const presetId = `look-preset${o.suffix}`
  const videoId = `look-video${o.suffix}`
  const logoId = `look-logo${o.suffix}`
  const fontFieldId = `look-font${o.suffix}`
  const cornersId = `look-corners${o.suffix}`
  const schemeId = `look-scheme${o.suffix}`
  const headlineId = `look-headline${o.suffix}`
  const noteId = `look-note${o.suffix}`

  const tiles = LOOK_PRESETS.map(
    (p) => `<button class="pu-lt" type="submit" name="preset" value="${p.id}" aria-pressed="${preset?.id === p.id ? 'true' : 'false'}" title="${escapeHtml(p.tagline)}" data-accent="${p.accent}" data-background="${p.art.base}" data-font="${p.font ?? ''}">
        <span class="pu-lt-view">
          <span class="pu-lt-art pu-lt-art-${p.id}" aria-hidden="true"><i></i><i></i><i></i></span>
          <span class="pu-lt-mock pu-lt-mock-${p.id}" aria-hidden="true"><span class="pu-lt-h">Aa</span><span class="pu-lt-l"></span><span class="pu-lt-l"></span><span class="pu-lt-b"></span></span>
        </span>
        <span class="pu-lt-name">${escapeHtml(p.name)}</span>
        <span class="pu-lt-tag">${escapeHtml(p.tagline)}</span>
      </button>`,
  ).join('\n      ')
  const library = (kind: 'photo' | 'video') => LOOK_MEDIA.filter(item => item.kind === kind).map(item =>
    `<button class="db-scene" type="submit" name="media" value="${item.id}" aria-pressed="${look?.media === item.id}">
      <img src="${item.video ? item.poster : item.poster.replace('/library/', '/library/thumbs/')}" alt="" loading="lazy">
      <span>${item.video ? '<i aria-hidden="true">▶</i>' : ''}${item.name}</span>
    </button>`).join('')
  const uploaded = videoUrl ? 'video' : imageKey ? 'image' : null
  const presets = `
  <p class="pu-look-h" style="margin-top:.5rem">Ready-made looks</p>
  <p class="pu-muted" style="${hint}">Choose a starting point. Each theme pairs a typeface with a palette and artwork.</p>
  <form method="post" action="${action}/preset">
    ${csrfField(o.csrf)}
    <div class="pu-lt-grid" role="group" aria-label="Ready-made looks">
      ${tiles}
      <button class="pu-lt pu-lt-none" type="submit" name="preset" value="" aria-pressed="${preset ? 'false' : 'true'}" data-accent="${LOOK_PICKER_DEFAULTS.accent}" data-background="${LOOK_PICKER_DEFAULTS.background}" data-font="" title="The standard page">
        <span class="pu-lt-view">No look</span>
        <span class="pu-lt-name">Standard</span>
        <span class="pu-lt-tag">The plain page, with your own colours</span>
      </button>
    </div>
  </form>
  ${fieldError(presetId, o.errors)}
  ${uploaded ? `<p class="pu-muted" style="${hint}">Your uploaded ${uploaded} takes the place of theme artwork.</p>` : ''}`
  const preview = `
  <div class="db-preview-head"><p class="pu-look-h">${o.editor ? "Booking page preview" : "Preview"}</p>
  <div class="pu-look-modes" hidden>
    <button class="pu-btn pu-btn-ghost" type="button" value="desktop" aria-pressed="true">Desktop</button>
    <button class="pu-btn pu-btn-ghost" type="button" value="phone" aria-pressed="false">Phone</button>
  </div>
  </div>
  <div class="pu-look-frame"><iframe src="${action}/preview" title="Preview of the booking page" loading="lazy"></iframe></div>
  <form class="db-draft db-enhanced" action="${action}/design" method="post">
    ${csrfField(o.csrf)}
    <div data-changes hidden></div>
    <span role="status">Sample times</span>
    <button class="pu-btn-plain" type="button" data-discard disabled>Discard</button>
    <button class="pu-btn" type="submit" disabled>Save design</button>
  </form>`
  const colours = `
  <p class="pu-look-h">Colours</p>
  <div class="db-pairs db-enhanced" role="group" aria-label="Colour pairings">
    ${colourPairs.map(([name, ink, paper]) => `<button type="button" title="${name}" aria-label="${name}" data-ink="${ink}" data-paper="${paper}" style="background:${paper};color:${ink}">Aa</button>`).join('')}
  </div>
  <form method="post" action="${action}" class="db-colours">
    ${csrfField(o.csrf)}
    ${colour('accent', 'Accent colour', 'Buttons and selected times. Text adjusts for contrast.', accent)}
    ${colour('background', 'Background colour', 'Replaces theme artwork. Reset to bring it back.', background)}
    ${uploaded ? `<p class="pu-muted" style="${hint}">Your uploaded ${uploaded} sits above the background colour.</p>` : ''}
    <div style="margin-top:.75rem"><button class="pu-btn pu-btn-ghost db-native" type="submit">Save colours</button></div>
  </form>`
  const media = `
  <form method="post" action="${action}/media" class="db-library">
    ${csrfField(o.csrf)}
    <div class="db-library-heading">Photos
      <button type="submit" class="pu-btn-plain" name="media" value="" aria-pressed="${!look?.media}">${uploaded ? 'Use upload' : 'Use theme or colour'}</button>
    </div>
    <div class="db-scenes">${library('photo')}</div>
    <p class="db-library-heading">Video loops</p>
    <div class="db-scenes">${library('video')}</div>
    ${fieldError(`look-media${o.suffix}`, o.errors)}
  </form>
  <div style="margin-top:1.25rem">
    <p style="font-weight:600;margin:0 0 .4rem">Background image</p>
    <div style="display:flex;gap:1rem;align-items:center;flex-wrap:wrap">
      ${
        imageKey
          ? `<img src="/avatars/${encodeURIComponent(imageKey)}" alt="Current background image" width="72" height="72"
           style="width:72px;height:72px;object-fit:cover;border-radius:var(--pu-radius);display:block;flex:none" loading="lazy">`
          : ''
      }
      <form method="post" action="${action}/image" enctype="multipart/form-data" style="margin:0">
        ${csrfField(o.csrf)}
        <label class="pu-btn pu-btn-ghost pu-file-btn">${imageKey ? 'Replace image' : 'Upload image'}
          <input type="file" name="image" accept="image/png,image/jpeg,image/webp" class="pu-sr"
                 aria-label="Choose a background image" onchange="this.form.submit()"${describedBy(imageId, o.errors)}>
        </label>
        <noscript><button class="pu-btn" type="submit" style="margin-left:.5rem">Upload</button></noscript>
      </form>
      ${
        imageKey
          ? `<form method="post" action="${action}/image/delete" style="margin:0">
        ${csrfField(o.csrf)}
        <button class="pu-btn-plain" type="submit">Remove</button>
      </form>`
          : ''
      }
    </div>
    <p class="pu-muted" style="${hint}">PNG, JPEG or WebP, up to 5&nbsp;MB. Fills the screen behind the booking card, so its edges may be cropped.</p>
    ${fieldError(imageId, o.errors)}
  </div>
  <div style="margin-top:1.25rem">
    <p style="font-weight:600;margin:0 0 .4rem">Background video</p>
    <div style="display:flex;gap:1rem;align-items:center;flex-wrap:wrap">
      ${
        videoUrl
          ? `<video src="${videoUrl}" muted loop playsinline autoplay preload="metadata" width="128" height="72" aria-label="Current background video"
           style="width:128px;height:72px;object-fit:cover;border-radius:var(--pu-radius);display:block;flex:none;background:var(--pu-surface-sunken)"></video>`
          : ''
      }
      <form method="post" action="${action}/video" enctype="multipart/form-data" style="margin:0">
        ${csrfField(o.csrf)}
        <label class="pu-btn pu-btn-ghost pu-file-btn">${videoUrl ? 'Replace video' : 'Upload video'}
          <input type="file" name="video" accept="video/mp4,video/webm" class="pu-sr"
                 aria-label="Choose a background video"${describedBy(videoId, o.errors)}
                 onchange="var f=this.files[0],h=document.getElementById('${escapeHtml(videoId)}-hint');if(f&amp;&amp;f.size>20971520){this.value='';if(h)h.textContent='That video is larger than 20 MB. Shorten it or export it smaller.'}else{this.form.submit()}">
        </label>
        <noscript><button class="pu-btn" type="submit" style="margin-left:.5rem">Upload</button></noscript>
      </form>
      ${
        videoUrl
          ? `<form method="post" action="${action}/video/delete" style="margin:0">
        ${csrfField(o.csrf)}
        <button class="pu-btn-plain" type="submit">Remove</button>
      </form>`
          : ''
      }
    </div>
    <p class="pu-muted" id="${escapeHtml(videoId)}-hint" style="${hint}">MP4 (H.264) or WebM, up to 20&nbsp;MB. Plays silently on a loop behind the booking card. Guests who ask their device for less motion or less data see your background image or colour instead.</p>
    ${fieldError(videoId, o.errors)}
  </div>`
  const logo = `
  <div style="margin-top:1.25rem">
    <p class="db-group-title" style="font-weight:600;margin:0 0 .4rem">Logo</p>
    <div style="display:flex;gap:1rem;align-items:center;flex-wrap:wrap">
      ${logoUrl ? `<img src="${logoUrl}" alt="Current logo" height="40" style="height:40px;width:auto;max-width:160px;object-fit:contain;display:block;flex:none" loading="lazy">` : ''}
      <form method="post" action="${action}/logo" enctype="multipart/form-data" style="margin:0">
        ${csrfField(o.csrf)}
        <label class="pu-btn pu-btn-ghost pu-file-btn">${logoUrl ? 'Replace logo' : 'Upload logo'}
          <input type="file" name="logo" accept="image/png,image/jpeg,image/webp" class="pu-sr"
                 aria-label="Choose a logo" onchange="this.form.submit()"${describedBy(logoId, o.errors)}>
        </label>
        <noscript><button class="pu-btn" type="submit" style="margin-left:.5rem">Upload</button></noscript>
      </form>
      ${
        logoUrl
          ? `<form method="post" action="${action}/logo/delete" style="margin:0">
        ${csrfField(o.csrf)}
        <button class="pu-btn-plain" type="submit">Remove</button>
      </form>`
          : ''
      }
    </div>
    <p class="pu-muted" style="${hint}">PNG, JPEG or WebP, up to 5&nbsp;MB. Shown at the top of the booking card in its own proportions. A transparent PNG works best.</p>
    ${fieldError(logoId, o.errors)}
  </div>`
  const text = `
  <form method="post" action="${action}/text" style="margin-top:1.25rem">
    ${csrfField(o.csrf)}
    <p class="db-group-title" style="font-weight:600;margin:0">Font and welcome text</p>
    <div class="db-typeset">
      <div>
        <div class="db-type-preview db-enhanced"><button type="button" data-cycle="-1" aria-label="Previous font">←</button>
          <button type="button" data-cycle="1" aria-label="Try the next font">Aa</button>
          <button type="button" data-cycle="1" aria-label="Next font">→</button>
        </div>
        <div class="db-fonts db-enhanced" role="group" aria-label="Heading font">
          <button type="button" data-font-choice="">Theme font</button>
          ${LOOK_FONTS.map(f => `<button type="button" data-font-choice="${f.id}" title="${escapeHtml(f.feel)}"
             style="font-family:${escapeHtml(f.display)};font-weight:${f.displayWeight}">${escapeHtml(f.name)}</button>`).join('')}
        </div>
        <label for="${escapeHtml(fontFieldId)}" class="db-native">Font</label>
        <select id="${escapeHtml(fontFieldId)}" name="font" class="db-native" data-look-live${describedBy(fontFieldId, o.errors)}>
          <option value=""${fontId === '' ? ' selected' : ''}>${presetFont ? `From the look (${escapeHtml(presetFont.name)})` : 'Standard'}</option>
          ${LOOK_FONTS.map((f) => `<option value="${f.id}"${fontId === f.id ? ' selected' : ''}>${escapeHtml(f.name)} — ${escapeHtml(f.feel)}</option>`).join('\n          ')}
        </select>
        ${fieldError(fontFieldId, o.errors)}
        <p class="pu-muted" style="${hint}">Headings and names. All fonts are served from this site.</p>
        <label for="${escapeHtml(cornersId)}">Corners</label>
        <select id="${escapeHtml(cornersId)}" name="corners" data-look-live${describedBy(cornersId, o.errors)}>
          <option value=""${look?.corners ? '' : ' selected'}>${preset ? 'From the look' : 'Standard'}</option>
          ${LOOK_CORNERS.map((c) => `<option value="${c.id}"${look?.corners === c.id ? ' selected' : ''}>${c.name}</option>`).join('\n          ')}
        </select>
        ${fieldError(cornersId, o.errors)}
        <p class="pu-muted" style="${hint}">Buttons, times and the booking card.</p>
        <label for="${escapeHtml(schemeId)}">Style</label>
        <select id="${escapeHtml(schemeId)}" name="scheme" data-look-live${describedBy(schemeId, o.errors)}>
          <option value=""${look?.scheme ? '' : ' selected'}>Automatic</option>
          <option value="light"${look?.scheme === 'light' ? ' selected' : ''}>Light</option>
          <option value="dark"${look?.scheme === 'dark' ? ' selected' : ''}>Dark</option>
        </select>
        ${fieldError(schemeId, o.errors)}
        <p class="pu-muted" style="${hint}">${preset ? 'Ready-made looks keep their own style.' : 'Automatic follows each guest’s own light or dark setting.'}</p>
      </div>
      <div style="min-width:0">
        <label for="${escapeHtml(headlineId)}">Welcome headline</label>
        <input id="${escapeHtml(headlineId)}" name="headline" maxlength="${HEADLINE_MAX}" data-look-live placeholder=" "
               value="${escapeHtml(look?.headline ?? '')}"${describedBy(headlineId, o.errors)}>
        ${fieldError(headlineId, o.errors)}
        <p class="pu-muted" style="${hint}">Large, at the top of the booking page. Up to ${HEADLINE_MAX} characters.</p>
      </div>
    </div>
    <label for="${escapeHtml(noteId)}">Welcome note</label>
    <textarea id="${escapeHtml(noteId)}" name="note" maxlength="${NOTE_MAX}" rows="3" data-look-live placeholder=" "${describedBy(noteId, o.errors)}>${escapeHtml(look?.note ?? '')}</textarea>
    ${fieldError(noteId, o.errors)}
    <p class="pu-muted" style="${hint}">A short note under the headline. Plain text, up to ${NOTE_MAX} characters.</p>
    <div style="margin-top:.75rem"><button class="pu-btn pu-btn-ghost db-native" type="submit">Save font and welcome text</button></div>
  </form>`

  // A team may have several panels on the page. Only open its own errors.
  const errorFields: Record<LookGroup, string[]> = {
    preset: [presetId], colours: [`look-accent${o.suffix}`, `look-background${o.suffix}`],
    media: [imageId, videoId, `look-media${o.suffix}`], logo: [logoId], text: [fontFieldId, cornersId, schemeId, headlineId, noteId],
  }
  const expanded = o.editor ?? (Object.keys(errorFields) as LookGroup[]).find(id => errorFields[id].some(key => o.errors[key]))
  const group = (id: LookGroup, title: string, controls: string) => `
    <details${o.editor && id === 'media' ? ' id="background-media"' : ''} class="db-control" name="booking-design${escapeHtml(o.suffix)}"${expanded === id ? ' open' : ''}>
      <summary>${title}${appIcon('next', 16)}</summary>
      <div>${controls}</div>
    </details>`
  const content = `<div class="${o.editor ? 'db-design' : 'db-team-design'}">
        <div class="db-controls">
          ${group('preset', 'Themes', presets)}
          ${group('colours', 'Colours', colours)}
          ${group('media', 'Photo &amp; video', media)}
          ${group('logo', 'Logo', logo)}
          ${group('text', 'Font, style &amp; welcome', text)}
        </div>
        <div class="db-preview">${preview}</div>
      </div>`
  return `<div class="pu-look" id="look${escapeHtml(o.suffix)}" data-preview="${action}/preview"${o.focus ? ' data-focus="1"' : ''}>
  ${o.focus && o.notice ? notice(o.notice) : ''}
  ${content}
</div>`
}

export function settingsPage(d: SettingsPageData): string {
  const errors = d.errors ?? {}
  const slugValue = d.slugValue ?? d.user.slug
  const nameValue = d.nameValue ?? d.user.name
  const jobTitleValue = d.jobTitleValue ?? d.user.jobTitle ?? ''
  const companyValue = d.companyValue ?? d.user.company ?? ''
  const companyUrlValue = d.companyUrlValue ?? d.user.companyUrl ?? ''

  // The 15-minute rule, for the page to say so before a click (the routes enforce it).
  const recentSignIn = d.passkeys?.fresh !== false
  const section = d.section ?? (d.lookFocus ? 'appearance'
    : errors[DELETE_ERROR_KEY] || errors.passkey ? 'account'
    : errors.channel || errors.digest_hour || d.channelDraft ? 'notifications'
    : 'profile')
  const bookingUrl = `${trimSlash(d.baseUrl)}/${encodeURIComponent(d.user.slug)}`
  const design = lookOf(d.user)
  const preset = lookPreset(design?.preset)
  const cardStyle = [
    preset && `--pu-paper:${preset.card};--pu-text-primary:${preset.ink};--pu-text-secondary:${preset.soft}`,
    `--pu-green-fill:${parseHexColor(design?.accent) ?? preset?.accent ?? 'var(--pu-ink-950)'}`,
  ].filter(Boolean).join(';')
  const description = d.user.profileDescription ?? ''
  const cardChoices = (field: 'profile_card' | 'avatar_shape', title: string) => {
    const layout = field === 'profile_card'
    const options = layout ? PROFILE_CARDS : AVATAR_SHAPES
    const selected = (layout ? d.user.profileCard : d.user.avatarShape) ?? options[0]
    return `<fieldset class="db-choices">
      <legend>${title}</legend>
      <div>${options.map((id) => `<label>
        <input class="pu-sr" type="radio" name="${field}" value="${id}"${selected === id ? ' checked' : ''}>
        <span aria-hidden="true" class="db-choice db-choice-${id}">${layout ? '<i></i><i></i><i></i>' : '<b></b>'}</span>
        ${id[0]!.toUpperCase() + id.slice(1)}
      </label>`).join('')}</div>
      ${fieldError(field, errors)}
    </fieldset>`
  }
  const sections = [
    ['profile', 'Profile', 'person'],
    ['appearance', 'Appearance', 'brush'],
    ['notifications', 'Notifications', 'bell'],
    ['account', 'Account', 'admin'],
  ] as const
  // Postbacks can come from several nested paths. Link back to the canonical
  // GET there, and use local fragments elsewhere so switching keeps drafts.
  const path = d.notice || Object.keys(errors).length ? '/dashboard/settings' : ''
  const tabs = sections.map(([id, label, icon]) =>
    `<a href="${path}#${id}">${appIcon(icon, 17)}${label}</a>`,
  ).join('')
  const result = (id: typeof section) => d.notice && section === id ? notice(d.notice) : ''
  const pane = (id: typeof section) =>
    `class="db-pane" id="${id}" tabindex="-1"${section === id ? ' data-current' : ''}`

  return (
    shellTop(d, 'Settings', 'settings') +
    `<section class="db-settings" aria-label="Settings" data-section="${section}">
  <h1>Settings</h1>
  <nav class="db-tabs" aria-label="Settings sections">${tabs}</nav>
  <div ${pane('profile')}>
    ${result('profile')}
    <div class="db-profile-layout">
      <section class="pu-card" aria-label="Your profile">
        <h2>Your profile</h2>
        <p class="pu-muted">What guests see on your booking page and in emails.</p>
        <div class="db-photo">
          ${avatarHtml({ key: d.user.avatarKey, name: nameValue, size: 64, alt: '' })}
          <div>
            <div class="db-photo-actions">
              <form method="post" action="/dashboard/settings/avatar" enctype="multipart/form-data">
                ${csrfField(d.csrf)}
                <label class="pu-btn pu-btn-ghost pu-file-btn">Upload photo
                  <input type="file" name="avatar" accept="image/png,image/jpeg,image/webp" class="pu-sr"
                         aria-label="Choose a photo" onchange="this.form.submit()"${describedBy('avatar', errors)}>
                </label>
                <noscript><button class="pu-btn" type="submit" style="margin-top:.5rem">Upload</button></noscript>
              </form>
              ${
                d.user.avatarKey
                  ? `<form method="post" action="/dashboard/settings/avatar/delete">
                ${csrfField(d.csrf)}
                <button class="pu-btn-plain" type="submit">Remove</button>
              </form>`
                  : ''
              }
            </div>
            <p class="pu-muted">PNG, JPEG or WebP, up to 5&nbsp;MB</p>
            ${fieldError('avatar', errors)}
          </div>
        </div>
        <form method="post" action="/dashboard/settings/profile" class="db-profile-fields">
          ${csrfField(d.csrf)}
          <div>
            <label for="name">Name</label>
            <input id="name" name="name" required aria-required="true" maxlength="120"
                   placeholder="Your name, as guests will see it"
                   value="${escapeHtml(nameValue)}"${describedBy('name', errors)}>
            ${fieldError('name', errors)}
          </div>
          <div>
            <label for="job_title">Position <span class="db-optional">Optional</span></label>
            <input id="job_title" name="job_title" maxlength="120" placeholder=" "
                   value="${escapeHtml(jobTitleValue)}"${describedBy('job_title', errors)}>
            ${fieldError('job_title', errors)}
          </div>
          <div>
            <label for="company">Company <span class="db-optional">Optional</span></label>
            <input id="company" name="company" maxlength="120" placeholder=" "
                   value="${escapeHtml(companyValue)}"${describedBy('company', errors)}>
            ${fieldError('company', errors)}
          </div>
          <div>
            <label for="company_url">Company link</label>
            <input id="company_url" name="company_url" type="url" maxlength="200" placeholder="https://…"
                   value="${escapeHtml(companyUrlValue)}"${describedBy('company_url', errors)}>
            ${fieldError('company_url', errors)}
          </div>
          <div class="db-description">
            <label for="profile_description">Description</label>
            <textarea name="profile_description" id="profile_description" rows="3" maxlength="${PROFILE_DESCRIPTION_MAX}"
              placeholder="Introduce yourself and what you’d love to meet about."${describedBy('profile_description', errors)}>${escapeHtml(description)}</textarea>
            ${fieldError('profile_description', errors)}
            <span class="db-count" data-bio-count>${description.length} / ${PROFILE_DESCRIPTION_MAX}</span>
          </div>
          ${cardChoices('profile_card', 'Profile card')}
          ${cardChoices('avatar_shape', 'Photo shape')}
          <div class="db-profile-submit"><button class="pu-btn" type="submit">Save profile</button>
            <a class="db-jump" href="#card-preview">Preview card ↓</a>
          </div>
        </form>
      </section>
      <section class="pu-card db-identity" id="card-preview" tabindex="-1" aria-label="Your booking page">
        ${businessCardStyle(design)}
        <div class="db-card-preview" style="${escapeHtml(cardStyle)}">
          ${businessCard({ ...d.user, name: nameValue, jobTitle: jobTitleValue, company: companyValue, companyUrl: companyUrlValue }, design, 'settings')}
        </div>
        <div class="db-business-card">
          <div class="db-address">
            <span>${escapeHtml(bookingUrl.replace(/^https?:\/\//, ''))}</span>
            ${quickCopy(bookingUrl, 'your booking page')}
          </div>
          <div class="db-view-link"><a href="${escapeHtml(bookingUrl)}">View your booking page</a>${appIcon('preview', 15)}</div>
          <details id="booking-link"${d.slugValue !== undefined || errors.slug ? ' open' : ''}>
            <summary>Change booking link${appIcon('next', 16)}</summary>
            <div class="pu-callout pu-callout-warn" role="note">
              Changing your slug breaks every shared link and QR code. There is no
              redirect from <code>/${escapeHtml(d.user.slug)}</code>.
            </div>
            <form method="post" action="/dashboard/settings">
              ${csrfField(d.csrf)}
              <label for="slug">Slug</label>
              <input id="slug" name="slug" required aria-required="true" minlength="2" maxlength="40" pattern="[a-z0-9\\-]+" placeholder=" "
                     value="${escapeHtml(slugValue)}"${describedBy('slug', errors)}>
              ${fieldError('slug', errors)}
              <p class="pu-muted">Use 2&ndash;40 lowercase letters, numbers or hyphens.</p>
              <button class="pu-btn" type="submit">Save slug</button>
            </form>
          </details>
        </div>
      </section>
    </div>
  </div>
  <div ${pane('appearance')}>
    ${result('appearance')}
    <div class="pu-sr"><h2>Booking page look</h2></div>
    ${lookPickerAssets()}
    ${lookPanel({ csrf: d.csrf, action: '/dashboard/settings/look', fields: d.user, errors, suffix: '', editor: d.lookGroup ?? 'preset' })}
  </div>
  <div ${pane('notifications')}>
    ${result('notifications')}
    <section class="pu-card" aria-label="Morning digest">
      <h2>Morning digest</h2>
      <p class="pu-muted">Get your day&rsquo;s meetings by email. We skip days with no meetings.</p>
      <form method="post" action="/dashboard/settings/digest" class="db-digest">
        ${csrfField(d.csrf)}
        <div>
          <label for="digest_hour">Delivery time · ${escapeHtml(d.user.tz)}</label>
          <select id="digest_hour" name="digest_hour"${describedBy('digest_hour', errors)}>
            <option value="off"${d.user.digestHour == null ? ' selected' : ''}>Off</option>
            ${DIGEST_HOURS.map((h) => `<option value="${h}"${d.user.digestHour === h ? ' selected' : ''}>${String(h).padStart(2, '0')}:00</option>`).join('')}
          </select>
        </div>
        <button class="pu-btn" type="submit">Save digest</button>
      </form>
      ${fieldError('digest_hour', errors)}
    </section>
    <section class="pu-card" aria-label="Notifications">
      <h2>Chat notifications</h2>
      <p class="pu-muted">Send booking updates to Slack or Telegram. Manage team channels under <a href="/dashboard/teams">Teams</a>.</p>
      ${channelsPanel({ csrf: d.csrf, action: '/dashboard/notifications', channels: d.channels, errorKey: 'channel', errors, draft: d.channelDraft, idPrefix: 'ch' })}
    </section>
  </div>
  <div ${pane('account')}>
    ${result('account')}
    ${recentSignIn ? '' : reauthCallout('account', 'Downloading your data, deleting your account, adding or removing a passkey and ending all access each')}
    <section class="pu-card" aria-label="Sign-in sessions">
      <h2>Sign-in &amp; sessions</h2>
      <p>Signed in as <code>${escapeHtml(d.user.email)}</code><br>
        <span class="pu-muted">The sign-in address can&rsquo;t be changed here.</span></p>
      <p class="pu-muted" data-access-controls>Sign out everywhere ends every browser sign-in, this one included, but API keys and connected apps keep working until you revoke them under <a href="/dashboard/api-keys">API keys</a>, and removing a passkey stops it signing in without signing anyone out.</p>
      <form class="db-sessions" method="post" action="/logout/everywhere">
        ${csrfField(d.csrf)}
        <button class="pu-btn pu-btn-ghost" type="submit">Sign out everywhere</button>
        <span class="pu-muted">Includes this device.</span>
      </form>
      <form class="db-sessions" method="post" action="/dashboard/settings/end-all-access" style="margin-top:.75rem"
            onsubmit="return confirm('End all access? Every browser is signed out, and every API key and connected app stops working.')">
        ${csrfField(d.csrf)}
        <button class="pu-btn pu-btn-danger" type="submit">End all access</button>
        <span class="pu-muted">For emergencies: signs out every browser and turns off every API key and connected app at once. Your passkeys and email link still sign you back in.</span>
      </form>
    </section>
    ${d.passkeys ? passkeysSection({ csrf: d.csrf, tz: d.user.tz, panel: d.passkeys, errors }) : ''}
    ${accountDataSection({ csrf: d.csrf, email: d.user.email, errors, recentSignIn })}
  </div>
</section>` +
    shellBottom(d.brandName)
  )
}

// ---------------------------------------------------------------------------
// Guest manage page
// ---------------------------------------------------------------------------

export interface BookingDetailPageData {
  brandName: string
  booking: Booking
  /** Null when the event type has since been deleted; the booking still stands. */
  eventType: EventType | null
  host: User
  /**
   * The signed manage token from the query string. It is the credential
   * (ADR-0005 §4) and travels back on every form, which is also why these
   * forms carry no CSRF token: there is no session and no ambient authority to
   * forge, exactly as on the public booking page (ADR-0005 §5).
   */
  token: string
  /** What this token is allowed to do. A cancel link cannot reschedule. */
  /**
   * The token's real purpose. `manage` authorises BOTH actions and is the only
   * purpose the coordinator mints, so narrowing this type is what previously
   * hid the cancel form from every guest.
   */
  purpose: 'manage' | 'cancel' | 'reschedule'
  /** Times offered for a reschedule, when the guest picked a day. */
  slots?: Slot[]
  selectedDate?: string
  /** Set once the guest chose a time, so the page can ask for confirmation. */
  newStart?: number
  error?: string
  /** The look of the booking page this booking came from (core/domain/booking-look.ts). */
  look?: BookingLook | null
}

export function bookingDetailPage(d: BookingDetailPageData): string {
  const tz = d.booking.guestTimezone
  const when = formatInZone(d.booking.startUtc, tz, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
  const title = d.eventType?.title ?? 'Your booking'
  const cancelled = d.booking.status !== 'confirmed'
  const tokenField = `<input type="hidden" name="token" value="${escapeHtml(d.token)}">`

  return (
    shellHead({ title: `${title} · ${d.brandName}`, brandName: d.brandName, look: d.look ?? null }) +
    `<section class="pu-card" aria-label="Your booking">
  <p><span class="pu-badge"${cancelled ? ' style="background:var(--pu-paper-dim);color:var(--pu-ink-500)"' : ''}>${escapeHtml(statusLabel(d.booking))}</span></p>
  <h1>${escapeHtml(title)}</h1>
  <p>with ${escapeHtml(d.host.name || d.host.slug)}</p>
  <p class="pu-time"><strong>${escapeHtml(when)}</strong><br>
    <span class="pu-muted">${escapeHtml(tz)} (${escapeHtml(offsetLabel(d.booking.startUtc, tz))}) · ${
      Math.round((d.booking.endUtc - d.booking.startUtc) / 60000)
    } min</span></p>
  ${d.eventType ? `<p class="pu-muted">${escapeHtml(locationLabel(d.eventType))}</p>` : ''}
  ${d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : ''}
</section>` +
    (cancelled
      ? `<section class="pu-card" style="margin-top:1.5rem">
  <p class="pu-muted">This booking is no longer active, so there is nothing left to change.</p>
</section>`
      : rescheduleSection(d, tokenField) + cancelSection(d, tokenField)) +
    shellFoot()
  )
}

function statusLabel(b: Booking): string {
  switch (b.status) {
    case 'cancelled':
      return 'Cancelled'
    case 'rescheduled':
      return 'Moved'
    default:
      return 'Confirmed'
  }
}

function rescheduleSection(d: BookingDetailPageData, tokenField: string): string {
  // Same as cancelSection: 'manage' authorises this too.
  if (d.purpose !== 'reschedule' && d.purpose !== 'manage') {
    return `<section class="pu-card" style="margin-top:1.5rem" aria-label="Reschedule">
  <h2>Need a different time?</h2>
  <p class="pu-muted">Use the reschedule link in your confirmation email — this one only cancels.</p>
</section>`
  }

  const path = d.eventType
    ? `/booking/${encodeURIComponent(d.booking.id)}?token=${encodeURIComponent(d.token)}`
    : null
  if (!path) {
    return `<section class="pu-card" style="margin-top:1.5rem" aria-label="Reschedule">
  <h2>Reschedule</h2>
  <p class="pu-muted">This event type is no longer offered, so it cannot be rescheduled. Cancel and book again.</p>
</section>`
  }

  if (d.newStart !== undefined) {
    const when = formatInZone(d.newStart, d.booking.guestTimezone, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })
    return `<section class="pu-card" style="margin-top:1.5rem" aria-label="Confirm new time">
  <h2>Move to this time?</h2>
  <p class="pu-time"><strong>${escapeHtml(when)}</strong><br>
    <span class="pu-muted">${escapeHtml(d.booking.guestTimezone)}</span></p>
  <form method="post" action="/booking/${encodeURIComponent(d.booking.id)}/reschedule">
    ${tokenField}
    <input type="hidden" name="start" value="${d.newStart}">
    <div style="display:flex;gap:.75rem;flex-wrap:wrap">
      <button class="pu-btn" type="submit">Confirm new time</button>
      <a class="pu-btn pu-btn-ghost" href="${escapeHtml(path)}">Back</a>
    </div>
  </form>
</section>`
  }

  const date = d.selectedDate ?? localDateString(d.booking.startUtc, d.booking.guestTimezone)
  const slots = d.slots ?? []
  const list =
    slots.length === 0
      ? '<p class="pu-muted">No times available on this day.</p>'
      : `<div class="pu-slots">
    ${slots
      .map((s) => {
        const label = formatInZone(s.start, d.booking.guestTimezone, { hour: 'numeric', minute: '2-digit' })
        const href = `${path}&date=${encodeURIComponent(date)}&start=${s.start}`
        return `<a class="${slotStateClassName('available')}" href="${escapeHtml(href)}">
      <time datetime="${new Date(s.start).toISOString()}">${escapeHtml(label)}</time></a>`
      })
      .join('\n    ')}
  </div>`

  return `<section class="pu-card" style="margin-top:1.5rem" aria-label="Reschedule">
  <h2>Pick a new time</h2>
  <form method="get" action="/booking/${encodeURIComponent(d.booking.id)}">
    <input type="hidden" name="token" value="${escapeHtml(d.token)}">
    <label for="date">Day</label>
    <input id="date" name="date" type="date" value="${escapeHtml(date)}">
    <div style="margin-top:.75rem"><button class="pu-btn pu-btn-ghost" type="submit">Show times</button></div>
  </form>
  <p class="pu-muted" style="font-size:.8125rem;margin-top:1rem">
    Times in ${escapeHtml(d.booking.guestTimezone)}</p>
  ${list}
</section>`
}

function cancelSection(d: BookingDetailPageData, tokenField: string): string {
  // A 'manage' token authorises both actions, and it is the ONLY purpose the
  // coordinator mints. Refusing anything that is not literally 'cancel' left
  // every real guest looking at "use the cancel link in your email" — while
  // that email's cancel link is this same URL. The loop never terminated.
  if (d.purpose !== 'cancel' && d.purpose !== 'manage') {
    return `<section class="pu-card" style="margin-top:1.5rem" aria-label="Cancel">
  <h2>Need to cancel?</h2>
  <p class="pu-muted">Use the cancel link in your confirmation email — this one only reschedules.</p>
</section>`
  }
  return `<form class="pu-card" method="post" style="margin-top:1.5rem"
      action="/booking/${encodeURIComponent(d.booking.id)}/cancel">
  ${tokenField}
  <h2>Cancel this booking</h2>
  <p class="pu-muted">The host is notified and the time is released for someone else.</p>
  <button class="pu-btn pu-btn-danger" type="submit">Cancel booking</button>
</form>`
}

/** Shared "this link is not valid" page. Says nothing about why. */
export function manageLinkErrorPage(brandName: string, message: string): string {
  return (
    shellHead({ title: `Link not valid · ${brandName}`, brandName }) +
    `<section class="pu-card">
  <h1>This link is not valid</h1>
  <p class="pu-muted">${escapeHtml(message)}</p>
  <p class="pu-muted">Links expire, and rescheduling replaces the ones sent before it. The most recent
     confirmation email always has a working link.</p>
</section>` +
    shellFoot()
  )
}

// ---------------------------------------------------------------------------
// Host bookings — the list, one booking, and the host's reschedule picker
// ---------------------------------------------------------------------------

export interface BookingListRow {
  booking: Booking
  /** Resolved by the route; a deleted event type leaves "Meeting". */
  eventTitle: string
  /** The other attending hosts, named — empty for a personal booking. */
  coHostNames: string[]
}

/** Confirmed is the green dot; cancelled the danger ring; moved is neutral — the replacement carries the green. */
function statusBadge(b: Booking): string {
  const cls =
    b.status === 'confirmed'
      ? 'pu-badge pu-badge-dot'
      : b.status === 'cancelled'
        ? 'pu-badge pu-badge-dot pu-badge-danger'
        : 'pu-badge pu-badge-neutral'
  return `<span class="${cls}">${escapeHtml(statusLabel(b))}</span>`
}

export interface BookingParticipant {
  user: User
  /**
   * From the event type's current host settings (core/domain/hosts.ts).
   * Null when this person is no longer in the event type's host set —
   * they attend the booking, but the event type stopped naming them.
   */
  required: boolean | null
  /** In the booking's `hostUserIds`. */
  attends: boolean
}

export interface HostBookingPageData extends DashboardChrome {
  booking: Booking
  /** Null when the event type has since been deleted; the booking still stands. */
  eventType: EventType | null
  /** Link the title to the editor only when the route confirmed the user may edit it. */
  canEditEventType: boolean
  /** Set for a team-owned event type, so the page can say whose. */
  teamName: string | null
  participants: BookingParticipant[]
  /**
   * Whether this user may add or remove co-hosts: a team booking, and the
   * user attends it or manages the team. The route decides; the page
   * only draws the forms.
   */
  canChangeHosts: boolean
  /** Team members not yet attending, for the "Add a co-host" select. */
  addable: User[]
  now: number
  notice?: string
  error?: string
}

/** One sentence per refusal from `changeBookingHosts`, for the page. */
export function hostChangeFailureMessage(reason: HostChangeFailure): string {
  switch (reason) {
    case 'not_found':
      return 'That booking no longer exists.'
    case 'not_allowed':
      return 'You cannot change who hosts this booking.'
    case 'not_a_team_booking':
      return 'Only a team booking can have co-hosts.'
    case 'not_a_member':
      return 'That person is not a member of the team.'
    case 'not_bookable':
      return 'That person has no active Daybound plan, so they cannot host bookings. A paying team manager covers their team.'
    case 'already_host':
      return 'That person is already attending.'
    case 'not_host':
      return 'That person is not attending this booking.'
    case 'stale':
      return 'The participants changed while you were looking — this page is reloaded; check it and try again.'
    case 'last_host':
      return 'A booking needs at least one host. Add someone else before removing them.'
    case 'slot_taken':
      return 'That person is not free at this time.'
    case 'past':
      return 'This booking has already happened, so its hosts cannot change.'
  }
}

const LONG_WHEN: Intl.DateTimeFormatOptions = {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
}

/** "Wednesday, September 9, 11:40 PM – 12:10 AM" in one zone. */
function spanInZone(startUtc: number, endUtc: number, tz: string): string {
  const start = formatInZone(startUtc, tz, LONG_WHEN)
  const end = formatInZone(endUtc, tz, { hour: 'numeric', minute: '2-digit' })
  return `${start} – ${end}`
}

export function hostBookingPage(data: HostBookingPageData): string {
  const b = data.booking
  const d = { ...data, eventType: data.eventType && meetingFor(data.eventType, b) }
  const title = d.eventType?.title ?? 'Meeting'
  const confirmed = b.status === 'confirmed'
  const past = b.endUtc <= d.now
  const minutes = Math.round((b.endUtc - b.startUtc) / 60000)
  const path = `/dashboard/bookings/${encodeURIComponent(b.id)}`

  const heading =
    d.canEditEventType && d.eventType
      ? `<a href="/dashboard/event-types/${encodeURIComponent(d.eventType.id)}">${escapeHtml(title)}</a>`
      : escapeHtml(title)
  const synced = Object.keys(b.externalEventIds).length
  const syncState =
    synced === 0
      ? 'Not yet on a calendar'
      : synced === 1
        ? 'On 1 calendar'
        : `On ${synced} calendars`

  const location = d.eventType ? locationLabel(d.eventType) : null
  // Daybound: only http(s) becomes a link (a calendar provider's value today,
  // but never trust a stored URL's scheme in an href).
  const locationRow = b.conferenceUrl && /^https?:\/\//i.test(b.conferenceUrl)
    ? `<dd><a href="${escapeHtml(b.conferenceUrl)}" target="_blank" rel="noopener">${escapeHtml(b.conferenceUrl)}</a></dd>`
    : location
      ? `<dd>${escapeHtml(location)}</dd>`
      : ''

  const answers = Object.entries(b.answers)
  const questionLabels = new Map((d.eventType?.questions ?? []).map((q) => [q.id, q.label]))

  return (
    shellTop(d, title, 'events') +
    `<p class="pu-muted" style="margin:0 0 .5rem;font-size:.875rem"><a href="/dashboard#bookings">&larr; Bookings</a></p>
${d.notice ? notice(d.notice) : ''}
${d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : ''}
<div class="pu-grid" style="grid-template-columns:1fr">
  <section class="pu-card" aria-label="Booking">
    <div class="pu-card-title">
      <h1 style="margin:0">${heading}</h1>
      ${d.teamName ? `<span class="pu-badge pu-badge-neutral">${escapeHtml(d.teamName)}</span>` : ''}
      <span class="pu-card-title-action">${statusBadge(b)}</span>
    </div>
    <dl class="pu-booking-facts">
      <dt>When</dt>
      <dd><span class="pu-time">${escapeHtml(spanInZone(b.startUtc, b.endUtc, d.user.tz))}</span>
        <span class="pu-muted">${escapeHtml(d.user.tz)} (${escapeHtml(offsetLabel(b.startUtc, d.user.tz))}) · ${minutes} min</span></dd>
      ${
        b.guestTimezone !== d.user.tz
          ? `<dt>For the guest</dt>
      <dd><span class="pu-time">${escapeHtml(spanInZone(b.startUtc, b.endUtc, b.guestTimezone))}</span>
        <span class="pu-muted">${escapeHtml(b.guestTimezone)} (${escapeHtml(offsetLabel(b.startUtc, b.guestTimezone))})</span></dd>`
          : ''
      }
      ${locationRow ? `<dt>Where</dt>\n      ${locationRow}` : ''}
      <dt>Calendar</dt>
      <dd>${escapeHtml(syncState)}</dd>
    </dl>
  </section>

  <section class="pu-card" aria-label="Guest">
    <h2>Guest</h2>
    <p><strong>${escapeHtml(b.guestName)}</strong><br>
      ${guestsOf(b).map((g) => `<a href="mailto:${escapeHtml(g.email)}">${escapeHtml(g.email)}</a>`).join(', ')}</p>
    ${
      answers.length > 0
        ? `<dl class="pu-booking-facts">
      ${answers
        .map(
          ([id, value]) =>
            `<dt>${escapeHtml(questionLabels.get(id) ?? id)}</dt>\n      <dd>${escapeHtml(value)}</dd>`,
        )
        .join('\n      ')}
    </dl>`
        : ''
    }
  </section>

  ${participantsSection(d, path)}

  ${actionsSection(d, path, confirmed, past)}
</div>` +
    shellBottom(d.brandName)
  )
}

function participantsSection(d: HostBookingPageData, path: string): string {
  const attending = d.participants.filter((p) => p.attends)
  const rows = d.participants
    .map((p) => {
      const name = p.user.name || p.user.slug
      const you = p.user.id === d.user.id ? ' <span class="pu-muted">(you)</span>' : ''
      const mode =
        p.required === null
          ? ''
          : `<span class="pu-badge pu-badge-neutral">${p.required ? 'Required' : 'Optional'}</span>`
      const attends = p.attends
        ? '<span class="pu-badge pu-badge-dot">Attending</span>'
        : '<span class="pu-muted" style="font-size:.8125rem">Not on this one</span>'
      // The last attending host cannot be removed — the booking would have
      // nobody — so the button is not drawn for them. The domain refuses it
      // too; hiding the control just spares the host a pointless error.
      const remove =
        d.canChangeHosts && p.attends && attending.length > 1
          ? `<form method="post" action="${path}/hosts/${encodeURIComponent(p.user.id)}/remove" class="pu-participant-action">
          ${csrfField(d.csrf)}
          <button class="pu-btn pu-btn-ghost pu-btn-ghost-danger" type="submit">Remove</button>
        </form>`
          : ''
      return `<li class="pu-participant">
        ${avatarHtml({ key: p.user.avatarKey, name, size: 32 })}
        <span class="pu-participant-name"><strong>${escapeHtml(name)}</strong>${you}<br>
          <span class="pu-muted" style="font-size:.8125rem">${escapeHtml(p.user.email)}</span></span>
        <span class="pu-participant-badges">${mode} ${attends}</span>
        ${remove}
      </li>`
    })
    .join('\n      ')

  const add =
    d.canChangeHosts && d.addable.length > 0
      ? `<form method="post" action="${path}/hosts/add" class="pu-add-cohost">
      ${csrfField(d.csrf)}
      <div class="pu-add-cohost-row">
        <div><label for="cohost">Add a co-host</label>
        <select id="cohost" name="userId" required>
          <option value="">Choose a team member</option>
          ${d.addable
            .map((u) => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.name || u.slug)}</option>`)
            .join('\n          ')}
        </select></div>
        <button class="pu-btn pu-btn-ghost" type="submit">Add</button>
      </div>
    </form>`
      : ''

  return `<section class="pu-card" aria-label="Participants">
    <h2>Participants</h2>
    <ul class="pu-participants">
      ${rows}
    </ul>
    ${add}
  </section>`
}

function actionsSection(d: HostBookingPageData, path: string, confirmed: boolean, past: boolean): string {
  if (!confirmed) {
    return `<section class="pu-card" aria-label="Actions">
    <p class="pu-muted">This booking is ${d.booking.status === 'cancelled' ? 'cancelled' : 'moved'}, so there is nothing left to change.${
      d.booking.rescheduledTo
        ? ` <a href="/dashboard/bookings/${encodeURIComponent(d.booking.rescheduledTo)}">See the new time.</a>`
        : ''
    }</p>
  </section>`
  }
  if (past) {
    return `<section class="pu-card" aria-label="Actions">
    <p class="pu-muted">This meeting has already happened, so it can no longer be moved or cancelled.</p>
  </section>`
  }
  // Only the guest is mailed about a host's cancellation, so the prompt
  // says so — and the note is addressed to them, not filed as a reason.
  return `<section class="pu-card" aria-label="Actions">
    <h2>Change this booking</h2>
    <p><a class="pu-btn" href="${path}/reschedule">Reschedule</a></p>
    <form method="post" action="${path}/cancel" class="pu-cancel-form"
          onsubmit="return confirm('Cancel this booking? The guest will be emailed.')">
      ${csrfField(d.csrf)}
      <label for="note">Note to the guest <span class="db-optional">Optional</span></label>
      <textarea id="note" name="note" rows="3" maxlength="500" placeholder="Something came up — sorry for the short notice."></textarea>
      <p class="pu-help">Sent to ${escapeHtml(d.booking.guestName)} with the cancellation. The time is released.</p>
      <button class="pu-btn pu-btn-ghost pu-btn-ghost-danger" type="submit">Cancel booking</button>
    </form>
  </section>`
}

export interface HostReschedulePageData extends DashboardChrome {
  booking: Booking
  eventType: EventType | null
  /** Slots grouped by host-local day, in order. Absent when `blocked` is set. */
  days?: Array<{ date: string; slots: Slot[] }>
  /** Why the booking cannot be moved, when it cannot. */
  blocked?: string
  /** The time the host picked, awaiting confirmation. */
  newStart?: number
  error?: string
}

/**
 * The host's picker: the next two weeks of the event type's slots, in the
 * HOST's zone (the guest's is shown on the confirm step). Every slot is a
 * link to `?start=`, and the confirm step is a form — the same two-step
 * shape as the guest's picker, so a misclick on a slot moves nothing.
 */
export function hostReschedulePage(d: HostReschedulePageData): string {
  const b = d.booking
  const title = d.eventType?.title ?? 'Meeting'
  const path = `/dashboard/bookings/${encodeURIComponent(b.id)}`
  const tz = d.user.tz

  let body: string
  if (d.blocked) {
    body = `<section class="pu-card"><p class="pu-muted">${escapeHtml(d.blocked)}</p>
  <p><a class="pu-btn pu-btn-ghost" href="${path}">Back to the booking</a></p></section>`
  } else if (d.newStart !== undefined) {
    const end = d.newStart + (b.endUtc - b.startUtc)
    body = `<section class="pu-card" aria-label="Confirm new time">
  <h2>Move to this time?</h2>
  <dl class="pu-booking-facts">
    <dt>New time</dt>
    <dd><span class="pu-time">${escapeHtml(spanInZone(d.newStart, end, tz))}</span>
      <span class="pu-muted">${escapeHtml(tz)}</span></dd>
    ${
      b.guestTimezone !== tz
        ? `<dt>For the guest</dt>
    <dd><span class="pu-time">${escapeHtml(spanInZone(d.newStart, end, b.guestTimezone))}</span>
      <span class="pu-muted">${escapeHtml(b.guestTimezone)}</span></dd>`
        : ''
    }
    <dt>Was</dt>
    <dd><span class="pu-time" style="text-decoration:line-through">${escapeHtml(spanInZone(b.startUtc, b.endUtc, tz))}</span></dd>
  </dl>
  <form method="post" action="${path}/reschedule">
    ${csrfField(d.csrf)}
    <input type="hidden" name="start" value="${d.newStart}">
    <p class="pu-help">${escapeHtml(b.guestName)} is emailed the new time; their calendar invite is updated.</p>
    <div style="display:flex;gap:.75rem;flex-wrap:wrap">
      <button class="pu-btn" type="submit">Move booking</button>
      <a class="pu-btn pu-btn-ghost" href="${path}/reschedule">Pick another</a>
    </div>
  </form>
</section>`
  } else {
    const days = d.days ?? []
    const groups =
      days.length === 0
        ? '<p class="pu-muted">No open times in the next two weeks. Check your availability, or free a slot first.</p>'
        : days
            .map((day) => {
              const heading = formatInZone(day.slots[0]!.start, tz, { weekday: 'long', month: 'long', day: 'numeric' })
              const slots = day.slots
                .map((s) => {
                  const label = formatInZone(s.start, tz, { hour: 'numeric', minute: '2-digit' })
                  return `<a class="${slotStateClassName('available')}" href="${path}/reschedule?start=${s.start}">
        <time datetime="${new Date(s.start).toISOString()}">${escapeHtml(label)}</time></a>`
                })
                .join('\n      ')
              return `<h3 class="pu-day-heading">${escapeHtml(heading)}</h3>
    <div class="pu-slots">
      ${slots}
    </div>`
            })
            .join('\n    ')
    body = `<section class="pu-card" aria-label="Pick a new time">
  <p class="pu-muted" style="font-size:.8125rem">Currently <span class="pu-time">${escapeHtml(spanInZone(b.startUtc, b.endUtc, tz))}</span> · times in ${escapeHtml(tz)} (${escapeHtml(offsetLabel(Date.now(), tz))})</p>
  ${d.error ? `<p class="pu-err" role="alert">${escapeHtml(d.error)}</p>` : ''}
    ${groups}
</section>`
  }

  return (
    shellTop(d, `Reschedule · ${title}`, 'events') +
    `<p class="pu-muted" style="margin:0 0 .5rem;font-size:.875rem"><a href="${path}">&larr; ${escapeHtml(title)} with ${escapeHtml(b.guestName)}</a></p>
<h1>Reschedule</h1>
${body}` +
    shellBottom(d.brandName)
  )
}

// ---------------------------------------------------------------------------
// Text formats — rendered and parsed side by side, on purpose
// ---------------------------------------------------------------------------

function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function timeToMinutes(value: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  // 24:00 is accepted as "end of day" — it is the only way to express a window
  // that runs to midnight without an off-by-one at the boundary.
  if (h > 24 || min > 59 || (h === 24 && min !== 0)) return null
  return h * 60 + min
}

export function formatWindows(windows: DayWindow[]): string {
  return windows.map((w) => `${minutesToTime(w.startMinute)}-${minutesToTime(w.endMinute)}`).join(', ')
}

/**
 * `09:00-12:00, 13:00-17:00` → windows. Null on anything malformed.
 *
 * Rejects rather than repairs: silently dropping an unparseable range would
 * make a host believe they are bookable when they are not.
 */
export function parseWindows(value: string): DayWindow[] | null {
  const trimmed = value.trim()
  if (trimmed === '') return []
  const out: DayWindow[] = []
  for (const part of trimmed.split(',')) {
    const [rawStart, rawEnd, ...rest] = part.split('-')
    if (rawStart === undefined || rawEnd === undefined || rest.length > 0) return null
    const start = timeToMinutes(rawStart)
    const end = timeToMinutes(rawEnd)
    if (start === null || end === null || end <= start) return null
    // Snap INWARD to the 5-minute bucket grid: start up, end down. A window
    // beginning at 09:07 would anchor the slot grid off-grid, which lets two
    // adjacent offered slots claim the same bucket and 409 each other
    // (ADR-0004 §4). Snapping inward can never widen availability beyond what
    // the host typed.
    const snappedStart = Math.ceil(start / 5) * 5
    const snappedEnd = Math.floor(end / 5) * 5
    if (snappedEnd <= snappedStart) return null
    out.push({ startMinute: snappedStart, endMinute: snappedEnd })
  }
  return out.sort((a, b) => a.startMinute - b.startMinute)
}

export function formatOverrides(overrides: DateOverride[]): string {
  return overrides
    .map((o) => (o.windows.length === 0 ? o.date : `${o.date} ${formatWindows(o.windows)}`))
    .join('\n')
}

/**
 * One override per line: `YYYY-MM-DD` alone is a day off. Null on malformed
 * input, including a date that does not exist (2026-02-30): stored, it would
 * match no day, so the host's day off would silently never happen.
 */
export function parseOverrides(text: string): DateOverride[] | null {
  const out: DateOverride[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (line === '') continue
    const date = line.slice(0, 10)
    if (parseLocalDate(date) === null) return null
    const windows = parseWindows(line.slice(10))
    if (windows === null) return null
    out.push({ date, windows })
  }
  return out
}

const QUESTION_TYPES: readonly EventTypeQuestion['type'][] = ['text', 'textarea', 'select']

export function formatQuestions(questions: EventTypeQuestion[]): string {
  return questions
    .map((q) => {
      const base = `${q.label} | ${q.type} | ${q.required ? 'required' : 'optional'}`
      return q.type === 'select' && q.options && q.options.length > 0
        ? `${base} | ${q.options.join(', ')}`
        : base
    })
    .join('\n')
}

/** Which line of the questions box could not be read, and why. */
export interface QuestionsParseError {
  /** 1-based, counting blank lines too, so it matches what the host sees in the box. */
  line: number
  text: string
  reason: string
}

/**
 * `Label | type | required | a, b` per line. Null on malformed input; see
 * `questionsParseError` for the message that names the line.
 *
 * The id is derived from the label rather than kept hidden in the form: this
 * editor has no client JS to carry ids around, and a stable derivation gives
 * the same id back for an unchanged label. Renaming a question therefore
 * changes its id and orphans answers already stored under the old one — which
 * is the honest outcome, since a renamed question is usually a different
 * question.
 */
export function parseQuestions(text: string): EventTypeQuestion[] | null {
  const result = parseQuestionLines(text)
  return Array.isArray(result) ? result : null
}

/**
 * The form message for a questions box that did not parse — quoting the
 * offending line, because "check the format" against ten lines of text sends
 * the host back to re-read all ten. Null when the text parses.
 */
export function questionsParseError(text: string): string | null {
  const result = parseQuestionLines(text)
  if (Array.isArray(result)) return null
  return `Line ${result.line} ("${result.text}"): ${result.reason}`
}

function parseQuestionLines(text: string): EventTypeQuestion[] | QuestionsParseError {
  const out: EventTypeQuestion[] = []
  const seen = new Set<string>()
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = (lines[i] ?? '').trim()
    if (line === '') continue
    const fail = (reason: string): QuestionsParseError => ({ line: i + 1, text: line, reason })
    const parts = line.split('|').map((p) => p.trim())
    const label = parts[0] ?? ''
    if (label === '') return fail('the label before the first | is missing')
    if (label.length > 200) return fail('the label is over 200 characters')

    const type = (parts[1] ?? 'text') as EventTypeQuestion['type']
    if (!QUESTION_TYPES.includes(type)) return fail(`the type must be text, textarea or select, not "${type}"`)

    const requiredWord = (parts[2] ?? 'optional').toLowerCase()
    if (requiredWord !== 'required' && requiredWord !== 'optional') {
      return fail(`the third part must be required or optional, not "${parts[2]}"`)
    }

    const options = (parts[3] ?? '')
      .split(',')
      .map((o) => o.trim())
      .filter((o) => o !== '')
    if (type === 'select' && options.length === 0) return fail('a select needs its options after a fourth |, separated by commas')

    let id = slugify(label)
    if (id === '') return fail('the label needs at least one letter or number')
    // Two questions with the same label would otherwise share an id, and the
    // second answer would overwrite the first.
    let n = 2
    while (seen.has(id)) id = `${slugify(label)}-${n++}`
    seen.add(id)

    const question: EventTypeQuestion = { id, label, type, required: requiredWord === 'required' }
    if (type === 'select') question.options = options
    out.push(question)
  }
  return out
}

export { slugify }

function trimSlash(url: string): string {
  return url.endsWith('/') ? url.slice(0, -1) : url
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export interface AdminPageData extends DashboardChrome {
  /** Every user on the instance, oldest first. */
  allUsers: User[]
  /**
   * The signup policy as stored/effective, in SIGNUPS env syntax
   * ('open' | 'closed' | comma list), plus whether the env var pins it —
   * a pinned policy renders read-only, because silently out-ranking an
   * operator's wrangler config from a web form is how two people each
   * believe they control the same setting.
   */
  signups: { value: string; pinnedByEnv: boolean }
  /** The instance's company logo (an `instance_settings` pair), or null when none is set. */
  companyLogo: CompanyLogo | null
  /** What `/` is on this instance, and the event types an admin may put on it (core/domain/home.ts). */
  home: HomeSettings
  /** The edge's view of the last fourteen days (adapters/insights/zone-analytics.ts): null = not configured or unavailable. */
  traffic: ZoneTraffic | null
  trafficConfigured: boolean
  homeChoices: Array<{ id: string; title: string; ownerName: string; path: string }>
  errors?: Record<string, string>
  notice?: string
}

/**
 * The homepage section of the Admin page: the mode, and — for the index —
 * its title, intro and the booking links, picked from every active event
 * type on the instance in one list, so an admin sees the whole offer.
 */
function homepageForm(d: AdminPageData, errors: Record<string, string>): string {
  const h = d.home
  const order = new Map(h.eventTypeIds.map((id, i) => [id, i + 1]))
  const row = (style: string) => `display:flex;gap:.5rem;align-items:flex-start;font-weight:400;${style}`
  // The picked links first, in their saved order, then the rest: a browser
  // posts checked boxes in DOM order, so the DOM order IS the order that
  // will be saved — a re-save without changes must not reshuffle the page
  // (caught by review), and a newly ticked link lands at the end.
  const sorted = [...d.homeChoices].sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity))
  const choices = sorted
    .map((c) => {
      const n = order.get(c.id)
      return `<div style="display:grid;grid-template-columns:1.6rem 1fr auto;gap:.5rem;align-items:start;margin:.4rem 0">
        <span class="pu-muted" style="font-size:.8125rem;line-height:1.5;text-align:right">${n ? `${n}.` : ''}</span>
        <label style="${row('margin:0')}">
          <input type="checkbox" name="event_types" value="${escapeHtml(c.id)}"${n ? ' checked' : ''} style="margin-top:.2rem">
          <span>${escapeHtml(c.title)} <span class="pu-muted">— ${escapeHtml(c.ownerName)} · <code>${escapeHtml(c.path)}</code></span></span>
        </label>
        <label style="${row('margin:0;font-size:.8125rem;white-space:nowrap')}" title="Shown large at the top of the page">
          <input type="radio" name="home_featured" value="${escapeHtml(c.id)}"${h.featuredId === c.id ? ' checked' : ''} style="margin-top:.15rem"> Featured
        </label>
      </div>`
    })
    .join('')
  return `<form method="post" action="/dashboard/admin/homepage">
    ${csrfField(d.csrf)}
    <fieldset style="border:0;padding:0;margin:0 0 1rem">
      <legend style="font-weight:600;margin-bottom:.35rem">Show</legend>
      <label style="${row('margin:.25rem 0')}"><input type="radio" name="home_mode" value="landing"${h.mode === 'landing' ? ' checked' : ''} style="margin-top:.2rem"><span><strong>The ${escapeHtml(d.brandName)} landing</strong> <span class="pu-muted">— the product page and the docs</span></span></label>
      <label style="${row('margin:.25rem 0')}"><input type="radio" name="home_mode" value="index"${h.mode === 'index' ? ' checked' : ''} style="margin-top:.2rem"><span><strong>This instance</strong> <span class="pu-muted">— your company logo, a title and intro, your site and contact, and the booking links below</span></span></label>
    </fieldset>
    <div class="pu-grid" style="grid-template-columns:repeat(auto-fit,minmax(14rem,1fr));gap:0 1rem">
      <div>
        <label for="home-title">Title</label>
        <input id="home-title" name="title" maxlength="${HOME_TITLE_MAX}" value="${escapeHtml(h.title)}" placeholder="${escapeHtml(d.brandName)}"${describedBy('home-title', errors)}>
        ${fieldError('home-title', errors)}
      </div>
      <div>
        <label for="home-website">Website</label>
        <input id="home-website" name="website" type="url" inputmode="url" maxlength="200" value="${escapeHtml(h.website)}" placeholder="https://example.com"${describedBy('home-website', errors)}>
        ${fieldError('home-website', errors)}
      </div>
      <div>
        <label for="home-contact">Contact email</label>
        <input id="home-contact" name="contact_email" type="email" maxlength="254" value="${escapeHtml(h.contactEmail)}" placeholder="hello@example.com"${describedBy('home-contact', errors)}>
        ${fieldError('home-contact', errors)}
      </div>
    </div>
    <label for="home-intro">Intro</label>
    <textarea id="home-intro" name="intro" rows="4" maxlength="${HOME_INTRO_MAX}" placeholder="A sentence or two about who you are and what these meetings are for. Blank line between paragraphs; links and addresses become clickable."${describedBy('home-intro', errors)}>${escapeHtml(h.intro)}</textarea>
    ${fieldError('home-intro', errors)}
    <p style="font-weight:600;margin:1rem 0 .25rem">Booking links <span class="pu-muted" style="font-weight:400">— shown in the order ticked; one can be featured at the top</span></p>
    ${choices || '<p class="pu-muted">No active event types on this instance yet.</p>'}
    ${d.homeChoices.length > 0 ? `<label style="${row('margin:.4rem 0 0;font-size:.8125rem')}"><input type="radio" name="home_featured" value=""${h.featuredId === null ? ' checked' : ''} style="margin-top:.15rem"> No featured meeting</label>` : ''}
    <div style="margin-top:.9rem"><button class="pu-btn" type="submit">Save homepage</button></div>
  </form>`
}

/**
 * What Cloudflare's edge saw: every browser request to this host, crawlers
 * and all — which is why it sits on Admin next to the instance's other
 * plumbing rather than on Insights, whose numbers are people.
 */
function trafficSection(d: AdminPageData): string {
  if (!d.trafficConfigured) {
    return `<p class="pu-muted">Cloudflare's view of this host's traffic — requests per day, top paths, countries, user agents. Set <code>CLOUDFLARE_ZONE_ID</code> in <code>[vars]</code> (and a token with <em>Zone Analytics: Read</em>, or reuse <code>INSIGHTS_API_TOKEN</code>) — see <a href="/docs/self-hosting">self-hosting</a>.</p>`
  }
  const t = d.traffic
  if (!t) return `<p class="pu-muted">Cloudflare did not answer just now. The reason is in the Worker's log.</p>`
  const max = Math.max(1, ...t.days.map((x) => x.requests))
  const W = 720
  const H = 80
  const bw = t.days.length > 0 ? W / t.days.length : W
  const bars = t.days
    .map((x, i) => `<g><title>${x.day}: ${x.requests.toLocaleString('en-US')}</title><rect class="pu-ins-bar-booked" x="${(i * bw + 1).toFixed(1)}" y="${(H - (x.requests / max) * (H - 4)).toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${((x.requests / max) * (H - 4)).toFixed(1)}"/></g>`)
    .join('')
  // Paths break anywhere (they are one long token); agents are clipped with
  // an ellipsis and carry the whole string in a title, since a wrapped
  // user-agent is three lines of noise.
  const list = (rows: Array<[string, number]>, mode: 'path' | 'plain' | 'clip') =>
    rows.length === 0
      ? '<p class="pu-muted">—</p>'
      : `<table class="pu-dash-table" style="min-width:0;table-layout:fixed"><tbody>${rows
          .map(([k, v]) => {
            const cell =
              mode === 'path'
                ? `<td class="pu-time" style="word-break:break-all">${escapeHtml(k)}</td>`
                : mode === 'clip'
                  ? `<td style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${escapeHtml(k)}">${escapeHtml(k)}</td>`
                  : `<td>${escapeHtml(k)}</td>`
            return `<tr>${cell}<td class="pu-num" style="width:5.5rem">${v.toLocaleString('en-US')}</td></tr>`
          })
          .join('')}</tbody></table>`
  return `<p class="pu-muted" style="margin-top:0">Every browser request Cloudflare served for this host, crawlers included, ${escapeHtml(t.since)} → ${escapeHtml(t.until)}. People-only numbers are on <a href="/dashboard#insights">Insights</a>.</p>
  <p style="margin:.25rem 0 .5rem"><span class="pu-ins-kpi-value">${t.total.toLocaleString('en-US')}</span> <span class="pu-muted">requests in 14 days</span></p>
  <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Requests per day" style="display:block;width:100%;height:80px">${bars}</svg>
  <div class="pu-grid" style="grid-template-columns:repeat(auto-fit,minmax(16rem,1fr));gap:1rem;margin-top:1rem">
    <div><h3 style="margin:0 0 .35rem;font-size:.9375rem">Top paths</h3>${list(t.paths.map((p) => [p.path, p.requests]), 'path')}</div>
    <div><h3 style="margin:0 0 .35rem;font-size:.9375rem">Countries</h3>${list(t.countries.map((c) => [c.country, c.requests]), 'plain')}</div>
    <div><h3 style="margin:0 0 .35rem;font-size:.9375rem">User agents</h3>${list(t.agents.map((a) => [a.agent, a.requests]), 'clip')}</div>
  </div>`
}

export function adminPage(d: AdminPageData): string {
  const errors = d.errors ?? {}
  const parsedMode = d.signups.value === 'closed' ? 'closed' : d.signups.value === 'open' || d.signups.value === '' ? 'open' : 'allowlist'
  const allowlistValue = parsedMode === 'allowlist' ? d.signups.value : ''

  const admins = d.allUsers.filter((u) => u.role === 'admin').length
  const rows = d.allUsers
    .map((u) => {
      const isSelf = u.id === d.user.id
      const lastAdmin = u.role === 'admin' && admins <= 1
      // The last admin gets no demote button at all — the server enforces it
      // too, but offering a button that can only fail is UI lying.
      const action = lastAdmin
        ? '<span class="pu-muted">Last admin</span>'
        : `<form method="post" action="/dashboard/admin/users/${encodeURIComponent(u.id)}/role" style="margin:0">
            ${csrfField(d.csrf)}
            <input type="hidden" name="role" value="${u.role === 'admin' ? 'member' : 'admin'}">
            <button class="pu-btn pu-btn-ghost" type="submit" style="padding:.3rem .6rem;font-size:.8125rem;white-space:nowrap">
              ${u.role === 'admin' ? 'Remove admin' : 'Make admin'}</button>
          </form>`
      return `<tr>
        <td>${escapeHtml(u.name || u.slug)}${isSelf ? ' <span class="pu-muted">(you)</span>' : ''}<br>
          <span class="pu-muted" style="font-size:.8125rem">${escapeHtml(u.email)}</span></td>
        <td class="pu-time" style="white-space:nowrap">/${escapeHtml(u.slug)}</td>
        <td>${u.role === 'admin' ? '<span class="pu-badge">Admin</span>' : '<span class="pu-muted">Member</span>'}</td>
        <td>${action}</td>
      </tr>`
    })
    .join('\n')

  const signupsBody = d.signups.pinnedByEnv
    ? `<p class="pu-muted">Pinned to <code>${escapeHtml(d.signups.value)}</code> by the <code>SIGNUPS</code>
        variable on this deployment. Remove that variable to manage sign-ups from here.</p>`
    : `<form method="post" action="/dashboard/admin/signups">
    ${csrfField(d.csrf)}
    <label style="display:flex;align-items:baseline;gap:.5rem;font-weight:400;margin:.5rem 0 0">
      <input type="radio" name="mode" value="open"${parsedMode === 'open' ? ' checked' : ''} style="width:auto">
      <span><strong>Open</strong> — anyone who reaches the sign-in page can create an account</span>
    </label>
    <label style="display:flex;align-items:baseline;gap:.5rem;font-weight:400;margin:.5rem 0 0">
      <input type="radio" name="mode" value="closed"${parsedMode === 'closed' ? ' checked' : ''} style="width:auto">
      <span><strong>Closed</strong> — existing users only; nobody new can register<br>
        <span class="pu-muted" style="font-size:.8125rem">To add someone later, switch to Allowlist and enter their email.</span></span>
    </label>
    <label style="display:flex;align-items:baseline;gap:.5rem;font-weight:400;margin:.5rem 0 0">
      <input type="radio" name="mode" value="allowlist"${parsedMode === 'allowlist' ? ' checked' : ''} style="width:auto">
      <span><strong>Allowlist</strong> — only these emails and <code>@domains</code>:</span>
    </label>
    <input name="allowlist" value="${escapeHtml(allowlistValue)}" placeholder="jo@acme.com, @acme.com"
           style="margin-top:.5rem"${describedBy('allowlist', errors)}>
    ${fieldError('allowlist', errors)}
    <div style="margin-top:1.25rem"><button class="pu-btn" type="submit">Save sign-up policy</button></div>
  </form>`

  return (
    shellTop(d, 'Admin', 'admin') +
    (d.notice ? notice(d.notice) : '') +
    // Title and lede above the cards, same shape as Settings, Calendars and
    // API keys — an <h1> inside the sign-ups card made it read as that
    // card's heading. The table keeps an inline width floor as a fallback
    // for the shared .pu-dash-table rule: on a phone the wrapper scrolls
    // rather than squeezing four columns into one-word-per-line cells.
    `<section aria-label="Admin">
  <h1>Admin</h1>
  <p class="pu-muted">Who may join this instance, and who runs it.</p>
<section class="pu-card" aria-label="Sign-ups" style="margin-bottom:1.25rem">
  <h2>Sign-ups</h2>
  <p class="pu-muted">Who may create an account on this instance. Existing users always sign in.</p>
  ${signupsBody}
</section>
<section class="pu-card" aria-label="Company logo" style="margin-bottom:1.25rem">
  <h2>Company logo</h2>
  <p class="pu-muted">Heads every team booking page and its social card. An event type with a logo of its own keeps that; personal pages keep the host's photo.</p>
  ${logoPanel({ csrf: d.csrf, action: '/dashboard/admin/logo', key: d.companyLogo?.key ?? null, shape: d.companyLogo?.shape ?? null, name: d.brandName, errorKey: 'company-logo', errors, hint: 'A wordmark reads best in its own proportions.' })}
</section>
<section class="pu-card" aria-label="Traffic" style="margin-bottom:1.25rem">
  <h2>Traffic</h2>
  ${trafficSection(d)}
</section>
<section class="pu-card" aria-label="Homepage" style="margin-bottom:1.25rem">
  <h2>Homepage</h2>
  <p class="pu-muted">What a visitor sees at <code>/</code> on this instance.</p>
  ${homepageForm(d, errors)}
</section>
<section class="pu-card" aria-label="Users">
  <h2>Users</h2>
  ${fieldError('role', errors)}
  <div class="pu-docs-table-wrap"><table class="pu-dash-table" style="width:100%;min-width:30rem">
    <thead><tr><th scope="col" style="text-align:left">User</th><th scope="col" style="text-align:left">Booking page</th>
      <th scope="col" style="text-align:left">Role</th><th scope="col" style="text-align:left"><span class="pu-sr">Actions</span></th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>
</section>
</section>` +
    shellBottom(d.brandName)
  )
}

/** The dashboard shell, for pages that live in their own module (pages/insights.ts). */
export const dashboardShell = { top: shellTop, bottom: shellBottom }

/** Apps that signed in with OAuth, each with a Disconnect. Nothing when there are none. */
function connectedApps(d: ApiKeysPageData): string {
  const apps = d.apps ?? []
  if (apps.length === 0) return ''
  const rows = apps.map((g) => {
    const since = formatInZone(g.createdAt, d.user.tz, { month: 'short', day: 'numeric', year: 'numeric' })
    const used = g.lastUsedAt === null ? 'not used yet' : `last used ${formatInZone(g.lastUsedAt, d.user.tz, { month: 'short', day: 'numeric' })}`
    const access = g.scopes.includes('write') ? 'read and change' : 'read only'
    const prompt = `Disconnect ${g.clientName}? It stops working at once.`
    return `<li class="pu-card" style="display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap">
        <div>
          <strong>${escapeHtml(g.clientName)}</strong><br>
          <span class="pu-muted">${escapeHtml(access)} · connected ${escapeHtml(since)} · ${escapeHtml(used)}</span>
        </div>
        <form method="post" action="/dashboard/api-keys/apps/${encodeURIComponent(g.id)}/delete" style="margin:0"
              onsubmit="return confirm(${escapeHtml(JSON.stringify(prompt))})">
          ${csrfField(d.csrf)}
          <button class="pu-btn pu-btn-danger" type="submit" style="padding:.4rem .8rem;font-size:.875rem">Disconnect</button>
        </form>
      </li>`
  })
  return `<h2 style="margin-top:1.5rem">Connected apps</h2>
  <p class="pu-muted">Apps you approved through "Connect" (for example Claude or ChatGPT). Each acts with the access shown.</p>
  <ul style="list-style:none;padding:0;margin:0;display:grid;gap:.75rem">
      ${rows.join('\n      ')}
  </ul>`
}
