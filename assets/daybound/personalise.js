// Personalise (pages/onboarding.ts personalisePage): the list of parts on
// the left opens one at a time, the preview on the right follows every
// change, and clicking a part of the preview opens it in the list. Without
// this script the form still saves everything but the colour and uploads.
import { STANDARD_ACCENT, chooseImage, colourControls, lookPreview, storeImage, tintForBackdrop } from './look-preview.js'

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
    const params = new URLSearchParams({ view: frame.dataset.view })
    const put = (key, name = key) => {
      const value = read(name)
      if (value !== null) params.set(key, value)
    }
    for (const name of ['name', 'job_title', 'company', 'accent', 'tint', 'preset', 'font', 'corners', 'meeting_title', 'meeting_description']) put(name)
    put('about', 'profile_description')
    put('logo', 'logo_key')
    if (read('avatar_key')) params.set('avatar', read('avatar_key'))
    return frame.dataset.preview + '?' + params
  }

  const preview = lookPreview(frame, { draft, pick: (picked) => open(picked.kind, true) })
  const { refresh, note } = preview

  // ---- the list ----
  function open(kind, focus) {
    const section = part(kind)
    if (!section) return note('Add a meeting type to change this.')
    section.open = true
    section.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    if (focus) {
      const first = section.querySelector('input:not([type=hidden]):not([type=file]), textarea, select, button')
      if (first) first.focus({ preventScroll: true })
    }
  }
  const shown = () => (parts.find((p) => p.open) || {}).dataset
  for (const section of parts) {
    section.querySelector('summary').addEventListener('mouseenter', () => preview.mark(section.dataset.part))
    section.addEventListener('toggle', () => {
      if (section.open) preview.mark(section.dataset.part)
    })
  }
  form.addEventListener('mouseleave', () => preview.mark(shown() ? shown().part : null))

  // ---- what each closed part says ----
  const sum = (kind, text) => {
    const el = form.querySelector('[data-sum="' + kind + '"]')
    if (el) el.textContent = text || 'None'
  }
  function summarise() {
    const background = form.querySelector('input[name=preset]:checked')
    if (background) sum('background', background.closest('label').textContent.trim())
    const font = field('font')
    const corners = form.querySelector('input[name=corners]:checked')
    sum('type', [font.options[font.selectedIndex].text, corners && corners.closest('label').textContent.trim()].filter(Boolean).join(' · '))
    sum('name', read('name'))
    sum('org', [read('job_title'), read('company')].filter(Boolean).join(', '))
    sum('bio', read('profile_description'))
    sum('meeting', read('meeting_title'))
    sum('logo', read('logo_key') ? 'Added' : '')
    sum('photo', read('avatar_key') ? 'Added' : '')
    const swatch = form.querySelector('[data-sum=colour]')
    swatch.innerHTML = '<i class="pz-swatch"></i>'
    swatch.firstChild.style.background = read('accent') || STANDARD_ACCENT
    swatch.append(read('accent') || 'Standard')
  }

  let dirty = false
  function changed(delay) {
    dirty = true
    summarise()
    refresh(delay)
  }
  form.addEventListener('input', (event) => {
    if (event.target.matches('input[type=text], input:not([type]), input[inputmode], textarea')) changed(450)
  })
  form.addEventListener('change', (event) => {
    if (event.target.matches('input[type=radio], select')) changed(0)
  })
  form.addEventListener('submit', () => (dirty = false))
  window.addEventListener('beforeunload', (event) => {
    if (dirty) event.preventDefault()
  })

  // Leaving by a link asks here; closing or reloading the tab falls back to the browser's own question.
  const leave = document.querySelector('.pz-leave')
  let away = null
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href]')
    if (!dirty || !link || link.target === '_blank' || event.metaKey || event.ctrlKey) return
    event.preventDefault()
    away = link.href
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
  for (const radio of all('input[name=preset]')) radio.addEventListener('change', () => tintForBackdrop(field, radio.value))
  colourControls(form.querySelector('[data-colour]'), form.querySelector('[data-colour-hex]'), field, () => changed(250))

  // ---- images, stored as they are chosen ----
  async function upload(file, kind, done) {
    if (!file) return
    try {
      done(await storeImage(file, kind, csrf))
      changed(0)
    } catch (err) {
      note(err.message)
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
  photo.addEventListener('change', () =>
    upload(photo.files[0], 'photo', (data) => {
      field('avatar_key').value = data.key
      avatar.innerHTML = '<img alt="">'
      avatar.firstChild.src = data.url
      // Stored already: the save points at it rather than sending it again.
      photo.value = ''
    }),
  )

  if (form.querySelector('.ob-err')) refresh(0)
  if (document.body.hasAttribute('data-saved')) {
    note('Saved. Guests see the new look now.')
    history.replaceState(history.state, '', location.pathname)
  }
})()
