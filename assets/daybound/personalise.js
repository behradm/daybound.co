// Personalise (pages/onboarding.ts personalisePage): the list of parts on
// the left opens one at a time, the preview on the right follows every
// change, and clicking a part of the preview edits it in a box beside it, as
// onboarding does. Without this script the form still saves everything but
// the colour and uploads.
import { STANDARD_ACCENT, chooseImage, colourControls, drawBackdrops, editorPopover, lookPreview, storeImage, tintForBackdrop } from './look-preview.js'
import { watchChanges } from './save-bar.js'

;(() => {
  const form = document.querySelector('form.pz')
  const frame = document.querySelector('.ob-frame')
  if (!form || !frame) return
  document.documentElement.classList.add('js')
  const all = (selector, root = form) => Array.from(root.querySelectorAll(selector))
  const field = (name) => form.elements.namedItem(name)
  const csrf = field('csrf').value
  const parts = all('[data-part]')
  const part = (kind) => parts.find((p) => p.dataset.part === kind)

  /** A field's value, or null for an unset choice — which leaves the saved one as it is. */
  function read(name) {
    const radio = form.querySelector('input[type=radio][name="' + name + '"]')
    if (radio) {
      const checked = form.querySelector('input[name="' + name + '"]:checked')
      return checked ? checked.value : null
    }
    const el = field(name)
    return el ? el.value : null
  }
  function draft() {
    const params = new URLSearchParams({ view: frame.dataset.view, personalise: '1' })
    const put = (key, name = key) => {
      const value = read(name)
      if (value !== null) params.set(key, value)
    }
    for (const name of ['name', 'job_title', 'company', 'company_url', 'profile_card', 'avatar_shape', 'accent', 'tint', 'preset', 'font', 'corners', 'meeting_title', 'meeting_description']) put(name)
    put('about', 'profile_description')
    put('logo', 'logo_key')
    put('avatar', 'avatar_key')
    return frame.dataset.preview + '?' + params
  }

  const preview = lookPreview(frame, { draft, pick: edit })
  const { refresh, note } = preview

  // One form keeps changes across sections. Without scripts the same
  // sections are stacked, so all fields remain reachable.
  const sections = all('.pz-sec')
  const nav = form.querySelector('.pz-sections')
  const address = form.querySelector('.pz-address')
  const bookingLink = form.querySelector('#booking-link')
  const copy = address.querySelector('[data-copy-link]')
  const result = address.querySelector('[role=status]')
  copy.hidden = false
  let reset
  copy.addEventListener('click', async () => {
    clearTimeout(reset)
    try {
      await navigator.clipboard.writeText(frame.dataset.link)
      copy.classList.add('copied')
      result.textContent = 'Booking link copied'
    } catch {
      result.textContent = frame.dataset.link
    }
    reset = setTimeout(() => {
      copy.classList.remove('copied')
      result.textContent = ''
    }, 3500)
  })
  const slug = field('slug')
  const linkState = () => {
    const pending = slug.value.trim() !== read('original_slug')
    address.classList.toggle('is-changing', pending)
    address.querySelector('[data-pending-link]').textContent = pending && slug.value.trim() ? 'New link /' + slug.value.trim() : ''
    address.querySelector('.pz-tools').hidden = pending
  }
  linkState()
  bookingLink.addEventListener('toggle', () => {
    if (bookingLink.open) slug.focus({ preventScroll: true })
  })
  function selectSection(active) {
    for (const section of sections) {
      section.hidden = section !== active
      nav.querySelector('[aria-controls="' + section.id + '"]').setAttribute('aria-pressed', String(!section.hidden))
    }
    form.action = '/dashboard/personalise#' + active.id
    preview.mark(null)
  }
  for (const section of sections) {
    const heading = section.querySelector('h2')
    const button = document.createElement('button')
    button.type = 'button'
    if (section.querySelector('.ob-err')) button.classList.add('has-error')
    button.setAttribute('aria-controls', section.id)
    button.append(...heading.childNodes)
    heading.remove()
    button.addEventListener('click', () => selectSection(section))
    nav.append(button)
    for (const group of all('details', section)) group.name = 'pz-' + section.id
  }
  nav.hidden = false
  function navigate() {
    const error = form.querySelector('.ob-err')
    const id = location.hash.slice(1)
    selectSection(error?.closest('.pz-sec') || sections.find(section => section.id === id) || sections[0])
    if (!error && id !== 'booking-link') bookingLink.open = false
    if (error) {
      error.closest('details').open = true
      error.scrollIntoView({ block: 'center' })
    } else if (id === 'booking-link') {
      bookingLink.open = true
      slug.focus()
    }
    // Fragment links from Settings should keep the heading in view.
    if (!error && id) window.scrollTo(0, 0)
  }
  navigate()
  window.addEventListener('hashchange', navigate)
  // Browser validation can find a field inside a different section.
  form.addEventListener('invalid', event => {
    if (event.target !== form.querySelector('input:invalid, textarea:invalid, select:invalid')) return
    const section = event.target.closest('.pz-sec')
    if (section) selectSection(section)
    const details = event.target.closest('details')
    if (details) details.open = true
  }, true)
  const jump = document.querySelector('[data-jump=preview]')
  const back = document.querySelector('[data-jump=editor]')
  jump.addEventListener('click', () => {
    back.scrollIntoView({ block: 'start' })
    back.focus({ preventScroll: true })
  })
  back.addEventListener('click', () => {
    jump.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  })

  // ---- the list ----
  for (const section of parts) {
    section.querySelector('summary').addEventListener('mouseenter', () => preview.mark(section.dataset.part))
    section.addEventListener('toggle', () => {
      if (section.open && !section.closest('[hidden]')) preview.mark(section.dataset.part)
    })
  }
  form.addEventListener('mouseleave', () => preview.mark(null))

  // ---- what each closed part says ----
  const sum = (kind, text) => {
    const el = form.querySelector('[data-sum="' + kind + '"]')
    if (el) el.textContent = text || 'None'
  }
  function summarise() {
    const background = form.querySelector('input[name=preset]:checked')
    if (background) sum('background', background.closest('label').textContent.trim())
    const label = name => form.querySelector('input[name=' + name + ']:checked ~ span')?.textContent
    sum('type', label('font'))
    sum('corners', label('corners'))
    sum('name', read('name'))
    sum('org', [read('job_title'), read('company')].filter(Boolean).join(', '))
    sum('bio', read('profile_description'))
    sum('meeting', read('meeting_title'))
    sum('logo', read('logo_key') ? 'Added' : '')
    sum('card', label('profile_card'))
    sum('photo', label('avatar_shape'))
    const bio = field('profile_description')
    form.querySelector('[data-count]').textContent = bio.value.length + ' / ' + bio.maxLength
    const initial = avatar.querySelector('[data-initial]')
    if (initial) initial.textContent = read('name').trim().charAt(0).toUpperCase()
    avatar.parentElement.dataset.shape = read('avatar_shape')
    removePhoto.hidden = !read('avatar_key')
    form.querySelector('[data-photo-label]').textContent = removePhoto.hidden ? 'Upload photo' : 'Change photo'
    const poster = background?.closest('label').querySelector('img')
    const image = avatar.querySelector('img') || poster
    form.style.setProperty('--pz-art', poster ? 'url("' + poster.src + '")' : '')
    form.style.setProperty('--pz-portrait', image ? 'url("' + image.src + '")' : '')
    const swatch = form.querySelector('[data-sum=colour]')
    swatch.innerHTML = '<i class="pz-swatch"></i>'
    swatch.firstChild.style.background = read('accent') || STANDARD_ACCENT
    swatch.append(read('accent') || 'Automatic')
    for (const chip of all('[data-ink]')) chip.setAttribute('aria-pressed', String(chip.dataset.ink === read('accent').toLowerCase()))
  }

  const bar = document.querySelector('[data-save-bar=pz]')
  const counted = watchChanges(form)
  let dirty = bar.classList.contains('is-shown')
  function changed(delay) {
    counted()
    dirty = bar.classList.contains('is-shown')
    linkState()
    summarise()
    if (delay !== null) refresh(delay)
  }
  form.addEventListener('input', (event) => {
    if (event.target.matches('input[type=text], input:not([type]), input[inputmode], textarea')) changed(event.target === slug ? null : 450)
  })
  form.addEventListener('change', (event) => {
    if (event.target.matches('input[type=radio], select')) changed(0)
  })
  let uploading = 0
  form.addEventListener('submit', event => {
    if (uploading) event.preventDefault()
    else dirty = false
  })
  window.addEventListener('beforeunload', (event) => {
    if (dirty || uploading) event.preventDefault()
  })

  // Leaving by a link asks here; closing or reloading the tab falls back to the browser's own question.
  const leave = document.querySelector('.pz-leave')
  let away = null
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href]')
    if (!dirty || !link || link.target === '_blank' || event.metaKey || event.ctrlKey) return
    // Cancel means discard: no question.
    if (link.closest('[data-save-bar]')) {
      dirty = false
      return
    }
    event.preventDefault()
    away = link.href
    leave.querySelector('[name=then]').value = link.matches('[data-add-meeting]') ? 'meeting' : link.closest('.pz-library-note') ? 'uploads' : 'dashboard'
    leave.showModal()
  })
  leave.querySelector('[data-discard]').addEventListener('click', () => {
    dirty = false
    location.href = away
  })
  leave.addEventListener('click', (event) => {
    const box = leave.getBoundingClientRect()
    const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom
    if (!inside) leave.close()
  })

  // ---- the background and the colour, which follow each other ----
  // Browsing a category shouldn't change the selection, preview or save bar.
  function gallery(root) {
    const filters = root.querySelector('.pz-filters')
    const buttons = all('button', filters)
    const groups = all('.pz-bds', root)
    const show = index => {
      groups.forEach((group, i) => {
        group.hidden = index !== i
        buttons[i].setAttribute('aria-pressed', String(index === i))
      })
    }
    const showSelected = () => show(Math.max(0, groups.findIndex(g => g.querySelector(':checked, [aria-pressed=true]'))))
    buttons.forEach((button, index) => button.addEventListener('click', () => show(index)))
    filters.hidden = false
    showSelected()
    return showSelected
  }
  const revealBackground = gallery(form)
  const tintArtwork = value => {
    if (!/^(photo-|video-|upload$)/.test(value)) tintForBackdrop(field, value)
  }
  for (const radio of all('input[name=preset]')) radio.addEventListener('change', () => tintArtwork(radio.value))
  const colour = form.querySelector('[data-colour]')
  const hexInput = form.querySelector('[data-colour-hex]')
  colourControls(colour, hexInput, field, () => changed(250))
  form.querySelector('.pz-palette').hidden = false
  function resetColour() {
    if (read('tint') === read('accent')) field('tint').value = ''
    field('accent').value = ''
    drawBackdrops(field)
    listColour()
    changed(0)
  }
  for (const chip of all('[data-ink]')) chip.addEventListener('click', () => {
    if (!chip.dataset.ink) return resetColour()
    colour.value = chip.dataset.ink
    colour.dispatchEvent(new Event('input'))
  })
  hexInput.addEventListener('change', () => {
    if (!hexInput.value.trim()) return resetColour()
    // Accept a pasted hex value with or without the leading hash.
    if (/^[0-9a-f]{6}$/i.test(hexInput.value)) {
      hexInput.value = '#' + hexInput.value
      hexInput.dispatchEvent(new Event('input'))
    }
    if (!/^#[0-9a-f]{6}$/i.test(hexInput.value)) {
      listColour()
      note('Enter six hex digits, such as #0e7c4c.')
    }
  })

  // ---- images, stored as they are chosen ----
  async function upload(file, kind, done) {
    if (!file) return
    const status = form.querySelector('[data-transfer="' + kind + '"]')
    const row = status.closest('.pz-body').querySelector('.pz-file')
    status.hidden = false
    status.textContent = 'Uploading…'
    row.inert = true
    uploading++
    const saves = all('button[form=pz]', document)
    for (const save of saves) save.disabled = true
    try {
      done(await storeImage(file, kind, csrf))
      status.hidden = true
    } catch (err) {
      status.textContent = err.message
    } finally {
      row.inert = false
      uploading--
      for (const save of saves) save.disabled = uploading > 0
      changed(0)
    }
  }
  const logo = form.querySelector('[data-logo]')
  const removeLogo = form.querySelector('[data-remove-logo]')
  form.querySelector('[data-upload=logo]').addEventListener('click', () =>
    chooseImage((file) =>
      upload(file, 'logo', (data) => {
        field('logo_key').value = data.key
        logo.innerHTML = '<img alt="">'
        logo.firstChild.src = data.url
        removeLogo.hidden = false
      }),
    ),
  )
  removeLogo.addEventListener('click', () => {
    field('logo_key').value = ''
    logo.replaceChildren()
    removeLogo.hidden = true
    changed(0)
  })
  const photo = field('avatar')
  const avatar = form.querySelector('[data-avatar]')
  const removePhoto = form.querySelector('[data-remove-photo]')
  removePhoto.addEventListener('click', () => {
    field('avatar_key').value = ''
    photo.value = ''
    avatar.innerHTML = '<span data-initial></span>'
    changed(0)
    photo.focus()
  })
  photo.addEventListener('change', () => {
    const file = photo.files[0]
    photo.value = ''
    upload(file, 'photo', (data) => {
      field('avatar_key').value = data.key
      avatar.innerHTML = '<img alt="">'
      avatar.firstChild.src = data.url
    })
  })
  summarise()

  if (form.querySelector('.ob-err')) refresh(0)
  // ---- editing in place: the same boxes as onboarding, writing to the list's fields ----
  const pop = document.querySelector('.ob-pop')
  const editor = editorPopover(pop, wire)
  function edit(picked, iframe, scale) {
    preview.hideNote()
    if (!part(picked.kind)) {
      if (picked.kind === 'meeting') selectSection(form.querySelector('#meeting'))
      return
    }
    const item = part(picked.kind)
    selectSection(item.closest('.pz-sec'))
    item.open = true
    if (picked.kind === 'card' || picked.kind === 'photo') {
      item.querySelector('summary').focus({ preventScroll: true })
      item.scrollIntoView({ block: 'nearest' })
      return
    }
    editor.edit(picked, iframe, scale)
  }
  const listColour = () => {
    form.querySelector('[data-colour-hex]').value = read('accent')
    form.querySelector('[data-colour]').value = read('accent') || STANDARD_ACCENT
  }
  function choices(attribute, name, then) {
    for (const button of all('[' + attribute + ']', pop)) {
      const value = button.getAttribute(attribute)
      button.setAttribute('aria-pressed', String(value === read(name)))
      button.addEventListener('click', () => {
        field(name).value = value
        then(value)
        for (const other of all('[' + attribute + ']', pop)) other.setAttribute('aria-pressed', String(other === button))
        changed(0)
      })
    }
  }
  function wire(kind) {
    for (const control of all('[data-bind]', pop)) {
      control.value = read(control.dataset.bind) ?? ''
      control.addEventListener('input', () => {
        field(control.dataset.bind).value = control.value
        changed(control.tagName === 'SELECT' ? 0 : 450)
      })
    }
    if (kind === 'background') {
      choices('data-backdrop', 'preset', value => {
        tintArtwork(value)
        revealBackground()
      })
      gallery(pop)
    }
    if (kind === 'type') choices('data-corners', 'corners', () => {})
    if (kind === 'colour') {
      const picked = pop.querySelector('[data-colour]')
      const hex = pop.querySelector('[data-colour-hex]')
      picked.value = hex.value = read('accent') || read('tint') || STANDARD_ACCENT
      colourControls(picked, hex, field, () => {
        listColour()
        changed(250)
      })
    }
    if (kind === 'logo') {
      pop.querySelector('[data-upload]').addEventListener('click', () => {
        editor.close()
        form.querySelector('[data-upload=logo]').click()
      })
      pop.querySelector('[data-remove-logo]').addEventListener('click', () => {
        editor.close()
        removeLogo.click()
      })
    }
  }

  if (document.body.hasAttribute('data-saved')) history.replaceState(history.state, '', location.pathname)
})()
