/**
 * The ready-made looks for the booking page, and the font pairings a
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
// Corners
// ---------------------------------------------------------------------------

export interface LookCorners {
  id: 'sharp' | 'soft' | 'round'
  name: string
  /** Buttons, fields and time slots; inner panels; the card itself — px. */
  radius: number
  radiusLg: number
  radiusCard: number
}

/** Three fixed styles, so a stored value is an id and never a number that reaches CSS. */
export const LOOK_CORNERS: readonly LookCorners[] = [
  { id: 'sharp', name: 'Sharp', radius: 3, radiusLg: 4, radiusCard: 6 },
  { id: 'soft', name: 'Soft', radius: 10, radiusLg: 16, radiusCard: 22 },
  { id: 'round', name: 'Round', radius: 22, radiusLg: 24, radiusCard: 32 },
]

export function lookCorners(id: unknown): LookCorners | null {
  return typeof id === 'string' ? (LOOK_CORNERS.find((c) => c.id === id) ?? null) : null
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

/**
 * Edge-to-edge prints. Keep detail on both sides of the calendar. Paints
 * in these drawings use six-digit hex so every stop (including gradients)
 * goes into the same contrast checks as a hand-written palette.
 */
function panorama(base: string, defs: string, scene: string, seconds: number, paper = false): LookPreset['art'] {
  const drawing = poster(base, defs, scene, 'M0 0H1600V1000H0Z')
  return {
    base,
    colors: [...new Set([base, ...((defs + scene).match(/#[a-f0-9]{6}\b/g) ?? [])])],
    css: posterArt(base, drawing, seconds, paper ? PAPER_GRAIN : ''),
    tileK: 0.3,
  }
}

function bloom(x: number, y: number, radius: number, paint: string, centre: string): string {
  const petals = Array.from({ length: 10 }, (_, i) =>
    `<ellipse cy='-50' rx='22' ry='50' transform='rotate(${i * 36})'/>`,
  ).join('')
  return (
    `<g transform='translate(${x} ${y}) scale(${radius / 100})' fill='url(#${paint})'>${petals}` +
    `<circle r='26' fill='${centre}'/></g>`
  )
}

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
  onPaper({
    id: 'lagoon',
    name: 'Lagoon',
    tagline: 'A coral sun above ribbons of jade and sea glass',
    font: 'sora',
    accent: '#006858',
    card: '#f7fffc',
    cardAlpha: 0.91,
    blur: 20,
    sunken: '#e5f4ee',
    ink: '#0c322f',
    soft: '#405e58',
    line: '#d3e6e1',
    radiusCard: 28,
    cardCss: 'border:1px solid rgba(255,255,255,.7);box-shadow:0 24px 70px rgba(0,68,67,.23)',
    art: panorama(
      '#a0ebde',
      lg('sky', 0, 0, 1, 0, '#63decf', '#dcfff4', '#fff1be') +
        lg('sun', 0, 0, 0, 1, '#ff5466', '#ffbc55') +
        lg('surf', 0, 0, 1, 0, '#009c93', '#9cffe2', '#00d7cf') +
        lg('pool', 0, 0, 1, 0, '#5cfbdc', '#007779', '#00afa0') +
        lg('deep', 0, 1, 1, 0, '#002f4f', '#006c72', '#25fbbb'),
      `<path fill='url(#sky)' d='M0 0H1600V700H0Z'/>` +
        `<circle cx='1376' cy='294' r='150' fill='url(#sun)'/>` +
        `<path fill='url(#surf)' d='M0 148C485 210 622 755 1600 331V1000H0Z'/>` +
        `<path fill='url(#pool)' d='M0 511C530 855 1260 290 1600 560V1000H0Z'/>` +
        `<path fill='url(#deep)' d='M0 375C279 948 1225 970 1600 504V1000H0Z'/>`,
      26,
    ),
  }),
  onNight({
    id: 'eclipse',
    name: 'Eclipse',
    tagline: 'A copper halo and fine orbital lines on near-black',
    font: 'instrument',
    accent: '#ffb57d',
    card: '#1b1617',
    raised: '#251f20',
    sunken: '#140e10',
    ink: '#fff3e7',
    soft: '#cfb9ad',
    line: '#483530',
    radius: 5,
    radiusLg: 8,
    radiusCard: 12,
    cardCss: 'border:1px solid rgba(255,196,150,.25);box-shadow:0 30px 90px rgba(0,0,0,.4)',
    art: panorama(
      '#100d12',
      `<radialGradient id='halo'><stop offset='.38' stop-color='#fff9d8'/>` +
        `<stop offset='.41' stop-color='#ffb564'/><stop offset='.52' stop-color='#bf4723'/>` +
        `<stop offset='.73' stop-color='#471928'/><stop offset='1' stop-color='#100d12'/></radialGradient>` +
        lg('orbit', 0, 0, 1, 1, '#683625', '#ffbd7f', '#67273c'),
      `<circle cx='194' cy='376' r='607' fill='url(#halo)'/>` +
        `<circle cx='201' cy='370' r='239' fill='#0b090f'/>` +
        `<g fill='none' stroke='url(#orbit)' stroke-width='2'>` +
        `<ellipse cx='820' cy='404' rx='936' ry='345' transform='rotate(-25 820 404)'/>` +
        `<circle cx='813' cy='439' r='602'/><circle cx='813' cy='439' r='658'/></g>` +
        `<circle cx='1406' cy='543' r='21' fill='#ffbc78'/>`,
      38,
    ),
  }),
  onPaper({
    id: 'bloom',
    name: 'Bloom',
    tagline: 'Oversized poppies in raspberry, apricot and pink',
    font: 'bricolage',
    accent: '#b00d61',
    card: '#fff9f5',
    ink: '#42112b',
    soft: '#79455c',
    line: '#f3dae2',
    sunken: '#ffeeee',
    radius: 18,
    radiusLg: 20,
    radiusCard: 32,
    cardCss: 'box-shadow:0 25px 65px rgba(107,14,63,.18)',
    art: panorama(
      '#ffbfdb',
      lg('berry', 0, 0, 0, 1, '#e10372', '#ff6361') +
        lg('peach', 0, 0, 0, 1, '#ff6333', '#ffc630') +
        lg('petal', 0, 0, 0, 1, '#fff3da', '#ff89af'),
      bloom(168, 248, 374, 'berry', '#ffe955') +
        bloom(338, 921, 372, 'peach', '#a5044c') +
        bloom(1273, 53, 300, 'petal', '#ff5423') +
        bloom(1430, 720, 430, 'berry', '#ffcf26'),
      31,
      true,
    ),
  }),
  onPaper({
    id: 'dune',
    name: 'Dune',
    tagline: 'Long shadows on apricot sand under a quiet ivory sky',
    font: 'fraunces',
    accent: '#924525',
    card: '#fffcf3',
    raised: '#fffefb',
    sunken: '#f6eddb',
    ink: '#412819',
    soft: '#745543',
    line: '#ebdfcc',
    radius: 8,
    radiusLg: 12,
    radiusCard: 16,
    cardCss: 'box-shadow:0 26px 70px rgba(116,56,22,.17)',
    art: panorama(
      '#f9eccf',
      lg('sky', 0, 0, 0, 1, '#f4dfbb', '#fff8e9') +
        lg('ridge', 0, 0, 0, 1, '#f4b77a', '#ffe4b2') +
        lg('sand', 0, 0, 1, 1, '#ffe1a8', '#e58a52') +
        lg('shade', 0, 0, 1, 1, '#9d4227', '#da7148', '#fcbe7d'),
      `<path fill='url(#sky)' d='M0 0H1600V715H0Z'/>` +
        `<circle cx='210' cy='276' r='84' fill='#fa6d3e'/>` +
        `<path fill='url(#ridge)' d='M0 502Q643 588 1182 333Q1302 270 1600 303V1000H0Z'/>` +
        `<path fill='url(#sand)' d='M0 355C522 491 557 808 1600 522V1000H0Z'/>` +
        `<path fill='url(#shade)' d='M0 355C256 614 0 640 903 937L0 1000Z'/>` +
        `<path fill='url(#ridge)' d='M0 940C750 937 1250 704 1600 522V1000H0Z'/>` +
        `<path fill='url(#shade)' d='M1600 522C1202 956 1026 647 926 1000H1600Z'/>`,
      37,
      true,
    ),
  }),
  onNight({
    id: 'aurora',
    name: 'Aurora',
    tagline: 'Mint and violet curtains of light across a polar sky',
    font: 'space',
    accent: '#64f9c2',
    card: '#091925',
    cardAlpha: 0.88,
    blur: 24,
    raised: '#112635',
    raisedAlpha: 0.8,
    sunken: '#09171d',
    ink: '#edfffa',
    soft: '#b5cfd4',
    line: '#294858',
    radiusCard: 24,
    cardCss: 'border:1px solid rgba(141,255,241,.18);box-shadow:0 26px 84px rgba(0,9,38,.44)',
    art: panorama(
      '#040e29',
      lg('sky', 0, 0, 0, 1, '#0f123e', '#214685', '#040e29') +
        lg('mint', 0, 0, 0.13, 1, '#0e5c7e/0', '#0f9b9d/.4', '#2bf7b7', '#d2ff90') +
        lg('violet', 0, 0, 0.05, 1, '#2c1f99/0', '#6542f2/.65', '#b976ff', '#67dffd') +
        `<pattern id='stars' width='310' height='265' patternUnits='userSpaceOnUse' fill='#dafeff'>` +
        `<circle cx='19' cy='149' r='1'/><circle cx='187' cy='36' r='1.8'/><circle cx='87' cy='210' r='1.3'/></pattern>`,
      `<path fill='url(#sky)' d='M0 0H1600V1000H0Z'/>` +
        `<path fill='url(#violet)' d='M0 0H1600V536C1121 1024 427 661 0 72Z'/>` +
        `<path fill='url(#mint)' d='M0 0H1600V97C841 647 310 91 0 751Z'/>` +
        `<path fill='url(#mint)' opacity='.56' d='M0 0H1600V286C968 795 718 115 0 569Z'/>` +
        `<path fill='url(#stars)' d='M0 0H1600V1000H0Z'/>`,
      20,
    ),
  }),
  onNight({
    id: 'vinyl',
    name: 'Vinyl',
    tagline: 'Black records, lemon labels and a vermilion sleeve',
    font: 'unbounded',
    accent: '#ffe843',
    card: '#181816',
    raised: '#222220',
    sunken: '#10100d',
    line: '#42423e',
    soft: '#cccac2',
    radius: 5,
    radiusLg: 6,
    radiusCard: 8,
    cardCss: 'border:1px solid #44443f;box-shadow:0 24px 70px rgba(32,5,0,.4)',
    art: panorama(
      '#ff4625',
      lg('black', 0, 0, 1, 0.6, '#090909', '#222023', '#080808', '#504b49', '#0c0b0c') +
        `<radialGradient id='grooves' r='.019' spreadMethod='repeat'>` +
        `<stop offset='.81' stop-color='#ffffff' stop-opacity='0'/><stop offset='1' stop-color='#ffffff' stop-opacity='.24'/>` +
        `</radialGradient>`,
      [[188, 622], [1434, 279]].map(([x, y]) =>
        `<g transform='translate(${x} ${y})'><circle r='489' fill='url(#black)'/><circle r='469' fill='url(#grooves)'/>` +
          `<circle r='161' fill='#101010'/><circle r='145' fill='#ffe843'/><circle r='13' fill='#ff4625'/></g>`,
      ).join(''),
      34,
    ),
  }),
  onPaper({
    id: 'terrazzo',
    name: 'Terrazzo',
    tagline: 'Cobalt, jade and coral chips scattered across warm stone',
    font: 'syne',
    accent: '#2847ba',
    card: '#fffefa',
    sunken: '#f5f2ee',
    ink: '#24283f',
    soft: '#515771',
    radius: 14,
    radiusLg: 16,
    radiusCard: 24,
    cardCss: 'box-shadow:0 22px 65px rgba(62,49,26,.17)',
    art: panorama(
      '#efe5d6',
      `<pattern id='chips' width='570' height='515' patternUnits='userSpaceOnUse' patternTransform='rotate(19)'>` +
        `<path fill='#2148ae' d='M32 132L137 53Q172 82 156 139L105 168ZM406 372L469 319L500 384L431 431Z'/>` +
        `<path fill='#ff7156' d='M286 80Q265 154 324 157L362 86ZM64 381L143 420L110 476L44 406Z'/>` +
        `<path fill='#128775' d='M188 202L222 247L179 286Q149 254 188 202M468 60L531 112L490 157Z'/>` +
        `<path fill='#f1b140' d='M192 17L213 75L258 35ZM240 375L270 331L343 338L351 416L292 434Z'/>` +
        `<path fill='#28231d' d='M31 214L53 235L30 255ZM358 241L397 221L405 260L382 274ZM244 462L217 485L248 499Z'/>` +
        `<path fill='#fffdf8' d='M440 197L532 232L480 295ZM68 300L116 292L111 343ZM317 471L389 443L409 493Z'/>` +
        `</pattern>`,
      `<path fill='url(#chips)' d='M0 0H1600V1000H0Z'/>`,
      42,
      true,
    ),
  }),
  onNight({
    id: 'canyon',
    name: 'Canyon',
    tagline: 'Vermilion cliffs framing the last light of a violet sky',
    font: 'fraunces',
    accent: '#ff855b',
    card: '#27152a',
    raised: '#351f37',
    sunken: '#190d20',
    ink: '#fff2e5',
    soft: '#e1c1cf',
    line: '#5c354b',
    radius: 12,
    radiusLg: 18,
    radiusCard: 24,
    cardCss: 'border:1px solid rgba(255,200,163,.16);box-shadow:0 24px 70px rgba(23,3,29,.42)',
    art: panorama(
      '#401757',
      lg('sky', 0, 0, 0, 1, '#5928a9', '#ec51ad', '#ff915e', '#ffe290') +
        lg('rock', 0, 0, 1, 0.6, '#992455', '#ef3b46', '#ff9950') +
        lg('slope', 0, 0, 1, 0.4, '#a22146', '#ff5231', '#ffad5c') +
        lg('shadow', 0, 0, 0.5, 1, '#b32a54', '#461343', '#1d0d32'),
      `<path fill='url(#sky)' d='M0 0H1600V1000H0Z'/>` +
        `<circle cx='1380' cy='250' r='91' fill='#ffe7ac'/>` +
        `<path fill='url(#rock)' d='M0 64L245 138L311 448L681 737L1114 723L1459 197L1600 162V1000H0Z'/>` +
        `<path fill='url(#slope)' d='M0 217L179 303L260 579L832 888L1317 443L1600 351V1000H0Z'/>` +
        `<path fill='url(#shadow)' d='M0 240L98 366L259 580L832 888L1317 443L1266 719L1600 502V1000H0Z'/>` +
        `<path fill='#200e31' d='M0 622L720 1000H0ZM1600 732L1010 1000H1600Z'/>`,
      32,
      true,
    ),
  }),
  onPaper({
    id: 'blueprint',
    name: 'Blueprint',
    tagline: 'Compass arcs on a draftsman’s grid in electric blue',
    font: 'mono',
    accent: '#144ac9',
    card: '#f8fbff',
    sunken: '#e8eefb',
    ink: '#092453',
    soft: '#41597d',
    line: '#cddaf0',
    radius: 4,
    radiusLg: 6,
    radiusCard: 8,
    cardCss: 'border:1px solid #aecbf9;box-shadow:0 24px 70px rgba(0,20,95,.29)',
    art: panorama(
      '#1144c1',
      lg('blue', 0, 0, 1, 1, '#0f207f', '#1665ed', '#0a3aaf') +
        `<pattern id='grid' width='128' height='128' patternUnits='userSpaceOnUse' stroke='#bcf2ff' fill='none'>` +
        `<path opacity='.24' d='M32 0V128M64 0V128M96 0V128M0 32H128M0 64H128M0 96H128'/>` +
        `<path stroke-width='2' opacity='.44' d='M128 0H0V128'/></pattern>`,
      `<path fill='url(#blue)' d='M0 0H1600V1000H0Z'/><path fill='url(#grid)' d='M0 0H1600V1000H0Z'/>` +
        `<g fill='none' stroke='#cefbff' stroke-width='2'>` +
        `<circle cx='384' cy='384' r='256'/><circle cx='384' cy='384' r='320' stroke-dasharray='9 14'/>` +
        `<circle cx='1152' cy='640' r='320'/><path d='M128 1000V128H1600M0 768H1408V0M0 896L1600 96'/>` +
        `<path stroke-width='5' d='M112 384H144M128 368V400M1456 640H1488M1472 624V656'/></g>`,
      45,
    ),
  }),
  onPaper({
    id: 'mist',
    name: 'Mist',
    tagline: 'Frosted glass among soft clouds of lilac, peach and ice blue',
    font: 'inter',
    accent: '#614bb9',
    card: '#fdfcff',
    cardAlpha: 0.78,
    raisedAlpha: 0.72,
    blur: 30,
    sunken: '#efecfc',
    ink: '#292347',
    soft: '#50486b',
    line: '#e0daef',
    radius: 16,
    radiusLg: 22,
    radiusCard: 32,
    cardCss: 'border:1px solid rgba(255,255,255,.82);box-shadow:0 28px 80px rgba(92,62,148,.15)',
    art: panorama(
      '#f4f4ff',
      ['#b688ff', '#ffae95', '#84bcff', '#ffabdf'].map((hue, i) =>
        `<radialGradient id='fog${i}'><stop stop-color='${hue}'/><stop offset='1' stop-color='${hue}' stop-opacity='0'/></radialGradient>`,
      ).join(''),
      `<ellipse cx='164' cy='114' rx='782' ry='591' fill='url(#fog0)'/>` +
        `<ellipse cx='360' cy='931' rx='867' ry='541' fill='url(#fog1)'/>` +
        `<ellipse cx='1424' cy='738' rx='822' ry='761' fill='url(#fog2)'/>` +
        `<ellipse cx='1093' cy='-71' rx='693' ry='660' fill='url(#fog3)'/>`,
      24,
      true,
    ),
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
