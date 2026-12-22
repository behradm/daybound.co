// Onboarding (pages/onboarding.ts): a checklist with one step open at a
// time, in any order; a photo stored as soon as it is dropped or chosen;
// the brand read from the website, or a ready-made look; and a preview of
// the booking page — on a computer, a phone or the host's own site — that
// zooms to what the open step changes, follows every field and edits in
// place: hovering over a part of it offers to change that part. The last
// page copies the link and the code. Without this script the form still
// works as one long page.
import {
  bindControls,
  chooseImage,
  choices,
  colourEditor,
  drawBackdrops,
  editorButtons,
  editorPopover,
  lookPreview,
  storeImage,
  tintForBackdrop,
} from './look-preview.js'
import './swatches.js'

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

  // ---- the checklist: one step open at a time, in any order ----
  form.noValidate = true
  const csrf = field('csrf').value
  const steps = all('.ob-step', form)
  const titles = steps.map((step) => step.querySelector('.ob-row button'))
  const url = field('company_url')
  const company = field('company')
  const continueButton = form.querySelector('[data-next]')
  const finishButton = form.querySelector('[data-finish]')
  const PLACE = steps.length - 1
  // The contract example follows the host’s meeting name as they edit the preview.
  const FOCUS = ['.db-person', '.pu-wrap', '.pu-wrap', '.pu-grid', null]
  let current = -1
  // Steps opened and left, which count as done once what they ask is there.
  const seen = new Set()

  /** Open a step; `target`, if given, gets focus — else it stays where it is, as on the step's title. */
  function show(index, target = null) {
    const from = current
    if (from >= 0 && from !== index) seen.add(from)
    current = index
    steps.forEach((step, n) => {
      step.classList.toggle('on', n === index)
      titles[n].setAttribute('aria-expanded', String(n === index))
    })
    const calendars = steps[index].querySelector('.ob-cals')
    const example = steps[index].querySelector('[data-example-meeting]')
    if (example) example.textContent = field('meeting_title').value.trim() || 'a meeting'
    continueButton.textContent = calendars && !calendars.querySelector('.is-on') ? 'Connect later' : 'Continue'
    continueButton.hidden = index === PLACE
    finishButton.hidden = index !== PLACE
    markDone()
    // Only the sharing step needs the website preview.
    switcher.querySelector('[data-view=site]').hidden = index !== PLACE
    if (index === PLACE && from !== PLACE) view('site')
    else if (from === PLACE && index !== PLACE && frame.dataset.view === 'site') view('desktop')
    preview.focus(FOCUS[index])
    if (target) target.focus()
    else if (from >= 0) steps[index].scrollIntoView({ block: 'nearest' })
  }
  const firstField = (index) => steps[index].querySelector('input:not([type=file]):not([type=radio]), textarea')
  function markDone() {
    const done = [
      seen.has(0) && field('name').value.trim() !== '',
      Boolean(site || field('preset').value),
      seen.has(2),
      Boolean(form.querySelector('.ob-cal.is-on')),
      seen.has(PLACE),
    ]
    steps.forEach((step, n) => step.classList.toggle('done', done[n]))
  }
  function valid(step, report = true) {
    for (const input of all('input:not([type=hidden]), textarea', step)) {
      if (input.checkValidity()) continue
      if (report) input.reportValidity()
      return false
    }
    return true
  }

  async function next() {
    const from = current
    if (!valid(steps[from])) return
    if (steps[from].contains(url)) await readBrand()
    // A second click while the brand was read, or another step's title, has moved on already.
    if (current === from) show(from + 1, firstField(from + 1))
  }
  titles.forEach((title, n) => title.addEventListener('click', () => show(n)))
  continueButton.addEventListener('click', next)
  form.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || !event.target.matches('input:not([type=file])')) return
    event.preventDefault()
    // A new website is read where it was typed; Enter again goes on.
    if (event.target === url && pending()) return readBrand()
    if (current !== PLACE) next()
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
  // The field in focus points at the part of the preview it changes.
  const MARKS = { avatar: 'photo', name: 'name', job_title: 'org', profile_description: 'bio' }
  form.addEventListener('focusin', (event) => preview.mark(MARKS[event.target.name] || null))
  form.addEventListener('focusout', () => preview.mark(null))
  const { refresh, view, note } = preview
  for (const name of ['name', 'job_title']) field(name).addEventListener('input', () => refresh(450))
  field('profile_description').addEventListener('input', () => refresh(600))
  for (const radio of all('input[name=how]', form)) radio.addEventListener('change', () => refresh(0))

  // ---- small live details ----
  const about = field('profile_description')
  const count = form.querySelector('[data-count]')
  about.addEventListener('input', () => (count.textContent = about.value.length + ' / ' + about.maxLength))
  const avatar = form.querySelector('[data-avatar]')
  const nameTitle = form.querySelector('[data-name-title]')
  field('name').addEventListener('input', () => {
    const name = field('name').value.trim()
    nameTitle.textContent = name || 'Your name'
    for (const initial of all('[data-initial]', form)) initial.textContent = name.charAt(0).toUpperCase()
    markDone()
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

  // ---- the background: a ready-made look, a photo or video to try, or the website's ----
  // The looks, the taster and the preview use the same hidden preset.
  // Importing a website later must keep a deliberately chosen photo or video.
  const sampler = form.querySelector('.ob-sampler')
  const restore = sampler.querySelector('[data-restore]')
  const preset = field('preset')
  const hasMedia = () => /^(photo|video)-/.test(preset.value)
  let original = hasMedia() ? '' : preset.value
  function reflectBackground() {
    for (const button of all('[data-starter], [data-backdrop]')) {
      const id = button.dataset.starter ?? button.dataset.backdrop
      button.setAttribute('aria-pressed', String(id === preset.value))
    }
    restore.hidden = !hasMedia()
  }
  // In the brand's colour once there is one, else in the look's own.
  const brandTint = () => {
    if (!field('tint').value) field('tint').value = field('accent').value
  }
  function chooseBackground(id, tint) {
    preset.value = id
    if (!hasMedia()) {
      original = id
      tint(id)
    }
    reflectBackground()
    markDone()
    refresh(0)
  }
  function wireBackground(root, tint) {
    for (const button of all('[data-starter], [data-backdrop]', root)) {
      button.addEventListener('click', () => chooseBackground(button.dataset.starter ?? button.dataset.backdrop, tint))
    }
    reflectBackground()
  }
  sampler.hidden = false
  restore.addEventListener('click', () => chooseBackground(original, brandTint))
  wireBackground(form.querySelector('[data-looks]'), brandTint)
  wireBackground(sampler, brandTint)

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
    for (const name of ['tint', 'scheme']) field(name).value = data[name]
    original = data.preset
    if (!hasMedia()) preset.value = original
    reflectBackground()
    if (data.font) field('font').value = data.font
    if (data.corners) field('corners').value = data.corners
    drawBackdrops(field)
    site = { page: data.siteBackground, headline: data.headline || '', domain: data.site, url: value }
    try {
      sessionStorage.setItem(SITE_KEY, JSON.stringify(site))
    } catch {}
    markDone()
    refresh(0)
    note('Matched to ' + (data.name || data.site) + '. Hover over anything in the preview to change it.')
  }
  // Kept from another address, or from another account signed in in this tab: not this form's brand.
  if (site && site.url !== address()) {
    site = null
    try {
      sessionStorage.removeItem(SITE_KEY)
    } catch {}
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
  const editor = editorPopover(pop, wire)
  const close = editor.close
  // Parts whose fields are in the first step are changed there, not in a box.
  const FIRST_STEP = { name: 'name', org: 'job_title', bio: 'profile_description' }
  function edit(part, iframe, scale) {
    preview.hideNote()
    if (part.kind === 'photo') return current === 0 ? picker.click() : show(0)
    if (FIRST_STEP[part.kind]) return show(0, field(FIRST_STEP[part.kind]))
    editor.edit(part, iframe, scale)
  }
  editorButtons(frame, preview.open)

  function wire(kind) {
    bindControls(pop, field, (target, delay) => {
      if (target.type !== 'hidden') return target.dispatchEvent(new Event('input', { bubbles: true }))
      if (target === company) filled = ''
      refresh(delay)
    })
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
    if (kind === 'background') wireBackground(pop, (id) => tintForBackdrop(field, id))
    if (kind === 'colour') colourEditor(pop, field, () => refresh(250))
    if (kind === 'type') {
      choices(pop, 'data-corners', field('corners').value, (corners) => {
        field('corners').value = corners
        refresh(0)
      })
    }
  }

  // Back from connecting a calendar: on at the calendar step, the ones before it seen.
  const from = Number(new URLSearchParams(location.search).get('step'))
  const firstError = steps.findIndex((step) => step.querySelector('[aria-invalid=true], .ob-err:not([hidden])'))
  const start = firstError >= 0 ? firstError : from >= 1 && from <= steps.length ? from - 1 : 0
  for (let n = 0; n < start; n++) seen.add(n)
  show(start)
})()
