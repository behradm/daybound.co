/**
 * Reading a company's brand from its site for onboarding: which URLs may be
 * fetched at all, where the CSS and logo are, and what colour, font and
 * corners the markup and stylesheets show.
 */

import { describe, expect, it } from 'vitest'
import { brandSources, closestFont, readBrand, siteHeadline, siteName, siteUrl, withScheme } from '../../src/core/domain/brand-import.js'

describe('withScheme', () => {
  it('adds https:// to an address typed without one, and leaves the rest as typed', () => {
    expect(withScheme(' yourcompany.com ')).toBe('https://yourcompany.com')
    expect(withScheme('www.acme.com/about')).toBe('https://www.acme.com/about')
    expect(withScheme('http://acme.com')).toBe('http://acme.com')
    expect(withScheme('javascript:alert(1)')).toBe('javascript:alert(1)')
    expect(withScheme('  ')).toBe('')
  })
})

describe('siteUrl', () => {
  it('adds https:// to a bare domain and drops the fragment', () => {
    expect(siteUrl('acme.com')?.href).toBe('https://acme.com/')
    expect(siteUrl('  https://www.acme.com/about#team ')?.href).toBe('https://www.acme.com/about')
  })

  it.each([
    'localhost',
    'http://localhost:8787',
    'http://127.0.0.1',
    'https://10.0.0.5/admin',
    'http://[::1]/',
    'http://0x7f000001/',
    'https://intranet',
    'https://printer.local',
    'https://box.internal',
    'https://acme.com:8443',
    'https://user:pass@acme.com',
    'ftp://acme.com',
    'javascript:alert(1)',
    '',
  ])('refuses %s', (raw) => {
    expect(siteUrl(raw)).toBeNull()
  })

  it('resolves a relative link against the page and checks the result', () => {
    expect(siteUrl('/logo.png', 'https://acme.com/en/')?.href).toBe('https://acme.com/logo.png')
    expect(siteUrl('//cdn.acme.com/site.css', 'https://acme.com/')?.href).toBe('https://cdn.acme.com/site.css')
    expect(siteUrl('http://127.0.0.1/x.png', 'https://acme.com/')).toBeNull()
  })
})

describe('brandSources', () => {
  const page = `<!doctype html><html><head>
    <link rel="stylesheet" href="/css/site.css?v=3">
    <link rel="stylesheet" media="print" href="/css/print.css">
    <link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;700&amp;display=swap" rel="stylesheet">
    <link rel="preload stylesheet" href="https://cdn.acme.com/theme.css">
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
    <link rel="icon" type="image/svg+xml" href="/favicon.svg">
    <link rel="icon" sizes="32x32" href="/favicon-32.png">
    <link rel="icon" sizes="192x192" href="/icon-192.png">
    <script type="application/ld+json">{"@type":"Organization","logo":{"@type":"ImageObject","url":"https:\\/\\/acme.com\\/brand\\/logo-schema.png"}}</script>
  </head><body>
    <header><a href="/"><img class="site-logo" src="/img/logo.svg" alt="Acme"></a>
    <img src="/img/hero.jpg" alt="Team photo">
    <img class="header__logo" srcset="/img/logo-1x.png 1x, /img/logo-2x.png 2x" src="/img/logo-1x.png" alt=""></header>
  </body></html>`

  it('lists screen stylesheets in order, without Google Fonts or print CSS', () => {
    expect(brandSources(page, 'https://acme.com/').stylesheets).toEqual([
      'https://acme.com/css/site.css?v=3',
      'https://cdn.acme.com/theme.css',
    ])
  })

  it('puts the marked-up raster logo first, then structured data, then icons, and skips SVG, ICO and small favicons', () => {
    expect(brandSources(page, 'https://acme.com/').logos).toEqual([
      'https://acme.com/img/logo-2x.png',
      'https://acme.com/brand/logo-schema.png',
      'https://acme.com/apple-touch-icon.png',
      'https://acme.com/icon-192.png',
    ])
  })

  it('prefers the header, where the site name as alt is enough; further down a logo must name the site', () => {
    const html = `<header><a href="/login"><img src="/icons/google-logo-mark.png" alt="Google"></a><a href="/"><img src="/brand/wordmark.png" alt="Acme"></a></header>
      <main><img src="/customers/hertz.png" class="customer-logo">
      <img src="/partners/google-logo-mark.png">
      <img width="2460" height="1060" src="/photos/acme-logo-street.png" alt="A crosswalk shaped like our logo">
      <img src="/photos/shop.png" alt="Exterior view of a boutique whose window frame forms the Acme logo seen from across the road">
      <footer><img src="/img/acme-logo-dark.png"></footer></main>`
    expect(brandSources(html, 'https://www.acme.com/').logos).toEqual([
      'https://www.acme.com/brand/wordmark.png',
      'https://www.acme.com/img/acme-logo-dark.png',
    ])
  })

  it('never lists a URL that may not be fetched', () => {
    const sources = brandSources('<link rel="stylesheet" href="http://192.168.1.1/a.css"><img class="logo" src="http://localhost/logo.png">', 'https://acme.com/')
    expect(sources).toEqual({ stylesheets: [], logos: [] })
  })
})

describe('readBrand', () => {
  it('takes the theme-color when it has a hue', () => {
    expect(readBrand('<meta name="theme-color" content="#E4572E">', []).accent).toBe('#e4572e')
  })

  it('skips a white or grey theme-color and uses a brand custom property', () => {
    const css = ':root{--color-primary: var(--acme-500);--acme-500:#2f6fed;--primary-foreground:#ffffff}'
    expect(readBrand('<meta name="theme-color" content="#ffffff">', [css]).accent).toBe('#2f6fed')
  })

  it('falls back to the commonest colour on buttons', () => {
    const css = `body{color:#222;background:#fff}
      a{color:rgb(10 120 80)}
      .btn-primary{background-color:#7a3cff;border-radius:8px}
      .hero .btn{background:#7a3cff}
      button.secondary{background:#ff8800}`
    expect(readBrand('', [css]).accent).toBe('#7a3cff')
  })

  it('reads a colour inside an inline <style> and resolves Tailwind-style opacity variables', () => {
    const html = '<style>.bg-brand{--tw-bg-opacity:1;background-color:rgb(219 39 119/var(--tw-bg-opacity))}.text-brand{color:rgb(219 39 119)}</style>'
    expect(readBrand(html, []).accent).toBe('#db2777')
  })

  it('has no accent when the site shows a colour only once or as a pure highlight', () => {
    expect(readBrand('', ['.notice{color:#3a7bd5}mark{background:#ffff00}::selection{background:#ffff00}']).accent).toBeNull()
  })

  it('takes black buttons as a black brand, over the colours of its pictures', () => {
    expect(readBrand('', ['body{color:#111;background:#fafafa}.btn{background:#000;color:#fff}']).accent).toBe('#000000')
    const css = ':root{--ink:#141412}.button{background:var(--ink)}.button:hover{background:#383836}.palette span{background:#c63260;outline:1px solid #c63260}.slot{background:#c63260}'
    expect(readBrand('', [css]).accent).toBe('#141412')
  })

  it('reads the headings of the site, not those of a demo styled under an attribute', () => {
    const css = 'body{font-family:Inter,Arial,sans-serif}[data-look=casa] .host h3{font:normal 1.84em/1.1 Georgia,serif}'
    expect(readBrand('', [css]).font).toBe('inter')
  })

  it('maps the heading family to the closest of our fonts', () => {
    const brand = readBrand('', ['body{font-family:"Open Sans",sans-serif}h1,h2{font-family:"Playfair Display",Georgia,serif}'])
    expect(brand.font).toBe('instrument')
  })

  it('uses the body family, through custom properties and the font shorthand', () => {
    const css = ':root{--font-sans:"Poppins", system-ui, sans-serif}body{font:400 1rem/1.5 var(--font-sans)}'
    expect(readBrand('', [css]).font).toBe('sora')
  })

  it('ignores icon fonts and falls back to a Google Font the page loads', () => {
    const html = '<link href="https://fonts.googleapis.com/css2?family=DM+Serif+Text&family=Lato:wght@400" rel="stylesheet">'
    const brand = readBrand(html, ['.fa{font-family:"Font Awesome 6 Free"}'])
    expect(brand.font).toBe('fraunces')
  })

  it('skips a Google Font whose name is not valid URL encoding, and reads the rest', () => {
    expect(readBrand('<link href="https://fonts.googleapis.com/css2?family=Open+Sans%3', []).font).toBeNull()
    const html = '<link href="https://fonts.googleapis.com/css2?family=Bad%E0%A4%A&family=DM+Serif+Text" rel="stylesheet">'
    expect(readBrand(html, []).font).toBe('fraunces')
  })

  it('reads corners from the buttons, by their typical radius', () => {
    expect(readBrand('', ['.btn{border-radius:2px}.btn-lg{border-radius:0}button{border-radius:0}']).corners).toBe('sharp')
    expect(readBrand('', [':root{--bs-border-radius:.375rem}.btn{border-radius:var(--bs-border-radius)}']).corners).toBe('soft')
    expect(readBrand('', ['.cta{border-radius:999px}.button{border-radius:50%}.btn{border-radius:6px}']).corners).toBe('round')
  })

  it('falls back to radius custom properties, and says nothing when there are none', () => {
    expect(readBrand('', [':root{--radius:1.5rem}']).corners).toBe('round')
    expect(readBrand('', ['p{margin:0}']).corners).toBeNull()
  })

  it('reads rules inside media queries and survives broken CSS', () => {
    const brand = readBrand('', ['@media (min-width:600px){.btn{background:#0a7d5a;border-radius:4px}}}}{{ .x{color:'])
    expect(brand).toMatchObject({ accent: '#0a7d5a', corners: 'sharp' })
  })

  it('follows fallbacks nested inside fallbacks, and gives up on variables that name each other', () => {
    expect(readBrand('', ['.btn{background:var(--a, var(--b, var(--c, #7a3cff)))}']).accent).toBe('#7a3cff')
    expect(readBrand('', [':root{--a:var(--b);--b:var(--a)}.btn{background:var(--a)}']).accent).toBeNull()
  })
})

/**
 * A site's page and CSS are someone else's text, up to the sizes the
 * fetcher accepts (http/brand-fetch.ts). Each of these once took seconds
 * to minutes, or ran out of memory; vitest's timeout fails a test that
 * gets slow again.
 */
describe('readBrand and brandSources on hostile pages', () => {
  const HTML_MAX = 1_500_000
  const CSS_MAX = 800_000
  const fill = (unit: string, size: number) => unit.repeat(Math.floor(size / unit.length))
  /** `n` variables, each naming the next `k` times: written out, k^n copies of the last. */
  const nested = (n: number, k: number) => {
    let css = ':root{'
    for (let i = 0; i < n; i++) css += `--v${i}:${`var(--v${i + 1}) `.repeat(k)};`
    return `${css}--v${n}:#123456}.btn{background:var(--v0)}`
  }

  it('fills in variables that each name the next many times without multiplying them', () => {
    expect(readBrand('', [nested(3, 20)]).accent).toBe('#123456')
    expect(readBrand('', [nested(30, 50)])).toMatchObject({ accent: null, corners: null })
    let radii = `:root{--b:${'x'.repeat(4000)};`
    for (let i = 0; radii.length < CSS_MAX; i++) radii += `--radius${i}:var(--b) var(--b);`
    expect(readBrand('', [radii, radii, radii, radii]).corners).toBeNull()
  })

  it('reads CSS that never closes what it opens', () => {
    for (const css of [
      `a{color:var(--a, ${'x'.repeat(CSS_MAX)}}`,
      `a{color:${fill('rgb(', CSS_MAX)}}`,
      `a{color:${fill('hsla(', CSS_MAX)}}`,
      `a{color:${fill('var(--a, x(', CSS_MAX)}}`,
      `a{font:${fill('1', CSS_MAX)}}`,
      `a{font:${fill('1px ', CSS_MAX)}\n}`,
      fill('/* ', CSS_MAX),
      fill('@a{', CSS_MAX / 2) + fill('x{b:c}', CSS_MAX / 2),
      fill('{', CSS_MAX / 2) + fill('a:b}', CSS_MAX / 2),
    ]) {
      expect(readBrand('', [css, css, css, css]).accent).toBeNull()
    }
  })

  it('reads a page of elements that never close', () => {
    for (const unit of ['<header ', '<nav>', '<link ', '<script application/ld+json>']) {
      expect(brandSources(fill(unit, HTML_MAX), 'https://acme.com/')).toEqual({ stylesheets: [], logos: [] })
    }
    expect(brandSources(`<script type="application/ld+json">${fill('"logo":{', HTML_MAX)}</script>`, 'https://acme.com/').logos).toEqual([])
    for (const unit of ['<style>', '<meta ']) expect(readBrand(fill(unit, HTML_MAX), []).accent).toBeNull()
    expect(siteName(fill('<title>', HTML_MAX), 'https://acme.com/')).toBe('Acme')
    expect(siteHeadline(fill('<h1>', HTML_MAX), 'Acme')).toBeNull()
    expect(siteHeadline(`<h1>${fill('<', HTML_MAX)}</h1>`, 'Acme')).toBeNull()
  })
})

describe('readBrand: the page colour and light or dark', () => {
  const page = (html: string, css: string[] = []) => {
    const { scheme, siteBackground } = readBrand(html, css)
    return { scheme, siteBackground }
  }

  it('reads a white site as light, and one that names no colour as white', () => {
    expect(page('', ['body{background:#fff}'])).toEqual({ scheme: 'light', siteBackground: '#ffffff' })
    expect(page('<p>Hi</p>')).toEqual({ scheme: 'light', siteBackground: '#ffffff' })
  })

  it('keeps a site’s own light colour, such as cream', () => {
    expect(page('', ['html,body{background-color:#f4ecd8}'])).toEqual({ scheme: 'light', siteBackground: '#f4ecd8' })
  })

  it('reads a dark site as dark and keeps its colour', () => {
    expect(page('', ['body{background:#08090a;color:#fff}'])).toEqual({ scheme: 'dark', siteBackground: '#08090a' })
  })

  it('reads the page as it loads, not the dark mode it can switch to', () => {
    const css = ['body{background:#ffffff}', '@media (prefers-color-scheme: dark){body{background:#000}}', '.dark body{background:#111}']
    expect(page('', css).scheme).toBe('light')
  })

  it('believes a page marked dark, and a neutral theme-color when nothing else names the page’s colour', () => {
    expect(page('<html data-theme="dark"><meta name="theme-color" content="#08090a">').scheme).toBe('dark')
    expect(page('<html data-theme="dark">', ['[data-theme=dark] body{background:#101012}'])).toEqual({ scheme: 'dark', siteBackground: '#101012' })
    expect(page('<meta name="color-scheme" content="only dark">')).toEqual({ scheme: 'dark', siteBackground: '#0b0c0e' })
  })

  it('reads a utility class on <body>, an inline style and a background custom property', () => {
    expect(page('<body class="bg-ink">', ['.bg-ink{background-color:#111827}']).scheme).toBe('dark')
    expect(page('<body style="background: #0b1220">').scheme).toBe('dark')
    expect(page('', [':root{--color-background:#fdf6ec}']).siteBackground).toBe('#fdf6ec')
  })

  it('does not take a component’s background for the page’s', () => {
    expect(page('', [':root{--hero-bg:#ffafec;--button-bg:#000}']).siteBackground).toBe('#ffffff')
  })
})

describe('siteName and siteHeadline', () => {
  it('takes the site’s own name, but not one that is only its domain', () => {
    expect(siteName('<meta property="og:site_name" content="Fernhill Studio">', 'https://fernhill.example/')).toBe('Fernhill Studio')
    expect(siteName('<meta property="og:site_name" content="Calendly.com"><title>Calendly - Easy scheduling</title>', 'https://calendly.com/')).toBe('Calendly')
  })

  it('else the part of the title that matches the domain, else the domain', () => {
    expect(siteName('<title>Stripe | Financial Infrastructure</title>', 'https://stripe.com/')).toBe('Stripe')
    expect(siteName('<title>Airbnb: Vacation Rentals &amp; More</title>', 'https://www.airbnb.com/')).toBe('Airbnb')
    expect(siteName('<title>Welcome</title>', 'https://www.lind.studio/')).toBe('Lind')
  })

  it('leads with the first heading, unless it is only for screen readers or the name again', () => {
    expect(siteHeadline('<h1 class="x">Plan, <em>build</em> &amp; ship</h1>', 'Acme')).toBe('Plan, build & ship')
    expect(siteHeadline('<title>Airbnb: Vacation Rentals &amp; More</title><h1>Airbnb homepage</h1>', 'Airbnb')).toBe('Vacation Rentals & More')
    expect(siteHeadline('<h1>Acme</h1>', 'Acme')).toBeNull()
  })
})

describe('closestFont', () => {
  it.each([
    ['Inter', 'inter'],
    ['Space Grotesk', 'space'],
    ['IBM Plex Mono', 'mono'],
    ['JetBrains Mono', 'mono'],
    ['Merriweather', 'fraunces'],
    ['Source Serif 4', 'fraunces'],
    ['Cormorant Garamond', 'instrument'],
    ['Montserrat', 'sora'],
    ['Nunito', 'bricolage'],
    ['Clash Display', 'syne'],
    ['Archivo Expanded', 'unbounded'],
    ['Helvetica Neue', 'inter'],
    ['Alegreya Sans', 'inter'],
    ['Some Custom Face', 'inter'],
  ])('%s → %s', (family, id) => {
    expect(closestFont(family)).toBe(id)
  })
})
