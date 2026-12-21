// The booking page in a panel (pages/onboarding.ts previewFrame): on a
// computer, a phone or a sketch of the host's website. A new render loads on
// top and fades in. Hovering over a part of it offers to change that part;
// `pick` is told which. Used by onboarding and by Personalise, with the
// brand rules both share.

/** The product's own green, for a page without a brand colour. */
export const STANDARD_ACCENT = '#0e7c4c'
const HEX = /^#[0-9a-f]{6}$/i

const PHONE = { width: 390, height: 844 }

const PARTS = [
  ['.pu-host-name', 'name', 'Edit name'],
  ['.pu-host-org', 'org', 'Edit role'],
  ['.db-bio', 'bio', 'Edit about'],
  ['.db-avatar', 'photo', 'Change photo'],
  ['.pu-look-logo', 'logo', 'Change logo'],
  ['.pu-event-header h1, .pu-event-header > p.pu-muted', 'meeting', 'Edit meeting'],
  ['.pu-cal', 'colour', 'Brand colour'],
  ['.pu-slots', 'type', 'Font and corners'],
  ['.db-cover', 'background', 'Change background'],
]

const HIGHLIGHT =
  '[data-ob-on]{outline:calc(2px / var(--ob-s)) solid #141412!important;outline-offset:calc(4px / var(--ob-s));border-radius:calc(6px / var(--ob-s))}' +
  'body[data-ob-on]{outline-offset:calc(-8px / var(--ob-s));border-radius:0}' +
  '.ob-tag{position:fixed;z-index:2147483647;pointer-events:none;padding:calc(6px / var(--ob-s)) calc(11px / var(--ob-s));border-radius:99px;' +
  'background:#141412;color:#fff;font:600 calc(13px / var(--ob-s))/1 Inter,system-ui,sans-serif;letter-spacing:0;white-space:nowrap;' +
  'box-shadow:0 0 0 calc(1px / var(--ob-s)) rgb(255 255 255 / 22%),0 calc(4px / var(--ob-s)) calc(14px / var(--ob-s)) rgb(0 0 0 / 28%)}' +
  '[data-ob-dark] [data-ob-on]{outline-color:#fff!important}' +
  '[data-ob-dark] .ob-tag{background:#fff;color:#141412;box-shadow:0 calc(4px / var(--ob-s)) calc(14px / var(--ob-s)) rgb(0 0 0 / 35%)}'

/** Light text means a dark page, however it got dark: a dark look, the Style setting or the guest's system. */
function darkPage(doc) {
  const [r, g, b] = (getComputedStyle(doc.body).color.match(/[\d.]+/g) || []).map(Number)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 140
}

/** The background swatches, drawn in the brand's colour. */
export function drawBackdrops(field) {
  const styles = document.querySelector('link[data-backdrops]')
  const url = new URL(styles.href)
  url.searchParams.set('tint', field('tint').value || (url.searchParams.has('personalise') ? '' : field('accent').value))
  styles.href = url.href
}

/** A chosen background is drawn in the brand colour, or grey without one; no background, no colour. */
export function tintForBackdrop(field, preset) {
  if (!preset) field('tint').value = ''
  else if (!field('tint').value) field('tint').value = field('accent').value || '#8a8a8a'
}

/** A colour picker and its hex field, in step, setting the brand colour; `changed` follows each change. */
export function colourControls(picked, hex, field, changed) {
  function apply(value) {
    if (!HEX.test(value)) return
    const was = field('accent').value
    field('accent').value = value.toLowerCase()
    // The background follows the brand colour while it was drawn in it.
    if (field('tint').value && (!was || field('tint').value === was)) field('tint').value = value.toLowerCase()
    drawBackdrops(field)
    changed()
  }
  picked.addEventListener('input', () => {
    hex.value = picked.value
    apply(picked.value)
  })
  hex.addEventListener('input', () => {
    if (HEX.test(hex.value)) picked.value = hex.value
    apply(hex.value)
  })
}

/**
 * The part clicked in the preview, edited in a box beside it: `edit` fills the
 * box from that part's `template[data-editor]` (pages/onboarding.ts editors)
 * and `wire` binds its controls. A click outside or Escape closes it.
 */
export function editorPopover(pop, wire) {
  let open = false
  function close() {
    pop.hidden = true
    open = false
  }
  document.addEventListener('pointerdown', (event) => {
    if (open && !pop.contains(event.target)) close()
  })
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && open) close()
  })
  function edit(part, iframe, scale) {
    const template = document.querySelector('template[data-editor="' + part.kind + '"]')
    pop.replaceChildren(template.content.cloneNode(true))
    open = true
    wire(part.kind)
    pop.hidden = false
    // Under the part, in the page's own coordinates; the frame is scaled.
    const frameBox = iframe.getBoundingClientRect()
    const box = part.el === part.el.ownerDocument.body ? { left: 24 / scale, top: 24 / scale, bottom: 60 / scale } : part.el.getBoundingClientRect()
    const left = Math.min(frameBox.left + box.left * scale, window.innerWidth - pop.offsetWidth - 16)
    let top = frameBox.top + box.bottom * scale + 10
    if (top + pop.offsetHeight > window.innerHeight - 16) top = Math.max(16, frameBox.top + box.top * scale - pop.offsetHeight - 10)
    pop.style.left = Math.max(16, left) + 'px'
    pop.style.top = top + 'px'
    const first = pop.querySelector('input, textarea, select, button')
    if (first) first.focus()
  }
  return { edit, close }
}

/** The browser's file chooser for a logo or photo; `chosen` gets the file. */
export function chooseImage(chosen) {
  const chooser = document.createElement('input')
  chooser.type = 'file'
  chooser.accept = 'image/png,image/jpeg,image/webp'
  chooser.addEventListener('change', () => chosen(chooser.files[0]))
  chooser.click()
}

export async function storeImage(file, kind, csrf) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Use a PNG, JPEG or WebP image.')
  if (file.size > 5 * 1024 * 1024) throw new Error('That file is larger than 5 MB.')
  const body = new FormData()
  body.set('csrf', csrf)
  body.set('kind', kind)
  body.set('file', file)
  const res = await fetch('/dashboard/welcome/image', { method: 'POST', body, credentials: 'same-origin' })
  const data = await res.json().catch(() => null)
  if (!data || !data.ok) throw new Error((data && data.message) || 'That upload didn’t work. Try again.')
  return data
}

export function lookPreview(frame, { draft = null, pick = null } = {}) {
  // A sample meeting shows the layout without offering an edit that cannot be saved.
  const editableParts = PARTS.filter(([, kind]) => kind !== 'meeting' || document.querySelector('template[data-editor="meeting"]'))
  if (frame.closest('.ob-pz')) editableParts.push(['.db-person', 'card', 'Change profile card'])
  const switcher = frame.querySelector('.ob-views')
  let front = frame.querySelector('iframe')
  let back = front.cloneNode()
  back.removeAttribute('src')
  back.classList.add('ob-next')
  frame.append(back)
  let loading = false
  let queued = null
  let timer

  // The website sketch sits in a browser window, under the view switcher when there is one.
  const WINDOW = { top: switcher ? 76 : 24, bar: 38, pad: 24, width: 1280, radius: 14 }
  let scale = 1
  function fit() {
    const { clientWidth: w, clientHeight: h } = frame
    if (!w || !h) return
    const view = frame.dataset.view
    let width
    let height
    let top = ''
    let radius = ''
    if (view === 'mobile') {
      ;({ width, height } = PHONE)
      scale = Math.min((h - 96) / height, (w - 48) / width, 1)
    } else if (view === 'site') {
      const room = h - WINDOW.top - WINDOW.bar - WINDOW.pad
      width = WINDOW.width
      scale = Math.min((w - WINDOW.pad * 2) / width, 1)
      height = room / scale
      top = WINDOW.top + WINDOW.bar + room / 2 + 'px'
      radius = '0 0 ' + WINDOW.radius / scale + 'px ' + WINDOW.radius / scale + 'px'
    } else {
      width = w < 600 ? 390 : Math.max(w, 1000)
      scale = Math.min(w / width, 1)
      height = h / scale
    }
    for (const iframe of [front, back]) {
      try {
        iframe.contentDocument.documentElement.style.setProperty('--ob-s', String(scale))
      } catch {}
      iframe.style.width = width + 'px'
      iframe.style.height = height + 'px'
      iframe.style.top = top
      iframe.style.borderRadius = radius
      iframe.style.transform = 'translate(-50%, -50%) scale(' + scale + ')'
    }
  }
  if ('ResizeObserver' in window) new ResizeObserver(fit).observe(frame)
  fit()

  function load(target) {
    if (loading) {
      queued = target
      return
    }
    loading = true
    // Replacing keeps every keystroke out of the browser's Back stack.
    if (back.contentWindow) back.contentWindow.location.replace(target)
    else back.src = target
  }
  function landed(event) {
    if (event.target === front && !loading) return editable(front)
    if (!loading || event.target !== back) return
    const shown = back
    editable(shown)
    shown.classList.add('ob-ready')
    setTimeout(() => {
      front.classList.add('ob-next')
      shown.classList.remove('ob-next', 'ob-ready')
      back = front
      front = shown
      loading = false
      if (queued) {
        const target = queued
        queued = null
        load(target)
      }
    }, 320)
  }
  front.addEventListener('load', landed)
  back.addEventListener('load', landed)

  function refresh(delay = 300) {
    if (!draft) return
    clearTimeout(timer)
    timer = setTimeout(() => load(draft()), delay)
  }
  function view(id) {
    frame.dataset.view = id
    for (const button of switcher.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.view === id))
    fit()
    refresh(0)
  }
  if (switcher && draft) {
    switcher.hidden = false
    switcher.addEventListener('click', (event) => {
      const button = event.target.closest('[data-view]')
      if (button && frame.dataset.view !== button.dataset.view) view(button.dataset.view)
    })
  }

  // ---- a note over the preview ----
  const snack = frame.querySelector('.ob-snack')
  let snackTimer
  function note(text) {
    snack.querySelector('[data-snack-text]').textContent = text
    snack.hidden = false
    requestAnimationFrame(() => snack.classList.add('on'))
    clearTimeout(snackTimer)
    snackTimer = setTimeout(hideNote, 15000)
  }
  function hideNote() {
    if (snack.hidden) return
    snack.classList.remove('on')
    setTimeout(() => (snack.hidden = true), 250)
  }
  snack.querySelector('[data-snack-close]').addEventListener('click', hideNote)

  // ---- editing in place: hover over a part of the preview, click to change it ----
  // The preview's card is inert and lets the pointer through (look-routes.ts
  // lookPreviewPage), so a guest's links never work in it — and every event
  // lands on the page behind it. The part under the pointer is found by where
  // each part is drawn instead.
  const within = (el, x, y) => {
    const box = el.getBoundingClientRect()
    return box.width > 0 && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
  }
  function partAt(doc, x, y) {
    for (const [selector, kind, label] of editableParts) {
      const el = Array.from(doc.querySelectorAll(selector)).find((candidate) => within(candidate, x, y))
      if (el) return { el, kind, label }
    }
    // Anything outside the card is the page's background.
    if (Array.from(doc.querySelectorAll('.pu-wrap, .pu-foot')).some((el) => within(el, x, y))) return null
    return { el: doc.body, kind: 'background', label: 'Change background' }
  }

  function editable(iframe) {
    if (!pick) return
    let doc
    try {
      doc = iframe.contentDocument
    } catch {
      return
    }
    // The website sketch shows the page inside another frame; it is not edited.
    if (!doc || !doc.body || !doc.querySelector('.pu-wrap') || doc.body.dataset.obEditable) return
    doc.body.dataset.obEditable = '1'
    doc.documentElement.style.setProperty('--ob-s', String(scale))
    const style = doc.createElement('style')
    style.textContent = HIGHLIGHT
    doc.head.append(style)
    if (darkPage(doc)) doc.documentElement.dataset.obDark = ''
    const tag = doc.createElement('div')
    tag.className = 'ob-tag'
    tag.hidden = true
    doc.body.append(tag)
    doc.addEventListener('mousemove', (event) => show(doc, partAt(doc, event.clientX, event.clientY)))
    doc.addEventListener('mouseleave', () => show(doc, null))
    doc.addEventListener(
      'click',
      (event) => {
        const part = partAt(doc, event.clientX, event.clientY)
        if (!part) return
        event.preventDefault()
        event.stopPropagation()
        pick(part, iframe, scale)
      },
      true,
    )
  }

  function show(doc, part) {
    const tag = doc.querySelector('.ob-tag')
    const on = doc.querySelector('[data-ob-on]')
    if (part && part.el === on) return
    if (on) on.removeAttribute('data-ob-on')
    tag.hidden = !part
    doc.body.style.cursor = part ? 'pointer' : ''
    if (!part) return
    part.el.setAttribute('data-ob-on', '')
    tag.textContent = '✎ ' + part.label
    const box = part.el === doc.body ? { left: 12 / scale, top: 12 / scale } : part.el.getBoundingClientRect()
    tag.style.left = Math.max(4, box.left) + 'px'
    tag.style.top = Math.max(4, box.top - tag.offsetHeight - 8 / scale) + 'px'
  }

  /** Point at a part from outside the preview, as hovering over it would; null to stop. */
  function mark(kind) {
    let doc
    try {
      doc = front.contentDocument
    } catch {
      return
    }
    if (!doc || !doc.body || !doc.body.dataset.obEditable) return
    const found = editableParts.find(([, k]) => k === kind)
    const el = found && (kind === 'background' ? doc.body : doc.querySelector(found[0]))
    show(doc, el ? { el, kind, label: found[2] } : null)
  }

  if (front.contentDocument && front.contentDocument.readyState === 'complete') editable(front)
  return { load, refresh, view, note, hideNote, mark }
}
