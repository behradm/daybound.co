import { describe, expect, it } from 'vitest'
import { lookOf } from '../../src/core/domain/booking-look.js'
import { eventThumb } from '../../src/core/domain/event-thumb.js'
import { lookPreset } from '../../src/core/domain/look-presets.js'

const KEY = `${'a'.repeat(64)}-thumb.webp`

describe('a meeting card thumbnail', () => {
  it('has nothing of its own behind a plain page, and a white card', () => {
    expect(eventThumb(null)).toEqual({ backdrop: null, card: '#ffffff', ink: '#171714', soft: '#6b6a64', accent: '#171714' })
  })

  it('draws a ready-made look in its tint, with that look’s card colours', () => {
    const thumb = eventThumb(lookOf({ bookingPreset: 'dune', bookingTint: '#3355ff' }))
    const dune = lookPreset('dune')!
    expect(thumb.backdrop?.kind).toBe('art')
    expect(thumb.backdrop?.kind === 'art' && thumb.backdrop.preset.art.css).not.toBe(dune.art.css)
    expect(thumb).toMatchObject({ card: dune.card, ink: dune.ink, soft: dune.soft, accent: dune.accent })
    expect(eventThumb(lookOf({ bookingPreset: 'dune', bookingAccent: '#cc3300' })).accent).toBe('#cc3300')
  })

  it('paints as the page does: a photo over a colour over the artwork', () => {
    const photo = lookOf({ bookingPreset: 'dune', bookingBackground: '#102030', bookingMedia: 'photo-01' })
    expect(eventThumb(photo).backdrop).toEqual({ kind: 'image', url: '/daybound/library/photo-01.webp' })
    expect(eventThumb(lookOf({ bookingPreset: 'dune', bookingBackground: '#102030' })).backdrop).toEqual({ kind: 'colour', colour: '#102030' })
    expect(eventThumb(lookOf({ bookingBackgroundImageKey: KEY })).backdrop?.kind).toBe('image')
  })
})
