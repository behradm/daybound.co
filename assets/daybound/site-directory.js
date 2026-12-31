// With no JS all chapters remain visible. In the compact view a category,
// search, or incoming link determines which material is in view.
(() => {
  const directory = document.querySelector('.ft-directory #features')
  const search = directory.querySelector('.ft-search')
  const input = search.querySelector('input')
  const clear = search.querySelector('button')
  const jump = directory.querySelector('select')
  const list = directory.querySelector('#ft-list')
  const status = list.querySelector('.ft-results')
  const reset = list.querySelector('.ft-reset')
  const expand = directory.querySelector('.ft-expand')
  const normalise = text => text.trim().toLowerCase().replaceAll('-', ' ')
  const chapters = [...list.querySelectorAll('.ft-chapter')].map(section => ({
    section,
    link: directory.querySelector('.ft-nav a[href="#' + section.id + '"]'),
    option: jump.querySelector('[value="' + section.id + '"]'),
    next: section.querySelector('.ft-later'),
    rows: [...section.querySelectorAll('article')].map(row => ({
      row, details: row.querySelector('details'),
      terms: normalise(section.querySelector('h2').textContent + ' ' + row.textContent + ' ' + row.dataset.feature),
    })),
  }))
  const all = chapters.flatMap(c => c.rows)
  let current = chapters[0]
  let expanded = false
  let beforeSearch

  function display() {
    const query = normalise(input.value)
    const words = query.split(/\s+/)
    if (query) beforeSearch ??= new Set(all.filter(r => r.details.open))
    let matches = 0
    chapters.forEach(({section, link, option, rows, next}) => {
      let count = 0
      for (const item of rows) {
        const { row, terms, details } = item
        row.hidden = !words.every(word => word === 'ai' ? /\bai\b/.test(terms) : terms.includes(word))
        if (row.hidden) continue
        count++
        if (query) details.open = true
        else if (beforeSearch) details.open = beforeSearch.has(item)
      }
      matches += count
      const selected = !query && !expanded && current.section === section
      section.hidden = !count || (!query && !expanded && !selected)
      if (next) next.hidden = !selected
      link.hidden = option.disabled = !count
      link.querySelector('span').textContent = count
      if (selected) link.setAttribute('aria-current', 'location')
      else link.removeAttribute('aria-current')
    })
    if (!query) beforeSearch = undefined
    clear.hidden = input.value.length === 0
    expand.hidden = !!query
    expand.textContent = expanded ? 'Collapse all' : 'Expand all'
    expand.setAttribute('aria-expanded', String(expanded))
    reset.hidden = matches > 0
    jump.disabled = matches === 0
    jump.value = ''
    status.textContent = !query ? '' : matches ? matches + (matches === 1 ? ' feature found' : ' features found') : 'No matching features'
  }

  function searchFromStart() {
    const scrolled = list.getBoundingClientRect().top < search.getBoundingClientRect().top
    display()
    if (scrolled) list.scrollIntoView({ behavior: 'instant' })
  }
  function startOver() {
    input.value = ''
    searchFromStart()
    input.focus({ preventScroll: true })
  }
  function reveal(hash) {
    const target = document.getElementById(hash.slice(1))
    const chapter = chapters.find(c => c.section.contains(target))
    if (!chapter) return
    const article = target.closest('article')
    const wasHidden = target.closest('[hidden]')
    if (wasHidden || !article) {
      current = chapter
      expanded = false
      input.value = ''
      display()
    }
    if (article) article.querySelector('details').open = true
    if (wasHidden) target.scrollIntoView()
  }

  search.hidden = false
  jump.parentElement.hidden = false
  input.addEventListener('input', searchFromStart)
  clear.addEventListener('click', startOver)
  reset.addEventListener('click', startOver)
  expand.addEventListener('click', () => {
    expanded = !expanded
    all.forEach(({ details }) => { details.open = expanded })
    display()
  })
  jump.addEventListener('change', () => {
    const hash = '#' + jump.value
    reveal(hash)
    location.hash = hash
  })
  directory.addEventListener('click', event => {
    const link = event.target.closest('a[href^="#"]')
    if (link && !event.metaKey && !event.ctrlKey && !event.shiftKey) reveal(link.hash)
  })
  window.addEventListener('hashchange', () => reveal(location.hash))
  window.addEventListener('pageshow', () => { display(); reveal(location.hash) })
  display()
  reveal(location.hash)
})()
