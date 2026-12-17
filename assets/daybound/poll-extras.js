// Progressive enhancement. Only the original textarea has a name, so row
// changes (including removals) post through the same parser as the plain form.
document.querySelectorAll('.pl-extra[data-limit]').forEach(section => {
  const source = section.querySelector('textarea')
  const guests = source.name === 'invitees'
  const limit = Number(section.dataset.limit)
  const rows = section.querySelector('.pl-rows')
  const template = section.querySelector('template')
  const add = section.querySelector('.pl-add')
  const status = section.querySelector('[role=status]')
  const lines = text => text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)

  function fill(row, line) {
    if (!guests) {
      row.querySelector('[data-place]').value = line
      return
    }
    // Like parseInvitees, recognise a bare address or a name with an address.
    const address = line.match(/[^\s<>,;*]+@[^\s<>,;]+/)?.[0]
    row.querySelector('[type=checkbox]').checked = line.startsWith('*')
    row.querySelector('[data-email]').value = address || line.replace(/^\*\s*/, '')
    row.querySelector('[data-name]').value = address
      ? line.replace(/^\*/, '').replace(address, '').replace(/[<>,;]/g, ' ').trim() : ''
  }

  function insert(line, before = null) {
    const row = template.content.firstElementChild.cloneNode(true)
    fill(row, line)
    rows.insertBefore(row, before)
    return row
  }

  function sync() {
    const values = []
    const seen = new Set()
    status.textContent = ''
    Array.from(rows.children).forEach((row, i) => {
      const field = row.querySelector(guests ? '[data-email]' : '[data-place]')
      const value = field.value.trim()
      const key = guests ? value.toLowerCase() : value
      row.setAttribute('aria-label', (guests ? 'Guest ' : 'Place ') + (i + 1))
      const nameInput = row.querySelector('[data-name]')
      const name = nameInput?.value.trim() || ''
      if (nameInput) nameInput.setCustomValidity(name.length > nameInput.maxLength ? 'Use at most 100 characters.' : '')
      const must = row.querySelector('[type=checkbox]')?.checked
      field.required = Boolean(name || must)
      let error = ''
      if (value) {
        if (seen.has(key)) error = guests ? 'This email is already listed.' : 'This place is already listed.'
        else if (value.length > field.maxLength) error = 'Use at most ' + field.maxLength + ' characters.'
        else if (guests && !/^[^\s@*]+@[^\s@.]+(\.[^\s@.]+)+$/.test(value)) error = 'Enter a complete email address.'
        seen.add(key)
      }
      field.setCustomValidity(error)
      // Address first so a name containing @ cannot change the recipient.
      if (name || must || value) values.push(guests ? (must ? '* ' : '') + value + (name ? ', ' + name : '') : value)
    })
    source.value = values.join('\n')
    if (guests && values.join('\r\n').length > source.maxLength) {
      rows.lastElementChild.querySelector('[data-email]').setCustomValidity('Shorten the guest list before continuing.')
    }
    section.querySelector('.pl-extra-count').textContent = values.length || ''
    add.hidden = rows.childElementCount >= limit
  }

  rows.addEventListener('input', sync)
  rows.addEventListener('invalid', () => { section.open = true }, true)
  add.addEventListener('click', () => {
    const row = insert('')
    sync()
    row.querySelector('input').focus()
  })
  rows.addEventListener('click', event => {
    const button = event.target.closest('.pl-remove')
    if (!button) return
    const row = button.closest('.pl-entry')
    const next = row.nextElementSibling || row.previousElementSibling
    row.remove()
    sync()
    const target = next?.querySelector('input') || add
    target.focus()
  })

  // Paste a list into an empty row without discarding existing entries.
  rows.addEventListener('paste', event => {
    const row = event.target.closest('.pl-entry')
    if (!row || row.querySelector('input:checked')) return
    if (Array.from(row.querySelectorAll('input:not([type=checkbox])')).some(input => input.value)) return
    const text = event.clipboardData?.getData('text/plain') || ''
    const items = lines(guests ? text.replace(/(@[^\s,;]+)[,;]\s*/g, '$1\n') : text)
    if (items.length < 2 && !(guests && text.includes('@'))) return
    event.preventDefault()
    if (rows.childElementCount - 1 + items.length > limit) {
      status.textContent = 'This list has room for ' + (limit - rows.childElementCount + 1) + ' more.'
      return
    }
    items.forEach(item => insert(item, row))
    const last = row.previousElementSibling
    row.remove()
    sync()
    last.querySelector(guests ? '[data-email]' : 'input').focus()
  })

  const draft = lines(source.value)
  if (draft.length > limit) return
  for (const line of draft.length ? draft : (guests ? [''] : ['', ''])) insert(line)
  section.querySelector('[data-plain]').hidden = true
  sync()
})
