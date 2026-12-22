/**
 * Ready-made colours beside a colour picker, the picker itself last as the
 * rainbow button for any other colour (assets/daybound/swatches.js wires
 * them). Every colour field uses it: the brand colour in onboarding and
 * Personalise, the look's colours in Settings and on teams, and the embed
 * builder's.
 */

import { LIGHT_PAPER } from '../../core/domain/booking-look.js'
import { escapeHtml } from './booking.js'

export type NamedColour = readonly [name: string, hex: string]

/** Brand colours: one near black and nine hues around the wheel, each dark enough for white text. */
export const BRAND_COLOURS: readonly NamedColour[] = [
  ['Ink', '#141412'],
  ['Forest', '#0e7c4c'],
  ['Teal', '#0f766e'],
  ['Ocean', '#0369a1'],
  ['Cobalt', '#2b59c3'],
  ['Violet', '#6941c6'],
  ['Plum', '#9b2c86'],
  ['Rose', '#d0335a'],
  ['Poppy', '#e0512a'],
  ['Amber', '#c48a12'],
]

/** Page colours: white, our paper, soft tints of the brand hues, and night. */
export const PAGE_COLOURS: readonly NamedColour[] = [
  ['White', '#ffffff'],
  ['Paper', LIGHT_PAPER],
  ['Sand', '#f3ece0'],
  ['Peach', '#ffe8d9'],
  ['Blush', '#fbe4ea'],
  ['Butter', '#fff2c4'],
  ['Moss', '#e3edcc'],
  ['Sky', '#dceefb'],
  ['Lilac', '#ecdaf6'],
  ['Night', '#121212'],
]

/**
 * `colours` as buttons, then `picker`, an <input type="color">, as the
 * custom one. `current` is pressed when it is one of them. Without the
 * script only the picker shows.
 */
export function colourSwatches(picker: string, current: string | null, label: string, colours: readonly NamedColour[] = BRAND_COLOURS): string {
  const now = (current ?? '').toLowerCase()
  const buttons = colours.map(
    ([name, hex]) => `<button type="button" data-swatch="${hex}" style="--chip:${hex}" aria-label="${escapeHtml(name)}" aria-pressed="${hex === now}"></button>`,
  )
  return `<div class="pu-swatches" role="group" aria-label="${escapeHtml(label)}" data-swatches>${buttons.join('')}${picker}</div>`
}
