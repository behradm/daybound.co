/**
 * Onboarding (`/dashboard/welcome`): an account that has not finished or
 * skipped it lands here after signing in (dashboard-routes.ts
 * `startSession`) and leaves with a profile and a booking page in its own
 * brand. Anyone signed in can open it again.
 *
 *   GET  /dashboard/welcome                 the page
 *   POST /dashboard/welcome                 save it all, then the success page — or, with
 *                                           `connect`, save and connect a calendar, then back
 *   GET  /dashboard/welcome/done            the booking link and the code for the website
 *   POST /dashboard/welcome/skip            save nothing, then the dashboard
 *   POST /dashboard/welcome/image           store a photo or a logo, JSON {key, url}
 *   POST /dashboard/welcome/brand           read the brand from a website, JSON
 *   GET  /dashboard/welcome/preview         the booking page wearing the draft
 *   GET  /dashboard/welcome/site            the booking page on a sketch of the host's website
 *   GET  /dashboard/welcome/backdrops.css   the background choices in one colour
 *   GET  /dashboard/personalise             the same preview and editors, any time after
 *   POST /dashboard/personalise             save them, then back with a note
 *
 * Finishing or skipping marks the account onboarded, so later sign-ins go
 * to the dashboard; connecting a calendar on the way saves without that, so
 * the next sign-in still comes back here. Images are only stored by the JSON routes; the final
 * save is what points the account at them, after checking each key names a
 * stored image. The profile rules are the Settings form's, and the look
 * rules are shared with the preview (core/domain/onboarding.ts), so the
 * preview shows exactly what a save would keep.
 */

import type { Context, MiddlewareHandler } from 'hono'
import type { EnginePorts } from '../ports.js'
import type { App, Vars } from './dashboard-routes.js'
import type { User } from '../core/domain/types.js'
import { tintArt } from '../core/domain/art-tint.js'
import { lookForRequest, lookLogoUrl, lookOf, lookScheme, parseHexColor } from '../core/domain/booking-look.js'
import { withScheme } from '../core/domain/brand-import.js'
import { isHttpUrl } from '../core/domain/home.js'
import { validateSlug } from '../core/domain/slugs.js'
import { LOOK_KEYFRAMES, LOOK_PRESET_IDS, lookArtCss, lookFont, lookPreset } from '../core/domain/look-presets.js'
import { THUMB_KEY_PATTERN, fitKeyFor } from '../core/domain/media.js'
import {
  LOGO_KEY_ERROR,
  WELCOME_BACKDROPS,
  WELCOME_MEETING,
  brandLook,
  draftMeeting,
  firstMeeting,
  meetingSlug,
  newMeeting,
  personaliseLookChanges,
  plainCanvas,
  welcomeLookChanges,
  welcomeMeeting,
  welcomePlacement,
  type WelcomeLookInput,
} from '../core/domain/onboarding.js'
import type { CalendarProviderName } from '../ports.js'
import { DEFAULT_SNIPPET_OPTIONS, embedSnippet } from './embed-snippets.js'
import { PROFILE_DESCRIPTION_MAX, profileCardChanges } from '../core/domain/profile-card.js'
import { BRAND_IMPORT_USER_LIMIT } from './abuse-limits.js'
import { fetchBrand } from './brand-fetch.js'
import { capUndeclaredImageBody, lookPreviewPage } from './look-routes.js'
import { personalisePage, welcomeDonePage, welcomePage, welcomeSitePage, type PersonalisePageData, type WelcomePageData } from './pages/onboarding.js'
import { SAME_ORIGIN_FRAME_HEADERS } from './security-headers.js'

type Env = Record<string, unknown>
type Ctx = Context<{ Bindings: Env; Variables: Vars }>

export interface OnboardingRouteDeps {
  ports: EnginePorts
  requireSession: MiddlewareHandler<{ Bindings: Env; Variables: Vars }>
  csrfOk(c: Ctx, form: FormData): Promise<boolean>
  csrfRejected(c: Ctx): Response | Promise<Response>
  advanceBookmark(c: Ctx): Promise<void>
  /** The photo pipeline (dashboard-routes.ts `storeUploadedImage`); returns the thumbnail key. */
  storeUploadedImage(file: string | File | null): Promise<{ ok: true; key: string } | { ok: false; message: string }>
  /** The Settings profile form's rules (dashboard-routes.ts). */
  validateProfileFields(input: { name: string; jobTitle: string; company: string; companyUrl: string }): Record<string, string>
  /** Meeting addresses the router needs for itself (dashboard-routes.ts). */
  reservedEventSlugs: ReadonlySet<string>
}

const TEXT_FIELDS = [
  'name', 'job_title', 'company', 'company_url', 'profile_description', 'profile_card', 'avatar_shape', 'slug',
  'accent', 'tint', 'scheme', 'preset', 'font', 'corners', 'avatar_key', 'logo_key', 'how',
  'meeting_title', 'meeting_description',
] as const

/** The draft values the preview and the website sketch take, as the page sends them. */
const DRAFT_KEYS = ['name', 'job_title', 'company', 'about', 'meeting_title', 'meeting_description', 'accent', 'tint', 'scheme', 'preset', 'font', 'corners', 'logo', 'avatar'] as const

function field(form: FormData | URLSearchParams, name: string): string | null {
  const value = form.get(name)
  return typeof value === 'string' ? value : null
}

function lookInput(form: FormData | URLSearchParams, logoKey: string | null): WelcomeLookInput {
  return {
    accent: field(form, 'accent'),
    tint: field(form, 'tint'),
    scheme: field(form, 'scheme'),
    preset: field(form, 'preset'),
    font: field(form, 'font'),
    corners: field(form, 'corners'),
    logoKey,
  }
}

/** The profile fields as the preview shows them: trimmed, capped, and the saved name when the field is empty. */
function draftHost(user: User, query: URLSearchParams, personal: boolean): User {
  const text = (name: string, saved: string | null, max = 120) => {
    const value = query.get(name)
    if (value === null) return saved
    const trimmed = value.trim().slice(0, max)
    return trimmed === '' ? null : trimmed
  }
  const avatar = query.get('avatar')
  const companyUrl = personal && query.has('company_url') ? withScheme(query.get('company_url') ?? '') : user.companyUrl
  const card = profileCardChanges({
    profileCard: personal ? query.get('profile_card') ?? undefined : undefined,
    avatarShape: personal ? query.get('avatar_shape') ?? undefined : undefined,
  })
  return {
    ...user,
    ...card.patch,
    name: text('name', user.name) ?? user.name,
    jobTitle: text('job_title', user.jobTitle),
    company: text('company', user.company),
    companyUrl: companyUrl && companyUrl.length <= 200 && isHttpUrl(companyUrl) ? companyUrl : null,
    profileDescription: text('about', user.profileDescription ?? null, PROFILE_DESCRIPTION_MAX),
    avatarKey: personal && avatar === '' ? null : avatar !== null && THUMB_KEY_PATTERN.test(avatar) ? avatar : user.avatarKey,
  }
}

export function mountOnboardingRoutes(app: App, deps: OnboardingRouteDeps): void {
  const { ports, requireSession, csrfOk, csrfRejected, advanceBookmark } = deps
  const brandName = ports.config.brandName

  const bookingLink = (user: User) => `${ports.config.baseUrl.replace(/\/$/, '')}/${encodeURIComponent(user.slug)}`

  async function page(c: Ctx, extra: Pick<WelcomePageData, 'values' | 'errors'> = {}, status: 200 | 400 = 200): Promise<Response> {
    const user = c.get('user')
    const repos = c.get('repos')
    const connected = [...new Set((await repos.connections.listForUser(user.id)).map((conn) => conn.provider))]
    const shown = firstMeeting(await repos.eventTypes.listForUser(user.id))
    return c.html(
      welcomePage({
        brandName,
        user,
        csrf: c.get('csrf'),
        link: bookingLink(user),
        meeting: shown ? { title: shown.title, description: shown.description ?? '' } : WELCOME_MEETING,
        calendars: { available: ports.calendars.available(), connected },
        ...extra,
      }),
      status,
    )
  }

  /** A stored image (and for a logo, its uncropped rendering) — a key the account may point at. */
  async function stored(key: string, logo: boolean): Promise<boolean> {
    if (!THUMB_KEY_PATTERN.test(key)) return false
    return (await ports.blobStorage.size(logo ? fitKeyFor(key) : key)) !== null
  }

  async function storeImage(file: string | File | null, logo: boolean): Promise<{ ok: true; key: string } | { ok: false; message: string }> {
    const result = await deps.storeUploadedImage(file)
    if (result.ok && logo && !(await stored(result.key, true))) return { ok: false, message: 'Could not process that image. Try a different file.' }
    return result
  }

  function draftLook(c: Ctx, query: URLSearchParams, personal: boolean) {
    const user = c.get('user')
    const parseLook = personal ? personaliseLookChanges : welcomeLookChanges
    const { patch, errors } = parseLook(lookInput(query, query.get('logo')), user)
    return { look: lookForRequest(lookOf({ ...user, ...patch }), c.req.raw.headers), host: draftHost(user, query, personal), errors }
  }

  /**
   * The meeting the preview shows, as named and described; in onboarding, for
   * a host with none a new one, so the booking link works from the start.
   */
  async function saveMeeting(c: Ctx, user: User, meeting: { title: string; description: string }, create: boolean): Promise<void> {
    const repos = c.get('repos')
    const own = await repos.eventTypes.listForUser(user.id)
    const shown = firstMeeting(own)
    if (shown) {
      if (shown.title !== meeting.title || (shown.description ?? '') !== meeting.description) await repos.eventTypes.update(shown.id, meeting)
      return
    }
    if (!create) return
    await repos.eventTypes.create(
      newMeeting({
        id: `evt_${ports.crypto.randomToken(12)}`,
        ownerUserId: user.id,
        ownerTeamId: null,
        schedulingType: 'personal',
        slug: meetingSlug(meeting.title, deps.reservedEventSlugs),
        ...meeting,
      }),
    )
  }

  /**
   * The profile, photo, brand and meeting as onboarding and Personalise send
   * them, checked by the Settings form's rules. `patch` is what a save keeps.
   */
  async function readDraft(form: FormData, user: User, page: 'welcome' | 'personalise') {
    const personal = page === 'personalise'
    const parseLook = personal ? personaliseLookChanges : welcomeLookChanges
    const name = (field(form, 'name') ?? (personal ? user.name : '')).trim()
    const jobTitle = (field(form, 'job_title') ?? '').trim()
    const company = (field(form, 'company') ?? '').trim()
    const companyUrl = withScheme(field(form, 'company_url') ?? '')
    const errors = deps.validateProfileFields({ name, jobTitle, company, companyUrl })
    const card = profileCardChanges({
      profileDescription: form.get('profile_description') ?? undefined,
      profileCard: personal ? form.get('profile_card') ?? undefined : undefined,
      avatarShape: personal ? form.get('avatar_shape') ?? undefined : undefined,
    })
    Object.assign(errors, card.errors)

    // A file chosen without scripts wins over the key a script stored.
    const submittedAvatar = field(form, 'avatar_key')
    let avatarKey = submittedAvatar?.trim() || null
    const avatarFile = form.get('avatar')
    if (avatarFile instanceof File && avatarFile.size > 0) {
      const result = await storeImage(avatarFile, false)
      if (result.ok) avatarKey = result.key
      else errors['avatar'] = result.message
    } else if (avatarKey && !(await stored(avatarKey, false))) {
      errors['avatar'] = 'Upload the photo again.'
    }
    const logoKey = field(form, 'logo_key')
    if (logoKey && logoKey.trim() !== '' && !(await stored(logoKey.trim(), true))) errors['logo'] = LOGO_KEY_ERROR
    const look = parseLook(lookInput(form, logoKey), user)
    Object.assign(errors, look.errors)
    const meeting = welcomeMeeting({ title: field(form, 'meeting_title'), description: field(form, 'meeting_description') })
    Object.assign(errors, meeting.errors)

    const values: NonNullable<WelcomePageData['values']> = {}
    for (const key of TEXT_FIELDS) {
      const value = field(form, key)
      if (value !== null) values[key] = value
    }
    if (avatarKey) values.avatar_key = avatarKey
    // Personalise may submit just part of the profile. Empty fields clear
    // values, omitted fields leave them alone. A blank onboarding photo has
    // always meant no change. Neither route deletes the shared image itself.
    const patch: Partial<User> = {
      ...(!personal || form.has('name') ? { name } : {}),
      ...(!personal || form.has('job_title') ? { jobTitle: jobTitle || null } : {}),
      ...(!personal || form.has('company') ? { company: company || null } : {}),
      ...(!personal || form.has('company_url') ? { companyUrl: companyUrl || null } : {}),
      ...card.patch,
      ...(avatarKey || (personal && submittedAvatar === '') ? { avatarKey } : {}),
      ...look.patch,
    }
    return { errors, values, patch, meeting: meeting.meeting }
  }

  async function personalise(c: Ctx, extra: Pick<PersonalisePageData, 'values' | 'errors' | 'saved'> = {}, status: 200 | 400 = 200): Promise<Response> {
    const user = c.get('user')
    const shown = firstMeeting(await c.get('repos').eventTypes.listForUser(user.id))
    return c.html(
      personalisePage({
        brandName,
        user,
        csrf: c.get('csrf'),
        link: bookingLink(user),
        meeting: shown ? { title: shown.title, description: shown.description ?? '', durationMinutes: shown.durationMinutes, hasLogo: !!shown.logoKey } : null,
        ...extra,
      }),
      status,
    )
  }

  app.get('/dashboard/personalise', requireSession, (c) => personalise(c, { saved: c.req.query('saved') === '1' }))

  app.post('/dashboard/personalise', requireSession, async (c) => {
    const tooBig = await capUndeclaredImageBody(c, brandName)
    if (tooBig) return tooBig
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const user = c.get('user')
    const repos = c.get('repos')
    const draft = await readDraft(form, user, 'personalise')
    const slug = field(form, 'slug')?.trim()
    const original = field(form, 'original_slug')
    const taken = 'That slug is already taken'
    if (form.has('slug') && slug === undefined) {
      draft.errors['slug'] = 'Enter a booking link name'
    } else if (slug !== undefined && slug !== user.slug) {
      // Only a deliberate change can move existing booking links. Older
      // clients omit the slug. An old open tab must not undo a later rename.
      const validation = validateSlug(slug)
      if (form.has('original_slug') && original !== user.slug) {
        draft.values.slug = user.slug
        draft.errors['slug'] = 'Your booking link changed in another tab. Check the current link and save again.'
      } else if (slug !== slug.toLowerCase()) {
        draft.errors['slug'] = 'Lowercase letters, numbers and hyphens only'
      } else if (!validation.ok) {
        draft.errors['slug'] = validation.message ?? 'Not a valid slug'
      } else {
        const [owner, team] = await Promise.all([repos.users.bySlug(slug), repos.teams.bySlug(slug)])
        if ((owner && owner.id !== user.id) || team) draft.errors['slug'] = taken
        else draft.patch.slug = slug
      }
    }
    if (Object.keys(draft.errors).length > 0) return personalise(c, { values: draft.values, errors: draft.errors }, 400)
    // The full profile and the shared user/team slug claim commit in one
    // batch. A concurrent claimant must also stop the subsequent meeting edit.
    if (!(await repos.users.update(user.id, draft.patch))) {
      return personalise(c, { values: draft.values, errors: { slug: taken } }, 400)
    }
    if (draft.meeting) await saveMeeting(c, user, draft.meeting, false)
    await advanceBookmark(c)
    const then = form.get('then')
    if (then === 'meeting') return c.redirect('/dashboard/event-types/new', 303)
    if (then === 'uploads') return c.redirect('/dashboard/settings#background-media', 303)
    if (then === 'dashboard') return c.redirect('/dashboard', 303)
    return c.redirect('/dashboard/personalise?saved=1', 303)
  })

  app.get('/dashboard/welcome', requireSession, (c) => page(c))

  app.get('/dashboard/welcome/done', requireSession, (c) => {
    const user = c.get('user')
    const how = welcomePlacement(c.req.query('how'))
    const accent = parseHexColor(user.bookingAccent)
    return c.html(
      welcomeDonePage({
        brandName,
        user,
        how,
        link: bookingLink(user),
        code: how === 'link' ? null : embedSnippet(ports.config.baseUrl, `/${encodeURIComponent(user.slug)}`, { ...DEFAULT_SNIPPET_OPTIONS, style: how, color: accent }),
      }),
    )
  })

  app.post('/dashboard/welcome', requireSession, async (c) => {
    const tooBig = await capUndeclaredImageBody(c, brandName)
    if (tooBig) return tooBig
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const user = c.get('user')

    const draft = await readDraft(form, user, 'welcome')
    const { errors } = draft
    const connect = field(form, 'connect')
    const calendar = (['google', 'microsoft'] as const).find((p): p is CalendarProviderName => p === connect) ?? null

    if (Object.keys(errors).length > 0) return page(c, { values: draft.values, errors }, 400)

    await c.get('repos').users.update(user.id, {
      ...draft.patch,
      ...(calendar ? {} : { onboardedAt: user.onboardedAt ?? ports.clock.now() }),
    })
    if (draft.meeting) await saveMeeting(c, user, draft.meeting, true)
    await advanceBookmark(c)
    if (calendar) return c.redirect(`/auth/${calendar}/start?purpose=calendar&then=welcome`, 303)
    return c.redirect(`/dashboard/welcome/done?how=${welcomePlacement(field(form, 'how'))}`, 303)
  })

  app.post('/dashboard/welcome/skip', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const user = c.get('user')
    if (user.onboardedAt == null) {
      await c.get('repos').users.update(user.id, { onboardedAt: ports.clock.now() })
      await advanceBookmark(c)
    }
    return c.redirect('/dashboard', 303)
  })

  /** A photo or a logo, stored as it is chosen so the preview can show it. Pointing the account at it waits for the save. */
  app.post('/dashboard/welcome/image', requireSession, async (c) => {
    const tooBig = await capUndeclaredImageBody(c, brandName)
    if (tooBig) return tooBig
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const logo = field(form, 'kind') === 'logo'
    const result = await storeImage(form.get('file'), logo)
    if (!result.ok) return c.json({ ok: false, message: result.message }, 400)
    return c.json({ ok: true, key: result.key, url: logo ? lookLogoUrl(result.key) : `/avatars/${encodeURIComponent(result.key)}` })
  })

  app.post('/dashboard/welcome/brand', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const gate = await ports.rateLimiter.check('onboarding:brand:user', c.get('user').id, BRAND_IMPORT_USER_LIMIT.limit, BRAND_IMPORT_USER_LIMIT.windowSeconds)
    if (!gate.allowed) return c.json({ ok: false, message: 'That’s a lot of websites in one go. Try again in an hour, or set your brand later in Settings.' }, 429)
    const brand = await fetchBrand(field(form, 'url') ?? '', async (file) => {
      const result = await storeImage(file, true)
      return result.ok ? result.key : null
    })
    if (!brand) return c.json({ ok: false, message: 'We couldn’t read that website. Check the link, or continue without it.' })
    return c.json({
      ok: true,
      site: brand.site,
      name: brand.name,
      headline: brand.headline,
      siteBackground: brand.siteBackground,
      ...brandLook(brand),
      fontName: lookFont(brand.font)?.name ?? null,
      logoKey: brand.logoKey,
      logoUrl: lookLogoUrl(brand.logoKey),
    })
  })

  app.get('/dashboard/welcome/preview', requireSession, async (c) => {
    const user = c.get('user')
    const query = new URL(c.req.url).searchParams
    const personal = query.get('personalise') === '1'
    const { look, host } = draftLook(c, query, personal)
    const own = await c.get('repos').eventTypes.listForUser(user.id)
    const shown = firstMeeting(own)
    return c.html(
      lookPreviewPage({
        look,
        host,
        team: null,
        // Personalise edits the host's card. A meeting's custom logo still
        // replaces it in onboarding and on that actual meeting's public page.
        eventType: shown && personal ? { ...shown, logoKey: null } : shown ?? null,
        brandName,
        baseUrl: ports.config.baseUrl,
        now: ports.clock.now(),
        transparent: query.get('view') === 'desktop' && plainCanvas(look),
        meeting: draftMeeting({ title: query.get('meeting_title'), description: query.get('meeting_description') }) ?? (shown ? undefined : WELCOME_MEETING),
      }),
      200,
      { ...SAME_ORIGIN_FRAME_HEADERS, 'cache-control': 'no-store' },
    )
  })

  app.get('/dashboard/welcome/site', requireSession, (c) => {
    const query = new URL(c.req.url).searchParams
    const { look, host, errors } = draftLook(c, query, false)
    const draft = new URLSearchParams()
    for (const key of DRAFT_KEYS) {
      if (key === 'preset' && errors['preset']) continue
      const value = query.get(key)
      if (value !== null) draft.set(key, value)
    }
    draft.set('view', 'popup')
    const scheme = lookScheme(query.get('scheme'))
    return c.html(
      welcomeSitePage({
        how: welcomePlacement(query.get('how')),
        name: host.company ?? host.name,
        headline: (query.get('headline') ?? '').trim().slice(0, 90),
        look,
        page: parseHexColor(query.get('page')) ?? (scheme === 'dark' ? '#0b0c0e' : '#ffffff'),
        preview: `/dashboard/welcome/preview?${draft}`,
      }),
      200,
      { ...SAME_ORIGIN_FRAME_HEADERS, 'cache-control': 'no-store' },
    )
  })

  /** Each background choice drawn in one colour, for the swatches in the preview's background editor. */
  app.get('/dashboard/welcome/backdrops.css', requireSession, (c) => {
    const tint = parseHexColor(c.req.query('tint'))
    const rules = [LOOK_KEYFRAMES, '.ob-bd{position:relative;overflow:hidden;container-type:size;--k:.25px}.ob-bd i{position:absolute;display:block}']
    for (const id of c.req.query('personalise') === '1' ? LOOK_PRESET_IDS : WELCOME_BACKDROPS) {
      const preset = lookPreset(id)
      if (preset) rules.push(lookArtCss(tint ? { ...preset, art: tintArt(preset.art, tint) } : preset, `.ob-bd-${id}`))
    }
    return c.body(rules.join('\n'), 200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'private, max-age=3600' })
  })
}
