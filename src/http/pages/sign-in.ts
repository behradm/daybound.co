import { APP_THEME_COLOR } from '../styles.js'
import { escapeHtml } from './booking.js'
import { appIcon } from './dashboard-icons.js'

const prints = [
  ['alpenglow', 'Alpenglow', 'alpenglow.webp'],
  ['casa', 'Casa', 'casa.webp'],
  ['grove', 'Grove', 'grove.svg'],
  ['coast', 'Golden hour', 'sunset.webp'],
  ['ribbon', 'Ribbon', 'ribbon.svg'],
] as const

/** Shared by the form, inbox and link confirmation. Nothing in the clock needs account data. */
export function signInShell(brandName: string, content: string): string {
  const title = escapeHtml(brandName)
  const swatches = prints.map(([id, name, file]) =>
    `<button type="button" class="swatch" data-print="${id}" aria-label="${name}" title="${name}" aria-pressed="${id === 'alpenglow'}"><img src="/daybound/${file}" alt=""></button>`,
  ).join('\n')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sign in · ${title}</title>
<meta name="robots" content="noindex">
<meta name="theme-color" content="${APP_THEME_COLOR}">
<link rel="icon" href="/daybound/mark.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/inter-variable.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/daybound/sign-in.css">
<link rel="stylesheet" href="/daybound/transitions.css">
<script src="/daybound/clock.js" defer></script>
</head>
<body>
  <div class="panel">
    <header><a class="pu-mark" href="/">${escapeHtml(brandName.toLowerCase())}<span>:</span></a></header>
    <main>${content}</main>
  </div>
  <aside class="clock" aria-label="Personalise your clock" data-art="alpenglow" data-face="modern">
    <img class="art" src="/daybound/alpenglow.webp" alt="">
    <canvas class="art" hidden></canvas>
    <div class="clock-ui" hidden>
      <time>
        <span class="date"></span>
        <span class="digits"></span>
        <svg class="dial" aria-hidden="true" viewBox="0 0 100 100" fill="currentColor">
          ${Array.from({ length: 12 }, (_, i) => `<rect x="49" y="2" width="2" height="${i % 3 === 0 ? 8 : 4}" rx="1" transform="rotate(${i * 30} 50 50)"/>`).join('')}
          <g stroke="currentColor" stroke-linecap="round">
            <path class="hour" d="M50 50V25" stroke-width="5"/>
            <path class="minute" d="M50 50V16" stroke-width="3"/>
          </g>
          <circle cx="50" cy="50" r="1.5" fill="#141412"/>
        </svg>
      </time>
      <button class="expand glass" type="button" aria-label="Expand clock" title="Expand clock">${appIcon('expand', 20)}${appIcon('close', 20)}</button>
      <div class="palette glass" role="group" aria-label="Clock design">
        ${swatches}
        <button type="button" class="photo" aria-label="Try your own photo on this page only" title="Try a photo · stays on this page" aria-pressed="false">${appIcon('addPhoto', 21)}</button>
        <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" hidden>
        <button type="button" class="face" aria-label="Change clock face" title="Change clock face">Aa</button>
      </div>
      <p class="feedback" role="status"></p>
    </div>
  </aside>
</body></html>`
}
