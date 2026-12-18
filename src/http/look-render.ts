/**
 * How a booking page wears its owner's look — ONE place, used by every
 * booking-flow page through `shellHead` (pages/booking.ts): the booking
 * page, its `?embed=1` copy inside a customer's iframe or launcher panel,
 * confirm, booked, and the guest's manage pages. Anything that shows a
 * booking page therefore shows the same look, video and welcome text
 * without knowing any of this.
 *
 * `renderBookingLook` returns four pieces of fixed-shape output:
 *   css      a second stylesheet, after the base one
 *   preloads `<link rel=preload>` for the look's font files (same origin)
 *   backdrop the full-screen layer behind the card: a ready-made look's
 *            art and/or the background video
 *   intro    the owner's logo and welcome text, first thing in the card
 *
 * Security. Everything here is built from validated values only:
 *   - colours are re-checked `#rrggbb` (`parseHexColor`), and every derived
 *     colour is computed from one;
 *   - a ready-made look and a font are looked up by id in fixed lists
 *     (core/domain/look-presets.ts) — the id itself is never printed;
 *   - image and video URLs come from checked storage keys or a fixed catalogue;
 *   - the headline and note are the only free text, and they are escaped
 *     and placed in HTML text content only — never in CSS or an attribute.
 * No look can add a request to another origin: fonts, images and video
 * are all served from this deployment.
 *
 * Readability. A ready-made look pins its own palette (it does not follow
 * the visitor's dark mode). The accent used as TEXT is stepped toward the
 * look's ink until it reads at 4.5:1 on the card, its panels and its tint.
 * A glass card is only as see-through as its text can afford: over the
 * look's own art the designed opacity holds; over a photo or a video —
 * where the backdrop could be anything from black to white — the card is
 * made more opaque until ink and secondary text reach 4.5:1 either way.
 *
 * Motion. Art animations stop under `prefers-reduced-motion`. The video
 * element carries no source: a small script starts it only when the
 * visitor has not asked for reduced motion or reduced data — otherwise,
 * and with scripts off, the photo, colour or art underneath is the page.
 */

import {
  accentPalette,
  backgroundImageUrl,
  contrastRatio,
  lookLogoUrl,
  lookVideoUrl,
  mixHex,
  over,
  parseHexColor,
  readableOnAll,
  rgba,
  type BookingLook,
} from '../core/domain/booking-look.js'
import { lookMedia } from '../core/domain/look-media.js'
import { tintedPreset } from '../core/domain/art-tint.js'
import { LOOK_KEYFRAMES, LOOK_PRESETS, lookArtCss, lookCorners, lookFont, lookPreset, type LookFont, type LookPreset } from '../core/domain/look-presets.js'

const LATIN =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/**
 * `@font-face` for a pairing's own files. `swap`, unlike the base faces'
 * `optional`: the owner chose this face, so it must appear even on a cold
 * cache; the files are preloaded, so the swap is rarely seen.
 */
export function lookFontFaces(font: LookFont): string {
  return font.faces
    .map(
      (f) =>
        `@font-face{font-family:"${f.family}";font-style:normal;font-weight:${f.weight};font-display:swap;` +
        `src:url(/fonts/${f.file}) format("woff2");unicode-range:${LATIN}}`,
    )
    .join('')
}

function fontRules(font: LookFont): string {
  const vars = `--pu-font-display:${font.display}` + (font.body ? `;--pu-font-ui:${font.body}` : '')
  return (
    lookFontFaces(font) +
    `:root{${vars}}` +
    `h1,h2,h3,.pu-host-name,.pu-look-headline{font-weight:${font.displayWeight}${font.tracking ? `;letter-spacing:${font.tracking}` : ''}}` +
    (font.h1 ? `.pu-event-header h1{font-size:${font.h1}}` : '') +
    (font.h2 ? `h2{font-size:${font.h2}}` : '') +
    (font.nameSize ? `.pu-host-name{font-size:${font.nameSize}}` : '')
  )
}

/** The two extremes a photo or a video can put behind the card. */
const ANY_BACKDROP = ['#000000', '#ffffff']

export interface PresetTheme {
  /** The card's opacity actually used. */
  alpha: number
  /** What the card and its inner panels can end up looking like, over each backdrop colour. */
  cardSurfaces: string[]
  raisedSurfaces: string[]
  fill: string
  fillHover: string
  onFill: string
  /** The accent as text. */
  text: string
  tint: string
  danger: string
  dangerTint: string
  warn: string
  warnTint: string
  success: string
  successTint: string
}

/**
 * A ready-made look's colours, worked out for what is actually behind the
 * card. `backdrops` are the colours that can show through a glass card;
 * `accent` is the owner's override, or the look's own.
 */
export function presetTheme(preset: LookPreset, accent: string, backdrops: string[]): PresetTheme {
  const under = backdrops.length > 0 ? backdrops : [preset.art.base]
  const surfacesAt = (alpha: number) => {
    const card = under.map((b) => over(preset.card, alpha, b))
    const raised = card.map((c) => over(preset.raised, preset.raisedAlpha, c))
    return { card, raised }
  }
  const reads = (alpha: number): boolean => {
    const { card, raised } = surfacesAt(alpha)
    return [...card, ...raised].every((s) => contrastRatio(preset.ink, s) >= 4.5 && contrastRatio(preset.soft, s) >= 4.5)
  }
  // The designed opacity if text reads at it; otherwise the first step up that does. Opaque always reads.
  let alpha = preset.cardAlpha
  while (alpha < 1 && !reads(alpha)) alpha = Math.min(1, Math.round((alpha + 0.02) * 100) / 100)
  const { card, raised } = surfacesAt(alpha)

  const dark = preset.scheme === 'dark'
  const base = accentPalette(accent)
  const tint = mixHex(preset.card, accent, dark ? 0.24 : 0.1)
  const on = [...card, ...raised, preset.sunken]
  const status = (hex: string, wash: string, amount: number) => {
    const bg = mixHex(preset.card, wash, amount)
    return { text: readableOnAll(hex, [...on, bg], preset.ink), bg }
  }
  const danger = status(dark ? '#ff6b5b' : '#d92d20', '#d92d20', dark ? 0.25 : 0.1)
  const warn = status(dark ? '#fbbf24' : '#92400e', '#f5a623', dark ? 0.2 : 0.18)
  const success = status(dark ? '#1fc16b' : '#0e7c4c', '#1fc16b', dark ? 0.2 : 0.14)
  return {
    alpha,
    cardSurfaces: card,
    raisedSurfaces: raised,
    fill: base.fill,
    fillHover: base.fillHover,
    onFill: base.onFill,
    text: readableOnAll(accent, [...on, tint], preset.ink),
    tint,
    danger: danger.text,
    dangerTint: danger.bg,
    warn: warn.text,
    warnTint: warn.bg,
    success: success.text,
    successTint: success.bg,
  }
}

/** The token block a ready-made look pins, the same in both of the visitor's colour schemes. */
function presetTokens(p: LookPreset, t: PresetTheme): string {
  const dark = p.scheme === 'dark'
  return [
    `color-scheme:${p.scheme}`,
    `--pu-paper:${p.card}`,
    `--pu-paper-dim:${p.sunken}`,
    `--pu-line:${p.line}`,
    `--pu-ink-950:${p.ink}`,
    `--pu-ink-900:${mixHex(p.ink, p.card, 0.06)}`,
    `--pu-ink-700:${mixHex(p.ink, p.card, 0.2)}`,
    `--pu-ink-500:${p.soft}`,
    `--pu-green-700:${t.text}`,
    `--pu-green-800:${t.text}`,
    `--pu-green-tint:${t.tint}`,
    `--pu-green-fill:${t.fill}`,
    `--pu-green-fill-hover:${t.fillHover}`,
    `--pu-text-on-accent:${t.onFill}`,
    `--pu-danger-text:${t.danger}`,
    `--pu-danger-tint:${t.dangerTint}`,
    `--pu-warn-text:${t.warn}`,
    `--pu-warn-tint:${t.warnTint}`,
    `--pu-status-success:${t.success}`,
    `--pu-status-success-bg:${t.successTint}`,
    `--pu-shadow-sm:${dark ? '0 1px 2px rgba(0,0,0,.4)' : `0 1px 2px ${rgba(p.ink, 0.06)}`}`,
    '--pu-surface-canvas:transparent',
    `--pu-surface-raised:${rgba(p.raised, p.raisedAlpha)}`,
    `--pu-surface-sunken:${p.sunken}`,
    `--pu-text-muted:${rgba(p.soft, 0.72)}`,
    `--pu-text-disabled:${rgba(p.soft, 0.45)}`,
    `--pu-surface-overlay:${dark ? 'rgba(0,0,0,.6)' : rgba(p.ink, 0.45)}`,
    `--pu-field-border:${mixHex(p.line, p.ink, 0.18)}`,
    `--pu-url-bg:${p.sunken}`,
    `--pu-radius:${p.radius}px`,
    `--pu-radius-lg:${p.radiusLg}px`,
  ].join(';')
}

const BACKDROP_BOX = 'position:fixed;inset:0;z-index:-1;overflow:hidden;pointer-events:none'
const REDUCED_MOTION_ART =
  '@media (prefers-reduced-motion:reduce){.pu-look-bg,.pu-look-bg *,.pu-look-bg::before,.pu-look-bg::after,.pu-look-bg *::before,.pu-look-bg *::after{animation:none!important}}'
const VIDEO_CSS =
  '.pu-look-video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .6s ease}' +
  '.pu-look-video.pu-on{opacity:1}' +
  '@media (prefers-reduced-motion:reduce){.pu-look-video{display:none}}'
const INTRO_CSS =
  '.pu-look-intro{margin:0 0 1.5rem}' +
  '.pu-look-intro-text{padding:0 0 1.5rem;border-bottom:1px solid var(--pu-line)}' +
  '.pu-look-logo{display:block;height:44px;width:auto;max-width:min(240px,70%);object-fit:contain;margin:0 0 1.1rem}' +
  '.pu-look-headline{font-family:var(--pu-font-display);font-weight:600;font-size:clamp(1.5rem,1.1rem + 2vw,2.125rem);line-height:1.12;margin:0 0 .45rem;overflow-wrap:anywhere}' +
  '.pu-look-note{margin:0;color:var(--pu-text-secondary);max-width:38rem;white-space:pre-line;overflow-wrap:anywhere}'

/**
 * Starts the background video, or removes it. No source is in the markup:
 * with reduced motion or reduced data requested — or scripts off — nothing
 * is downloaded and the photo, colour or art underneath is the page.
 */
export const LOOK_VIDEO_SCRIPT =
  '<script>(function(){var v=document.querySelector(".pu-look-video");if(!v)return;var c=navigator.connection||{};' +
  'if(c.saveData||!window.matchMedia||matchMedia("(prefers-reduced-motion: reduce)").matches||matchMedia("(prefers-reduced-data: reduce)").matches){v.parentNode.removeChild(v);return}' +
  'v.muted=true;v.addEventListener("playing",function(){v.className+=" pu-on"});v.src=v.getAttribute("data-src");' +
  'var p=v.play();if(p&&p.catch)p.catch(function(){})})()</script>'

export interface LookRender {
  css: string
  preloads: string
  backdrop: string
  intro: string
}

const EMPTY: LookRender = { css: '', preloads: '', backdrop: '', intro: '' }

/**
 * `welcome` is set by the booking page itself (and so by its embedded
 * copy): the headline and note greet a guest once, above the times — the
 * confirm, booked and manage pages carry the logo only.
 */
export function renderBookingLook(look: BookingLook | null | undefined, opts: { welcome?: boolean } = {}): LookRender {
  if (!look) return EMPTY
  const rules: string[] = []

  const corners = lookCorners(look.corners)
  const chosen = tintedPreset(look)
  // Chosen corners replace the look's own radii and nothing else.
  const preset = chosen && corners ? { ...chosen, radius: corners.radius, radiusLg: corners.radiusLg, radiusCard: corners.radiusCard } : chosen
  const font = lookFont(look.font) ?? (preset ? lookFont(preset.font) : null)
  const accent = parseHexColor(look.accent)
  const background = parseHexColor(look.background)
  // A library choice masks both uploaded layers, including during reduced
  // motion or Save-Data. A photo must never expose a previous upload.
  const media = lookMedia(look.media)
  const image = media ? media.poster : backgroundImageUrl(look.backgroundImageKey)
  const video = look.posterOnly ? null : media ? media.video : lookVideoUrl(look.videoKey)
  const logo = lookLogoUrl(look.logoKey)
  const headline = opts.welcome ? (look.headline ?? '') : ''
  const note = opts.welcome ? (look.note ?? '') : ''
  // What is under the video, and what shows when there is none: photo, else colour, else the look's art.
  const art = preset && !image && !background

  if (font) rules.push(fontRules(font))

  if (preset) {
    const backdrops = [...(video || image ? ANY_BACKDROP : []), ...(image ? [] : background ? [background] : preset.art.colors)]
    const theme = presetTheme(preset, accent ?? preset.accent, backdrops)
    const tokens = presetTokens(preset, theme)
    const glass =
      theme.alpha < 1 && preset.blur > 0
        ? `;-webkit-backdrop-filter:blur(${preset.blur}px) saturate(1.3);backdrop-filter:blur(${preset.blur}px) saturate(1.3)`
        : ''
    rules.push(
      `:root{${tokens}}`,
      `@media (prefers-color-scheme:dark){:root:not([data-theme=light]){${tokens}}}`,
      `:root[data-theme=dark]{${tokens}}`,
      '.pu-btn-danger,.pu-err::before{color:#FFFFFF}',
      '.pu-dot{background:var(--pu-green-fill)}.pu-ring-dot{fill:var(--pu-green-fill)}',
      `body{background:${background ?? preset.art.base}}`,
    )
    if (image) rules.push(`body::before{content:"";position:fixed;inset:0;z-index:-1;background:url("${image}") center/cover no-repeat}`)
    rules.push(
      `.pu-wrap{max-width:min(900px,calc(100% - 1.5rem));margin:clamp(.75rem,4vh,3rem) auto 1.75rem;padding:1.75rem 1.5rem 2.5rem;` +
        `background:${rgba(preset.card, theme.alpha)};border-radius:${preset.radiusCard}px;${preset.cardCss}${glass}}`,
      '@media (max-width:520px){.pu-wrap{padding:1.25rem 1rem 2rem}}',
      `.pu-foot{width:fit-content;max-width:calc(100% - 1.5rem);margin:0 auto 1.5rem;padding:.35rem .9rem;border-radius:99px;background:${preset.card}}`,
    )
    if (art) {
      rules.push(
        `.pu-look-bg{${BACKDROP_BOX};container-type:size;--k:1px}.pu-look-bg i{position:absolute;display:block}`,
        LOOK_KEYFRAMES,
        lookArtCss(preset, '.pu-look-bg'),
        REDUCED_MOTION_ART,
      )
    } else if (video) {
      rules.push(`.pu-look-bg{${BACKDROP_BOX}}`)
    }
  } else {
    if (corners) rules.push(`:root{--pu-radius:${corners.radius}px;--pu-radius-lg:${corners.radiusLg}px}`)
    // No ready-made look: the accent and background rules exactly as they
    // have always been (styles.ts's `bookingLookCss` documents them).
    if (accent) {
      const p = accentPalette(accent)
      const dark =
        `--pu-green-700:${p.dark.text};--pu-green-800:${p.dark.text};--pu-green-tint:${p.dark.tint};` +
        '--pu-status-success:#1FC16B;--pu-status-success-bg:#153A28'
      rules.push(
        `:root{--pu-green-fill:${p.fill};--pu-green-fill-hover:${p.fillHover};--pu-text-on-accent:${p.onFill};` +
          `--pu-green-700:${p.light.text};--pu-green-800:${p.light.text};--pu-green-tint:${p.light.tint};` +
          '--pu-status-success:#0E7C4C;--pu-status-success-bg:#E4F5EC}',
        `@media (prefers-color-scheme:dark){:root:not([data-theme=light]){${dark}}}`,
        `:root[data-theme=dark]{${dark}}`,
        '.pu-btn-danger,.pu-err::before{color:#FFFFFF}',
        '.pu-dot{background:var(--pu-green-fill)}.pu-ring-dot{fill:var(--pu-green-fill)}',
      )
    }
    if (background || image || video) {
      if (background) rules.push(`body{background:${background}}`)
      if (image) {
        rules.push(`body::before{content:"";position:fixed;inset:0;z-index:-1;background:url("${image}") center/cover no-repeat}`)
      }
      rules.push(
        '.pu-wrap{max-width:min(900px,calc(100% - 1.5rem));margin:1.5rem auto;padding:1.5rem 1.25rem 2.5rem;' +
          'background:var(--pu-surface-canvas);border-radius:var(--pu-radius-lg);box-shadow:0 8px 32px rgba(0,0,0,.18)}',
        '.pu-foot{width:fit-content;max-width:calc(100% - 1.5rem);margin:0 auto 1.5rem;padding:.35rem .9rem;' +
          'border-radius:99px;background:var(--pu-surface-canvas)}',
      )
      if (video) rules.push(`.pu-look-bg{${BACKDROP_BOX}}`)
    }
  }
  if (video) rules.push(VIDEO_CSS)
  // booking.css's own radii, which fall back to its defaults when no corners are chosen.
  if (corners) rules.push(`:root{--pu-corner:${corners.radius}px;--pu-corner-lg:${corners.radiusLg}px;--pu-corner-card:${corners.radiusCard}px}`)

  const hasText = headline !== '' || note !== ''
  const intro =
    logo || hasText
      ? `<div class="pu-look-intro${hasText ? ' pu-look-intro-text' : ''}">` +
        (logo ? `<img class="pu-look-logo" src="${logo}" alt="Logo" height="44">` : '') +
        (headline ? `<p class="pu-look-headline">${esc(headline)}</p>` : '') +
        (note ? `<p class="pu-look-note">${esc(note)}</p>` : '') +
        '</div>\n'
      : ''
  if (intro) rules.push(INTRO_CSS)

  const backdrop =
    art || video
      ? `<div class="pu-look-bg" aria-hidden="true">${art ? '<i></i><i></i><i></i>' : ''}` +
        (video
          ? `<video class="pu-look-video" muted loop playsinline autoplay preload="none" tabindex="-1" disablepictureinpicture disableremoteplayback${media ? ` poster="${media.poster}"` : ''} data-src="${video}"></video>`
          : '') +
        `</div>${video ? LOOK_VIDEO_SCRIPT : ''}\n`
      : ''

  const preloads = font
    ? font.faces.map((f) => `<link rel="preload" href="/fonts/${f.file}" as="font" type="font/woff2" crossorigin>\n`).join('')
    : ''

  const css = rules.join('\n')
  // Unreachable by construction (see the header); kept so a future edit
  // that lets free text into the stylesheet cannot close the element.
  return { css: /[<>]/.test(css) ? '' : css, preloads, backdrop, intro }
}

/** The colour the browser's own bar takes: the owner's accent, else a ready-made look's page colour. */
export function lookThemeColor(look: BookingLook | null | undefined): string | null {
  if (!look) return null
  return parseHexColor(look.accent) ?? lookPreset(look.preset)?.art.base ?? null
}

// ---------------------------------------------------------------------------
// The look picker's preview tiles (dashboard only)
// ---------------------------------------------------------------------------

/**
 * One tile per look: its real art in a small box (`--k` scales the line
 * work down) and a miniature card in its real colours, card style and
 * heading face. Art in a tile only moves while the tile is hovered or
 * focused, and never under reduced motion.
 */
export function lookTilesCss(): string {
  const rules: string[] = [
    LOOK_KEYFRAMES,
    '.pu-lt-art{position:absolute;inset:0;overflow:hidden;isolation:isolate;container-type:size;display:block}',
    '.pu-lt-art i{position:absolute;display:block}',
    '.pu-lt:not(:hover):not(:focus-visible) .pu-lt-art,.pu-lt:not(:hover):not(:focus-visible) .pu-lt-art *,' +
      '.pu-lt:not(:hover):not(:focus-visible) .pu-lt-art::before,.pu-lt:not(:hover):not(:focus-visible) .pu-lt-art::after,' +
      '.pu-lt:not(:hover):not(:focus-visible) .pu-lt-art *::before{animation-play-state:paused}',
    '@media (prefers-reduced-motion:reduce){.pu-lt-art,.pu-lt-art *,.pu-lt-art::before,.pu-lt-art::after,.pu-lt-art *::before,.pu-lt-art *::after{animation:none!important}}',
  ]
  const faces = new Set<string>()
  for (const p of LOOK_PRESETS) {
    const font = lookFont(p.font)
    if (font && !faces.has(font.id)) {
      faces.add(font.id)
      rules.push(lookFontFaces(font))
    }
    const t = presetTheme(p, p.accent, p.art.colors)
    rules.push(
      `.pu-lt-art-${p.id}{--k:${p.art.tileK}px}`,
      lookArtCss(p, `.pu-lt-art-${p.id}`),
      `.pu-lt-mock-${p.id}{background:${rgba(p.card, t.alpha)};color:${p.ink};border-radius:${p.radiusCard}px;${p.cardCss};` +
        `--lt-line:${p.line};--lt-fill:${t.fill};--lt-on:${t.onFill};--lt-r:${p.radius}px;--lt-soft:${p.soft}}` +
        `.pu-lt-mock-${p.id} .pu-lt-h{font-family:${font ? font.display : 'inherit'};font-weight:${font ? font.displayWeight : 600}}`,
    )
  }
  for (const f of ['bricolage', 'unbounded', 'fraunces', 'syne', 'instrument', 'sora', 'space']) {
    const font = lookFont(f)
    if (font && !faces.has(font.id)) rules.push(lookFontFaces(font))
  }
  return rules.join('\n')
}
