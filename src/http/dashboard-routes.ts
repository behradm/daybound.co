/**
 * Authenticated routes: sign-in, the host dashboard, and the guest manage page
 * (spec §5.1, ADR-0005, ADR-0007 §2).
 *
 * Returned as a sub-app so the composition root decides where it mounts —
 * `buildRouter` owns `/:userSlug/:eventSlug`, which would otherwise swallow
 * every two-segment path registered here.
 *
 * Three invariants run through the file:
 *
 *  1. **Signing in is the email link or a passkey, nothing else** (pt8).
 *     Google and Microsoft are calendar connections only:
 *     `/auth/:provider/start?purpose=calendar` needs a session, asks for
 *     calendar scopes and ends in a `calendar_connections` row. The old
 *     `purpose=identity` sign-in is refused at both ends, start and callback,
 *     so an old bookmark or a half-finished flow cannot open a session.
 *
 *  2. **Every mutating dashboard request verifies a CSRF token** (ADR-0005 §5),
 *     derived from the session id hash rather than stored. Two POST families
 *     legitimately have none, for the same reason the booking page has none:
 *     they carry no session and therefore no ambient authority — `POST /login`
 *     (no session exists yet; rate limits bound it) and the guest manage
 *     endpoints (the signed token IS the credential, ADR-0005 §4).
 *
 *  3. **Every dashboard read is bookmark-constrained** (ADR-0007 §2). A host
 *     who just saved their availability must not then read a replica that has
 *     not seen it. The bookmark lives on the session row and is advanced after
 *     each write.
 */

import { isLocalInbox } from '../adapters/email/local-inbox.js'
import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { notifyBookingCancelled, notifyWebhooks } from '../adapters/notify.js'
import { dispatchConfirmation } from '../adapters/queue/consumer.js'
import type {
  BookingListView,
  CalendarProviderName,
  EnginePorts,
  Repositories,
  RequestScope,
  SignupPolicy,
} from '../ports.js'
import type { SlotService } from '../engine.js'
import { PROFILE_FIELD_MAX, profileCardChanges } from '../core/domain/profile-card.js'
import type { WebhookEvent, CompanyLogo,
  Booking,
  CalendarConnection,
  EventType,
  EventTypeHost,
  Schedule,
  Session,
  Team,
  TeamMember,
  TeamRole,
  User,
} from '../core/domain/types.js'
import {
  DASHBOARD_RETURN_COOKIE,
  dashboardReturnPath,
  REAUTH_RETURN_COOKIE,
  REAUTH_TARGETS,
  constantTimeEqual,
  csrfTokenFor,
  hasRecentSignIn,
  parseManageToken,
  reauthTarget,
  serializeSessionCookie,
  sessionCookieNamesToRead,
  sessionCookieOptions,
  verifyCsrf,
  type ManageTokenPurpose,
  type ReauthTarget,
} from '../core/domain/auth-service.js'
import {
  consumeMagicLink,
  defaultSchedule,
  parseSignupPolicy,
  createApiKey,
  peekMagicLink,
  requestMagicLink,
  revokeAllSessions,
  revokeSession,
  validateSession,
  verifyManageToken,
} from '../core/domain/auth-flows.js'
import { OAUTH_ENDPOINTS, needsSetup, pkceChallengeS256, scopesFor, type OAuthPurpose } from '../adapters/oauth.js'
import { dayRange } from '../engine.js'
import { formatInZone, isValidTimeZone, localDateString } from '../core/time/zone.js'
import { validateSlug } from '../core/domain/slugs.js'
import { canManageTeam, isManagingRole } from '../core/domain/teams.js'
import {
  MAX_PENDING_INVITES_PER_TEAM,
  acceptTeamInvite,
  declineTeamInvite,
  findInviteByToken,
  inviteToTeam,
  isInvitee,
} from '../core/domain/team-invites.js'
import { hostUsers, hostsForReschedule, resolveHosts as resolveEventTypeHosts, type HostGate } from '../core/domain/hosts.js'
import { hostGate } from '../adapters/billing-service.js'
import { changeBookingHosts } from '../core/domain/booking-hosts.js'
import { saveCalendarConnection } from './calendar-connect.js'
import { PDF_TOO_LARGE, bookingContractData, eventContractData, eventTemplate, isContractUpload, mountContractDashboard, saveEventContract } from './contracts-dashboard.js'
import { mountPollDashboard } from './poll-routes.js'
import { holidaySectionFor, mountHolidayDashboard } from './holiday-routes.js'
import { detectHolidayCountry } from '../adapters/holiday-detection.js'
import { mountAccountRoutes } from './account-routes.js'
import { mountPasskeyRoutes } from './passkey-routes.js'
import { accessWords, sendAccountChangeAlert } from './security-alerts.js'
import { sessionIsFresh, defaultPasskeyName } from '../core/domain/passkeys.js'
import { OAUTH_RETURN_COOKIE, oauthReturnPath } from '../core/domain/oauth.js'
import { DELETE_ERROR_KEY } from './pages/account.js'
import { CHANNEL_EVENTS, channelAad, parseChannelEvents, parseDestination, type ChannelConfig, type NotificationChannel } from '../core/domain/chat-notify.js'
import { postChatMessage } from '../adapters/chat.js'
import { parseDigestHour } from '../core/domain/digest.js'
import { buildInsightsReport, periodFrom, periodStart, type InsightsReport } from '../core/domain/insights.js'
import { BOOKINGS_PER_PAGE, pageNumber, pageWindow } from '../core/domain/paging.js'
import { HOME_CONTACT, HOME_EVENT_TYPES, HOME_FEATURED, HOME_INTRO, HOME_INTRO_MAX, HOME_KEYS, HOME_MODE, HOME_TITLE, HOME_TITLE_MAX, HOME_WEBSITE, isEmailAddress, parseHomeSettings } from '../core/domain/home.js'
import { notifyNewHosts as notifyNewHostsShared } from './host-notifications.js'
import { MAX_DECODED_PIXELS,
  MAX_UPLOAD_BYTES,
  THUMB_CONTENT_TYPE,
  deriveBlobKey,
  isAllowedImageType,
  readImageDimensions,
  thumbKeyFor, fitKeyFor, originalKeyCandidates, isLogoShape, COMPANY_LOGO_KEY, COMPANY_LOGO_SHAPE, companyLogoFrom,
  BACKGROUND_CONTENT_TYPE, backgroundKeyFor } from '../core/domain/media.js'
import { resizeToBackground, resizeToFitThumbnail, resizeToSquareThumbnail } from '../adapters/image/resize.js'
import { bookingLookFor, lookColorsFromForm, lookForRequest, type LookFields } from '../core/domain/booking-look.js'
import { MAX_UPLOAD_REQUEST_BYTES, MAX_CONTRACT_REQUEST_BYTES, MAX_VIDEO_REQUEST_BYTES, rateLimitIp } from './abuse-limits.js'
import { IMAGE_TOO_LARGE_PAGE, VIDEO_TOO_LARGE_PAGE, capUndeclaredImageBody, mountLookRoutes } from './look-routes.js'
import { mountOnboardingRoutes } from './onboarding-routes.js'
import { errorPage, shellFoot, shellHead } from './pages/booking.js'
import {
  CSRF_FIELD,
  MAX_RANGES_PER_DAY,
  API_KEY_SCOPES,
  apiKeysPage,
  schedulesPage,
  scheduleForm,
  bookingDetailPage,
  connectionsPage,
  dashboardHome,
  hostBookingPage,
  hostChangeFailureMessage,
  hostReschedulePage,
  eventTypeForm,
  attachTemplatePage,
  confirmSignInPage,
  loginPage,
  manageLinkErrorPage,
  parseOverrides,
  parseQuestions,
  questionsParseError,
  parseWeeklyDraft,
  adminPage,
  settingsPage,
  type SettingsPageData,
  slugify,
  teamsPage,
  teamInvitePage,
  revokeKeyPage,
  type BookingListRow,
  type BookingParticipant,
  type ConnectionView,
  type EventTypeListItem,
  type HostBookingPageData,
  type TeamView,
  type InvitationForYou,
  type SchedulesPageData,
  type ScheduleFormData,
  type ScheduleScope,
  type HostChoice,
  type TeamEventChoice,
  type TeamsPageData,
  type EventTypeFormData,
  type WeeklyDayDraft,
  SIGNED_IN_AGAIN_NOTICE,
} from './pages/dashboard.js'
import { embedBuilderPage, embedPreviewPage } from './pages/embed-builder.js'
import { publicMeetingTypes, type ProfileOwner } from './pages/profile.js'
import { embedSnippet, parseSnippetOptions, type SnippetOptions } from './embed-snippets.js'
import { mountBillingRoutes } from './billing-routes.js'

type Env = Record<string, unknown>

export interface Vars {
  session: Session
  user: User
  /** Bookmark-constrained for the whole request (ADR-0007 §2). */
  repos: Repositories
  csrf: string
}

export type App = Hono<{ Bindings: Env; Variables: Vars }>
type Ctx = Context<{ Bindings: Env; Variables: Vars }>

/** Slugs the router needs for itself; an event type may not claim them. */
const RESERVED_SLUGS = new Set([
  'auth',
  'booking',
  'dashboard',
  'favicon.svg',
  'health',
  'login',
  'logout',
])


const OAUTH_STATE_TTL_MS = 10 * 60 * 1000

/** How long the "Sign in as …?" page stays good for. The link's own 15-minute expiry still applies. */
const SIGNIN_CONFIRM_TTL_S = 15 * 60

/** How long a "sign in again, then come back" detour remembers where to come back to. */
const REAUTH_RETURN_TTL_S = 30 * 60

/** `/login?again=…`: a sensitive action sent the person to sign in again. `app` is an app's consent screen (its own return cookie). */
type AgainReason = ReauthTarget | 'app'

/**
 * A short-lived cookie's name: `__Host-` on https, for the same reason as the
 * session cookie (see `SESSION_COOKIE_NAME`), plain on http localhost.
 */
export function flowCookieName(base: string, secure: boolean): string {
  return secure ? `__Host-${base}` : base
}

/** `Set-Cookie` for one of those cookies. Path=/ always — `__Host-` requires it. Max-Age 0 clears. */
export function flowCookie(name: string, value: string, maxAgeSeconds: number, secure: boolean): string {
  return `${name}=${value}; Path=/; SameSite=Lax; Max-Age=${maxAgeSeconds}; HttpOnly${secure ? '; Secure' : ''}`
}

export function buildDashboardRoutes(ports: EnginePorts, slots: SlotService): App {
  const app: App = new Hono<{ Bindings: Env; Variables: Vars }>()
  const brandName = ports.config.brandName
  // Closed over beside brandName because it travels with it into every
  // DashboardChrome literal below — see emailWarningBanner in pages/dashboard.ts.
  const emailDelivery = ports.config.emailDelivery
  const emailProblem = ports.config.emailProblem
  const secureCookies = ports.config.baseUrl.startsWith('https://')
  const hash = (value: string): Promise<string> => ports.crypto.hash(value)
  const oauthStateCookie = flowCookieName('daybound_oauth', secureCookies)
  const signinCookie = flowCookieName('daybound_signin', secureCookies)
  const oauthReturnCookie = flowCookieName(OAUTH_RETURN_COOKIE, secureCookies)
  const reauthReturnCookie = flowCookieName(REAUTH_RETURN_COOKIE, secureCookies)
  const dashboardReturnCookie = flowCookieName(DASHBOARD_RETURN_COOKIE, secureCookies)

  /** This request's session cookie, under whichever name this deployment reads (`sessionCookieNamesToRead`). */
  function readSessionCookie(c: Ctx): string | null {
    const header = c.req.header('cookie')
    for (const name of sessionCookieNamesToRead(secureCookies)) {
      const value = readCookie(header, name)
      if (value) return value
    }
    return null
  }

  // ===========================================================================
  // Session middleware
  // ===========================================================================

  /**
   * Resolve the cookie to a session and a user, or send the visitor to /login.
   *
   * Two repository instances, deliberately. The bookmark that pins this
   * request's reads is stored ON the session row, so the read that fetches it
   * cannot itself be pinned by it. The bootstrap instance is bookmark-mode with
   * no bookmark — the freshest thing available without knowing what to ask for
   * — and everything after it uses the session's own bookmark (ADR-0007 §2).
   */
  const requireSession: MiddlewareHandler<{ Bindings: Env; Variables: Vars }> = async (c, next) => {
    const cookie = readSessionCookie(c)
    const bootstrap = ports.repositories({ consistency: 'bookmark' })
    const auth = await validateSession(
      { repos: bootstrap, crypto: ports.crypto },
      cookie,
      ports.clock.now(),
    )
    if (!auth) {
      // Remember the page asked for through the sign-in (startSession). Only a
      // visit: a script or image of a page whose session ran out is not one.
      const url = new URL(c.req.url)
      const visit = c.req.method === 'GET' && (c.req.header('sec-fetch-dest') ?? 'document') === 'document'
      const wanted = visit ? dashboardReturnPath(url.pathname + url.search) : null
      if (wanted) c.header('set-cookie', flowCookie(dashboardReturnCookie, encodeURIComponent(wanted), REAUTH_RETURN_TTL_S, secureCookies))
      return c.redirect('/login', 302)
    }

    c.set('session', auth.session)
    c.set('user', auth.user)
    c.set('repos', ports.repositories(sessionScope(auth.session)))
    c.set('csrf', await csrfTokenFor(hash, auth.session.idHash))
    await next()
    return undefined
  }

  /**
   * Admin routes: session first, then role. A member who guesses the URL is
   * redirected to their own dashboard — the nav never shows them the link,
   * but hiding a link is not access control.
   */
  const requireAdmin: MiddlewareHandler<{ Bindings: Env; Variables: Vars }> = async (c, next) => {
    if (c.get('user').role !== 'admin') return c.redirect('/dashboard', 302)
    await next()
    return undefined
  }

  /**
   * The signup policy in force. The SIGNUPS env var, when set, PINS the
   * policy (an operator's wrangler config must never be silently out-ranked
   * from a web form); otherwise the admin-editable stored setting applies,
   * and with neither the instance is open.
   */
  async function effectiveSignupPolicy(repos: Repositories): Promise<SignupPolicy> {
    if (ports.config.signupPolicy) return ports.config.signupPolicy
    const stored = await repos.settings.get('signups')
    return parseSignupPolicy(stored ?? undefined)
  }

  /** 403 unless the form carries this session's double-submit token. */
  async function csrfOk(c: Ctx, form: FormData): Promise<boolean> {
    return verifyCsrf(hash, c.get('session').idHash, String(form.get(CSRF_FIELD) ?? ''))
  }

  function csrfRejected(c: Ctx): Response | Promise<Response> {
    return c.html(
      shellHead({ title: 'Request not accepted', brandName }) +
        errorPage(
          'Request not accepted',
          'This form was submitted without a valid security token. Reload the page and try again.',
        ) +
        shellFoot(),
      403,
    )
  }

  /**
   * Persist the bookmark produced by this request's writes.
   *
   * Without this the next request would pin to the bookmark from the write
   * BEFORE this one and could read a replica that has not caught up — the exact
   * "I saved it and it did not change" bug ADR-0007 §2 exists to prevent.
   */
  async function advanceBookmark(c: Ctx): Promise<void> {
    const repos = c.get('repos')
    const session = c.get('session')
    const bookmark = repos.bookmark()
    if (bookmark) await repos.sessions.touch(session.idHash, session.expiresAt, bookmark)
  }

  // ===========================================================================
  // Sign in
  // ===========================================================================

  /**
   * What every render of the sign-in page shares. The wording depends on
   * the sign-up policy in force — an open instance says the link also
   * creates an account — which is the instance's policy, not a fact about
   * any address, so it is safe to state before the form is submitted.
   */
  async function loginChrome() {
    const policy = await effectiveSignupPolicy(ports.repositories({ consistency: 'bookmark' }))
    return {
      brandName,
      signupsOpen: policy.mode === 'open',
      localInbox: isLocalInbox(ports.config),
    }
  }

  /**
   * Refuse an oversized body before anything parses it. `c.req.formData()`
   * reads the whole request into memory, so the 5 MB image check in
   * `storeUploadedImage` only ran after a 90 MB body had already been
   * buffered. Every dashboard POST is covered: the only large forms are the
   * image uploads, and nothing else comes near the cap. The 5 MB check stays
   * as the precise one; a body without Content-Length is read through a
   * counter by each upload route instead (`capUndeclaredBody`, look-routes.ts).
   */
  app.use('/dashboard/*', async (c, next) => {
    if (c.req.method === 'POST') {
      const length = Number(c.req.header('content-length') ?? '')
      // The one larger form: a booking-page background video (look-routes.ts).
      // A declared size over its cap is refused here, without reading a
      // byte; a body that declares none is read through a counter by the
      // route itself, after the session check.
      if (/\/look\/video$/.test(c.req.path)) {
        if (Number.isFinite(length) && length > MAX_VIDEO_REQUEST_BYTES) {
          return c.html(
            shellHead({ title: 'Upload too large', brandName }) +
              errorPage('Upload too large', VIDEO_TOO_LARGE_PAGE) +
              shellFoot(),
            413,
          )
        }
      } else if (isContractUpload(c.req.path)) {
        if (Number.isFinite(length) && length > MAX_CONTRACT_REQUEST_BYTES) {
          return c.html(shellHead({ title: 'Upload too large', brandName }) + errorPage('Upload too large', PDF_TOO_LARGE) + shellFoot(), 413)
        }
      } else if (Number.isFinite(length) && length > MAX_UPLOAD_REQUEST_BYTES) {
        return c.html(
          shellHead({ title: 'Upload too large', brandName }) +
            errorPage('Upload too large', IMAGE_TOO_LARGE_PAGE) +
            shellFoot(),
          413,
        )
      }
    }
    await next()
    return undefined
  })

  // Payments (pt9): the plan gate, the past-due banner and the billing
  // pages. Before every dashboard route; inert unless BILLING_ENABLED.
  mountBillingRoutes(app, { ports, requireSession, csrfOk, csrfRejected, optionalSession })

  /**
   * The sign-in page. With `?again=<target>` it is the "confirm it's you"
   * step of a sensitive action whose session sign-in is too old
   * (`requireRecentSignIn`): it remembers the target — a name from a fixed
   * list, never a URL — so the sign-in that follows, by email link or
   * passkey, comes back to the page where the action is confirmed again.
   * A plain visit forgets any earlier detour.
   */
  app.get('/login', async (c) => {
    const raw = c.req.query('again')
    const again: AgainReason | null = raw === 'app' ? 'app' : reauthTarget(raw)
    const target = again === 'app' ? null : again
    c.header(
      'set-cookie',
      flowCookie(reauthReturnCookie, target ?? '', target ? REAUTH_RETURN_TTL_S : 0, secureCookies),
    )
    // pt14: "Start 14-day trial" (/signup) comes through here. Signed in
    // already, on to onboarding (if not done) or the plan page; signed out,
    // the page says the link leads to the trial. The chosen plan waits in its cookie (set at
    // /signup) through the email sign-in and any onboarding.
    if (!again && c.req.query('trial') === '1') {
      const auth = await currentSession(c)
      if (auth) {
        // Onboarding first, then the plan (pt14, Behrad 21.12.2026).
        if (auth.user.onboardedAt == null) return c.redirect('/dashboard/welcome', 302)
        const plan = c.req.query('plan')
        return c.redirect(`/dashboard/billing/plan${plan === 'monthly' || plan === 'yearly' ? `?plan=${plan}` : ''}`, 302)
      }
      return c.html(loginPage({ ...(await loginChrome()), trial: true }))
    }
    if (!again) return c.html(loginPage(await loginChrome()))
    // Pre-fill the address of the account that is signed in here, so the
    // link goes to the owner and not to whatever was typed last.
    const auth = await currentSession(c)
    return c.html(loginPage({ ...(await loginChrome()), again: true, ...(auth ? { email: auth.user.email } : {}) }))
  })

  /**
   * Request a magic link.
   *
   * The response is the same page for an address with an account and one
   * without (ADR-0005 §3): `requestMagicLink` has no existence branch, and
   * nothing here adds one. Rate limiting lives inside the flow, per email and
   * per IP (ADR-0006 §3).
   */
  app.post('/login', async (c) => {
    const form = await c.req.formData()
    const email = String(form.get('email') ?? '').trim()

    const loginRepos = ports.repositories({ consistency: 'bookmark' })
    const result = await requestMagicLink(
      {
        repos: loginRepos,
        crypto: ports.crypto,
        email: ports.email,
        rateLimiter: ports.rateLimiter,
        config: ports.config,
        signupPolicy: await effectiveSignupPolicy(loginRepos),
      },
      {
        email,
        ip: rateLimitIp(c.req.header('cf-connecting-ip')),
        userAgent: c.req.header('user-agent') ?? '',
        now: ports.clock.now(),
        // Empty without script — the flow then falls back to the redeeming
        // request's network location, and after that to UTC.
        timezone: String(form.get('tz') ?? '').trim(),
        returnTo: rememberedPage(c),
      },
    )

    const chrome = await loginChrome()
    if (result.status === 'malformed') {
      // Safe to distinguish: address SYNTAX is something the sender can compute
      // themselves. Account existence is not, and is never revealed.
      return c.html(
        loginPage({ ...chrome, email, error: 'That does not look like an email address' }),
        400,
      )
    }
    if (result.status === 'rate_limited') {
      return c.html(
        loginPage({ ...chrome, email, error: 'Too many attempts. Try again shortly.' }),
        429,
        { 'retry-after': String(result.retryAfterSeconds) },
      )
    }
    return c.html(loginPage({ ...chrome, sent: true }))
  })

  /**
   * Open an emailed sign-in link: show "Sign in as …?", redeem nothing.
   *
   * Registered at two paths on purpose: `/auth/verify` is the name the
   * dashboard uses, and `/auth/callback` is the path baked into the link that
   * `requestMagicLink` emails. Both keep working for old mail.
   *
   * A GET must not redeem: mail scanners and link previews fetch every URL
   * in a message, burning the link before the person clicks, and a GET that
   * signs in lets an attacker send someone their OWN link (or embed it) and
   * sign the victim in to the attacker's account. So the GET only peeks, and
   * the POST below redeems.
   */
  const showMagicLink = async (c: Ctx): Promise<Response> => {
    const token = c.req.query('token') ?? ''
    const repos = ports.repositories({ consistency: 'bookmark' })
    const peek = await peekMagicLink({ repos, crypto: ports.crypto }, { token, now: ports.clock.now() })
    if (!peek.ok) return magicLinkFailed(c, 'invalid_or_expired')

    // The POST must come from THIS browser's visit to this page. Without
    // the binding, an attacker's site could auto-submit a form carrying the
    // attacker's own token and sign the visitor in to the attacker's account
    // (login CSRF) — the POST alone would only move that attack, not stop
    // it. SameSite=Lax keeps the cookie off a cross-site POST.
    const nonce = ports.crypto.randomToken(16)
    c.header('set-cookie', flowCookie(signinCookie, nonce, SIGNIN_CONFIRM_TTL_S, secureCookies))
    // The URL carries a bearer token: keep it out of caches and Referer.
    c.header('cache-control', 'no-store')
    c.header('referrer-policy', 'no-referrer')
    return c.html(
      confirmSignInPage({
        brandName,
        email: peek.email,
        token,
        nonce,
        to: dashboardReturnPath(c.req.query('to')),
        action: c.req.path === '/auth/verify' ? '/auth/verify' : '/auth/callback',
      }),
    )
  }

  /** Redeem a sign-in link from the confirm page's Continue button. */
  const redeemMagicLink = async (c: Ctx): Promise<Response> => {
    const form = await c.req.formData()
    const token = String(form.get('token') ?? '')
    const nonce = String(form.get('nonce') ?? '')
    const cookieNonce = readCookie(c.req.header('cookie'), signinCookie)
    if (!cookieNonce || nonce === '' || !constantTimeEqual(cookieNonce, nonce)) {
      // Not redeemed, so the link still works from the email.
      return c.html(
        loginPage({
          ...(await loginChrome()),
          error: 'This sign-in could not be confirmed. Open the link from your email again.',
        }),
        400,
      )
    }
    const repos = ports.repositories({ consistency: 'bookmark' })
    const result = await consumeMagicLink(
      {
        repos,
        crypto: ports.crypto,
        signupPolicy: await effectiveSignupPolicy(repos),
        ...(ports.config.adminEmail ? { adminEmail: ports.config.adminEmail } : {}),
      },
      { token, now: ports.clock.now(), timezone: timezoneHint(c) },
    )
    if (!result.ok) return magicLinkFailed(c, result.reason)
    c.header('set-cookie', flowCookie(signinCookie, '', 0, secureCookies), { append: true })
    return startSession(c, result.sessionToken, result.user, dashboardReturnPath(String(form.get('to') ?? '')))
  }

  async function magicLinkFailed(c: Ctx, reason: 'invalid_or_expired' | 'signups_closed'): Promise<Response> {
    return c.html(
      loginPage({
        ...(await loginChrome()),
        error:
          reason === 'signups_closed'
            ? 'Sign-ups are closed on this instance. Ask its operator for access.'
            : 'That link has expired or was already used. Request a new one.',
      }),
      400,
    )
  }

  app.get('/auth/verify', showMagicLink)
  app.get('/auth/callback', showMagicLink)
  app.post('/auth/verify', redeemMagicLink)
  app.post('/auth/callback', redeemMagicLink)

  app.post('/logout', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const cookie = readSessionCookie(c)
    if (cookie) await revokeSession({ repos: c.get('repos'), crypto: ports.crypto }, cookie)
    c.header('set-cookie', serializeSessionCookie('', sessionCookieOptions(secureCookies), 0))
    return c.redirect('/login', 302)
  })

  /**
   * "Sign out everywhere": every session of this account, this one included.
   * For a host who signed in on a machine they no longer control — the only
   * other way to end that session was to wait out its 30–90 days.
   */
  app.post('/logout/everywhere', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    await revokeAllSessions({ repos: c.get('repos') }, c.get('user').id)
    c.header('set-cookie', serializeSessionCookie('', sessionCookieOptions(secureCookies), 0))
    return c.redirect('/login', 302)
  })

  /** The dashboard page this browser asked for while signed out, if any. */
  function rememberedPage(c: Ctx): string | null {
    const raw = readCookie(c.req.header('cookie'), dashboardReturnCookie)
    try {
      return dashboardReturnPath(raw && decodeURIComponent(raw))
    } catch {
      return null
    }
  }

  /** `fromLink` is the page the emailed sign-in link carried; the cookie covers passkeys. */
  function startSession(c: Ctx, sessionToken: string, user: User, fromLink: string | null = null): Response {
    c.header('set-cookie', serializeSessionCookie(sessionToken, sessionCookieOptions(secureCookies)), { append: true })
    const cookies = c.req.header('cookie')
    // Sign-in started by an app's "Connect" (/oauth/authorize): back to its
    // consent screen. Only that path on this site — see oauthReturnPath.
    const back = oauthReturnPath(readCookie(cookies, oauthReturnCookie))
    // Sign-in started by a sensitive action that needed a recent sign-in:
    // back to the page where it is confirmed again (REAUTH_TARGETS).
    const target = reauthTarget(readCookie(cookies, reauthReturnCookie))
    // Signed out when they asked for a dashboard page: back to it.
    const remembered = rememberedPage(c)
    if (readCookie(cookies, dashboardReturnCookie)) c.header('set-cookie', flowCookie(dashboardReturnCookie, '', 0, secureCookies), { append: true })
    if (back) c.header('set-cookie', flowCookie(oauthReturnCookie, '', 0, secureCookies), { append: true })
    if (target) c.header('set-cookie', flowCookie(reauthReturnCookie, '', 0, secureCookies), { append: true })
    if (back) return c.redirect(back, 302)
    if (target) return c.redirect(REAUTH_TARGETS[target], 302)
    // Until it is finished or skipped, onboarding comes first (onboarding-routes.ts).
    return c.redirect(user.onboardedAt == null ? '/dashboard/welcome' : (fromLink ?? remembered ?? '/dashboard'), 302)
  }

  /**
   * The 15-minute rule (`hasRecentSignIn`) for a sensitive action: null when
   * this session's sign-in is recent enough, else the redirect to sign in
   * again, which then returns to `target`. 303 so a refused POST becomes a
   * GET of the sign-in page; nothing of the refused request is kept, so the
   * person confirms the action again once they are back.
   */
  function requireRecentSignIn(c: Ctx, target: ReauthTarget): Response | null {
    if (hasRecentSignIn(c.get('session'), ports.clock.now())) return null
    return c.redirect(`/login?again=${target}`, 303)
  }

  // ===========================================================================
  // OAuth — connecting a calendar. Not a way to sign in (pt8).
  // ===========================================================================

  app.get('/auth/:provider/start', async (c) => {
    const provider = validProvider(c.req.param('provider'))
    if (c.req.query('purpose') === 'identity') return identitySignInRefused(c)
    const purpose = validPurpose(c.req.query('purpose'))
    if (!provider || !purpose) return oauthError(c, 'Unknown sign-in method.')

    const creds = ports.oauth.forProvider(provider)
    if (!creds) {
      return oauthError(
        c,
        `${provider === 'google' ? 'Google' : 'Microsoft'} is not configured on this deployment.`,
      )
    }

    // Connecting a calendar attaches authorisation to an existing account,
    // so it requires a session.
    const auth = await currentSession(c)
    if (!auth) return c.redirect('/login', 302)

    // State is signed AND bound to a cookie: the signature stops a forged state
    // and the cookie stops an attacker completing their own authorization in
    // the victim's browser. The PKCE verifier rides in the same HttpOnly
    // cookie: only its S256 hash goes to the provider, and the token request
    // must present the verifier itself, so an intercepted code is useless.
    const nonce = ports.crypto.randomToken(16)
    const verifier = ports.crypto.randomToken(32)
    const exp = ports.clock.now() + OAUTH_STATE_TTL_MS
    const state = await signState(provider, purpose, exp, nonce)
    // Started from onboarding: back there once connected. A fixed word, never a URL.
    const then = c.req.query('then') === 'welcome' ? '.welcome' : ''
    c.header(
      'set-cookie',
      flowCookie(oauthStateCookie, `${nonce}.${verifier}${then}`, OAUTH_STATE_TTL_MS / 1000, secureCookies),
    )

    const url = new URL(OAUTH_ENDPOINTS[provider].authorize)
    url.searchParams.set('client_id', creds.clientId)
    url.searchParams.set('redirect_uri', ports.oauth.redirectUri(provider, purpose))
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('scope', scopesFor(provider).join(' '))
    url.searchParams.set('state', state)
    url.searchParams.set('code_challenge', await pkceChallengeS256(verifier))
    url.searchParams.set('code_challenge_method', 'S256')
    if (provider === 'google') {
      // The calendar flow needs a refresh token, and Google issues one only
      // with offline access plus an explicit consent prompt.
      url.searchParams.set('access_type', 'offline')
      url.searchParams.set('prompt', 'consent')
    }
    return c.redirect(url.toString(), 302)
  })

  // Two registrations, one handler: Google's redirect URI carries `purpose`
  // as a query string; Microsoft's Entra app registration rejects a query
  // string on any redirect URI, so Microsoft's carries it as a path segment
  // instead (see `redirectUri` in oauth.ts). Whichever one is present wins —
  // a request only ever has one, since a provider echoes back exactly the
  // redirect_uri we registered and sent.
  const oauthCallback = async (c: Ctx): Promise<Response> => {
    const provider = validProvider(c.req.param('provider'))
    const rawPurpose = c.req.param('purpose') ?? c.req.query('purpose')
    // Refused before the state check and the code exchange: whatever the
    // provider sent back, no identity flow ends in a session any more.
    if (rawPurpose === 'identity') return identitySignInRefused(c)
    const purpose = validPurpose(rawPurpose)
    if (!provider || !purpose) return oauthError(c, 'Unknown sign-in method.')

    // The provider reports a refused consent screen here; it is a normal
    // outcome, not an error to log.
    if (c.req.query('error')) return oauthError(c, 'The permission request was declined.')

    const state = c.req.query('state') ?? ''
    // `<nonce>.<PKCE verifier>[.welcome]`, both base64url (no dots), set at /start.
    const [nonce, verifier, then] = (readCookie(c.req.header('cookie'), oauthStateCookie) ?? '').split('.')
    if (!verifier || !(await verifyState(provider, purpose, state, nonce ?? null))) {
      return oauthError(c, 'This sign-in attempt could not be verified. Start again.')
    }
    // One state, one use.
    c.header('set-cookie', flowCookie(oauthStateCookie, '', 0, secureCookies))

    const code = c.req.query('code') ?? ''
    if (code === '') return oauthError(c, 'The provider returned no authorization code.')

    const tokens = await exchangeCode(provider, purpose, code, verifier)
    if (!tokens) return oauthError(c, 'The provider rejected the sign-in. Please try again.')

    return completeCalendarConnect(c, provider, tokens, then === 'welcome' ? '/dashboard/welcome?step=4' : '/dashboard/connections?connected=1')
  }
  app.get('/auth/:provider/callback', oauthCallback)
  app.get('/auth/:provider/callback/:purpose', oauthCallback)

  /** The answer to any Google or Microsoft sign-in attempt: the flow is switched off (pt8). */
  function identitySignInRefused(c: Ctx): Response | Promise<Response> {
    return oauthError(
      c,
      'Signing in with Google or Microsoft is no longer available. Sign in with your email link or a passkey; you can still connect your calendar after signing in.',
    )
  }

  /**
   * Finish a calendar connection.
   *
   * The connection is assembled in memory and its calendars listed BEFORE the
   * row is written, so a host lands on a connection that already reads their
   * primary calendar instead of an empty one they must configure.
   */
  async function completeCalendarConnect(
    c: Ctx,
    provider: CalendarProviderName,
    tokens: TokenResponse,
    done: string,
  ): Promise<Response> {
    const auth = await currentSession(c)
    if (!auth) return c.redirect('/login', 302)

    const repos = ports.repositories(sessionScope(auth.session))
    // Onto the existing connection for this account when there is one — a
    // reconnect — else a new row (http/calendar-connect.ts).
    await saveCalendarConnection(
      {
        repos,
        crypto: ports.crypto,
        clock: ports.clock,
        listCalendars: (conn) => ports.calendars.get(provider).listCalendars(conn),
      },
      auth.user.id,
      provider,
      { ...tokens, accountEmail: emailFromIdToken(tokens.idToken, provider) ?? '' },
    )
    // pt14: a newly connected account may follow a holiday calendar.
    await detectHolidayCountry(ports, repos, auth.user.id)
    await repos.sessions.touch(auth.session.idHash, auth.session.expiresAt, repos.bookmark())
    return c.redirect(done, 302)
  }

  // ===========================================================================
  // Dashboard — home
  // ===========================================================================

  app.get('/dashboard', requireSession, async (c) => {
    const repos = c.get('repos')
    const user = c.get('user')
    const now = ports.clock.now()

    // Personal event types first, then each team's — with the OWNER slug on
    // every row, because a team event's public link starts with the team's
    // slug, not the signed-in user's.
    const eventTypes: EventTypeListItem[] = (await repos.eventTypes.listForUser(user.id)).map(
      (eventType) => ({ eventType, ownerSlug: user.slug }),
    )
    const memberships = await repos.teams.memberships(user.id)
    for (const team of await userTeams(c)) {
      const canEdit = canManageTeam(user, memberships.find((m) => m.teamId === team.id))
      for (const eventType of await repos.eventTypes.listForTeam(team.id)) {
        eventTypes.push({ eventType, ownerSlug: team.slug, teamName: team.name, canEdit })
      }
    }

    const view = bookingView(c.req.query('view'))
    const page = pageNumber(c.req.query('page'))

    // Onboarding may already have created a meeting while other setup steps remain.
    const [list, connections, defaultSchedule, insights, templateLinks] = await Promise.all([
      repos.bookings.listForHostByStatus(user.id, { view, now, ...pageWindow(page, BOOKINGS_PER_PAGE) }).then(async (found) => ({
        rows: await bookingListRows(c, found.slice(0, BOOKINGS_PER_PAGE), eventTypes),
        more: found.length > BOOKINGS_PER_PAGE,
      })),
      repos.connections.listForUser(user.id),
      repos.availability.forUser(user.id),
      overviewInsights(c, now, eventTypes),
      repos.signing.templateLinks(user.id),
    ])
    const byEvent = new Map(templateLinks.map(link => [link.eventId, link]))
    for (const item of eventTypes) item.template = byEvent.get(item.eventType.id)
    const hasCalendarConnection = connections.length > 0
    const signing = await repos.signing.overview(user.id, user.email, list.rows.map(r => r.booking.id), now)
    const labels = new Map(signing.bookings.map(b => [b.id, b.label]))
    return c.html(
      dashboardHome({
        signing,
        now,
        brandName,
        user,
        csrf: c.get('csrf'),
        emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
        eventTypes,
        bookings: { view, page, more: list.more, rows: list.rows.map(r => ({ ...r, contractLabel: labels.get(r.booking.id) ?? '' })) },
        insights,
        baseUrl: ports.config.baseUrl,
        hasCalendarConnection,
        canConnectCalendar: ports.calendars.available().length > 0,
        defaultSchedule,
      }),
    )
  })

  // ===========================================================================
  // Dashboard — event types
  // ===========================================================================

  app.get('/dashboard/event-types', requireSession, async (c) => {
    const template = await eventTemplate(c, c.req.query('template') ?? '')
    if (!template) return notFound(c)
    const user = c.get('user')
    const { eventTypes } = c.get('repos')
    const [mine, teams] = await Promise.all([eventTypes.listForUser(user.id), managedTeams(c)])
    const managed = await Promise.all(teams.map(async team =>
      (await eventTypes.listForTeam(team.id)).map(event => ({ event, team: team.name })),
    ))
    const events = [...mine.map(event => ({ event })), ...managed.flat()]
    const fromReview = c.req.query('from') === 'review' && !template.shared
    if (fromReview && !events.length && !template.problem) {
      return c.redirect(`/dashboard/event-types/new?forTemplate=${encodeURIComponent(template.id)}`, 302)
    }
    return c.html(attachTemplatePage({
      brandName, user, csrf: c.get('csrf'), emailDelivery, emailProblem, template,
      events, fromReview,
    }))
  })

  // Registered before `/:id`, or Hono would read "new" as an id.
  app.get('/dashboard/event-types/new', requireSession, async (c) => {
    const id = c.req.query('forTemplate')
    const review = id ? await eventTemplate(c, id) : null
    if (id && (!review || review.shared)) return notFound(c)
    return c.html(
      eventTypeForm({
        brandName,
        user: c.get('user'),
        csrf: c.get('csrf'),
        emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
        teams: await managedTeams(c),
        schedules: await c.get('repos').availability.listForUser(c.get('user').id),
        ...(review ? { review } : { contract: await eventContractData(c, null, !!ports.seal) }),
      }),
    )
  })

  app.get('/dashboard/event-types/:id', requireSession, async (c) => {
    const eventType = await ownedEventType(c)
    if (!eventType) return notFound(c)
    return c.html(
      eventTypeForm({
        brandName,
        user: c.get('user'),
        csrf: c.get('csrf'),
        emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
        eventType,
        teams: await managedTeams(c),
        schedules: await c.get('repos').availability.listForUser(c.get('user').id),
        hostChoices: await hostChoicesFor(c, eventType),
        ...(c.req.query('created')
          ? { notice: 'Event type created. Every team member hosts it for now — adjust the hosts below if you want a subset.' }
          : {}),
        saved: c.req.query('saved') === '1',
        contract: await eventContractData(c, eventType.id, !!ports.seal),
      }),
    )
  })

  // ---------------------------------------------------------------------------
  // Embed on your website (Daybound pt2): builder, its preview, its code
  // ---------------------------------------------------------------------------

  /** The event type's public path, under its OWNER's slug — a team's for a team event type. `ownedEventType` only returns the user's own or a team they manage. */
  async function embedTarget(c: Ctx): Promise<{ eventType: EventType; path: string } | null> {
    const eventType = await ownedEventType(c)
    if (!eventType) return null
    let ownerSlug = c.get('user').slug
    if (eventType.ownerTeamId) {
      const team = await c.get('repos').teams.byId(eventType.ownerTeamId)
      if (!team) return null
      ownerSlug = team.slug
    }
    return { eventType, path: `/${encodeURIComponent(ownerSlug)}/${encodeURIComponent(eventType.slug)}` }
  }

  function snippetOptionsOf(c: Ctx): SnippetOptions {
    return parseSnippetOptions((k) => c.req.query(k))
  }

  app.get('/dashboard/event-types/:id/embed', requireSession, async (c) => {
    const target = await embedTarget(c)
    if (!target) return notFound(c)
    const options = snippetOptionsOf(c)
    return c.html(
      embedBuilderPage({
        brandName,
        user: c.get('user'),
        csrf: c.get('csrf'),
        emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
        targetName: target.eventType.title,
        base: `/dashboard/event-types/${encodeURIComponent(target.eventType.id)}/embed`,
        back: { href: `/dashboard/event-types/${encodeURIComponent(target.eventType.id)}`, label: target.eventType.title },
        bookingUrl: `${ports.config.baseUrl.replace(/\/$/, '')}${target.path}`,
        options,
        code: embedSnippet(ports.config.baseUrl, target.path, options),
        query: new URL(c.req.url).search.slice(1),
      }),
    )
  })

  app.get('/dashboard/event-types/:id/embed/code', requireSession, async (c) => {
    const target = await embedTarget(c)
    if (!target) return c.text('Not found', 404)
    return c.text(embedSnippet(ports.config.baseUrl, target.path, snippetOptionsOf(c)), 200, {
      'cache-control': 'no-store',
    })
  })

  // Framed by the builder page above, and by nothing else: SAMEORIGIN, which
  // the security-headers middleware keeps (every other dashboard page is DENY).
  app.get('/dashboard/event-types/:id/embed/preview', requireSession, async (c) => {
    const target = await embedTarget(c)
    if (!target) return notFound(c)
    return c.html(embedPreviewPage(embedSnippet(ports.config.baseUrl, target.path, snippetOptionsOf(c))), 200, {
      'x-frame-options': 'SAMEORIGIN',
      'content-security-policy': "frame-ancestors 'self'",
      'cache-control': 'no-store',
    })
  })

  // "All my meeting types": the public /:slug page (pages/profile.ts) of
  // the user, or of a team they are on, as an embed. `?owner=` is `me` or a
  // team id; anything else, or a team the user is not on, falls back to `me`.
  async function profileTarget(c: Ctx): Promise<{
    path: string
    owner: string
    choices: Array<{ value: string; label: string; selected: boolean }>
    count: number
  }> {
    const user = c.get('user')
    const repos = c.get('repos')
    const teams = await userTeams(c)
    const team = teams.find((t) => t.id === c.req.query('owner')) ?? null
    const types = team ? await repos.eventTypes.listForTeam(team.id) : await repos.eventTypes.listForUser(user.id)
    const owner: ProfileOwner = team ? { kind: 'team', team } : { kind: 'user', user }
    return {
      path: `/${encodeURIComponent(team ? team.slug : user.slug)}`,
      owner: team ? team.id : 'me',
      choices: [
        { value: 'me', label: 'Mine', selected: !team },
        ...teams.map((t) => ({ value: t.id, label: `Team: ${t.name}`, selected: team?.id === t.id })),
      ],
      count: publicMeetingTypes(owner, types).length,
    }
  }

  app.get('/dashboard/embed', requireSession, async (c) => {
    const target = await profileTarget(c)
    const options = snippetOptionsOf(c)
    return c.html(
      embedBuilderPage({
        brandName,
        user: c.get('user'),
        csrf: c.get('csrf'),
        emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
        targetName: 'all your meeting types',
        base: '/dashboard/embed',
        back: { href: '/dashboard', label: 'Event types' },
        bookingUrl: `${ports.config.baseUrl.replace(/\/$/, '')}${target.path}`,
        ownerChoices: target.choices,
        ...(target.count === 0
          ? { warning: 'This page has no active meeting types yet, so it shows "Not found" until you add or show one.' }
          : {}),
        options,
        code: embedSnippet(ports.config.baseUrl, target.path, options),
        query: new URL(c.req.url).search.slice(1),
      }),
    )
  })

  app.get('/dashboard/embed/code', requireSession, async (c) => {
    const target = await profileTarget(c)
    return c.text(embedSnippet(ports.config.baseUrl, target.path, snippetOptionsOf(c)), 200, { 'cache-control': 'no-store' })
  })

  app.get('/dashboard/embed/preview', requireSession, async (c) => {
    const target = await profileTarget(c)
    return c.html(embedPreviewPage(embedSnippet(ports.config.baseUrl, target.path, snippetOptionsOf(c))), 200, {
      'x-frame-options': 'SAMEORIGIN',
      'content-security-policy': "frame-ancestors 'self'",
      'cache-control': 'no-store',
    })
  })

  /**
   * The owning team's members as host choices for the form, with each
   * member's schedules by name — an admin arranging a joint meeting sees
   * what they are assigning (core/domain/teams.ts). Empty for a personal
   * event type, which has no hosts block.
   */
  async function hostChoicesFor(c: Ctx, eventType: EventType): Promise<HostChoice[]> {
    if (!eventType.ownerTeamId) return []
    const repos = c.get('repos')
    const [members, rows] = await Promise.all([
      repos.teams.members(eventType.ownerTeamId),
      repos.eventTypeHosts.forEventType(eventType.id),
    ])
    const byUser = new Map(rows.map((r) => [r.userId, r]))
    const explicit = rows.length > 0
    const choices: HostChoice[] = []
    for (const m of members) {
      const user = await repos.users.byId(m.userId)
      if (!user) continue
      const row = byUser.get(m.userId) ?? null
      choices.push({
        user,
        schedules: await repos.availability.listForUser(m.userId),
        row,
        selected: explicit ? row !== null : true,
        teamWeight: m.rrWeight,
      })
    }
    // Stored order first, then the rest in join order — the same order the
    // booking page will show them in.
    return choices.sort((a, b) => (a.row?.position ?? Number.MAX_SAFE_INTEGER) - (b.row?.position ?? Number.MAX_SAFE_INTEGER))
  }

  /**
   * The Hosts block, read back. Returns the rows to store — or `null` when
   * the admin left everything at its default (everyone ticked, required, no
   * schedule, no weight), which keeps the IMPLICIT set so that new members
   * keep joining automatically. Validation errors go to `errors['hosts']`.
   */
  function readHostsForm(
    form: FormData,
    eventType: EventType,
    choices: HostChoice[],
    errors: Record<string, string>,
  ): Array<Omit<EventTypeHost, 'eventTypeId' | 'position'>> | null {
    const collective = eventType.schedulingType === 'collective'
    const rows: Array<Omit<EventTypeHost, 'eventTypeId' | 'position'>> = []
    let touched = false
    for (const choice of choices) {
      const uid = choice.user.id
      const on = form.get(`host-${uid}`) !== null
      if (!on) {
        touched = true
        continue
      }
      const required = collective ? String(form.get(`host-${uid}-mode`) ?? 'required') !== 'optional' : true
      const scheduleRaw = String(form.get(`host-${uid}-schedule`) ?? '').trim()
      const scheduleId = scheduleRaw === '' ? null : scheduleRaw
      const weightRaw = String(form.get(`host-${uid}-weight`) ?? '').trim()
      let rrWeight: number | null = null
      if (!collective && weightRaw !== '') {
        const n = Number(weightRaw)
        if (!Number.isInteger(n) || n < 1 || n > 100) {
          errors['hosts'] = `${choice.user.name || choice.user.slug}: weight must be a whole number from 1 to 100`
        } else {
          rrWeight = n
        }
      }
      if (!required || scheduleId !== null || rrWeight !== null) touched = true
      rows.push({ userId: uid, required, scheduleId, rrWeight })
    }
    if (rows.length === 0) {
      errors['hosts'] = 'Tick at least one host'
      return null
    }
    if (collective && !rows.some((r) => r.required)) {
      errors['hosts'] = 'A collective event type needs at least one required host'
      return null
    }
    return touched ? rows : null
  }

  /**
   * The Hosts block in the order the page RENDERED it, recovered from the
   * form: a browser serialises fields in tree order, and every row carries
   * at least its schedule select whether or not it is ticked, so the first
   * `host-<id>…` key per host is that host's place on the page. This is
   * what makes a reorder stick — `readHostsForm` walks the choices in the
   * order it is handed, and `replace` numbers positions from that. A host
   * the form never mentioned (a member who joined since the page loaded)
   * keeps their place after the rest.
   */
  function orderChoicesByForm(form: FormData, choices: HostChoice[]): HostChoice[] {
    const rank = new Map<string, number>()
    for (const key of form.keys()) {
      for (const ch of choices) {
        const id = ch.user.id
        if (!rank.has(id) && (key === `host-${id}` || key.startsWith(`host-${id}-`))) rank.set(id, rank.size)
      }
    }
    const place = (ch: HostChoice, i: number): number => rank.get(ch.user.id) ?? choices.length + i
    return choices
      .map((ch, i) => ({ ch, at: place(ch, i) }))
      .sort((a, b) => a.at - b.at)
      .map((x) => x.ch)
  }

  /**
   * The block as submitted, attached to each choice as its unsaved draft
   * for a re-render that does not save (move, select all/none): the
   * attendance, schedule and weight the admin has typed survive the round
   * trip instead of reverting to D1. The weight is echoed as text, not
   * parsed — nothing is being saved, so nothing is validated yet.
   */
  function withHostDrafts(form: FormData, choices: HostChoice[], collective: boolean): HostChoice[] {
    return choices.map((ch) => {
      const uid = ch.user.id
      return {
        ...ch,
        draft: {
          selected: form.get(`host-${uid}`) !== null,
          required: collective ? String(form.get(`host-${uid}-mode`) ?? 'required') !== 'optional' : true,
          scheduleId: String(form.get(`host-${uid}-schedule`) ?? '').trim() || null,
          weightText: String(form.get(`host-${uid}-weight`) ?? ''),
        },
      }
    })
  }

  /** See host-notifications.ts — shared with the API, which adds hosts too. */
  async function notifyNewHosts(
    c: Ctx,
    eventType: EventType,
    before: Set<string>,
    after: Array<{ userId: string; required: boolean; scheduleId: string | null }>,
  ): Promise<void> {
    await notifyNewHostsShared(ports, c.get('repos'), c.get('user'), eventType, before, after)
  }

  app.post('/dashboard/event-types', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const user = c.get('user')
    const repos = c.get('repos')
    const { draft, questionsText } = readEventTypeForm(form, user.id)
    const errors = await validateEventType(repos, user, draft, questionsText, null)
    // A new event started in template review is only a selection. The host
    // finishes the draft and confirms delivery back in the template editor.
    const id = String(form.get('forTemplate') ?? '')
    const review = id ? await eventTemplate(c, id) : null
    if (id && (!review || review.shared)) return notFound(c)
    const contract = review ? null : await eventContractData(c, null, !!ports.seal, form)
    if (contract?.error) errors.contract = contract.error
    if (Object.keys(errors).length > 0) {
      return c.html(
        eventTypeForm({
          brandName,
          user,
          csrf: c.get('csrf'),
          emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
          eventType: draft,
          questionsText,
          ...(review ? { review } : contract ? { contract } : {}),
          errors,
          teams: await managedTeams(c),
          schedules: await repos.availability.listForUser(user.id),
        }),
        400,
      )
    }

    const created = await repos.eventTypes.create({ ...draft, id: `evt_${ports.crypto.randomToken(12)}` })
    const connected = !contract || await saveEventContract(c, created.id, contract, ports.clock.now())
    await advanceBookmark(c)
    if (created.ownerTeamId) {
      // Every member hosts a new team event type until the admin narrows
      // it: tell them, and land on the edit page where the Hosts block is.
      const members = await repos.teams.members(created.ownerTeamId)
      await notifyNewHosts(
        c,
        created,
        new Set(),
        members.map((m) => ({ userId: m.userId, required: true, scheduleId: null })),
      )
      if (!review) return c.redirect(`/dashboard/event-types/${encodeURIComponent(created.id)}?created=1${connected ? '' : '&contract=changed#contract'}`, 302)
    }
    if (review) return c.redirect(`/dashboard/contracts/${encodeURIComponent(review.id)}?step=review&event=${encodeURIComponent(created.id)}&created=1`, 303)
    if (!connected) return c.redirect(`/dashboard/event-types/${encodeURIComponent(created.id)}?contract=changed#contract`, 302)
    return c.redirect('/dashboard', 302)
  })

  app.post('/dashboard/event-types/:id', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const existing = await ownedEventType(c)
    if (!existing) return notFound(c)

    const user = c.get('user')
    const repos = c.get('repos')
    const read = readEventTypeForm(form, user.id)
    const draft = { ...read.draft, id: existing.id, createdAt: existing.createdAt }
    const errors = await validateEventType(repos, user, draft, read.questionsText, existing.id)
    const contract = await eventContractData(c, existing.id, !!ports.seal, form)
    if (contract.error) errors.contract = contract.error
    // A team's event type stays the team's. Moving it to "me" handed one
    // admin the team's link, its bookings and its history as their own.
    if (existing.ownerTeamId !== null && draft.ownerTeamId === null) {
      errors['owner'] = 'A team event type cannot be moved to your personal account'
    }

    // The Hosts block only exists for the team the event type was SAVED
    // under: a change of owner clears the set (every member of the new
    // team, until the admin narrows it), same as a fresh create.
    const sameTeam = draft.ownerTeamId !== null && draft.ownerTeamId === existing.ownerTeamId
    const choices = sameTeam
      ? orderChoicesByForm(form, await hostChoicesFor(c, { ...existing, schedulingType: draft.schedulingType }))
      : []

    // Move up/down and select all/none: no-JS-safe `formnovalidate` submits
    // that change the Hosts block and re-render — never a save, and never a
    // validation pass, since the admin is mid-edit (same reasoning as the
    // schedule editor's "+ Add range"). Everything else typed on the form
    // rides along in `draft`, `questionsText` and the per-host drafts.
    const move = form.get('host-move')
    const select = form.get('host-select')
    if (sameTeam && (typeof move === 'string' || typeof select === 'string')) {
      const collective = draft.schedulingType === 'collective'
      let drafted = withHostDrafts(form, choices, collective)
      let notice: string | undefined
      if (typeof move === 'string') {
        // "<id>:up" / "<id>:down" as `hostsFields` renders it. A crafted id,
        // or the first row up / last row down, changes nothing and just
        // re-renders; there is nothing to repair.
        const at = move.lastIndexOf(':')
        const id = move.slice(0, at)
        const dir = move.slice(at + 1)
        const from = drafted.findIndex((ch) => ch.user.id === id)
        const to = dir === 'up' ? from - 1 : dir === 'down' ? from + 1 : -1
        if (from >= 0 && to >= 0 && to < drafted.length) {
          const next = [...drafted]
          next.splice(from, 1)
          next.splice(to, 0, drafted[from]!)
          drafted = next
          notice = 'Order changed — save to keep it'
        }
      } else if (select === 'all' || select === 'none') {
        drafted = drafted.map((ch) => ({ ...ch, draft: { ...ch.draft!, selected: select === 'all' } }))
        notice = select === 'all' ? 'Every host ticked — save to keep it' : 'Every host unticked — save to keep it'
      }
      return c.html(
        eventTypeForm({
          brandName,
          user,
          csrf: c.get('csrf'),
          emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
          eventType: draft,
          questionsText: read.questionsText,
          contract,
          teams: await managedTeams(c),
          schedules: await repos.availability.listForUser(user.id),
          hostChoices: drafted,
          ...(notice ? { notice } : {}),
        }),
      )
    }

    const hostRows = sameTeam ? readHostsForm(form, draft, choices, errors) : null

    if (Object.keys(errors).length > 0) {
      return c.html(
        eventTypeForm({
          brandName,
          user,
          csrf: c.get('csrf'),
          emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
          eventType: draft,
          questionsText: read.questionsText,
          contract,
          errors,
          teams: await managedTeams(c),
          schedules: await repos.availability.listForUser(user.id),
          hostChoices: choices,
        }),
        400,
      )
    }

    const before = new Set(choices.filter((ch) => ch.selected).map((ch) => ch.user.id))
    await repos.eventTypes.update(existing.id, draft)
    if (draft.ownerTeamId !== null) {
      // Atomic replace, guarded in SQL: a host who left the team or a
      // schedule deleted since the page loaded fails the whole set, and the
      // form comes back saying so rather than storing a dangling reference.
      const ok = await repos.eventTypeHosts.replace(existing.id, sameTeam ? (hostRows ?? []) : [])
      if (!ok) {
        return c.html(
          eventTypeForm({
            brandName,
            user,
            csrf: c.get('csrf'),
            emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
            eventType: draft,
            questionsText: read.questionsText,
            contract,
            errors: { hosts: 'A host is no longer on the team, or a schedule was deleted. Reload the page and try again.' },
            teams: await managedTeams(c),
            schedules: await repos.availability.listForUser(user.id),
            hostChoices: await hostChoicesFor(c, draft),
          }),
          409,
        )
      }
      const after = sameTeam
        ? (hostRows ?? choices.map((ch) => ({ userId: ch.user.id, required: true, scheduleId: null })))
        : (await repos.teams.members(draft.ownerTeamId)).map((m) => ({ userId: m.userId, required: true, scheduleId: null }))
      await notifyNewHosts(c, draft, before, after)
    } else if (existing.ownerTeamId) {
      await repos.eventTypeHosts.replace(existing.id, [])
    }
    const connected = await saveEventContract(c, existing.id, contract, ports.clock.now())
    await advanceBookmark(c)
    return c.redirect(`/dashboard/event-types/${encodeURIComponent(existing.id)}?${connected ? 'saved=1' : 'contract=changed#contract'}`, 302)
  })

  /** The edit form with everything it needs, for the logo routes' re-render. */
  async function editFormData(c: Ctx, eventType: EventType): Promise<EventTypeFormData> {
    return {
      brandName,
      user: c.get('user'),
      csrf: c.get('csrf'),
      emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
      eventType,
      teams: await managedTeams(c),
      schedules: await c.get('repos').availability.listForUser(c.get('user').id),
      hostChoices: await hostChoicesFor(c, eventType),
      contract: await eventContractData(c, eventType.id, !!ports.seal),
    }
  }

  app.post('/dashboard/event-types/:id/logo', requireSession, async (c) => {
    // No Content-Length: read through a counter that stops at the cap (look-routes.ts).
    const tooBig = await capUndeclaredImageBody(c, brandName)
    if (tooBig) return tooBig
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const existing = await ownedEventType(c)
    if (!existing) return notFound(c)
    const stored = await storeUploadedImage(form.get('logo'))
    if (!stored.ok) return c.html(eventTypeForm({ ...(await editFormData(c, existing)), errors: { logo: stored.message } }), 400)
    await c.get('repos').eventTypes.update(existing.id, { logoKey: stored.key })
    await advanceBookmark(c)
    return c.html(eventTypeForm({ ...(await editFormData(c, { ...existing, logoKey: stored.key })), notice: 'Logo updated.' }))
  })

  app.post('/dashboard/event-types/:id/logo-shape', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const existing = await ownedEventType(c)
    if (!existing) return notFound(c)
    const shape = String(form.get('shape') ?? '')
    if (!isLogoShape(shape)) return c.html(eventTypeForm({ ...(await editFormData(c, existing)), errors: { logo: 'Choose a circle or its own proportions.' } }), 400)
    if (!existing.logoKey) return c.html(eventTypeForm({ ...(await editFormData(c, existing)), errors: { logo: 'Upload a logo first.' } }), 400)
    if (shape === 'natural' && !(await ensureFitThumb(existing.logoKey))) {
      return c.html(eventTypeForm({ ...(await editFormData(c, existing)), errors: { logo: 'The original of this logo is gone — upload it again to show it in its own proportions.' } }), 400)
    }
    await c.get('repos').eventTypes.update(existing.id, { logoShape: shape })
    await advanceBookmark(c)
    return c.html(eventTypeForm({ ...(await editFormData(c, { ...existing, logoShape: shape })), notice: shape === 'natural' ? 'Logo shown in its own proportions.' : 'Logo shown as a circle.' }))
  })

  app.post('/dashboard/event-types/:id/logo/delete', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const existing = await ownedEventType(c)
    if (!existing) return notFound(c)
    await c.get('repos').eventTypes.update(existing.id, { logoKey: null })
    await advanceBookmark(c)
    return c.html(eventTypeForm({ ...(await editFormData(c, { ...existing, logoKey: null })), notice: 'Logo removed.' }))
  })

  /** The overview's switch on each meeting: the editor's "Visible on the booking page", without opening it. */
  app.post('/dashboard/event-types/:id/visible', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const existing = await ownedEventType(c)
    if (!existing) return notFound(c)
    await c.get('repos').eventTypes.update(existing.id, { active: form.get('active') === '1' })
    await advanceBookmark(c)
    return c.redirect('/dashboard', 302)
  })

  app.post('/dashboard/event-types/:id/delete', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const existing = await ownedEventType(c)
    if (!existing) return notFound(c)
    const deleted = await c.get('repos').eventTypes.delete(existing.id, ports.clock.now())
    await advanceBookmark(c)
    if (!deleted) {
      // Deleting it would strand those guests: the queued sync reads this row
      // to render their confirmation, so the booking would exist with nobody
      // told about it. Deactivating stops new bookings without that cost.
      return c.html(
        eventTypeForm({
          brandName,
          user: c.get('user'),
          csrf: c.get('csrf'),
          emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
          eventType: existing,
          teams: await managedTeams(c),
          schedules: await c.get('repos').availability.listForUser(c.get('user').id),
          // The message below tells the admin to untick "Visible" on THIS
          // form and save; without the Hosts block that save would read
          // every host as unticked and 400.
          hostChoices: await hostChoicesFor(c, existing),
          contract: await eventContractData(c, existing.id, !!ports.seal),
          errors: {
            delete:
              'This event type still has upcoming confirmed bookings or an open poll. Cancel or close them first, or untick ' +
              '"Visible on the booking page" to stop taking new ones while keeping those meetings.',
          },
        }),
        409,
      )
    }
    return c.redirect('/dashboard', 302)
  })

  /**
   * Ownership is checked here, once, rather than trusted from the URL.
   * A team-owned event type is edited by the team's ADMINS (and the
   * instance admin) — a plain member hosts it and sees it on the home page,
   * but the same person who picks the hosts arranges the event type
   * (core/domain/teams.ts). Non-admins get the same 404 as a wrong id.
   */
  async function ownedEventType(c: Ctx, id = c.req.param('id') ?? ''): Promise<EventType | null> {
    const found = await c.get('repos').eventTypes.byId(id)
    if (!found) return null
    const user = c.get('user')
    if (found.ownerUserId === user.id) return found
    if (found.ownerTeamId && (await managesTeam(c, found.ownerTeamId))) return found
    return null
  }

  /** The signed-in user's own row on `teamId`, or null when they are not on it. */
  async function membershipOn(c: Ctx, teamId: string): Promise<TeamMember | null> {
    const memberships = await c.get('repos').teams.memberships(c.get('user').id)
    return memberships.find((m) => m.teamId === teamId) ?? null
  }

  /** `canManageTeam` for the signed-in user and one team. */
  async function managesTeam(c: Ctx, teamId: string): Promise<boolean> {
    return canManageTeam(c.get('user'), await membershipOn(c, teamId))
  }

  /** The signed-in user's teams, resolved from their memberships. */
  async function userTeams(c: Ctx): Promise<Team[]> {
    const repos = c.get('repos')
    const memberships = await repos.teams.memberships(c.get('user').id)
    const teams: Team[] = []
    for (const membership of memberships) {
      const team = await repos.teams.byId(membership.teamId)
      if (team) teams.push(team)
    }
    return teams
  }

  /**
   * The teams the signed-in user can put an event type under: the ones they
   * are an admin of, plus every team for an instance admin. Offered by the
   * event-type form's owner select, so the select never lists a team the
   * validator would then refuse.
   */
  async function managedTeams(c: Ctx): Promise<Team[]> {
    const repos = c.get('repos')
    const user = c.get('user')
    if (user.role === 'admin') return repos.teams.list()
    const memberships = await repos.teams.memberships(user.id)
    const teams: Team[] = []
    for (const membership of memberships) {
      if (!isManagingRole(membership.role)) continue
      const team = await repos.teams.byId(membership.teamId)
      if (team) teams.push(team)
    }
    return teams
  }

  // ===========================================================================
  // Dashboard — availability (named schedules)
  // ===========================================================================

  /**
   * Whose schedules a request is about. The personal routes below are about
   * the signed-in user. The team routes further down are about the member
   * named in the URL, on behalf of whom a team admin is acting — `scope`
   * carries that, and every page link and form action then hangs off the
   * team path instead of /dashboard/availability.
   */
  interface ScheduleSubject {
    subject: User
    scope?: ScheduleScope
  }

  const selfSubject = (c: Ctx): ScheduleSubject => ({ subject: c.get('user') })

  async function schedulesData(c: Ctx, who: ScheduleSubject): Promise<SchedulesPageData> {
    const repos = c.get('repos')
    const schedules = await repos.availability.listForUser(who.subject.id)
    // "set up by …" needs names for creators other than the owner. Deleted
    // creators simply stay out of the map; the page says "a team admin".
    const creatorNames: Record<string, string> = {}
    const creatorIds = new Set(
      schedules.map((sc) => sc.createdBy).filter((id): id is string => typeof id === 'string' && id !== who.subject.id),
    )
    for (const id of creatorIds) {
      const creator = await repos.users.byId(id)
      if (creator) creatorNames[id] = creator.name || creator.slug
    }
    return {
      brandName,
      user: c.get('user'),
      csrf: c.get('csrf'),
      emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
      schedules,
      creatorNames,
      ...(who.scope ? { scope: who.scope } : { teamEvents: await teamEventsFor(c, who.subject) }),
    }
  }

  /**
   * The team event types `subject` hosts — explicitly, or as a member of a
   * team whose event type has no explicit set — with their per-event
   * schedule choice. The "Team events" section of the personal page.
   */
  async function teamEventsFor(c: Ctx, subject: User): Promise<TeamEventChoice[]> {
    const repos = c.get('repos')
    const out: TeamEventChoice[] = []
    for (const membership of await repos.teams.memberships(subject.id)) {
      const team = await repos.teams.byId(membership.teamId)
      if (!team) continue
      for (const eventType of await repos.eventTypes.listForTeam(team.id)) {
        const rows = await repos.eventTypeHosts.forEventType(eventType.id)
        const mine = rows.find((r) => r.userId === subject.id)
        if (rows.length > 0 && !mine) continue
        out.push({ eventType, teamName: team.name, scheduleId: mine?.scheduleId ?? null })
      }
    }
    return out
  }

  app.post('/dashboard/availability/team-events/:eventTypeId', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const user = c.get('user')
    const repos = c.get('repos')
    const who = selfSubject(c)
    const eventType = await repos.eventTypes.byId(c.req.param('eventTypeId') ?? '')
    const choice = eventType
      ? (await teamEventsFor(c, user)).find((te) => te.eventType.id === eventType.id)
      : undefined
    if (!eventType || !choice || !eventType.ownerTeamId) return notFound(c)

    const raw = String(form.get('scheduleId') ?? '').trim()
    const scheduleId = raw === '' ? null : raw
    const errorKey = `team-event-${eventType.id}`
    if (scheduleId && !(await repos.availability.byId(user.id, scheduleId))) {
      return c.html(schedulesPage({ ...(await schedulesData(c, who)), errors: { [errorKey]: 'Not one of your schedules' } }), 400)
    }

    // No explicit set yet: the host's choice makes it explicit — every
    // current member, required, as the implicit set already meant. Insert-
    // if-absent, not replace: two hosts converting at the same moment each
    // keep their own row, and the setSchedule below is the only write that
    // touches THIS host's. From here on an admin edits the list; new
    // members no longer join it automatically, and the form says so.
    if ((await repos.eventTypeHosts.forEventType(eventType.id)).length === 0) {
      const members = await repos.teams.members(eventType.ownerTeamId)
      await repos.eventTypeHosts.ensure(
        eventType.id,
        members.map((m) => ({ userId: m.userId, required: true, scheduleId: null, rrWeight: null })),
      )
    }
    const ok = await repos.eventTypeHosts.setSchedule(eventType.id, user.id, scheduleId)
    if (!ok) {
      return c.html(
        schedulesPage({ ...(await schedulesData(c, who)), errors: { [errorKey]: 'That could not be saved — reload and try again.' } }),
        409,
      )
    }
    await advanceBookmark(c)
    return c.html(schedulesPage({ ...(await schedulesData(c, who)), notice: `"${eventType.title}" now uses ${scheduleId ? 'that schedule' : 'your default schedule'}` }))
  })

  /** Scoped by the subject, same reasoning as `managedTeam` — no cross-user id-guessing. */
  async function subjectSchedule(c: Ctx, who: ScheduleSubject, param: string): Promise<Schedule | null> {
    return c.get('repos').availability.byId(who.subject.id, c.req.param(param) ?? '')
  }

  function scheduleFormData(c: Ctx, who: ScheduleSubject, schedule: Schedule): ScheduleFormData {
    return {
      brandName,
      user: c.get('user'),
      csrf: c.get('csrf'),
      emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
      schedule,
      ...(who.scope ? { scope: who.scope } : {}),
    }
  }

  async function listSchedules(c: Ctx, who: ScheduleSubject): Promise<Response> {
    return c.html(schedulesPage(await schedulesData(c, who)))
  }

  async function createSchedule(c: Ctx, who: ScheduleSubject): Promise<Response> {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const repos = c.get('repos')
    // Starts as a copy of the default's hours — a blank week is a worse
    // starting point than "the same as what already works," and the host
    // edits it immediately after on its own page anyway.
    const base = (await repos.availability.forUser(who.subject.id)) ?? defaultSchedule(who.subject, '')
    const created = await repos.availability.create(
      who.subject.id,
      {
        id: `sch_${ports.crypto.randomToken(12)}`,
        userId: who.subject.id,
        name: 'New schedule',
        isDefault: false,
        timezone: base.timezone,
        weekly: base.weekly,
        overrides: [],
      },
      c.get('user').id,
    )
    await advanceBookmark(c)
    const basePath = who.scope?.basePath ?? '/dashboard/availability'
    return c.redirect(`${basePath}/${encodeURIComponent(created.id)}`, 302)
  }

  async function editSchedule(c: Ctx, who: ScheduleSubject, param: string): Promise<Response> {
    const schedule = await subjectSchedule(c, who, param)
    if (!schedule) return notFound(c)
    return c.html(scheduleForm(scheduleFormData(c, who, schedule)))
  }

  async function saveSchedule(c: Ctx, who: ScheduleSubject, param: string): Promise<Response> {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const actor = c.get('user')
    const repos = c.get('repos')
    const schedule = await subjectSchedule(c, who, param)
    if (!schedule) return notFound(c)

    const weeklyDraft = readWeeklyDraftFromForm(form)
    // The editor's Default switch: it can hand the default to this schedule, never take it away.
    const makeDefault = !schedule.isDefault && form.get('default') === 'on'

    // Every day's editor renders at least one range row (`dayRow`,
    // pages/dashboard.ts), so a POST from THIS form always carries a
    // `day-N-start-0` field per day, even when it's blank. Zero ranges on
    // every single day means the POST came from the OLD single-text-field
    // layout instead (a tab left open across a deploy) — parsing that as
    // "every day disabled" would silently blank the whole schedule on save.
    if (weeklyDraft.every((d) => d.ranges.length === 0)) {
      return c.html(
        shellHead({ title: 'Request not accepted', brandName }) +
          errorPage('Request not accepted', 'This page was open from before an update. Reload and try again.') +
          shellFoot(),
        409,
      )
    }

    // "+ Add range" and "Remove": no-JS-safe `formnovalidate` submits that
    // add or drop one range row on ONE day and re-render — never a save.
    // The rest of the form's in-progress values round-trip through
    // `weeklyDraft` (every day, not just the one that changed), `nameValue`,
    // `timezoneValue` and `overridesText`, rather than reverting to whatever
    // is in D1 — same reasoning as the rejected-save path just below. Losing
    // an edited timezone here would be worse than a display glitch: the
    // eventual save would write the host's hours under the OLD zone,
    // silently offering guests the wrong wall-clock times. Overrides is
    // echoed as RAW TEXT rather than parsed — this branch never saves, so a
    // half-finished line has no business being validated (let alone silently
    // dropped) yet.
    const addRangeDay = form.get('add-range')
    const removeRange = form.get('remove-range')
    if (typeof addRangeDay === 'string' || typeof removeRange === 'string') {
      if (typeof addRangeDay === 'string') {
        const day = Number(addRangeDay)
        if (Number.isInteger(day) && day >= 0 && day < 7 && weeklyDraft[day]!.ranges.length < MAX_RANGES_PER_DAY) {
          weeklyDraft[day]!.ranges.push({ start: '', end: '' })
        }
      } else {
        // "<day>-<index>" as `dayRow` renders it. Anything else — a crafted
        // POST, or an index past the rows this submit actually carried —
        // changes nothing and just re-renders; there is nothing to repair.
        const match = /^([0-6])-(\d{1,2})$/.exec(String(removeRange))
        if (match) {
          const ranges = weeklyDraft[Number(match[1])]!.ranges
          const index = Number(match[2])
          if (index < ranges.length) ranges.splice(index, 1)
        }
      }
      const nameValue = String(form.get('name') ?? '')
      const timezoneValue = String(form.get('timezone') ?? '').trim()
      const overridesText = String(form.get('overrides') ?? '')
      const draft: Schedule = {
        ...schedule,
        name: nameValue || schedule.name,
        timezone: isValidTimeZone(timezoneValue) ? timezoneValue : schedule.timezone,
      }
      return c.html(scheduleForm({ ...scheduleFormData(c, who, draft), nameValue, weeklyDraft, overridesText, makeDefault }))
    }

    const errors: Record<string, string> = {}

    const name = String(form.get('name') ?? '').trim()
    if (name === '' || name.length > 120) errors['schedule-name'] = 'Required, up to 120 characters'

    const timezone = String(form.get('timezone') ?? '').trim()
    if (!isValidTimeZone(timezone)) errors['timezone'] = 'Not a recognised timezone name'

    const { weekly, errors: weeklyErrors } = parseWeeklyDraft(weeklyDraft)
    Object.assign(errors, weeklyErrors)

    const overrides = parseOverrides(String(form.get('overrides') ?? ''))
    if (overrides === null) errors['overrides'] = 'Use lines like 2026-12-24 10:00-14:00'

    const draft: Schedule = {
      ...schedule,
      name: name === '' ? schedule.name : name,
      timezone: isValidTimeZone(timezone) ? timezone : schedule.timezone,
      weekly,
      overrides: overrides ?? [],
    }

    if (Object.keys(errors).length > 0) {
      // Same reasoning as the add-range branch's `overridesText`: echo the
      // raw typed lines, not `draft.overrides` (which is `[]` whenever
      // `overrides` is exactly the field that failed to parse) — otherwise a
      // reject on ANY field wipes every override line the host just typed,
      // including the ones that were valid, right when the error message is
      // pointing at this box asking them to fix it.
      return c.html(
        scheduleForm({
          ...scheduleFormData(c, who, draft),
          errors,
          weeklyDraft,
          overridesText: String(form.get('overrides') ?? ''),
          makeDefault,
        }),
        400,
      )
    }

    await repos.availability.update(
      who.subject.id,
      schedule.id,
      { name: draft.name, timezone: draft.timezone, weekly: draft.weekly, overrides: draft.overrides },
      actor.id,
    )
    // False only if the schedule vanished meanwhile; the old default then stays, as on the list.
    const isDefault = schedule.isDefault || (makeDefault && (await repos.availability.setDefault(who.subject.id, schedule.id)))
    // The booking page renders the host's month grid in `users.tz`, so for
    // the DEFAULT schedule specifically, leaving the two to drift would show
    // a calendar that disagrees with the schedule actually in effect for
    // most of the host's event types. A non-default schedule's timezone has
    // no such single-field mirror to keep in sync. The subject's row, not
    // the actor's: an admin editing a member's default moves the MEMBER's
    // calendar.
    if (isDefault && draft.timezone !== who.subject.tz) {
      await repos.users.update(who.subject.id, { tz: draft.timezone })
    }
    await advanceBookmark(c)

    const chromeUser = !who.scope && isDefault ? { ...actor, tz: draft.timezone } : actor
    return c.html(scheduleForm({ ...scheduleFormData(c, who, { ...draft, isDefault }), user: chromeUser, notice: 'Schedule saved' }))
  }

  async function duplicateSchedule(c: Ctx, who: ScheduleSubject, param: string): Promise<Response> {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const repos = c.get('repos')
    const schedule = await subjectSchedule(c, who, param)
    if (!schedule) return notFound(c)

    // The 120-char cap enforced on the name field (both here and on the
    // create/edit forms) applies to the GENERATED name too — an untruncated
    // "${name} copy" on an already-120-char schedule would insert a 125-char
    // name today and then refuse to save on the very next edit, since that
    // route re-validates the same limit.
    const copyName = `${schedule.name} copy`.slice(0, 120)
    await repos.availability.create(
      who.subject.id,
      {
        id: `sch_${ports.crypto.randomToken(12)}`,
        userId: who.subject.id,
        name: copyName,
        isDefault: false,
        timezone: schedule.timezone,
        weekly: schedule.weekly,
        overrides: schedule.overrides,
      },
      c.get('user').id,
    )
    await advanceBookmark(c)
    return c.html(schedulesPage({ ...(await schedulesData(c, who)), notice: 'Schedule duplicated' }))
  }

  async function setDefaultSchedule(c: Ctx, who: ScheduleSubject, param: string): Promise<Response> {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const repos = c.get('repos')
    const schedule = await subjectSchedule(c, who, param)
    if (!schedule) return notFound(c)
    if (schedule.isDefault) return c.html(schedulesPage(await schedulesData(c, who))) // stale page double-submit

    const didSetDefault = await repos.availability.setDefault(who.subject.id, schedule.id)
    if (!didSetDefault) {
      // Refused because the target vanished between the read above and this
      // write (a concurrent delete from another tab) — the repository's own
      // guard already keeps the OLD default intact for exactly this case, so
      // there is nothing to roll back here. A stale-page no-op, same
      // distinction as team-member removal and admin demotion elsewhere.
      await advanceBookmark(c)
      return c.html(schedulesPage(await schedulesData(c, who)))
    }
    // Mirrors the save route's reasoning: the booking page renders in
    // `users.tz`, which must track whichever schedule is now the default.
    if (schedule.timezone !== who.subject.tz) await repos.users.update(who.subject.id, { tz: schedule.timezone })
    await advanceBookmark(c)
    const owner = who.scope ? `${who.subject.name || who.subject.slug}'s` : 'your'
    return c.html(
      schedulesPage({ ...(await schedulesData(c, who)), notice: `"${schedule.name}" is now ${owner} default` }),
    )
  }

  app.get('/dashboard/availability', requireSession, (c) => listSchedules(c, selfSubject(c)))
  app.post('/dashboard/availability/new', requireSession, (c) => createSchedule(c, selfSubject(c)))
  app.get('/dashboard/availability/:id', requireSession, (c) => editSchedule(c, selfSubject(c), 'id'))
  app.post('/dashboard/availability/:id', requireSession, (c) => saveSchedule(c, selfSubject(c), 'id'))
  app.post('/dashboard/availability/:id/duplicate', requireSession, (c) => duplicateSchedule(c, selfSubject(c), 'id'))
  app.post('/dashboard/availability/:id/set-default', requireSession, (c) => setDefaultSchedule(c, selfSubject(c), 'id'))

  // Delete is personal-only, by design: an admin sets a member's
  // availability up; what of theirs goes away is the member's call.
  app.post('/dashboard/availability/:id/delete', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const who = selfSubject(c)
    const user = c.get('user')
    const repos = c.get('repos')
    const schedule = await subjectSchedule(c, who, 'id')
    // A stale page double-submit (already gone) is a no-op, same distinction
    // as team-member removal and admin demotion below.
    if (!schedule) return c.html(schedulesPage(await schedulesData(c, who)))

    const deleted = await repos.availability.delete(user.id, schedule.id)
    if (!deleted) {
      // The guard refuses for three different reasons (default, last
      // remaining, or still referenced by an event type) — cheap to
      // distinguish here since the page just re-fetched the full list.
      const reason = schedule.isDefault
        ? 'Cannot delete your default schedule — set another one as default first.'
        : 'Cannot delete a schedule an event type is still using.'
      return c.html(schedulesPage({ ...(await schedulesData(c, who)), errors: { [`schedule-${schedule.id}`]: reason } }), 400)
    }
    await advanceBookmark(c)
    return c.html(schedulesPage({ ...(await schedulesData(c, who)), notice: 'Schedule deleted' }))
  })

  // ===========================================================================
  // Dashboard — teams
  //
  // Permission model (core/domain/teams.ts): a team's ADMINS manage its
  // members, roles, event types and — on each member's behalf — availability.
  // A plain member hosts meetings and adjusts their own hours. The instance
  // admin manages every team, member or not. Deleting a whole team is
  // deliberately out of scope; the page copy says so.
  // ===========================================================================

  /**
   * Everything the teams page renders: the signed-in user's own teams, and
   * for an instance admin every other team on the instance as well, marked
   * as such.
   */
  async function teamsData(
    c: Ctx,
  ): Promise<Pick<TeamsPageData, 'brandName' | 'user' | 'csrf' | 'emailDelivery' | 'teams' | 'invitations'>> {
    const repos = c.get('repos')
    const user = c.get('user')
    const now = ports.clock.now()
    const memberships = await repos.teams.memberships(user.id)
    const views: TeamView[] = []
    const seen = new Set<string>()
    const view = async (team: Team, viaInstanceAdmin: boolean): Promise<TeamView> => {
      const members = []
      for (const member of await repos.teams.members(team.id)) {
        members.push({ member, user: await repos.users.byId(member.userId) })
      }
      const canManage = canManageTeam(user, memberships.find((m) => m.teamId === team.id))
      const channels = canManage ? await repos.channels.listForOwner('team', team.id) : undefined
      // Invitations are the admins' business: a plain member never sees who
      // else was asked.
      const invites = canManage
        ? (await repos.teamInvites.listForTeam(team.id)).map((invite) => ({ invite, expired: invite.expiresAt <= now }))
        : undefined
      return {
        team,
        members,
        canManage,
        ...(viaInstanceAdmin ? { viaInstanceAdmin } : {}),
        ...(channels ? { channels } : {}),
        ...(invites ? { invites } : {}),
      }
    }
    for (const team of await userTeams(c)) {
      seen.add(team.id)
      views.push(await view(team, false))
    }
    if (user.role === 'admin') {
      for (const team of await repos.teams.list()) {
        if (!seen.has(team.id)) views.push(await view(team, true))
      }
    }
    // Invitations waiting for THIS account, so someone who signed in without
    // the link still finds them.
    const invitations: InvitationForYou[] = []
    for (const invite of await repos.teamInvites.listForEmail(user.email, now)) {
      const team = await repos.teams.byId(invite.teamId)
      if (!team) continue
      const inviter = await repos.users.byId(invite.invitedBy)
      invitations.push({ invite, teamName: team.name, inviterName: inviter ? inviter.name || inviter.slug : 'A team admin' })
    }
    return {
      brandName,
      user,
      csrf: c.get('csrf'),
      emailDelivery,
      ...(emailProblem ? { emailProblem } : {}),
      teams: views,
      ...(invitations.length > 0 ? { invitations } : {}),
    }
  }

  /**
   * The team the URL names, IF the signed-in user manages it. Anyone else —
   * outsider or plain member — gets the same 404 as a wrong id: confirming
   * the team exists would leak instance structure to anyone with an account.
   */
  async function managedTeam(c: Ctx): Promise<Team | null> {
    const teamId = c.req.param('id') ?? ''
    if (!(await managesTeam(c, teamId))) return null
    return c.get('repos').teams.byId(teamId)
  }

  /**
   * A member of the managed team, as the subject of the availability routes
   * below. Not a member (any more) → 404, same as the team itself.
   */
  async function managedMember(c: Ctx): Promise<ScheduleSubject | null> {
    const team = await managedTeam(c)
    if (!team) return null
    const repos = c.get('repos')
    const userId = c.req.param('userId') ?? ''
    if (!(await repos.teams.members(team.id)).some((m) => m.userId === userId)) return null
    const subject = await repos.users.byId(userId)
    if (!subject) return null
    const basePath = `/dashboard/teams/${encodeURIComponent(team.id)}/members/${encodeURIComponent(userId)}/availability`
    return { subject, scope: { subject, team, basePath } }
  }

  app.get('/dashboard/teams', requireSession, async (c) =>
    c.html(
      teamsPage({
        ...(await teamsData(c)),
        ...(c.req.query('created') ? { notice: 'Team created. You are its first member.' } : {}),
      }),
    ),
  )

  app.post('/dashboard/teams', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const user = c.get('user')
    const repos = c.get('repos')
    const name = String(form.get('name') ?? '').trim()
    const raw = String(form.get('slug') ?? '').trim()
    const errors: Record<string, string> = {}

    if (name === '' || name.length > 120) errors['team-name'] = 'Give the team a name (up to 120 characters)'

    // Same slug rules and the same TWO-table collision check as the settings
    // slug-change route, for the same reason: `bookingPageContext` resolves a
    // public page's owner slug against users OR teams, so a team slug
    // colliding with an existing user's slug makes /that-slug/<event>
    // ambiguous. Case is refused rather than folded, as in settings.
    //
    // The collision lookup runs BEFORE the reserved-word check: a slug that
    // is both (a team on "support" from before the word was reserved) is
    // refused for the reason the host can see and act on — who has it —
    // rather than a reservation they have no way to verify. Format errors
    // still come first; a malformed slug cannot be anyone's.
    if (raw !== raw.toLowerCase()) {
      errors['team-slug'] = 'Lowercase letters, numbers and hyphens only'
    } else {
      const validation = validateSlug(raw)
      if (!validation.ok && validation.reason !== 'reserved') {
        errors['team-slug'] = validation.message ?? 'Not a valid slug'
      } else {
        const [existingUser, existingTeam] = await Promise.all([
          repos.users.bySlug(raw),
          repos.teams.bySlug(raw),
        ])
        const owner = existingUser ? existingUser.name || existingUser.slug : existingTeam?.name
        if (owner !== undefined) errors['team-slug'] = `That slug is already taken by ${owner}`
        else if (!validation.ok) errors['team-slug'] = validation.message ?? 'Not a valid slug'
      }
    }

    if (Object.keys(errors).length > 0) {
      return c.html(
        teamsPage({ ...(await teamsData(c)), nameValue: name, slugValue: raw, errors }),
        400,
      )
    }

    // Read-then-write: a concurrent create of the same slug — by another
    // team, a signup, or a slug change — can slip past the check above and
    // hit teams_slug_idx or the shared slug_claims constraint instead
    //. That window is a form re-submit away from fixed, so
    // createWithFirstMember catches the constraint and returns null rather
    // than growing the repository a compare-and-swap for it — but the
    // caller still has to turn that into the same form error, not an
    // uncaught 500.
    // The creator is the first member, in the SAME atomic write as the team
    // row — a team with no members can be seen and managed by nobody, and a
    // transient failure between two separate inserts would strand exactly
    // that, with the slug squatted forever.
    const created = await repos.teams.createWithFirstMember(
      { id: `team_${ports.crypto.randomToken(12)}`, name, slug: raw, logoKey: null },
      { userId: user.id, role: 'admin', rrWeight: 1 },
    )
    if (!created) {
      return c.html(
        teamsPage({
          ...(await teamsData(c)),
          nameValue: name,
          slugValue: raw,
          errors: { 'team-slug': 'That slug is already taken' },
        }),
        400,
      )
    }
    await advanceBookmark(c)
    return c.redirect('/dashboard/teams?created=1', 302)
  })

  /**
   * Invite someone to the team by email (core/domain/team-invites.ts).
   *
   * This route used to put an existing account on the team instantly,
   * without asking, and refused anyone without an account. Now it stores an
   * invitation and emails a link; the person joins only by accepting it,
   * signed in with that address. Entering a current member's address still
   * changes their weight, as before, and sends nothing.
   *
   * Everyone joins as a member — the form has no role field, same as the
   * old one; a team admin promotes them afterwards.
   */
  app.post('/dashboard/teams/:id/members', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const team = await managedTeam(c)
    if (!team) return notFound(c)

    const repos = c.get('repos')
    const emailRaw = String(form.get('email') ?? '').trim()
    const weightRaw = String(form.get('weight') ?? '').trim()
    const weight = weightRaw === '' ? 1 : Number(weightRaw)
    const errors: Record<string, string> = {}
    if (emailRaw === '') errors[`email-${team.id}`] = 'Enter an email address'
    if (!Number.isInteger(weight) || weight < 1 || weight > 100) {
      errors[`weight-${team.id}`] = 'A whole number from 1 to 100'
    }
    const failed = async (status: 400 | 429 | 502, extra: Record<string, string> = {}, headers?: Record<string, string>) =>
      c.html(
        teamsPage({
          ...(await teamsData(c)),
          addValues: { teamId: team.id, email: emailRaw, weight: weightRaw },
          errors: { ...errors, ...extra },
        }),
        status,
        headers,
      )
    if (Object.keys(errors).length > 0) return failed(400)

    const result = await inviteToTeam(
      {
        repos,
        crypto: ports.crypto,
        email: ports.email,
        rateLimiter: ports.rateLimiter,
        config: ports.config,
        signupPolicy: await effectiveSignupPolicy(repos),
      },
      { team, inviter: c.get('user'), email: emailRaw, role: 'member', rrWeight: weight, now: ports.clock.now() },
    )
    switch (result.status) {
      case 'malformed':
        return failed(400, { [`email-${team.id}`]: 'That does not look like an email address' })
      case 'signups_closed':
        return failed(400, {
          [`email-${team.id}`]: `${result.email} has no account here, and sign-ups are closed for that address. An instance admin can allow it under Admin.`,
        })
      case 'too_many_pending':
        return failed(400, {
          [`invites-${team.id}`]: `This team already has ${MAX_PENDING_INVITES_PER_TEAM} invitations waiting. Revoke some, or wait for answers.`,
        })
      case 'rate_limited':
        return failed(429, { [`invites-${team.id}`]: 'Too many invitations sent. Try again later.' }, {
          'retry-after': String(result.retryAfterSeconds),
        })
      case 'already_member':
        if (result.weightChanged) await advanceBookmark(c)
        return c.html(
          teamsPage({
            ...(await teamsData(c)),
            notice: `${result.email} is already on ${team.name}, so no invitation was sent.${result.weightChanged ? ` Their weight is now ${weight}.` : ''}`,
          }),
        )
      case 'email_failed':
        await advanceBookmark(c)
        return c.html(
          teamsPage({
            ...(await teamsData(c)),
            errors: {
              [`invites-${team.id}`]: `The invitation to ${result.email} is saved, but the email could not be sent. Use Send again in a moment.`,
            },
          }),
          502,
        )
      case 'sent':
        await advanceBookmark(c)
        return c.html(
          teamsPage({
            ...(await teamsData(c)),
            notice: `Invitation sent to ${result.email}. They join ${team.name} when they accept.`,
          }),
        )
    }
  })

  /** Withdraw an invitation: its link stops working at once. */
  app.post('/dashboard/teams/:id/invites/:inviteId/revoke', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const team = await managedTeam(c)
    if (!team) return notFound(c)

    const repos = c.get('repos')
    const inviteId = c.req.param('inviteId') ?? ''
    const invite = (await repos.teamInvites.listForTeam(team.id)).find((i) => i.id === inviteId)
    // Scoped to this team inside the delete: an admin of one team cannot
    // revoke another team's invitation by putting its id in this URL.
    const revoked = await repos.teamInvites.revoke(team.id, inviteId)
    // Already answered, revoked or replaced — a stale page's submit.
    if (!revoked || !invite) return c.html(teamsPage(await teamsData(c)))
    await advanceBookmark(c)
    return c.html(
      teamsPage({ ...(await teamsData(c)), notice: `Invitation to ${invite.email} revoked. Its link no longer works.` }),
    )
  })

  // ---------------------------------------------------------------------------
  // The invited person's side. The link's page serves signed-in and
  // signed-out visitors alike; Accept and Decline are session + CSRF POSTs
  // like every other dashboard form, and the repository refuses them
  // unless the signed-in account's email is the invited address.
  // ---------------------------------------------------------------------------

  /** The visitor's session, if any — `requireSession` without the redirect. */
  async function optionalSession(c: Ctx): Promise<{ user: User; repos: Repositories; csrf: string } | null> {
    const cookie = readSessionCookie(c)
    if (!cookie) return null
    const auth = await validateSession(
      { repos: ports.repositories({ consistency: 'bookmark' }), crypto: ports.crypto },
      cookie,
      ports.clock.now(),
    )
    if (!auth) return null
    return {
      user: auth.user,
      repos: ports.repositories(sessionScope(auth.session)),
      csrf: await csrfTokenFor(hash, auth.session.idHash),
    }
  }

  /**
   * The page the emailed link opens. A GET never changes anything — mail
   * scanners and link previews open it too — so joining is a separate POST.
   */
  app.get('/dashboard/invite', async (c) => {
    // The token is in this page's address: never cached, never sent on as a referrer.
    c.header('cache-control', 'private, no-store')
    c.header('referrer-policy', 'no-referrer')
    const auth = await optionalSession(c)
    const repos = auth ? auth.repos : ports.repositories({ consistency: 'bookmark' })
    const chrome = auth
      ? { brandName, user: auth.user, csrf: auth.csrf, emailDelivery, ...(emailProblem ? { emailProblem } : {}) }
      : undefined
    const invite = await findInviteByToken({ repos, crypto: ports.crypto }, c.req.query('token') ?? '', ports.clock.now())
    const team = invite ? await repos.teams.byId(invite.teamId) : null
    if (!invite || !team) return c.html(teamInvitePage({ state: 'invalid', brandName, ...(chrome ? { chrome } : {}) }), 404)
    if (!chrome) {
      const policy = await effectiveSignupPolicy(repos)
      return c.html(
        teamInvitePage({ state: 'signed_out', brandName, signupsOpen: policy.mode === 'open', localInbox: isLocalInbox(ports.config) }),
      )
    }
    // Signed in as someone else: refused, and the team is not named — the
    // visitor may be a stranger holding a forwarded link.
    if (!isInvitee(chrome.user, invite)) return c.html(teamInvitePage({ state: 'wrong_account', chrome }), 403)
    const inviter = await repos.users.byId(invite.invitedBy)
    return c.html(
      teamInvitePage({
        state: 'ready',
        chrome,
        invite,
        teamName: team.name,
        inviterName: inviter ? inviter.name || inviter.slug : 'A team admin',
      }),
    )
  })

  /** One refusal for every reason — unknown, expired, used, or another address — so a stranger learns nothing. */
  function inviteRefused(c: Ctx): Response | Promise<Response> {
    return c.html(
      teamInvitePage({
        state: 'invalid',
        brandName,
        chrome: { brandName, user: c.get('user'), csrf: c.get('csrf'), emailDelivery, ...(emailProblem ? { emailProblem } : {}) },
      }),
      400,
    )
  }

  app.post('/dashboard/invite/accept', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const result = await acceptTeamInvite(
      { repos: c.get('repos') },
      { inviteId: String(form.get('invite') ?? ''), user: c.get('user'), now: ports.clock.now() },
    )
    if (!result.ok) return inviteRefused(c)
    await advanceBookmark(c)
    return c.html(teamsPage({ ...(await teamsData(c)), notice: `You joined ${result.team?.name ?? 'the team'}.` }))
  })

  app.post('/dashboard/invite/decline', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const result = await declineTeamInvite(
      { repos: c.get('repos') },
      { inviteId: String(form.get('invite') ?? ''), user: c.get('user'), now: ports.clock.now() },
    )
    if (!result.ok) return inviteRefused(c)
    await advanceBookmark(c)
    return c.html(
      teamsPage({ ...(await teamsData(c)), notice: `You declined the invitation to ${result.team?.name ?? 'the team'}.` }),
    )
  })

  app.post('/dashboard/teams/:id/members/:userId/remove', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const team = await managedTeam(c)
    if (!team) return notFound(c)

    const repos = c.get('repos')
    const members = await repos.teams.members(team.id)
    const target = members.find((m) => m.userId === c.req.param('userId'))
    // A stale page double-submit: the member is already gone, nothing to do.
    if (!target) return c.html(teamsPage(await teamsData(c)))

    // A team must keep at least one member — with zero, nobody's memberships
    // resolve it, so it becomes unmanageable by everyone forever (deleting
    // teams is out of scope this pass). The guard lives INSIDE the delete
    // statement (removeMemberGuarded), so two concurrent removals on a
    // two-member team cannot both pass a separate count and zero the team
    // out. The page hides the button on the only member as well.
    const removed = await repos.teams.removeMemberGuarded(team.id, target.userId)
    if (!removed) {
      // Refused for one of two reasons, and only one is an error: the target
      // being the last member. Already-gone (a concurrent removal or a stale
      // page's double submit) is a no-op — same distinction as admin
      // demotion.
      const still = (await repos.teams.members(team.id)).some((m) => m.userId === target.userId)
      if (!still) return c.html(teamsPage(await teamsData(c)))
      // Three guards share the statement; the page just re-read the state
      // that tells them apart. Required-host first, since it is the one
      // with something the admin can go and change.
      const requiredOn = await repos.eventTypeHosts.requiredOn(team.id, target.userId)
      const reason =
        requiredOn.length > 0
          ? `Still a required host on ${requiredOn.map((et) => `"${et.title}"`).join(', ')} — take them off it, or make them optional, first.`
          : 'A team must keep at least one member, and at least one admin.'
      return c.html(teamsPage({ ...(await teamsData(c)), errors: { [`members-${team.id}`]: reason } }), 400)
    }
    await advanceBookmark(c)
    // Removing YOURSELF is allowed — the page after the write simply no
    // longer lists that team, which is the honest rendering of what happened.
    return c.html(teamsPage({ ...(await teamsData(c)), notice: 'Member removed.' }))
  })

  /**
   * Leave a team: a signed-in member removes THEMSELVES — the session's
   * user, never an id from the request, so there is nobody else this route
   * can take off a team. Joining takes the person's consent (the invitation
   * flow above); leaving does not need anyone else's.
   *
   * The same guarded delete as an admin's Remove, except that being a
   * required host does not hold anyone back (an admin cannot keep a member
   * on a team by leaving them required): their host rows go with them and
   * the bookings they already host stay theirs. Two refusals remain, each
   * named: the team's only member, its last admin.
   */
  app.post('/dashboard/teams/:id/leave', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const repos = c.get('repos')
    const user = c.get('user')
    const teamId = c.req.param('id') ?? ''
    // Not on the team: the same 404 as a wrong id — an instance admin
    // managing a team they are not on has nothing to leave either.
    const membership = (await repos.teams.memberships(user.id)).find((m) => m.teamId === teamId)
    const team = membership ? await repos.teams.byId(teamId) : null
    if (!membership || !team) return notFound(c)

    const left = await repos.teams.removeMemberGuarded(team.id, user.id, { ignoreRequiredHost: true })
    if (!left) {
      const members = await repos.teams.members(team.id)
      // Already gone — a double submit, or an admin removed them meanwhile.
      if (!members.some((m) => m.userId === user.id)) return c.html(teamsPage(await teamsData(c)))
      const reason =
        members.length <= 1
          ? `You can't leave ${team.name}: you are its only member.`
          : `You can't leave ${team.name}: you are its last admin. Make someone else an admin first.`
      return c.html(teamsPage({ ...(await teamsData(c)), errors: { [`members-${team.id}`]: reason } }), 400)
    }
    await advanceBookmark(c)
    return c.html(teamsPage({ ...(await teamsData(c)), notice: `You left ${team.name}.` }))
  })

  /**
   * Rename or re-slug a team. The slug rules and the two-table collision
   * check are the settings page's, for the same reason: a team's slug is
   * the first segment of its booking links and shares one namespace with
   * every user's. Changing it breaks every link already shared — the page
   * says so next to the field.
   */
  app.post('/dashboard/teams/:id', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const team = await managedTeam(c)
    if (!team) return notFound(c)

    const repos = c.get('repos')
    const name = String(form.get('name') ?? '').trim()
    const raw = String(form.get('slug') ?? '').trim()
    const showName = form.get('show_name') === '1'
    const errors: Record<string, string> = {}
    if (name === '' || name.length > 120) errors[`team-name-${team.id}`] = 'Give the team a name (up to 120 characters)'
    if (raw !== raw.toLowerCase()) {
      errors[`team-slug-${team.id}`] = 'Lowercase letters, numbers and hyphens only'
    } else if (raw !== team.slug) {
      const [existingUser, existingTeam] = await Promise.all([repos.users.bySlug(raw), repos.teams.bySlug(raw)])
      if (existingUser) errors[`team-slug-${team.id}`] = `That slug is already taken by ${existingUser.name || existingUser.slug}`
      else if (existingTeam) errors[`team-slug-${team.id}`] = `That slug is already taken by ${existingTeam.name}`
      else {
        const validation = validateSlug(raw)
        if (!validation.ok) errors[`team-slug-${team.id}`] = validation.message ?? 'Not a valid slug'
      }
    }
    if (Object.keys(errors).length > 0) {
      return c.html(teamsPage({ ...(await teamsData(c)), editValues: { teamId: team.id, name, slug: raw, showName }, errors }), 400)
    }
    const patch = {
      ...(name !== team.name ? { name } : {}),
      ...(raw !== team.slug ? { slug: raw } : {}),
      ...(showName !== (team.showName !== false) ? { showName } : {}),
    }
    if (Object.keys(patch).length === 0) return c.html(teamsPage({ ...(await teamsData(c)), notice: 'Nothing to change.' }))
    const ok = await repos.teams.update(team.id, patch)
    if (!ok) {
      return c.html(
        teamsPage({ ...(await teamsData(c)), editValues: { teamId: team.id, name, slug: raw, showName }, errors: { [`team-slug-${team.id}`]: 'That slug is already taken' } }),
        400,
      )
    }
    await advanceBookmark(c)
    return c.html(teamsPage({ ...(await teamsData(c)), notice: raw !== team.slug ? `Team updated. Its booking links now start with /${raw}.` : 'Team updated.' }))
  })

  /**
   * A team's booking-page look: the same form and rules as a host's own on
   * Settings, behind the same gate as every other team setting —
   * `managedTeam` lets the team's admins and the instance admin through and
   * gives everyone else, plain members included, the same 404 as a wrong id.
   */
  async function teamLookPage(
    c: Ctx,
    team: Team,
    extra: { notice?: string; errors?: Record<string, string> },
    status = 200,
  ): Promise<Response> {
    return c.html(teamsPage({ ...(await teamsData(c)), lookTeamId: team.id, ...extra }), status as 200)
  }

  app.post('/dashboard/teams/:id/look', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const team = await managedTeam(c)
    if (!team) return notFound(c)
    const result = lookColorsFromForm(lookFormInput(form), team)
    if (!result.ok) return teamLookPage(c, team, { errors: lookErrors(result.errors, `-${team.id}`) }, 400)
    if (Object.keys(result.patch).length === 0) return teamLookPage(c, team, { notice: 'Nothing to change.' })
    await c.get('repos').teams.update(team.id, result.patch)
    await advanceBookmark(c)
    return teamLookPage(c, team, { notice: `${team.name}: ${lookNotice(result.patch)}` })
  })

  app.post('/dashboard/teams/:id/look/image', requireSession, async (c) => {
    // No Content-Length: read through a counter that stops at the cap (look-routes.ts).
    const tooBig = await capUndeclaredImageBody(c, brandName)
    if (tooBig) return tooBig
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const team = await managedTeam(c)
    if (!team) return notFound(c)
    const stored = await storeUploadedImage(form.get('image'), { background: true })
    if (!stored.ok) return teamLookPage(c, team, { errors: { [`look-image-${team.id}`]: stored.message } }, 400)
    await c.get('repos').teams.update(team.id, { bookingBackgroundImageKey: stored.key, bookingMedia: null })
    await advanceBookmark(c)
    return teamLookPage(c, team, { notice: `${team.name}: Background image updated.` })
  })

  app.post('/dashboard/teams/:id/look/image/delete', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const team = await managedTeam(c)
    if (!team) return notFound(c)
    await c.get('repos').teams.update(team.id, { bookingBackgroundImageKey: null })
    await advanceBookmark(c)
    return teamLookPage(c, team, { notice: `${team.name}: Background image removed.` })
  })

  app.post('/dashboard/teams/:id/members/:userId/role', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const team = await managedTeam(c)
    if (!team) return notFound(c)

    const repos = c.get('repos')
    const roleRaw = String(form.get('role') ?? '')
    if (roleRaw !== 'admin' && roleRaw !== 'member') {
      return c.html(
        teamsPage({ ...(await teamsData(c)), errors: { [`members-${team.id}`]: 'Not a role this team has.' } }),
        400,
      )
    }
    const role: TeamRole = roleRaw
    const targetId = c.req.param('userId') ?? ''
    const target = (await repos.teams.members(team.id)).find((m) => m.userId === targetId)
    // Already gone, or already that role: a stale page's double submit.
    if (!target || target.role === role || (isManagingRole(target.role) && role === 'admin')) {
      return c.html(teamsPage(await teamsData(c)))
    }

    // The last-admin guard is inside the UPDATE (setRole): two demotions
    // racing on a two-admin team cannot both pass. Demoting YOURSELF as the
    // last admin is refused the same way — the page then simply shows you
    // as a member next time, if another admin demotes you.
    const changed = await repos.teams.setRole(team.id, targetId, role)
    if (!changed) {
      return c.html(
        teamsPage({
          ...(await teamsData(c)),
          errors: { [`members-${team.id}`]: 'A team must keep at least one admin — make someone else an admin first.' },
        }),
        400,
      )
    }
    await advanceBookmark(c)
    const name = (await repos.users.byId(targetId))?.name || targetId
    return c.html(
      teamsPage({ ...(await teamsData(c)), notice: `${name} is now ${role === 'admin' ? 'an admin' : 'a member'} of ${team.name}.` }),
    )
  })

  // A member's availability, managed by a team admin on their behalf. The
  // same handlers as the personal routes above, with the URL naming whose
  // schedules these are and `scope` making every page say so.
  const memberAvailability = '/dashboard/teams/:id/members/:userId/availability'
  const onBehalf =
    (handler: (c: Ctx, who: ScheduleSubject) => Promise<Response>) =>
    async (c: Ctx): Promise<Response> => {
      const who = await managedMember(c)
      if (!who) return notFound(c)
      return handler(c, who)
    }
  app.get(memberAvailability, requireSession, onBehalf(listSchedules))
  app.post(`${memberAvailability}/new`, requireSession, onBehalf(createSchedule))
  app.get(`${memberAvailability}/:sid`, requireSession, onBehalf((c, who) => editSchedule(c, who, 'sid')))
  app.post(`${memberAvailability}/:sid`, requireSession, onBehalf((c, who) => saveSchedule(c, who, 'sid')))
  app.post(`${memberAvailability}/:sid/duplicate`, requireSession, onBehalf((c, who) => duplicateSchedule(c, who, 'sid')))
  app.post(`${memberAvailability}/:sid/set-default`, requireSession, onBehalf((c, who) => setDefaultSchedule(c, who, 'sid')))

  // ===========================================================================
  // Dashboard — calendar connections
  // ===========================================================================

  app.get('/dashboard/connections', requireSession, async (c) => {
    const user = c.get('user')
    const connections = await c.get('repos').connections.listForUser(user.id)

    // Asked at the same time: one after another, every account adds its own wait to the page.
    const results = await Promise.all(connections.map((connection) => listCalendarsSafely(connection)))
    const views: ConnectionView[] = results.map(({ calendars, problem }, i) => ({
      connection: connections[i]!,
      calendars,
      ...(problem ? { problem } : {}),
    }))
    const lists = results.map(({ calendars, failed }) => (failed ? null : calendars))
    // pt14: the lists are in hand, so the stored holiday country is refreshed.
    await detectHolidayCountry(ports, c.get('repos'), user.id, lists)
    const holidaySection = await holidaySectionFor(ports, c.get('repos'), user, c.get('csrf'), c.req.query('holidays') === 'saved')

    return c.html(
      connectionsPage({
        brandName,
        user,
        csrf: c.get('csrf'),
        emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
        connections: views,
        holidaySection,
        availableProviders: ports.calendars.available(),
        ...(c.req.query('connected') ? { notice: 'Calendar connected.' }
          : c.req.query('saved') ? { notice: 'Calendar settings saved.' }
          : c.req.query('disconnected') ? { notice: 'Calendar disconnected.' } : {}),
      }),
    )
  })

  app.post('/dashboard/connections/:id', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const repos = c.get('repos')
    const existing = await ownedConnection(c)
    if (!existing) return notFound(c)

    const writeRaw = String(form.get('write') ?? '')
    // The picker lists calendar ids (from `listCalendars`), but Microsoft's
    // `getBusy` reads `calendarIdsRead` as mailbox SMTP addresses, not
    // calendar ids — there is no UI here that produces those, so storing
    // the picked ids would make every future conflict check silently see
    // an empty schedule (busy time reads as free). Leaving it empty keeps
    // `getBusy`'s existing fallback to `providerAccountEmail` in effect.
    const read = existing.provider === 'microsoft' ? [] : form.getAll('read').map((v) => String(v))
    const write = writeRaw === '' ? null : writeRaw

    await repos.connections.updateCalendars(existing.id, { read, write })
    await detectHolidayCountry(ports, repos, c.get('user').id)
    await advanceBookmark(c)
    return c.redirect('/dashboard/connections?saved=1', 302)
  })

  app.post('/dashboard/connections/:id/disconnect', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const existing = await ownedConnection(c)
    if (!existing) return notFound(c)
    await c.get('repos').connections.delete(existing.id)
    // pt14: the holiday calendar may have been in the account just removed.
    await detectHolidayCountry(ports, c.get('repos'), c.get('user').id)
    await advanceBookmark(c)
    return c.redirect('/dashboard/connections?disconnected=1', 302)
  })

  async function ownedConnection(c: Ctx): Promise<CalendarConnection | null> {
    const id = c.req.param('id') ?? ''
    const mine = await c.get('repos').connections.listForUser(c.get('user').id)
    return mine.find((conn) => conn.id === id) ?? null
  }

  /**
   * A connection that needs reconnecting cannot list calendars, and that is the
   * moment the host most needs the page to render — so a failure yields an
   * empty list and the page falls back to the stored ids.
   */
  async function listCalendarsSafely(
    connection: CalendarConnection,
  ): Promise<{ calendars: Array<{ id: string; name: string; primary: boolean }>; problem?: string; failed?: true }> {
    try {
      return { calendars: await ports.calendars.get(connection.provider).listCalendars(connection) }
    } catch (err) {
      // The page must still render, but an empty picker with no cause given is
      // indistinguishable from "this account genuinely has no calendars".
      console.warn(
        `[punctual] ${connection.provider} listCalendars failed for connection ${connection.id}:`,
        err instanceof Error ? err.message : String(err),
      )
      // Only a setup failure is shown to the host, because only its `howToFix`
      // is written for them and actionable by them. A raw provider body on the
      // page would be noise they cannot do anything about, so it stays in the log.
      return { calendars: [], failed: true, ...(needsSetup(err) ? { problem: err.howToFix } : {}) }
    }
  }

  // ===========================================================================
  // Dashboard — API keys
  // ===========================================================================

  /** Whether this session may create a key right now (the 15-minute rule), for the page to say so up front. */
  const recentSignIn = (c: Ctx): boolean => hasRecentSignIn(c.get('session'), ports.clock.now())

  app.get('/dashboard/api-keys', requireSession, async (c) => {
    const user = c.get('user')
    const keys = await c.get('repos').apiKeys.listForUser(user.id)
    const apps = await c.get('repos').oauth.listForUser(user.id)
    return c.html(apiKeysPage({ brandName, user, csrf: c.get('csrf'),
 emailDelivery, ...(emailProblem ? { emailProblem } : {}), keys, apps, recentSignIn: recentSignIn(c) }))
  })

  /**
   * Create a key.
   *
   * Renders 200 instead of the usual redirect-after-post: the raw key exists
   * only in this response (ADR-0005 §7), and a redirect would either lose it or
   * park it in a URL, a history entry and every proxy log on the way.
   */
  app.post('/dashboard/api-keys', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    // A key is lasting access that outlives this session: it needs a recent sign-in.
    const stale = requireRecentSignIn(c, 'api-keys')
    if (stale) return stale

    const user = c.get('user')
    const repos = c.get('repos')
    const name = String(form.get('name') ?? '').trim()
    // Checkboxes, not free text: a key's scopes are its whole authority, so
    // the form offers exactly the vocabulary the API checks and anything
    // else on the wire — "admin", "*", a typo — is dropped, never stored.
    const offered = API_KEY_SCOPES.map((s) => s.value)
    const scopes = offered.filter((scope) => form.getAll('scopes').some((v) => String(v) === scope))

    const errors: Record<string, string> = {}
    if (name === '' || name.length > 80) errors['name'] = 'Give the key a name you will recognise'
    if (scopes.length === 0) errors['scopes'] = 'Pick at least one scope — a key with none can do nothing'
    if (Object.keys(errors).length > 0) {
      const keys = await repos.apiKeys.listForUser(user.id)
      return c.html(
        apiKeysPage({
          brandName,
          user,
          csrf: c.get('csrf'),
          emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
          keys,
          apps: await repos.oauth.listForUser(user.id),
          nameValue: name,
          scopesValue: scopes,
          errors,
          recentSignIn: true,
        }),
        400,
      )
    }

    const created = await createApiKey(
      { repos, crypto: ports.crypto },
      { userId: user.id, name, scopes, now: ports.clock.now() },
    )
    await advanceBookmark(c)
    await sendAccountChangeAlert(ports, user, 'api_key_created', {
      name,
      access: accessWords(scopes),
      userAgent: c.req.header('user-agent'),
    })

    const keys = await repos.apiKeys.listForUser(user.id)
    const apps = await repos.oauth.listForUser(user.id)
    return c.html(apiKeysPage({ brandName, user, csrf: c.get('csrf'),
 emailDelivery, ...(emailProblem ? { emailProblem } : {}), keys, apps, newKey: created.raw, recentSignIn: true }))
  })

  /**
   * The confirmation page for a browser without script. The row's Revoke is
   * a link here; with script it becomes a `confirm()` and posts directly.
   * A GET never revokes — that stays behind the CSRF-checked POST below.
   */
  app.get('/dashboard/api-keys/:id/revoke', requireSession, async (c) => {
    const user = c.get('user')
    const id = c.req.param('id') ?? ''
    const apiKey = (await c.get('repos').apiKeys.listForUser(user.id)).find((k) => k.id === id)
    if (!apiKey) return notFound(c)
    return c.html(revokeKeyPage({ brandName, user, csrf: c.get('csrf'), emailDelivery, ...(emailProblem ? { emailProblem } : {}), apiKey }))
  })

  app.post('/dashboard/api-keys/:id/delete', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const repos = c.get('repos')
    const id = c.req.param('id') ?? ''
    const mine = await repos.apiKeys.listForUser(c.get('user').id)
    if (!mine.some((k) => k.id === id)) return notFound(c)

    await repos.apiKeys.delete(id)
    await advanceBookmark(c)
    return c.redirect('/dashboard/api-keys', 302)
  })

  /**
   * Disconnect an app that signed in with OAuth (Claude, ChatGPT): its grant
   * row goes, so its access and refresh tokens stop working at once.
   */
  app.post('/dashboard/api-keys/apps/:id/delete', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const repos = c.get('repos')
    const id = c.req.param('id') ?? ''
    const mine = await repos.oauth.listForUser(c.get('user').id)
    if (!mine.some((g) => g.id === id)) return notFound(c)

    await repos.oauth.deleteGrant(id)
    await advanceBookmark(c)
    return c.redirect('/dashboard/api-keys', 302)
  })

  // ===========================================================================
  // Dashboard — settings (the host's own slug)
  // ===========================================================================

  app.get('/dashboard/settings', requireSession, async (c) => {
    // Back from "sign in again" (REAUTH_TARGETS.account): open Account and
    // say what the fresh sign-in is good for. The action itself is not
    // repeated for them — they confirm it again on this page.
    if (c.req.query('again') === '1' && hasRecentSignIn(c.get('session'), ports.clock.now())) {
      return renderSettings(c, c.get('user'), { section: 'account', notice: SIGNED_IN_AGAIN_NOTICE })
    }
    return c.html(settingsPage({ ...(await passkeyPanel(c)),  brandName, baseUrl: ports.config.baseUrl, user: c.get('user'), csrf: c.get('csrf'), emailDelivery, ...(emailProblem ? { emailProblem } : {}), channels: await c.get('repos').channels.listForOwner('user', c.get('user').id) }))
  })

  /**
   * Emergency: end every way into the account except signing in again —
   * every browser session (this one too), every API key and every connected
   * app — in one D1 batch. Behind the 15-minute rule like the other
   * sensitive actions, so an unattended browser cannot use it to cut the
   * owner's own tools off. Passkeys and the email link stay: they are how
   * the owner gets back in.
   */
  app.post('/dashboard/settings/end-all-access', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const stale = requireRecentSignIn(c, 'account')
    if (stale) return stale
    await c.get('repos').account.revokeAllAccess(c.get('user').id)
    c.header('set-cookie', serializeSessionCookie('', sessionCookieOptions(secureCookies), 0))
    return c.redirect('/login', 302)
  })

  app.post('/dashboard/settings', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const user = c.get('user')
    const repos = c.get('repos')
    const raw = String(form.get('slug') ?? '').trim()
    const errors: Record<string, string> = {}

    // `validateSlug` lowercases before checking format, so on its own it would
    // silently accept "Mixed-Case" as if it were "mixed-case". A slug is a URL
    // segment a host reads aloud and types from memory (same reasoning as
    // `validateSlug`'s own docstring), so a case difference must be refused,
    // not folded away — hence the equality check ahead of it.
    if (raw !== raw.toLowerCase()) {
      errors['slug'] = 'Lowercase letters, numbers and hyphens only'
    } else {
      const validation = validateSlug(raw)
      if (!validation.ok) {
        errors['slug'] = validation.message ?? 'Not a valid slug'
      } else {
        // The same namespace signup allocation checks (uniqueSlug in
        // auth-flows.ts) — checked against the live table, not cached, since a
        // stale check here would surface as a UNIQUE constraint violation
        // instead of a form message.
        //
        // Both users AND teams, not just users: `bookingPageContext` resolves
        // a public booking page by matching the owner slug against EITHER
        // table (`WHERE u.slug = ? OR t.slug = ?`), so a user slug colliding
        // with an existing team's slug would make `/that-slug/<event>`
        // ambiguous between the two — which row a `LIMIT 1` returns is
        // undefined.
        const [existingUser, existingTeam] = await Promise.all([
          repos.users.bySlug(raw),
          repos.teams.bySlug(raw),
        ])
        if (existingUser && existingUser.id !== user.id) errors['slug'] = 'That slug is already taken'
        else if (existingTeam) errors['slug'] = 'That slug is already taken'
      }
    }

    if (Object.keys(errors).length > 0) {
      return c.html(
        settingsPage({ ...(await passkeyPanel(c)),  channels: await repos.channels.listForOwner('user', user.id), brandName, baseUrl: ports.config.baseUrl, user, csrf: c.get('csrf'),
 emailDelivery, ...(emailProblem ? { emailProblem } : {}), slugValue: raw, errors }),
        400,
      )
    }

    // A user's slug is the FIRST path segment of every one of their booking
    // pages, so changing it moves every existing link and QR code at once —
    // the warning on the form says so. There is deliberately no redirect from
    // the old slug: the booking-page route resolves purely off the current
    // `users.slug` column.
    if (raw !== user.slug) {
      // The check above is read-then-write: two concurrent saves of the same
      // slug — including a team claiming it — can both pass it before either
      // commits. `update`'s own return value is the real guard — it reports
      // false if the write lost that race against `users_slug_idx` or the
      // shared slug_claims constraint — so that lands as the same
      // clean form error, never an uncaught 500.
      const ok = await repos.users.update(user.id, { slug: raw })
      if (!ok) {
        return c.html(
          settingsPage({ ...(await passkeyPanel(c)), 
            channels: await repos.channels.listForOwner('user', user.id),
            brandName,
            baseUrl: ports.config.baseUrl,
            user,
            csrf: c.get('csrf'),
            emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
            slugValue: raw,
            errors: { slug: 'That slug is already taken' },
          }),
          400,
        )
      }
      await advanceBookmark(c)
    }

    return c.html(
      settingsPage({ ...(await passkeyPanel(c)), 
        channels: await repos.channels.listForOwner('user', user.id),
        brandName,
        baseUrl: ports.config.baseUrl,
        user: { ...user, slug: raw },
        csrf: c.get('csrf'),
        emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
        slugValue: raw,
        notice: 'Slug updated. Links using the old address now show "not found".',
      }),
    )
  })

  app.post('/dashboard/settings/digest', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const user = c.get('user')
    const value = form.get('digest_hour')
    const digestHour = typeof value === 'string' && value.trim() ? parseDigestHour(value) : 'invalid'
    if (digestHour === 'invalid') {
      return renderSettings(c, user, { errors: { digest_hour: 'Pick an hour from the list' } }, 400)
    }
    await c.get('repos').users.update(user.id, { digestHour })
    await advanceBookmark(c)
    return renderSettings(c, { ...user, digestHour }, {
      section: 'notifications',
      notice: digestHour === null ? 'Morning digest turned off.' : 'Morning digest saved.',
    })
  })

  /**
   * Name and company — shown next to the avatar on the booking page and in
   * confirmation emails. No uniqueness check needed here (unlike slug):
   * neither is part of a URL or any lookup key, so two hosts sharing a name
   * or company is unremarkable, not a collision.
   */
  app.post('/dashboard/settings/profile', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const user = c.get('user')
    const name = String(form.get('name') ?? '').trim()
    const jobTitleRaw = String(form.get('job_title') ?? '').trim()
    const companyRaw = String(form.get('company') ?? '').trim()
    const companyUrlRaw = String(form.get('company_url') ?? '').trim()
    const errors = validateProfileFields({ name, jobTitle: jobTitleRaw, company: companyRaw, companyUrl: companyUrlRaw })
    const card = profileCardChanges({
      profileDescription: form.get('profile_description') ?? undefined,
      profileCard: form.get('profile_card') ?? undefined,
      avatarShape: form.get('avatar_shape') ?? undefined,
    })
    Object.assign(errors, card.errors)

    if (Object.keys(errors).length > 0) {
      return c.html(
        settingsPage({ ...(await passkeyPanel(c)), 
          channels: await c.get('repos').channels.listForOwner('user', user.id),
          brandName,
          baseUrl: ports.config.baseUrl,
          user: { ...user, ...card.patch },
          csrf: c.get('csrf'),
          emailDelivery,
          ...(emailProblem ? { emailProblem } : {}),
          nameValue: name,
          jobTitleValue: jobTitleRaw,
          companyValue: companyRaw,
          companyUrlValue: companyUrlRaw,
          errors,
        }),
        400,
      )
    }

    // Empty fields clear (null), same "unset" convention as avatarKey.
    const company = companyRaw.length > 0 ? companyRaw : null
    const jobTitle = jobTitleRaw.length > 0 ? jobTitleRaw : null
    const companyUrl = companyUrlRaw.length > 0 ? companyUrlRaw : null
    // Older profile forms also send the digest. A new profile-only save must leave it untouched.
    const rawHour = form.get('digest_hour')
    const digestHour = rawHour === null ? undefined : typeof rawHour === 'string' ? parseDigestHour(rawHour) : 'invalid'
    if (digestHour === 'invalid') {
      return renderSettings(c, user, { errors: { digest_hour: 'Pick an hour from the list' } }, 400)
    }
    const patch = { name, company, jobTitle, companyUrl, ...card.patch, ...(digestHour === undefined ? {} : { digestHour }) }
    const repos = c.get('repos')
    await repos.users.update(user.id, patch)
    await advanceBookmark(c)

    return c.html(
      settingsPage({ ...(await passkeyPanel(c)), 
        channels: await repos.channels.listForOwner('user', user.id),
        brandName,
        baseUrl: ports.config.baseUrl,
        user: { ...user, ...patch },
        csrf: c.get('csrf'),
        emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
        notice: 'Profile updated.',
      }),
    )
  })

  /**
   * Avatar upload.
   *
   * Validation order matters: type and size are checked BEFORE anything
   * touches R2 or the resizer, so a bad upload is a clean 400 with no wasted
   * work. The resize happens here, at upload time — never on the booking-page
   * request path, which has its own <100 ms budget (ADR-0007 §3).
   */
  /**
   * Validate an uploaded image and store it with its square thumbnail —
   * shared by the profile photo, an event type's logo and a team's logo,
   * so the three cannot drift on limits or on what "too large" means.
   * Returns the THUMBNAIL key, the only one a page ever references.
   */
  async function storeUploadedImage(
    file: string | File | null,
    opts: { background?: boolean } = {},
  ): Promise<{ ok: true; key: string } | { ok: false; message: string }> {
    if (!(file instanceof File) || file.size === 0) return { ok: false, message: 'Choose an image to upload' }
    if (file.size > MAX_UPLOAD_BYTES) return { ok: false, message: 'That file is larger than 5 MB' }
    if (!isAllowedImageType(file.type)) return { ok: false, message: 'PNG, JPEG or WebP images only' }
    const bytes = new Uint8Array(await file.arrayBuffer())
    const dimensions = readImageDimensions(bytes, file.type)
    if (!dimensions || dimensions.width * dimensions.height > MAX_DECODED_PIXELS) {
      return { ok: false, message: 'That image is too large. Try a smaller one.' }
    }
    const originalKey = await deriveBlobKey(bytes, file.type)
    const thumbKey = thumbKeyFor(originalKey)
    if (!(await ports.blobStorage.get(thumbKey))) {
      const thumb = resizeToSquareThumbnail(bytes)
      if (!thumb) return { ok: false, message: 'Could not process that image. Try a different file.' }
      await ports.blobStorage.put(originalKey, bytes, file.type)
      await ports.blobStorage.put(thumbKey, thumb, THUMB_CONTENT_TYPE)
    }
    // The uncropped sibling, for a logo shown in its own proportions. Made
    // here so switching shape later is a column change, not a re-upload.
    if (!(await ports.blobStorage.get(fitKeyFor(thumbKey)))) {
      const fit = resizeToFitThumbnail(bytes)
      if (fit) await ports.blobStorage.put(fitKeyFor(thumbKey), fit, THUMB_CONTENT_TYPE)
    }
    // A booking-page background also needs its full-size rendering (up to
    // 1920 px, JPEG — see backgroundKeyFor). Unlike the fit variant this one
    // is required: the page has nothing else to show.
    if (opts.background && !(await ports.blobStorage.get(backgroundKeyFor(thumbKey)))) {
      const background = resizeToBackground(bytes)
      if (!background) return { ok: false, message: 'Could not process that image. Try a different file.' }
      await ports.blobStorage.put(backgroundKeyFor(thumbKey), background, BACKGROUND_CONTENT_TYPE)
    }
    return { ok: true, key: thumbKey }
  }

  /**
   * A logo uploaded before the fit thumbnail existed has only the square
   * one; regenerate the fit variant from the stored original on the first
   * switch to "natural". False when no original can be found either.
   */
  async function ensureFitThumb(thumbKey: string): Promise<boolean> {
    const fitKey = fitKeyFor(thumbKey)
    if (await ports.blobStorage.get(fitKey)) return true
    for (const candidate of originalKeyCandidates(thumbKey)) {
      const original = await ports.blobStorage.get(candidate)
      if (!original) continue
      const fit = resizeToFitThumbnail(original.bytes)
      if (!fit) return false
      await ports.blobStorage.put(fitKey, fit, THUMB_CONTENT_TYPE)
      return true
    }
    return false
  }

  app.post('/dashboard/settings/avatar', requireSession, async (c) => {
    // No Content-Length: read through a counter that stops at the cap (look-routes.ts).
    const tooBig = await capUndeclaredImageBody(c, brandName)
    if (tooBig) return tooBig
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const user = c.get('user')
    const repos = c.get('repos')
    const fail = async (message: string) =>
      c.html(settingsPage({ ...(await passkeyPanel(c)),  channels: await repos.channels.listForOwner('user', user.id), brandName, baseUrl: ports.config.baseUrl, user, csrf: c.get('csrf'),
 emailDelivery, ...(emailProblem ? { emailProblem } : {}), errors: { avatar: message } }), 400)

    const stored = await storeUploadedImage(form.get('avatar'))
    if (!stored.ok) return fail(stored.message)
    const thumbKey = stored.key

    await repos.users.update(user.id, { avatarKey: thumbKey })
    await advanceBookmark(c)

    return c.html(
      settingsPage({ ...(await passkeyPanel(c)), 
        channels: await repos.channels.listForOwner('user', user.id),
        brandName,
        baseUrl: ports.config.baseUrl,
        user: { ...user, avatarKey: thumbKey },
        csrf: c.get('csrf'),
        emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
        notice: 'Photo updated.',
      }),
    )
  })

  app.post('/dashboard/settings/avatar/delete', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const user = c.get('user')
    const repos = c.get('repos')
    // The R2 object is left in place — it is content-addressed and may be
    // shared with another user's identical upload, so nothing here can prove
    // it is safe to delete. Only the reference is cleared.
    await repos.users.update(user.id, { avatarKey: null })
    await advanceBookmark(c)

    return c.html(
      settingsPage({ ...(await passkeyPanel(c)), 
        channels: await repos.channels.listForOwner('user', user.id),
        brandName,
        baseUrl: ports.config.baseUrl,
        user: { ...user, avatarKey: null },
        csrf: c.get('csrf'),
        emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
        notice: 'Photo removed.',
      }),
    )
  })

  // Your data: export and account deletion (account-routes.ts).
  mountAccountRoutes(app, {
    ports, requireSession, csrfOk, csrfRejected, cancelBooking, secureCookies,
    requireRecentSignIn: (c) => requireRecentSignIn(c, 'account'),
    settingsWithError: (c, message, status) => renderSettings(c, c.get('user'), { errors: { [DELETE_ERROR_KEY]: message } }, status),
  })

  // Passkeys: sign in with one, and add, rename and remove them under
  // Settings → Account (passkey-routes.ts).
  mountPasskeyRoutes(app, {
    ports, requireSession, csrfOk, csrfRejected, startSession, advanceBookmark,
    secureCookies,
    loginWithError: async (c, passkeyError, status) => c.html(loginPage({ ...(await loginChrome()), passkeyError }), status),
    renderSettings: (c, extra, status) => renderSettings(c, c.get('user'), extra, status),
  })

  /** What the Account section shows about passkeys, for every render of Settings. */
  async function passkeyPanel(c: Ctx): Promise<Pick<SettingsPageData, 'passkeys'>> {
    return {
      passkeys: {
        list: await c.get('repos').passkeys.listForUser(c.get('user').id),
        fresh: sessionIsFresh(c.get('session'), ports.clock.now()),
        defaultName: defaultPasskeyName(c.req.header('user-agent')),
      },
    }
  }

  // ===========================================================================
  // Booking page look — the host's own (core/domain/booking-look.ts)
  //
  // Always the signed-in user's own row: no route here names a user, so
  // there is no one else's look to reach. A team's look is under Teams,
  // for that team's admins.
  // ===========================================================================

  async function renderSettings(
    c: Ctx,
    user: User,
    extra: Pick<SettingsPageData, 'notice' | 'errors' | 'lookFocus' | 'section'>,
    status = 200,
  ): Promise<Response> {
    return c.html(
      settingsPage({ ...(await passkeyPanel(c)), 
        channels: await c.get('repos').channels.listForOwner('user', user.id),
        brandName,
        baseUrl: ports.config.baseUrl,
        user,
        csrf: c.get('csrf'),
        emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
        ...extra,
        ...(extra.lookFocus ? { lookGroup: await settingsLookGroup(c, extra.errors) } : {}),
      }),
      status as 200,
    )
  }

  /** Keep upload, removal and validation results with the control that produced them. */
  async function settingsLookGroup(c: Ctx, errors?: Record<string, string>): Promise<NonNullable<SettingsPageData['lookGroup']>> {
    let field = c.req.path.split('/look/')[1]?.split('/')[0]
    if (field === 'design') {
      // A combined save can span groups. Open the first invalid control,
      // otherwise the first field submitted in the draft (cached by Hono).
      const invalid = Object.keys(errors ?? {}).find((id) => id.startsWith('look-'))
      field = invalid?.slice('look-'.length) ?? [...(await c.req.formData()).keys()].find((key) => key !== 'csrf')
      if (!field) return 'preset'
      if (field === 'font' || field === 'headline' || field === 'note') return 'text'
    }
    if (field === 'image' || field === 'video' || field === 'media') return 'media'
    if (field === 'logo' || field === 'text' || field === 'preset') return field
    return 'colours'
  }

  /** The colour form's fields as strings; a missing field (or a file in its place) reads as absent. */
  function lookFormInput(form: FormData): { accent: string | null; background: string | null; remove: string | null } {
    const str = (name: string) => {
      const v = form.get(name)
      return typeof v === 'string' ? v : null
    }
    return { accent: str('accent'), background: str('background'), remove: str('remove') }
  }

  /** `lookColorsFromForm`'s errors under the keys `lookPanel` renders them at. */
  function lookErrors(errors: Partial<Record<'accent' | 'background', string>>, suffix: string): Record<string, string> {
    const out: Record<string, string> = {}
    for (const [field, message] of Object.entries(errors)) if (message) out[`look-${field}${suffix}`] = message
    return out
  }

  function lookNotice(patch: LookFields): string {
    const changed = Object.keys(patch)
    if (changed.length === 1 && patch.bookingAccent === null) return 'Accent colour removed.'
    if (changed.length === 1 && patch.bookingBackground === null) return 'Background colour removed.'
    return 'Booking page look updated.'
  }

  app.post('/dashboard/settings/look', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const user = c.get('user')
    const result = lookColorsFromForm(lookFormInput(form), user)
    if (!result.ok) return renderSettings(c, user, { errors: lookErrors(result.errors, ''), lookFocus: true }, 400)
    if (Object.keys(result.patch).length === 0) return renderSettings(c, user, { notice: 'Nothing to change.', lookFocus: true })
    await c.get('repos').users.update(user.id, result.patch)
    await advanceBookmark(c)
    return renderSettings(c, { ...user, ...result.patch }, { notice: lookNotice(result.patch), lookFocus: true })
  })

  app.post('/dashboard/settings/look/image', requireSession, async (c) => {
    // No Content-Length: read through a counter that stops at the cap (look-routes.ts).
    const tooBig = await capUndeclaredImageBody(c, brandName)
    if (tooBig) return tooBig
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const user = c.get('user')
    const stored = await storeUploadedImage(form.get('image'), { background: true })
    if (!stored.ok) return renderSettings(c, user, { errors: { 'look-image': stored.message }, lookFocus: true }, 400)
    await c.get('repos').users.update(user.id, { bookingBackgroundImageKey: stored.key, bookingMedia: null })
    await advanceBookmark(c)
    return renderSettings(c, { ...user, bookingBackgroundImageKey: stored.key, bookingMedia: null }, { notice: 'Background image updated.', lookFocus: true })
  })

  app.post('/dashboard/settings/look/image/delete', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const user = c.get('user')
    // Only the reference goes; the R2 objects are content-addressed and may
    // be shared with someone else's identical upload (same as the photo).
    await c.get('repos').users.update(user.id, { bookingBackgroundImageKey: null })
    await advanceBookmark(c)
    return renderSettings(c, { ...user, bookingBackgroundImageKey: null }, { notice: 'Background image removed.', lookFocus: true })
  })

  // The look picker: ready-made looks, font and welcome text, logo, video
  // and the live preview — for a host and for a team (look-routes.ts).
  mountLookRoutes(app, {
    ports, requireSession, csrfOk, csrfRejected, notFound, advanceBookmark, managedTeam,
    storeUploadedImage: (file) => storeUploadedImage(file),
    settingsPage: (c, user, extra, status) => renderSettings(c, user, { ...extra, lookFocus: true }, status),
    teamPage: (c, team, extra, status) => teamLookPage(c, team, extra, status),
  })

  // Onboarding: a new account's profile and brand, beside a live preview (onboarding-routes.ts).
  mountOnboardingRoutes(app, {
    ports, requireSession, csrfOk, csrfRejected, advanceBookmark,
    storeUploadedImage: (file) => storeUploadedImage(file),
    validateProfileFields,
    reservedEventSlugs: RESERVED_SLUGS,
  })

  // ===========================================================================
  // Admin — instance administration, admins only
  // ===========================================================================

  async function renderAdmin(
    c: Ctx,
    extra: { notice?: string; errors?: Record<string, string> } = {},
    status = 200,
  ): Promise<Response> {
    const repos = c.get('repos')
    const pinnedByEnv = ports.config.signupPolicy !== undefined
    const value = pinnedByEnv
      ? policyToValue(ports.config.signupPolicy!)
      : ((await repos.settings.get('signups')) ?? 'open')
    return c.html(
      adminPage({
        brandName,
        user: c.get('user'),
        csrf: c.get('csrf'),
        emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
        allUsers: await repos.users.listAll(),
        signups: { value, pinnedByEnv },
        companyLogo: await companyLogo(repos),
        home: parseHomeSettings(await repos.settings.getMany(HOME_KEYS)),
        traffic: ports.zoneAnalytics?.configured ? await ports.zoneAnalytics.traffic().catch(() => null) : null,
        trafficConfigured: ports.zoneAnalytics?.configured ?? false,
        homeChoices: (await repos.eventTypes.listActiveWithOwners()).map((item) => ({
          id: item.eventType.id,
          title: item.eventType.title,
          ownerName: item.owner.name,
          path: `/${item.owner.slug}/${item.eventType.slug}`,
        })),
        ...extra,
      }),
      status as 200,
    )
  }

  async function companyLogo(repos: Repositories): Promise<CompanyLogo | null> {
    const [key, shape] = await Promise.all([repos.settings.get(COMPANY_LOGO_KEY), repos.settings.get(COMPANY_LOGO_SHAPE)])
    return companyLogoFrom(key, shape)
  }

  app.get('/dashboard/admin', requireSession, requireAdmin, (c) => renderAdmin(c))

  /**
   * The company logo: one per instance, admin-only, heading every team
   * booking page and social card (an event type's own logo wins). Same
   * upload rules and the same circle/natural shape as the other logos;
   * stored as two `instance_settings` rows, an empty key meaning removed.
   */
  app.post('/dashboard/admin/logo', requireSession, requireAdmin, async (c) => {
    // No Content-Length: read through a counter that stops at the cap (look-routes.ts).
    const tooBig = await capUndeclaredImageBody(c, brandName)
    if (tooBig) return tooBig
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const stored = await storeUploadedImage(form.get('logo'))
    if (!stored.ok) return renderAdmin(c, { errors: { 'company-logo': stored.message } }, 400)
    await c.get('repos').settings.set(COMPANY_LOGO_KEY, stored.key, ports.clock.now())
    await advanceBookmark(c)
    return renderAdmin(c, { notice: 'Company logo updated.' })
  })

  app.post('/dashboard/admin/logo-shape', requireSession, requireAdmin, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const shape = String(form.get('shape') ?? '')
    const fail = (message: string) => renderAdmin(c, { errors: { 'company-logo': message } }, 400)
    if (!isLogoShape(shape)) return fail('Choose a circle or its own proportions.')
    const repos = c.get('repos')
    const current = await companyLogo(repos)
    if (!current) return fail('Upload a logo first.')
    if (shape === 'natural' && !(await ensureFitThumb(current.key))) {
      return fail('The original of this logo is gone — upload it again to show it in its own proportions.')
    }
    await repos.settings.set(COMPANY_LOGO_SHAPE, shape, ports.clock.now())
    await advanceBookmark(c)
    return renderAdmin(c, { notice: shape === 'natural' ? 'Company logo shown in its own proportions.' : 'Company logo shown as a circle.' })
  })

  /**
   * What `/` is on this instance (core/domain/home.ts). The picked event
   * types are checked against the instance's active ones, so a crafted id
   * cannot put a dead link on the front page.
   */
  app.post('/dashboard/admin/homepage', requireSession, requireAdmin, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const repos = c.get('repos')
    const mode = form.get('home_mode') === 'index' ? 'index' : 'landing'
    const title = String(form.get('title') ?? '').trim()
    // A browser submits a textarea's line breaks as \r\n while its maxlength
    // counted each as one; normalised first, so what the browser accepted
    // the server accepts too (caught by review).
    const intro = String(form.get('intro') ?? '').replace(/\r\n?/g, '\n').trim()
    const website = String(form.get('website') ?? '').trim()
    const contact = String(form.get('contact_email') ?? '').trim().toLowerCase()
    const errors: Record<string, string> = {}
    if (title.length > HOME_TITLE_MAX) errors['home-title'] = `Up to ${HOME_TITLE_MAX} characters`
    if (intro.length > HOME_INTRO_MAX) errors['home-intro'] = `Up to ${HOME_INTRO_MAX} characters`
    if (website !== '' && (website.length > 200 || !isHttpUrl(website))) errors['home-website'] = 'A full address starting with https://'
    if (contact !== '' && !isEmailAddress(contact)) errors['home-contact'] = 'Not an email address'
    if (Object.keys(errors).length > 0) return renderAdmin(c, { errors }, 400)
    const active = new Set((await repos.eventTypes.listActiveWithOwners()).map((item) => item.eventType.id))
    const picked = [...new Set(form.getAll('event_types').map(String))].filter((id) => active.has(id))
    const featured = String(form.get('home_featured') ?? '')
    const now = ports.clock.now()
    await repos.settings.set(HOME_MODE, mode, now)
    await repos.settings.set(HOME_TITLE, title, now)
    await repos.settings.set(HOME_INTRO, intro, now)
    await repos.settings.set(HOME_WEBSITE, website, now)
    await repos.settings.set(HOME_CONTACT, contact, now)
    await repos.settings.set(HOME_EVENT_TYPES, JSON.stringify(picked), now)
    // Only a picked link can be featured; anything else means none.
    await repos.settings.set(HOME_FEATURED, picked.includes(featured) ? featured : '', now)
    await advanceBookmark(c)
    return renderAdmin(c, { notice: mode === 'index' ? 'Homepage saved — / now shows this instance.' : 'Homepage saved — / shows the landing.' })
  })

  // ---- Slack / Telegram notification channels (core/domain/chat-notify.ts) ----

  function readChannelForm(form: FormData) {
    const kind = String(form.get('kind') ?? 'slack')
    const draft = {
      kind,
      webhookUrl: String(form.get('webhook_url') ?? ''),
      chatId: String(form.get('chat_id') ?? ''),
      events: form.getAll('events').map(String),
    }
    const parsed = parseDestination(kind, { webhookUrl: draft.webhookUrl, botToken: String(form.get('bot_token') ?? ''), chatId: draft.chatId })
    const events = parseChannelEvents(draft.events)
    return { draft, parsed, events }
  }

  async function createChannel(c: Ctx, ownerKind: 'user' | 'team', ownerId: string, parsed: Extract<ReturnType<typeof parseDestination>, { ok: true }>, events: WebhookEvent[]): Promise<void> {
    const id = `nch_${ports.crypto.randomToken(12)}`
    const { ciphertext, keyVersion } = await ports.crypto.encrypt(JSON.stringify(parsed.config), channelAad(ownerKind, ownerId, id))
    await c.get('repos').channels.create({
      id, ownerKind, ownerId, kind: parsed.config.kind, label: parsed.label, configEncrypted: ciphertext, keyVersion, events, active: true, createdAt: ports.clock.now(),
    })
    await advanceBookmark(c)
  }

  /** A channel the signed-in user may manage: their own, or one of a team they manage. */
  async function manageableChannel(c: Ctx, id: string): Promise<NotificationChannel | null> {
    const ch = await c.get('repos').channels.byId(id)
    if (!ch) return null
    const user = c.get('user')
    if (ch.ownerKind === 'user') return ch.ownerId === user.id ? ch : null
    const teams = await managedTeams(c)
    return teams.some((t) => t.id === ch.ownerId) ? ch : null
  }

  app.post('/dashboard/notifications', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const user = c.get('user')
    const repos = c.get('repos')
    const { draft, parsed, events } = readChannelForm(form)
    const page = async (extra: Partial<SettingsPageData>) =>
      settingsPage({ ...(await passkeyPanel(c)),  section: 'notifications', brandName, baseUrl: ports.config.baseUrl, user, csrf: c.get('csrf'), emailDelivery, ...(emailProblem ? { emailProblem } : {}), channels: await repos.channels.listForOwner('user', user.id), ...extra })
    if (!parsed.ok) return c.html(await page({ channelDraft: draft, errors: { channel: parsed.message } }), 400)
    if (events.length === 0) return c.html(await page({ channelDraft: draft, errors: { channel: 'Tick at least one event' } }), 400)
    await createChannel(c, 'user', user.id, parsed, events)
    return c.html(await page({ notice: `${parsed.label} added. Send a test to check it.` }))
  })

  app.post('/dashboard/teams/:id/notifications', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const team = await managedTeam(c)
    if (!team) return notFound(c)
    const { draft, parsed, events } = readChannelForm(form)
    if (!parsed.ok) return c.html(teamsPage({ ...(await teamsData(c)), channelDraft: { teamId: team.id, ...draft }, errors: { [`channel-${team.id}`]: parsed.message } }), 400)
    if (events.length === 0) return c.html(teamsPage({ ...(await teamsData(c)), channelDraft: { teamId: team.id, ...draft }, errors: { [`channel-${team.id}`]: 'Tick at least one event' } }), 400)
    await createChannel(c, 'team', team.id, parsed, events)
    return c.html(teamsPage({ ...(await teamsData(c)), notice: `${parsed.label} added to ${team.name}. Send a test to check it.` }))
  })

  app.post('/dashboard/notifications/:id/delete', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const ch = await manageableChannel(c, c.req.param('id'))
    if (!ch) return notFound(c)
    await c.get('repos').channels.delete(ch.id)
    await advanceBookmark(c)
    return c.redirect(ch.ownerKind === 'user' ? '/dashboard/settings#notifications' : '/dashboard/teams', 302)
  })

  /**
   * One sample message, sent now rather than through the queue, so the
   * host sees whether the destination works before a real booking does.
   */
  app.post('/dashboard/notifications/:id/test', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const ch = await manageableChannel(c, c.req.param('id'))
    if (!ch) return notFound(c)
    const user = c.get('user')
    const config = JSON.parse(await ports.crypto.decrypt(ch.configEncrypted, channelAad(ch.ownerKind, ch.ownerId, ch.id), ch.keyVersion)) as ChannelConfig
    const now = ports.clock.now()
    const result = await postChatMessage(config, {
      headline: `Test from ${brandName}`,
      lines: [`This channel will hear about: ${ch.events.map((e) => CHANNEL_EVENTS.find((x) => x.value === e)?.label ?? e).join(', ')}.`, `Sent by ${user.name || user.slug} at ${formatInZone(now, user.tz, { hour: 'numeric', minute: '2-digit' })} (${user.tz}).`],
      link: `${ports.config.baseUrl.replace(/\/$/, '')}/dashboard`,
    })
    const notice = result.ok ? `Test sent to ${ch.label}.` : `Could not post to ${ch.label}: ${result.detail}`
    if (ch.ownerKind === 'user') {
      return c.html(settingsPage({ ...(await passkeyPanel(c)),  section: 'notifications', brandName, baseUrl: ports.config.baseUrl, user, csrf: c.get('csrf'), emailDelivery, ...(emailProblem ? { emailProblem } : {}), channels: await c.get('repos').channels.listForOwner('user', user.id), ...(result.ok ? { notice } : { errors: { channel: notice } }) }), result.ok ? 200 : 400)
    }
    return c.html(teamsPage({ ...(await teamsData(c)), ...(result.ok ? { notice } : { errors: { [`channel-${ch.ownerId}`]: notice } }) }), result.ok ? 200 : 400)
  })

  app.post('/dashboard/admin/logo/delete', requireSession, requireAdmin, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    await c.get('repos').settings.set(COMPANY_LOGO_KEY, '', ports.clock.now())
    await advanceBookmark(c)
    return renderAdmin(c, { notice: 'Company logo removed.' })
  })

  app.post('/dashboard/admin/signups', requireSession, requireAdmin, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    // Env-pinned policy is read-only from here — the form is not rendered in
    // that state, so reaching this is a crafted request, not a lost update.
    if (ports.config.signupPolicy) return c.redirect('/dashboard/admin', 302)

    const mode = String(form.get('mode') ?? '')
    let value: string
    if (mode === 'open' || mode === 'closed') value = mode
    else if (mode === 'allowlist') {
      const raw = String(form.get('allowlist') ?? '')
      const parsed = parseSignupPolicy(raw)
      // parseSignupPolicy falls back to open on an empty list (an env typo
      // must not lock an operator out) — but from THIS form an empty list is
      // a mistake worth stopping, since the admin explicitly chose allowlist.
      if (parsed.mode !== 'allowlist') {
        return renderAdmin(c, { errors: { allowlist: 'Add at least one email or @domain' } }, 400)
      }
      value = parsed.entries.join(', ')
    } else return renderAdmin(c, { errors: { allowlist: 'Choose a sign-up mode' } }, 400)

    await c.get('repos').settings.set('signups', value, ports.clock.now())
    await advanceBookmark(c)
    return renderAdmin(c, { notice: 'Sign-up policy saved.' })
  })

  app.post('/dashboard/admin/users/:id/role', requireSession, requireAdmin, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)

    const repos = c.get('repos')
    const target = await repos.users.byId(c.req.param('id'))
    if (!target) return c.redirect('/dashboard/admin', 302)

    const role = String(form.get('role') ?? '') === 'admin' ? 'admin' : 'member'
    if (role === target.role) return renderAdmin(c) // stale page double-submit; nothing to do

    if (role === 'member') {
      // Demotion goes through the repository's ATOMIC guard, never a
      // count-then-update here: two concurrent demotions (two admins
      // removing each other) would both pass a separate count and leave the
      // instance with zero admins — a lockout only recoverable by
      // hand-editing the database. The page also hides the button on the
      // last admin, but the statement-level guard is the invariant.
      const ok = await repos.users.demoteAdmin(target.id)
      if (!ok) {
        // The guard refuses for two different reasons, and only one is an
        // error: the target being the last admin. The other — the target is
        // ALREADY a member because a concurrent request (or a double submit
        // from a stale page) demoted them between our read above and the
        // guarded write — is a no-op, and claiming "last admin" over it would
        // contradict the very user list rendered under the message.
        const fresh = await repos.users.byId(target.id)
        if (fresh && fresh.role === 'admin') {
          return renderAdmin(c, { errors: { role: 'Cannot remove the last admin.' } }, 400)
        }
        return renderAdmin(c)
      }
    } else {
      await repos.users.update(target.id, { role })
    }
    await advanceBookmark(c)
    return renderAdmin(c, {
      notice: role === 'admin' ? `${target.email} is now an admin.` : `${target.email} is now a member.`,
    })
  })

  // ===========================================================================
  // Dashboard — bookings
  // ===========================================================================

  /** How far ahead the host's reschedule picker looks. */
  const RESCHEDULE_HORIZON_MS = 14 * 24 * 60 * 60 * 1000

  /**
   * The funnel (core/domain/insights.ts). A host sees their own event types
   * and those of their teams; an admin may widen to the whole instance.
   * Bookings come from D1; views from the insights port when it can read.
   */
  mountPollDashboard(app, { ports, slots, requireSession, csrfOk, csrfRejected, advanceBookmark, notFound })
  mountContractDashboard(app, {
    ports, requireSession, csrfOk, csrfRejected, advanceBookmark, notFound,
    editableEventType: ownedEventType,
    visibleBooking: async (c) => (await hostBookingAccess(c))?.booking ?? null,
  })
  mountHolidayDashboard(app, { ports, requireSession, csrfOk, csrfRejected, advanceBookmark })

  /**
   * The overview's numbers, for the period, scope and event type in its
   * address. Only an admin may widen them to every event type on the
   * instance. `mine` is the signed-in user's own and their teams' event
   * types, as the home already read them.
   */
  async function overviewInsights(
    c: Ctx,
    now: number,
    mine: EventTypeListItem[],
  ): Promise<{ report: InsightsReport; focus?: { eventTypeId: string; report: InsightsReport }; scope: 'mine' | 'instance'; viewsEnabled: boolean }> {
    const repos = c.get('repos')
    const user = c.get('user')
    const period = periodFrom(c.req.query('days'), now)
    const scope: 'mine' | 'instance' = user.role === 'admin' && c.req.query('scope') === 'instance' ? 'instance' : 'mine'
    const eventTypes: Array<{ eventType: EventType; ownerName: string }> =
      scope === 'instance'
        ? (await repos.eventTypes.listActiveWithOwners()).map((item) => ({ eventType: item.eventType, ownerName: item.owner.name }))
        : mine.map(({ eventType, teamName }) => ({ eventType, ownerName: teamName ?? (user.name || user.slug) }))
    const ids = eventTypes.map((e) => e.eventType.id)
    const picked = eventTypes.find((e) => e.eventType.id === c.req.query('event'))
    // With one event type picked, the report for all of them only lists the
    // event types and counts bookings for the cards: its views go unread.
    const [bookings, views] = await Promise.all([
      repos.bookings.statsForEventTypes(ids, { start: periodStart(period), end: period.until }),
      ports.insights?.canRead ? ports.insights.query(picked ? [picked.eventType.id] : ids, period).catch(() => null) : Promise.resolve(null),
    ])
    return {
      report: buildInsightsReport({ period, eventTypes, bookings, views: picked ? null : views }),
      ...(picked ? { focus: { eventTypeId: picked.eventType.id, report: buildInsightsReport({ period, eventTypes: [picked], bookings, views }) } } : {}),
      scope,
      viewsEnabled: ports.insights?.enabled ?? false,
    }
  }

  /**
   * Each booking with its meeting's title and the other attending hosts'
   * names. Titles come from `known` where it has them; every other event
   * type and co-host is read once, all together: a hundred bookings of one
   * event type is one read, not a hundred.
   */
  async function bookingListRows(c: Ctx, bookings: Booking[], known: EventTypeListItem[]): Promise<BookingListRow[]> {
    const repos = c.get('repos')
    const user = c.get('user')
    const titles = new Map(known.map((item) => [item.eventType.id, item.eventType.title]))
    const unknownIds = [...new Set(bookings.map((b) => b.eventTypeId))].filter((id) => !titles.has(id))
    const coHostIds = [...new Set(bookings.flatMap((b) => b.hostUserIds))].filter((id) => id !== user.id)
    const [unknown, coHosts] = await Promise.all([
      Promise.all(unknownIds.map((id) => repos.eventTypes.byId(id))),
      Promise.all(coHostIds.map((id) => repos.users.byId(id))),
    ])
    unknownIds.forEach((id, i) => titles.set(id, unknown[i]?.title ?? 'Meeting'))
    const names = new Map(coHostIds.map((id, i) => [id, coHosts[i]?.name || coHosts[i]?.slug || '']))
    return bookings.map((booking) => ({
      booking,
      eventTitle: titles.get(booking.eventTypeId) ?? 'Meeting',
      coHostNames: booking.hostUserIds.filter((id) => id !== user.id).map((id) => names.get(id) ?? '').filter((name) => name !== ''),
    }))
  }

  // Bookings and insights were pages of their own; old links land on the overview.
  app.get('/dashboard/insights', requireSession, (c) => {
    const query = new URLSearchParams()
    for (const key of ['days', 'scope']) {
      const value = c.req.query(key)
      if (value) query.set(key, value)
    }
    return c.redirect(`/dashboard${query.size ? `?${query}` : ''}#insights`, 302)
  })

  app.get('/dashboard/bookings', requireSession, (c) => {
    const view = bookingView(c.req.query('view'))
    return c.redirect(`/dashboard${view === 'upcoming' ? '' : `?view=${view}`}#bookings`, 302)
  })

  interface HostBookingAccess {
    booking: Booking
    /** Null when the event type has since been deleted. */
    eventType: EventType | null
    /** The owning team of a team booking, when the event type still exists. */
    team: Team | null
    /** The signed-in user is one of the booking's hosts. */
    attends: boolean
    /** The signed-in user manages the owning team (core/domain/teams.ts). */
    managesTeam: boolean
  }

  /**
   * The booking behind `/dashboard/bookings/:id`, or null — a 404 — unless
   * the signed-in user attends it or manages the team whose event type it
   * was booked through. A stranger gets the same 404 as a wrong id: the
   * page shows the guest's name, email and answers, which are not the
   * instance's to show to every host on it.
   */
  async function hostBookingAccess(c: Ctx): Promise<HostBookingAccess | null> {
    const repos = c.get('repos')
    const user = c.get('user')
    const booking = await repos.bookings.byId(c.req.param('id') ?? '')
    if (!booking) return null
    const eventType = await repos.eventTypes.byId(booking.eventTypeId)
    const attends = booking.hostUserId === user.id || booking.hostUserIds.includes(user.id)
    const team = eventType?.ownerTeamId ? await repos.teams.byId(eventType.ownerTeamId) : null
    const manages = team ? await managesTeam(c, team.id) : false
    if (!attends && !manages) return null
    return { booking, eventType, team, attends, managesTeam: manages }
  }

  /** Everyone on the booking: its stored host list, or the primary host for rows written before the list existed. */
  function attendingIds(booking: Booking): Set<string> {
    return new Set(booking.hostUserIds.length > 0 ? booking.hostUserIds : [booking.hostUserId])
  }

  async function hostBookingPageData(
    c: Ctx,
    access: HostBookingAccess,
    extra: { notice?: string; error?: string } = {},
  ): Promise<HostBookingPageData> {
    const repos = c.get('repos')
    const user = c.get('user')
    const { booking, eventType, team } = access
    const attending = attendingIds(booking)

    // The event type's CURRENT host set first, each marked with whether
    // they are on this booking — then anyone on the booking the event type
    // no longer names (removed from the team since, say), so the list never
    // hides a person who will actually be in the meeting.
    const participants: BookingParticipant[] = []
    const seen = new Set<string>()
    if (eventType) {
      for (const h of await resolveEventTypeHosts(repos, eventType, user)) {
        seen.add(h.user.id)
        participants.push({
          user: h.user,
          required: eventType.ownerTeamId ? h.required : null,
          attends: attending.has(h.user.id),
        })
      }
    }
    for (const id of attending) {
      if (seen.has(id)) continue
      const stray = await repos.users.byId(id)
      if (stray) participants.push({ user: stray, required: null, attends: true })
    }
    participants.sort((a, b) => Number(b.attends) - Number(a.attends))

    const canChangeHosts = team !== null && (access.attends || access.managesTeam)
    const addable: User[] = []
    if (canChangeHosts && team) {
      for (const m of await repos.teams.members(team.id)) {
        if (attending.has(m.userId)) continue
        const member = await repos.users.byId(m.userId)
        if (member) addable.push(member)
      }
    }

    return {
      brandName,
      user,
      csrf: c.get('csrf'),
      emailDelivery,
        ...(emailProblem ? { emailProblem } : {}),
      booking,
      eventType,
      canEditEventType: eventType !== null && (eventType.ownerUserId === user.id || access.managesTeam),
      teamName: team?.name ?? null,
      participants,
      canChangeHosts,
      addable,
      now: ports.clock.now(),
      contract: await bookingContractData(c, booking, user),
      ...extra,
    }
  }

  app.get('/dashboard/bookings/:id', requireSession, async (c) => {
    const access = await hostBookingAccess(c)
    if (!access) return notFound(c)
    const notice = c.req.query('cancelled')
      ? 'Booking cancelled. The guest has been emailed.'
      : c.req.query('moved')
        ? 'Booking moved. The guest has been emailed the new time.'
        : c.req.query('hosts')
          ? 'Participants updated.'
          : undefined
    return c.html(hostBookingPage(await hostBookingPageData(c, access, notice ? { notice } : {})))
  })

  app.post('/dashboard/bookings/:id/cancel', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const access = await hostBookingAccess(c)
    if (!access) return notFound(c)

    const blocked = rescheduleBlocker(access, ports.clock.now(), 'cancelled')
    if (blocked) return c.html(hostBookingPage(await hostBookingPageData(c, access, { error: blocked })), 400)

    // The textarea says 500; a raw POST is cut to the same, so the email
    // stays an email and not a pasted document.
    const note = String(form.get('note') ?? '').trim().slice(0, 500)
    const cancelled = await cancelBooking(c.get('repos'), access.booking, {
      cancelledBy: 'host',
      actor: c.get('user'),
      ...(note ? { reason: note } : {}),
    })
    if (!cancelled) {
      return c.html(
        hostBookingPage(
          await hostBookingPageData(c, access, { error: 'This booking was already updated elsewhere. Reload to see its current state.' }),
        ),
        409,
      )
    }
    await advanceBookmark(c)
    return c.redirect(`/dashboard/bookings/${encodeURIComponent(access.booking.id)}?cancelled=1`, 302)
  })

  /**
   * Why a booking cannot be moved (or cancelled), as the sentence the page
   * shows — or null when it can. `verb` only changes the wording.
   */
  function rescheduleBlocker(access: HostBookingAccess, now: number, verb: 'moved' | 'cancelled'): string | null {
    const { booking, eventType } = access
    if (booking.status === 'cancelled') return `This booking is cancelled, so it cannot be ${verb}.`
    if (booking.status === 'rescheduled') return `This booking was already moved, so it cannot be ${verb} again.`
    if (booking.endUtc <= now) return `This meeting has already happened, so it cannot be ${verb}.`
    if (!eventType && verb === 'moved') return 'This event type no longer exists, so the booking cannot be moved. Cancel it instead.'
    return null
  }

  /**
   * The host's picker data: the event type's slots for the next two weeks,
   * grouped by day in the HOST's zone. Advisory, like every listing —
   * the commit re-checks (ADR-0007 §2).
   */
  async function hostRescheduleDays(
    c: Ctx,
    access: HostBookingAccess & { eventType: EventType },
  ): Promise<Array<{ date: string; slots: Awaited<ReturnType<SlotService['forEventType']>> }>> {
    const repos = c.get('repos')
    const user = c.get('user')
    const now = ports.clock.now()
    const primary = (await repos.users.byId(access.booking.hostUserId)) ?? user
    const pickable = await resolveHosts(repos, access.eventType, primary, hostGate(ports.billing))
    if (pickable.length === 0) return [] // pt9: nobody who may be booked — no times to offer
    const offered = await slots.forEventType({
      eventType: access.eventType,
      hostUsers: pickable,
      range: { start: now, end: now + RESCHEDULE_HORIZON_MS },
      scope: { consistency: 'unconstrained' },
    })
    const byDay = new Map<string, typeof offered>()
    for (const slot of offered) {
      const date = localDateString(slot.start, user.tz)
      const day = byDay.get(date)
      if (day) day.push(slot)
      else byDay.set(date, [slot])
    }
    return [...byDay.entries()].map(([date, daySlots]) => ({ date, slots: daySlots }))
  }

  /** The `start` a picker link or form carried, or NaN — same range guard as the guest route. */
  function chosenStart(raw: string | undefined | null): number {
    const value = Number(raw)
    return Number.isSafeInteger(value) && Math.abs(value) <= 8.64e15 ? value : NaN
  }

  app.get('/dashboard/bookings/:id/reschedule', requireSession, async (c) => {
    const access = await hostBookingAccess(c)
    if (!access) return notFound(c)
    const chrome = { brandName, user: c.get('user'), csrf: c.get('csrf'), emailDelivery, ...(emailProblem ? { emailProblem } : {}) }
    const base = { ...chrome, booking: access.booking, eventType: access.eventType }

    const blocked = rescheduleBlocker(access, ports.clock.now(), 'moved')
    if (blocked || !access.eventType) {
      return c.html(hostReschedulePage({ ...base, blocked: blocked ?? 'This booking cannot be moved.' }))
    }
    const start = chosenStart(c.req.query('start'))
    if (Number.isFinite(start)) return c.html(hostReschedulePage({ ...base, newStart: start }))
    return c.html(
      hostReschedulePage({ ...base, days: await hostRescheduleDays(c, { ...access, eventType: access.eventType }) }),
    )
  })

  app.post('/dashboard/bookings/:id/reschedule', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const access = await hostBookingAccess(c)
    if (!access) return notFound(c)
    const repos = c.get('repos')
    const user = c.get('user')
    const base = { brandName, user, csrf: c.get('csrf'), emailDelivery, ...(emailProblem ? { emailProblem } : {}), booking: access.booking, eventType: access.eventType }

    const blocked = rescheduleBlocker(access, ports.clock.now(), 'moved')
    const eventType = access.eventType
    if (blocked || !eventType) {
      return c.html(hostReschedulePage({ ...base, blocked: blocked ?? 'This booking cannot be moved.' }), 400)
    }
    const start = chosenStart(form.get('start') as string | null)
    if (!Number.isFinite(start)) {
      return c.html(
        hostReschedulePage({ ...base, days: await hostRescheduleDays(c, { ...access, eventType }), error: 'No new time was chosen.' }),
        400,
      )
    }

    // The same host set the picker listed from, so what was shown and what
    // is committed agree — the primary host is the fallback, exactly as on
    // the guest's route, not the signed-in user (who may be a team admin
    // who is not on the booking at all).
    const primary = (await repos.users.byId(access.booking.hostUserId)) ?? user
    const hosts = await hostsForReschedule(repos, eventType, access.booking, primary, hostGate(ports.billing))
    if (hosts.length === 0) {
      return c.html(hostReschedulePage({ ...base, blocked: NOT_BOOKABLE_MOVE }), 400)
    }
    const moved = await rescheduleBooking(repos, access.booking, eventType, primary, hosts, start)
    if (!moved.ok) {
      return c.html(
        hostReschedulePage({
          ...base,
          days: await hostRescheduleDays(c, { ...access, eventType }),
          error:
            moved.reason === 'slot_taken'
              ? 'That time was just taken. Pick another one.'
              : 'This booking was already updated elsewhere. Reload and try again.',
        }),
        409,
      )
    }
    await advanceBookmark(c)
    return c.redirect(`/dashboard/bookings/${encodeURIComponent(moved.booking.id)}?moved=1`, 302)
  })

  /**
   * Add or remove a co-host. The domain (core/domain/booking-hosts.ts)
   * decides whether this user may, whether the person is a member, whether
   * they are free — the route only carries the answer back to the page as
   * a sentence. `hostBookingAccess` above is the one gate the route keeps:
   * a stranger must not learn from the refusal wording that the booking
   * exists.
   */
  async function applyHostChange(
    c: Ctx,
    access: HostBookingAccess,
    input: { bookingId: string; add?: string[]; remove?: string[] },
  ): Promise<Response> {
    const result = await changeBookingHosts(ports, c.get('user'), input, c.get('repos'))
    if (!result.ok) {
      return c.html(
        hostBookingPage(await hostBookingPageData(c, access, { error: hostChangeFailureMessage(result.reason) })),
        400,
      )
    }
    // Integrations hear about it the way they hear about a create or a
    // move: every attending host's subscriptions — the one just added and,
    // still, the one just removed, whose systems need the exit as much as
    // the others need the entry. Best-effort, after the write.
    if (access.eventType) {
      const removedIds = result.removed.map((u) => u.id)
      await notifyWebhooks(
        ports,
        'booking.hosts_changed',
        { ...result.booking, hostUserIds: [...new Set([...result.booking.hostUserIds, ...removedIds])] },
        access.eventType,
        { hostUserIds: result.booking.hostUserIds, hostsAdded: result.added.map((u) => u.id), hostsRemoved: removedIds },
      ).catch((err) => console.error('[punctual] host-change webhook failed to queue', err))
    }
    await advanceBookmark(c)
    return c.redirect(`/dashboard/bookings/${encodeURIComponent(access.booking.id)}?hosts=1`, 302)
  }

  app.post('/dashboard/bookings/:id/hosts/add', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const access = await hostBookingAccess(c)
    if (!access) return notFound(c)
    const userId = String(form.get('userId') ?? '').trim()
    if (userId === '') {
      return c.html(hostBookingPage(await hostBookingPageData(c, access, { error: 'Choose a team member to add.' })), 400)
    }
    return applyHostChange(c, access, { bookingId: access.booking.id, add: [userId] })
  })

  app.post('/dashboard/bookings/:id/hosts/:userId/remove', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const access = await hostBookingAccess(c)
    if (!access) return notFound(c)
    return applyHostChange(c, access, { bookingId: access.booking.id, remove: [c.req.param('userId') ?? ''] })
  })

  // ===========================================================================
  // Cancel and reschedule — shared by the guest's link and the host's dashboard
  // ===========================================================================

  /**
   * Cancel a confirmed booking: the conditional status write with its lock
   * release, the manage-link rotation, both parties' mail, the calendar
   * delete. One function for both surfaces, so they cannot drift on which
   * of those steps happen — they differ only in who is credited and
   * whether there is a note.
   *
   * @returns false when the booking was no longer confirmed: a concurrent
   *          cancel or reschedule won the race, and nothing here ran.
   */
  async function cancelBooking(
    repos: Repositories,
    booking: Booking,
    by: { cancelledBy: 'host' | 'guest'; actor?: User; reason?: string },
  ): Promise<boolean> {
    // The caller's status check is read-then-write: a concurrent request (a
    // second tab, a double-submitted reschedule) can change the booking
    // between that read and this write. The conditional UPDATE is the real
    // guard — if it reports no row changed, someone else already moved this
    // booking, so treat it the same as the pre-check rather than sending a
    // cancellation for a booking that is actually rescheduled.
    const cancelledAt = ports.clock.now()
    const cancelled = await repos.bookings.cancelWithLockRelease(booking.id, cancelledAt)
    if (!cancelled) return false

    // Rotate the hash so the link in the guest's inbox stops working. ADR-0005
    // §4 names rotation-on-state-change as THE invalidation mechanism.
    await repos.bookings.rotateManageToken(booking.id, await ports.crypto.hash(ports.crypto.randomToken(32)))

    const eventType = await repos.eventTypes.byId(booking.eventTypeId)
    const host = await repos.users.byId(booking.hostUserId)
    if (eventType && host) {
      const hosts = (await Promise.all([...attendingIds(booking)].map((id) => repos.users.byId(id)))).filter(
        (u): u is User => u !== null,
      )
      await notifyBookingCancelled({
        ports,
        // Patched, not the pre-write booking: notifyWebhooks serializes
        // `booking.status` straight into the payload, which would otherwise
        // report "confirmed" on a `booking.cancelled` event.
        booking: { ...booking, status: 'cancelled', cancelledAt },
        eventType,
        host,
        ...(hosts.length > 0 ? { hosts } : {}),
        cancelledBy: by.cancelledBy,
        ...(by.actor ? { actor: by.actor } : {}),
        ...(by.reason ? { reason: by.reason } : {}),
      }).catch((err) => console.error('[punctual] cancellation emails failed', err))
    }
    // After the commit, deliberately: a calendar or mail failure must not
    // leave a booking the guest believes is cancelled still holding the slot.
    await ports.queue.send({ kind: 'calendar.sync', bookingId: booking.id, action: 'delete' }).catch(() => {})
    return true
  }

  type RescheduleResult =
    | { ok: true; booking: Booking; manageToken?: string }
    | { ok: false; reason: 'slot_taken' | 'superseded' }

  /**
   * Move a confirmed booking to `start`: book the replacement through the
   * coordinator, mark the original moved, kill its manage link, and enqueue
   * the replacement's calendar sync — which is what dispatches the
   * "Rescheduled" mail — plus the original's calendar delete. Shared by
   * the guest's link and the host's dashboard. `hosts` is the event type's
   * resolved host set, the same one the slot listing the caller showed
   * was drawn from.
   */
  /**
   * The hosts a booking's replacement should carry: the booking's CURRENT
   * hosts, not the event type's. A booking whose co-hosts were changed
   * (A handed off to C) must not snap back to the event type's list on a
   * reschedule, sending A the moved-meeting mail and dropping C. When
   * nothing was changed the two lists agree and this is the resolver's
   * answer.
   */

  async function rescheduleBooking(
    repos: Repositories,
    old: Booking,
    eventType: EventType,
    host: User,
    hosts: User[],
    start: number,
  ): Promise<RescheduleResult> {
    const outcome = await ports.coordinator.book(host.id, {
      eventTypeId: eventType.id,
      hostUserIds: hosts.map((u) => u.id),
      start,
      end: start + eventType.durationMinutes * 60_000,
      guestName: old.guestName,
      guestEmail: old.guestEmail,
      guestTimezone: old.guestTimezone,
      answers: old.answers,
      rescheduleOf: old.id,
    })
    if (!outcome.ok) return { ok: false, reason: 'slot_taken' }

    // Only after the new booking exists: `markRescheduled` releases the old
    // slot locks, and releasing them before the replacement is committed would
    // open a window where neither time is held.
    //
    // The caller's `old.status !== 'confirmed'` check is read-then-write, so a
    // second concurrent reschedule (or a cancel) of the same booking can land
    // between that read and here. markRescheduled's UPDATE is conditional on
    // the CURRENT status — if it reports no change, another request already
    // moved or cancelled `old`, and the booking just created above is a real,
    // confirmed, but orphaned duplicate. It must be released, not left live.
    const moved = await repos.bookings.markRescheduled(old.id, outcome.booking.id)
    if (!moved) {
      await repos.bookings.cancelWithLockRelease(outcome.booking.id, ports.clock.now())
      await ports.queue
        .send({ kind: 'calendar.sync', bookingId: outcome.booking.id, action: 'delete' })
        .catch(() => {})
      return { ok: false, reason: 'superseded' }
    }

    // Kill the old link. The new booking carries its own freshly signed token,
    // so the guest's superseded email stops working (ADR-0005 §4).
    await repos.bookings.rotateManageToken(old.id, await ports.crypto.hash(ports.crypto.randomToken(32)))

    // notifyBookingCreated deliberately skips a booking with rescheduleOf set,
    // expecting the moving route to send the "Rescheduled" mail instead.
    //
    // The replacement's calendar sync is enqueued HERE, not by the
    // coordinator, so it runs after `markRescheduled` has landed: dispatch
    // requires `previous.rescheduledTo` to point back at this booking, which
    // is only true once the line above has run. One message rather than two:
    // Cloudflare Queues guarantees no ordering between independent messages,
    // so a separate notify could claim and send before the calendar write
    // recorded the new Meet link — permanently omitting it from the very
    // email this work exists to put it in. Exactly one create-sync per
    // replacement booking, so nothing races the read-then-act guard on
    // `externalEventIds`.
    await ports.queue
      .send({
        kind: 'calendar.sync',
        bookingId: outcome.booking.id,
        action: 'create',
        ...(outcome.manageToken ? { manageToken: outcome.manageToken } : {}),
      })
      .catch(async (err) => {
        // This is the ONLY message for a replacement booking, so losing it
        // costs the guest both the calendar event and the "Rescheduled"
        // email. Notify directly instead — without a conference link, since
        // no calendar work will run, which is the honest outcome. The claim
        // inside makes this and any later redelivery mutually exclusive.
        console.error('[punctual] reschedule sync enqueue failed', err)
        await dispatchConfirmation(outcome.booking.id, ports, outcome.manageToken).catch((e) =>
          console.error('[punctual] reschedule fallback failed', e),
        )
      })

    // The "Rescheduled" mail for the NEW leg is dispatched by the
    // calendar-sync handler, not here: the new booking's Meet link does not
    // exist until its calendar event does, and the email body is rendered
    // at enqueue time. The handler branches on `rescheduleOf` to send the
    // rescheduled copy rather than a fresh confirmation.
    await ports.queue.send({ kind: 'calendar.sync', bookingId: old.id, action: 'delete' }).catch(() => {})

    return { ok: true, booking: outcome.booking, ...(outcome.manageToken ? { manageToken: outcome.manageToken } : {}) }
  }

  // ===========================================================================
  // Guest manage page — authenticated by the manage token, never by a session
  // ===========================================================================

  /**
   * The look of the booking page this booking was made on: its team's for a
   * team event type, otherwise the event type's OWNER's — not
   * `booking.hostUserId`'s, which a host handoff can change. None once the
   * event type is gone (core/domain/booking-look.ts).
   */
  async function lookForBooking(repos: Repositories, eventType: EventType | null, host: User | null) {
    if (!eventType) return null
    if (eventType.ownerTeamId !== null) {
      return bookingLookFor({ eventType, host: null, team: await repos.teams.byId(eventType.ownerTeamId) })
    }
    const owner =
      eventType.ownerUserId === null ? null : host?.id === eventType.ownerUserId ? host : await repos.users.byId(eventType.ownerUserId)
    return bookingLookFor({ eventType, host: owner })
  }

  app.get('/booking/:id', async (c) => {
    const token = c.req.query('token') ?? ''
    const verified = await verifyManageLink(token, c.req.param('id') ?? '')
    if (!verified.ok) return manageError(c, verified.message)

    const { booking, purpose } = verified
    const repos = ports.repositories(guestScope())
    const eventType = await repos.eventTypes.byId(booking.eventTypeId)
    const host = await repos.users.byId(booking.hostUserId)
    if (!host) return manageError(c, 'This booking is no longer available.')

    const startRaw = Number(c.req.query('start'))
    // Same guard as the public booking page: `Number.isFinite` alone lets a
    // huge-but-finite value through, and formatting it later (Intl inside
    // `formatInZone`) throws an uncaught RangeError instead of a clean
    // fallback — 8.64e15 is the JS Date range.
    const startParam = Number.isSafeInteger(startRaw) && Math.abs(startRaw) <= 8.64e15 ? startRaw : NaN
    const dateParam = validDate(c.req.query('date'))

    // Slot listing for the reschedule picker is advisory and reads the nearest
    // replica, exactly like the public booking page (ADR-0007 §2). The commit
    // path arbitrates.
    let offered: Awaited<ReturnType<SlotService['forEventType']>> | undefined
    let selectedDate: string | undefined
    // `rescheduleSection` (dashboard.ts) renders the same picker for BOTH
    // 'reschedule' and 'manage' — 'manage' is what every real booking's
    // token actually carries (issueManageToken always mints 'manage'), so
    // restricting this to 'reschedule' alone meant the picker never had
    // slots to show on the link every guest actually receives.
    if ((purpose === 'reschedule' || purpose === 'manage') && eventType && !Number.isFinite(startParam)) {
      selectedDate = dateParam ?? localDateString(booking.startUtc, booking.guestTimezone)
      // `selectedDate` is a GUEST-local date (from the picker, or from the
      // guest's own booking), but `dayRange` resolves a date string in a
      // given timezone — passing host.tz here computed the wrong 24h window
      // whenever host and guest sit on opposite sides of a date line, the
      // same host/guest tz mismatch fixed on the public booking page. Pad the
      // host-local window by a day on each side and then filter down to the
      // guest's actual selected day.
      const DAY_MS = 24 * 60 * 60 * 1000
      const hostDayRange = dayRange(selectedDate, host.tz)
      const movable = await hostsForReschedule(repos, eventType, booking, host, hostGate(ports.billing))
      const daySlots = movable.length === 0 ? [] : await slots.forEventType({
        eventType,
        hostUsers: movable,
        range: { start: hostDayRange.start - DAY_MS, end: hostDayRange.end + DAY_MS },
        scope: { consistency: 'unconstrained' },
      })
      offered = daySlots.filter((s) => localDateString(s.start, booking.guestTimezone) === selectedDate)
    }

    return c.html(
      bookingDetailPage({
        brandName,
        booking,
        eventType,
        host,
        token,
        look: lookForRequest(await lookForBooking(repos, eventType, host), c.req.raw.headers),
        // Pass the RAW purpose. Collapsing 'manage' to 'reschedule' here is
        // what hid the cancel form from every real guest.
        purpose,
        ...(offered ? { slots: offered } : {}),
        ...(selectedDate ? { selectedDate } : {}),
        ...(Number.isFinite(startParam) ? { newStart: startParam } : {}),
      }),
    )
  })

  app.post('/booking/:id/cancel', async (c) => {
    const form = await c.req.formData()
    const token = String(form.get('token') ?? '')
    if (!(await manageRateLimitOk(c))) return manageError(c, 'Too many attempts. Try again shortly.')

    const verified = await verifyManageLink(token, c.req.param('id') ?? '', 'cancel')
    if (!verified.ok) return manageError(c, verified.message)

    const repos = ports.repositories(guestScope())

    // A booking that is already cancelled or superseded must not be acted on
    // again: without this, one link stays replayable forever.
    if (verified.booking.status !== 'confirmed') {
      return manageError(c, 'This booking is no longer active.')
    }

    const cancelled = await cancelBooking(repos, verified.booking, { cancelledBy: 'guest' })
    if (!cancelled) return manageError(c, 'This booking is no longer active.')
    const eventType = await repos.eventTypes.byId(verified.booking.eventTypeId)
    const look = lookForRequest(await lookForBooking(repos, eventType, await repos.users.byId(verified.booking.hostUserId)), c.req.raw.headers)

    return c.html(
      shellHead({ title: `Cancelled · ${brandName}`, brandName, look }) +
        errorPage('Booking cancelled', 'The time has been released and the host has been notified.') +
        shellFoot(),
    )
  })

  app.post('/booking/:id/reschedule', async (c) => {
    const form = await c.req.formData()
    const token = String(form.get('token') ?? '')
    if (!(await manageRateLimitOk(c))) return manageError(c, 'Too many attempts. Try again shortly.')

    const verified = await verifyManageLink(token, c.req.param('id') ?? '', 'reschedule')
    if (!verified.ok) return manageError(c, verified.message)

    const start = Number(form.get('start'))
    // `isFinite` alone lets a huge-but-finite value through, and it eventually
    // reaches Date/Intl formatting downstream (confirmation email, .ics),
    // which throws an uncaught RangeError instead of this clean error page.
    // 8.64e15 is the JS Date range.
    if (!Number.isSafeInteger(start) || Math.abs(start) > 8.64e15) {
      return manageError(c, 'No new time was chosen.')
    }

    const old = verified.booking

    // Same guard as cancel: without it a reschedule link is replayable, and
    // each submission creates ANOTHER booking that consumes another slot on
    // the host's calendar.
    if (old.status !== 'confirmed') {
      return manageError(c, 'This booking is no longer active.')
    }

    const repos = ports.repositories(guestScope())
    const eventType = await repos.eventTypes.byId(old.eventTypeId)
    const host = await repos.users.byId(old.hostUserId)
    if (!eventType || !host) return manageError(c, 'This booking can no longer be moved.')

    const hosts = await hostsForReschedule(repos, eventType, old, host, hostGate(ports.billing))
    if (hosts.length === 0) return manageError(c, NOT_BOOKABLE_MOVE)
    const moved = await rescheduleBooking(repos, old, eventType, host, hosts, start)
    if (!moved.ok) {
      return c.html(
        bookingDetailPage({
          brandName,
          booking: old,
          eventType,
          host,
          token,
          look: lookForRequest(await lookForBooking(repos, eventType, host), c.req.raw.headers),
          purpose: 'reschedule',
          error:
            moved.reason === 'slot_taken'
              ? 'That time was just taken. Pick another one.'
              : 'This booking was already updated elsewhere. Refresh and try again.',
        }),
        409,
      )
    }

    // Carry the new booking's token: /booking/:id without one is a 400, so
    // a guest who successfully rescheduled landed on an error page.
    const nextToken = moved.manageToken
    return c.redirect(
      `/booking/${encodeURIComponent(moved.booking.id)}` +
        (nextToken ? `?token=${encodeURIComponent(nextToken)}` : ''),
      302,
    )
  })

  type ManageResult =
    | { ok: true; booking: Booking; purpose: ManageTokenPurpose }
    | { ok: false; message: string }

  /**
   * Verify a guest manage token.
   *
   * `expected` pins the purpose for a mutation — a cancel link must not be
   * replayable as a reschedule (ADR-0005 §4). The read-only page passes none
   * and accepts whichever purpose the token carries, because `bookings` stores
   * a single `manage_token_hash`: only one purpose can be live at a time, and
   * refusing to render the page for the other one would leave the guest with a
   * link that shows nothing.
   *
   * The failure message is the same for every reason. Distinguishing "expired"
   * from "bad signature" tells an attacker which half of the token to work on.
   */
  async function verifyManageLink(
    token: string,
    expectedBookingId: string,
    expected?: ManageTokenPurpose,
  ): Promise<ManageResult> {
    const parsed = parseManageToken(token)
    if (!parsed) return { ok: false, message: 'The link is incomplete or was cut short by an email client.' }
    // A 'manage' token authorises both actions — it is what the coordinator
    // actually issues. Pinning to 'cancel'/'reschedule' made every real guest
    // link 400 on both, while the tests passed because they seeded purposes
    // production never mints.
    if (expected && parsed.purpose !== expected && parsed.purpose !== 'manage') {
      return { ok: false, message: 'This link cannot perform that action.' }
    }

    const result = await verifyManageToken(
      { crypto: ports.crypto, repos: ports.repositories(guestScope()) },
      token,
      parsed.purpose,
      ports.clock.now(),
    )
    if (!result.ok) return { ok: false, message: 'The link is no longer valid.' }
    // The token names a booking; the URL must not disagree with it.
    if (result.booking.id !== expectedBookingId) {
      return { ok: false, message: 'The link is no longer valid.' }
    }
    return { ok: true, booking: result.booking, purpose: parsed.purpose }
  }

  /** Abuse limit on the unauthenticated mutation surface (ADR-0006 §3). */
  async function manageRateLimitOk(c: Ctx): Promise<boolean> {
    const ip = rateLimitIp(c.req.header('cf-connecting-ip'))
    const result = await ports.rateLimiter.check('booking_manage:ip', ip, 30, 3600)
    return result.allowed
  }

  function manageError(c: Ctx, message: string): Response | Promise<Response> {
    return c.html(manageLinkErrorPage(brandName, message), 400)
  }

  // ===========================================================================
  // Shared helpers that need `ports`
  // ===========================================================================

  async function currentSession(c: Ctx): Promise<{ session: Session; user: User } | null> {
    return validateSession(
      { repos: ports.repositories({ consistency: 'bookmark' }), crypto: ports.crypto },
      readSessionCookie(c),
      ports.clock.now(),
    )
  }

  function notFound(c: Ctx): Response | Promise<Response> {
    return c.html(
      shellHead({ title: 'Not found', brandName }) +
        errorPage('Not found', 'That page does not exist, or is not yours.') +
        shellFoot(),
      404,
    )
  }

  function oauthError(c: Ctx, message: string): Response | Promise<Response> {
    return c.html(
      shellHead({ title: 'Sign-in failed', brandName }) + errorPage('Sign-in failed', message) + shellFoot(),
      400,
    )
  }

  function signState(
    provider: CalendarProviderName,
    purpose: OAuthPurpose,
    exp: number,
    nonce: string,
  ): Promise<string> {
    return ports.crypto
      .sign(statePayload(provider, purpose, exp, nonce))
      .then((sig) => `${exp}.${nonce}.${sig}`)
  }

  async function verifyState(
    provider: CalendarProviderName,
    purpose: OAuthPurpose,
    state: string,
    cookieNonce: string | null,
  ): Promise<boolean> {
    const parts = state.split('.')
    if (parts.length !== 3) return false
    const [expRaw, nonce, signature] = parts as [string, string, string]
    if (!/^\d{1,15}$/.test(expRaw)) return false
    if (Number(expRaw) <= ports.clock.now()) return false
    // The cookie is what binds the flow to this browser; without it a valid
    // state observed anywhere could be completed by anyone.
    if (!cookieNonce || !constantTimeEqual(cookieNonce, nonce)) return false
    return ports.crypto.verify(statePayload(provider, purpose, Number(expRaw), nonce), signature)
  }

  interface TokenResponse {
    accessToken: string
    refreshToken: string
    expiresInMs: number
    scope: string
    idToken: string
  }

  async function exchangeCode(
    provider: CalendarProviderName,
    purpose: OAuthPurpose,
    code: string,
    codeVerifier: string,
  ): Promise<TokenResponse | null> {
    const creds = ports.oauth.forProvider(provider)
    if (!creds) return null

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      // Must match the URI the authorization request used, byte for byte —
      // which is why `purpose` is part of it rather than merely part of state.
      redirect_uri: ports.oauth.redirectUri(provider, purpose),
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      code_verifier: codeVerifier,
    })

    const res = await fetch(OAUTH_ENDPOINTS[provider].token, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    })
    if (!res.ok) return null

    const json: unknown = await res.json().catch(() => null)
    if (!isRecord(json) || typeof json['access_token'] !== 'string') return null
    return {
      accessToken: json['access_token'],
      refreshToken: typeof json['refresh_token'] === 'string' ? json['refresh_token'] : '',
      expiresInMs: typeof json['expires_in'] === 'number' ? json['expires_in'] * 1000 : 3_600_000,
      scope: typeof json['scope'] === 'string' ? json['scope'] : '',
      idToken: typeof json['id_token'] === 'string' ? json['id_token'] : '',
    }
  }

  return app
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

function sessionScope(session: Session): RequestScope {
  return { consistency: 'bookmark', bookmark: session.bookmark }
}

/**
 * Guest manage reads.
 *
 * Bookmark mode with no bookmark: the guest has no session to carry one, but
 * these reads decide whether a credential is still valid and whether a booking
 * is still confirmed. A replica that has not seen a rotation would accept a
 * superseded link, so this must not be `unconstrained` (ADR-0007 §2).
 */
function guestScope(): RequestScope {
  return { consistency: 'bookmark' }
}

export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq < 0) continue
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim()
  }
  return null
}

/** Cloudflare gives us the visitor's zone for free; no client round trip. */
function timezoneHint(c: Ctx): string | undefined {
  const cf = (c.req.raw as { cf?: { timezone?: string } }).cf?.timezone
  return cf && isValidTimeZone(cf) ? cf : undefined
}

function validProvider(value: string | undefined): CalendarProviderName | null {
  return value === 'google' || value === 'microsoft' ? value : null
}

function validPurpose(value: string | undefined): OAuthPurpose | null {
  return value === 'calendar' ? value : null
}

function bookingView(value: string | undefined): BookingListView {
  return value === 'past' || value === 'cancelled' ? value : 'upcoming'
}

function validDate(value: string | undefined): string | undefined {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined
}

/** Provider and purpose are inside the signature, so neither can be swapped. */
function statePayload(
  provider: CalendarProviderName,
  purpose: OAuthPurpose,
  exp: number,
  nonce: string,
): string {
  return `oauth|${provider}|${purpose}|${exp}|${nonce}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * The email an OIDC provider asserted, from the id_token payload — as a
 * LABEL only (which account a calendar connection belongs to). Never use it
 * to decide who someone is: nothing in Daybound signs in through a provider.
 *
 * Decoded without verifying the signature. That is sound for a label: the
 * token arrived in the body of a direct TLS response from the provider's own
 * token endpoint (OpenID Connect Core §3.1.3.7), and it decides nothing.
 */
function emailFromIdToken(idToken: string, provider: CalendarProviderName): string | null {
  const payload = idTokenPayload(idToken)
  if (!payload) return null
  const email = payload['email']
  if (typeof email !== 'string' || email.trim() === '') return null
  if (provider === 'google') {
    if (payload['email_verified'] !== true && payload['email_verified'] !== 'true') return null
  }
  return email.trim().toLowerCase()
}

function idTokenPayload(idToken: string): Record<string, unknown> | null {
  const parts = idToken.split('.')
  if (parts.length !== 3) return null
  try {
    const payload: unknown = JSON.parse(base64UrlDecode(parts[1]!))
    return isRecord(payload) ? payload : null
  } catch {
    return null
  }
}

function base64UrlDecode(value: string): string {
  const normalised = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalised + '='.repeat((4 - (normalised.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

/**
 * The weekly-hours editor's fields, read into the same shape
 * `scheduleForm`/`parseWeeklyDraft` in pages/dashboard.ts already share —
 * `day-N-enabled` plus `day-N-start-I`/`day-N-end-I` pairs, I from 0 up to
 * whichever of `MAX_RANGES_PER_DAY` or the first missing pair comes first.
 * Capped regardless of what a crafted POST claims to have, same reasoning
 * as every other bound-the-input guard in this file.
 */
function readWeeklyDraftFromForm(form: FormData): WeeklyDayDraft[] {
  const days: WeeklyDayDraft[] = []
  for (let day = 0; day < 7; day++) {
    const ranges: WeeklyDayDraft['ranges'] = []
    for (let i = 0; i < MAX_RANGES_PER_DAY; i++) {
      const start = form.get(`day-${day}-start-${i}`)
      const end = form.get(`day-${day}-end-${i}`)
      if (start === null && end === null) break
      ranges.push({ start: String(start ?? ''), end: String(end ?? '') })
    }
    days.push({ enabled: form.get(`day-${day}-enabled`) !== null, ranges })
  }
  return days
}

/**
 * Read the event-type form into a draft.
 *
 * Returns whatever was typed, unvalidated: the draft is what gets rendered back
 * when validation fails, so discarding a bad value here would silently clear
 * the field the host needs to fix.
 */
function readEventTypeForm(
  form: FormData,
  ownerUserId: string,
): { draft: EventType; questionsText: string } {
  const text = (name: string): string => String(form.get(name) ?? '').trim()
  const int = (name: string, fallback: number): number => {
    const raw = text(name)
    const n = Number(raw)
    return raw === '' || !Number.isFinite(n) ? fallback : Math.trunc(n)
  }
  const optionalInt = (name: string): number | null => {
    const raw = text(name)
    const n = Number(raw)
    return raw === '' || !Number.isFinite(n) ? null : Math.trunc(n)
  }

  const title = text('title')
  const questionsText = String(form.get('questions') ?? '')
  // Exactly one owner is ever set. The scheduling select is always rendered
  // (no JS hides it), so its value is IGNORED for a personal event — the
  // server forces 'personal', and a crafted round_robin on owner=me cannot
  // land. Whether the user may act for the named team is validateEventType's
  // job, not this reader's.
  const ownerTeamId = text('owner') || null
  const schedulingType: EventType['schedulingType'] =
    ownerTeamId === null ? 'personal' : text('schedulingType') === 'collective' ? 'collective' : 'round_robin'
  const draft: EventType = {
    id: '',
    ownerUserId: ownerTeamId === null ? ownerUserId : null,
    ownerTeamId,
    schedulingType,
    slug: text('slug') || slugify(title),
    title,
    description: text('description'),
    durationMinutes: int('durationMinutes', 30),
    slotIntervalMinutes: optionalInt('slotIntervalMinutes'),
    bufferBeforeMinutes: int('bufferBeforeMinutes', 0),
    bufferAfterMinutes: int('bufferAfterMinutes', 0),
    minNoticeMinutes: int('minNoticeMinutes', 0),
    maxHorizonDays: int('maxHorizonDays', 60),
    maxPerDay: optionalInt('maxPerDay'),
    locationType: locationTypeOf(text('locationType')),
    locationValue: text('locationValue') || null,
    questions: parseQuestions(questionsText) ?? [],
    active: form.get('active') !== null,
    createdAt: 0,
    // Same reasoning as `schedulingType` above: the select always renders,
    // but a team-owned draft has no single host to resolve it against, so
    // its value is ignored here regardless of what was submitted.
    scheduleId: ownerTeamId === null ? text('scheduleId') || null : null,
  }
  return { draft, questionsText }
}

/** Absolute http(s) only — the one place this is checked before a value can reach a public page's href. */
/** A `SignupPolicy` back into `SIGNUPS` env syntax, for read-only display of an env-pinned policy. */
function policyToValue(policy: SignupPolicy): string {
  if (policy.mode === 'open') return 'open'
  if (policy.mode === 'closed') return 'closed'
  return policy.entries.join(', ')
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

function locationTypeOf(value: string): EventType['locationType'] {
  return value === 'custom_link' || value === 'phone' || value === 'in_person' ? value : 'google_meet'
}

/**
 * The profile form's rules — name, job title, company and company link,
 * already trimmed. Keyed by the form's field names. Shared with the MCP
 * server's `update_profile`, so the two cannot drift.
 */
export function validateProfileFields(input: { name: string; jobTitle: string; company: string; companyUrl: string }): Record<string, string> {
  const errors: Record<string, string> = {}
  const tooLong = `Must be ${PROFILE_FIELD_MAX} characters or fewer`
  if (input.name.length === 0) errors['name'] = 'Name is required'
  else if (input.name.length > PROFILE_FIELD_MAX) errors['name'] = tooLong
  if (input.jobTitle.length > PROFILE_FIELD_MAX) errors['job_title'] = tooLong
  if (input.company.length > PROFILE_FIELD_MAX) errors['company'] = tooLong
  // The URL lands in an href on a public page — only absolute http(s), so a
  // stored value can never be a javascript:/data: scheme.
  if (input.companyUrl.length > 200) errors['company_url'] = 'Must be 200 characters or fewer'
  else if (input.companyUrl !== '' && !isHttpUrl(input.companyUrl)) {
    errors['company_url'] = 'Must be a full link starting with https://'
  }
  return errors
}

/**
 * Field-level validation for an event type.
 *
 * The duration rule is not cosmetic: bookings claim 5-minute buckets
 * (ADR-0002 §1), so a duration off the grid would claim a bucket it does not
 * fill and quietly block time nobody booked.
 */
export async function validateEventType(
  repos: Repositories,
  user: User,
  draft: EventType,
  questionsText: string,
  currentId: string | null,
): Promise<Record<string, string>> {
  const errors: Record<string, string> = {}

  if (draft.title === '' || draft.title.length > 120) errors['title'] = 'Give it a title (up to 120 characters)'

  // Team ownership requires the submitter to be one of the team's ADMINS —
  // the owner id arrives from a form field, and without this check any
  // signed-in user could publish event types under any team's slug. A
  // member who is not an admin gets the same refusal as an outsider: the
  // form only offers the teams they can put an event under.
  if (draft.ownerTeamId !== null) {
    const memberships = await repos.teams.memberships(user.id)
    const membership = memberships.find((m) => m.teamId === draft.ownerTeamId)
    if (!canManageTeam(user, membership)) {
      errors['owner'] = membership ? 'Only an admin of that team can put an event type under it' : 'You are not a member of that team'
    }
  }

  if (!/^[a-z0-9-]{1,60}$/.test(draft.slug)) {
    errors['slug'] = 'Lowercase letters, numbers and hyphens only'
  } else if (RESERVED_SLUGS.has(draft.slug)) {
    errors['slug'] = 'That word is reserved'
  } else {
    // Checked against every event type, not just the visible ones: the unique
    // index does not care whether a row is active, and a duplicate would
    // otherwise surface as a database error instead of a form message.
    // Uniqueness is per OWNER (the schema's two unique indexes), so the check
    // runs in whichever namespace the draft is headed for.
    const siblings =
      draft.ownerTeamId !== null && !errors['owner']
        ? await repos.eventTypes.listForTeam(draft.ownerTeamId)
        : await repos.eventTypes.listForUser(user.id)
    if (siblings.some((et) => et.slug === draft.slug && et.id !== currentId)) {
      errors['slug'] =
        draft.ownerTeamId !== null
          ? 'That team already has an event type with this slug'
          : 'You already have an event type with this slug'
    }
  }

  if (draft.durationMinutes < 5 || draft.durationMinutes > 1440 || draft.durationMinutes % 5 !== 0) {
    errors['durationMinutes'] = 'Between 5 and 1440 minutes, in steps of 5'
  }
  if (draft.slotIntervalMinutes !== null && (draft.slotIntervalMinutes < 5 || draft.slotIntervalMinutes % 5 !== 0)) {
    errors['slotIntervalMinutes'] = 'Leave blank, or use a multiple of 5'
  }
  // The form's step="5" is a UI hint only; a raw POST bypasses it. Off-grid
  // buffers are not unsafe (slot_locks buckets floor/ceil to cover them
  // regardless), but they round up to the next 5-minute bucket and quietly
  // block more of the calendar than the host configured.
  if (draft.bufferBeforeMinutes < 0 || draft.bufferBeforeMinutes > 240 || draft.bufferBeforeMinutes % 5 !== 0) {
    errors['bufferBeforeMinutes'] = 'Between 0 and 240 minutes, in steps of 5'
  }
  if (draft.bufferAfterMinutes < 0 || draft.bufferAfterMinutes > 240 || draft.bufferAfterMinutes % 5 !== 0) {
    errors['bufferAfterMinutes'] = 'Between 0 and 240 minutes, in steps of 5'
  }
  if (draft.minNoticeMinutes < 0 || draft.minNoticeMinutes > 43200) {
    errors['minNoticeMinutes'] = 'Between 0 minutes and 30 days'
  }
  if (draft.maxHorizonDays < 1 || draft.maxHorizonDays > 730) {
    errors['maxHorizonDays'] = 'Between 1 and 730 days'
  }
  if (draft.maxPerDay !== null && (draft.maxPerDay < 1 || draft.maxPerDay > 100)) {
    errors['maxPerDay'] = 'Leave blank for unlimited, or use 1 to 100'
  }
  const questionsError = questionsParseError(questionsText)
  if (questionsError !== null) errors['questions'] = questionsError

  // `readEventTypeForm` already forces this null for a team-owned draft, but
  // a raw POST bypasses the reader — re-checked here rather than trusted, the
  // same discipline as the scheduling-type/owner pair above.
  if (draft.scheduleId !== null) {
    if (draft.ownerTeamId !== null) {
      errors['scheduleId'] = 'A team event type cannot use a specific schedule'
    } else if (!(await repos.availability.byId(user.id, draft.scheduleId))) {
      errors['scheduleId'] = 'Pick one of your own schedules'
    }
  }

  return errors
}

/** Every host who takes part. Mirrors the public router's resolution. */
/** Hosts for an event type — the shared resolver, as users (core/domain/hosts.ts). */
/** pt9: a meeting whose hosts may no longer be booked (no active plan) is not moved; cancelling still works. */
const NOT_BOOKABLE_MOVE = 'This meeting cannot be moved right now because its host has no active Daybound plan. You can still cancel it.'

async function resolveHosts(repos: Repositories, eventType: EventType, owner: User, gate?: HostGate): Promise<User[]> {
  return hostUsers(await resolveEventTypeHosts(repos, eventType, owner, gate))
}
