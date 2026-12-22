/** The contract list: choosing a PDF starts the upload. */
for (const input of document.querySelectorAll('[data-submit]')) {
  input.addEventListener('change', () => {
    if (!input.files.length) return
    input.closest('label').classList.add('is-busy')
    input.form.requestSubmit()
  })
}

const tools = document.querySelector('[data-filters]')
if (tools) {
  const search = tools.querySelector('input')
  const filter = tools.querySelector('select')
  const rows = [...document.querySelectorAll('[data-filter]')]
  const none = document.querySelector('[data-no-results]')
  const update = () => {
    const term = search.value.toLowerCase().trim()
    const active = filter.value.split(' ')
    let matches = 0
    for (const row of rows) {
      row.hidden = (filter.value && !active.includes(row.dataset.filter)) ||
        !row.querySelector('a').textContent.toLowerCase().includes(term)
      if (!row.hidden) matches++
    }
    none.hidden = matches > 0
  }
  tools.hidden = false
  tools.addEventListener('input', update)
  tools.addEventListener('change', update)
  none.querySelector('button').addEventListener('click', () => {
    search.value = filter.value = ''
    update()
    search.focus()
  })
  update()
}
