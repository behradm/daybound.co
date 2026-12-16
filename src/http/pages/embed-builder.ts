/**
 * Dashboard → event type → "Embed on your website" (Daybound pt2, embeds):
 * pick a style, set its options, see it on a sample page, copy the code.
 *
 * Works without JavaScript: the form is a GET that re-renders this page with
 * the new code and preview. With it, a small inline script updates the code
 * and the preview as the host changes options, from the same server-side
 * generator (`/embed/code`), so there is one source of the snippet.
 *
 * The preview (`embedPreviewPage`) is a sample website served by Daybound
 * itself with the real snippet on it, framed by this page only
 * (`frame-ancestors 'self'`): the corner styles need a whole page to sit in.
 */

import {
  EMBED_STYLES,
  EMBED_STYLE_LABELS,
  EMBED_STYLE_OPTIONS,
  TEXT_MAX,
  type SnippetOptions,
} from '../embed-snippets.js'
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

export function embedBuilderPage(d: EmbedBuilderData): string {
  const o = d.options
  const base = d.base
  const owners = d.ownerChoices ?? []
  const ownerField =
    owners.length > 1
      ? `<fieldset class="pu-fs">
      <legend>Whose meeting types</legend>
      <label for="embed-owner" class="pu-sr">Whose meeting types</label>
      <select id="embed-owner" name="owner">
        ${owners.map((o) => `<option value="${escapeHtml(o.value)}"${selected(o.selected)}>${escapeHtml(o.label)}</option>`).join('')}
      </select>
    </fieldset>`
      : ''
  const styleChoices = EMBED_STYLES.map((s) => {
    const label = EMBED_STYLE_LABELS[s]
    return `<label class="pu-check"><input type="radio" name="style" value="${s}"${o.style === s ? ' checked' : ''}>
        <span><strong>${escapeHtml(label.name)}</strong><br><span class="pu-muted" style="font-size:.875rem">${escapeHtml(label.help)}</span></span></label>`
  }).join('\n      ')

  return (
    dashboardShell.top(d, 'Embed on your website', 'events') +
    `<section class="pu-card" aria-labelledby="embed-h">
  <p style="margin:0 0 .5rem"><a href="${escapeHtml(d.back.href)}">&larr; ${escapeHtml(d.back.label)}</a></p>
  <h1 id="embed-h">Embed on your website</h1>
  <p class="pu-muted">Put <a href="${escapeHtml(d.bookingUrl)}" target="_blank" rel="noopener">${escapeHtml(d.targetName)}</a> on your own site: pick a style, adjust it, copy the code, and paste it into your site&rsquo;s HTML.</p>
  ${d.warning ? `<p class="pu-notice" role="status">${escapeHtml(d.warning)}</p>` : ''}

  <form id="pu-embed-form" method="get" action="${escapeHtml(base)}">
    ${ownerField}
    <fieldset class="pu-fs">
      <legend>Style</legend>
      ${styleChoices}
    </fieldset>

    <fieldset class="pu-fs">
      <legend>Options</legend>
      <div data-for="${forStyles('text')}">
        <label for="embed-text">Button text</label>
        <input id="embed-text" name="text" maxlength="${TEXT_MAX}" value="${escapeHtml(o.text)}">
        <p class="pu-help">For the chat-style launcher, this is what screen readers announce.</p>
      </div>
      <div data-for="${forStyles('color')}" class="pu-form-row" style="justify-content:flex-start;gap:1.5rem">
        <div>
          <label for="embed-color">Button colour</label>
          <input id="embed-color" name="color" type="color" value="${escapeHtml(o.color ?? '#0e7c4c')}">
        </div>
        <div>
          <label for="embed-text-color">Button text colour</label>
          <select id="embed-text-color" name="text_color">
            <option value="auto"${selected(o.textColor === 'auto')}>Automatic (readable)</option>
            <option value="#ffffff"${selected(o.textColor === '#ffffff')}>White</option>
            <option value="#111111"${selected(o.textColor === '#111111')}>Black</option>
          </select>
        </div>
      </div>
      <div data-for="${forStyles('position')}">
        <label for="embed-position">Corner</label>
        <select id="embed-position" name="position">
          <option value="right"${selected(o.position === 'right')}>Bottom right</option>
          <option value="left"${selected(o.position === 'left')}>Bottom left</option>
        </select>
      </div>
      <div data-for="${forStyles('height')}">
        <label for="embed-height">Starting height (pixels)</label>
        <input id="embed-height" name="height" type="number" min="400" max="2000" step="10" value="${o.height}">
      </div>
      <label for="embed-theme">Theme</label>
      <select id="embed-theme" name="theme">
        <option value="auto"${selected(o.theme === 'auto')}>Follow the visitor&rsquo;s device</option>
        <option value="light"${selected(o.theme === 'light')}>Light</option>
        <option value="dark"${selected(o.theme === 'dark')}>Dark</option>
      </select>
      <label class="pu-check"><input type="checkbox" name="hide_details" value="1"${o.hideDetails ? ' checked' : ''}>
        <span>Hide photo, title and description (show only the calendar)</span></label>
      <label class="pu-check"><input type="checkbox" name="colors" value="1"${o.accent || o.background ? ' checked' : ''}>
        <span>Use different colours on this embed</span></label>
      <div class="pu-form-row" style="justify-content:flex-start;gap:1.5rem">
        <div>
          <label for="embed-accent">Buttons and links</label>
          <input id="embed-accent" name="accent" type="color" value="${escapeHtml(o.accent ?? '#0e7c4c')}">
        </div>
        <div>
          <label for="embed-bg">Background</label>
          <input id="embed-bg" name="bg" type="color" value="${escapeHtml(o.background ?? '#fafaf7')}">
        </div>
      </div>
      <p class="pu-help">Unticked, the embed wears your booking page&rsquo;s own look.</p>
    </fieldset>
    <p style="margin-top:1rem"><button class="pu-btn pu-btn-ghost" type="submit" id="embed-update">Update preview</button></p>
  </form>
</section>

<section class="pu-card" aria-labelledby="embed-preview-h">
  <h2 id="embed-preview-h">Preview</h2>
  <p class="pu-help">A sample web page with your code on it. Booking here makes a real booking.</p>
  <iframe id="pu-embed-preview" src="${escapeHtml(`${base}/preview?${d.query}`)}" title="Preview of the embed on a sample web page"
    style="display:block;width:100%;height:600px;border:1px solid var(--pu-line);border-radius:12px;background:#fff"></iframe>
</section>

<section class="pu-card" aria-labelledby="embed-code-h">
  <h2 id="embed-code-h">Your code</h2>
  <label class="pu-sr" for="pu-embed-code">Embed code</label>
  <textarea id="pu-embed-code" readonly rows="4" style="width:100%;font-family:var(--pu-font-mono,monospace);font-size:.8125rem" onclick="this.select()">${escapeHtml(d.code)}</textarea>
  <p style="margin-top:.75rem"><button type="button" class="pu-btn" id="embed-copy"
    onclick="var b=this,c=document.getElementById('pu-embed-code'),f=function(){c.focus();c.select()};if(navigator.clipboard){navigator.clipboard.writeText(c.value).then(function(){b.textContent='Copied';setTimeout(function(){b.textContent='Copy code'},1500)}).catch(f)}else{f()}">Copy code</button></p>
  <p class="pu-help">Paste it into your website&rsquo;s HTML where the booking page should appear. The floating button and the launcher sit in the corner wherever you paste them; put them on every page, for example in the site footer.</p>
  <p class="pu-help" role="status" aria-live="polite" id="embed-status"></p>
</section>
<script>(function(){
var f=document.getElementById('pu-embed-form'),code=document.getElementById('pu-embed-code'),pv=document.getElementById('pu-embed-preview'),st=document.getElementById('embed-status'),base=f.getAttribute('action'),t=0;
document.getElementById('embed-update').hidden=true;
function show(){var s=f.querySelector('input[name=style]:checked');var v=s?s.value:'inline';
[].forEach.call(f.querySelectorAll('[data-for]'),function(e){e.hidden=e.getAttribute('data-for').split(' ').indexOf(v)<0})}
function update(){clearTimeout(t);t=setTimeout(function(){
var q=new URLSearchParams(new FormData(f)).toString();
fetch(base+'/code?'+q,{credentials:'same-origin'}).then(function(r){if(!r.ok)throw 0;return r.text()}).then(function(c){code.value=c;st.textContent='Code updated'}).catch(function(){st.textContent='Could not update the code. Reload the page.'});
pv.src=base+'/preview?'+q;history.replaceState(null,'',base+'?'+q)},300)}
f.addEventListener('change',function(e){if(e.target.name==='owner'){location.href=base+'?'+new URLSearchParams(new FormData(f)).toString();return}show();update()});f.addEventListener('input',update);
f.addEventListener('submit',function(e){e.preventDefault();update()});show()})()</script>` +
    dashboardShell.bottom(d.brandName)
  )
}

/**
 * The preview: a plain sample website with the snippet on it, so the corner
 * styles have a page to sit on and the inline ones have text around them.
 * `code` comes from `embedSnippet`, which escapes every option it writes.
 */
export function embedPreviewPage(code: string): string {
  const para =
    '<p>This is a sample page standing in for your website. Your visitors see your own content here, with the booking page where you put the code.</p>'
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Embed preview</title>
<style>
body{margin:0;font:16px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;background:#f5f5f2;color:#1d1d1b}
.site-nav{display:flex;gap:1.25rem;align-items:center;padding:14px 24px;background:#fff;border-bottom:1px solid #e4e4de}
.site-nav b{margin-right:auto}
.site{max-width:820px;margin:0 auto;padding:28px 20px 120px}
.ph{height:10px;border-radius:5px;background:#e2e2dc;margin:10px 0}
</style>
</head>
<body>
<nav class="site-nav" aria-label="Sample site"><b>Your website</b><span>About</span><span>Services</span><span>Contact</span></nav>
<main class="site">
<h1>Talk to us</h1>
${para}
<div class="ph" style="width:92%"></div><div class="ph" style="width:76%"></div>
${code}
${para}
<div class="ph" style="width:84%"></div><div class="ph" style="width:60%"></div>
</main>
</body>
</html>`
}
