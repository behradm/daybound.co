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
      const links = row.querySelector('.ct-linked')
      const more = links?.querySelector('details')
      const matchesText = node => node.textContent.toLowerCase().includes(term)
      const matchesEvent = links && [...links.querySelectorAll('a')].some(matchesText)
      row.hidden = (filter.value && !row.dataset.filter.split(' ').some(group => active.includes(group))) ||
        !(matchesText(row.querySelector('a')) || matchesEvent)
      if (!row.hidden) {
        matches++
        if (more && term && [...more.querySelectorAll('a')].some(matchesText)) more.open = true
      }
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
