/**
 * The code a host pastes into their own website (Daybound pt2, embeds):
 * one generator, used by the dashboard's "Embed on your website" page, its
 * preview, and its "Copy code" button, so what is previewed is what is copied.
 *
 * Every option is validated here (`parseSnippetOptions`) and escaped on
 * output (`embedSnippet`): colours are `#` + six hex digits or nothing, the
 * style, theme and position are fixed lists, the button text is capped and
 * HTML-escaped. A host's button text of `"><script>` comes out as text.
 *
 * Pure: no Workers imports, so it runs in `test/core`.
 */

import { parseHexColor } from '../core/domain/booking-look.js'

export const EMBED_STYLES = ['inline', 'button', 'text', 'badge', 'launcher', 'iframe'] as const
export type EmbedStyle = (typeof EMBED_STYLES)[number]

/** Shown on the dashboard, in this order. */
export const EMBED_STYLE_LABELS: Record<EmbedStyle, { name: string; help: string }> = {
  inline: {
    name: 'Inline',
    help: 'Show booking right on your contact page. The calendar grows to fit as guests move through the steps.',
  },
  button: {
    name: 'Pop-up button',
    help: 'Give a service or pricing page a clear next step. A click opens booking over the page.',
  },
  text: {
    name: 'Pop-up text link',
    help: 'Place a quiet link beside your bio or inside an article. A click opens booking over the page.',
  },
  badge: {
    name: 'Floating button',
    help: 'Keep booking in reach on a long page. The button stays in the corner as visitors scroll.',
  },
  launcher: {
    name: 'Chat-style launcher',
    help: 'Introduce yourself before guests choose a time. The calendar icon opens a welcome panel.',
  },
  iframe: {
    name: 'Plain iframe',
    help: 'Use this when your site blocks scripts. Booking sits in a fixed-height frame with its own scrolling.',
  },
}

/** Which options each style uses; the dashboard hides the rest. */
export const EMBED_STYLE_OPTIONS: Record<EmbedStyle, ReadonlyArray<'text' | 'color' | 'position' | 'height'>> = {
  inline: ['height'],
  button: ['text', 'color'],
  text: ['text'],
  badge: ['text', 'color', 'position'],
  launcher: ['text', 'color', 'position'],
  iframe: ['height'],
}

export type TextColorChoice = 'auto' | '#ffffff' | '#111111'

export interface SnippetOptions {
  style: EmbedStyle
  theme: 'auto' | 'light' | 'dark'
  /** Button, link or badge text; the launcher's spoken label. */
  text: string
  /** Button fill; null = Daybound ink. */
  color: string | null
  /** Button text; 'auto' picks white or black from the fill, as Calendly does. */
  textColor: TextColorChoice
  position: 'right' | 'left'
  hideDetails: boolean
  /** Booking page accent and background for this embed only; null = the page's own look. */
  accent: string | null
  background: string | null
  /** Inline and iframe: starting height in px. */
  height: number
}

export const EMBED_INK = '#181815'
export const DEFAULT_TEXT = 'Book a meeting'
export const TEXT_MAX = 60
export const DEFAULT_HEIGHT = 700
const HEIGHT_MIN = 400
const HEIGHT_MAX = 2000

export const DEFAULT_SNIPPET_OPTIONS: SnippetOptions = {
  style: 'inline',
  theme: 'auto',
  text: DEFAULT_TEXT,
  color: null,
  textColor: 'auto',
  position: 'right',
  hideDetails: false,
  accent: null,
  background: null,
  height: DEFAULT_HEIGHT,
}

type Read = (key: string) => string | null | undefined

/**
 * The options from the dashboard form (a GET query). Anything invalid falls
 * back to its default rather than erroring: the page is a builder, and a bad
 * value in a hand-edited URL should still give working code.
 */
export function parseSnippetOptions(read: Read): SnippetOptions {
  const style = read('style')
  const theme = read('theme')
  const textColor = read('text_color')
  const rawText = (read('text') ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
  const height = Number(read('height'))
  const colors = read('colors') === '1'
  return {
    style: (EMBED_STYLES as readonly string[]).includes(style ?? '') ? (style as EmbedStyle) : 'inline',
    theme: theme === 'light' || theme === 'dark' ? theme : 'auto',
    text: rawText === '' ? DEFAULT_TEXT : rawText.slice(0, TEXT_MAX),
    color: parseHexColor(read('color')),
    textColor: textColor === '#ffffff' || textColor === '#111111' ? textColor : 'auto',
    position: read('position') === 'left' ? 'left' : 'right',
    hideDetails: read('hide_details') === '1',
    accent: colors ? parseHexColor(read('accent')) : null,
    background: colors ? parseHexColor(read('bg')) : null,
    height: Number.isInteger(height) && height >= HEIGHT_MIN && height <= HEIGHT_MAX ? height : DEFAULT_HEIGHT,
  }
}

function attr(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function trimSlash(url: string): string {
  return url.endsWith('/') ? url.slice(0, -1) : url
}

/**
 * The paste-ready code for one booking page. `bookingPath` is the page's
 * path (`/owner/event`), already URL-encoded.
 */
export function embedSnippet(baseUrl: string, bookingPath: string, o: SnippetOptions): string {
  const base = trimSlash(baseUrl)
  const url = `${base}${bookingPath}`

  if (o.style === 'iframe') {
    // TimeTuna's only embed, and Calendly's no-script fallback: the page's
    // own options on its URL, a fixed height, nothing else.
    const q = new URLSearchParams([['embed', '1']])
    if (o.theme !== 'auto') q.set('theme', o.theme)
    if (o.hideDetails) q.set('hide_details', '1')
    if (o.accent) q.set('accent', o.accent)
    if (o.background) q.set('bg', o.background)
    return (
      `<iframe src="${attr(`${url}?${q.toString()}`)}" title="Booking page" width="100%" height="${o.height}"` +
      ` frameborder="0" style="border:0;max-width:100%"></iframe>`
    )
  }

  const uses = EMBED_STYLE_OPTIONS[o.style]
  const data: Array<[string, string]> = [
    ['url', url],
    ['style', o.style],
  ]
  if (uses.includes('text')) data.push(['text', o.text])
  if (uses.includes('color')) {
    // Pin ink in new snippets, including the very first preview. Existing
    // embeds that rely on embed.js's historic default keep their colour.
    data.push(['color', o.color ?? EMBED_INK])
    if (o.textColor !== 'auto') data.push(['text-color', o.textColor])
  }
  if (uses.includes('position') && o.position === 'left') data.push(['position', 'left'])
  if (uses.includes('height') && o.height !== DEFAULT_HEIGHT) data.push(['height', String(o.height)])
  if (o.theme !== 'auto') data.push(['theme', o.theme])
  if (o.hideDetails) data.push(['hide-details', 'true'])
  if (o.accent) data.push(['accent', o.accent])
  if (o.background) data.push(['background', o.background])

  const attrs = data.map(([k, v]) => ` data-${k}="${attr(v)}"`).join('')
  // `async` would let a corner widget wait for the page; the inline styles
  // must run where they stand, since they insert themselves before the tag.
  const loading = o.style === 'badge' || o.style === 'launcher' ? ' async' : ''
  return `<script src="${attr(`${base}/embed.js`)}"${attrs}${loading}></script>`
}
