/**
 * Onboarding's rules: the look a host's website gives their booking page,
 * the look choices as one patch, the first meeting (and the settings every
 * new meeting starts with), and where the booking page can go on their
 * website.
 *
 * The look patch has the same rules for the live preview and the final
 * save, so the preview never shows something the save would refuse or
 * change. Each value follows the look editor's: colours through
 * `lookColorsFromForm` (the picker's untouched default is not an override),
 * a ready-made look, font, corners and style only from their fixed lists, a
 * logo only as a stored thumbnail key. A field left out of the input is left
 * alone; an empty one clears, except the accent, which an empty field leaves
 * alone as in the look editor.
 *
 * Pure: no Workers imports, so it runs in `test/core`.
 */

import {
  LOOK_COLOR_ERROR,
  LOOK_PRESET_ERROR,
  lookChoiceFromForm,
  lookColorsFromForm,
  parseHexColor,
  type BookingLook,
  type LookFields,
  type LookScheme,
} from './booking-look.js'
import type { Brand } from './brand-import.js'
import { slugify } from './booking-service.js'
import { lookMedia } from './look-media.js'
import { lookPreset } from './look-presets.js'
import { THUMB_KEY_PATTERN, VIDEO_KEY_PATTERN } from './media.js'
import type { EventType } from './types.js'

type WelcomeLookPatch = Pick<
  LookFields,
  'bookingAccent' | 'bookingBackground' | 'bookingScheme' | 'bookingPreset' | 'bookingTint' | 'bookingFont' | 'bookingCorners' | 'bookingLogoKey' | 'bookingMedia'
>

export interface WelcomeLookInput {
  accent?: string | null
  scheme?: string | null
  /** Artwork or library ID, "" to clear, or "upload" in Personalise. */
  preset?: string | null
  /** The colour the ready-made look's artwork is redrawn in; "" keeps its own colours. */
  tint?: string | null
  font?: string | null
  corners?: string | null
  /** A stored thumbnail key; "" removes the logo. */
  logoKey?: string | null
}

export const LOGO_KEY_ERROR = 'Upload the logo again.'

/** What a host who leaves the description as it is tells guests. */
export const WELCOME_DESCRIPTION = 'Pick a time that works for you, and you’ll get a confirmation by email.'

/** The ready-made looks onboarding offers as backgrounds, light ones first. Each takes the brand's colour. */
export const WELCOME_BACKDROPS = ['sweep', 'dune', 'fold', 'ribbon', 'sunrise', 'bloom', 'aurora', 'midnight', 'eclipse', 'canyon'] as const

/** A small selection at signup. Personalise has the complete library. */
export const WELCOME_MEDIA = ['photo-01', 'photo-07', 'video-02', 'video-04'] as const

/** The tint for a brand whose site shows no colour with a hue: its artwork in greys. */
export const NEUTRAL_TINT = '#8a8a8a'

/** The look a website gives a booking page: its background drawn in the brand's colour, light or dark as the site is. */
export function brandLook(brand: Pick<Brand, 'accent' | 'scheme' | 'font' | 'corners'>): {
  accent: string | null
  tint: string
  preset: string
  scheme: LookScheme
  font: string | null
  corners: string | null
} {
  return {
    accent: brand.accent,
    tint: brand.accent ?? NEUTRAL_TINT,
    preset: brand.scheme === 'dark' ? 'aurora' : 'sweep',
    scheme: brand.scheme,
    font: brand.font,
    corners: brand.corners,
  }
}

function lookChanges(
  input: WelcomeLookInput,
  current: LookFields,
  page: 'welcome' | 'personalise',
): { patch: WelcomeLookPatch; errors: Record<string, string> } {
  const patch: WelcomeLookPatch = {}
  const errors: Record<string, string> = {}
  const given = (value: string | null | undefined): value is string => value !== undefined && value !== null

  if (given(input.accent)) {
    const colours = lookColorsFromForm(page === 'personalise' && input.accent === '' ? { remove: 'accent' } : { accent: input.accent }, current)
    if (colours.ok) Object.assign(patch, colours.patch)
    else errors['accent'] = colours.errors.accent ?? LOOK_COLOR_ERROR
  }
  for (const [field, key] of [['scheme', 'bookingScheme'], ['font', 'bookingFont'], ['corners', 'bookingCorners']] as const) {
    const raw = input[field]
    if (!given(raw)) continue
    const choice = lookChoiceFromForm(field, raw)
    if (choice.ok) patch[key] = choice.value
    else errors[field] = choice.error
  }
  const preset = input.preset?.trim()
  if (preset !== undefined) {
    const media = lookMedia(preset)
    const personal = page === 'personalise'
    const uploaded = THUMB_KEY_PATTERN.test(current.bookingBackgroundImageKey ?? '') || VIDEO_KEY_PATTERN.test(current.bookingVideoKey ?? '')
    // An account revisiting signup can keep its own saved library choice.
    // Library images mask both uploaded layers, preserving the original files.
    if (media && (personal || media.id === current.bookingMedia || WELCOME_MEDIA.some(id => id === media.id))) {
      patch.bookingMedia = media.id
    } else if (personal && uploaded && preset === 'upload') {
      patch.bookingMedia = null
    } else if (personal && uploaded && (preset === '' || lookPreset(preset))) {
      errors['preset'] = 'Remove the uploaded background in Settings first.'
    } else if (preset === '' || lookPreset(preset)) {
      if (current.bookingMedia) patch.bookingMedia = null
      if (preset === '') Object.assign(patch, { bookingPreset: null, bookingTint: null })
      // Artwork shows only on a page without a colour of its own.
      else Object.assign(patch, { bookingPreset: preset, bookingBackground: null })
    } else errors['preset'] = LOOK_PRESET_ERROR
  }
  if (given(input.tint) && !patch.bookingMedia && preset !== 'upload' && patch.bookingPreset !== null) {
    const tint = input.tint.trim()
    if (tint === '') patch.bookingTint = null
    else if (parseHexColor(tint)) patch.bookingTint = parseHexColor(tint)
    else errors['tint'] = LOOK_COLOR_ERROR
  }
  if (given(input.logoKey)) {
    const key = input.logoKey.trim()
    if (key === '') patch.bookingLogoKey = null
    else if (THUMB_KEY_PATTERN.test(key)) patch.bookingLogoKey = key
    else errors['logo'] = LOGO_KEY_ERROR
  }
  return { patch, errors }
}

export function welcomeLookChanges(input: WelcomeLookInput, current: LookFields) {
  return lookChanges(input, current, 'welcome')
}

export function personaliseLookChanges(input: WelcomeLookInput, current: LookFields) {
  return lookChanges(input, current, 'personalise')
}

/**
 * Where the booking page goes on the host's website — the embed styles
 * onboarding offers, and a plain link. `title` is the choice as offered;
 * `name` is what its code is called afterwards.
 */
export const WELCOME_PLACEMENTS = [
  { id: 'link', name: 'Link', title: 'Just a link to share' },
  { id: 'badge', name: 'Floating button', title: 'Floating button in the corner' },
  { id: 'button', name: 'Pop-up button', title: 'Button that opens a pop-up' },
  { id: 'inline', name: 'Inline calendar', title: 'Calendar right on your page' },
] as const

export type WelcomePlacement = (typeof WELCOME_PLACEMENTS)[number]['id']

export function welcomePlacement(value: unknown): WelcomePlacement {
  return WELCOME_PLACEMENTS.find((p) => p.id === value)?.id ?? 'badge'
}

/** The fields onboarding and Personalise send back with a refused save, so nothing typed is lost. */
export const WELCOME_FIELDS = [
  'name', 'job_title', 'company', 'company_url', 'profile_description', 'profile_card', 'avatar_shape', 'slug',
  'accent', 'tint', 'scheme', 'preset', 'font', 'corners', 'avatar_key', 'logo_key', 'how',
  'meeting_title', 'meeting_description',
] as const
export type WelcomeField = (typeof WELCOME_FIELDS)[number] | `meeting_title:${string}` | `meeting_description:${string}`

/** The meeting a new host starts with, named and described in the preview. */
export const WELCOME_MEETING = {
  title: 'Intro call',
  description: 'A short call to get to know each other and talk through what you need.',
} as const

export const MEETING_TITLE_MAX = 120
export const MEETING_DESCRIPTION_MAX = 2000
export const MEETING_TITLE_ERROR = 'Give the meeting a name (up to 120 characters).'
export const MEETING_DESCRIPTION_ERROR = 'Keep the meeting’s description under 2,000 characters.'

/**
 * The meeting's name and description as typed; null when the form sent
 * neither, or sent back the `saved` ones unchanged, which leaves the meeting
 * alone. Only an edit is held to the caps: the page always sends the saved
 * name and description back, and REST and MCP allow longer ones.
 */
export function welcomeMeeting(
  input: { title?: string | null; description?: string | null },
  saved?: { title: string; description: string },
): {
  meeting: { title: string; description: string } | null
  errors: Record<string, string>
} {
  if (input.title == null && input.description == null) return { meeting: null, errors: {} }
  const title = (input.title ?? '').trim()
  const description = (input.description ?? '').trim()
  // A form sends a textarea's line breaks as CRLF, whatever was stored.
  const lf = (s: string) => s.replace(/\r\n?/g, '\n')
  const kept = (typed: string, was: string | undefined) => (was !== undefined && lf(typed) === lf(was.trim()) ? was : undefined)
  const keptTitle = kept(title, saved?.title)
  const keptDescription = kept(description, saved?.description)
  if (keptTitle !== undefined && keptDescription !== undefined) return { meeting: null, errors: {} }
  const errors: Record<string, string> = {}
  if (title === '' || (keptTitle === undefined && title.length > MEETING_TITLE_MAX)) errors['meeting_title'] = MEETING_TITLE_ERROR
  if (keptDescription === undefined && description.length > MEETING_DESCRIPTION_MAX) errors['meeting_description'] = MEETING_DESCRIPTION_ERROR
  if (Object.keys(errors).length > 0) return { meeting: null, errors }
  return { meeting: { title: keptTitle ?? title, description: keptDescription ?? description }, errors }
}

/** The meeting's name and description as the preview is sent them, capped; null when it was sent neither. */
export function draftMeeting(input: { title: string | null; description: string | null }): { title: string; description: string } | null {
  if (input.title === null && input.description === null) return null
  return {
    title: (input.title ?? '').trim().slice(0, MEETING_TITLE_MAX) || WELCOME_MEETING.title,
    description: (input.description ?? '').trim().slice(0, MEETING_DESCRIPTION_MAX),
  }
}

/** The new meeting's address under the host's: from its name, or "meeting" when that gives none or one the router needs. */
export function meetingSlug(title: string, reserved: ReadonlySet<string>): string {
  const slug = slugify(title)
  return slug === '' || reserved.has(slug) ? 'meeting' : slug
}

/** The meeting onboarding and the look previews show: the owner's first live one, else their first. */
export function firstMeeting(own: EventType[]): EventType | undefined {
  return own.find((e) => e.active) ?? own[0]
}

/** A new meeting as every one starts: half an hour on Google Meet, bookable up to 60 days ahead. */
export function newMeeting(
  fields: Pick<EventType, 'id' | 'ownerUserId' | 'ownerTeamId' | 'schedulingType' | 'slug' | 'title' | 'description'>,
): Omit<EventType, 'createdAt'> {
  return {
    ...fields,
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
    scheduleId: null,
  }
}

/** A page with nothing of its own behind the card, so the preview panel it is shown in can show through. */
export function plainCanvas(look: BookingLook | null): boolean {
  return !look || !(look.background || look.preset || look.backgroundImageKey || look.media || look.videoKey)
}
