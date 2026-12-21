/**
 * The ready-made looks, pure: the presets and their fonts, the colour
 * arithmetic that keeps each card readable, what the shared renderer emits
 * (and what it never can), the welcome text and its escaping, the video
 * signature check, and byte ranges.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  HEADLINE_MAX,
  LOOK_CORNERS_ERROR,
  LOOK_FONT_ERROR,
  LOOK_HEADLINE_ERROR,
  LOOK_NOTE_ERROR,
  LOOK_PRESET_ERROR,
  LOOK_SCHEME_ERROR,
  NOTE_MAX,
  cleanLookText,
  contrastRatio,
  lookForRequest,
  lookOf,
  lookPresetFromForm,
  lookTextFromForm,
  type BookingLook,
} from '../../src/core/domain/booking-look.js'
import { tintArt } from '../../src/core/domain/art-tint.js'
import { LOOK_CORNERS, LOOK_FONTS, LOOK_PRESETS, LOOK_PRESET_IDS, lookFont, lookPreset } from '../../src/core/domain/look-presets.js'
import {
  MAX_VIDEO_BYTES,
  isVideoKey,
  mp4VideoCodecs,
  parseByteRange,
  sniffVideo,
} from '../../src/core/domain/media.js'
import { LOOK_VIDEO_SCRIPT, lookThemeColor, lookTilesCss, presetTheme, renderBookingLook } from '../../src/http/look-render.js'
import { previewLook } from '../../src/http/look-routes.js'
import { lookPanel, lookPickerAssets } from '../../src/http/pages/dashboard.js'
import { shellHead } from '../../src/http/pages/booking.js'
import { bookingLookCss } from '../../src/http/styles.js'
import { mp4, webm } from '../video-fixtures.js'

const FONT_DIR = path.join(import.meta.dirname, '..', '..', 'assets', 'fonts')
const IMAGE_KEY = `${'a'.repeat(64)}-thumb.webp`
const VIDEO_KEY = `${'b'.repeat(64)}-v.mp4`
const AA = 4.5
const INLINE_SVG = /url\("data:image\/svg\+xml,[^"]*"\)/g

/** Every URL a stylesheet or a fragment of markup would make the browser fetch. */
function fetched(text: string): string[] {
  const out: string[] = []
  // An inline SVG is one URL; what is inside it (a filter reference) is not another.
  text = text.replace(INLINE_SVG, (svg) => {
    out.push(svg.slice(5, -2))
    return ''
  })
  for (const m of text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) out.push(m[1]!)
  for (const m of text.matchAll(/\b(?:src|href|data-src|poster)="([^"]*)"/g)) out.push(m[1]!)
  return out
}

describe('the ready-made looks', () => {
  it('keeps the original ids and adds ten distinct designs', () => {
    expect(LOOK_PRESET_IDS).toEqual([
      'fold', 'sweep', 'sawtooth', 'bands', 'ribbon', 'zigzag', 'sunrise', 'midnight', 'prism', 'steps',
      'lagoon', 'eclipse', 'bloom', 'dune', 'aurora', 'vinyl', 'terrazzo', 'canyon', 'blueprint', 'mist',
    ])
    expect(new Set(LOOK_PRESETS.map((p) => p.name)).size).toBe(LOOK_PRESETS.length)
    expect(new Set(LOOK_PRESETS.map((p) => p.accent)).size).toBe(LOOK_PRESETS.length)
    expect(new Set(LOOK_PRESETS.map((p) => p.art.css)).size).toBe(LOOK_PRESETS.length)
  })

  it('defines every paint, pattern and clip inside its own SVG', () => {
    for (const p of LOOK_PRESETS) {
      for (const image of p.art.css.match(INLINE_SVG) ?? []) {
        const svg = decodeURIComponent(image)
        const ids = [...svg.matchAll(/\bid='([^']+)'/g)].map((m) => m[1])
        expect(new Set(ids).size, p.id).toBe(ids.length)
        for (const [, ref] of svg.matchAll(/url\(#([^)]+)\)/g)) expect(ids, p.id).toContain(ref)
      }
    }
  })

  it('have ids and fonts the migration’s CHECK accepts, and a font that exists', () => {
    for (const p of LOOK_PRESETS) {
      expect(p.id).toMatch(/^[a-z0-9-]{1,24}$/)
      expect(lookFont(p.font), p.id).not.toBeNull()
      expect(p.accent).toMatch(/^#[0-9a-f]{6}$/)
    }
    for (const f of LOOK_FONTS) expect(f.id).toMatch(/^[a-z0-9-]{1,24}$/)
    expect(new Set(LOOK_FONTS.map((f) => f.id)).size).toBe(LOOK_FONTS.length)
  })

  it('are not a purple-gradient set: no two share a page colour and a card', () => {
    const signatures = LOOK_PRESETS.map((p) => `${p.art.base}|${p.card}|${p.font}`)
    expect(new Set(signatures).size).toBe(LOOK_PRESETS.length)
    expect(LOOK_PRESETS.some((p) => p.scheme === 'dark')).toBe(true)
    expect(LOOK_PRESETS.some((p) => p.scheme === 'light')).toBe(true)
  })

  it('resolve only by exact id', () => {
    expect(lookPreset('ribbon')?.name).toBe('Ribbon')
    for (const bad of ['', 'RIBBON', ' ribbon', 'ribbon;}', '__proto__', 'constructor', null, undefined, 7, {}]) {
      expect(lookPreset(bad)).toBeNull()
      expect(lookFont(bad)).toBeNull()
    }
  })
})

describe('fonts are self-hosted and licensed', () => {
  it('every font file a look can ask for is in assets/fonts, as woff2', () => {
    for (const font of LOOK_FONTS) {
      for (const face of font.faces) {
        expect(face.file).toMatch(/^[a-z0-9-]+\.woff2$/)
        const file = path.join(FONT_DIR, face.file)
        expect(existsSync(file), face.file).toBe(true)
        // "wOF2"
        expect(String.fromCharCode(...readFileSync(file).subarray(0, 4))).toBe('wOF2')
      }
    }
  })

  it('each family added for the looks ships its OFL licence text', () => {
    const licences = readdirSync(FONT_DIR).filter((f) => f.startsWith('OFL-'))
    for (const family of ['SpaceGrotesk', 'BricolageGrotesque', 'Unbounded', 'Fraunces', 'Syne', 'InstrumentSerif', 'Sora']) {
      expect(licences).toContain(`OFL-${family}.txt`)
      expect(readFileSync(path.join(FONT_DIR, `OFL-${family}.txt`), 'utf8')).toMatch(/SIL Open Font License/i)
    }
  })
})

describe('contrast (WCAG AA on the card)', () => {
  const backdropsOf = (p: (typeof LOOK_PRESETS)[number]) => ({
    art: p.art.colors,
    photoOrVideo: ['#000000', '#ffffff'],
    ownColour: ['#ff00aa'],
  })

  it('body and secondary text read on the card and its panels, over the look’s own art', () => {
    for (const p of LOOK_PRESETS) {
      const t = presetTheme(p, p.accent, p.art.colors)
      // The look is shown as designed: nothing had to be made more opaque.
      expect(t.alpha, `${p.id} designed opacity`).toBe(p.cardAlpha)
      for (const surface of [...t.cardSurfaces, ...t.raisedSurfaces]) {
        expect(contrastRatio(p.ink, surface), `${p.id} ink on ${surface}`).toBeGreaterThanOrEqual(AA)
        expect(contrastRatio(p.soft, surface), `${p.id} soft on ${surface}`).toBeGreaterThanOrEqual(AA)
      }
    }
  })

  it('holds over a photo, a video, or any colour the owner picks — the card turns more opaque if it must', () => {
    for (const p of LOOK_PRESETS) {
      for (const [what, backdrops] of Object.entries(backdropsOf(p))) {
        const t = presetTheme(p, p.accent, backdrops)
        expect(t.alpha).toBeGreaterThanOrEqual(p.cardAlpha)
        expect(t.alpha).toBeLessThanOrEqual(1)
        for (const surface of [...t.cardSurfaces, ...t.raisedSurfaces]) {
          expect(contrastRatio(p.ink, surface), `${p.id}/${what} ink`).toBeGreaterThanOrEqual(AA)
          expect(contrastRatio(p.soft, surface), `${p.id}/${what} soft`).toBeGreaterThanOrEqual(AA)
        }
      }
    }
  })

  it('the accent reads as text, and button text reads on the accent — the look’s own and any override', () => {
    for (const p of LOOK_PRESETS) {
      for (const accent of [p.accent, '#ffffff', '#000000', '#ffee00', '#7a7a7a', '#ff0000', '#1a73e8']) {
        for (const backdrops of Object.values(backdropsOf(p))) {
          const t = presetTheme(p, accent, backdrops)
          expect(contrastRatio(t.onFill, t.fill), `${p.id} ${accent} button`).toBeGreaterThanOrEqual(AA)
          for (const surface of [...t.cardSurfaces, ...t.raisedSurfaces]) {
            expect(contrastRatio(t.text, surface), `${p.id} ${accent} link on ${surface}`).toBeGreaterThanOrEqual(AA)
            expect(contrastRatio(t.danger, surface), `${p.id} error text`).toBeGreaterThanOrEqual(AA)
          }
        }
      }
    }
  })
})

describe('renderBookingLook — the one place a look becomes markup', () => {
  it('no look, or an empty one, changes nothing', () => {
    const empty = { css: '', preloads: '', backdrop: '', intro: '' }
    expect(renderBookingLook(null)).toEqual(empty)
    expect(renderBookingLook(undefined)).toEqual(empty)
    expect(lookOf({})).toBeNull()
    expect(lookOf({ bookingPreset: null, bookingFont: null, bookingHeadline: null })).toBeNull()
    // The page head is then byte-identical to one with no look at all.
    expect(shellHead({ title: 'T', brandName: 'B', look: null })).toBe(shellHead({ title: 'T', brandName: 'B' }))
  })

  it('a colours-only look renders exactly as it did before looks existed', () => {
    const look = lookOf({ bookingAccent: '#112233', bookingBackground: '#445566' })
    expect(look).toEqual({ accent: '#112233', background: '#445566', backgroundImageKey: null })
    const r = renderBookingLook(look)
    expect(r.preloads).toBe('')
    expect(r.backdrop).toBe('')
    expect(r.intro).toBe('')
    expect(r.css).toBe(bookingLookCss(look))
    expect(r.css).not.toContain('pu-look-bg')
    expect(r.css).not.toContain('@font-face')
  })

  it('every look renders: tokens, its art, its font — and a stylesheet that cannot leave its element', () => {
    for (const p of LOOK_PRESETS) {
      const r = renderBookingLook(lookOf({ bookingPreset: p.id }))
      // A fail-closed guard blanks the CSS on any angle bracket; it must never fire for our own art.
      expect(r.css.length, p.id).toBeGreaterThan(1000)
      expect(r.css).not.toMatch(/[<>]/)
      expect(r.css).not.toMatch(/@import|expression\(|javascript:/i)
      expect(r.css).toContain(`--pu-green-fill:${p.accent}`)
      expect(r.css).toContain(`color-scheme:${p.scheme}`)
      expect(r.css).toContain(`body{background:${p.art.base}}`)
      expect(r.css).toContain('.pu-look-bg')
      expect(r.css).toContain(`--pu-font-display:${lookFont(p.font)!.display}`)
      expect(r.backdrop).toContain('<div class="pu-look-bg" aria-hidden="true"><i></i><i></i><i></i></div>')
      expect(r.backdrop).not.toContain('<script')
      expect(r.intro).toBe('')
    }
  })

  it('a look pins its own scheme: the same tokens under the visitor’s dark mode and the theme toggle', () => {
    const r = renderBookingLook(lookOf({ bookingPreset: 'ribbon' }))
    const root = /^:root\{([^}]*)\}$/m.exec(r.css)![1]!
    expect(r.css).toContain(`@media (prefers-color-scheme:dark){:root:not([data-theme=light]){${root}}}`)
    expect(r.css).toContain(`:root[data-theme=dark]{${root}}`)
  })

  it('makes no request to anyone else: every URL is same-origin or inline', () => {
    const looks = [
      ...LOOK_PRESETS.map((p) => lookOf({ bookingPreset: p.id })),
      ...LOOK_FONTS.map((f) => lookOf({ bookingFont: f.id })),
      lookOf({ bookingPreset: 'prism', bookingLogoKey: IMAGE_KEY, bookingVideoKey: VIDEO_KEY, bookingBackgroundImageKey: IMAGE_KEY, bookingHeadline: 'Hi' }),
    ]
    let urls = 0
    for (const look of looks) {
      const r = renderBookingLook(look, { welcome: true })
      for (const url of [...fetched(r.css), ...fetched(r.preloads), ...fetched(r.backdrop), ...fetched(r.intro)]) {
        urls++
        expect(url, url.slice(0, 60)).toMatch(/^(\/fonts\/[a-z0-9-]+\.woff2|\/avatars\/[a-f0-9]{64}-(fit\.webp|bg\.jpg|v\.mp4|v\.webm)|data:image\/svg\+xml[,;])/)
      }
      // Nothing protocol-relative or absolute outside an inline SVG's namespace.
      const all = r.css + r.preloads + r.backdrop + r.intro
      const text = all.replace(INLINE_SVG, '')
      expect(text).not.toMatch(/https?:|\/\/[a-z]/i)
      // Inside an inline SVG the only address is the SVG namespace, which is a name, not a fetch.
      for (const svg of all.match(INLINE_SVG) ?? []) {
        expect(svg.replace("xmlns='http://www.w3.org/2000/svg'", '')).not.toMatch(/https?:|href|%3Cimage|%3Cscript|%3Cuse|foreignObject/i)
      }
      expect(text).not.toMatch(/googleapis|gstatic|fontsource|jsdelivr|unpkg/i)
    }
    expect(urls).toBeGreaterThan(20)
    for (const text of [lookTilesCss(), lookPickerAssets()]) {
      expect(text.replace(INLINE_SVG, '')).not.toMatch(/https?:|googleapis|gstatic/i)
    }
  })

  it.each(['card.css', 'booking.css'])('ships %s with only local guest assets', (name) => {
    const assets = path.join(import.meta.dirname, '..', '..', 'assets')
    const css = readFileSync(path.join(assets, 'daybound', name), 'utf8')
    expect(css).not.toMatch(/@import\b/i)
    for (const ref of fetched(css)) {
      const url = new URL(ref, `https://book.example/daybound/${name}`)
      expect(url.origin).toBe('https://book.example')
      expect(existsSync(path.join(assets, url.pathname)), ref).toBe(true)
    }
  })

  it('the owner’s colours override a look’s, and a background colour replaces its art', () => {
    const accent = renderBookingLook(lookOf({ bookingPreset: 'ribbon', bookingAccent: '#1a73e8' }))
    expect(accent.css).toContain('--pu-green-fill:#1a73e8')
    expect(accent.css).not.toContain('--pu-green-fill:#ff6a1f')
    expect(accent.backdrop).toContain('pu-look-bg')

    const bg = renderBookingLook(lookOf({ bookingPreset: 'ribbon', bookingBackground: '#102030' }))
    expect(bg.css).toContain('body{background:#102030}')
    expect(bg.backdrop).toBe('')
    expect(bg.css).not.toContain('pu-look-bg')
    // The card and font of the look stay.
    expect(bg.css).toContain('Bricolage Grotesque')
  })

  it('a background photo sits over a look’s art; a video sits over both', () => {
    const photo = renderBookingLook(lookOf({ bookingPreset: 'fold', bookingBackgroundImageKey: IMAGE_KEY }))
    expect(photo.css).toContain(`url("/avatars/${'a'.repeat(64)}-bg.jpg")`)
    expect(photo.backdrop).toBe('')

    const video = renderBookingLook(lookOf({ bookingPreset: 'fold', bookingBackgroundImageKey: IMAGE_KEY, bookingVideoKey: VIDEO_KEY }))
    expect(video.css).toContain(`url("/avatars/${'a'.repeat(64)}-bg.jpg")`)
    expect(video.backdrop).toContain('<video')
    expect(video.backdrop).not.toContain('<i>')
  })

  it('a font chosen on its own applies without a look, and overrides a look’s', () => {
    const alone = renderBookingLook(lookOf({ bookingFont: 'fraunces' }))
    expect(alone.css).toContain('font-family:"Fraunces"')
    expect(alone.css).toContain('--pu-font-display:"Fraunces"')
    expect(alone.preloads).toBe('<link rel="preload" href="/fonts/fraunces-variable.woff2" as="font" type="font/woff2" crossorigin>\n')
    const over = renderBookingLook(lookOf({ bookingPreset: 'sawtooth', bookingFont: 'fraunces' }))
    expect(over.css).toContain('--pu-font-display:"Fraunces"')
    expect(over.css).not.toContain('Unbounded')
  })

  it('gives the browser bar the accent, else the look’s page colour', () => {
    expect(lookThemeColor(null)).toBeNull()
    expect(lookThemeColor(lookOf({ bookingPreset: 'sawtooth' }))).toBe(lookPreset('sawtooth')!.art.base)
    expect(lookThemeColor(lookOf({ bookingPreset: 'sawtooth', bookingAccent: '#123456' }))).toBe('#123456')
    expect(lookThemeColor(lookOf({ bookingPreset: 'dune', bookingTint: '#da1249' }))).toBe(tintArt(lookPreset('dune')!.art, '#da1249').base)
    expect(lookThemeColor(lookOf({ bookingPreset: 'dune', bookingTint: '#da1249' }))).not.toBe(lookPreset('dune')!.art.base)
  })
})

describe('stored values that are not valid are ignored, never rendered', () => {
  it('a preset, font, logo or video value that is not one of ours yields no look', () => {
    const hostile = '"}</style><script>alert(1)</script>'
    expect(lookOf({ bookingPreset: hostile })).toBeNull()
    expect(lookOf({ bookingFont: hostile })).toBeNull()
    expect(lookOf({ bookingLogoKey: hostile })).toBeNull()
    expect(lookOf({ bookingLogoKey: 'logo.svg' })).toBeNull()
    expect(lookOf({ bookingVideoKey: hostile })).toBeNull()
    expect(lookOf({ bookingVideoKey: `${'b'.repeat(64)}-v.mov` })).toBeNull()
    expect(lookOf({ bookingVideoKey: `../${'b'.repeat(61)}-v.mp4` })).toBeNull()
    expect(lookOf({ bookingAccent: 'red;}body{display:none' })).toBeNull()
  })

  it('even a look object built by hand cannot put markup in the page', () => {
    const hostile = '"></style><script>alert(1)</script>'
    const r = renderBookingLook(
      {
        accent: hostile,
        background: hostile,
        backgroundImageKey: hostile,
        preset: hostile,
        font: hostile,
        logoKey: hostile,
        videoKey: hostile,
        headline: hostile,
        note: hostile,
      },
      { welcome: true },
    )
    expect(r.css + r.preloads + r.backdrop).not.toContain('alert')
    expect(r.intro).not.toContain('<script')
    expect(r.intro).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })
})

describe('welcome text', () => {
  it('is escaped on render, in the page and in the head', () => {
    const look = lookOf({ bookingHeadline: '<img src=x onerror=alert(1)>', bookingNote: 'Tom & "Jerry" </p><script>x</script>' })
    const r = renderBookingLook(look, { welcome: true })
    expect(r.intro).toContain('<p class="pu-look-headline">&lt;img src=x onerror=alert(1)&gt;</p>')
    expect(r.intro).toContain('Tom &amp; &quot;Jerry&quot; &lt;/p&gt;&lt;script&gt;x&lt;/script&gt;')
    expect(r.intro).not.toMatch(/<img src=x|<script/)
    const head = shellHead({ title: 'T', brandName: 'B', look, welcome: true })
    expect(head).not.toMatch(/<img src=x|<script>x/)
    expect(head).toContain('&lt;img src=x onerror=alert(1)&gt;')
  })

  it('shows on the booking page only; the logo shows on every page of the flow', () => {
    const look = lookOf({ bookingHeadline: 'Hello', bookingNote: 'Note', bookingLogoKey: IMAGE_KEY })
    const booking = shellHead({ title: 'T', brandName: 'B', look, welcome: true })
    const later = shellHead({ title: 'T', brandName: 'B', look })
    expect(booking).toContain('pu-look-headline')
    expect(booking).toContain('pu-look-note')
    expect(later).not.toContain('<p class="pu-look-headline">')
    expect(later).not.toContain('<p class="pu-look-note">')
    for (const page of [booking, later]) {
      expect(page).toContain(`<img class="pu-look-logo" src="/avatars/${'a'.repeat(64)}-fit.webp" alt="Logo" height="44">`)
    }
    // Inside the card, so an embedded page carries it too.
    expect(booking.indexOf('<div class="pu-look-intro')).toBeGreaterThan(booking.indexOf('<main class="pu-wrap'))
  })

  it('is plain text within its limits: 80 and 280 characters, counted as people count them', () => {
    expect(HEADLINE_MAX).toBe(80)
    expect(NOTE_MAX).toBe(280)
    expect(cleanLookText('  Hello there \n', 80, false)).toBe('Hello there')
    expect(cleanLookText('a'.repeat(80), 80, false)).toBe('a'.repeat(80))
    expect(cleanLookText('a'.repeat(81), 80, false)).toBeNull()
    // One emoji is one character, as in SQLite's length().
    expect(cleanLookText('😀'.repeat(80), 80, false)).toBe('😀'.repeat(80))
    expect(cleanLookText('😀'.repeat(81), 80, false)).toBeNull()
    expect(cleanLookText('', 80, false)).toBeNull()
    expect(cleanLookText('   ', 80, false)).toBeNull()
    expect(cleanLookText(7, 80, false)).toBeNull()
    // Control characters never reach the page; a note keeps its line breaks.
    expect(cleanLookText('a\u0000b\u0007c\u001b[31m', 80, false)).not.toMatch(/[\u0000-\u001f\u007f]/)
    expect(cleanLookText('one\r\ntwo\n\n\n\nthree', 280, true)).toBe('one\ntwo\n\nthree')
    expect(cleanLookText('one\ntwo', 80, false)).toBe('one two')
  })

  it('a form saves font, headline and note together or not at all', () => {
    expect(lookTextFromForm({ font: 'syne', headline: ' Hi ', note: 'Line\nTwo' })).toEqual({
      ok: true,
      patch: { bookingFont: 'syne', bookingHeadline: 'Hi', bookingNote: 'Line\nTwo' },
    })
    expect(lookTextFromForm({ font: '', headline: '', note: '  ' })).toEqual({
      ok: true,
      patch: { bookingFont: null, bookingHeadline: null, bookingNote: null },
    })
    expect(lookTextFromForm({ font: 'comic-sans', headline: 'x'.repeat(81), note: 'y'.repeat(281) })).toEqual({
      ok: false,
      errors: { font: LOOK_FONT_ERROR, headline: LOOK_HEADLINE_ERROR, note: LOOK_NOTE_ERROR },
    })
    expect(lookTextFromForm({ font: 'syne', headline: 'x'.repeat(81), note: 'fine' }).ok).toBe(false)
  })
})

describe('corners', () => {
  it('are stored as one of three ids, and anything else counts as not set', () => {
    expect(lookOf({ bookingCorners: 'round' })).toEqual({ accent: null, background: null, backgroundImageKey: null, corners: 'round' })
    for (const bad of ['Round', '12px', '<style>', '']) expect(lookOf({ bookingCorners: bad })).toBeNull()
  })

  it('the form takes an id or empty to clear, refuses anything else, and leaves corners alone when they are not posted', () => {
    expect(lookTextFromForm({ font: '', corners: 'sharp' })).toMatchObject({ ok: true, patch: { bookingCorners: 'sharp' } })
    expect(lookTextFromForm({ font: '', corners: '' })).toMatchObject({ ok: true, patch: { bookingCorners: null } })
    expect(lookTextFromForm({ font: '', corners: '4px' })).toEqual({ ok: false, errors: { corners: LOOK_CORNERS_ERROR } })
    const untouched = lookTextFromForm({ font: '' })
    expect(untouched.ok && 'bookingCorners' in untouched.patch).toBe(false)
  })

  it('set the page’s radii on the standard page', () => {
    for (const c of LOOK_CORNERS) {
      const css = renderBookingLook({ accent: null, background: null, backgroundImageKey: null, corners: c.id }).css
      expect(css).toContain(`:root{--pu-radius:${c.radius}px;--pu-radius-lg:${c.radiusLg}px}`)
      expect(css).toContain(`:root{--pu-corner:${c.radius}px;--pu-corner-lg:${c.radiusLg}px;--pu-corner-card:${c.radiusCard}px}`)
    }
  })

  it('replace a ready-made look’s radii, card included, and nothing else of it', () => {
    const preset = LOOK_PRESETS[0]!
    const plain = renderBookingLook({ accent: null, background: null, backgroundImageKey: null, preset: preset.id }).css
    const round = renderBookingLook({ accent: null, background: null, backgroundImageKey: null, preset: preset.id, corners: 'round' }).css
    expect(plain).toContain(`border-radius:${preset.radiusCard}px`)
    expect(round).toContain('--pu-radius:22px;--pu-radius-lg:24px')
    expect(round).toContain('border-radius:32px')
    expect(round).toContain(':root{--pu-corner:22px;--pu-corner-lg:24px;--pu-corner-card:32px}')
    const shape = /--pu-radius(-lg)?:\d+px|border-radius:\d+px|:root\{--pu-corner[^}]*\}/g
    const rest = (css: string) => css.replace(shape, '').replace(/\n+/g, '\n').trim()
    expect(rest(round)).toBe(rest(plain))
  })
})

describe('light or dark', () => {
  it('is stored as light or dark, and anything else counts as not set', () => {
    expect(lookOf({ bookingScheme: 'dark' })).toEqual({ accent: null, background: null, backgroundImageKey: null, scheme: 'dark' })
    for (const bad of ['Dark', 'auto', '<style>', '']) expect(lookOf({ bookingScheme: bad })).toBeNull()
  })

  it('the form takes light, dark or empty for automatic, refuses anything else, and leaves the style alone when it is not posted', () => {
    expect(lookTextFromForm({ font: '', scheme: 'light' })).toMatchObject({ ok: true, patch: { bookingScheme: 'light' } })
    expect(lookTextFromForm({ font: '', scheme: '' })).toMatchObject({ ok: true, patch: { bookingScheme: null } })
    expect(lookTextFromForm({ font: '', scheme: 'sepia' })).toEqual({ ok: false, errors: { scheme: LOOK_SCHEME_ERROR } })
    const untouched = lookTextFromForm({ font: '' })
    expect(untouched.ok && 'bookingScheme' in untouched.patch).toBe(false)
  })

  it('pins the booking page to it, except under a ready-made look, which keeps its own palette', () => {
    const head = (look: BookingLook) => shellHead({ title: 'Book', brandName: 'Punctual', look, welcome: true })
    const plain = { accent: null, background: null, backgroundImageKey: null }
    expect(head({ ...plain, scheme: 'dark' })).toContain('<html lang="en" data-theme="dark">')
    expect(head({ ...plain, scheme: 'light' })).toContain('<html lang="en" data-theme="light">')
    expect(head({ ...plain, scheme: 'dark', preset: LOOK_PRESET_IDS[0]! })).toContain('<html lang="en">')
  })
})

describe('applying a ready-made look', () => {
  it('sets the id and clears the colour overrides and the artwork’s tint, so the page is the look as its tile showed it', () => {
    for (const id of LOOK_PRESET_IDS) {
      expect(lookPresetFromForm(id)).toEqual({
        ok: true,
        patch: { bookingPreset: id, bookingAccent: null, bookingBackground: null, bookingTint: null },
      })
    }
  })

  it('an empty id removes the look and nothing else', () => {
    for (const none of ['', null, undefined]) expect(lookPresetFromForm(none)).toEqual({ ok: true, patch: { bookingPreset: null } })
  })

  it('refuses an unknown id', () => {
    for (const bad of ['Zigzag', 'zigzag ', 'purple', '<script>', '__proto__', 'a'.repeat(200)]) {
      expect(lookPresetFromForm(bad)).toEqual({ ok: false, error: LOOK_PRESET_ERROR })
    }
  })
})

describe('reduced motion and reduced data', () => {
  it('a look’s art stops under prefers-reduced-motion', () => {
    for (const p of LOOK_PRESETS) {
      const css = renderBookingLook(lookOf({ bookingPreset: p.id })).css
      expect(css, p.id).toContain(
        '@media (prefers-reduced-motion:reduce){.pu-look-bg,.pu-look-bg *,.pu-look-bg::before,.pu-look-bg::after,.pu-look-bg *::before,.pu-look-bg *::after{animation:none!important}}',
      )
      // Any animation it has is on the backdrop, which that rule covers — never on the card.
      for (const m of css.matchAll(/([^{}]+)\{[^{}]*animation:(?!none)[^{}]*\}/g)) {
        expect(m[1], `${p.id}: ${m[1]}`).toMatch(/\.pu-look-bg/)
      }
    }
  })

  it('the picker’s tiles only move on hover or focus, and never under reduced motion', () => {
    const css = lookTilesCss()
    expect(css).not.toMatch(/[<>]/)
    expect(css).toMatch(/@media \(prefers-reduced-motion:reduce\)\{[^}]*animation:none!important/)
    expect(css).toContain('animation-play-state:paused')
  })

  it('the video carries no source in the markup — nothing downloads until the script allows it', () => {
    const r = renderBookingLook(lookOf({ bookingVideoKey: VIDEO_KEY, bookingBackground: '#102030' }))
    const tag = /<video[^>]*>/.exec(r.backdrop)![0]
    expect(tag).not.toMatch(/\ssrc=/)
    expect(tag).not.toContain('<source')
    expect(tag).toContain(`data-src="/avatars/${VIDEO_KEY}"`)
    for (const attr of ['muted', 'loop', 'playsinline', 'autoplay', 'preload="none"']) expect(tag).toContain(` ${attr}`)
    expect(tag).not.toContain('controls')
    // What is under it stays the page: the colour here.
    expect(r.css).toContain('body{background:#102030}')
  })

  it('the script removes the video under reduced motion or Save-Data, before giving it a source', () => {
    expect(LOOK_VIDEO_SCRIPT).toContain('matchMedia("(prefers-reduced-motion: reduce)").matches')
    expect(LOOK_VIDEO_SCRIPT).toContain('saveData')
    expect(LOOK_VIDEO_SCRIPT.indexOf('removeChild')).toBeLessThan(LOOK_VIDEO_SCRIPT.indexOf('v.src='))
    const r = renderBookingLook(lookOf({ bookingVideoKey: VIDEO_KEY }))
    expect(r.backdrop).toContain(LOOK_VIDEO_SCRIPT)
    // And CSS hides it should the preference change after load.
    expect(r.css).toContain('@media (prefers-reduced-motion:reduce){.pu-look-video{display:none}}')
    // Invisible until it is actually playing, so a blocked autoplay shows the fallback, not a black box.
    expect(r.css).toContain('.pu-look-video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0')
  })

  it('a visitor who sent Save-Data: on is not sent the video at all', () => {
    const look = lookOf({ bookingPreset: 'sunrise', bookingVideoKey: VIDEO_KEY, bookingBackgroundImageKey: IMAGE_KEY })!
    const saved = lookForRequest(look, new Headers({ 'Save-Data': 'on' }))!
    expect(saved.videoKey).toBeUndefined()
    expect(saved.backgroundImageKey).toBe(IMAGE_KEY)
    expect(saved.preset).toBe('sunrise')
    const r = renderBookingLook(saved)
    expect(r.backdrop).not.toContain('<video')
    expect(r.backdrop + r.css).not.toContain(VIDEO_KEY)
    expect(r.css).toContain('-bg.jpg')

    expect(lookForRequest(look, new Headers())).toBe(look)
    expect(lookForRequest(look, new Headers({ 'Save-Data': 'off' }))).toBe(look)
    expect(lookForRequest(null, new Headers({ 'Save-Data': 'on' }))).toBeNull()
  })
})

describe('video signature check', () => {
  it('accepts an H.264 MP4 and a WebM by their bytes', () => {
    expect(sniffVideo(mp4('avc1'))).toEqual({ ok: true, container: 'mp4' })
    expect(sniffVideo(mp4('avc3', 'mp42'))).toEqual({ ok: true, container: 'mp4' })
    expect(sniffVideo(webm())).toEqual({ ok: true, container: 'webm' })
    expect(mp4VideoCodecs(mp4('avc1'))).toEqual(['avc1'])
  })

  it('refuses an MP4 whose video is not H.264', () => {
    for (const codec of ['hvc1', 'hev1', 'av01', 'vp09', 'mp4v']) {
      expect(sniffVideo(mp4(codec)), codec).toEqual({ ok: false, reason: 'codec' })
    }
  })

  it('refuses everything that only claims to be a video', () => {
    const text = (s: string) => new TextEncoder().encode(s)
    const cases: Record<string, Uint8Array> = {
      empty: new Uint8Array(0),
      short: new Uint8Array([0x1a, 0x45]),
      html: text('<!doctype html><script>alert(1)</script>'),
      svg: text('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      png: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]),
      // The ftyp box alone: the right first bytes, no video track.
      ftypOnly: mp4('avc1').slice(0, 20),
      // QuickTime, HEIC and AVIF share the box format but are not MP4 video.
      quicktime: mp4('avc1', 'qt  '),
      heic: mp4('avc1', 'heic'),
      avif: mp4('avc1', 'avif'),
      // An audio-only MP4.
      audioOnly: mp4('mp4a', 'isom', 'soun'),
      // EBML that is not WebM (Matroska proper).
      matroska: webm('matroska'),
      // "ftyp" somewhere later in the file is not a signature.
      lateFtyp: new Uint8Array([...text('GIF89a  '), ...mp4('avc1')]),
    }
    for (const [name, bytes] of Object.entries(cases)) {
      expect(sniffVideo(bytes), name).toEqual({ ok: false, reason: 'not_video' })
    }
  })

  it('terminates on boxes that lie about their size', () => {
    const zero = mp4('avc1')
    // A zero-length box after ftyp would loop a naive walker forever.
    const looping = new Uint8Array([...zero.slice(0, 20), 0, 0, 0, 4, 0x6d, 0x6f, 0x6f, 0x76, ...zero.slice(20)])
    expect(sniffVideo(looping).ok).toBe(false)
    const huge = new Uint8Array([...zero.slice(0, 20), 0xff, 0xff, 0xff, 0xff, 0x6d, 0x6f, 0x6f, 0x76, 1, 2, 3])
    expect(sniffVideo(huge)).toEqual({ ok: false, reason: 'not_video' })
  })

  it('caps a video at 20 MB and names its key by content', () => {
    expect(MAX_VIDEO_BYTES).toBe(20 * 1024 * 1024)
    expect(isVideoKey(VIDEO_KEY)).toBe(true)
    expect(isVideoKey(`${'b'.repeat(64)}-v.webm`)).toBe(true)
    for (const bad of [`${'b'.repeat(64)}-v.mov`, `${'B'.repeat(64)}-v.mp4`, `${'b'.repeat(63)}-v.mp4`, `x/${VIDEO_KEY}`, `${VIDEO_KEY}?x`, IMAGE_KEY, null]) {
      expect(isVideoKey(bad)).toBe(false)
    }
  })
})

describe('byte ranges', () => {
  it('reads the forms a player sends', () => {
    expect(parseByteRange('bytes=0-', 100)).toEqual({ kind: 'range', start: 0, end: 99 })
    expect(parseByteRange('bytes=10-19', 100)).toEqual({ kind: 'range', start: 10, end: 19 })
    expect(parseByteRange('bytes=90-500', 100)).toEqual({ kind: 'range', start: 90, end: 99 })
    expect(parseByteRange('bytes=-10', 100)).toEqual({ kind: 'range', start: 90, end: 99 })
    expect(parseByteRange('bytes=-500', 100)).toEqual({ kind: 'range', start: 0, end: 99 })
  })

  it('answers 416 for a range outside the file, and serves the whole file for one it does not understand', () => {
    expect(parseByteRange('bytes=100-', 100)).toEqual({ kind: 'invalid' })
    expect(parseByteRange('bytes=50-10', 100)).toEqual({ kind: 'invalid' })
    expect(parseByteRange('bytes=-0', 100)).toEqual({ kind: 'invalid' })
    for (const odd of [null, undefined, '', 'bytes=-', 'bytes=0-1,5-6', 'items=0-1', 'bytes=a-b']) {
      expect(parseByteRange(odd, 100)).toEqual({ kind: 'none' })
    }
  })
})

describe('the picker’s live preview', () => {
  const stored = { bookingPreset: 'ribbon', bookingAccent: '#112233', bookingHeadline: 'Saved' }
  const q = (s: string) => new URLSearchParams(s)

  it('lays unsaved choices over the stored look', () => {
    expect(previewLook(stored, q(''))).toEqual(lookOf(stored))
    expect(previewLook(stored, q('preset=sawtooth'))?.preset).toBe('sawtooth')
    expect(previewLook(stored, q('preset='))?.preset).toBeUndefined()
    expect(previewLook(stored, q('accent=%23abcdef'))?.accent).toBe('#abcdef')
    expect(previewLook(stored, q('font=sora'))?.font).toBe('sora')
    expect(previewLook(stored, q('headline=Draft&note=More'))).toMatchObject({ headline: 'Draft', note: 'More' })
  })

  it('validates each override the same way a save would', () => {
    expect(previewLook(stored, q('preset=evil%22%7D'))?.preset).toBeUndefined()
    expect(previewLook(stored, q('accent=red'))?.accent).toBe('#112233')
    expect(previewLook(stored, q('font=%3Cscript%3E'))?.font).toBeUndefined()
    expect(previewLook(stored, q(`headline=${'x'.repeat(81)}`))?.headline).toBeUndefined()
    const hostile = previewLook(stored, q('headline=%3Cscript%3Ealert(1)%3C%2Fscript%3E'))
    expect(renderBookingLook(hostile, { welcome: true }).intro).not.toContain('<script')
  })
})

describe('the look picker panel', () => {
  const panel = (fields = {}, errors = {}) =>
    lookPanel({ csrf: 'tok', action: '/dashboard/settings/look', fields, errors, suffix: '' })

  it('shows one tile per design, each a one-click form button, plus the plain page', () => {
    const html = panel()
    for (const p of LOOK_PRESETS) {
      expect(html).toContain(`name="preset" value="${p.id}"`)
      expect(html).toContain(p.name)
    }
    expect(html.match(/name="preset" value="[a-z]+"/g)).toHaveLength(LOOK_PRESETS.length)
    expect(html).toContain('name="preset" value=""')
    expect(html).toContain('action="/dashboard/settings/look/preset"')
    expect(html).toContain('<iframe')
    expect(html).toContain('/dashboard/settings/look/preview')
  })

  it('includes an atomic design save, original media, colour pairs and visual type choices', () => {
    const html = panel({ bookingMedia: 'video-04' })
    expect(html).toContain('action="/dashboard/settings/look/design"')
    expect(html.match(/name="media" value="photo-\d+"/g)).toHaveLength(10)
    expect(html.match(/name="media" value="video-\d+"/g)).toHaveLength(5)
    expect(html).toContain('name="media" value="video-04" aria-pressed="true"')
    expect(html.match(/data-ink="/g)).toHaveLength(6)
    expect(html).toContain('aria-label="Accent colour hex code"')
    expect(html).toContain('aria-label="Background colour hex code"')
    for (const font of LOOK_FONTS) expect(html).toContain(`data-font-choice="${font.id}"`)
  })

  it('marks the look in use', () => {
    const html = panel({ bookingPreset: 'prism' })
    const inUse = (h: string) => h.match(/name="preset" value="[a-z]*" aria-pressed="true"/g)
    expect(inUse(html)).toEqual(['name="preset" value="prism" aria-pressed="true"'])
    expect(inUse(panel())).toEqual(['name="preset" value="" aria-pressed="true"']) // the plain page
  })

  it('has video, logo, font and welcome text controls, each posting with the CSRF token', () => {
    const html = panel()
    for (const action of ['video', 'logo', 'text', 'preset']) expect(html).toContain(`action="/dashboard/settings/look/${action}"`)
    expect(html).toContain('accept="video/mp4,video/webm"')
    expect(html).toContain('accept="image/png,image/jpeg,image/webp"')
    expect(html).not.toContain('svg+xml"')
    expect(html).toContain(`maxlength="${HEADLINE_MAX}"`)
    expect(html).toContain(`maxlength="${NOTE_MAX}"`)
    for (const f of LOOK_FONTS) expect(html).toContain(`value="${f.id}"`)
    const forms = html.match(/<form /g)!.length
    expect(html.match(/name="csrf" value="tok"/g)).toHaveLength(forms)
  })

  it('escapes the stored welcome text back into its fields', () => {
    const html = panel({ bookingHeadline: '"><script>alert(1)</script>', bookingNote: '</textarea><script>alert(2)</script>' })
    expect(html).not.toContain('<script>alert')
    expect(html).toContain('&lt;/textarea&gt;')
  })

  it('offers remove only for what is set', () => {
    expect(panel()).not.toContain('/look/video/delete')
    expect(panel()).not.toContain('/look/logo/delete')
    const set = panel({ bookingVideoKey: VIDEO_KEY, bookingLogoKey: IMAGE_KEY })
    expect(set).toContain('action="/dashboard/settings/look/video/delete"')
    expect(set).toContain('action="/dashboard/settings/look/logo/delete"')
  })

  it('a team’s panel posts to the team’s routes with its own field ids', () => {
    const html = lookPanel({ csrf: 'tok', action: '/dashboard/teams/team_1/look', fields: {}, errors: {}, suffix: '-team_1' })
    expect(html).toContain('action="/dashboard/teams/team_1/look/preset"')
    expect(html).toContain('/dashboard/teams/team_1/look/preview')
    expect(html).not.toContain('/dashboard/settings/look')
  })
})
