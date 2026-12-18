/**
 * A ready-made look's artwork recoloured in a brand's colour, so onboarding
 * can dress a booking page in the host's colour without a flat fill.
 *
 * Every paint in the art is a six-digit hex (look-presets.ts keeps it so for
 * the contrast checks). Each one keeps its lightness, so the drawing keeps
 * its depth, and takes the brand's hue, with a little of its original spread
 * so gradients still move. Near-neutral paints — the paper or night frame,
 * white highlights — stay as they are. A grey brand gives a grey drawing.
 *
 * Pure: no Workers imports, so it runs in `test/core`.
 */

import { parseHexColor, type BookingLook } from './booking-look.js'
import { lookPreset, type LookPreset } from './look-presets.js'

type Hsl = [h: number, s: number, l: number]

function hsl(hex: string): Hsl {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, s, l]
}

function hex([h, s, l]: Hsl): string {
  const k = (n: number) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return `#${[0, 8, 4].map((n) => Math.round(f(n) * 255).toString(16).padStart(2, '0')).join('')}`
}

/** How far a paint may stray from the brand's hue, as a share of how far it was from the art's own centre. */
const SPREAD = 0.12
/** The palette's centre: the art mixes blue, violet, magenta, orange and yellow around it. */
const ART_HUE = 300

export function tintColor(paint: string, tint: string): string {
  const [h, s, l] = hsl(paint)
  if (s < 0.15 || l > 0.93 || l < 0.06) return paint
  const [th, ts] = hsl(tint)
  if (ts < 0.12) return hex([0, 0, l])
  const offset = ((h - ART_HUE + 540) % 360) - 180
  return hex([(th + offset * SPREAD + 360) % 360, Math.min(1, (s + ts) / 2 + 0.1), l])
}

/** The art, and the colours it can put behind the card, in `tint`'s colour. */
export function tintArt(art: LookPreset['art'], tint: string): LookPreset['art'] {
  const paint = (c: string) => tintColor(c.toLowerCase(), tint)
  return {
    ...art,
    base: paint(art.base),
    colors: [...new Set(art.colors.map(paint))],
    css: art.css.replace(/(%23|#)([0-9a-fA-F]{6})\b/g, (_, mark: string, digits: string) => mark + paint(`#${digits}`).slice(1)),
  }
}

/** A look's ready-made look, its artwork in the look's tint when it has one — for every place that draws it. */
export function tintedPreset(look: Pick<BookingLook, 'preset' | 'tint'> | null | undefined): LookPreset | null {
  const preset = lookPreset(look?.preset)
  const tint = parseHexColor(look?.tint)
  return preset && tint ? { ...preset, art: tintArt(preset.art, tint) } : preset
}
