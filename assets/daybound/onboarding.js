// Onboarding (pages/onboarding.ts): one question group at a time, a photo
// stored as soon as it is dropped or chosen, the brand read from the
// website, and a preview of the booking page — on a computer, a phone or the
// host's own site — that follows every field and edits in place: hovering
// over a part of it offers to change that part. The last page copies the
// link and the code. Without this script the form still works as one long
// page.
import { STANDARD_ACCENT, chooseImage, colourControls, drawBackdrops, lookPreview, storeImage, tintForBackdrop } from './look-preview.js'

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

  const switcher = frame.querySelector('.ob-views')
  const domain = frame.querySelector('[data-domain]')
  function bar(text) {
    if (domain) domain.textContent = text
  }
  const bookingLink = frame.dataset.link.replace(/^https?:\/\//, '')

  // The last page: the link and the code to copy, and the chosen placement on the sketch.
  if (!form) {
    const preview = lookPreview(frame)
    if (frame.dataset.view === 'site' && site) {
      const target = new URL(frame.querySelector('iframe').src, location.href)
      target.searchParams.set('page', site.page)
      target.searchParams.set('headline', site.headline)
      preview.load(target.pathname + target.search)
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
    const from = current
    if (!valid(steps[from])) return
    if (steps[from].contains(url)) await readBrand()
    // A second click while the brand was read, or Back, has moved on already.
    if (current === from) show(from + 1)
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
  const preview = lookPreview(frame, { draft, pick: edit })
  const { refresh, view, note } = preview
  for (const name of ['name', 'job_title']) field(name).addEventListener('input', () => refresh(450))
  field('profile_description').addEventListener('input', () => refresh(600))
  for (const radio of all('input[name=how]', form)) radio.addEventListener('change', () => refresh(0))

  // ---- small live details ----
  const about = field('profile_description')
  const count = form.querySelector('[data-count]')
  about.addEventListener('input', () => (count.textContent = about.value.length + ' / ' + about.maxLength))
  const avatar = form.querySelector('[data-avatar]')
  field('name').addEventListener('input', () => {
    const initial = avatar.querySelector('[data-initial]')
    if (initial) initial.textContent = field('name').value.trim().charAt(0).toUpperCase()
  })

  // ---- images: dropped or chosen, stored straight away ----
  const store = (file, kind) => storeImage(file, kind, csrf)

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
    urlField.classList.add('ob-reading')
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
    urlField.classList.remove('ob-reading')
    // Typed on while it was read: the newer address gets a read of its own.
    if (address() !== value) return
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
    drawBackdrops(field)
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

  // ---- editing in place: the part clicked in the preview, in a box beside it ----
  const pop = document.querySelector('.ob-pop')
  let editing = null
  function edit(part, iframe, scale) {
    preview.hideNote()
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
      pop.querySelector('[data-upload]').addEventListener('click', () =>
        chooseImage(async (file) => {
          try {
            field('logo_key').value = (await store(file, 'logo')).key
            refresh(0)
            close()
          } catch (err) {
            note(err.message)
          }
        }),
      )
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
          tintForBackdrop(field, swatch.dataset.backdrop)
          for (const other of all('[data-backdrop]', pop)) other.setAttribute('aria-pressed', String(other === swatch))
          refresh(0)
        })
      }
    }
    if (kind === 'colour') {
      const picked = pop.querySelector('[data-colour]')
      const hex = pop.querySelector('[data-colour-hex]')
      picked.value = hex.value = field('accent').value || field('tint').value || STANDARD_ACCENT
      colourControls(picked, hex, field, () => refresh(250))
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
})()
