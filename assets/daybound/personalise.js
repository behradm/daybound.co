// Personalise (pages/onboarding.ts personalisePage): the list of parts in
// the panel opens one at a time, the preview behind it zooms to the open
// part and follows every change, and clicking a part of the preview edits it
// in a box beside it, as onboarding does. The panel can be hidden to see the
// page whole. Saving keeps the page; a save the server refuses reloads it
// with the reasons. Without this script the form still saves everything but
// the colour and uploads.
import {
  STANDARD_ACCENT,
  avatarPicks,
  chooseImage,
  colourControls,
  drawBackdrops,
  editorPopover,
  lookPreview,
  storeImage,
} from './look-preview.js'
import { dismissSnack, watchChanges } from './save-bar.js'
import { meetingFilter } from './meeting-filter.js'
import './swatches.js'

;(() => {
  const form = document.querySelector('form.pz')
  const frame = document.querySelector('.ob-frame')
  if (!form || !frame) return
  document.documentElement.classList.add('js')
  const all = (selector, root = form) => Array.from(root.querySelectorAll(selector))
  const selection = form.elements.namedItem('meeting_id')
  let meetingId = selection?.value
  const field = name => form.elements.namedItem(
    name === 'meeting_title' || name === 'meeting_description' ? name + ':' + meetingId : name,
  )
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
    if (meetingId) params.set('meeting_id', meetingId)
    put('about', 'profile_description')
    put('logo', 'logo_key')
    put('avatar', 'avatar_key')
    return frame.dataset.preview + '?' + params
  }

  const preview = lookPreview(frame, { draft, pick: edit })
  const { refresh, note } = preview

  const sidebar = form.querySelector('.pz-sec')
  const rows = all('details.pz-part')
  const row = kind => part(kind)?.closest('details')
  const picker = form.querySelector('[data-meeting-picker]')
  const options = all('[data-meeting-option]')
  const groups = all('[data-meeting-fields]')
  const meetingInputs = all('.pz-editor input, .pz-editor textarea')
  const edited = input => input.hasAttribute('data-retry') || input.value !== input.defaultValue
  const resetFilter = picker && meetingFilter(picker, options)

  // Don't submit untouched text from a stale tab, or count navigating the
  // list as an edit. The form still has a fully usable no-script fallback.
  form.addEventListener('formdata', event => {
    for (const input of meetingInputs) {
      if (!edited(input)) event.formData.delete(input.name)
    }
  })
  function showSelection() {
    for (const group of groups) group.hidden = group.dataset.meetingFields !== meetingId
    for (const option of options) {
      const active = option.dataset.meetingOption === meetingId
      option.setAttribute('aria-pressed', String(active))
      // A long list is a single Tab stop. Arrows move within it.
      option.tabIndex = active ? 0 : -1
    }
  }
  function revealSelection() {
    const option = options.find(button => button.dataset.meetingOption === meetingId)
    if (!option) return
    const list = option.parentElement
    const top = option.offsetTop
    if (top < list.scrollTop || top + option.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = top - (list.clientHeight - option.offsetHeight) / 2
    }
  }
  function switchMeeting(id) {
    editor.close()
    resetFilter?.()
    meetingId = id
    showSelection()
    revealSelection()
    summarise()
    refresh(0)
  }
  if (picker) {
    picker.hidden = false
    showSelection()
    for (const option of options) {
      const fields = document.getElementById(option.getAttribute('aria-controls'))
      option.classList.toggle('is-edited', !!fields.querySelector('[data-retry]'))
      option.classList.toggle('has-error', !!fields.querySelector('.ob-err'))
      option.addEventListener('click', () => {
        switchMeeting(option.dataset.meetingOption)
        option.focus({ preventScroll: true })
        reveal(row('meeting'))
      })
      option.addEventListener('keydown', event => {
        const keys = ['ArrowUp', 'ArrowDown', 'Home', 'End']
        if (!keys.includes(event.key)) return
        event.preventDefault()
        const shown = options.filter(button => !button.hidden)
        const i = shown.indexOf(option) + (event.key === 'ArrowUp' ? -1 : 1)
        const next = event.key === 'Home' ? shown[0] : event.key === 'End' ? shown.at(-1) : shown[i]
        next?.focus()
      })
    }
    row('meeting').addEventListener('toggle', () => {
      if (row('meeting').open) revealSelection()
      else resetFilter?.()
    })
  }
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
  // The old Settings and signup links still go straight to the right controls.
  function navigate() {
    const error = form.querySelector('.ob-err')
    const id = location.hash.slice(1)
    const target = error?.closest('details') || (id === 'booking-link' ? bookingLink :
      row(id === 'profile' ? 'photo' : id === 'look' ? 'background' : id))
    if (!target) return
    target.open = true
    if (error) error.scrollIntoView({ block: 'center' })
    else if (target === bookingLink) slug.focus()
    else target.querySelector('summary').focus({ preventScroll: true })
  }
  // With scripts off the browser can still open each group and submit the form.
  for (const item of rows) item.name = 'pz-tools'
  window.addEventListener('hashchange', navigate)
  form.addEventListener('invalid', event => {
    if (event.target !== form.querySelector('input:invalid, textarea:invalid, select:invalid')) return
    const details = event.target.closest('details')
    if (details) details.open = true
    const invalid = event.target.closest('[data-meeting-fields]')
    if (invalid && invalid.hidden) switchMeeting(invalid.dataset.meetingFields)
  }, true)
  const jump = document.querySelector('[data-jump=preview]')
  const back = document.querySelector('[data-jump=editor]')
  const mobile = window.matchMedia('(max-width: 900px)')
  const canvas = frame.closest('.ob-preview')
  function showBack(visible) {
    const focused = document.activeElement === back || document.activeElement === jump
    back.hidden = !visible
    jump.hidden = visible
    if (focused) (visible ? back : jump).focus({ preventScroll: true })
  }
  // The phone header has just one action, even when scrolling by hand.
  const observer = new IntersectionObserver(([entry]) => showBack(mobile.matches && entry.intersectionRatio >= .5), { threshold: .5 })
  observer.observe(canvas)
  mobile.addEventListener('change', () => showBack(false))
  jump.addEventListener('click', () => {
    canvas.scrollIntoView({ block: 'start' })
    showBack(true)
  })
  back.addEventListener('click', () => {
    const active = sidebar.querySelector('details[open] summary')
    showBack(false)
    if (active) {
      active.focus({ preventScroll: true })
      active.scrollIntoView({ block: 'start' })
    } else {
      window.scrollTo(0, 0)
    }
  })

  // Scroll just enough to expose the controls, allowing space for the save bar.
  function reveal(item) {
    if (!item.open || item.querySelector('input:focus:not([type=radio]), textarea:focus, .ob-err')) return
    const box = item.getBoundingClientRect()
    const top = mobile.matches ? jump.closest('header').offsetHeight + 10 : 16
    const bottom = window.innerHeight - 90
    const offset = Math.min(box.top - top, Math.max(0, box.bottom - bottom))
    if (offset) window.scrollBy(0, offset)
  }
  // The open part stays marked in the preview, which zooms to it.
  const ZOOM = { background: 'body', photo: '.db-person', card: '.db-person', colour: '.pu-wrap', type: '.pu-wrap', meeting: '.pu-event-header' }
  const openPart = () => sidebar.querySelector('details[open]')?.dataset.part ?? null
  const zoom = () => preview.focus(ZOOM[openPart()] ?? '.pu-wrap')
  for (const item of rows) {
    const title = item.querySelector('summary')
    const mark = () => preview.mark(item.dataset.part)
    const unmark = () => preview.mark(openPart())
    title.addEventListener('mouseenter', mark)
    title.addEventListener('mouseleave', unmark)
    title.addEventListener('focus', mark)
    title.addEventListener('blur', unmark)
    item.addEventListener('toggle', () => {
      if (item.open) {
        form.action = '/dashboard/personalise#' + item.dataset.part
        requestAnimationFrame(() => reveal(item))
      } else if (!sidebar.querySelector('details[open]')) form.action = '/dashboard/personalise'
      preview.mark(openPart())
      zoom()
    })
  }
  navigate()
  zoom()

  // ---- the panel, hidden to see the page whole ----
  const hide = document.querySelector('[data-panel-hide]')
  const show = document.querySelector('[data-panel-show]')
  function panel(open) {
    document.body.classList.toggle('pz-hidden', !open)
    for (const button of [hide, show]) button.setAttribute('aria-expanded', String(open))
    show.hidden = open
    preview.mark(open ? openPart() : null)
    preview.fit(true)
    ;(open ? hide : show).focus()
  }
  hide.hidden = false
  hide.addEventListener('click', () => panel(false))
  show.addEventListener('click', () => panel(true))

  // Mirror the same artwork, portrait and font used by the controls in each closed row.
  const selected = name => form.querySelector('input[name=' + name + ']:checked')
  const sample = kind => row(kind).querySelector('.pz-sample')
  const sum = (kind, text) => {
    const el = form.querySelector('[data-sum="' + kind + '"]')
    if (el) el.textContent = text
  }
  let lastTile, lastCard, lastPortrait, lastLogo
  function summarise() {
    const background = selected('preset')
    const tile = background?.nextElementSibling
    const style = !background || /^(photo-|video-|upload$)/.test(background.value) ? sidebar.dataset : tile.dataset
    const label = input => input?.closest('label').querySelector(':scope > span')?.textContent
    const newScene = tile && lastTile !== tile
    if (newScene) {
      lastTile = tile
      sample('background').replaceChildren(tile.cloneNode(true))
      const kind = tile.classList.contains('pz-video') ? 'Video' : tile.classList.contains('pz-scene') ? 'Photo' : 'Artwork'
      sum('background', background.value ? label(background) + ' · ' + kind : 'Artwork, photos & videos')
      for (const cover of all('.pz-styles .pz-diagram > i:first-child')) {
        cover.replaceChildren(tile.cloneNode(true))
      }
    }
    const card = selected('profile_card')
    if (card && (newScene || card !== lastCard)) {
      lastCard = card
      sum('card', label(card))
      sample('card').replaceChildren(card.nextElementSibling.cloneNode(true))
    }
    const font = selected('font')
    const effective = font?.value || !style.font ? font : all('input[name=font]').find(input => input.value === style.font)
    const letter = sample('type').querySelector('b')
    letter.style.fontFamily = effective?.nextElementSibling.style.fontFamily || ''
    letter.style.fontWeight = effective?.nextElementSibling.style.fontWeight || ''
    const corners = selected('corners')
    letter.style.borderRadius = corners?.nextElementSibling.style.borderRadius || (style.radius || 10) + 'px'
    sum('type', (label(effective) || 'Standard') + ' · ' + (label(corners) || 'Default'))

    sum('photo', [read('name').trim(), read('company').trim() || read('job_title').trim()].filter(Boolean).join(' · ') || 'Add your details')
    if (meetingId) {
      const current = groups.find(group => group.dataset.meetingFields === meetingId)
      const title = read('meeting_title').trim() || 'Add a meeting name'
      sum('meeting', title)
      sample('meeting').querySelector('.pz-duration').firstChild.nodeValue = current.dataset.minutes
      form.querySelector('[data-custom-logo-note]').hidden = !current.hasAttribute('data-custom-logo')
      const option = options.find(button => button.dataset.meetingOption === meetingId)
      if (option) {
        option.querySelector('strong').textContent = title
        option.classList.toggle('is-edited', edited(field('meeting_title')) || edited(field('meeting_description')))
      }
    }
    const bio = field('profile_description')
    form.querySelector('[data-count]').textContent = bio.value.length + ' / ' + bio.maxLength
    const initial = avatar.querySelector('[data-initial]')
    if (initial) initial.textContent = read('name').trim().charAt(0).toUpperCase()
    avatar.parentElement.dataset.shape = read('avatar_shape')
    const portrait = sample('photo').firstElementChild
    portrait.dataset.shape = read('avatar_shape')
    const face = avatar.querySelector('img') || initial.textContent
    if (face !== lastPortrait) {
      lastPortrait = face
      portrait.replaceChildren(avatar.cloneNode(true))
      for (const shape of all('.pz-styles .pz-diagram b')) {
        shape.replaceChildren(typeof face === 'string' ? face : face.cloneNode(true))
      }
    }
    removePhoto.hidden = !read('avatar_key')
    form.querySelector('[data-photo-label]').textContent = removePhoto.hidden ? 'Upload photo' : 'Change photo'
    const accent = read('accent')
    const ink = /^#[0-9a-f]{6}$/i.test(accent) ? accent : style.inkDefault || STANDARD_ACCENT
    sidebar.style.setProperty('--pz-ink', ink)
    hexInput.placeholder = ink
    if (!accent) colour.value = ink
    sum('colour', (accent.toUpperCase() || 'Automatic') + (logo.firstChild ? ' · Logo added' : ''))
    if (lastLogo !== logo.firstChild) {
      const brand = sample('colour').querySelector('.pz-brand')
      lastLogo = logo.firstChild
      brand.replaceChildren()
      if (lastLogo) brand.append(lastLogo.cloneNode(true))
    }
  }

  const bar = document.querySelector('[data-save-bar=pz]')
  const counted = watchChanges(form, name => name.replace(/^meeting_(?:title|description):/, 'meeting:'))
  // Saving, Cancel and Discard leave on purpose; anything else with changes asks first.
  let leaving = false
  let uploading = 0
  const unsaved = () => !leaving && (uploading > 0 || bar.classList.contains('is-shown'))
  function changed(delay) {
    counted()
    linkState()
    summarise()
    if (delay !== null) refresh(delay)
  }
  form.addEventListener('input', (event) => {
    if (event.target.matches('input[type=text], input:not([type]), input[inputmode], textarea')) changed(event.target === slug ? null : 450)
  })
  form.addEventListener('change', (event) => {
    if (event.target.matches('input[type=radio], select')) changed(0)
    if (event.target.name === 'preset') reveal(row('background'))
  })
  form.addEventListener('submit', (event) => {
    // A picked avatar is stored first too, or the save would land on the photo before it.
    if (uploading || form.querySelector('[data-avs].ob-busy')) return event.preventDefault()
    if (selection) selection.value = meetingId
    leaving = true
  })
  // Saved in place: the bar goes down and the note comes up, with nothing reloaded. Saving on the way
  // out (the leave dialog), a new booking link, a refusal and a failed request take the usual way.
  let saving = false
  form.addEventListener('submit', async (event) => {
    if (event.defaultPrevented || (event.submitter && event.submitter.name === 'then')) return
    if (slug.value.trim() !== read('original_slug')) return
    event.preventDefault()
    // The page stays, so leaving it mid-save still asks.
    leaving = false
    if (saving) return
    saving = true
    // Only what is sent becomes the saved state. Typing goes on during a save.
    const sent = new FormData(form)
    const typed = meetingInputs.map(input => input.value)
    bar.setAttribute('aria-busy', 'true')
    // The save deletes the photo it replaces, so none is picked until it is done.
    const photos = [saved.parentElement, avatar.closest('.pz-file')]
    for (const box of photos) box.inert = true
    const res = await fetch(form.action, { method: 'POST', body: sent, credentials: 'same-origin' }).catch(() => null)
    const html = res && res.redirected && new URL(res.url).pathname === location.pathname ? await res.text().catch(() => null) : null
    saving = false
    bar.removeAttribute('aria-busy')
    for (const box of photos) box.inert = false
    if (html === null) {
      leaving = true
      return form.submit()
    }
    for (const [i, input] of meetingInputs.entries()) {
      // A changed default can carry an untouched field's value with it; a typed one stays.
      const now = input.value
      input.defaultValue = typed[i]
      input.value = now
      // Now the saved text, so the form leaves it out again (formdata, above).
      sent.delete(input.name)
      input.removeAttribute('data-retry')
    }
    counted.reset(sent)
    if (field('avatar_key').value === sent.get('avatar_key')) savedPhoto()
    summarise()
    const done = new DOMParser().parseFromString(html, 'text/html').querySelector('.db-snack')
    document.querySelector('.db-snack')?.remove()
    if (done) {
      bar.after(done)
      dismissSnack(done)
    }
  })
  window.addEventListener('beforeunload', (event) => {
    if (unsaved()) event.preventDefault()
  })

  // Leaving by a link asks here; closing or reloading the tab falls back to the browser's own question.
  const leave = document.querySelector('.pz-leave')
  let away = null
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href]')
    if (!link || link.target === '_blank' || event.metaKey || event.ctrlKey || !unsaved()) return
    // Cancel means discard: no question.
    if (link.closest('[data-save-bar]')) {
      leaving = true
      return
    }
    event.preventDefault()
    away = link.href
    leave.querySelector('[name=then]').value = link.closest('.pz-library-note') ? 'uploads' : 'dashboard'
    leave.showModal()
  })
  leave.querySelector('[data-discard]').addEventListener('click', () => {
    leaving = true
    location.href = away
  })
  leave.addEventListener('click', (event) => {
    const box = leave.getBoundingClientRect()
    const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom
    if (!inside) leave.close()
  })

  // ---- the background and the colour ----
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
    buttons.forEach((button, index) => button.addEventListener('click', () => {
      show(index)
      if (root === form) reveal(row('background'))
    }))
    filters.hidden = false
    showSelected()
    return showSelected
  }
  const revealBackground = gallery(form)
  const colour = form.querySelector('[data-colour]')
  const hexInput = form.querySelector('[data-colour-hex]')
  colourControls(colour, hexInput, field, () => changed(250))
  function resetColour() {
    if (read('tint') === read('accent')) field('tint').value = ''
    field('accent').value = ''
    drawBackdrops(field)
    listColour()
    changed(0)
  }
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
  const avatar = form.querySelector('.pz-file [data-avatar]')
  const removePhoto = form.querySelector('[data-remove-photo]')
  const saved = form.querySelector('[data-av=""]')
  let savedKey = field('avatar_key').value
  /** After a save: the first avatar is the photo saved now. */
  function savedPhoto() {
    savedKey = field('avatar_key').value
    saved.replaceChildren(...Array.from(avatar.childNodes, (node) => node.cloneNode(true)))
    picks.press(saved)
    picks.forget()
  }
  /** A stored image, or, with null, the photo the page started with, as the first avatar shows it. */
  function showPhoto(image) {
    if (!image) return avatar.replaceChildren(...Array.from(saved.childNodes, (node) => node.cloneNode(true)))
    avatar.innerHTML = '<img alt="">'
    avatar.firstChild.src = image.url
  }
  removePhoto.addEventListener('click', () => {
    field('avatar_key').value = ''
    photo.value = ''
    avatar.innerHTML = '<span data-initial></span>'
    picks.press(null)
    changed(0)
    photo.focus()
  })
  photo.addEventListener('change', () => {
    const file = photo.files[0]
    // Stored already: the save points at it rather than sending it again.
    photo.value = ''
    upload(file, 'photo', (data) => {
      field('avatar_key').value = data.key
      showPhoto(data)
      picks.press(null)
    })
  })
  const picks = avatarPicks(
    form.querySelector('[data-avs]'),
    csrf,
    (image) => {
      field('avatar_key').value = image ? image.key : savedKey
      showPhoto(image)
      changed(0)
    },
    (err) => note(err.message),
  )
  field('name').addEventListener('input', () => {
    const name = field('name').value.trim()
    saved.setAttribute('aria-label', name || 'Your name')
    for (const initial of all('[data-initial]')) initial.textContent = name.charAt(0).toUpperCase()
  })
  summarise()

  if (form.querySelector('.ob-err')) refresh(0)
  // ---- editing in place: the same boxes as onboarding, writing to the list's fields ----
  const pop = document.querySelector('.ob-pop')
  const editor = editorPopover(pop, wire)
  function edit(picked, iframe, scale) {
    preview.hideNote()
    // Ignore clicks on the old preview during the crossfade to another type.
    if (picked.kind === 'meeting' && new URL(iframe.contentDocument.URL).searchParams.get('meeting_id') !== meetingId) return
    const item = row(picked.kind)
    if (!item) return
    // With the panel hidden, the click brings it back, open at that part.
    if (document.body.classList.contains('pz-hidden')) {
      panel(true)
      item.open = true
      return item.querySelector('summary').focus()
    }
    // Keep the mobile preview still when editing in a popup.
    if (picked.kind === 'card' || picked.kind === 'photo') {
      item.open = true
      item.querySelector('summary').focus({ preventScroll: true })
      item.querySelector('summary').scrollIntoView({ block: 'start' })
      return
    }
    if (!mobile.matches) item.open = true
    editor.edit(picked, iframe, scale)
  }
  const listColour = () => {
    form.querySelector('[data-colour-hex]').value = read('accent')
    colour.value = read('accent') || hexInput.placeholder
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
      choices('data-backdrop', 'preset', revealBackground)
      gallery(pop)
    }
    if (kind === 'type') choices('data-corners', 'corners', () => {})
    if (kind === 'colour') {
      const picked = pop.querySelector('[data-colour]')
      const hex = pop.querySelector('[data-colour-hex]')
      picked.value = hex.value = read('accent') || hexInput.placeholder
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

  if (document.body.hasAttribute('data-saved')) {
    const url = new URL(location.href)
    url.searchParams.delete('saved')
    history.replaceState(history.state, '', url)
  }
})()
