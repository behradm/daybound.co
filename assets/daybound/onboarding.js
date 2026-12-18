// Onboarding (pages/onboarding.ts): one question group at a time, a photo
// stored as soon as it is dropped or chosen, the brand read from the
// website, and a preview of the booking page — on a computer, a phone or the
// host's own site — that follows every field and edits in place: hovering
// over a part of it offers to change that part. The last page copies the
// link and the code. Without this script the form still works as one long
// page.
;(() => {
  const frame = document.querySelector('.ob-frame')
  if (!frame) return
  document.documentElement.classList.add('js')
  const all = (selector, root = document) => Array.from(root.querySelectorAll(selector))
  const form = document.querySelector('form.ob')
  const field = (name) => form && form.elements.namedItem(name)
  // What the website sketch needs beyond the booking page's draft, kept for the last page.
  const SITE_KEY = 'ob-site'
  let site = null
  try {
    site = JSON.parse(sessionStorage.getItem(SITE_KEY) || 'null')
  } catch {}

  // ---- the preview: a new render loads on top and fades in ----
  const switcher = frame.querySelector('.ob-views')
  const domain = frame.querySelector('[data-domain]')
  let front = frame.querySelector('iframe')
  let back = front.cloneNode()
  back.removeAttribute('src')
  back.classList.add('ob-next')
  frame.append(back)
  let loading = false
  let queued = null
  let timer

  const PHONE = { width: 390, height: 844 }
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

  function bar(text) {
    if (domain) domain.textContent = text
  }
  const bookingLink = frame.dataset.link.replace(/^https?:\/\//, '')

  // The last page: the link and the code to copy, and the chosen placement on the sketch.
  if (!form) {
    if (frame.dataset.view === 'site' && site) {
      const target = new URL(front.src, location.href)
      target.searchParams.set('page', site.page)
      target.searchParams.set('headline', site.headline)
      front.src = target.pathname + target.search
    }
    bar(frame.dataset.view === 'site' ? (site && site.domain) || 'yourcompany.com' : bookingLink)
    for (const button of all('[data-copy]')) {
      button.addEventListener('click', async () => {
        const source = document.getElementById(button.dataset.copy)
        try {
          await navigator.clipboard.writeText(button.dataset.copyText || source.textContent)
        } catch {
          getSelection().selectAllChildren(source)
          document.execCommand('copy')
        }
        const label = button.querySelector('[data-copy-label]')
        const was = label.dataset.was || (label.dataset.was = label.textContent)
        label.textContent = 'Copied'
        clearTimeout(button.copied)
        button.copied = setTimeout(() => (label.textContent = was), 1600)
      })
    }
    return
  }

  // ---- steps ----
  form.noValidate = true
  const csrf = field('csrf').value
  const steps = all('.ob-step', form)
  const bars = all('.ob-progress i', form)
  const url = field('company_url')
  const company = field('company')
  const PLACE = steps.length - 1
  let current = 0

  function show(index, focus = true) {
    const from = current
    current = index
    steps.forEach((step, n) => step.classList.toggle('on', n === index))
    bars.forEach((bar, n) => bar.classList.toggle('on', n <= index))
    // The last step is about the website, so the preview shows it there, and only there.
    switcher.querySelector('[data-view=site]').hidden = index !== PLACE
    if (index === PLACE && from !== PLACE) view('site')
    else if (from === PLACE && index !== PLACE && frame.dataset.view === 'site') view('desktop')
    if (!focus) return
    window.scrollTo({ top: 0 })
    const first = steps[index].querySelector('input:not([type=file]):not([type=radio]), textarea')
    ;(first || steps[index].querySelector('h1')).focus({ preventScroll: true })
  }
  function valid(step, report = true) {
    for (const input of all('input:not([type=hidden]), textarea', step)) {
      if (input.checkValidity()) continue
      if (report) input.reportValidity()
      return false
    }
    return true
  }
  for (const el of all('[data-next], [data-back]', form)) el.hidden = false

  async function next() {
    if (!valid(steps[current])) return
    if (steps[current].contains(url)) await readBrand()
    show(current + 1)
  }
  form.addEventListener('click', (event) => {
    if (event.target.closest('[data-next]')) next()
    else if (event.target.closest('[data-back]')) show(current - 1)
  })
  form.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || !event.target.matches('input:not([type=file])')) return
    event.preventDefault()
    // A new website is read where it was typed; Enter again goes on.
    if (event.target === url && pending()) return readBrand()
    if (steps[current].querySelector('[data-next]')) next()
  })
  form.addEventListener('submit', (event) => {
    if (event.submitter && event.submitter.classList.contains('ob-skip')) return
    const broken = steps.findIndex((step) => !valid(step, false))
    if (broken < 0) return
    event.preventDefault()
    show(broken)
    valid(steps[broken])
  })

  // ---- what the preview shows ----
  const how = () => (form.querySelector('input[name=how]:checked') || { value: 'badge' }).value
  function draft() {
    const params = new URLSearchParams()
    const shown = frame.dataset.view
    // A plain link is the booking page itself, in the browser window.
    const sketch = shown === 'site' && how() !== 'link'
    params.set('view', shown === 'site' && !sketch ? 'desktop' : shown)
    for (const name of ['name', 'job_title', 'company', 'accent', 'tint', 'preset', 'scheme', 'font', 'corners']) params.set(name, field(name).value)
    params.set('about', field('profile_description').value)
    params.set('meeting_title', field('meeting_title').value)
    params.set('meeting_description', field('meeting_description').value)
    params.set('logo', field('logo_key').value)
    if (field('avatar_key').value) params.set('avatar', field('avatar_key').value)
    if (shown === 'site') bar(sketch ? (site && site.domain) || 'yourcompany.com' : bookingLink)
    if (!sketch) return frame.dataset.preview + '?' + params
    params.set('how', how())
    if (site) {
      params.set('page', site.page)
      params.set('headline', site.headline)
    }
    return frame.dataset.site + '?' + params
  }
  function refresh(delay = 300) {
    clearTimeout(timer)
    timer = setTimeout(() => load(draft()), delay)
  }
  for (const name of ['name', 'job_title']) field(name).addEventListener('input', () => refresh(450))
  field('profile_description').addEventListener('input', () => refresh(600))
  for (const radio of all('input[name=how]', form)) radio.addEventListener('change', () => refresh(0))

  function view(id) {
    frame.dataset.view = id
    for (const button of all('button', switcher)) button.setAttribute('aria-pressed', String(button.dataset.view === id))
    fit()
    refresh(0)
  }
  switcher.hidden = false
  switcher.addEventListener('click', (event) => {
    const button = event.target.closest('[data-view]')
    if (button && frame.dataset.view !== button.dataset.view) view(button.dataset.view)
  })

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
    snack.classList.remove('on')
    setTimeout(() => (snack.hidden = true), 250)
  }
  snack.querySelector('[data-snack-close]').addEventListener('click', hideNote)

  // ---- small live details ----
  const about = field('profile_description')
  const count = form.querySelector('[data-count]')
  about.addEventListener('input', () => (count.textContent = [...about.value].length + ' / ' + about.maxLength))
  const avatar = form.querySelector('[data-avatar]')
  field('name').addEventListener('input', () => {
    const initial = avatar.querySelector('[data-initial]')
    if (initial) initial.textContent = field('name').value.trim().charAt(0).toUpperCase()
  })

  // ---- images: dropped or chosen, stored straight away ----
  async function store(file, kind) {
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

  const drop = form.querySelector('[data-drop]')
  const picker = field('avatar')
  function problem(message) {
    let note = drop.parentElement.querySelector('.ob-err[data-js]')
    if (!message) return note && note.remove()
    if (!note) {
      note = document.createElement('p')
      note.className = 'ob-err'
      note.dataset.js = ''
      note.setAttribute('role', 'alert')
      drop.after(note)
    }
    note.textContent = message
  }
  async function upload(file) {
    if (!file) return
    problem('')
    drop.classList.add('ob-busy')
    try {
      const data = await store(file, 'photo')
      field('avatar_key').value = data.key
      const img = document.createElement('img')
      img.src = data.url
      img.alt = ''
      avatar.replaceChildren(img)
      drop.querySelector('[data-drop-title]').textContent = 'Change your photo'
      refresh(0)
    } catch (err) {
      if (current !== 0) show(0)
      problem(err.message)
    } finally {
      picker.value = ''
      drop.classList.remove('ob-busy')
    }
  }
  picker.addEventListener('change', () => upload(picker.files[0]))
  for (const type of ['dragenter', 'dragover']) {
    drop.addEventListener(type, (event) => {
      event.preventDefault()
      drop.classList.add('ob-over')
    })
  }
  for (const type of ['dragleave', 'drop']) drop.addEventListener(type, () => drop.classList.remove('ob-over'))
  drop.addEventListener('drop', (event) => {
    event.preventDefault()
    upload(event.dataTransfer.files[0])
  })

  // ---- the brand, read from the website as it is typed ----
  const urlField = form.querySelector('[data-url-field]')
  const brandError = form.querySelector('[data-brand-error]')
  const backdropsCss = document.querySelector('link[data-backdrops]')
  let asked = ''
  let failed = ''
  let ticket = 0
  let reading = null
  // The company name the last read filled in, so a later read may replace it but a typed one is kept.
  let filled = ''
  function siteOf(value) {
    try {
      return new URL(value).hostname.replace(/^www\./, '')
    } catch {
      return ''
    }
  }
  function address() {
    const value = url.value.trim()
    return value && !/^[a-z][a-z0-9+.-]*:/i.test(value) ? 'https://' + value : value
  }
  /** A typed website that has not been read yet. */
  function pending() {
    const value = address()
    return Boolean(value && /\.[a-z]{2,}$/i.test(siteOf(value)) && value !== asked && value !== failed)
  }
  function readBrand() {
    if (!pending()) return reading ? reading.done : Promise.resolve()
    const value = address()
    if (reading && reading.value === value) return reading.done
    reading = { value, done: read(value) }
    return reading.done
  }
  async function read(value) {
    const mine = ++ticket
    urlField.classList.add('ob-busy')
    brandError.hidden = true
    const body = new FormData()
    body.set('csrf', csrf)
    body.set('url', value)
    let data = null
    try {
      const res = await fetch('/dashboard/welcome/brand', { method: 'POST', body, credentials: 'same-origin' })
      data = await res.json().catch(() => null)
    } catch {}
    if (mine !== ticket) return
    urlField.classList.remove('ob-busy')
    if (url.value.trim() && !/^[a-z][a-z0-9+.-]*:/i.test(url.value.trim())) url.value = value
    if (!data || !data.ok) {
      failed = value
      brandError.textContent = (data && data.message) || 'We couldn’t read that website. Check the link, or continue without it.'
      brandError.hidden = false
      return
    }
    asked = value
    if (data.name && (company.value === '' || company.value === filled)) company.value = filled = data.name
    if (data.logoKey) field('logo_key').value = data.logoKey
    if (data.accent) field('accent').value = data.accent
    for (const name of ['tint', 'preset', 'scheme']) field(name).value = data[name]
    if (data.font) field('font').value = data.font
    if (data.corners) field('corners').value = data.corners
    backdrops()
    site = { page: data.siteBackground, headline: data.headline || '', domain: data.site }
    try {
      sessionStorage.setItem(SITE_KEY, JSON.stringify(site))
    } catch {}
    refresh(0)
    note('Matched to ' + (data.name || data.site) + '. Hover over anything in the preview to change it.')
  }
  let typing
  url.addEventListener('input', () => {
    brandError.hidden = true
    clearTimeout(typing)
    typing = setTimeout(readBrand, 900)
  })
  url.addEventListener('change', readBrand)

  // The background swatches, drawn in the brand's colour.
  function backdrops() {
    const tint = field('tint').value || field('accent').value
    backdropsCss.href = '/dashboard/welcome/backdrops.css?tint=' + encodeURIComponent(tint)
  }

  // ---- editing in place: hover over a part of the preview, click to change it ----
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
    ':root[data-theme=dark] [data-ob-on]{outline-color:#fff!important}' +
    '@media (prefers-color-scheme:dark){:root:not([data-theme=light]) [data-ob-on]{outline-color:#fff!important}}' +
    '.ob-tag{position:fixed;z-index:2147483647;pointer-events:none;padding:calc(6px / var(--ob-s)) calc(11px / var(--ob-s));border-radius:99px;' +
    'background:#141412;color:#fff;font:600 calc(13px / var(--ob-s))/1 Inter,system-ui,sans-serif;letter-spacing:0;white-space:nowrap;' +
    'box-shadow:0 0 0 calc(1px / var(--ob-s)) rgb(255 255 255 / 22%),0 calc(4px / var(--ob-s)) calc(14px / var(--ob-s)) rgb(0 0 0 / 28%)}'

  // The preview's card is inert and lets the pointer through (look-routes.ts
  // lookPreviewPage), so a guest's links never work in it — and every event
  // lands on the page behind it. The part under the pointer is found by where
  // each part is drawn instead.
  const within = (el, x, y) => {
    const box = el.getBoundingClientRect()
    return box.width > 0 && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
  }
  function partAt(doc, x, y) {
    for (const [selector, kind, label] of PARTS) {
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
    if (!doc || !doc.body || !doc.querySelector('.pu-wrap') || doc.body.dataset.obEditable) return
    doc.body.dataset.obEditable = ''
    doc.documentElement.style.setProperty('--ob-s', String(scale))
    const style = doc.createElement('style')
    style.textContent = HIGHLIGHT
    doc.head.append(style)
    const tag = doc.createElement('div')
    tag.className = 'ob-tag'
    tag.hidden = true
    doc.body.append(tag)
    let on = null
    doc.addEventListener('mousemove', (event) => {
      const part = partAt(doc, event.clientX, event.clientY)
      if (part && part.el === on) return
      if (on) on.removeAttribute('data-ob-on')
      on = part && part.el
      tag.hidden = !part
      doc.body.style.cursor = part ? 'pointer' : ''
      if (!part) return
      part.el.setAttribute('data-ob-on', '')
      tag.textContent = '✎ ' + part.label
      const box = part.el === doc.body ? { left: 12 / scale, top: 12 / scale } : part.el.getBoundingClientRect()
      tag.style.left = Math.max(4, box.left) + 'px'
      tag.style.top = Math.max(4, box.top - tag.offsetHeight - 8 / scale) + 'px'
    })
    doc.addEventListener('mouseleave', () => {
      if (on) on.removeAttribute('data-ob-on')
      on = null
      tag.hidden = true
    })
    doc.addEventListener(
      'click',
      (event) => {
        const part = partAt(doc, event.clientX, event.clientY)
        if (!part) return
        event.preventDefault()
        event.stopPropagation()
        edit(part, iframe)
      },
      true,
    )
  }

  const pop = document.querySelector('.ob-pop')
  let editing = null
  function edit(part, iframe) {
    if (!snack.hidden) hideNote()
    if (part.kind === 'photo') return picker.click()
    const template = document.querySelector('template[data-editor="' + part.kind + '"]')
    pop.replaceChildren(template.content.cloneNode(true))
    editing = part.kind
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
  function close() {
    pop.hidden = true
    editing = null
  }
  document.addEventListener('pointerdown', (event) => {
    if (editing && !pop.contains(event.target)) close()
  })
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && editing) close()
  })

  function wire(kind) {
    for (const control of all('[data-bind]', pop)) {
      const target = field(control.dataset.bind)
      control.value = target.value
      control.addEventListener('input', () => {
        target.value = control.value
        if (target.type === 'hidden') {
          if (target === company) filled = ''
          refresh(control.tagName === 'SELECT' ? 0 : 450)
        } else target.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
    if (kind === 'logo') {
      pop.querySelector('[data-upload]').addEventListener('click', () => {
        const chooser = document.createElement('input')
        chooser.type = 'file'
        chooser.accept = 'image/png,image/jpeg,image/webp'
        chooser.addEventListener('change', async () => {
          try {
            field('logo_key').value = (await store(chooser.files[0], 'logo')).key
            refresh(0)
            close()
          } catch (err) {
            note(err.message)
          }
        })
        chooser.click()
      })
      pop.querySelector('[data-remove-logo]').addEventListener('click', () => {
        field('logo_key').value = ''
        refresh(0)
        close()
      })
    }
    if (kind === 'background') {
      for (const swatch of all('[data-backdrop]', pop)) {
        swatch.setAttribute('aria-pressed', String(swatch.dataset.backdrop === field('preset').value))
        swatch.addEventListener('click', () => {
          field('preset').value = swatch.dataset.backdrop
          if (!swatch.dataset.backdrop) field('tint').value = ''
          else if (!field('tint').value) field('tint').value = field('accent').value || '#8a8a8a'
          for (const other of all('[data-backdrop]', pop)) other.setAttribute('aria-pressed', String(other === swatch))
          refresh(0)
        })
      }
    }
    if (kind === 'colour') {
      const picked = pop.querySelector('[data-colour]')
      const hex = pop.querySelector('[data-colour-hex]')
      picked.value = hex.value = field('accent').value || field('tint').value || '#1f7a4d'
      const apply = (value) => {
        if (!/^#[0-9a-f]{6}$/i.test(value)) return
        const was = field('accent').value
        field('accent').value = value.toLowerCase()
        // The background follows the brand colour while it was drawn in it.
        if (field('tint').value && (!was || field('tint').value === was)) field('tint').value = value.toLowerCase()
        backdrops()
        refresh(250)
      }
      picked.addEventListener('input', () => {
        hex.value = picked.value
        apply(picked.value)
      })
      hex.addEventListener('input', () => {
        if (/^#[0-9a-f]{6}$/i.test(hex.value)) picked.value = hex.value
        apply(hex.value)
      })
    }
    if (kind === 'type') {
      for (const button of all('[data-corners]', pop)) {
        button.setAttribute('aria-pressed', String(button.dataset.corners === field('corners').value))
        button.addEventListener('click', () => {
          field('corners').value = button.dataset.corners
          for (const other of all('[data-corners]', pop)) other.setAttribute('aria-pressed', String(other === button))
          refresh(0)
        })
      }
    }
  }

  // Back from connecting a calendar: on at the calendar step.
  const from = Number(new URLSearchParams(location.search).get('step'))
  const firstError = steps.findIndex((step) => step.querySelector('[aria-invalid=true], .ob-err:not([hidden])'))
  show(firstError >= 0 ? firstError : from >= 1 && from <= steps.length ? from - 1 : 0, false)
  if (front.contentDocument && front.contentDocument.readyState === 'complete') editable(front)
})()
