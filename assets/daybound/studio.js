// The same draft drives both the preview URL and the single, atomic POST.
// Other groups remain untouched, including fields another tab may have saved.
for (const root of document.querySelectorAll('.pu-look[data-preview]')) {
  const find = (selector) => root.querySelector(selector)
  const all = (selector) => Array.from(root.querySelectorAll(selector))
  const frame = find('.pu-look-frame')
  const iframe = find('iframe')
  const form = find('.db-draft')
  const discard = find('[data-discard]')
  const save = form.querySelector('[type=submit]')
  const modeButtons = all('.pu-look-modes button')
  const choices = all('button[name=preset], button[name=media]')
  const selected = (name) => find('button[name=' + name + '][aria-pressed=true]')
  const original = { preset: selected('preset'), media: selected('media') }
  const font = find('select[name=font]')
  const paint = all('[data-paint]')
  const draft = new URLSearchParams()
  let phone = false
  let timer

  function fit() {
    const { clientWidth: w, clientHeight: h } = frame
    if (!w || !h) return
    const width = phone ? 390 : Math.max(w, 1080)
    const scale = Math.min(w / width, 1)
    iframe.style.width = width + 'px'
    iframe.style.height = h / scale + 'px'
    iframe.style.transform = 'scale(' + scale + ')'
    iframe.style.marginLeft = Math.max(0, (w - width) / 2) + 'px'
  }

  for (const button of modeButtons) {
    button.addEventListener('click', () => {
      phone = button.value === 'phone'
      for (const item of modeButtons) item.setAttribute('aria-pressed', String(item === button))
      fit()
    })
  }
  find('.pu-look-modes').hidden = false
  if ('ResizeObserver' in window) new ResizeObserver(fit).observe(frame)
  else window.addEventListener('resize', fit)
  fit()

  // Closing a tall section above the next one can put the newly opened
  // controls behind the pinned phone preview. Keep the chosen heading visible.
  for (const summary of all('.db-design .db-control > summary')) {
    summary.addEventListener('click', () => requestAnimationFrame(() => {
      if (!summary.parentElement.open) return
      const preview = find('.db-preview')
      const stacked = preview.getBoundingClientRect().left < summary.getBoundingClientRect().right
      const top = summary.getBoundingClientRect().top
      const limit = stacked && getComputedStyle(preview).position === 'sticky'
        ? preview.getBoundingClientRect().bottom + 4
        : root.closest('.db-settings').querySelector('.db-tabs').getBoundingClientRect().bottom + 8
      if (top < limit || top > window.innerHeight - 190) window.scrollBy(0, top - limit)
    }))
  }

  function mark(button) {
    for (const item of choices) {
      if (item.name === button.name) item.setAttribute('aria-pressed', String(item === button))
    }
  }

  function showFont() {
    const fallback = selected('preset').dataset.font
    const face = font.value || fallback
    const sample = find('.db-type-preview button:nth-child(2)')
    for (const item of all('[data-font-choice]')) {
      const id = item.dataset.fontChoice
      item.setAttribute('aria-pressed', String(font.value === id))
      if (face === id) {
        sample.style.fontFamily = item.style.fontFamily
        sample.style.fontWeight = item.style.fontWeight
      }
    }
  }

  function showColours() {
    for (const field of paint) {
      const name = field.dataset.paint
      const picker = field.querySelector('[type=color]')
      const override = draft.get(name) ?? (draft.get('preset') ? '' : picker.dataset.initial)
      picker.value = override || selected('preset').dataset[name]
      const hex = field.querySelector('[data-hex]')
      hex.value = picker.value.toUpperCase()
      hex.setAttribute('aria-invalid', 'false')
      field.querySelector('button[name=remove]').disabled = !override
    }
  }

  function refresh(delay = 120) {
    const invalid = !!find('[data-hex][aria-invalid=true]')
    const dirty = draft.size > 0
    discard.disabled = !dirty && !invalid
    save.disabled = !dirty || invalid
    form.querySelector('[role=status]').textContent = invalid ? 'Use six hex digits' : dirty ? 'Unsaved changes' : 'Sample times'
    clearTimeout(timer)
    timer = setTimeout(() => {
      const target = root.dataset.preview + (dirty ? '?' + draft : '')
      // Replacing avoids adding every keystroke to the browser's Back stack.
      if (iframe.contentWindow) iframe.contentWindow.location.replace(target)
      else iframe.src = target
    }, delay)
  }

  function ownBackground() {
    if (selected('media').value) {
      draft.set('media', '')
      mark(find('button[name=media][value=""]'))
    }
  }

  for (const button of choices) {
    button.addEventListener('click', (event) => {
      event.preventDefault()
      mark(button)
      draft.set(button.name, button.value)
      if (button.name === 'preset') {
        if (button.value) {
          draft.delete('accent')
          draft.delete('background')
          if (font.value) {
            font.value = ''
            draft.set('font', '')
          }
        }
        ownBackground()
        showColours()
        showFont()
      }
      refresh()
    })
  }

  for (const group of paint) {
    const name = group.dataset.paint
    const picker = group.querySelector('[type=color]')
    const hex = group.querySelector('[data-hex]')
    const reset = group.querySelector('button[name=remove]')
    function change(value, typing = false) {
      draft.set(name, value)
      if (name === 'background' && value) ownBackground()
      picker.value = value || selected('preset').dataset[name]
      if (!typing) hex.value = picker.value.toUpperCase()
      hex.setAttribute('aria-invalid', 'false')
      reset.disabled = !value
      refresh(210)
    }
    picker.addEventListener('input', () => change(picker.value))
    reset.addEventListener('click', (event) => {
      event.preventDefault()
      change('')
    })
    for (const swatch of group.querySelectorAll('.db-swatches button')) {
      swatch.addEventListener('click', () => change(swatch.value))
    }
    hex.addEventListener('input', () => {
      const code = hex.value.trim().replace(/^#/, '')
      if (/^[a-f0-9]{6}$/i.test(code)) change('#' + code, true)
      else {
        hex.setAttribute('aria-invalid', 'true')
        refresh()
      }
    })
    hex.addEventListener('blur', () => {
      if (hex.getAttribute('aria-invalid') !== 'true') hex.value = picker.value.toUpperCase()
    })
  }

  for (const button of all('[data-ink]')) {
    button.addEventListener('click', () => {
      draft.set('accent', button.dataset.ink)
      draft.set('background', button.dataset.paper)
      ownBackground()
      showColours()
      refresh()
    })
  }
  for (const button of all('[data-font-choice], [data-cycle]')) {
    button.addEventListener('click', () => {
      if (button.dataset.cycle) {
        font.selectedIndex = (font.selectedIndex + Number(button.dataset.cycle) + font.length) % font.length
      } else font.value = button.dataset.fontChoice
      font.dispatchEvent(new Event('input'))
    })
  }
  for (const input of all('[data-look-live]:not([type=color])')) {
    input.addEventListener('input', () => {
      draft.set(input.name, input.value)
      if (input === font) showFont()
      refresh(input === font ? 100 : 350)
    })
  }
  discard.addEventListener('click', () => {
    for (const name of [...draft.keys()]) draft.delete(name)
    for (const button of Object.values(original)) mark(button)
    font.form.reset()
    showFont()
    showColours()
    refresh(0)
  })
  for (const section of [font.form, find('.db-colours')]) {
    section.addEventListener('submit', (event) => {
      event.preventDefault()
      if (!save.disabled) form.requestSubmit()
    })
  }

  form.addEventListener('submit', (event) => {
    if (save.disabled) return event.preventDefault()
    const inputs = []
    for (const [name, value] of draft) {
      const field = document.createElement('input')
      field.type = 'hidden'
      field.name = name
      field.value = value
      inputs.push(field)
    }
    find('[data-changes]').replaceChildren(...inputs)
  })
  // File uploads post independently. Protect pending design edits.
  function allowUpload() {
    return discard.disabled || confirm('Your design has unsaved changes. Discard them and continue?')
  }
  for (const input of all('input[type=file]')) input.addEventListener('change', (event) => {
    if (!allowUpload()) {
      event.stopImmediatePropagation()
      input.value = ''
    }
  }, true)
  for (const removal of all('form[action$="/delete"]')) {
    removal.addEventListener('submit', event => { if (!allowUpload()) event.preventDefault() })
  }

  showColours()
  showFont()
  root.classList.add('db-live')
}
document.querySelector('.pu-look[data-focus]')?.scrollIntoView({block:'start'})
