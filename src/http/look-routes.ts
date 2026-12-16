/**
 * The look picker's routes: applying a ready-made look, the font and
 * welcome text, the owner's logo, the background video, and the live
 * preview. The colour and background-image routes that came first stay in
 * dashboard-routes.ts; these hang off the same two bases and the same
 * gates:
 *
 *   /dashboard/settings/look/…      the signed-in user's own look — no route
 *                                   names a user, so there is no one else's
 *                                   to reach
 *   /dashboard/teams/:id/look/…     a team's, for that team's admins and
 *                                   the instance admin (`managedTeam`);
 *                                   everyone else gets the same 404 as a
 *                                   wrong id
 *
 * Every POST checks the CSRF token, validates on the server, and stores
 * only values that passed (core/domain/booking-look.ts, media.ts).
 *
 * Uploads. A video is stored as uploaded, so it is accepted on its
 * signature bytes alone (`sniffVideo`): MP4 with H.264 video, or WebM. An
 * oversized upload is refused on Content-Length before the body is read
 * (the middleware in dashboard-routes.ts); one that declares no length is
 * read through a counter that stops at the cap; the parsed file is checked
 * again. The
 * object is content-addressed like the images; replacing or removing a
 * video deletes the old object once no user or team points at it. A logo
 * goes through the photo pipeline (PNG, JPEG or WebP only — an SVG can
 * carry script — decoded and re-encoded, so no metadata survives).
 */

import type { Context, MiddlewareHandler } from 'hono'
import type { EnginePorts, Repositories } from '../ports.js'
import type { App, Vars } from './dashboard-routes.js'
import type { EventType, Slot, Team, User } from '../core/domain/types.js'
import {
  lookOf,
  lookPresetFromForm,
  lookTextFromForm,
  parseHexColor,
  type BookingLook,
  type LookFields,
} from '../core/domain/booking-look.js'
import { lookFont, lookPreset } from '../core/domain/look-presets.js'
import {
  MAX_VIDEO_BYTES,
  VIDEO_CONTENT_TYPE,
  VIDEO_ERRORS,
  deriveVideoKey,
  fitKeyFor,
  isVideoKey,
  sniffVideo,
} from '../core/domain/media.js'
import { blobKeysFor } from '../core/domain/account.js'
import { localDateString, localTimeToInstant } from '../core/time/zone.js'
import { errorPage, eventHeader, monthGrid, shellFoot, shellHead, slotList, type BookingPageData } from './pages/booking.js'
import { MAX_UPLOAD_REQUEST_BYTES, MAX_VIDEO_REQUEST_BYTES } from './abuse-limits.js'
import { SAME_ORIGIN_FRAME_HEADERS } from './security-headers.js'

type Env = Record<string, unknown>
type Ctx = Context<{ Bindings: Env; Variables: Vars }>

export interface LookRouteDeps {
  ports: EnginePorts
  requireSession: MiddlewareHandler<{ Bindings: Env; Variables: Vars }>
  csrfOk(c: Ctx, form: FormData): Promise<boolean>
  csrfRejected(c: Ctx): Response | Promise<Response>
  notFound(c: Ctx): Response | Promise<Response>
  advanceBookmark(c: Ctx): Promise<void>
  /** The team in `:id` if the signed-in user manages it, else null. */
  managedTeam(c: Ctx): Promise<Team | null>
  /** The photo pipeline (dashboard-routes.ts `storeUploadedImage`); returns the thumbnail key. */
  storeUploadedImage(file: string | File | null): Promise<{ ok: true; key: string } | { ok: false; message: string }>
  /** Settings, opened at the look panel. */
  settingsPage(c: Ctx, user: User, extra: { notice?: string; errors?: Record<string, string> }, status?: number): Promise<Response>
  /** Teams, with this team's settings open at its look panel. */
  teamPage(c: Ctx, team: Team, extra: { notice?: string; errors?: Record<string, string> }, status?: number): Promise<Response>
}

/** Whose look a request is about, with the two things that differ between a host and a team. */
interface LookOwner {
  fields: LookFields
  /** Error keys and element ids carry this, so several panels can share a page. */
  suffix: string
  /** Prefix for a notice: a team's name, nothing for one's own. */
  label: string
  update(patch: LookFields): Promise<void>
  page(patch: LookFields, extra: { notice?: string; errors?: Record<string, string> }, status?: number): Promise<Response>
  /** For the preview: the person whose name heads a personal page, and the team on a team page. */
  host: User
  team: Team | null
}

const str = (form: FormData, name: string): string | null => {
  const v = form.get(name)
  return typeof v === 'string' ? v : null
}

export const VIDEO_TOO_LARGE_PAGE = 'That video is larger than 20 MB. Shorten it or export it smaller, then try again.'

/**
 * A request body read to the end, or null as soon as it passes `cap` bytes
 * — the rest is then never read. For an upload that did not declare its
 * size, where Content-Length cannot be checked first.
 */
export async function readCapped(body: ReadableStream<Uint8Array> | null, cap: number): Promise<ArrayBuffer | null> {
  if (!body) return new ArrayBuffer(0)
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > cap) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out.buffer
}

export const IMAGE_TOO_LARGE_PAGE = 'That file is larger than 5 MB. Choose a smaller image and try again.'

/**
 * For an upload route, before it calls `formData()`. A body that declared a
 * Content-Length was already checked against the cap by the dashboard
 * middleware (dashboard-routes.ts); one that declared none is read here
 * through `readCapped`, so nothing over `cap` is ever held in memory, and
 * the bytes read are handed to Hono's body cache for the form parser.
 * Returns the 413 page when the body is over the cap, otherwise null.
 * Called after the session check, so an anonymous request is never read.
 */
export async function capUndeclaredBody(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  c: Context<any>,
  cap: number,
  message: string,
  brandName: string,
): Promise<Response | null> {
  if (/^\d+$/.test(c.req.header('content-length') ?? '')) return null
  const body = await readCapped(c.req.raw.body, cap)
  if (body === null) {
    return c.html(shellHead({ title: 'Upload too large', brandName }) + errorPage('Upload too large', message) + shellFoot(), 413)
  }
  ;(c.req.bodyCache as { arrayBuffer?: Promise<ArrayBuffer> }).arrayBuffer = Promise.resolve(body)
  return null
}

/** The image uploads' cap: the 5 MB file plus the form around it (abuse-limits.ts). */
export function capUndeclaredImageBody(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  c: Context<any>,
  brandName: string,
): Promise<Response | null> {
  return capUndeclaredBody(c, MAX_UPLOAD_REQUEST_BYTES, IMAGE_TOO_LARGE_PAGE, brandName)
}

export function mountLookRoutes(app: App, deps: LookRouteDeps): void {
  const { ports, requireSession, csrfOk, csrfRejected, notFound, advanceBookmark } = deps
  const brandName = ports.config.brandName

  async function userOwner(c: Ctx): Promise<LookOwner> {
    const user = c.get('user')
    return {
      fields: user,
      suffix: '',
      label: '',
      host: user,
      team: null,
      update: async (patch) => {
        await c.get('repos').users.update(user.id, patch)
      },
      page: (patch, extra, status) => deps.settingsPage(c, { ...user, ...patch }, extra, status),
    }
  }

  async function teamOwner(c: Ctx): Promise<LookOwner | null> {
    const team = await deps.managedTeam(c)
    if (!team) return null
    return {
      fields: team,
      suffix: `-${team.id}`,
      label: `${team.name}: `,
      host: c.get('user'),
      team,
      update: async (patch) => {
        await c.get('repos').teams.update(team.id, patch)
      },
      page: (_patch, extra, status) => deps.teamPage(c, team, extra, status),
    }
  }

  /** Delete a background video's object once nothing points at it. Best effort: a failure leaves an orphan, never a broken page. */
  async function dropVideoIfUnused(repos: Repositories, key: string | null | undefined): Promise<void> {
    if (!isVideoKey(key)) return
    try {
      if (!(await repos.account.videoInUse(key))) await ports.blobStorage.delete(key)
    } catch (err) {
      console.error(`[punctual] look: removing video ${key} failed`, err)
    }
  }

  /** The same for a logo's image objects — one upload can also be a photo, a logo or a background somewhere else. */
  async function dropImageIfUnused(repos: Repositories, key: string | null | undefined): Promise<void> {
    if (!key) return
    try {
      if (await repos.account.imageInUse(key)) return
      for (const k of blobKeysFor(key)) await ports.blobStorage.delete(k)
    } catch (err) {
      console.error(`[punctual] look: removing image ${key} failed`, err)
    }
  }

  const owners: Array<{ base: string; resolve(c: Ctx): Promise<LookOwner | null> }> = [
    { base: '/dashboard/settings/look', resolve: userOwner },
    { base: '/dashboard/teams/:id/look', resolve: teamOwner },
  ]

  for (const { base, resolve } of owners) {
    // ---- a ready-made look: one click applies it; an empty id removes it ----
    app.post(`${base}/preset`, requireSession, async (c) => {
      const form = await c.req.formData()
      if (!(await csrfOk(c, form))) return csrfRejected(c)
      const owner = await resolve(c)
      if (!owner) return notFound(c)
      const result = lookPresetFromForm(str(form, 'preset'))
      if (!result.ok) return owner.page({}, { errors: { [`look-preset${owner.suffix}`]: result.error } }, 400)
      await owner.update(result.patch)
      await advanceBookmark(c)
      const preset = lookPreset(result.patch.bookingPreset)
      return owner.page(result.patch, {
        notice: `${owner.label}${preset ? `${preset.name} look applied.` : 'Ready-made look removed.'}`,
      })
    })

    // ---- font and welcome text ----
    app.post(`${base}/text`, requireSession, async (c) => {
      const form = await c.req.formData()
      if (!(await csrfOk(c, form))) return csrfRejected(c)
      const owner = await resolve(c)
      if (!owner) return notFound(c)
      const result = lookTextFromForm({ font: str(form, 'font'), headline: str(form, 'headline'), note: str(form, 'note') })
      if (!result.ok) {
        const errors: Record<string, string> = {}
        for (const [field, message] of Object.entries(result.errors)) if (message) errors[`look-${field}${owner.suffix}`] = message
        return owner.page({}, { errors }, 400)
      }
      await owner.update(result.patch)
      await advanceBookmark(c)
      return owner.page(result.patch, { notice: `${owner.label}Font and welcome text saved.` })
    })

    // ---- logo ----
    app.post(`${base}/logo`, requireSession, async (c) => {
      const tooBig = await capUndeclaredImageBody(c, brandName)
      if (tooBig) return tooBig
      const form = await c.req.formData()
      if (!(await csrfOk(c, form))) return csrfRejected(c)
      const owner = await resolve(c)
      if (!owner) return notFound(c)
      const fail = (message: string) => owner.page({}, { errors: { [`look-logo${owner.suffix}`]: message } }, 400)
      const stored = await deps.storeUploadedImage(form.get('logo'))
      if (!stored.ok) return fail(stored.message)
      // The page shows the uncropped rendering; without it there is nothing to show.
      if ((await ports.blobStorage.size(fitKeyFor(stored.key))) === null) return fail('Could not process that image. Try a different file.')
      const previous = owner.fields.bookingLogoKey
      await owner.update({ bookingLogoKey: stored.key })
      await advanceBookmark(c)
      if (previous && previous !== stored.key) await dropImageIfUnused(c.get('repos'), previous)
      return owner.page({ bookingLogoKey: stored.key }, { notice: `${owner.label}Logo updated.` })
    })

    app.post(`${base}/logo/delete`, requireSession, async (c) => {
      const form = await c.req.formData()
      if (!(await csrfOk(c, form))) return csrfRejected(c)
      const owner = await resolve(c)
      if (!owner) return notFound(c)
      const previous = owner.fields.bookingLogoKey
      await owner.update({ bookingLogoKey: null })
      await advanceBookmark(c)
      await dropImageIfUnused(c.get('repos'), previous)
      return owner.page({ bookingLogoKey: null }, { notice: `${owner.label}Logo removed.` })
    })

    // ---- background video ----
    app.post(`${base}/video`, requireSession, async (c) => {
      // Content-Length over the cap was refused before this ran
      // (dashboard-routes.ts). A body that declares no length is read
      // through a counter that stops at the cap, then handed to the form
      // parser — so nothing larger is ever held in memory either way.
      const tooBig = await capUndeclaredBody(c, MAX_VIDEO_REQUEST_BYTES, VIDEO_TOO_LARGE_PAGE, brandName)
      if (tooBig) return tooBig
      const form = await c.req.formData()
      if (!(await csrfOk(c, form))) return csrfRejected(c)
      const owner = await resolve(c)
      if (!owner) return notFound(c)
      const fail = (message: string, status = 400) => owner.page({}, { errors: { [`look-video${owner.suffix}`]: message } }, status)

      const file = form.get('video')
      if (!(file instanceof File) || file.size === 0) return fail(VIDEO_ERRORS.missing)
      if (file.size > MAX_VIDEO_BYTES) return fail(VIDEO_ERRORS.tooLarge, 413)
      const bytes = new Uint8Array(await file.arrayBuffer())
      // What the bytes are, not what the upload says it is: `file.type` is never read.
      const sniffed = sniffVideo(bytes)
      if (!sniffed.ok) return fail(sniffed.reason === 'codec' ? VIDEO_ERRORS.codec : VIDEO_ERRORS.notVideo)

      const key = await deriveVideoKey(bytes, sniffed.container)
      const type = VIDEO_CONTENT_TYPE[sniffed.container]
      if ((await ports.blobStorage.size(key)) === null) await ports.blobStorage.put(key, bytes, type)
      const previous = owner.fields.bookingVideoKey
      await owner.update({ bookingVideoKey: key })
      await advanceBookmark(c)
      // Someone else removing the same file could have deleted the object
      // between the check above and the row update; put it back if so.
      if ((await ports.blobStorage.size(key)) === null) await ports.blobStorage.put(key, bytes, type)
      if (previous !== key) await dropVideoIfUnused(c.get('repos'), previous)
      return owner.page({ bookingVideoKey: key }, { notice: `${owner.label}Background video updated.` })
    })

    app.post(`${base}/video/delete`, requireSession, async (c) => {
      const form = await c.req.formData()
      if (!(await csrfOk(c, form))) return csrfRejected(c)
      const owner = await resolve(c)
      if (!owner) return notFound(c)
      const previous = owner.fields.bookingVideoKey
      await owner.update({ bookingVideoKey: null })
      await advanceBookmark(c)
      await dropVideoIfUnused(c.get('repos'), previous)
      return owner.page({ bookingVideoKey: null }, { notice: `${owner.label}Background video removed.` })
    })

    // ---- live preview: the real booking page, with sample times ----
    app.get(`${base}/preview`, requireSession, async (c) => {
      const owner = await resolve(c)
      if (!owner) return notFound(c)
      const repos = c.get('repos')
      const own = owner.team ? await repos.eventTypes.listForTeam(owner.team.id) : await repos.eventTypes.listForUser(owner.host.id)
      const look = previewLook(owner.fields, new URL(c.req.url).searchParams)
      return c.html(lookPreviewPage({ look, host: owner.host, team: owner.team, eventType: own.find((e) => e.active) ?? null, brandName, baseUrl: ports.config.baseUrl, now: ports.clock.now() }), 200, {
        ...SAME_ORIGIN_FRAME_HEADERS,
        'cache-control': 'no-store',
      })
    })
  }
}

/**
 * The stored look with any not-yet-saved choices from the picker laid over
 * it, so the preview follows a colour or a headline as it is edited. Each
 * override goes through the same validation as its form; one that fails is
 * ignored. Nothing here is stored.
 */
export function previewLook(fields: LookFields, query: URLSearchParams): BookingLook | null {
  const draft: LookFields = { ...fields }
  if (query.has('preset')) draft.bookingPreset = lookPreset(query.get('preset'))?.id ?? null
  if (query.has('accent')) draft.bookingAccent = parseHexColor(query.get('accent')) ?? draft.bookingAccent ?? null
  if (query.has('background')) draft.bookingBackground = parseHexColor(query.get('background')) ?? draft.bookingBackground ?? null
  if (query.has('font')) draft.bookingFont = lookFont(query.get('font'))?.id ?? null
  if (query.has('headline')) draft.bookingHeadline = query.get('headline')
  if (query.has('note')) draft.bookingNote = query.get('note')
  return lookOf(draft)
}

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * The booking page as a guest would get it — the same `shellHead`,
 * header, calendar and time list — over made-up times, so an owner with no
 * meeting type yet still sees their look. Inert: nothing in it can be
 * clicked or tabbed to, since its links would leave the preview.
 */
export function lookPreviewPage(d: {
  look: BookingLook | null
  host: User
  team: Team | null
  eventType: EventType | null
  brandName: string
  baseUrl: string
  now: number
}): string {
  const tz = d.host.tz
  const eventType: EventType = d.eventType ?? {
    id: 'preview',
    ownerUserId: d.team ? null : d.host.id,
    ownerTeamId: d.team ? d.team.id : null,
    schedulingType: d.team ? 'round_robin' : 'personal',
    slug: 'preview',
    title: 'Intro call',
    description: 'A sample meeting, to show your look. Your own meeting types wear the same design.',
    durationMinutes: 30,
    slotIntervalMinutes: null,
    bufferBeforeMinutes: 0,
    bufferAfterMinutes: 0,
    minNoticeMinutes: 0,
    maxHorizonDays: 60,
    maxPerDay: null,
    locationType: 'google_meet',
    locationValue: null,
    questions: [],
    active: true,
    createdAt: d.now,
    scheduleId: null,
  }
  // Tomorrow, so the chosen day is never in the past; weekdays ahead have times.
  const selectedDate = localDateString(d.now + DAY_MS, tz)
  const month = selectedDate.slice(0, 7)
  const daysWithSlots = new Map<string, boolean>()
  for (let i = 1; i <= 45; i++) {
    const date = localDateString(d.now + i * DAY_MS, tz)
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay()
    if (date === selectedDate || (weekday !== 0 && weekday !== 6)) daysWithSlots.set(date, true)
  }
  const slots: Slot[] = [540, 570, 600, 660, 690, 780, 840, 870, 930].map((minute) => {
    const start = localTimeToInstant(selectedDate, minute, tz)
    return { start, end: start + eventType.durationMinutes * 60_000, eligibleHostIds: [d.host.id] }
  })
  const data: BookingPageData = {
    host: d.host,
    team: d.team,
    brandName: d.brandName,
    ownerSlug: d.team ? d.team.slug : d.host.slug,
    eventType,
    month,
    daysWithSlots,
    selectedDate,
    slots,
    guestTimezone: tz,
    baseUrl: d.baseUrl,
  }
  return (
    shellHead({ title: 'Preview', brandName: d.brandName, look: d.look, welcome: true }) +
    eventHeader(data) +
    `<div class="pu-grid">${monthGrid(data)}${slotList(data)}</div>` +
    '<style>.pu-wrap,.pu-foot{pointer-events:none}</style>' +
    '<script>document.addEventListener("DOMContentLoaded",function(){var w=document.querySelector(".pu-wrap"),f=document.querySelector(".pu-foot");if(w)w.inert=true;if(f)f.inert=true})</script>' +
    shellFoot(true, false, d.team ? null : d.host.company)
  )
}
