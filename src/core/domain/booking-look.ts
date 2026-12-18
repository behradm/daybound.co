/**
 * A host's or a team's own look on their booking pages: an accent colour
 * (buttons, chosen times, links), a background colour and a background
 * image — each optional, each removable.
 *
 * Which look a page wears: a team-owned event type uses its TEAM's look, a
 * personal one its host's (`bookingLookFor`). Nothing set → no look at all,
 * and the page renders byte for byte as it did before this existed.
 *
 * Security. These values end up inside a <style> element, so:
 *   - a colour is only ever `#` + six hex digits (`HEX_COLOR_PATTERN`). It is
 *     checked when saved (`lookColorsFromForm`) AND again when rendered
 *     (`lookOf`) — a value that reached the database some other way is
 *     dropped, never interpolated. The migration's CHECKs are a third line.
 *   - a background image URL is never user text: it is built from a stored
 *     thumbnail key that must match `THUMB_KEY_PATTERN` (64 hex + a fixed
 *     suffix), pointing at the existing media route, or a built-in ID
 *     validated against the local catalogue in look-media.ts.
 *
 * Pure: no Workers imports, so it runs in `test/core`.
 */

import { THUMB_KEY_PATTERN, VIDEO_KEY_PATTERN, backgroundKeyFor, fitKeyFor } from './media.js'
import { lookCorners, lookFont, lookPreset } from './look-presets.js'
import { lookMedia } from './look-media.js'
import type { EventType } from './types.js'

/** The only colour format accepted anywhere: "#" and exactly six hex digits. No names, no shorthand, no functions. */
export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/

/** The colour, lower-cased, if it is exactly "#rrggbb"; otherwise null. */
export function parseHexColor(value: unknown): string | null {
  if (typeof value !== 'string' || !HEX_COLOR_PATTERN.test(value)) return null
  return value.toLowerCase()
}

/** The look fields as they sit on a `User` or a `Team`. */
export interface LookFields {
  bookingAccent?: string | null
  bookingBackground?: string | null
  bookingBackgroundImageKey?: string | null
  /** A ready-made look's id (core/domain/look-presets.ts). */
  bookingPreset?: string | null
  /** A font pairing's id; overrides the look's own. */
  bookingFont?: string | null
  /** A corner style's id (`LOOK_CORNERS`); overrides the look's own. */
  bookingCorners?: string | null
  /** 'light' or 'dark'; a page without a ready-made look then ignores the guest's own setting. */
  bookingScheme?: string | null
  /** The colour a ready-made look's artwork is redrawn in (core/domain/art-tint.ts). */
  bookingTint?: string | null
  /** The owner's logo: an uploaded image's thumbnail key. */
  bookingLogoKey?: string | null
  /** The background video's key (`VIDEO_KEY_PATTERN`). */
  bookingVideoKey?: string | null
  /** A built-in background, displayed instead of uploaded media until cleared. */
  bookingMedia?: string | null
  /** Welcome headline and note: plain text, escaped on render. */
  bookingHeadline?: string | null
  bookingNote?: string | null
}

/**
 * A validated look: every value here has passed its pattern or its list.
 * The fields added with the ready-made looks are present only when set, so
 * a colours-only look is the same object it always was.
 */
export interface BookingLook {
  accent: string | null
  background: string | null
  /** The stored THUMBNAIL key; the page shows its `-bg.jpg` sibling (media.ts). */
  backgroundImageKey: string | null
  /** A ready-made look's id — one of `LOOK_PRESET_IDS`. */
  preset?: string
  /** A font pairing's id — one of `LOOK_FONTS`. */
  font?: string
  /** A corner style's id — one of `LOOK_CORNERS`. */
  corners?: string
  scheme?: LookScheme
  /** The ready-made look's artwork in this colour; only with `preset`. */
  tint?: string
  /** The logo's THUMBNAIL key; the page shows its uncropped `-fit.webp` sibling. */
  logoKey?: string
  videoKey?: string
  media?: string
  /** A request hint, never a stored preference. */
  posterOnly?: true
  headline?: string
  note?: string
}

export const LOOK_SCHEMES = ['light', 'dark'] as const
export type LookScheme = (typeof LOOK_SCHEMES)[number]

export function lookScheme(value: unknown): LookScheme | null {
  return LOOK_SCHEMES.find((s) => s === value) ?? null
}

export const HEADLINE_MAX = 80
export const NOTE_MAX = 280

/** Characters as the database counts them (code points), not UTF-16 units. */
function charCount(s: string): number {
  let n = 0
  for (const _ of s) n++
  return n
}

/**
 * Welcome text as stored: control characters dropped (a note keeps its line
 * breaks, at most two in a row), trimmed. Null when nothing is left or it
 * is longer than `max` characters. Never HTML: the page escapes it.
 */
export function cleanLookText(value: unknown, max: number, multiline: boolean): string | null {
  if (typeof value !== 'string') return null
  let text = value.replace(/\r\n?/g, '\n')
  // eslint-disable-next-line no-control-regex
  text = multiline ? text.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '') : text.replace(/[\u0000-\u001f\u007f]/g, ' ')
  text = text.replace(/\n{3,}/g, '\n\n').trim()
  if (text === '' || charCount(text) > max) return null
  return text
}

/**
 * The look an owner's stored fields describe, re-validated — anything that
 * fails its pattern or is not on its list counts as not set. Null when
 * nothing valid is set.
 */
export function lookOf(fields: LookFields | null | undefined): BookingLook | null {
  if (!fields) return null
  const accent = parseHexColor(fields.bookingAccent)
  const background = parseHexColor(fields.bookingBackground)
  const key = fields.bookingBackgroundImageKey
  const backgroundImageKey = typeof key === 'string' && THUMB_KEY_PATTERN.test(key) ? key : null
  const media = lookMedia(fields.bookingMedia)?.id
  const preset = lookPreset(fields.bookingPreset)?.id
  const font = lookFont(fields.bookingFont)?.id
  const corners = lookCorners(fields.bookingCorners)?.id
  const scheme = lookScheme(fields.bookingScheme)
  const tint = preset ? parseHexColor(fields.bookingTint) : null
  const logo = fields.bookingLogoKey
  const logoKey = typeof logo === 'string' && THUMB_KEY_PATTERN.test(logo) ? logo : undefined
  const video = fields.bookingVideoKey
  const videoKey = typeof video === 'string' && VIDEO_KEY_PATTERN.test(video) ? video : undefined
  const headline = cleanLookText(fields.bookingHeadline, HEADLINE_MAX, false) ?? undefined
  const note = cleanLookText(fields.bookingNote, NOTE_MAX, true) ?? undefined
  if (!accent && !background && !backgroundImageKey && !preset && !font && !corners && !scheme && !logoKey && !videoKey && !media && !headline && !note) return null
  return {
    accent,
    background,
    backgroundImageKey,
    ...(preset ? { preset } : {}),
    ...(font ? { font } : {}),
    ...(corners ? { corners } : {}),
    ...(scheme ? { scheme } : {}),
    ...(tint ? { tint } : {}),
    ...(logoKey ? { logoKey } : {}),
    ...(videoKey ? { videoKey } : {}),
    ...(media ? { media } : {}),
    ...(headline ? { headline } : {}),
    ...(note ? { note } : {}),
  }
}

/**
 * The look a booking page wears. A team-owned event type wears its team's
 * look and never its host's: on a team page `host` is a representative
 * member picked for display (see `bookingPageContext`), and their personal
 * colours are not the team's. No event type (deleted since the booking) →
 * no look, since whose it was can no longer be told.
 */
export function bookingLookFor(d: {
  eventType: Pick<EventType, 'ownerTeamId'> | null
  host: LookFields | null
  team?: LookFields | null
}): BookingLook | null {
  if (!d.eventType) return null
  return d.eventType.ownerTeamId !== null ? lookOf(d.team) : lookOf(d.host)
}

/** The background image's URL on the media route, or null when the key is not a stored thumbnail key. */
export function backgroundImageUrl(thumbKey: unknown): string | null {
  if (typeof thumbKey !== 'string' || !THUMB_KEY_PATTERN.test(thumbKey)) return null
  return `/avatars/${encodeURIComponent(backgroundKeyFor(thumbKey))}`
}

/** The logo's URL (its uncropped rendering) on the media route, or null when the key is not a stored thumbnail key. */
export function lookLogoUrl(thumbKey: unknown): string | null {
  if (typeof thumbKey !== 'string' || !THUMB_KEY_PATTERN.test(thumbKey)) return null
  return `/avatars/${encodeURIComponent(fitKeyFor(thumbKey))}`
}

/** The background video's URL on the media route, or null when the key is not a stored video key. */
export function lookVideoUrl(videoKey: unknown): string | null {
  if (typeof videoKey !== 'string' || !VIDEO_KEY_PATTERN.test(videoKey)) return null
  return `/avatars/${encodeURIComponent(videoKey)}`
}

/**
 * The look as this one request should see it: a visitor who asked for less
 * data (`Save-Data: on`) is not sent the video — the page then shows the
 * background photo, colour or art underneath, as it does under reduced
 * motion.
 */
export function lookForRequest(look: BookingLook | null, headers: { get(name: string): string | null }): BookingLook | null {
  if (!look || (headers.get('save-data') ?? '').trim().toLowerCase() !== 'on') return look
  const hasMovie = lookMedia(look.media)?.kind === 'video'
  if (!look.videoKey && !hasMovie) return look
  const { videoKey: _dropped, ...rest } = look
  return hasMovie ? { ...rest, posterOnly: true } : rest
}

// ---------------------------------------------------------------------------
// Colour arithmetic — WCAG 2 relative luminance and contrast ratio
// ---------------------------------------------------------------------------

function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function toHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`
}

/** WCAG 2 relative luminance, 0 (black) to 1 (white). */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG 2 contrast ratio, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** `top` at opacity `alpha` laid over `under` — what a see-through card actually shows. */
export function over(top: string, alpha: number, under: string): string {
  return mixHex(under, top, Math.min(1, Math.max(0, alpha)))
}

/** `color` as `rgba()` text at `alpha`. Only ever called with a validated "#rrggbb". */
export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = rgb(hex)
  return alpha >= 1 ? hex : `rgba(${r},${g},${b},${Math.round(alpha * 100) / 100})`
}

/**
 * `color` stepped toward `toward` until it reaches `min` contrast against
 * EVERY surface given — the card, its panels, a tint — so one text colour
 * reads wherever it lands. Ends at `toward` (the look's own ink) at worst.
 */
export function readableOnAll(color: string, surfaces: string[], toward: string, min = 4.5): string {
  const worst = (c: string) => Math.min(...surfaces.map((s) => contrastRatio(c, s)))
  for (let step = 0; step <= 20; step++) {
    const candidate = mixHex(color, toward, step / 20)
    if (worst(candidate) >= min) return candidate
  }
  return toward
}

/** `a` moved toward `b` by `t` (0 = a, 1 = b), per sRGB channel. */
export function mixHex(a: string, b: string, t: number): string {
  const ca = rgb(a)
  const cb = rgb(b)
  return toHex([0, 1, 2].map((i) => ca[i]! + (cb[i]! - ca[i]!) * t) as [number, number, number])
}

/** White, and the brand's near-black ink — the text colours on an accent fill. */
export const TEXT_WHITE = '#ffffff'
export const TEXT_INK = '#0f1512'
export const TEXT_BLACK = '#000000'

/**
 * Text colour for a solid fill of `hex`: white or the brand's near-black
 * ink, whichever contrasts more (ties go to white). On a few mid-tones
 * neither reaches 4.5:1 — the ink is not quite black — and there pure
 * black is used, which always does: the better of white and black is never
 * below √21 ≈ 4.58:1.
 */
export function textOn(hex: string): typeof TEXT_WHITE | typeof TEXT_INK | typeof TEXT_BLACK {
  const best = contrastRatio(TEXT_WHITE, hex) >= contrastRatio(TEXT_INK, hex) ? TEXT_WHITE : TEXT_INK
  return contrastRatio(best, hex) >= 4.5 ? best : TEXT_BLACK
}

/**
 * `color` itself if it already reaches `min` contrast against `surface`,
 * otherwise `color` stepped toward black (on a light surface) or white (on
 * a dark one) until it does. Keeps the hue as long as it can; at worst it
 * ends at black or white, which reaches 4.5:1 on any surface this is used on.
 */
export function readableOn(color: string, surface: string, min = 4.5): string {
  const toward = contrastRatio('#000000', surface) >= contrastRatio('#ffffff', surface) ? '#000000' : '#ffffff'
  for (let step = 0; step <= 20; step++) {
    const candidate = mixHex(color, toward, step / 20)
    if (contrastRatio(candidate, surface) >= min) return candidate
  }
  return toward
}

/** The page surfaces the accent is drawn against — `--pu-paper` in light and in dark mode (styles.ts). */
export const LIGHT_PAPER = '#fafaf7'
export const DARK_PAPER = '#0f1512'

/**
 * Everything the page needs from one accent colour.
 *
 * - `fill` is the accent exactly as chosen — buttons, the pressed slot —
 *   with `onFill` text computed from its luminance, and the same in both
 *   themes (as the default `--pu-green-fill` is pinned across themes).
 * - `text` is the accent where it is TEXT or a thin mark on the page
 *   (links, days with times, the focus ring): the chosen colour, darkened
 *   in light mode or lightened in dark mode only as far as it takes to read
 *   at 4.5:1 against its tint — so a pale yellow accent still gives
 *   readable links. Readable against the tint means readable against the
 *   paper too: the tint sits between the paper and the accent.
 * - `tint` is a wash of the accent over the paper, for days with times and
 *   hovered slots.
 */
export interface AccentPalette {
  fill: string
  fillHover: string
  onFill: string
  light: { text: string; tint: string }
  dark: { text: string; tint: string }
}

export function accentPalette(accent: string): AccentPalette {
  const onFill = textOn(accent)
  // Hover moves AWAY from the text colour, so its contrast only grows.
  const away = onFill === TEXT_WHITE ? '#000000' : '#ffffff'
  let fillHover = mixHex(accent, away, 0.18)
  if (fillHover === accent) fillHover = mixHex(accent, away === '#000000' ? '#ffffff' : '#000000', 0.12)
  const lightTint = mixHex(LIGHT_PAPER, accent, 0.1)
  const darkTint = mixHex(DARK_PAPER, accent, 0.24)
  return {
    fill: accent,
    fillHover,
    onFill,
    light: { text: readableOn(accent, lightTint), tint: lightTint },
    dark: { text: readableOn(accent, darkTint), tint: darkTint },
  }
}

// ---------------------------------------------------------------------------
// The settings form
// ---------------------------------------------------------------------------

/**
 * What the colour pickers show while a colour is not set. An `<input
 * type="color">` cannot be empty, so an untouched picker still posts these;
 * posting one back for a field that is not set leaves it not set, instead of
 * quietly switching the look on with the default colours.
 */
export const LOOK_PICKER_DEFAULTS = { accent: '#0e7c4c', background: LIGHT_PAPER } as const

export type LookColorField = 'accent' | 'background'

export const LOOK_COLOR_ERROR = 'Use a colour written as # and six digits or letters A–F, like #1a73e8.'

/**
 * The colour change a submitted look form asks for. `remove` names one
 * colour to clear (its own button); otherwise each posted colour is
 * validated and stored if it changed. One bad value rejects the whole
 * submit — nothing is half-saved.
 */
export function lookColorsFromForm(
  input: { accent?: string | null; background?: string | null; remove?: string | null },
  current: LookFields,
):
  | { ok: true; patch: Pick<LookFields, 'bookingAccent' | 'bookingBackground'> }
  | { ok: false; errors: Partial<Record<LookColorField, string>> } {
  if (input.remove === 'accent') return { ok: true, patch: { bookingAccent: null } }
  if (input.remove === 'background') return { ok: true, patch: { bookingBackground: null } }
  if (input.remove) return { ok: true, patch: {} }

  const patch: Pick<LookFields, 'bookingAccent' | 'bookingBackground'> = {}
  const errors: Partial<Record<LookColorField, string>> = {}
  const fields: Array<[LookColorField, 'bookingAccent' | 'bookingBackground']> = [
    ['accent', 'bookingAccent'],
    ['background', 'bookingBackground'],
  ]
  for (const [field, key] of fields) {
    const raw = input[field]
    if (raw === undefined || raw === null || raw === '') continue
    const parsed = parseHexColor(raw)
    if (!parsed) {
      errors[field] = LOOK_COLOR_ERROR
      continue
    }
    const now = parseHexColor(current[key])
    if (parsed === now) continue
    if (now === null && parsed === LOOK_PICKER_DEFAULTS[field]) continue
    patch[key] = parsed
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors }
  return { ok: true, patch }
}

// ---------------------------------------------------------------------------
// The look picker, font and welcome-text forms
// ---------------------------------------------------------------------------

export const LOOK_PRESET_ERROR = 'Pick one of the looks shown.'
export const LOOK_FONT_ERROR = 'Pick one of the fonts listed.'
export const LOOK_CORNERS_ERROR = 'Pick one of the corner styles listed.'
export const LOOK_SCHEME_ERROR = 'Pick light, dark or automatic.'
export const LOOK_HEADLINE_ERROR = `Keep the headline to ${HEADLINE_MAX} characters.`
export const LOOK_NOTE_ERROR = `Keep the note to ${NOTE_MAX} characters.`

/**
 * Applying a ready-made look: the preset id is set and the two colour
 * overrides are cleared, so the page is the look as its tile showed it —
 * the owner can change the colours again afterwards. An uploaded photo,
 * video, logo, the font and the welcome text are left alone. An empty id
 * removes the look and nothing else.
 */
export function lookPresetFromForm(
  value: unknown,
): { ok: true; patch: Pick<LookFields, 'bookingPreset' | 'bookingAccent' | 'bookingBackground' | 'bookingTint'> } | { ok: false; error: string } {
  if (value === '' || value === null || value === undefined) return { ok: true, patch: { bookingPreset: null } }
  const preset = lookPreset(value)
  if (!preset) return { ok: false, error: LOOK_PRESET_ERROR }
  return { ok: true, patch: { bookingPreset: preset.id, bookingAccent: null, bookingBackground: null, bookingTint: null } }
}

export type LookTextField = 'font' | 'corners' | 'scheme' | 'headline' | 'note'

/**
 * The font, corners, style and welcome text a submitted form asks for. An
 * empty field clears it; corners and style left out of the submit (an older
 * client, the MCP tool) are left alone. One bad value rejects the whole submit — nothing is
 * half-saved.
 */
export function lookTextFromForm(input: {
  font?: string | null
  corners?: string | null
  scheme?: string | null
  headline?: string | null
  note?: string | null
}):
  | { ok: true; patch: Pick<LookFields, 'bookingFont' | 'bookingCorners' | 'bookingScheme' | 'bookingHeadline' | 'bookingNote'> }
  | { ok: false; errors: Partial<Record<LookTextField, string>> } {
  const errors: Partial<Record<LookTextField, string>> = {}
  const patch: Pick<LookFields, 'bookingFont' | 'bookingCorners' | 'bookingScheme' | 'bookingHeadline' | 'bookingNote'> = {}

  const font = (input.font ?? '').trim()
  if (font === '') patch.bookingFont = null
  else if (lookFont(font)) patch.bookingFont = font
  else errors.font = LOOK_FONT_ERROR

  if (input.corners !== undefined && input.corners !== null) {
    const corners = input.corners.trim()
    if (corners === '') patch.bookingCorners = null
    else if (lookCorners(corners)) patch.bookingCorners = corners
    else errors.corners = LOOK_CORNERS_ERROR
  }

  if (input.scheme !== undefined && input.scheme !== null) {
    const scheme = input.scheme.trim()
    if (scheme === '') patch.bookingScheme = null
    else if (lookScheme(scheme)) patch.bookingScheme = scheme
    else errors.scheme = LOOK_SCHEME_ERROR
  }

  const text = (raw: string | null | undefined, max: number, multiline: boolean, field: 'headline' | 'note', key: 'bookingHeadline' | 'bookingNote', error: string) => {
    if (raw === undefined || raw === null || raw.trim() === '') {
      patch[key] = null
      return
    }
    const cleaned = cleanLookText(raw, max, multiline)
    if (cleaned === null) errors[field] = error
    else patch[key] = cleaned
  }
  text(input.headline, HEADLINE_MAX, false, 'headline', 'bookingHeadline', LOOK_HEADLINE_ERROR)
  text(input.note, NOTE_MAX, true, 'note', 'bookingNote', LOOK_NOTE_ERROR)

  if (Object.keys(errors).length > 0) return { ok: false, errors }
  return { ok: true, patch }
}
