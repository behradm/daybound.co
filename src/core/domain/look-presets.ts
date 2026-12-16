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

// The palette every look draws from: saturated hues that blend into each
// other, on a calm off-white (or near-black) frame — the same family of
// colour as the Daybound homepage artwork, so the two sit together.
const BLUE = '#2a6dff'
const CYAN = '#1fd0ff'
const MAGENTA = '#f21ad6'
const VIOLET = '#7a35ff'
const ORANGE = '#ff8a3a'
const YELLOW = '#ffd21a'
const PAPER = '#eeedea'
const NIGHT = '#17171b'

/** A linear gradient for an inline SVG; coordinates are fractions of the shape's own box. */
function lg(id: string, x1: number, y1: number, x2: number, y2: number, ...stops: string[]): string {
  const step = stops.length > 1 ? 1 / (stops.length - 1) : 1
  return (
    `<linearGradient id='${id}' x1='${x1}' y1='${y1}' x2='${x2}' y2='${y2}'>` +
    stops
      .map((s, i) => {
        const [color, opacity] = s.split('/')
        return `<stop offset='${Math.round(i * step * 100) / 100}' stop-color='${color}'${opacity ? ` stop-opacity='${opacity}'` : ''}/>`
      })
      .join('') +
    `</linearGradient>`
  )
}

/** The skewed canvas most looks print on: a parallelogram with a wide frame around it. */
const SKEW = 'M70 150 L1530 50 V850 L70 950Z'

/**
 * One look's artwork: shapes drawn in a 1600×1000 box and clipped to a
 * canvas, on a flat frame. It covers its container and is cropped, never
 * stretched, so a phone shows the middle of it.
 */
function poster(frame: string, defs: string, body: string, clip = SKEW): string {
  return svgUrl(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1600 1000' preserveAspectRatio='xMidYMid slice'>` +
      `<defs>${defs}<clipPath id='c'><path d='${clip}'/></clipPath></defs>` +
      `<rect width='1600' height='1000' fill='${frame}'/><g clip-path='url(#c)'>${body}</g></svg>`,
  )
}

const K = (n: number): string => `calc(var(--k)*${n})`
const fill = 'content:"";position:absolute;inset:0'

/** Keyframes shared by every look's art. `rotate`/`transform` only: both run on the compositor. */
export const LOOK_KEYFRAMES =
  '@keyframes pu-lk-breathe{from{transform:translate3d(-1%,-.8%,0) scale(1.02)}to{transform:translate3d(1%,.8%,0) scale(1.06)}}' +
  '@keyframes pu-lk-spin{to{rotate:360deg}}' +
  `@keyframes pu-lk-pan{to{transform:translate3d(${K(-320)},0,0)}}`

/** The art rules for a poster: the frame colour, and the artwork drifting very slowly over it. */
function posterArt(frame: string, svg: string, seconds: number, extra = ''): string {
  return (
    `&{background:${frame}}` +
    `&::before{content:"";position:absolute;inset:-4%;will-change:transform;background:${svg} center/cover no-repeat;` +
    `animation:pu-lk-breathe ${seconds}s ease-in-out infinite alternate}` +
    extra
  )
}

const PAPER_GRAIN = `&::after{${fill};background:${grain('dark')};opacity:.16;mix-blend-mode:multiply}`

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

type LookSpec = Pick<LookPreset, 'id' | 'name' | 'tagline' | 'font' | 'accent' | 'art'> & Partial<LookPreset>

/** A white card with crisp near-black text: the calm frame the colour sits around. */
const onPaper = (spec: LookSpec): LookPreset => ({
  scheme: 'light',
  card: '#ffffff',
  cardAlpha: 1,
  blur: 0,
  raised: '#ffffff',
  raisedAlpha: 1,
  sunken: '#f3f2ef',
  ink: '#111114',
  soft: '#55555c',
  line: '#e3e1dc',
  radius: 10,
  radiusLg: 14,
  radiusCard: 20,
  cardCss: 'box-shadow:0 24px 70px rgba(20,20,30,.2)',
  ...spec,
})

const onNight = (spec: LookSpec): LookPreset => ({
  scheme: 'dark',
  card: '#141418',
  cardAlpha: 1,
  blur: 0,
  raised: '#1e1e25',
  raisedAlpha: 1,
  sunken: '#0c0c0f',
  ink: '#f6f6f2',
  soft: '#bdbdc7',
  line: '#30303a',
  radius: 10,
  radiusLg: 14,
  radiusCard: 20,
  cardCss: 'border:1px solid rgba(255,255,255,.12);box-shadow:0 30px 90px rgba(0,0,0,.55)',
  ...spec,
})

const HUES = [BLUE, CYAN, MAGENTA, VIOLET, ORANGE, YELLOW]

export const LOOK_PRESETS: readonly LookPreset[] = [
  onPaper({
    id: 'fold',
    name: 'Fold',
    tagline: 'Blue sky, an orange dome and a yellow slope fading to paper',
    font: 'space',
    accent: '#1f5eff',
    radiusCard: 22,
    art: {
      base: PAPER,
      colors: [PAPER, ...HUES],
      tileK: 0.3,
      css: posterArt(
        PAPER,
        poster(
          PAPER,
          lg('a', 0, 0, 1, 1, BLUE, CYAN) + lg('b', 0, 0, 1, 0, MAGENTA, ORANGE) + lg('d', 0, 0, 1, 1, ORANGE, YELLOW) + lg('e', 0, 0, 1, 0, YELLOW, '#fbe9b0', PAPER),
          `<rect width='1600' height='1000' fill='url(#a)'/>` +
            `<circle cx='1290' cy='650' r='430' fill='url(#b)'/>` +
            `<path d='M250 640 Q330 440 500 520 L1700 1080 H250Z' fill='url(#d)'/>` +
            `<path d='M0 500 L1600 1120 H0Z' fill='url(#e)'/>`,
        ),
        22,
        PAPER_GRAIN,
      ),
    },
  }),
  onPaper({
    id: 'sweep',
    name: 'Sweep',
    tagline: 'One pale arc sweeping across hot magenta',
    font: 'fraunces',
    accent: '#c81fbb',
    radius: 14,
    radiusLg: 18,
    radiusCard: 28,
    card: '#fffdfb',
    cardCss: 'box-shadow:0 30px 80px rgba(120,20,110,.22)',
    art: {
      base: PAPER,
      colors: [PAPER, ...HUES],
      tileK: 0.3,
      css: posterArt(
        PAPER,
        poster(
          PAPER,
          lg('a', 0, 0, 1, 1, '#ff5be6', MAGENTA, VIOLET) + lg('b', 0, 1, 1, 0, '#ff9ad0', '#f3d9ee', PAPER) + lg('d', 0, 0, 1, 1, BLUE, VIOLET, `${MAGENTA}/0`) + lg('e', 0, 0, 1, 1, YELLOW, ORANGE),
          `<rect width='1600' height='1000' fill='url(#a)'/>` +
            `<path d='M0 0 H1600 V140 Q1380 640 0 700Z' fill='url(#b)'/>` +
            `<path d='M0 700 L1300 1000 H0Z' fill='url(#d)'/>` +
            `<path d='M0 700 L430 1000 H0Z' fill='url(#e)'/>`,
        ),
        26,
      ),
    },
  }),
  onPaper({
    id: 'sawtooth',
    name: 'Sawtooth',
    tagline: 'Violet into orange, cut with a saw-tooth edge',
    font: 'unbounded',
    accent: '#7a2cff',
    radius: 0,
    radiusLg: 0,
    radiusCard: 0,
    cardCss: 'border:2px solid #111114;box-shadow:10px 10px 0 #111114',
    art: {
      base: PAPER,
      colors: [PAPER, ...HUES],
      tileK: 0.3,
      css: posterArt(
        PAPER,
        poster(
          PAPER,
          lg('a', 0, 0, 0, 1, VIOLET, MAGENTA, '#ff7a6b', ORANGE, YELLOW) + lg('b', 0, 0, 1, 1, '#6a35ff', VIOLET) + lg('d', 0, 0, 1, 0, MAGENTA, '#ff4fe9'),
          `<rect width='1600' height='1000' fill='url(#a)'/>` +
            `<path d='M70 60 H1530 V560 Q760 760 70 300Z' fill='url(#b)'/>` +
            `<path d='M560 60 H1530 V470 Q980 560 560 220Z' fill='url(#d)'/>` +
            `<path d='M1050 60 H1530 V330 Q1250 320 1050 180Z' fill='url(#b)' opacity='.85'/>`,
          'M70 300 L560 110 V300 L1050 110 V300 L1530 110 V700 L1050 890 V700 L560 890 V700 L70 890Z',
        ),
        24,
      ),
    },
  }),
  onPaper({
    id: 'bands',
    name: 'Bands',
    tagline: 'Diagonal bands of soft colour sliding past each other',
    font: 'syne',
    accent: '#e0249a',
    radius: 99,
    radiusLg: 22,
    radiusCard: 30,
    cardCss: 'box-shadow:0 0 0 1px rgba(17,17,20,.08),0 28px 80px rgba(60,20,120,.22)',
    art: {
      base: PAPER,
      colors: [PAPER, ...HUES],
      tileK: 0.3,
      css: posterArt(
        PAPER,
        poster(
          PAPER,
          lg('a', 0, 0, 1, 0, CYAN, BLUE, MAGENTA, '#f6d6f1', PAPER) +
            lg('b', 0, 0, 1, 0, MAGENTA, '#f4c9ee', PAPER, '#fbe7a6', YELLOW) +
            lg('d', 0, 0, 1, 0, VIOLET, MAGENTA, PAPER, '#f2c4ec', MAGENTA) +
            lg('e', 0, 0, 1, 0, PAPER, '#f9d4f3', MAGENTA, ORANGE, YELLOW),
          `<g transform='rotate(22 800 500)'>` +
            ['a', 'b', 'd', 'e', 'a', 'b', 'd', 'e'].map((g, i) => `<rect x='-300' y='${-260 + i * 190}' width='2200' height='191' fill='url(#${g})'/>`).join('') +
            `</g>`,
        ),
        20,
      ),
    },
  }),
  onPaper({
    id: 'ribbon',
    name: 'Ribbon',
    tagline: 'A folded orange and magenta ribbon on electric blue',
    font: 'bricolage',
    accent: '#ff6a1f',
    radius: 12,
    radiusLg: 16,
    radiusCard: 18,
    cardCss: 'box-shadow:0 26px 70px rgba(20,40,120,.28)',
    art: {
      base: PAPER,
      colors: [PAPER, ...HUES],
      tileK: 0.3,
      css: posterArt(
        PAPER,
        poster(
          PAPER,
          lg('a', 0, 0, 1, 0, BLUE, '#3b8bff', CYAN) + lg('b', 0, 0, 1, 1, VIOLET, MAGENTA, ORANGE) + lg('d', 0, 0, 1, 0, ORANGE, '#ff5fae', MAGENTA) + lg('e', 0, 1, 1, 0, YELLOW, ORANGE, '#d98cff'),
          `<rect width='1600' height='1000' fill='url(#a)'/>` +
            `<path d='M1180 300 C1520 520 1000 640 240 840 L240 1040 C1000 820 1700 720 1180 480Z' fill='url(#b)'/>` +
            `<path d='M-100 400 C300 120 900 80 1180 300 C1300 400 1280 470 1180 480 C900 290 300 360 -100 650Z' fill='url(#d)'/>` +
            `<path d='M-100 900 C200 700 700 640 1000 700 C700 760 400 860 240 1040 H-100Z' fill='url(#e)'/>`,
        ),
        23,
      ),
    },
  }),
  onNight({
    id: 'zigzag',
    name: 'Zigzag',
    tagline: 'A magenta chevron folding over deep violet, on black',
    font: 'sora',
    accent: '#ff4fe4',
    cardAlpha: 0.86,
    blur: 20,
    raisedAlpha: 0.7,
    radiusCard: 22,
    art: {
      base: NIGHT,
      colors: [NIGHT, MAGENTA, VIOLET, '#4a3cf0', BLUE],
      tileK: 0.3,
      css: posterArt(
        NIGHT,
        poster(
          NIGHT,
          lg('a', 0, 0, 1, 1, '#5a45ff', VIOLET) + lg('b', 0, 0, 1, 1, '#c9c2ff/.55', '#5a45ff/0') + lg('d', 0, 0, 1, 1, '#ff62ea', MAGENTA) + lg('e', 0, 0, 0, 1, '#6a2bd9', '#4a3cf0'),
          `<rect width='1600' height='1000' fill='url(#a)'/>` +
            `<circle cx='180' cy='760' r='420' fill='url(#b)'/>` +
            `<path d='M1040 500 L520 1000 H760 L1220 560Z' fill='url(#e)'/>` +
            `<path d='M300 0 L1040 500 L1220 560 L1460 500 L720 0Z' fill='url(#d)'/>` +
            `<path d='M1040 500 L520 1000 H940 L1460 500Z' fill='url(#d)' opacity='.92'/>`,
        ),
        25,
      ),
    },
  }),
  onPaper({
    id: 'sunrise',
    name: 'Sunrise',
    tagline: 'Quiet: sunny yellow fading to paper, one warm half-sun',
    font: 'instrument',
    accent: '#d9480f',
    card: '#fffefb',
    radius: 8,
    radiusLg: 10,
    radiusCard: 12,
    cardCss: 'box-shadow:0 0 0 1px rgba(17,17,20,.1),0 18px 50px rgba(120,80,0,.14)',
    art: {
      base: PAPER,
      colors: [PAPER, YELLOW, ORANGE, MAGENTA],
      tileK: 0.3,
      css: posterArt(
        PAPER,
        poster(
          PAPER,
          lg('a', 0, 0, 1, 0, YELLOW, '#fde59a', '#f6efd9', PAPER) + lg('b', 0, 0, 1, 1, ORANGE, '#ff5fae', MAGENTA) + lg('d', 0, 0, 1, 0, ORANGE, YELLOW, '#fbe9b0/0'),
          `<rect width='1600' height='1000' fill='url(#a)'/>` +
            `<circle cx='1250' cy='980' r='360' fill='url(#b)'/>` +
            `<path d='M0 720 L1600 1040 H0Z' fill='url(#d)'/>`,
        ),
        30,
        PAPER_GRAIN,
      ),
    },
  }),
  onNight({
    id: 'midnight',
    name: 'Midnight',
    tagline: 'Electric blue rings rising out of the dark',
    font: 'mono',
    accent: '#3cc8ff',
    card: '#101016',
    raised: '#191922',
    radius: 4,
    radiusLg: 6,
    radiusCard: 8,
    cardCss: 'border:1px solid rgba(60,200,255,.35);box-shadow:0 30px 90px rgba(0,0,0,.6)',
    art: {
      base: '#0e0e13',
      colors: ['#0e0e13', BLUE, CYAN, VIOLET, MAGENTA, YELLOW],
      tileK: 0.3,
      css: posterArt(
        '#0e0e13',
        poster(
          '#0e0e13',
          lg('a', 0, 0, 1, 1, '#14153a', '#1d2a8c') + lg('b', 0, 0, 1, 1, BLUE, CYAN) + lg('d', 0, 0, 1, 1, VIOLET, MAGENTA) + lg('e', 0, 0, 1, 1, ORANGE, YELLOW),
          `<rect width='1600' height='1000' fill='url(#a)'/>` +
            `<circle cx='1500' cy='940' r='860' fill='url(#b)'/>` +
            `<circle cx='1500' cy='940' r='650' fill='#1b2fc4'/>` +
            `<circle cx='1500' cy='940' r='440' fill='url(#d)'/>` +
            `<circle cx='1500' cy='940' r='230' fill='url(#e)'/>`,
        ),
        28,
      ),
    },
  }),
  onPaper({
    id: 'prism',
    name: 'Prism',
    tagline: 'Loud: every colour turning slowly behind frosted glass',
    font: 'inter',
    accent: '#111114',
    cardAlpha: 0.84,
    blur: 28,
    raisedAlpha: 0.85,
    radius: 12,
    radiusLg: 18,
    radiusCard: 26,
    cardCss: 'border:1px solid rgba(255,255,255,.8);box-shadow:0 30px 90px rgba(80,20,140,.3)',
    art: {
      base: '#f3c9f0',
      colors: ['#ffffff', ...HUES],
      tileK: 0.3,
      css:
        '&{background:#f3c9f0}' +
        `&::before{content:"";position:absolute;left:50%;top:50%;width:170cqmax;height:170cqmax;margin:-85cqmax 0 0 -85cqmax;will-change:transform;` +
        `background:conic-gradient(from 20deg,${BLUE},${CYAN},#ffffff,${YELLOW},${ORANGE},${MAGENTA},${VIOLET},${BLUE});animation:pu-lk-spin 90s linear infinite}` +
        `&::after{${fill};background:${grain('light')};opacity:.25;mix-blend-mode:soft-light}`,
    },
  }),
  onPaper({
    id: 'steps',
    name: 'Steps',
    tagline: 'A staircase of colour climbing out of the corner',
    font: 'sora',
    accent: '#ff3d6e',
    radius: 6,
    radiusLg: 8,
    radiusCard: 10,
    cardCss: 'border:1px solid #111114;box-shadow:0 22px 60px rgba(20,20,30,.2)',
    art: {
      base: PAPER,
      colors: [PAPER, ...HUES],
      tileK: 0.3,
      css: posterArt(
        PAPER,
        poster(
          PAPER,
          lg('a', 0, 0, 1, 1, '#f7f2ff', '#ffe9f8') + lg('b', 0, 0, 0, 1, CYAN, BLUE) + lg('d', 0, 0, 0, 1, BLUE, VIOLET) + lg('e', 0, 0, 0, 1, VIOLET, MAGENTA) + lg('f', 0, 0, 0, 1, MAGENTA, ORANGE) + lg('g', 0, 0, 0, 1, ORANGE, YELLOW),
          `<rect width='1600' height='1000' fill='url(#a)'/>` +
            ['b', 'd', 'e', 'f', 'g'].map((g, i) => `<rect x='${1290 - i * 310}' y='${170 + i * 160}' width='400' height='900' fill='url(#${g})'/>`).join(''),
        ),
        24,
      ),
    },
  }),
]

export const LOOK_PRESET_IDS: readonly string[] = LOOK_PRESETS.map((p) => p.id)

export function lookPreset(id: unknown): LookPreset | null {
  return typeof id === 'string' ? (LOOK_PRESETS.find((p) => p.id === id) ?? null) : null
}

/** A look's art for one container selector. */
export function lookArtCss(preset: LookPreset, selector: string): string {
  return preset.art.css.replace(/&/g, selector)
}
