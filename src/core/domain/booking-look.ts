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
 *     suffix), pointing at the existing media route.
 *
 * Pure: no Workers imports, so it runs in `test/core`.
 */

import { THUMB_KEY_PATTERN, backgroundKeyFor } from './media.js'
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
}

/** A validated look: every value here has passed its pattern. */
export interface BookingLook {
  accent: string | null
  background: string | null
  /** The stored THUMBNAIL key; the page shows its `-bg.jpg` sibling (media.ts). */
  backgroundImageKey: string | null
}

/**
 * The look an owner's stored fields describe, re-validated — anything that
 * fails its pattern counts as not set. Null when nothing valid is set.
 */
export function lookOf(fields: LookFields | null | undefined): BookingLook | null {
  if (!fields) return null
  const accent = parseHexColor(fields.bookingAccent)
  const background = parseHexColor(fields.bookingBackground)
  const key = fields.bookingBackgroundImageKey
  const backgroundImageKey = typeof key === 'string' && THUMB_KEY_PATTERN.test(key) ? key : null
  if (!accent && !background && !backgroundImageKey) return null
  return { accent, background, backgroundImageKey }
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
