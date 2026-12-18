/**
 * A company's brand, read from its website for onboarding: its name, an
 * accent colour, its page colour and whether the site is light or dark,
 * the closest of our fonts, a corner style, where its logo is, and the
 * headline its home page leads with.
 *
 * Reads only the text the fetcher hands it (http/brand-fetch.ts does the
 * network). What it returns is either a value from our own fixed lists
 * (font and corner ids), a "#rrggbb" colour, or a URL the fetcher checks
 * again with `siteUrl` before requesting it, or plain text (the name and the
 * headline) that every page escapes — no markup from the site reaches a page.
 *
 * Heuristics, not a renderer: no layout, no cascade. A site that hides its
 * brand from plain HTML and CSS simply yields fewer values; the host can
 * set the rest in Settings.
 *
 * Pure: no Workers imports, so it runs in `test/core`.
 */

import { relativeLuminance, type LookScheme } from './booking-look.js'
import { LOOK_FONTS, type LookCorners } from './look-presets.js'

// ---------------------------------------------------------------------------
// Which URLs may be fetched
// ---------------------------------------------------------------------------

const PRIVATE_SUFFIX = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|home\.arpa|test|invalid|example)$/i

/**
 * The site address a host typed, as a URL we may request, or null. Adds
 * https:// when no scheme was given. Only public-looking names on the
 * standard ports: no IP literals, no single-label or private names, no
 * credentials — the fetch runs from our servers, not the host's browser.
 */
export function siteUrl(raw: string, base?: string): URL | null {
  const text = raw.trim()
  if (text === '' || text.length > 2048) return null
  let url: URL
  try {
    url = base ? new URL(text, base) : new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.username || url.password) return null
  if (url.port !== '' && url.port !== '80' && url.port !== '443') return null
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  if (!host.includes('.') || host.startsWith('[') || /^[\d.]+$/.test(host) || /^0x/i.test(host)) return null
  if (PRIVATE_SUFFIX.test(host)) return null
  url.hash = ''
  return url
}

// ---------------------------------------------------------------------------
// HTML: stylesheets and logo candidates
// ---------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', '#39': "'", '#x27': "'", '#x2F': '/', '#47': '/' }

function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {}
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let m: RegExpExecArray | null
  // Skip the tag name itself.
  const body = tag.replace(/^<\s*[a-z0-9-]+/i, '')
  while ((m = re.exec(body))) {
    const name = m[1]!.toLowerCase()
    if (name in out) continue
    const value = m[2] ?? m[3] ?? m[4] ?? ''
    out[name] = value.replace(/&(amp|quot|apos|lt|gt|#39|#x27|#x2F|#47);/gi, (_, e: string) => ENTITIES[e] ?? ENTITIES[e.toLowerCase()] ?? '')
  }
  return out
}

function tags(html: string, name: string): Record<string, string>[] {
  return [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'gi'))].map((m) => attributes(m[0]))
}

function relTokens(attrs: Record<string, string>): string[] {
  return (attrs['rel'] ?? '').toLowerCase().split(/\s+/).filter(Boolean)
}

/** Raster formats the image pipeline takes; an SVG or ICO logo cannot be resized here. */
function rasterCandidate(url: URL): boolean {
  return !/\.(svg|svgz|ico)$/i.test(url.pathname)
}

const SIGN_IN_PROVIDERS = /\b(google|apple|microsoft|facebook|github|linkedin|twitter|youtube|instagram|tiktok|slack)\b/

/**
 * An image marked as a logo by its class, id, file name or a short alt
 * text. In the header that is enough, and so is the site's own name as the
 * alt ("Acme"); elsewhere the marking must also name the site ("acme-logo.png",
 * "Acme logo"). A long alt describing a photo that mentions a logo does not
 * count, nor does an image the size of a photo.
 */
function looksLikeLogo(img: Record<string, string>, siteName: string, inHeader: boolean): boolean {
  if (Number(img['width']) >= 1000 || Number(img['height']) >= 600) return false
  const file = (img['src'] ?? img['data-src'] ?? '').split(/[?#]/)[0]!.split('/').pop() ?? ''
  const alt = (img['alt'] ?? '').trim()
  const marks = `${img['class'] ?? ''} ${img['id'] ?? ''} ${file} ${alt.length <= 40 ? alt : ''}`.toLowerCase()
  const named = siteName.length > 1 && marks.includes(siteName.toLowerCase())
  // "Sign in with Google" and social links sit in headers too.
  const provider = SIGN_IN_PROVIDERS.exec(marks)?.[0]
  if (provider && provider !== siteName.toLowerCase()) return false
  if (inHeader) return marks.includes('logo') || (named && alt.length <= 40 && alt.toLowerCase().includes(siteName.toLowerCase()))
  return marks.includes('logo') && named
}

export interface BrandSources {
  /** Up to four stylesheets worth reading, in page order. */
  stylesheets: string[]
  /** Up to four logo images, best first. */
  logos: string[]
}

export const MAX_STYLESHEETS = 4
export const MAX_LOGOS = 4

/**
 * Where a page keeps its CSS and its logo. Logo order: an image marked as
 * the logo in the markup (usually the wordmark in the header), the logo in
 * the page's structured data, then the home-screen and favicon images.
 */
export function brandSources(html: string, pageUrl: string): BrandSources {
  const resolve = (href: string | undefined) => (href ? siteUrl(href, pageUrl) : null)
  const stylesheets: string[] = []
  for (const link of tags(html, 'link')) {
    if (!relTokens(link).includes('stylesheet') || /print/i.test(link['media'] ?? '')) continue
    const url = resolve(link['href'])
    // Google Fonts' CSS names its families in the URL already (`googleFonts`).
    if (url && url.hostname !== 'fonts.googleapis.com' && !stylesheets.includes(url.href)) stylesheets.push(url.href)
  }

  const logos: string[] = []
  const add = (href: string | undefined) => {
    const url = resolve(href?.trim())
    if (url && rasterCandidate(url) && !logos.includes(url.href)) logos.push(url.href)
  }
  // The header's logo first. Further down, a "logo" is as likely a
  // customer's or a partner's, so there it must also carry the site's name.
  const header = /<header\b[\s\S]*?<\/header>/i.exec(html)?.[0] ?? /<nav\b[\s\S]*?<\/nav>/i.exec(html)?.[0] ?? ''
  const name = new URL(pageUrl).hostname.replace(/^www\./, '').split('.')[0] ?? ''
  for (const [region, inHeader] of [[header, true], [html, false]] as const) {
    for (const img of tags(region, 'img')) {
      if (!looksLikeLogo(img, name, inHeader)) continue
      const srcset = (img['srcset'] ?? '').split(',').map((s) => s.trim().split(/\s+/)[0]).filter(Boolean)
      add(srcset.at(-1) ?? img['src'] ?? img['data-src'])
    }
  }
  for (const m of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    const logo = /"logo"\s*:\s*(?:"([^"]+)"|\{[^}]*?"(?:url|contentUrl)"\s*:\s*"([^"]+)")/.exec(m[1] ?? '')
    if (logo) add((logo[1] ?? logo[2])?.replace(/\\\//g, '/'))
  }
  const icons = tags(html, 'link')
  for (const link of icons) if (relTokens(link).some((r) => r.startsWith('apple-touch-icon'))) add(link['href'])
  for (const link of icons) {
    if (!relTokens(link).includes('icon')) continue
    const size = Number.parseInt(link['sizes'] ?? '', 10)
    if (Number.isNaN(size) || size >= 96) add(link['href'])
  }
  return { stylesheets: stylesheets.slice(0, MAX_STYLESHEETS), logos: logos.slice(0, MAX_LOGOS) }
}

// ---------------------------------------------------------------------------
// CSS
// ---------------------------------------------------------------------------

interface Rule {
  selector: string
  decls: Array<[string, string]>
  /** The at-rules around it, e.g. "@media (prefers-color-scheme: dark)". */
  at: string
}

/** Flat rules from any nesting of at-rules. Linear; anything odd is skipped, never thrown on. */
function cssRules(css: string): Rule[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const rules: Rule[] = []
  const open: string[] = []
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '{') {
      open.push(text.slice(start, i).trim())
      start = i + 1
    } else if (ch === '}') {
      const selector = open.pop()
      const body = text.slice(start, i)
      start = i + 1
      if (selector === undefined || selector.startsWith('@') || !body.includes(':')) continue
      const decls: Array<[string, string]> = []
      for (const part of body.split(';')) {
        const colon = part.indexOf(':')
        if (colon < 1) continue
        decls.push([part.slice(0, colon).trim().toLowerCase(), part.slice(colon + 1).replace(/!important/i, '').trim()])
      }
      rules.push({ selector: selector.toLowerCase(), decls, at: open.filter((s) => s.startsWith('@')).join(' ').toLowerCase() })
    }
  }
  return rules
}

function customProperties(rules: Rule[]): Map<string, string> {
  const vars = new Map<string, string>()
  for (const rule of rules) for (const [name, value] of rule.decls) if (name.startsWith('--') && !vars.has(name)) vars.set(name, value)
  return vars
}

function resolveVars(value: string, vars: Map<string, string>, depth = 0): string {
  if (depth > 4 || !value.includes('var(')) return value
  const resolved = value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\))?[^()]*))?\)/g, (_, name: string, fallback?: string) =>
    vars.get(name) ?? fallback?.trim() ?? '',
  )
  return resolveVars(resolved, vars, depth + 1)
}

// ---------------------------------------------------------------------------
// Colour
// ---------------------------------------------------------------------------

function hex2(n: number): string {
  return Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0')
}

function hsl(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return [f(0) * 255, f(8) * 255, f(4) * 255]
}

/** Every opaque colour written in a value, as "#rrggbb". Named colours are ignored. */
function colours(value: string): string[] {
  const out: string[] = []
  for (const m of value.matchAll(/#([0-9a-f]{3,8})\b|rgba?\(([^)]*)\)|hsla?\(([^)]*)\)/gi)) {
    if (m[1]) {
      const h = m[1].toLowerCase()
      if (h.length === 3 || h.length === 4) {
        if (h.length === 4 && Number.parseInt(h[3]! + h[3]!, 16) < 128) continue
        out.push(`#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`)
      } else if (h.length === 6) out.push(`#${h}`)
      else if (h.length === 8 && Number.parseInt(h.slice(6), 16) >= 128) out.push(`#${h.slice(0, 6)}`)
      continue
    }
    const parts = (m[2] ?? m[3] ?? '').split(/[\s,/]+/).filter(Boolean)
    if (parts.length < 3) continue
    const alpha = parts[3] === undefined ? 1 : parts[3].endsWith('%') ? Number.parseFloat(parts[3]) / 100 : Number.parseFloat(parts[3])
    if (!(alpha >= 0.5)) continue
    const num = (p: string, max: number) => (p.endsWith('%') ? (Number.parseFloat(p) / 100) * max : Number.parseFloat(p))
    const rgb: [number, number, number] = m[2]
      ? [num(parts[0]!, 255), num(parts[1]!, 255), num(parts[2]!, 255)]
      : hsl(Number.parseFloat(parts[0]!), num(parts[1]!, 1), num(parts[2]!, 1))
    if (rgb.some((v) => !Number.isFinite(v))) continue
    out.push(`#${rgb.map(hex2).join('')}`)
  }
  return out
}

/** A colour with enough of a hue to be a brand's: not grey, not near white or black. */
function brandish(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (l < 0.15 || l > 0.85) return false
  // Pure #ff0000, #ffff00, … are highlights and debug colours, not a brand's.
  if (/^#(00|ff){3}$/.test(hex)) return false
  const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1))
  return s >= 0.35
}

const BUTTON = /(^|[\s,>+~.#-])(button|btn|cta|wp-element-button|wp-block-button__link)\b|\[type=["']?submit/
const BRAND_VAR = /^--(?:[\w-]*[-_])?(primary|brand|accent|main|theme)(?:[-_](?:color|colour|500|600))?$/
const HEADING = /(^|[\s,>])(h1|h2|h3)\b|heading|title|display|hero|headline/
const BODY = /(^|[\s,])(body|html|:root)\b/

/** The commonest value seen at least `min` times. */
function mostCommon(values: string[], min = 1): string | null {
  const counts = new Map<string, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  let best: string | null = null
  let top = min - 1
  for (const [v, n] of counts) if (n > top) [best, top] = [v, n]
  return best
}

// ---------------------------------------------------------------------------
// Fonts
// ---------------------------------------------------------------------------

const GENERIC_FAMILY =
  /^(inherit|initial|unset|revert|serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|-apple-system|blinkmacsystemfont|segoe ui|segoe ui emoji|segoe ui symbol|apple color emoji|noto color emoji|emoji|math|var\(.*)$/
const ICON_FAMILY = /icon|awesome|dashicons|glyph|eicons|material symbols|swiper|slick|fontello|ionicons|feather/

/** The first real family in a font-family stack, as written (quotes removed). */
function firstFamily(stack: string): string | null {
  for (const part of stack.split(',')) {
    const name = part.trim().replace(/^["']|["']$/g, '').trim()
    if (name === '' || GENERIC_FAMILY.test(name.toLowerCase()) || ICON_FAMILY.test(name.toLowerCase())) continue
    return name
  }
  return null
}

function googleFonts(html: string, css: string): string[] {
  const names: string[] = []
  for (const m of `${html}\n${css}`.matchAll(/fonts\.googleapis\.com\/css2?\?([^"')\s>]+)/gi)) {
    const query = (m[1] ?? '').replace(/&amp;/g, '&')
    for (const pair of query.split('&')) {
      if (!pair.startsWith('family=')) continue
      for (const fam of decodeURIComponent(pair.slice(7).replace(/\+/g, ' ')).split('|')) {
        const name = fam.split(':')[0]!.trim()
        if (name && !names.includes(name)) names.push(name)
      }
    }
  }
  return names
}

const SERIF_NAMES =
  /playfair|lora|merriweather|georgia|times|garamond|baskerville|cormorant|crimson|caslon|bodoni|didot|spectral|newsreader|tiempos|canela|freight|chronicle|recoleta|cooper|domine|cardo|rufina|gelasio|literata|zilla|slab|arvo|bitter|young serif|gt super|editorial new|ivy|abril|prata|italiana|cinzel|fraunces|instrument serif|minion|charter|palatino|book antiqua|cambria/
const EDITORIAL_SERIF = /playfair|cormorant|bodoni|didot|dm serif display|canela|editorial new|gt super|ivy|abril|prata|italiana|cinzel|instrument serif|display/
const FONT_FAMILIES: Array<[RegExp, string]> = [
  [/mono|code|courier|consol|menlo/, 'mono'],
  [/syne|clash display|cabinet grotesk|panchang|tanker|neue machina/, 'syne'],
  [/unbounded|extended|expanded|wide|monument|druk|krona|anybody|dela gothic/, 'unbounded'],
  [/bricolage|nunito|quicksand|rubik|fredoka|comfortaa|varela|baloo|grandstander|sniglet|chewy|rounded/, 'bricolage'],
  [
    /poppins|montserrat|futura|sora|manrope|dm sans|outfit|plus jakarta|urbanist|lexend|raleway|avenir|gilroy|circular|product sans|google sans|josefin|gotham|proxima|figtree|red hat|readex|be vietnam|epilogue|satoshi|general sans|euclid|tt commons|tt norms|mulish|kumbh|albert sans|onest|century gothic/,
    'sora',
  ],
  [
    /helvetica|arial|inter\b|roboto|open sans|lato|source sans|noto sans|plex sans|sf pro|work sans|public sans|geist|aeonik|neue haas|suisse|neue montreal|pt sans|segoe|fira sans|karla|barlow|titillium|ubuntu|oxygen|cantarell|graphik|untitled sans|basier|apercu|instrument sans|hanken/,
    'inter',
  ],
  [/space grotesk|archivo|familjen|schibsted|darker grotesque|chivo|grotesk|grotesque/, 'space'],
]

/** The closest of our fonts (`LOOK_FONTS`) to a family the site uses. Unknown sans faces read as Inter, our neutral one. */
export function closestFont(family: string): string {
  const name = family.toLowerCase()
  const exact = LOOK_FONTS.find((f) => f.name.toLowerCase() === name)
  if (exact) return exact.id
  if (!/\bsans\b/.test(name) && (/serif/.test(name) || SERIF_NAMES.test(name))) {
    return EDITORIAL_SERIF.test(name) ? 'instrument' : 'fraunces'
  }
  for (const [pattern, id] of FONT_FAMILIES) if (pattern.test(name)) return id
  return 'inter'
}

// ---------------------------------------------------------------------------
// Corners
// ---------------------------------------------------------------------------

/** A border-radius's first corner in px; a percentage or a huge value reads as a pill. */
function radiusPx(value: string): number | null {
  const m = /^(-?[\d.]+)(px|rem|em|%)?/.exec(value.trim())
  if (!m) return null
  const n = Number.parseFloat(m[1]!)
  if (!Number.isFinite(n) || n < 0) return null
  if (m[2] === '%') return n >= 25 ? 999 : n
  if (m[2] === 'rem' || m[2] === 'em') return n * 16
  return n
}

function cornersFor(px: number): LookCorners['id'] {
  if (px <= 4) return 'sharp'
  if (px >= 18) return 'round'
  return 'soft'
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor((sorted.length - 1) / 2)]!
}

// ---------------------------------------------------------------------------
// The brand
// ---------------------------------------------------------------------------

export interface Brand {
  /** "#rrggbb", or null when the site shows no colour with a hue. */
  accent: string | null
  /** Light or dark, as the site's page colour is. */
  scheme: LookScheme
  /** The site's own page colour, or white or near-black as `scheme` says when it names none. */
  siteBackground: string
  /** One of `LOOK_FONTS`' ids. */
  font: string | null
  /** The family the site uses, as it names it — to say what the font was matched from. */
  fontFamily: string | null
  corners: LookCorners['id'] | null
}

/**
 * The brand a page's HTML and stylesheets show. `css` is the fetched
 * stylesheets' text; the page's own <style> elements are read from `html`.
 *
 * Colour: the page's theme-color, else a custom property named as the
 * brand's (--primary, --brand-color, …), else the commonest colour on its
 * buttons, else its commonest colour overall. Font: its headings' family,
 * else its body's, else the first Google Font it loads. Corners: its
 * buttons' typical radius, else its radius custom properties'.
 */
export function readBrand(html: string, css: string[]): Brand {
  const inline = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1] ?? '')
  const allCss = [...inline, ...css].join('\n')
  const rules = cssRules(allCss)
  const vars = customProperties(rules)

  // Colour
  let accent: string | null = null
  const theme = tags(html, 'meta').find((m) => (m['name'] ?? '').toLowerCase() === 'theme-color')
  accent = colours(theme?.['content'] ?? '').find(brandish) ?? null
  if (!accent) {
    for (const [name, value] of vars) {
      if (!BRAND_VAR.test(name)) continue
      accent = colours(resolveVars(value, vars)).find(brandish) ?? null
      if (accent) break
    }
  }
  if (!accent) {
    const onButtons: string[] = []
    const everywhere: string[] = []
    for (const rule of rules) {
      for (const [prop, raw] of rule.decls) {
        if (prop.startsWith('--')) continue
        if (!/^(background|background-color|color|border-color|border|fill|outline-color)$/.test(prop)) continue
        const found = colours(resolveVars(raw, vars)).filter(brandish)
        everywhere.push(...found)
        if (BUTTON.test(rule.selector) && /^background/.test(prop)) onButtons.push(...found)
      }
    }
    accent = mostCommon(onButtons) ?? mostCommon(everywhere, 2)
  }

  // Font
  let fontFamily: string | null = null
  let bodyFamily: string | null = null
  for (const rule of rules) {
    for (const [prop, raw] of rule.decls) {
      if (prop !== 'font-family' && prop !== 'font') continue
      // The shorthand's families follow its size: `700 2rem/1.2 "Inter", sans-serif`.
      const stack = prop === 'font' ? /\d[\d.]*(?:px|r?em|%|pt|vw|vh)(?:\s*\/\s*[\w.%-]+)?\s+(.+)$/.exec(raw)?.[1] : raw
      if (!stack) continue
      const family = firstFamily(resolveVars(stack, vars))
      if (!family) continue
      if (!fontFamily && HEADING.test(rule.selector)) fontFamily = family
      if (!bodyFamily && BODY.test(rule.selector)) bodyFamily = family
    }
  }
  fontFamily ??= bodyFamily ?? googleFonts(html, allCss)[0] ?? null

  // Corners
  const buttonRadii: number[] = []
  for (const rule of rules) {
    if (!BUTTON.test(rule.selector)) continue
    for (const [prop, raw] of rule.decls) {
      if (prop !== 'border-radius') continue
      const px = radiusPx(resolveVars(raw, vars))
      if (px !== null) buttonRadii.push(px)
    }
  }
  const varRadii = [...vars].filter(([name]) => /radius/.test(name)).map(([, v]) => radiusPx(resolveVars(v, vars))).filter((n): n is number => n !== null)
  const radius = median(buttonRadii) ?? median(varRadii)

  // Background and style
  const page = pageColour(html, rules, vars)
  const darkOnly = /^\s*(only\s+)?dark\s*$/i.test(tags(html, 'meta').find((m) => (m['name'] ?? '').toLowerCase() === 'color-scheme')?.['content'] ?? '')
  const scheme: LookScheme = page ? (relativeLuminance(page) < DARK_BELOW ? 'dark' : 'light') : darkOnly ? 'dark' : 'light'

  return {
    accent,
    scheme,
    siteBackground: page ?? (scheme === 'dark' ? DARK_PAGE : '#ffffff'),
    font: fontFamily ? closestFont(fontFamily) : null,
    fontFamily,
    corners: radius === null ? null : cornersFor(radius),
  }
}

// ---------------------------------------------------------------------------
// The page's own colour
// ---------------------------------------------------------------------------

/** Relative luminance under which a page counts as dark. */
const DARK_BELOW = 0.2
/** The page a site marked dark-only gets when it names no colour. */
const DARK_PAGE = '#0b0c0e'
const BACKGROUND_VAR = /^--(?:color-|colour-|page-|body-|site-)?(background|bg)(?:-(?:color|colour|primary|default|base))?$/
const DARK_CONTEXT = /prefers-color-scheme:\s*dark|\.dark\b|\[data-theme=["']?dark|\[data-mode=["']?dark/

/** A rule's selector as it applies to a page marked dark: `[data-theme=dark] body` is `body`. */
const DARK_MARK = /^(html)?(\[data-(?:theme|mode|color-mode)=["']?dark["']?\]|\.dark)(\s+|$)/

function backgroundOf(value: string, vars: Map<string, string>): string | null {
  const resolved = resolveVars(value, vars).trim().toLowerCase()
  if (/^white\b/.test(resolved)) return '#ffffff'
  if (/^black\b/.test(resolved)) return '#000000'
  return colours(resolved)[0] ?? null
}

/**
 * The colour of the page itself: an inline style on <html> or <body>, else
 * the last rule for html, body, :root or one of their classes (Tailwind's
 * `bg-…` on <body>), else a custom property named as the background, else a
 * neutral theme-color (the browser bar, matched to the page). Rules for a
 * dark mode the site can switch to are skipped, unless the page is marked
 * dark as it loads: the page as it first loads is the brand.
 */
function pageColour(html: string, rules: Rule[], vars: Map<string, string>): string | null {
  const roots = [...tags(html, 'html'), ...tags(html, 'body')]
  const markedDark = roots.some((t) => /^dark$/i.test(t['data-theme'] ?? t['data-mode'] ?? t['data-color-mode'] ?? '') || /(^|\s)dark(\s|$)/i.test(t['class'] ?? ''))
  for (const tag of roots) {
    const inline = /background(?:-color)?\s*:\s*([^;]+)/i.exec(tag['style'] ?? '')
    const colour = inline ? backgroundOf(inline[1]!, vars) : null
    if (colour) return colour
  }
  const classes = new Set(roots.flatMap((t) => (t['class'] ?? '').toLowerCase().split(/\s+/).filter(Boolean)).map((c) => `.${c}`))
  let found: string | null = null
  for (const rule of rules) {
    if (!markedDark && (DARK_CONTEXT.test(rule.at) || DARK_CONTEXT.test(rule.selector))) continue
    const page = rule.selector.split(',').some((part) => {
      const s = markedDark ? part.trim().replace(DARK_MARK, '') || 'html' : part.trim()
      return /^(html|body|:root)$/.test(s) || classes.has(s)
    })
    if (!page) continue
    for (const [prop, raw] of rule.decls) {
      if (prop !== 'background' && prop !== 'background-color') continue
      found = backgroundOf(raw, vars) ?? found
    }
  }
  if (found) return found
  for (const [name, value] of vars) {
    if (!BACKGROUND_VAR.test(name)) continue
    const colour = backgroundOf(value, vars)
    if (colour) return colour
  }
  const theme = colours(tags(html, 'meta').find((m) => (m['name'] ?? '').toLowerCase() === 'theme-color')?.['content'] ?? '')[0]
  return theme && !brandish(theme) ? theme : null
}

// ---------------------------------------------------------------------------
// The company's name and headline
// ---------------------------------------------------------------------------

/** Text content as shown: tags dropped, entities decoded, whitespace collapsed. */
function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(Math.min(Number.parseInt(n, 16), 0x10ffff)))
    .replace(/&(amp|quot|apos|lt|gt|nbsp);/gi, (_, e: string) => ({ amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' })[e.toLowerCase()] ?? '')
    .replace(/\s+/g, ' ')
    .trim()
}

function meta(html: string, key: string): string | null {
  const tag = tags(html, 'meta').find((m) => (m['property'] ?? m['name'] ?? '').toLowerCase() === key)
  const text = plainText(tag?.['content'] ?? '')
  return text === '' ? null : text
}

function titleParts(html: string): string[] {
  const title = plainText(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '')
  return title.split(/\s+[|–—·-]\s+|:\s+/).map((p) => p.trim()).filter(Boolean)
}

const NAME_MAX = 60
const HEADLINE_MAX = 90
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * The company's name: the site's own (og:site_name, application-name), else
 * the part of its title that matches its domain ("Acme | Tools for…" on
 * acme.com), else the domain's name capitalised.
 */
export function siteName(html: string, pageUrl: string): string {
  const label = new URL(pageUrl).hostname.replace(/^www\./, '').split('.')[0] ?? ''
  const host = new URL(pageUrl).hostname.replace(/^www\./, '')
  const own = meta(html, 'og:site_name') ?? meta(html, 'application-name')
  // "Acme.com" names the domain, not the company.
  if (own && own.length <= NAME_MAX && own.toLowerCase() !== host) return own
  const part = titleParts(html).find((p) => p.length <= NAME_MAX && squash(p).includes(squash(label)))
  if (part) return part
  return label.charAt(0).toUpperCase() + label.slice(1)
}

/** What the home page leads with: its first heading, else the rest of its title. Null when neither reads as a headline. */
export function siteHeadline(html: string, name: string): string | null {
  const h1 = plainText(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ?? '')
  // Not a heading only screen readers get ("Acme homepage"), nor the name again.
  if (h1.length >= 3 && h1.length <= HEADLINE_MAX && !/home\s?page/i.test(h1) && squash(h1) !== squash(name)) return h1
  const rest = titleParts(html)
    .filter((p) => squash(p) !== squash(name))
    .sort((a, b) => b.length - a.length)[0]
  return rest && rest.length >= 8 && rest.length <= HEADLINE_MAX ? rest : null
}
