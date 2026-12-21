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
  /** A ready-made look's id; "" removes it. */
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

export function welcomeLookChanges(
  input: WelcomeLookInput,
  current: LookFields,
): { patch: WelcomeLookPatch; errors: Record<string, string> } {
  const patch: WelcomeLookPatch = {}
  const errors: Record<string, string> = {}
  const given = (value: string | null | undefined): value is string => value !== undefined && value !== null

  if (given(input.accent)) {
    const colours = lookColorsFromForm({ accent: input.accent }, current)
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
  if (given(input.preset)) {
    const preset = input.preset.trim()
    if (preset === '') Object.assign(patch, { bookingPreset: null, bookingTint: null })
    // The artwork shows only on a page without a colour of its own.
    else if (lookPreset(preset)) Object.assign(patch, { bookingPreset: preset, bookingBackground: null })
    else errors['preset'] = LOOK_PRESET_ERROR
  }
  if (given(input.tint) && patch.bookingPreset !== null) {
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

/**
 * Personalise offers artwork, the local library and any existing upload as a
 * single background choice. Library items mask both uploaded layers, leaving
 * the originals available. Artwork cannot mask an upload, so only Settings'
 * explicit removal controls can make that switch.
 */
export function personaliseLookChanges(input: WelcomeLookInput, current: LookFields) {
  const id = input.preset?.trim()
  if (id === undefined) return welcomeLookChanges(input, current)
  const media = lookMedia(id)
  const uploaded = THUMB_KEY_PATTERN.test(current.bookingBackgroundImageKey ?? '') || VIDEO_KEY_PATTERN.test(current.bookingVideoKey ?? '')
  if (media || (uploaded && id === 'upload')) {
    const result = welcomeLookChanges({ ...input, preset: null, tint: null }, current)
    result.patch.bookingMedia = media?.id ?? null
    return result
  }
  if (uploaded && (id === '' || lookPreset(id))) {
    const result = welcomeLookChanges({ ...input, preset: null, tint: null }, current)
    result.errors['preset'] = 'Remove the uploaded background in Settings first.'
    return result
  }
  const result = welcomeLookChanges(input, current)
  if (!result.errors['preset']) result.patch.bookingMedia = null
  return result
}

/** Where the booking page goes on the host's website — the embed styles onboarding offers, and a plain link. */
/** `title` is the choice as offered; `name` is what its code is called afterwards. */
export const WELCOME_PLACEMENTS = [
  { id: 'badge', name: 'Floating button', title: 'Floating button in the corner' },
  { id: 'button', name: 'Pop-up button', title: 'Button that opens a pop-up' },
  { id: 'inline', name: 'Inline calendar', title: 'Calendar right on your page' },
  { id: 'link', name: 'Link', title: 'Just a link to share' },
] as const

export type WelcomePlacement = (typeof WELCOME_PLACEMENTS)[number]['id']

export function welcomePlacement(value: unknown): WelcomePlacement {
  return WELCOME_PLACEMENTS.find((p) => p.id === value)?.id ?? 'badge'
}

/** The meeting a new host starts with, named and described in the preview. */
export const WELCOME_MEETING = {
  title: 'Intro call',
  description: 'A short call to get to know each other and talk through what you need.',
} as const

export const MEETING_TITLE_MAX = 120
export const MEETING_DESCRIPTION_MAX = 2000
export const MEETING_TITLE_ERROR = 'Give the meeting a name (up to 120 characters).'
export const MEETING_DESCRIPTION_ERROR = 'Keep the meeting’s description under 2,000 characters.'

/** The meeting's name and description as typed; null when the form sent neither, which leaves the meeting alone. */
export function welcomeMeeting(input: { title?: string | null; description?: string | null }): {
  meeting: { title: string; description: string } | null
  errors: Record<string, string>
} {
  if (input.title == null && input.description == null) return { meeting: null, errors: {} }
  const title = (input.title ?? '').trim()
  const description = (input.description ?? '').trim()
  const errors: Record<string, string> = {}
  if (title === '' || title.length > MEETING_TITLE_MAX) errors['meeting_title'] = MEETING_TITLE_ERROR
  if (description.length > MEETING_DESCRIPTION_MAX) errors['meeting_description'] = MEETING_DESCRIPTION_ERROR
  return { meeting: Object.keys(errors).length > 0 ? null : { title, description }, errors }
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
