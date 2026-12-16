/**
 * The 10 ready-made looks for the booking page, and the font pairings a
 * host or team can choose from.
 *
 * A look is a complete style: a palette for the booking card, a background
 * drawn entirely in CSS and inline SVG (no photo, no video, no file we lack
 * the rights to), a font pairing, and a card style. A stored look is just
 * its id (`users.booking_preset` / `teams.booking_preset`); everything
 * below is fixed text written here, so nothing a customer types can reach
 * the stylesheet through a look.
 *
 * Fonts are the OFL files under assets/fonts/, served from this origin —
 * no font CDN and no third-party request (see styles.ts's header).
 *
 * Background art is written against a container, spelled `&` here and
 * replaced with the real selector where it is used: the full-screen layer
 * behind the booking page, and the small preview tile in Settings. Sizes
 * use container units (cqw/cqh/cqmin/cqmax) and `--k` (one "pixel" of
 * line work: 1px on the page, smaller in a tile), so the same art fits
 * both. Each container has three empty `<i>` children to draw with.
 * Animations move `transform`/`rotate` only, and are switched off under
 * `prefers-reduced-motion` by the renderer.
 *
 * Pure: no Workers imports, so it runs in `test/core`.
 */

// ---------------------------------------------------------------------------
// Fonts
// ---------------------------------------------------------------------------

export interface LookFontFace {
  family: string
  /** File name under /fonts/. */
  file: string
  /** A single weight ("400") or a variable range ("300 700"). */
  weight: string
}

export interface LookFont {
  id: string
  /** Shown in the font picker. */
  name: string
  /** One line for the picker: what it feels like. */
  feel: string
  /** `--pu-font-display` (headings, names). */
  display: string
  /** `--pu-font-ui` (everything else); null keeps the default body face. */
  body: string | null
  /** Heading weight — a face that ships one weight must not be faux-bolded. */
  displayWeight: number
  /** Heading letter-spacing, where the face wants it. */
  tracking?: string
  /** Sizes for a face that reads small (or runs wide) at the defaults: the page title, panel headings, the host's name. */
  h1?: string
  h2?: string
  nameSize?: string
  /** Files the page must load beyond the three default faces. */
  faces: LookFontFace[]
}

const SANS = 'system-ui,-apple-system,"Segoe UI",sans-serif'
const SERIF = 'Georgia,"Times New Roman",serif'
const MONO = 'ui-monospace,SFMono-Regular,Menlo,monospace'

export const LOOK_FONTS: readonly LookFont[] = [
  {
    id: 'space',
    name: 'Space Grotesk',
    feel: 'Technical, a little quirky',
    display: `"Space Grotesk",${SANS}`,
    body: `"Space Grotesk",${SANS}`,
    displayWeight: 600,
    tracking: '-.02em',
    faces: [{ family: 'Space Grotesk', file: 'spacegrotesk-variable.woff2', weight: '300 700' }],
  },
  {
    id: 'bricolage',
    name: 'Bricolage Grotesque',
    feel: 'Friendly, hand-cut',
    display: `"Bricolage Grotesque",${SANS}`,
    body: null,
    displayWeight: 700,
    tracking: '-.02em',
    faces: [{ family: 'Bricolage Grotesque', file: 'bricolagegrotesque-variable.woff2', weight: '200 800' }],
  },
  {
    id: 'unbounded',
    name: 'Unbounded',
    feel: 'Wide, loud, modern',
    display: `"Unbounded",${SANS}`,
    body: null,
    displayWeight: 600,
    tracking: '-.01em',
    h1: '1.5rem',
    h2: '.9375rem',
    nameSize: '.9375rem',
    faces: [{ family: 'Unbounded', file: 'unbounded-variable.woff2', weight: '200 900' }],
  },
  {
    id: 'fraunces',
    name: 'Fraunces',
    feel: 'Soft serif, warm',
    display: `"Fraunces",${SERIF}`,
    body: null,
    displayWeight: 600,
    tracking: '-.01em',
    faces: [{ family: 'Fraunces', file: 'fraunces-variable.woff2', weight: '100 900' }],
  },
  {
    id: 'syne',
    name: 'Syne',
    feel: 'Art-school bold',
    display: `"Syne",${SANS}`,
    body: null,
    displayWeight: 700,
    tracking: '-.01em',
    faces: [{ family: 'Syne', file: 'syne-variable.woff2', weight: '400 800' }],
  },
  {
    id: 'instrument',
    name: 'Instrument Serif',
    feel: 'Elegant, editorial',
    display: `"Instrument Serif",${SERIF}`,
    body: null,
    displayWeight: 400,
    h1: '2.25rem',
    h2: '1.4375rem',
    nameSize: '1.3125rem',
    faces: [{ family: 'Instrument Serif', file: 'instrumentserif-400.woff2', weight: '400' }],
  },
  {
    id: 'sora',
    name: 'Sora',
    feel: 'Clean, geometric',
    display: `"Sora",${SANS}`,
    body: `"Sora",${SANS}`,
    displayWeight: 600,
    tracking: '-.02em',
    faces: [{ family: 'Sora', file: 'sora-variable.woff2', weight: '100 800' }],
  },
  {
    id: 'mono',
    name: 'IBM Plex Mono',
    feel: 'Typewriter, precise',
    display: `"IBM Plex Mono",${MONO}`,
    body: null,
    displayWeight: 600,
    tracking: '-.02em',
    // Already loaded by every page.
    faces: [],
  },
  {
    id: 'inter',
    name: 'Inter',
    feel: 'Neutral, quiet',
    display: `"Inter",${SANS}`,
    body: null,
    displayWeight: 700,
    tracking: '-.02em',
    faces: [],
  },
]

export function lookFont(id: unknown): LookFont | null {
  return typeof id === 'string' ? (LOOK_FONTS.find((f) => f.id === id) ?? null) : null
}

// ---------------------------------------------------------------------------
// Art helpers
// ---------------------------------------------------------------------------

/** An inline SVG as a CSS `url()`. Encoded so the stylesheet never holds `<`, `>` or `#` from it. */
function svgUrl(svg: string): string {
  const encoded = svg
    .replace(/%/g, '%25')
    .replace(/</g, '%3C')
    .replace(/>/g, '%3E')
    .replace(/#/g, '%23')
    .replace(/"/g, "'")
  return `url("data:image/svg+xml,${encoded}")`
}

/** Film grain: fractal noise as specks of `tone` with random opacity. */
function grain(tone: 'dark' | 'light'): string {
  const c = tone === 'dark' ? 0 : 1
  return svgUrl(
    `<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'>` +
      `<feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/>` +
      `<feColorMatrix values='0 0 0 0 ${c} 0 0 0 0 ${c} 0 0 0 0 ${c} .9 0 0 0 -.25'/></filter>` +
      `<rect width='100%' height='100%' filter='url(#n)'/></svg>`,
  )
}

/** One period of a rolling hill, tiled sideways: `d` must start and end at the same height and slope. */
function wave(fill: string, d: string): string {
  return svgUrl(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1200 300' preserveAspectRatio='none'><path d='${d} V300 H0Z' fill='${fill}'/></svg>`,
  )
}

const CONFETTI = svgUrl(
  `<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240' viewBox='0 0 240 240'>` +
    `<circle cx='34' cy='40' r='16' fill='#ff3d57'/>` +
    `<path d='M150 18l22 38h-44z' fill='#2a5cff'/>` +
    `<path d='M24 150q12-18 24 0t24 0 24 0' fill='none' stroke='#141414' stroke-width='5' stroke-linecap='round'/>` +
    `<path d='M176 128a26 26 0 0 1 52 0z' fill='#ffc400'/>` +
    `<path d='M108 96v28M94 110h28' stroke='#00b37a' stroke-width='6' stroke-linecap='round'/>` +
    `<circle cx='196' cy='206' r='11' fill='none' stroke='#ff3d57' stroke-width='5'/>` +
    `<rect x='96' y='188' width='24' height='24' rx='3' fill='#141414' transform='rotate(18 108 200)'/>` +
    `<circle cx='222' cy='70' r='5' fill='#141414'/><circle cx='70' cy='212' r='5' fill='#2a5cff'/>` +
    `</svg>`,
)

const K = (n: number): string => `calc(var(--k)*${n})`
const fill = 'content:"";position:absolute;inset:0'

/** Keyframes shared by every look's art. `rotate`/`transform` only: both run on the compositor. */
export const LOOK_KEYFRAMES =
  '@keyframes pu-lk-drift{from{transform:translate3d(-3%,-2%,0) rotate(0deg) scale(1)}to{transform:translate3d(4%,3%,0) rotate(10deg) scale(1.12)}}' +
  '@keyframes pu-lk-float{from{transform:translate3d(0,0,0)}to{transform:translate3d(4%,-5%,0)}}' +
  '@keyframes pu-lk-spin{to{rotate:360deg}}' +
  '@keyframes pu-lk-slide{to{transform:translate3d(-50%,0,0)}}' +
  `@keyframes pu-lk-pan{to{transform:translate3d(${K(-240)},${K(-240)},0)}}`

// ---------------------------------------------------------------------------
// Looks
// ---------------------------------------------------------------------------

export interface LookPreset {
  id: string
  name: string
  /** One line for the picker. */
  tagline: string
  /** Whether the card is light or dark. A look pins its own scheme: it does not follow the visitor's dark mode. */
  scheme: 'light' | 'dark'
  font: string
  /** Buttons, the chosen time, links. "#rrggbb". */
  accent: string
  /** The card. `cardAlpha` below 1 makes it glass over the art. */
  card: string
  cardAlpha: number
  /** Backdrop blur behind a glass card, px (0 = none). */
  blur: number
  /** Inner panels (calendar, times) and their opacity over the card. */
  raised: string
  raisedAlpha: number
  sunken: string
  ink: string
  /** Secondary text. */
  soft: string
  line: string
  /** Buttons, fields, time slots / inner panels / the card itself — px. */
  radius: number
  radiusLg: number
  radiusCard: number
  /** Extra declarations for the card: border and shadow. Fixed text. */
  cardCss: string
  art: {
    /** Flat colour under the art, also the page colour while it paints. */
    base: string
    /** Every colour the art can put behind the card — the contrast checks composite a glass card over each. */
    colors: string[]
    /** The art, against the container `&`. */
    css: string
    /** `--k` in a preview tile, in px (line work scales down with the tile). */
    tileK: number
  }
}

export const LOOK_PRESETS: readonly LookPreset[] = [
  {
    id: 'aurora',
    name: 'Aurora',
    tagline: 'Northern lights drifting behind dark glass',
    scheme: 'dark',
    font: 'space',
    accent: '#2dffb0',
    card: '#070c15',
    cardAlpha: 0.78,
    blur: 22,
    raised: '#132032',
    raisedAlpha: 0.55,
    sunken: '#04080f',
    ink: '#f1f6f4',
    soft: '#c2d0d4',
    line: '#2a3b47',
    radius: 12,
    radiusLg: 18,
    radiusCard: 24,
    cardCss: 'border:1px solid rgba(255,255,255,.14);box-shadow:0 24px 80px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,255,255,.12)',
    art: {
      base: '#04070d',
      colors: ['#04070d', '#00e5a0', '#0aa6ff', '#b9ff4d', '#00c2c7'],
      tileK: 0.35,
      css:
        '&{background:#04070d}' +
        '&::before{content:"";position:absolute;inset:-30%;opacity:.8;will-change:transform;' +
        'background:radial-gradient(38% 44% at 22% 28%,#00e5a0 0,transparent 68%),' +
        'radial-gradient(42% 50% at 78% 22%,#0aa6ff 0,transparent 70%),' +
        'radial-gradient(46% 46% at 62% 80%,#b9ff4d 0,transparent 70%),' +
        'radial-gradient(30% 36% at 30% 78%,#00c2c7 0,transparent 70%);' +
        'animation:pu-lk-drift 24s ease-in-out infinite alternate}' +
        '& i:nth-child(1){inset:-30%;opacity:.5;will-change:transform;' +
        'background:radial-gradient(30% 60% at 50% 40%,#04070d 0,transparent 70%),radial-gradient(26% 30% at 70% 60%,#0aa6ff 0,transparent 70%);' +
        'animation:pu-lk-drift 31s ease-in-out infinite alternate-reverse}' +
        `&::after{${fill};background:${grain('light')};opacity:.35;mix-blend-mode:soft-light}`,
    },
  },
  {
    id: 'riso',
    name: 'Riso',
    tagline: 'Overprinted ink circles on cream paper',
    scheme: 'light',
    font: 'bricolage',
    accent: '#ff4a1c',
    card: '#fffaf0',
    cardAlpha: 1,
    blur: 0,
    raised: '#ffffff',
    raisedAlpha: 1,
    sunken: '#f6ecd8',
    ink: '#1b1420',
    soft: '#5d5160',
    line: '#dccfb8',
    radius: 10,
    radiusLg: 12,
    radiusCard: 14,
    cardCss: 'border:2px solid #1b1420;box-shadow:8px 8px 0 #1b1420',
    art: {
      base: '#f7ecd6',
      colors: ['#f7ecd6', '#ff4a1c', '#ffc21a', '#2f5bff'],
      tileK: 0.3,
      css:
        '&{background:#f7ecd6}' +
        '& i{border-radius:50%;mix-blend-mode:multiply;will-change:transform;animation:pu-lk-float 16s ease-in-out infinite alternate}' +
        '& i:nth-child(1){width:64cqmax;height:64cqmax;left:-18cqmax;top:-22cqmax;background:#ff4a1c}' +
        '& i:nth-child(2){width:46cqmax;height:46cqmax;right:-12cqmax;top:18cqh;background:#ffc21a;animation-duration:21s;animation-direction:alternate-reverse}' +
        '& i:nth-child(3){width:58cqmax;height:58cqmax;left:22cqw;bottom:-34cqmax;background:#2f5bff;animation-duration:26s}' +
        `&::after{${fill};background:${grain('dark')};opacity:.4;mix-blend-mode:multiply}`,
    },
  },
  {
    id: 'blueprint',
    name: 'Blueprint',
    tagline: 'Drafting grid on cobalt, set in mono',
    scheme: 'light',
    font: 'mono',
    accent: '#0c37c9',
    card: '#fdfdfb',
    cardAlpha: 1,
    blur: 0,
    raised: '#ffffff',
    raisedAlpha: 1,
    sunken: '#eef2ff',
    ink: '#0a1a5c',
    soft: '#4a5a94',
    line: '#c9d3f5',
    radius: 2,
    radiusLg: 4,
    radiusCard: 4,
    cardCss: 'border:1px solid #0c37c9;box-shadow:0 0 0 6px rgba(255,255,255,.2),0 30px 60px rgba(4,18,74,.5)',
    art: {
      base: '#0c37c9',
      colors: ['#0c37c9', '#5f8bff'],
      tileK: 0.3,
      css:
        '&{background:#0c37c9}' +
        '&::after{content:"";position:absolute;inset:-20%;opacity:.55;will-change:transform;' +
        'background:radial-gradient(40% 40% at 30% 25%,#5f8bff 0,transparent 70%);animation:pu-lk-drift 30s ease-in-out infinite alternate}' +
        `&::before{${fill};z-index:1;background-image:` +
        'linear-gradient(rgba(255,255,255,.2) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.2) 1px,transparent 1px),' +
        'linear-gradient(rgba(255,255,255,.08) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.08) 1px,transparent 1px);' +
        `background-size:${K(120)} ${K(120)},${K(120)} ${K(120)},${K(24)} ${K(24)},${K(24)} ${K(24)}}` +
        `& i{z-index:1;border-radius:50%;border:${K(1.5)} dashed rgba(255,255,255,.6)}` +
        '& i:nth-child(1){width:70cqmin;height:70cqmin;right:-18cqmin;top:-20cqmin;animation:pu-lk-spin 140s linear infinite}' +
        '& i:nth-child(2){width:36cqmin;height:36cqmin;left:-10cqmin;bottom:-8cqmin;border-style:solid;border-color:rgba(255,255,255,.4)}' +
        `& i:nth-child(3){width:160cqmax;height:0;border:0;border-top:${K(1.5)} solid rgba(255,255,255,.3);border-radius:0;left:-30cqmax;top:64cqh;transform:rotate(-18deg)}`,
    },
  },
  {
    id: 'noir',
    name: 'Noir',
    tagline: 'Black, halftone dots and one acid-lime sun',
    scheme: 'dark',
    font: 'unbounded',
    accent: '#d6ff3f',
    card: '#0e0e0e',
    cardAlpha: 1,
    blur: 0,
    raised: '#171717',
    raisedAlpha: 1,
    sunken: '#070707',
    ink: '#f4f4ee',
    soft: '#a8a8a0',
    line: '#2c2c2c',
    radius: 0,
    radiusLg: 2,
    radiusCard: 2,
    cardCss: 'border:1px solid #2c2c2c;box-shadow:0 30px 80px rgba(0,0,0,.8)',
    art: {
      base: '#050505',
      colors: ['#050505', '#d6ff3f', '#f2f2ec'],
      tileK: 0.4,
      css:
        '&{background:#050505}' +
        `&::before{${fill};opacity:.6;background-image:radial-gradient(#f2f2ec ${K(1.5)},transparent ${K(2)});background-size:${K(16)} ${K(16)};` +
        '-webkit-mask-image:radial-gradient(75% 65% at 12% 8%,#000 0,transparent 72%);mask-image:radial-gradient(75% 65% at 12% 8%,#000 0,transparent 72%)}' +
        '& i{border-radius:50%;will-change:transform}' +
        '& i:nth-child(1){width:52cqmin;height:52cqmin;right:-14cqmin;bottom:-16cqmin;background:#d6ff3f;animation:pu-lk-float 14s ease-in-out infinite alternate}' +
        `& i:nth-child(2){width:52cqmin;height:52cqmin;right:-5cqmin;bottom:-3cqmin;border:${K(1.5)} solid #f2f2ec;animation:pu-lk-float 19s ease-in-out infinite alternate-reverse}` +
        `& i:nth-child(3){width:26cqmin;height:${K(10)};border-radius:0;background:#d6ff3f;left:6cqw;bottom:9cqh}` +
        `&::after{${fill};background:${grain('light')};opacity:.3;mix-blend-mode:soft-light}`,
    },
  },
  {
    id: 'sorbet',
    name: 'Sorbet',
    tagline: 'Melting pastel mesh under frosted glass',
    scheme: 'light',
    font: 'fraunces',
    accent: '#d92e6b',
    card: '#ffffff',
    cardAlpha: 0.74,
    blur: 24,
    raised: '#ffffff',
    raisedAlpha: 0.7,
    sunken: '#fff1e8',
    ink: '#2a1a2e',
    soft: '#5f4a5e',
    line: '#ecd9d2',
    radius: 14,
    radiusLg: 22,
    radiusCard: 28,
    cardCss: 'border:1px solid rgba(255,255,255,.8);box-shadow:0 20px 60px rgba(180,83,58,.2)',
    art: {
      base: '#ffe6d6',
      colors: ['#ffe6d6', '#ff8f6b', '#ffd76a', '#b9a4ff', '#8fe8c4', '#ff9ccb', '#ffffff'],
      tileK: 0.35,
      css:
        '&{background:#ffe6d6}' +
        '&::before{content:"";position:absolute;inset:-35%;will-change:transform;' +
        'background:radial-gradient(36% 40% at 20% 25%,#ff8f6b 0,transparent 70%),' +
        'radial-gradient(40% 44% at 80% 20%,#ffd76a 0,transparent 70%),' +
        'radial-gradient(42% 46% at 75% 78%,#b9a4ff 0,transparent 70%),' +
        'radial-gradient(40% 40% at 22% 80%,#8fe8c4 0,transparent 70%),' +
        'radial-gradient(30% 30% at 50% 50%,#ff9ccb 0,transparent 70%);' +
        'animation:pu-lk-spin 60s linear infinite}' +
        '& i:nth-child(1){inset:-35%;will-change:transform;' +
        'background:radial-gradient(34% 38% at 60% 30%,rgba(255,255,255,.7) 0,transparent 70%),radial-gradient(30% 34% at 35% 65%,#ffc3a6 0,transparent 70%);' +
        'animation:pu-lk-spin 85s linear infinite reverse}' +
        `&::after{${fill};background:${grain('dark')};opacity:.22;mix-blend-mode:multiply}`,
    },
  },
  {
    id: 'confetti',
    name: 'Confetti',
    tagline: 'Memphis shapes, thick outlines, primary colours',
    scheme: 'light',
    font: 'syne',
    accent: '#2a5cff',
    card: '#ffffff',
    cardAlpha: 1,
    blur: 0,
    raised: '#ffffff',
    raisedAlpha: 1,
    sunken: '#f4f1ea',
    ink: '#141414',
    soft: '#55524c',
    line: '#d9d4c8',
    radius: 12,
    radiusLg: 16,
    radiusCard: 22,
    cardCss: 'border:3px solid #141414;box-shadow:0 8px 0 #141414',
    art: {
      base: '#f4f1ea',
      colors: ['#f4f1ea', '#ff3d57', '#2a5cff', '#ffc400', '#00b37a', '#141414'],
      tileK: 0.4,
      css:
        '&{background:#f4f1ea}' +
        `&::before{content:"";position:absolute;inset:-45% calc(-45% - ${K(240)}) calc(-45% - ${K(240)}) -45%;rotate:-14deg;will-change:transform;` +
        `background:${CONFETTI} 0 0/${K(240)} ${K(240)};animation:pu-lk-pan 50s linear infinite}`,
    },
  },
  {
    id: 'dune',
    name: 'Dune',
    tagline: 'Rolling terracotta dunes at golden hour',
    scheme: 'light',
    font: 'instrument',
    accent: '#c2452d',
    card: '#fff7ea',
    cardAlpha: 1,
    blur: 0,
    raised: '#fffdf8',
    raisedAlpha: 1,
    sunken: '#f8ead4',
    ink: '#3a1620',
    soft: '#7a5a58',
    line: '#ecd8bc',
    radius: 10,
    radiusLg: 14,
    radiusCard: 18,
    cardCss: 'border:1px solid #f0dcc0;box-shadow:0 24px 60px rgba(75,29,44,.35)',
    art: {
      base: '#f08a5d',
      colors: ['#ffd39a', '#ff9e6d', '#e2604a', '#8f2f3a', '#4b1d2c', '#fff1cf'],
      tileK: 0.35,
      css:
        '&{background:linear-gradient(180deg,#ffd39a 0%,#ff9e6d 38%,#e2604a 70%,#8f2f3a 100%)}' +
        '&::before{content:"";position:absolute;width:30cqmin;height:30cqmin;border-radius:50%;right:12cqw;top:10cqh;background:#fff1cf;' +
        'box-shadow:0 0 0 6cqmin rgba(255,241,207,.2),0 0 0 13cqmin rgba(255,241,207,.1)}' +
        '& i{left:0;bottom:0;width:200%;background-repeat:repeat-x;background-position:0 100%;background-size:50% 100%;will-change:transform;animation:pu-lk-slide 70s linear infinite}' +
        `& i:nth-child(1){height:52cqh;background-image:${wave('#c44d3f', 'M0 120C150 40 450 40 600 120S1050 200 1200 120')}}` +
        `& i:nth-child(2){height:38cqh;animation-duration:48s;background-image:${wave('#8a2f3b', 'M0 150C75 90 225 90 300 150S525 210 600 150S825 90 900 150S1125 210 1200 150')}}` +
        `& i:nth-child(3){height:24cqh;animation-duration:34s;background-image:${wave('#4b1d2c', 'M0 110C150 190 450 190 600 110S1050 30 1200 110')}}` +
        `&::after{${fill};background:${grain('dark')};opacity:.25;mix-blend-mode:multiply}`,
    },
  },
  {
    id: 'orbit',
    name: 'Orbit',
    tagline: 'Planets circling in deep indigo space',
    scheme: 'dark',
    font: 'sora',
    accent: '#ff6a3d',
    card: '#100e22',
    cardAlpha: 0.84,
    blur: 18,
    raised: '#1c1838',
    raisedAlpha: 0.7,
    sunken: '#0a0918',
    ink: '#f3f1ff',
    soft: '#bcb8da',
    line: '#322d5a',
    radius: 10,
    radiusLg: 16,
    radiusCard: 20,
    cardCss: 'border:1px solid rgba(255,255,255,.12);box-shadow:0 24px 80px rgba(0,0,0,.6)',
    art: {
      base: '#0a0918',
      colors: ['#0a0918', '#2b1d6e', '#ff6a3d', '#ffd23f', '#7df9ff', '#ffb199'],
      tileK: 0.4,
      css:
        '&{background:#0a0918 radial-gradient(60% 60% at 88% 24%,#2b1d6e 0,#0a0918 70%)}' +
        `&::before{${fill};background-image:radial-gradient(rgba(255,255,255,.8) ${K(1)},transparent ${K(1.5)}),radial-gradient(rgba(255,255,255,.5) ${K(0.8)},transparent ${K(1.3)});` +
        `background-size:${K(190)} ${K(170)},${K(130)} ${K(150)};background-position:0 0,${K(60)} ${K(90)}}` +
        `& i{border-radius:50%;border:${K(1.25)} solid rgba(255,255,255,.18);left:88cqw;top:24cqh;will-change:rotate;animation:pu-lk-spin 38s linear infinite}` +
        '& i:nth-child(1){width:44cqmin;height:44cqmin;margin:-22cqmin 0 0 -22cqmin}' +
        '& i:nth-child(2){width:78cqmin;height:78cqmin;margin:-39cqmin 0 0 -39cqmin;animation-duration:64s;animation-direction:reverse}' +
        '& i:nth-child(3){width:118cqmin;height:118cqmin;margin:-59cqmin 0 0 -59cqmin;animation-duration:96s}' +
        `& i::before{content:"";position:absolute;top:50%;left:${K(-7)};width:${K(14)};height:${K(14)};margin-top:${K(-7)};border-radius:50%;background:#ff6a3d;box-shadow:0 0 ${K(18)} #ff6a3d}` +
        `& i:nth-child(2)::before{left:auto;right:${K(-7)};background:#ffd23f;box-shadow:0 0 ${K(18)} #ffd23f}` +
        `& i:nth-child(3)::before{top:14.6%;left:14.6%;margin:${K(-7)} 0 0 ${K(-7)};background:#7df9ff;box-shadow:0 0 ${K(18)} #7df9ff}` +
        '&::after{content:"";position:absolute;width:16cqmin;height:16cqmin;left:88cqw;top:24cqh;margin:-8cqmin 0 0 -8cqmin;border-radius:50%;' +
        'background:radial-gradient(circle at 35% 30%,#ffb199,#ff5a3c 55%,#7a1f3d)}',
    },
  },
  {
    id: 'poster',
    name: 'Poster',
    tagline: 'Swiss poster: red circle, black bar, hard edges',
    scheme: 'light',
    font: 'inter',
    accent: '#e3170a',
    card: '#ffffff',
    cardAlpha: 1,
    blur: 0,
    raised: '#ffffff',
    raisedAlpha: 1,
    sunken: '#f3f1ea',
    ink: '#141414',
    soft: '#5a5750',
    line: '#cfcbc0',
    radius: 0,
    radiusLg: 0,
    radiusCard: 0,
    cardCss: 'border-top:12px solid #141414;box-shadow:0 18px 40px rgba(20,20,20,.18)',
    art: {
      base: '#eeebe3',
      colors: ['#eeebe3', '#e3170a', '#141414', '#f6c700'],
      tileK: 0.4,
      css:
        '&{background:#eeebe3}' +
        '&::before{content:"";position:absolute;right:8cqw;top:9cqh;width:9cqmin;height:9cqmin;border-radius:50%;background:#f6c700}' +
        '& i:nth-child(1){width:86cqmin;height:86cqmin;border-radius:50%;background:#e3170a;left:-24cqmin;bottom:-30cqmin;will-change:transform;animation:pu-lk-float 20s ease-in-out infinite alternate}' +
        '& i:nth-child(2){width:160cqmax;height:7cqmin;background:#141414;left:-30cqmax;top:20cqh;transform:rotate(-22deg)}' +
        `& i:nth-child(3){width:22cqmin;height:22cqmin;right:6cqw;bottom:8cqh;background:repeating-linear-gradient(90deg,#141414 0 ${K(3)},transparent ${K(3)} ${K(12)})}`,
    },
  },
  {
    id: 'holo',
    name: 'Holo',
    tagline: 'Iridescent foil turning under clear glass',
    scheme: 'light',
    font: 'sora',
    accent: '#17132e',
    card: '#ffffff',
    cardAlpha: 0.7,
    blur: 26,
    raised: '#ffffff',
    raisedAlpha: 0.7,
    sunken: '#f1f0ff',
    ink: '#17132e',
    soft: '#4f4a72',
    line: '#dedbf3',
    radius: 12,
    radiusLg: 18,
    radiusCard: 22,
    cardCss: 'border:1px solid #ffffff;box-shadow:0 18px 50px rgba(107,91,208,.2),inset 0 0 0 1px rgba(255,255,255,.5)',
    art: {
      base: '#e9ecff',
      colors: ['#e9ecff', '#9ff5ea', '#c9b8ff', '#ffc2ef', '#fff2a6', '#a9ffd1', '#a6d4ff', '#ffffff'],
      tileK: 0.35,
      css:
        '&{background:#e9ecff}' +
        '&::before{content:"";position:absolute;inset:-60%;will-change:rotate;' +
        'background:conic-gradient(from 0deg,#9ff5ea,#c9b8ff,#ffc2ef,#fff2a6,#a9ffd1,#a6d4ff,#ffc2ef,#9ff5ea);animation:pu-lk-spin 48s linear infinite}' +
        '& i:nth-child(1){inset:-60%;mix-blend-mode:soft-light;will-change:rotate;' +
        'background:conic-gradient(from 180deg at 40% 60%,rgba(255,255,255,0),rgba(255,255,255,.7),rgba(255,255,255,0) 35%,rgba(255,255,255,.55) 60%,rgba(255,255,255,0) 80%);' +
        'animation:pu-lk-spin 70s linear infinite reverse}' +
        `&::after{${fill};background:${grain('dark')};opacity:.2;mix-blend-mode:multiply}`,
    },
  },
]

export const LOOK_PRESET_IDS: readonly string[] = LOOK_PRESETS.map((p) => p.id)

export function lookPreset(id: unknown): LookPreset | null {
  return typeof id === 'string' ? (LOOK_PRESETS.find((p) => p.id === id) ?? null) : null
}

/** A look's art for one container selector. */
export function lookArtCss(preset: LookPreset, selector: string): string {
  return preset.art.css.replace(/&/g, selector)
}
