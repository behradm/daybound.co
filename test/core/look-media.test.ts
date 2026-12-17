import { describe, expect, it } from 'vitest'
import { lookForRequest, lookOf } from '../../src/core/domain/booking-look.js'
import { LOOK_MEDIA, lookMedia, lookMediaFromForm } from '../../src/core/domain/look-media.js'
import { renderBookingLook } from '../../src/http/look-render.js'
import { previewLook } from '../../src/http/look-routes.js'

const uploads = {
  bookingBackgroundImageKey: `${'a'.repeat(64)}-thumb.webp`,
  bookingVideoKey: `${'b'.repeat(64)}-v.mp4`,
}

describe('built-in backgrounds', () => {
  it('only serves one local background and, for movies, the matching still', () => {
    expect(LOOK_MEDIA.filter((m) => m.kind === 'photo')).toHaveLength(10)
    expect(LOOK_MEDIA.filter((m) => m.kind === 'video')).toHaveLength(5)
    expect(new Set(LOOK_MEDIA.map((m) => m.id)).size).toBe(15)
    for (const { id, kind, poster, video } of LOOK_MEDIA) {
      expect(lookMediaFromForm(id)).toEqual({ ok: true, patch: { bookingMedia: id } })
      expect(poster).toBe(`/daybound/library/${id}.webp`)
      const look = lookOf({ ...uploads, bookingMedia: id })
      const { css, backdrop } = renderBookingLook(look)
      expect(css).toContain(`url("${poster}")`)
      expect(css + backdrop).not.toContain('/avatars/')
      if (kind === 'photo') {
        expect(video).toBeNull()
        expect(backdrop).not.toContain('<video')
      } else {
        expect(video).toBe(`/daybound/library/${id}.mp4`)
        expect(backdrop).toContain(`poster="${poster}"`)
        expect(backdrop).toContain(`data-src="${video}"`)
        expect(backdrop).not.toContain(' src="')
        expect(backdrop).toContain('prefers-reduced-motion: reduce')
        expect(backdrop).toContain('prefers-reduced-data: reduce')
        const reduced = renderBookingLook(lookForRequest(look, new Headers({ 'Save-Data': 'on' })))
        expect(reduced.css).toContain(poster)
        expect(reduced.backdrop).not.toContain('<video')
        expect(reduced.css + reduced.backdrop).not.toContain('/avatars/')
      }
    }
  })

  it('rejects unknown values both on save and on render, including a forged look', () => {
    for (const bad of [null, 1, 'photo-00', 'photo-11', 'video-06', 'photo-01.webp', '../photo-01', 'https://x.test', '"><script>']) {
      expect(lookMedia(bad)).toBeNull()
      expect(lookMediaFromForm(bad).ok).toBe(false)
      if (typeof bad === 'string') {
        expect(lookOf({ bookingMedia: bad })).toBeNull()
        const forged = renderBookingLook({ accent: null, background: null, backgroundImageKey: null, media: bad })
        expect(forged.css + forged.backdrop).toBe('')
      }
    }
    expect(lookMediaFromForm('')).toEqual({ ok: true, patch: { bookingMedia: null } })
  })

  it('previews adding or clearing a background without mutating the saved look', () => {
    const saved = { ...uploads, bookingMedia: 'photo-01', bookingAccent: '#112233', bookingBackground: '#778899' }
    const preview = (query: string) => previewLook(saved, new URLSearchParams(query))
    expect(preview('media=video-02')?.media).toBe('video-02')
    expect(preview('media=invalid')?.media).toBe('photo-01')
    expect(renderBookingLook(preview('media=')).backdrop).toContain(uploads.bookingVideoKey)
    expect(preview('preset=ribbon')).toMatchObject({ preset: 'ribbon', media: 'photo-01', accent: null, background: null })
    expect(preview('accent=&background=')).toMatchObject({ accent: null, background: null })
    expect(preview('')).toMatchObject({ media: 'photo-01', accent: '#112233', background: '#778899' })
  })
})
