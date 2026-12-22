/**
 * Onboarding's rules without the runtime: a ready-made look's artwork
 * redrawn in a brand colour, the look a website gives a booking page, and
 * the look choices onboarding saves.
 */

import { describe, expect, it } from 'vitest'
import { tintArt, tintColor } from '../../src/core/domain/art-tint.js'
import { LOOK_COLOR_ERROR, LOOK_CORNERS_ERROR, LOOK_FONT_ERROR, LOOK_PRESET_ERROR, LOOK_SCHEME_ERROR, lookOf } from '../../src/core/domain/booking-look.js'
import { lookPreset } from '../../src/core/domain/look-presets.js'
import {
  MEETING_DESCRIPTION_ERROR,
  MEETING_TITLE_ERROR,
  NEUTRAL_TINT,
  WELCOME_BACKDROPS,
  WELCOME_MEETING,
  WELCOME_MEDIA,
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
} from '../../src/core/domain/onboarding.js'
import { renderBookingLook } from '../../src/http/look-render.js'

const hue = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return h * 60
}

describe('a look’s artwork in a brand colour', () => {
  it('moves every coloured paint near the brand’s hue and leaves neutral paints alone', () => {
    for (const paint of ['#2a6dff', '#f21ad6', '#ffd21a', '#1fd0ff']) {
      const tinted = tintColor(paint, '#da1249')
      const distance = Math.abs(((hue(tinted) - hue('#da1249') + 540) % 360) - 180)
      expect(distance).toBeLessThan(25)
    }
    for (const neutral of ['#eeedea', '#17171b', '#ffffff', '#808080']) expect(tintColor(neutral, '#da1249')).toBe(neutral)
  })

  it('draws a grey brand’s artwork in greys', () => {
    const [r, g, b] = [1, 3, 5].map((i) => tintColor('#2a6dff', NEUTRAL_TINT).slice(i, i + 2))
    expect(r).toBe(g)
    expect(g).toBe(b)
  })

  it('recolours the art’s CSS, its base and the colours the contrast checks use', () => {
    const sweep = lookPreset('sweep')!
    const art = tintArt(sweep.art, '#665efd')
    expect(art.css).not.toBe(sweep.art.css)
    expect(art.css).not.toContain('%23f21ad6')
    expect(art.colors).toContain(tintColor('#f21ad6', '#665efd'))
    expect(art.base).toBe(sweep.art.base)
  })

  it('applies only under a ready-made look, on the booking page', () => {
    expect(lookOf({ bookingTint: '#665efd' })).toBeNull()
    expect(lookOf({ bookingPreset: 'sweep', bookingTint: '#665EFD' })).toMatchObject({ preset: 'sweep', tint: '#665efd' })
    const plain = renderBookingLook(lookOf({ bookingPreset: 'sweep' }))
    const tinted = renderBookingLook(lookOf({ bookingPreset: 'sweep', bookingTint: '#665efd' }))
    expect(plain.css).toContain('%23f21ad6')
    expect(tinted.css).not.toContain('%23f21ad6')
  })
})

describe('the look a website gives a booking page', () => {
  it('is a calm background in the brand colour, light or dark as the site is', () => {
    expect(brandLook({ accent: '#da1249', scheme: 'light', font: 'inter', corners: 'round' })).toEqual({
      accent: '#da1249',
      tint: '#da1249',
      preset: 'sweep',
      scheme: 'light',
      font: 'inter',
      corners: 'round',
    })
    expect(brandLook({ accent: null, scheme: 'dark', font: null, corners: null })).toMatchObject({ tint: NEUTRAL_TINT, preset: 'aurora', scheme: 'dark' })
  })

  it('offers only backgrounds that exist', () => {
    for (const id of WELCOME_BACKDROPS) expect(lookPreset(id)).not.toBeNull()
  })
})

describe('the look choices onboarding saves', () => {
  it('sets a ready-made look in a colour, clearing a page colour that would hide it', () => {
    const { patch, errors } = welcomeLookChanges({ preset: 'dune', tint: '#E4572E', accent: '#e4572e' }, { bookingBackground: '#fcebe6' })
    expect(errors).toEqual({})
    expect(patch).toEqual({ bookingPreset: 'dune', bookingBackground: null, bookingTint: '#e4572e', bookingAccent: '#e4572e' })
  })

  it('clears a ready-made look and its colour together', () => {
    expect(welcomeLookChanges({ preset: '', tint: '#e4572e' }, { bookingPreset: 'dune', bookingTint: '#e4572e' }).patch).toEqual({
      bookingPreset: null,
      bookingTint: null,
    })
  })

  it('refuses a look or a colour it does not know, and leaves out what was not sent', () => {
    expect(welcomeLookChanges({ preset: 'nope', tint: 'red' }, {}).errors).toEqual({ preset: LOOK_PRESET_ERROR, tint: LOOK_COLOR_ERROR })
    expect(welcomeLookChanges({}, { bookingPreset: 'dune' }).patch).toEqual({})
  })

  it('offers four library choices, preserves a returning host’s own media and keeps upload keys untouched', () => {
    const saved = { bookingMedia: 'video-05', bookingVideoKey: 'b'.repeat(64) + '-v.mp4' }
    expect(WELCOME_MEDIA).toEqual(['photo-01', 'photo-07', 'video-02', 'video-04'])
    for (const id of [...WELCOME_MEDIA, 'video-05']) {
      expect(welcomeLookChanges({ preset: id, tint: '#123456' }, saved)).toEqual({ patch: { bookingMedia: id }, errors: {} })
    }
    expect(welcomeLookChanges({ preset: 'video-05' }, {}).errors).toHaveProperty('preset')
    expect(welcomeLookChanges({}, saved).patch).toEqual({})
    expect(welcomeLookChanges({ preset: '' }, saved).patch).toMatchObject({ bookingMedia: null })
    expect(welcomeLookChanges({ preset: 'dune' }, saved).patch).toMatchObject({ bookingPreset: 'dune', bookingMedia: null })
  })

  it('takes the font, corners and light or dark by the look editor’s rules', () => {
    expect(welcomeLookChanges({ scheme: ' dark ', font: '', corners: 'round' }, {}).patch).toEqual({ bookingScheme: 'dark', bookingFont: null, bookingCorners: 'round' })
    expect(welcomeLookChanges({ scheme: 'dim', font: 'comic', corners: 'jagged' }, {}).errors).toEqual({
      scheme: LOOK_SCHEME_ERROR,
      font: LOOK_FONT_ERROR,
      corners: LOOK_CORNERS_ERROR,
    })
  })

  it('places the booking page as a floating button unless another known choice was made', () => {
    expect(welcomePlacement('inline')).toBe('inline')
    expect(welcomePlacement('link')).toBe('link')
    expect(welcomePlacement('launcher')).toBe('badge')
    expect(welcomePlacement(null)).toBe('badge')
  })
})

describe('the meeting onboarding names', () => {
  it('is left alone when the form sent neither its name nor its description', () => {
    expect(welcomeMeeting({})).toEqual({ meeting: null, errors: {} })
  })

  it('needs a name, takes an empty description, and trims both', () => {
    expect(welcomeMeeting({ title: ' Intro call ', description: '' })).toEqual({ meeting: { title: 'Intro call', description: '' }, errors: {} })
    expect(welcomeMeeting({ title: ' ', description: 'Hi' })).toEqual({ meeting: null, errors: { meeting_title: MEETING_TITLE_ERROR } })
    expect(welcomeMeeting({ title: 'x'.repeat(121) }).errors).toEqual({ meeting_title: MEETING_TITLE_ERROR })
    expect(welcomeMeeting({ title: 'Call', description: 'x'.repeat(2001) }).errors).toEqual({ meeting_description: MEETING_DESCRIPTION_ERROR })
  })

  it('leaves a saved meeting longer than the caps alone when it comes back unchanged, and caps only what was edited', () => {
    // REST takes a 200-character name, REST and MCP a 5,000-character description.
    const saved = { title: 'T'.repeat(150), description: `Line one\n${'d'.repeat(3000)}` }
    const back = { title: saved.title, description: saved.description.replace('\n', '\r\n') }
    expect(welcomeMeeting(back, saved)).toEqual({ meeting: null, errors: {} })
    expect(welcomeMeeting({ ...back, title: 'Call' }, saved)).toEqual({ meeting: { title: 'Call', description: saved.description }, errors: {} })
    expect(welcomeMeeting({ ...back, description: 'Hi' }, saved)).toEqual({ meeting: { title: saved.title, description: 'Hi' }, errors: {} })
    expect(welcomeMeeting({ ...back, title: 'T'.repeat(151) }, saved).errors).toEqual({ meeting_title: MEETING_TITLE_ERROR })
    expect(welcomeMeeting({ ...back, description: 'd'.repeat(2001) }, saved).errors).toEqual({ meeting_description: MEETING_DESCRIPTION_ERROR })
    expect(welcomeMeeting({ ...back, title: ' ' }, saved).errors).toEqual({ meeting_title: MEETING_TITLE_ERROR })
  })

  it('gets its address from its name, or "meeting" when that gives none or one the router needs', () => {
    const reserved = new Set(['dashboard'])
    expect(meetingSlug('Intro call', reserved)).toBe('intro-call')
    expect(meetingSlug('Dashboard', reserved)).toBe('meeting')
    expect(meetingSlug('☕', reserved)).toBe('meeting')
  })

  it('previews the draft capped, with the welcome name for an empty one, and nothing when neither was sent', () => {
    expect(draftMeeting({ title: null, description: null })).toBeNull()
    expect(draftMeeting({ title: '  ', description: null })).toEqual({ title: WELCOME_MEETING.title, description: '' })
    expect(draftMeeting({ title: 'x'.repeat(130), description: ' Hi ' })).toEqual({ title: 'x'.repeat(120), description: 'Hi' })
  })

  it('is the owner’s first live meeting, else their first', () => {
    const meeting = (id: string, active: boolean) => ({ ...newMeeting({ id, ownerUserId: 'u', ownerTeamId: null, schedulingType: 'personal', slug: id, title: id, description: '' }), active, createdAt: 0 })
    expect(firstMeeting([meeting('a', false), meeting('b', true)])?.id).toBe('b')
    expect(firstMeeting([meeting('a', false), meeting('b', false)])?.id).toBe('a')
    expect(firstMeeting([])).toBeUndefined()
  })

  it('starts a new meeting at half an hour on Google Meet, bookable up to 60 days ahead', () => {
    expect(newMeeting({ id: 'evt_1', ownerUserId: 'u', ownerTeamId: null, schedulingType: 'personal', slug: 'intro-call', ...WELCOME_MEETING })).toMatchObject({
      title: WELCOME_MEETING.title,
      durationMinutes: 30,
      maxHorizonDays: 60,
      locationType: 'google_meet',
      active: true,
      scheduleId: null,
    })
  })
})

describe('backgrounds in Personalise', () => {
  it('restores automatic colour only on an explicit reset in Personalise', () => {
    const saved = { bookingAccent: '#dd2244' }
    expect(personaliseLookChanges({ accent: '' }, saved).patch).toEqual({ bookingAccent: null })
    expect(personaliseLookChanges({}, saved).patch).toEqual({})
    expect(welcomeLookChanges({ accent: '' }, saved).patch).toEqual({})
  })

  it('lets a library choice cover an upload and restores the original without deleting either stored key', () => {
    const saved = { bookingVideoKey: 'b'.repeat(64) + '-v.mp4', bookingBackgroundImageKey: 'a'.repeat(64) + '-thumb.webp' }
    const photo = personaliseLookChanges({ preset: 'photo-10' }, saved)
    expect(photo).toEqual({ patch: { bookingMedia: 'photo-10' }, errors: {} })
    const covered = { ...saved, ...photo.patch }
    expect(personaliseLookChanges({ preset: 'upload' }, covered)).toEqual({ patch: { bookingMedia: null }, errors: {} })
    expect(personaliseLookChanges({ preset: 'upload' }, {}).errors).toHaveProperty('preset')
    expect(personaliseLookChanges({ preset: 'sweep' }, covered).errors).toHaveProperty('preset')
    expect(personaliseLookChanges({ preset: '' }, covered).errors).toHaveProperty('preset')
  })

  it('clears library media for art and None, with no change for omitted or invalid choices', () => {
    const saved = { bookingMedia: 'video-04' }
    expect(personaliseLookChanges({ preset: 'dune' }, saved).patch).toMatchObject({ bookingMedia: null, bookingPreset: 'dune' })
    expect(personaliseLookChanges({ preset: '' }, saved).patch).toMatchObject({ bookingMedia: null, bookingPreset: null })
    expect(personaliseLookChanges({}, saved).patch).toEqual({})
    expect(personaliseLookChanges({ preset: '../video-01' }, saved)).toEqual({ patch: {}, errors: { preset: LOOK_PRESET_ERROR } })
    expect(welcomeLookChanges({ preset: 'video-03' }, saved).errors).toHaveProperty('preset')
  })
})

describe('the preview’s canvas', () => {
  it('shows the panel through only when the page has nothing of its own behind the card', () => {
    expect(plainCanvas(null)).toBe(true)
    expect(plainCanvas(lookOf({ bookingAccent: '#da1249', bookingFont: 'fraunces' }))).toBe(true)
    expect(plainCanvas(lookOf({ bookingPreset: 'sweep' }))).toBe(false)
    expect(plainCanvas(lookOf({ bookingBackground: '#f4ecd8' }))).toBe(false)
  })
})
