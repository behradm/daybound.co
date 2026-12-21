import { describe, expect, it } from 'vitest'
import {
  DARK_PAPER,
  LIGHT_PAPER,
  LOOK_PICKER_DEFAULTS,
  TEXT_INK,
  TEXT_WHITE,
  accentPalette,
  backgroundImageUrl,
  bookingLookFor,
  LOOK_CORNERS_ERROR,
  LOOK_FONT_ERROR,
  contrastRatio,
  hexToHsl,
  hexToRgb,
  hslToRgb,
  lookChoiceFromForm,
  lookColorsFromForm,
  lookOf,
  lookTextFromForm,
  lookThemeScheme,
  parseHexColor,
  rgbToHex,
  textOn,
  type BookingLook,
} from '../../src/core/domain/booking-look.js'
import { shellHead, type PageChrome } from '../../src/http/pages/booking.js'
import { bookingLookCss } from '../../src/http/styles.js'

/** The four values the brief names, plus near misses of the same kinds. */
const HOSTILE = [
  'red;}body{display:none',
  '#fff',
  'url(javascript:x)',
  '#12345g',
  '#ffffff;}body{display:none',
  '#ffffff\n',
  ' #ffffff',
  '#fffffff',
  'red',
  'rgb(0,0,0)',
  '',
]

const HASH = 'a'.repeat(64)
const THUMB = `${HASH}-thumb.webp`

describe('colour validation', () => {
  it.each(HOSTILE)('rejects %j', (value) => {
    expect(parseHexColor(value)).toBeNull()
  })

  it('rejects non-strings', () => {
    for (const value of [null, undefined, 0x123456, {}, ['#123456']]) expect(parseHexColor(value)).toBeNull()
  })

  it('accepts exactly # and six hex digits, either case, and stores lower case', () => {
    expect(parseHexColor('#1A73E8')).toBe('#1a73e8')
    expect(parseHexColor('#0e7c4c')).toBe('#0e7c4c')
  })
})

describe('lookOf — re-validated at render', () => {
  it('is null when nothing is set', () => {
    expect(lookOf({})).toBeNull()
    expect(lookOf({ bookingAccent: null, bookingBackground: null, bookingBackgroundImageKey: null })).toBeNull()
    expect(lookOf(null)).toBeNull()
  })

  it('drops any stored value that fails its pattern, as if not set', () => {
    for (const bad of HOSTILE) {
      expect(lookOf({ bookingAccent: bad, bookingBackground: bad })).toBeNull()
    }
    expect(lookOf({ bookingBackgroundImageKey: '../secret.png' })).toBeNull()
    expect(lookOf({ bookingBackgroundImageKey: `${HASH}.jpg` })).toBeNull() // an original, never served
    expect(lookOf({ bookingAccent: '#ABCDEF', bookingBackground: 'red;}', bookingBackgroundImageKey: THUMB })).toEqual({
      accent: '#abcdef',
      background: null,
      backgroundImageKey: THUMB,
    })
  })

  it('builds the image URL only from a thumbnail key, on the media route', () => {
    expect(backgroundImageUrl(THUMB)).toBe(`/avatars/${HASH}-bg.jpg`)
    expect(backgroundImageUrl('javascript:alert(1)')).toBeNull()
    expect(backgroundImageUrl(`${HASH}-thumb.webp") ; x`)).toBeNull()
    expect(backgroundImageUrl(null)).toBeNull()
  })
})

describe('team vs personal precedence', () => {
  const hostLook = { bookingAccent: '#aa0000' }
  const teamLook = { bookingAccent: '#0000aa' }

  it('a personal event type wears its host’s look', () => {
    expect(bookingLookFor({ eventType: { ownerTeamId: null }, host: hostLook, team: teamLook })?.accent).toBe('#aa0000')
  })

  it('a team event type wears its team’s look, never the host’s', () => {
    expect(bookingLookFor({ eventType: { ownerTeamId: 't1' }, host: hostLook, team: teamLook })?.accent).toBe('#0000aa')
    // The team has none: no look at all — not the representative member's.
    expect(bookingLookFor({ eventType: { ownerTeamId: 't1' }, host: hostLook, team: {} })).toBeNull()
    expect(bookingLookFor({ eventType: { ownerTeamId: 't1' }, host: hostLook, team: null })).toBeNull()
  })

  it('no event type (deleted since) → no look', () => {
    expect(bookingLookFor({ eventType: null, host: hostLook, team: teamLook })).toBeNull()
  })
})

describe('contrast', () => {
  it('button text is white on dark accents and near-black on light ones', () => {
    for (const dark of ['#000000', '#0e7c4c', '#1a237e', '#d92d20']) expect(textOn(dark)).toBe(TEXT_WHITE)
    for (const light of ['#ffffff', '#ffd700', '#f5a623', '#7fffd4']) expect(textOn(light)).toBe(TEXT_INK)
  })

  // A sweep over the whole colour cube in steps of 0x33, plus edge cases.
  const sweep: string[] = []
  for (let r = 0; r <= 255; r += 0x33)
    for (let g = 0; g <= 255; g += 0x33)
      for (let b = 0; b <= 255; b += 0x33)
        sweep.push(`#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`)
  sweep.push('#808080', '#777777', '#0e7c4c')

  it(`button text reaches 4.5:1 on every accent (${sweep.length} colours)`, () => {
    for (const accent of sweep) expect(contrastRatio(textOn(accent), accent)).toBeGreaterThanOrEqual(4.5)
  })

  it('accent text reads at 4.5:1 on its tint and the page, in both themes', () => {
    for (const accent of sweep) {
      const p = accentPalette(accent)
      expect(contrastRatio(p.light.text, p.light.tint)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(p.light.text, LIGHT_PAPER)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(p.dark.text, p.dark.tint)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(p.dark.text, DARK_PAPER)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('keeps a readable accent as chosen, and the fill always as chosen', () => {
    const p = accentPalette('#1a237e')
    expect(p.fill).toBe('#1a237e')
    expect(p.light.text).toBe('#1a237e')
    // Navy is unreadable on the dark page: lightened there, same fill.
    expect(p.dark.text).not.toBe('#1a237e')
    // Pale yellow is unreadable as link text: darkened, but the fill stays.
    const y = accentPalette('#ffff00')
    expect(y.fill).toBe('#ffff00')
    expect(y.light.text).not.toBe('#ffff00')
    expect(y.onFill).toBe(TEXT_INK)
  })

  it('hover differs from the fill and keeps the button text at 4.5:1', () => {
    for (const accent of sweep) {
      const p = accentPalette(accent)
      expect(p.fillHover).not.toBe(p.fill)
      expect(contrastRatio(p.onFill, p.fillHover)).toBeGreaterThanOrEqual(4.5)
    }
  })
})

describe('the look stylesheet', () => {
  it('is empty when nothing valid is set', () => {
    expect(bookingLookCss(null)).toBe('')
    expect(bookingLookCss({ accent: null, background: null, backgroundImageKey: null })).toBe('')
  })

  it('never emits a value that fails validation, even from a hand-built look', () => {
    for (const bad of HOSTILE) {
      const look = { accent: bad, background: bad, backgroundImageKey: bad } as BookingLook
      expect(bookingLookCss(look)).toBe('')
    }
    const css = bookingLookCss({ accent: '#123456', background: 'red;}body{display:none', backgroundImageKey: 'x)' })
    expect(css).not.toContain('display:none')
    expect(css).not.toContain('body{background')
    expect(css).not.toContain('url(')
  })

  it('an accent rewrites the green tokens per theme, keeps "Confirmed" green and danger text white', () => {
    const css = bookingLookCss({ accent: '#ffd700', background: null, backgroundImageKey: null })
    expect(css).toContain('--pu-green-fill:#ffd700')
    expect(css).toContain(`--pu-text-on-accent:${TEXT_INK}`)
    expect(css).toContain(':root:not([data-theme=light])')
    expect(css).toContain(':root[data-theme=dark]')
    expect(css).toContain('--pu-status-success:#0E7C4C')
    expect(css).toContain('.pu-btn-danger,.pu-err::before{color:#FFFFFF}')
    // No background set: the layout is untouched.
    expect(css).not.toContain('.pu-wrap')
    expect(css).not.toContain('body{')
  })

  it('a background puts the content on its normal surface, the colour and image around it', () => {
    const css = bookingLookCss({ accent: null, background: '#102030', backgroundImageKey: THUMB })
    expect(css).toContain('body{background:#102030}')
    expect(css).toContain(`url("/avatars/${HASH}-bg.jpg")`)
    expect(css).toContain('.pu-wrap{')
    expect(css).toContain('background:var(--pu-surface-canvas)')
    expect(css).not.toContain('--pu-green')
    expect(css).not.toMatch(/[<>]/)
  })
})

describe('shellHead', () => {
  const chrome: PageChrome = { title: 'Intro · Alice', brandName: 'Punctual', canonical: 'https://x.test/alice/intro' }

  it('is byte-identical when no look is set', () => {
    const plain = shellHead(chrome)
    expect(shellHead({ ...chrome, look: null })).toBe(plain)
    expect(shellHead({ ...chrome, look: { accent: null, background: null, backgroundImageKey: null } })).toBe(plain)
    expect(shellHead({ ...chrome, look: { accent: '#fff', background: 'red', backgroundImageKey: 'x' } as BookingLook })).toBe(plain)
    expect(plain.match(/<style>/g)).toHaveLength(1)
    expect(plain).toContain('<meta name="theme-color" content="#0E7C4C">')
  })

  it('adds one stylesheet after the base one, and the accent as the browser colour', () => {
    const html = shellHead({ ...chrome, look: { accent: '#1a73e8', background: null, backgroundImageKey: null } })
    expect(html.match(/<style>/g)).toHaveLength(2)
    expect(html.indexOf('--pu-green-fill:#1a73e8')).toBeGreaterThan(html.indexOf('</style>'))
    expect(html).toContain('<meta name="theme-color" content="#1a73e8">')
  })

  it('pins the page to the owner’s light or dark, except under a ready-made look, which keeps its own', () => {
    expect(lookThemeScheme(null)).toBeNull()
    expect(lookThemeScheme({ scheme: 'dark' })).toBe('dark')
    expect(lookThemeScheme({ scheme: 'dark', preset: 'sweep' })).toBeNull()
    expect(lookThemeScheme({ preset: 'not-a-look', scheme: 'light' })).toBe('light')
    const look = { accent: null, background: null, backgroundImageKey: null, scheme: 'dark' } as const
    expect(shellHead({ ...chrome, look })).toContain('<html lang="en" data-theme="dark">')
    expect(shellHead({ ...chrome, look: { ...look, preset: 'sweep' } })).toContain('<html lang="en">')
  })
})

describe('colour conversions', () => {
  it('goes between hex, RGB and HSL and back', () => {
    expect(hexToRgb('#1a73e8')).toEqual([26, 115, 232])
    expect(rgbToHex([26, 115.4, 300])).toBe('#1a73ff')
    for (const hex of ['#1a73e8', '#da1249', '#808080', '#000000', '#ffffff', '#f4ecd8']) {
      const [h, s, l] = hexToHsl(hex)
      expect(rgbToHex(hslToRgb(h, s, l))).toBe(hex)
    }
    expect(hexToHsl('#ff0000')).toEqual([0, 1, 0.5])
  })
})

describe('the settings form', () => {
  it.each(HOSTILE.filter((v) => v !== ''))('rejects %j and saves nothing', (bad) => {
    const result = lookColorsFromForm({ accent: bad, background: '#102030' }, {})
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.accent).toBeTruthy()
  })

  it('stores a changed colour in lower case', () => {
    expect(lookColorsFromForm({ accent: '#1A73E8', background: '#102030' }, {})).toEqual({
      ok: true,
      patch: { bookingAccent: '#1a73e8', bookingBackground: '#102030' },
    })
  })

  it('an untouched picker on an unset colour leaves it unset', () => {
    expect(lookColorsFromForm({ ...LOOK_PICKER_DEFAULTS }, {})).toEqual({ ok: true, patch: {} })
    // …but once a colour is set, the default is an ordinary change.
    expect(lookColorsFromForm({ ...LOOK_PICKER_DEFAULTS }, { bookingAccent: '#aa0000' })).toEqual({
      ok: true,
      patch: { bookingAccent: LOOK_PICKER_DEFAULTS.accent },
    })
  })

  it('Remove clears just that colour', () => {
    expect(lookColorsFromForm({ remove: 'accent', accent: '#123456' }, { bookingAccent: '#aa0000' })).toEqual({
      ok: true,
      patch: { bookingAccent: null },
    })
    expect(lookColorsFromForm({ remove: 'background' }, { bookingBackground: '#aa0000' })).toEqual({
      ok: true,
      patch: { bookingBackground: null },
    })
    expect(lookColorsFromForm({ remove: 'everything' }, {})).toEqual({ ok: true, patch: {} })
  })

  it('takes a font, corner style or light/dark only from its list; empty clears it', () => {
    expect(lookChoiceFromForm('font', ' fraunces ')).toEqual({ ok: true, value: 'fraunces' })
    expect(lookChoiceFromForm('corners', '')).toEqual({ ok: true, value: null })
    expect(lookChoiceFromForm('scheme', 'dim')).toMatchObject({ ok: false })
    expect(lookTextFromForm({ font: 'comic', corners: 'jagged', scheme: 'dark' })).toEqual({
      ok: false,
      errors: { font: LOOK_FONT_ERROR, corners: LOOK_CORNERS_ERROR },
    })
    expect(lookTextFromForm({ font: null, scheme: 'light' })).toEqual({
      ok: true,
      patch: { bookingFont: null, bookingScheme: 'light', bookingHeadline: null, bookingNote: null },
    })
  })
})
