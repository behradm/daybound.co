import { tintedPreset } from './art-tint.js'
import { backgroundImageUrl, parseHexColor, type BookingLook } from './booking-look.js'
import { lookMedia } from './look-media.js'
import type { LookPreset } from './look-presets.js'

export type ThumbBackdrop =
  | { kind: 'image'; url: string }
  | { kind: 'colour'; colour: string }
  | { kind: 'art'; preset: LookPreset }

/** A meeting's booking page in miniature, for its card on the dashboard. */
export interface EventThumb {
  /** Null when the page has nothing of its own behind the card. */
  backdrop: ThumbBackdrop | null
  card: string
  ink: string
  soft: string
  accent: string
}

const PLAIN = { card: '#ffffff', ink: '#171714', soft: '#6b6a64' }

/** The same order the booking page paints in (look-render.ts): a photo over a colour over the look's artwork. */
export function eventThumb(look: BookingLook | null): EventThumb {
  const preset = tintedPreset(look)
  const media = lookMedia(look?.media)
  const image = media ? media.poster : backgroundImageUrl(look?.backgroundImageKey)
  const colour = parseHexColor(look?.background)
  const backdrop: ThumbBackdrop | null = image
    ? { kind: 'image', url: image }
    : colour
      ? { kind: 'colour', colour }
      : preset
        ? { kind: 'art', preset }
        : null
  const colours = preset ? { card: preset.card, ink: preset.ink, soft: preset.soft } : PLAIN
  return { backdrop, ...colours, accent: parseHexColor(look?.accent) ?? preset?.accent ?? colours.ink }
}
