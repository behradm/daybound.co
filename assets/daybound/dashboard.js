import { dismissSnack } from './save-bar.js'
import './swatches.js'

const theme = document.querySelector('.db-theme')
const root = document.documentElement
theme.hidden = false
theme.setAttribute('aria-pressed', String(root.dataset.theme === 'dark'))
theme.addEventListener('click', () => {
  const dark = root.dataset.theme !== 'dark'
  root.dataset.theme = dark ? 'dark' : 'light'
  theme.setAttribute('aria-pressed', String(dark))
  try { localStorage.setItem('daybound.theme', root.dataset.theme) } catch { /* Per-page choice only. */ }
})

// Native disclosures still open the account menu and event actions without JS; this closes them like menus.
const closeOutside = (event) => {
  for (const panel of document.querySelectorAll('.db-more[open], .db-me[open]')) {
    if (!panel.contains(event.target)) panel.open = false
  }
}
document.addEventListener('click', closeOutside)
document.addEventListener('focusin', closeOutside)
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return
  const panel = document.querySelector('.db-more[open], .db-me[open]')
  if (!panel) return
  panel.open = false
  panel.querySelector('summary').focus()
})

const wireCopy = (button) => {
  button.hidden = false
  const label = button.querySelector('span')
  let timer
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copy)
      button.dataset.copied = ''
      label.textContent = 'Copied'
      clearTimeout(timer)
      timer = setTimeout(() => {
        delete button.dataset.copied
        label.textContent = 'Copy link'
      }, 1600)
    } catch {
      const details = button.parentElement.querySelector('.db-more')
      if (details) {
        details.open = true
        const url = details.querySelector('input')
        url.focus()
        url.select()
      } else {
        window.prompt('Copy your booking link', button.dataset.copy)
      }
    }
  })
}
for (const button of document.querySelectorAll('.db-copy')) wireCopy(button)

// Some hosts use UTC or schedule without a connected calendar. Hiding
// suggestions here doesn't change any settings or affect a different host.
const hideSetup = document.querySelector('.db-hide-setup')
if (hideSetup) {
  const panel = hideSetup.closest('.db-setup')
  const key = 'daybound.setup.hidden.' + hideSetup.dataset.host
  try { panel.hidden = localStorage.getItem(key) === '1' } catch { /* Storage is optional. */ }
  hideSetup.hidden = false
  hideSetup.addEventListener('click', () => {
    panel.hidden = true
    document.querySelector('.db-views [aria-current]').focus({ preventScroll: true })
    try { localStorage.setItem(key, '1') } catch { /* This page only. */ }
  })
}

// A link or form inside a [data-swap] region that answers with this same page replaces just the
// regions, so changing a tab, a period or a schedule doesn't reload the page around them.
// Only the latest request's answer is used: an older one, arriving late, would put back what a newer one replaced.
let latest = 0
const swap = async (url, init, focusSelector, form) => {
  const request = ++latest
  const busy = [...document.querySelectorAll('[data-swap]')]
  for (const region of busy) region.setAttribute('aria-busy', 'true')
  const res = await fetch(url, init).catch(() => null)
  const html = res && (await res.text().catch(() => null))
  if (request !== latest) return
  const regions = busy.map((region) => document.getElementById(region.id))
  if (html === null) {
    for (const region of regions) region.removeAttribute('aria-busy')
    if (form) form.submit()
    else location.assign(url)
    return
  }
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const pairs = regions.map((region) => [region, doc.getElementById(region.id)])
  if (res.redirected || pairs.some(([, next]) => !next)) {
    // Another page came back: a new schedule's editor, or an error.
    if (res.redirected || !init) return location.assign(res.url)
    document.body.replaceWith(doc.body)
    return
  }
  document.querySelector('.db-snack')?.remove()
  const was = new Map([...document.querySelectorAll('[data-swap] [data-key]')].map((item) => [item.dataset.key, item.getBoundingClientRect().top]))
  for (const [region, next] of pairs) {
    const items = next.querySelectorAll('[data-key]')
    // A list of cards keeps the cards it had, so only its new ones fade in; another region fades in
    // only when it reads differently: its neighbours' links change too, their content doesn't.
    if (items.length) for (const item of items) { if (!was.has(item.dataset.key)) item.dataset.swapped = '' }
    else if (next.textContent !== region.textContent) next.dataset.swapped = ''
    region.replaceWith(next)
  }
  // A card that moved, such as a new default going to the top, slides from where it was.
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (const item of document.querySelectorAll('[data-swap] [data-key]')) {
      const shift = (was.get(item.dataset.key) ?? item.getBoundingClientRect().top) - item.getBoundingClientRect().top
      if (!shift) continue
      const keyframes = { translate: [`0 ${shift}px`, '0 0'] }
      if (shift > 0) keyframes.zIndex = [1, 1]
      item.animate(keyframes, { duration: 520, easing: 'cubic-bezier(.2, .8, .2, 1)' })
    }
  }
  const toast = doc.querySelector('.db-snack')
  if (toast) {
    pairs[0][1].before(toast)
    dismissSnack(toast)
  }
  document.querySelector(focusSelector)?.focus()
  if (!init) history.replaceState(null, '', url)
}

document.addEventListener('click', (event) => {
  const link = event.target.closest('[data-swap] a[href]')
  if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  if (link.target || link.origin !== location.origin || link.pathname !== location.pathname) return
  event.preventDefault()
  swap(link.href, undefined, `[data-swap] a[href="${CSS.escape(link.getAttribute('href'))}"]`)
})

document.addEventListener('submit', (event) => {
  const form = event.target.closest('[data-swap] form[method=post]')
  if (!form || event.defaultPrevented) return
  event.preventDefault()
  if (document.querySelector('[data-swap][aria-busy]')) return
  swap(form.action, { method: 'POST', body: new FormData(form) }, `[data-swap] form[action="${CSS.escape(form.getAttribute('action'))}"] :is(button, select, input:not([type=hidden]))`, form)
})

// requestSubmit, not submit: it fires the submit event, so a form in a [data-swap] region still updates in place.
document.addEventListener('change', (event) => {
  const control = event.target
  if (control.matches('[data-autosubmit]')) control.form.requestSubmit()
  else if (control.matches('[data-when]')) {
    const when = document.querySelector('[data-book-when]')
    if (when) when.textContent = control.dataset.when
  }
})

// A meeting's on/off switch saves at once and redraws only its own card.
document.addEventListener('change', async (event) => {
  const form = event.target.closest('.db-visible')
  if (!form) return
  const card = form.closest('[data-meeting]')
  const selector = `[data-meeting="${CSS.escape(card.dataset.meeting)}"]`
  const body = new FormData(form)
  form.setAttribute('aria-busy', 'true')
  event.target.disabled = true
  try {
    const res = await fetch(form.action, { method: 'POST', body })
    if (!res.ok) throw new Error()
    const next = new DOMParser().parseFromString(await res.text(), 'text/html').querySelector(selector)
    if (!next) throw new Error()
    const focused = document.activeElement === event.target || document.activeElement === document.body
    card.replaceWith(next)
    next.querySelectorAll('.db-copy').forEach(wireCopy)
    if (focused) next.querySelector('.db-visible input[name=active]').focus({ preventScroll: true })
  } catch {
    // Show what was really saved, not what was clicked.
    location.reload()
  }
})
