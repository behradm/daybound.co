/**
 * Dashboard → event type → "Embed on your website" (Daybound pt2, embeds):
 * pick a style, set its options, see it on a sample page, copy the code.
 *
 * Works without JavaScript: the form is a GET that re-renders this page with
 * the new code and preview. With it, a small script updates the code
 * and the preview as the host changes options, from the same server-side
 * generator (`/embed/code`), so there is one source of the snippet.
 *
 * The preview (`embedPreviewPage`) is a sample website served by Daybound
 * itself with the real snippet on it, framed by this page only
 * (`frame-ancestors 'self'`): the corner styles need a whole page to sit in.
 */

import {
  EMBED_INK,
  EMBED_STYLES,
  EMBED_STYLE_LABELS,
  EMBED_STYLE_OPTIONS,
  TEXT_MAX,
  type SnippetOptions,
  type EmbedStyle,
} from '../embed-snippets.js'
import { BRAND_COLOURS, PAGE_COLOURS, colourSwatches } from './colour-swatches.js'
import { appIcon } from './dashboard-icons.js'
import { APP_THEME_COLOR } from '../styles.js'
import { escapeHtml } from './booking.js'
import { dashboardShell, type DashboardChrome } from './dashboard.js'

export interface EmbedBuilderData extends DashboardChrome {
  /** What is being embedded: a meeting type's title, or "All your meeting types". */
  targetName: string
  /** Where this page's routes live: `/dashboard/event-types/:id/embed` or `/dashboard/embed`. */
  base: string
  back: { href: string; label: string }
  /** The public page the code embeds, for the "this page" line. */
  bookingUrl: string
  /** "All meeting types" only: whose page — the user's or one of their teams'. */
  ownerChoices?: Array<{ value: string; label: string; selected: boolean }>
  /** A line shown above the form, e.g. that the chosen page lists nothing yet. */
  warning?: string
  options: SnippetOptions
  /** `embedSnippet(...)` for `options`. */
  code: string
  /** The options as a query string, for the preview's first load. */
  query: string
}

/** Which styles a field applies to, as the `data-for` list the script reads. */
function forStyles(option: 'text' | 'color' | 'position' | 'height'): string {
  return EMBED_STYLES.filter((s) => EMBED_STYLE_OPTIONS[s].includes(option)).join(' ')
}

function selected(on: boolean): string {
  return on ? ' selected' : ''
}

/** The same small website in six states. These diagrams never start real booking frames. */
function miniature(style: EmbedStyle): string {
  const title = '<path stroke="#33332e" stroke-width="4" d="M12 25h38"/><path stroke="#c7c6c1" stroke-width="2.5" d="M12 33h48m-48 6h37"/>'
  const schedule = `<rect x="41" y="21" width="65" height="43" rx="5" fill="#fff" stroke="currentColor" stroke-width="1.6"/>
    <path d="M49 29h16" stroke="currentColor" stroke-width="3"/>
    <path d="M49 38h30m-30 8h30m-30 8h30" stroke="#cbc9c4" stroke-width="3" stroke-linecap="round" stroke-dasharray=".1 7"/>
    <circle cx="63" cy="46" r="3.3"/><path d="M87 36h11m-11 8h11m-11 8h11" stroke="currentColor" stroke-width="3.5"/>`
  const cursor = '<path fill="#242420" stroke="white" stroke-width="1.1" d="M0 0l1 14 4-4 4 6 3-2-4-6 6-1z"/>'
  const placement: Record<EmbedStyle, string> = {
    inline: '<path stroke="#33332e" stroke-width="4" d="M12 25h21"/><path stroke="#c7c6c1" stroke-width="2.5" d="M12 33h20m-20 6h14"/>' + schedule,
    button: title + `<rect x="12" y="48" width="42" height="13" rx="4"/><path stroke="white" stroke-width="2" d="M22 54.5h22"/><g transform="translate(46 54)">${cursor}</g>`,
    text: title + `<path stroke="currentColor" stroke-width="4" d="M12 51h34"/><path stroke="currentColor" d="M12 56h34"/><g transform="translate(40 52)">${cursor}</g>`,
    badge: title + '<rect x="57" y="51" width="54" height="16" rx="8"/><path stroke="white" stroke-width="2" d="M68 59h32"/>',
    launcher: title + `<g transform="translate(66 0) scale(.43 .62)">${schedule}</g>
      <circle cx="98" cy="56" r="12"/><path d="M93 51h10v10H93zM93 54h10m-8-5v4m6-4v4" fill="none" stroke="#fff" stroke-width="1.5"/>`,
    iframe: `<g transform="translate(-32 0) scale(1.47 1)">${schedule}</g>
      <rect x="9" y="21" width="100" height="43" rx="5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-dasharray="3 2"/>
      <path d="m22 38-5 5 5 5m74-10 5 5-5 5" stroke="currentColor" stroke-width="2" fill="none"/>`,
  }
  return `<svg class="eb-mini" aria-hidden="true" viewBox="0 0 120 76" fill="currentColor" stroke-linecap="round">
    <rect x=".5" y=".5" width="119" height="75" rx="9" fill="#fff" stroke="#deded9"/>
    <path d="M1 14h118" stroke="#e8e7e2"/>
    <circle cx="10" cy="7.5" r="1.6" fill="#aaa9a1"/><circle cx="16" cy="7.5" r="1.6" fill="#aaa9a1"/><circle cx="22" cy="7.5" r="1.6" fill="#aaa9a1"/>
    ${placement[style]}
  </svg>`
}

const EMBED_INSTALL_ADVICE: Record<EmbedStyle, string> = {
  inline: 'Add a custom HTML block where you want guests to book. Give it the full width of the section.',
  button: 'Add a custom HTML block where the button should sit, for example below a service description.',
  text: 'Open the HTML editor where your link belongs. The code creates the link and its text.',
  badge: 'Add this to the footer of each page where the button should float. Use a shared footer to show it site-wide.',
  launcher: 'Add this to your site footer. If you have a chat widget already, choose the opposite corner.',
  iframe: 'Add an HTML or embed block that allows iframes. Set the block height to match your frame.',
}

function colour(name: string, label: string, value: string): string {
  // The builder's Ink and Paper chips should be selected out of the box.
  const colours = (name === 'bg' ? PAGE_COLOURS : BRAND_COLOURS).map(([key, hex]) =>
    [key, key === 'Ink' ? EMBED_INK : key === 'Paper' ? APP_THEME_COLOR : hex] as const,
  )
  const picker = `<input id="embed-${name}" name="${name}" type="color" value="${escapeHtml(value)}">`
  return `<div>
    <label for="embed-${name}">${label}</label>
    <div class="eb-colour">
      <input type="text" aria-label="${label} hex code" hidden value="${escapeHtml(value)}" maxlength="7" spellcheck="false" autocomplete="off">
    </div>
    ${colourSwatches(picker, value, `${label} colours`, colours)}
  </div>`
}

function copyButton(secondary = false): string {
  return `<button hidden type="button" class="pu-btn${secondary ? ' pu-btn-ghost' : ''}" data-embed-copy>${appIcon('copy', 16)}<span>Copy code</span></button>`
}

export function embedBuilderPage(d: EmbedBuilderData): string {
  const o = d.options
  const showIn = (styles: string) => `data-for="${styles}"${styles.split(' ').includes(o.style) ? '' : ' hidden'}`
  const owners = d.ownerChoices ?? []
  const ownerField =
    owners.length > 1
      ? `<div class="eb-owner">
      <label for="embed-owner">Whose meeting types</label>
      <select id="embed-owner" name="owner">
        ${owners.map((owner) => `<option value="${escapeHtml(owner.value)}"${selected(owner.selected)}>${escapeHtml(owner.label)}</option>`).join('')}
      </select>
    </div>`
      : ''
  const choices = EMBED_STYLES.map((style) => `<label class="eb-choice">
      <input class="pu-sr" type="radio" name="style" value="${style}"${o.style === style ? ' checked' : ''} aria-describedby="eb-help-${style}">
      <span class="eb-mini-frame">${miniature(style)}<span>${appIcon('tick', 13)}</span></span>
      <strong>${escapeHtml(EMBED_STYLE_LABELS[style].name)}</strong>
    </label>`).join('\n')
  const help = EMBED_STYLES.map((style) =>
    `<span id="eb-help-${style}" ${showIn(style)}>${escapeHtml(EMBED_STYLE_LABELS[style].help)}</span>`,
  ).join('')
  const installation = EMBED_STYLES.map((style) =>
    `<span ${showIn(style)}>${escapeHtml(EMBED_INSTALL_ADVICE[style])}</span>`,
  ).join('')
  const preview = escapeHtml(`${d.base}/preview?${d.query}`)

  return (
    dashboardShell.top(d, 'Embed on your website', 'events', { overview: true }) +
    `<link rel="stylesheet" href="/daybound/embed-builder.css">
<section class="eb" aria-labelledby="embed-h">
  <a class="eb-back" href="${escapeHtml(d.back.href)}">${appIcon('next', 16)}${escapeHtml(d.back.label)}</a>
  <div class="eb-head">
    <h1 id="embed-h">Embed on your website</h1>
    <div class="eb-actions"><a href="#embed-install">How to install</a>${copyButton()}</div>
  </div>
  <p class="eb-target">Let visitors book <a href="${escapeHtml(d.bookingUrl)}" target="_blank" rel="noopener">${escapeHtml(d.targetName)} ${appIcon('preview', 13)}</a> without leaving your site.</p>
  ${d.warning ? `<p class="pu-notice" role="status">${escapeHtml(d.warning)}</p>` : ''}

  <form id="pu-embed-form" method="get" action="${escapeHtml(d.base)}">
    <div class="eb-placement">
      ${ownerField}
      <fieldset>
        <legend>Choose a style</legend>
        <noscript><p class="eb-advice">Pick a style and select Update preview to see its options and code.</p></noscript>
        <div class="eb-choices">${choices}</div>
        <p class="eb-advice" aria-live="polite">${help}</p>
      </fieldset>
    </div>

    <section class="eb-preview" aria-labelledby="embed-preview-h">
      <div class="eb-preview-head">
        <h2 id="embed-preview-h">Live preview</h2>
        <div class="eb-sizes" role="group" aria-label="Preview width" hidden>
          <button type="button" aria-pressed="true" data-size="wide">Full width</button>
          <button type="button" aria-pressed="false" data-size="phone">Phone</button>
        </div>
        <a id="eb-open" aria-describedby="eb-warning" href="${preview}" target="_blank" rel="noopener" title="Open preview in a new tab">${appIcon('preview', 17)}<span class="pu-sr">Open preview in a new tab</span></a>
      </div>
      <div class="eb-stage">
        <iframe id="pu-embed-preview" aria-describedby="eb-warning" src="${preview}" title="Preview of the embed on a sample web page"></iframe>
      </div>
      <p id="eb-warning" class="eb-caution">${appIcon('availability', 16)}<span>Try it on this sample site. Booking here makes a real booking.</span></p>
    </section>

    <fieldset class="eb-options">
      <legend>Customise</legend>
      <div class="eb-fields">
        <div ${showIn(forStyles('text'))}>
          <label for="embed-text">
            <span ${showIn('button badge')}>Button text</span><span ${showIn('text')}>Link text</span><span ${showIn('launcher')}>Screen reader label</span>
          </label>
          <input id="embed-text" name="text" maxlength="${TEXT_MAX}" placeholder=" " value="${escapeHtml(o.text)}">
        </div>
        <div class="eb-pair" ${showIn(forStyles('color'))}>
          ${colour('color', 'Button colour', o.color ?? EMBED_INK)}
          <div>
            <label for="embed-text-color"><span ${showIn('launcher')}>Icon colour</span><span ${showIn('button badge')}>Text colour</span></label>
            <select id="embed-text-color" name="text_color">
              <option value="auto"${selected(o.textColor === 'auto')}>Automatic</option>
              <option value="#ffffff"${selected(o.textColor === '#ffffff')}>White</option>
              <option value="#111111"${selected(o.textColor === '#111111')}>Black</option>
            </select>
          </div>
        </div>
        <div class="eb-pair">
          <div ${showIn(forStyles('height'))}>
            <div class="eb-height"><label for="embed-height"><span ${showIn('inline')}>Min. height</span><span ${showIn('iframe')}>Fixed height</span></label><input id="embed-height" name="height" type="number" min="400" max="2000" step="1" required value="${o.height}"><span>px</span></div>
          </div>
          <div ${showIn(forStyles('position'))}>
            <label for="embed-position">Corner</label>
            <select id="embed-position" name="position">
              <option value="right"${selected(o.position === 'right')}>Bottom right</option>
              <option value="left"${selected(o.position === 'left')}>Bottom left</option>
            </select>
          </div>
          <div>
            <label for="embed-theme">Theme</label>
            <select id="embed-theme" name="theme">
              <option value="auto"${selected(o.theme === 'auto')}>Use device</option>
              <option value="light"${selected(o.theme === 'light')}>Light</option>
              <option value="dark"${selected(o.theme === 'dark')}>Dark</option>
            </select>
          </div>
        </div>
        <label class="eb-check"><input type="checkbox" name="hide_details" value="1"${o.hideDetails ? ' checked' : ''}>
          <span>Hide meeting details above the calendar</span></label>
        <label class="eb-check"><input type="checkbox" name="colors" value="1"${o.accent || o.background ? ' checked' : ''}>
          <span>Use custom colours for this embed</span></label>
        <div class="eb-pair" id="eb-palette">
          ${colour('accent', 'Buttons and links', o.accent ?? EMBED_INK)}
          ${colour('bg', 'Background', o.background ?? APP_THEME_COLOR)}
        </div>
      </div>
      <button class="pu-btn pu-btn-ghost" type="submit" id="embed-update">Update preview</button>
    </fieldset>

    <section id="embed-install" aria-labelledby="embed-code-h">
      <h2 id="embed-code-h">Add to your site</h2>
      <p class="eb-advice">${installation} Paste the code, publish your changes and check the page on your phone.</p>
      <label class="pu-sr" for="pu-embed-code">Embed code</label>
      <textarea id="pu-embed-code" readonly rows="4" spellcheck="false">${escapeHtml(d.code)}</textarea>
      ${copyButton(true)}
    </section>
  </form>
  <p role="status" id="embed-status"></p>
</section>
<script src="/daybound/embed-builder.js" type="module"></script>` +
    dashboardShell.bottom(d.brandName)
  )
}

/** The sample site runs the exact snippet the host copies. The generator escapes all host-supplied values. */
export function embedPreviewPage(code: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Embed preview</title>
<link rel="stylesheet" href="/daybound/embed-preview.css">
</head>
<body>
<header>
  <strong><svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true" fill="currentColor">
    <path d="M0 26V15C0 7 6 1 14 1v25ZM16 1h11v11H16zM16 15h11v11H16z"/>
  </svg>Forma</strong>
  <span>Architecture &amp; interiors</span>
</header>
<main>
  <section class="intro">
    <h1>Visit our studio</h1>
    <p>Meet the team and tell us about your project.</p>
  </section>
  <div class="booking">${code}</div>
</main>
</body>
</html>`
}
