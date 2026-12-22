// The booking page behind the form's panel (pages/onboarding.ts
// previewFrame): on a computer, a phone or a sketch of the host's website,
// in the room the panel leaves (--ob-left). A new render loads on top and
// fades in. The page can zoom to the part being changed. Hovering over a
// part of it offers to change that part; `pick` is told which. Used by
// onboarding and by Personalise, with the brand rules both share.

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

/** What each part's box is called, by its `template[data-editor]`. */
const EDITING = {
  name: 'Edit your name',
  org: 'Edit role and company',
  bio: 'Edit about you',
  logo: 'Edit logo',
  meeting: 'Edit meeting name and description',
  colour: 'Edit brand colour',
  type: 'Edit font and corners',
  background: 'Edit background',
}

// Sized to stay 2px and 13px on screen: --ob-s is the scale the page is drawn
// at, zoom included; --ob-f the frame's alone, for the tag, which is not zoomed.
const HIGHLIGHT =
  '[data-ob-on]{outline:calc(2px / var(--ob-s)) solid #141412!important;outline-offset:calc(4px / var(--ob-s));border-radius:calc(6px / var(--ob-s))}' +
  // The background is outlined as the room beside the panel (--ob-c), not as the body, which the zoom moves.
  'body[data-ob-on]{outline:0!important}' +
  'html:has(>body[data-ob-on])::after{content:"";position:fixed;z-index:2147483646;pointer-events:none;inset:calc(8px / var(--ob-f));' +
  'left:calc(var(--ob-c, 0px) + 8px / var(--ob-f));border-radius:calc(10px / var(--ob-f));outline:calc(2px / var(--ob-f)) solid #141412}' +
  '.ob-tag{position:fixed;z-index:2147483647;pointer-events:none;padding:calc(6px / var(--ob-f)) calc(11px / var(--ob-f));border-radius:99px;' +
  'background:#141412;color:#fff;font:600 calc(13px / var(--ob-f))/1 Inter,system-ui,sans-serif;letter-spacing:0;white-space:nowrap;' +
  'box-shadow:0 0 0 calc(1px / var(--ob-f)) rgb(255 255 255 / 22%),0 calc(4px / var(--ob-f)) calc(14px / var(--ob-f)) rgb(0 0 0 / 28%)}' +
  '[data-ob-dark] [data-ob-on],html[data-ob-dark]::after{outline-color:#fff!important}' +
  '[data-ob-dark] .ob-tag{background:#fff;color:#141412;box-shadow:0 calc(4px / var(--ob-f)) calc(14px / var(--ob-f)) rgb(0 0 0 / 35%)}'

// Zooming draws the page's body larger; the backdrop is moved out of it, so it stays put and fills the frame.
const ZOOMABLE =
  'body{transform-origin:0 0;transition:transform 1s cubic-bezier(.65,0,.2,1)}html[data-ob-zoom]{overflow:hidden}' +
  '@media (prefers-reduced-motion:reduce){body{transition:none}}'
const MAX_ZOOM = 1.9
/** The space kept around the zoomed part, on the frame's own scale. */
const GAP = 24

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

/** The box's colour picker and hex field, starting at the brand colour. */
export function colourEditor(pop, field, changed) {
  const picked = pop.querySelector('[data-colour]')
  const hex = pop.querySelector('[data-colour-hex]')
  picked.value = hex.value = field('accent').value || field('tint').value || STANDARD_ACCENT
  colourControls(picked, hex, field, changed)
}

/** The box's `data-bind` controls, each showing and setting the form field it names; `changed` follows with that field and how long to wait. */
export function bindControls(pop, field, changed) {
  for (const control of pop.querySelectorAll('[data-bind]')) {
    const target = field(control.dataset.bind)
    control.value = target.value
    control.addEventListener('input', () => {
      target.value = control.value
      changed(target, control.tagName === 'SELECT' ? 0 : 450)
    })
  }
}

/** The box's buttons carrying `attribute`, the one for `current` pressed; `picked` gets the value of the one clicked. */
export function choices(pop, attribute, current, picked) {
  const buttons = Array.from(pop.querySelectorAll('[' + attribute + ']'))
  for (const button of buttons) {
    const value = button.getAttribute(attribute)
    button.setAttribute('aria-pressed', String(value === current))
    button.addEventListener('click', () => {
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === button))
      picked(value)
    })
  }
}

/**
 * The part clicked in the preview, edited in a box beside it: `edit` fills the
 * box from that part's `template[data-editor]` (pages/onboarding.ts editors)
 * and `wire` binds its controls. A click outside or Escape closes it, and
 * focus goes back to where it was before the box opened.
 */
export function editorPopover(pop, wire) {
  let open = false
  let opener = null
  function close() {
    if (!open) return
    const inside = pop.contains(document.activeElement)
    open = false
    pop.classList.add('ob-closing')
    setTimeout(() => {
      pop.classList.remove('ob-closing')
      if (!open) pop.hidden = true
    }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180)
    if (inside && opener && opener.isConnected) opener.focus({ preventScroll: true })
  }
  // A press in the preview counts too: it reaches this page as one on the frame (lookPreview editable).
  document.addEventListener('pointerdown', (event) => {
    if (open && !pop.contains(event.target)) close()
  })
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && open) close()
  })
  // Enter in a one-line field is done.
  pop.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || !event.target.matches('input')) return
    event.preventDefault()
    close()
  })
  function edit(part, iframe, scale) {
    const template = document.querySelector('template[data-editor="' + part.kind + '"]')
    if (!pop.contains(document.activeElement)) opener = document.activeElement
    pop.setAttribute('aria-label', EDITING[part.kind])
    pop.replaceChildren(template.content.cloneNode(true))
    open = true
    wire(part.kind)
    pop.classList.remove('ob-closing')
    // Each part's box comes in afresh, also in place of another's.
    pop.hidden = true
    void pop.offsetWidth
    pop.hidden = false
    // Under the part, in the page's own coordinates; the frame is scaled.
    const frameBox = iframe.getBoundingClientRect()
    const beside = (parseFloat(getComputedStyle(iframe).getPropertyValue('--ob-left')) || 0) + 24
    const box = part.el === part.el.ownerDocument.body ? { left: beside / scale, top: 24 / scale, bottom: 60 / scale } : part.el.getBoundingClientRect()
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

/**
 * A button for each part's box, for the keyboard, which cannot reach into the
 * preview; each shows over the preview only while it has focus. `open` opens a
 * part's box as clicking it would.
 */
export function editorButtons(frame, open) {
  const group = document.createElement('div')
  group.className = 'ob-keys'
  group.setAttribute('role', 'group')
  group.setAttribute('aria-label', 'Edit the booking page')
  for (const [, kind] of PARTS) {
    if (!document.querySelector('template[data-editor="' + kind + '"]')) continue
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = EDITING[kind]
    button.addEventListener('click', () => open(kind))
    group.append(button)
  }
  if (group.childElementCount) frame.prepend(group)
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

/** Artwork as a square picture, to store as a photo would be. The SVG gets a size, without which some browsers can't draw it. */
async function artPhoto(src) {
  const svg = (await (await fetch(src)).text()).replace('<svg ', '<svg width="256" height="256" ')
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  canvas.getContext('2d').drawImage(img, 0, 0, 256, 256)
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'))
  return new File([blob], 'avatar.png', { type: 'image/png' })
}

/**
 * The avatars to pick instead of uploading (pages/onboarding.ts
 * avatarPicks). Artwork is stored as a photo, once each; the first avatar is
 * the saved photo. `picked` gets the stored image, or null for the saved one;
 * `failed` the error when storing is refused. `press(null)` shows none
 * picked, as after an upload. `forget()` after a save: the photo it replaced
 * is gone from storage, so picking that artwork again stores it again.
 */
export function avatarPicks(group, csrf, picked, failed) {
  const buttons = Array.from(group.querySelectorAll('[data-av]'))
  const stored = new Map()
  const press = (chosen) => buttons.forEach((button) => button.setAttribute('aria-pressed', String(button === chosen)))
  group.hidden = false
  for (const button of buttons) {
    button.addEventListener('click', async () => {
      // One at a time: ob-busy stops the pointer, this stops the keyboard.
      if (group.classList.contains('ob-busy')) return
      const id = button.dataset.av
      const was = buttons.find((other) => other.getAttribute('aria-pressed') === 'true') || null
      press(button)
      if (!id) return picked(null)
      group.classList.add('ob-busy')
      try {
        if (!stored.has(id)) stored.set(id, await storeImage(await artPhoto(button.querySelector('img').src), 'photo', csrf))
        picked(stored.get(id))
      } catch (err) {
        press(was)
        failed(err)
      } finally {
        group.classList.remove('ob-busy')
      }
    })
  }
  return { press, forget: () => stored.clear() }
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
  /** How much of the frame's left the form's panel covers. */
  const covered = () => parseFloat(getComputedStyle(frame).getPropertyValue('--ob-left')) || 0
  let scale = 1
  /** Size and place the page for the view; `animate` lets a zoom change glide, as when the panel is hidden. */
  function fit(animate = false) {
    const { clientWidth: w, clientHeight: h } = frame
    if (!w || !h) return
    const view = frame.dataset.view
    const room = w - covered()
    let width
    let height
    let top = ''
    let radius = ''
    if (view === 'mobile') {
      ;({ width, height } = PHONE)
      scale = Math.min((h - 96) / height, (room - 48) / width, 1)
    } else if (view === 'site') {
      const tall = h - WINDOW.top - WINDOW.bar - WINDOW.pad
      width = Math.max(WINDOW.width, room - WINDOW.pad * 2)
      scale = (room - WINDOW.pad * 2) / width
      height = tall / scale
      top = WINDOW.top + WINDOW.bar + tall / 2 + 'px'
      radius = '0 0 ' + WINDOW.radius / scale + 'px ' + WINDOW.radius / scale + 'px'
    } else {
      // The page fills the whole frame, under the panel too.
      width = w < 600 ? 390 : Math.max(w, 1000)
      scale = Math.min(w / width, 1)
      height = h / scale
    }
    for (const iframe of [front, back]) {
      iframe.style.width = width + 'px'
      iframe.style.height = height + 'px'
      iframe.style.top = top
      iframe.style.borderRadius = radius
      iframe.style.transform = 'translate(-50%, -50%) scale(' + scale + ')'
      place(iframe, animate)
    }
  }

  // ---- zooming to the part being changed ----
  let focused = null
  let entered = false
  let marked = null
  /** Where an element is laid out in the page, in its own pixels, whatever the zoom it is drawn at. */
  function laidOut(el) {
    let x = 0
    let y = 0
    for (let at = el; at && at !== el.ownerDocument.body; at = at.offsetParent) {
      x += at.offsetLeft
      y += at.offsetTop
    }
    return { x, y, w: el.offsetWidth, h: el.offsetHeight }
  }
  /** The focused part, or the card, centred in the room beside the panel, as large as fits. */
  function zoomOf(doc) {
    const left = covered()
    // Beside the panel only: the stacked phone layout, and Personalise with its panel hidden, show the page whole.
    const el = left > 0 && frame.dataset.view === 'desktop' && doc.querySelector(focused || '.pu-wrap')
    if (!el) return null
    const part = laidOut(el)
    if (!part.w || !part.h) return null
    const room = { x: left / scale, y: GAP / scale, w: (frame.clientWidth - left - GAP) / scale, h: (frame.clientHeight - GAP * 2) / scale }
    const k = Math.min(room.w / part.w, room.h / part.h, MAX_ZOOM)
    return { k, x: room.x + (room.w - part.w * k) / 2 - part.x * k, y: room.y + (room.h - part.h * k) / 2 - part.y * k }
  }
  function place(iframe, animate) {
    let doc
    try {
      doc = iframe.contentDocument
    } catch {
      return
    }
    if (!doc || !doc.body || !('obEditable' in doc.body.dataset)) return
    const zoom = zoomOf(doc)
    const root = doc.documentElement
    root.style.setProperty('--ob-f', String(scale))
    root.style.setProperty('--ob-c', covered() / scale + 'px')
    root.style.setProperty('--ob-s', String(scale * (zoom ? zoom.k : 1)))
    root.toggleAttribute('data-ob-zoom', Boolean(zoom))
    if (!animate) doc.body.style.transition = 'none'
    const was = doc.body.style.transform
    doc.body.style.transform = zoom ? 'translate(' + zoom.x + 'px, ' + zoom.y + 'px) scale(' + zoom.k + ')' : ''
    if (!animate) {
      void doc.body.offsetWidth
      doc.body.style.transition = ''
    }
    // A marked part's tag, which does not zoom, waits for the page to settle (editable).
    const on = doc.querySelector('[data-ob-on]')
    if (!on) return
    const moving = animate && was !== doc.body.style.transform && getComputedStyle(doc.body).transitionDuration !== '0s'
    doc.querySelector('.ob-tag').hidden = moving
    if (!moving) placeTag(doc, on)
  }
  /** Zoom to the first element `selector` finds, or, with null, to the card. */
  function focus(selector) {
    focused = selector
    place(front, true)
  }

  if ('ResizeObserver' in window) new ResizeObserver(() => fit()).observe(frame)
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

  function refresh(delay) {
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
    let doc
    try {
      doc = iframe.contentDocument
    } catch {
      return
    }
    // The website sketch shows the page inside another frame; it is not edited.
    if (!doc || !doc.body || !doc.querySelector('.pu-wrap') || 'obEditable' in doc.body.dataset) return
    doc.body.dataset.obEditable = ''
    const style = doc.createElement('style')
    style.textContent = ZOOMABLE + (pick ? HIGHLIGHT : '')
    doc.head.append(style)
    // Out of the body, which zooms: the backdrop keeps filling the frame, and the tag keeps its size.
    const backdrop = doc.querySelector('.pu-look-bg')
    if (backdrop) doc.documentElement.append(backdrop)
    if (entered) place(iframe, false)
    else {
      // The first page shows whole, then zooms in to what is being edited.
      entered = true
      const target = focused
      focused = null
      place(iframe, false)
      focused = target
      setTimeout(() => place(front, true), 400)
    }
    if (!pick) return
    if (darkPage(doc)) doc.documentElement.dataset.obDark = ''
    const tag = doc.createElement('div')
    tag.className = 'ob-tag'
    tag.hidden = true
    doc.documentElement.append(tag)
    doc.body.addEventListener('transitionend', (event) => {
      const on = event.target === doc.body && doc.querySelector('[data-ob-on]')
      if (!on) return
      placeTag(doc, on)
      tag.hidden = false
    })
    if (marked) show(doc, partIn(doc, marked))
    doc.addEventListener('pointerdown', () => iframe.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
    doc.addEventListener('mousemove', (event) => show(doc, partAt(doc, event.clientX, event.clientY)))
    doc.addEventListener('mouseleave', () => show(doc, marked ? partIn(doc, marked) : null))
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
    placeTag(doc, part.el)
  }
  function placeTag(doc, el) {
    const tag = doc.querySelector('.ob-tag')
    const box = el.getBoundingClientRect()
    // The background's tag sits inside its outline, beside the panel; a part's, above it.
    const inside = el === doc.body
    const left = inside ? (covered() + 20) / scale : box.left
    const top = inside ? 20 / scale : box.top - tag.offsetHeight - 8 / scale
    tag.style.left = Math.max(4, left) + 'px'
    tag.style.top = Math.max(4, top) + 'px'
  }

  /** The part `kind` names in a page, as hovering over it would find it; null without one. */
  function partIn(doc, kind) {
    const found = editableParts.find(([, k]) => k === kind)
    const el = found && (kind === 'background' ? doc.body : doc.querySelector(found[0]))
    return el ? { el, kind, label: found[2] } : null
  }

  /** Point at a part from outside the preview, as hovering over it would, through every new render; null to stop. */
  function mark(kind) {
    marked = kind
    let doc
    try {
      doc = front.contentDocument
    } catch {
      return
    }
    if (!doc || !doc.querySelector('.ob-tag')) return
    show(doc, kind ? partIn(doc, kind) : null)
  }

  /** Edit a part as clicking it would; over the preview's corner when it is not drawn. */
  function open(kind) {
    let doc
    try {
      doc = front.contentDocument
    } catch {
      return
    }
    if (!pick || !doc || !doc.body) return
    const found = editableParts.find(([, k]) => k === kind)
    if (!found) return
    const el = (kind !== 'background' && doc.querySelector(found[0])) || doc.body
    pick({ el, kind, label: found[2] }, front, scale)
  }

  if (front.contentDocument && front.contentDocument.readyState === 'complete') editable(front)
  return { load, refresh, view, note, hideNote, mark, open, focus, fit }
}
