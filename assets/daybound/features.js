// Shared mobile navigation for the homepage and directory.
function marketingMenu() {
  const find = selector => document.querySelector(selector)
  const menu = find('.menu')
  const header = find('header')
  const setMenu = (open) => {
    menu.setAttribute('aria-expanded', String(open))
    header.classList.toggle('open', open)
  }
  menu.hidden = false
  menu.addEventListener('click', () => {
    setMenu(!header.classList.contains('open'))
    if (header.classList.contains('open')) find('#sections summary').focus({preventScroll: true})
  })
  document.addEventListener('click', (event) => {
    if (!header.contains(event.target)) setMenu(false)
    document.querySelectorAll('.st-menu[open]').forEach(item => { if (!item.contains(event.target)) item.open = false })
  })
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') document.querySelectorAll('.st-menu[open]').forEach(item => {
      const inside = item.contains(document.activeElement)
      item.open = false
      if (inside) item.querySelector('summary').focus()
    })
    if (event.key === 'Escape' && header.classList.contains('open')) {
      setMenu(false)
      menu.focus()
    }
  })
  header.addEventListener('focusout', (event) => {
    if (!header.contains(event.relatedTarget)) setMenu(false)
  })
}

// Links go directly to the directory without JS. With it, preview in place.
function mountTour(tour) {
  const list = tour.querySelector('.ft-tabs')
  const tabs = [...list.querySelectorAll('a')]
  const panels = [...tour.querySelectorAll('.ft-panel')]
  function choose(current) {
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === current))
      tab.tabIndex = i === current ? 0 : -1
      panels[i].hidden = i !== current
    })
  }
  list.setAttribute('role', 'tablist')
  tabs.forEach((tab, index) => {
    tab.setAttribute('role', 'tab')
    tab.setAttribute('aria-controls', panels[index].id)
    const panel = panels[index]
    panel.setAttribute('role', 'tabpanel')
    panel.setAttribute('aria-labelledby', tab.id)
    tab.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      choose(index)
    })
    tab.addEventListener('keydown', event => {
      const next = {
        ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length,
        Home: 0, End: tabs.length - 1, ' ': index,
      }[event.key]
      if (next === undefined) return
      event.preventDefault()
      choose(next)
      tabs[next].focus()
    })
  })
  choose(0)

  function onClick(selector, callback) {
    const button = tour.querySelector(selector)
    button.hidden = false
    button.addEventListener('click', () => callback(button))
  }
  function cycle(selector) {
    const items = [...tour.querySelectorAll(selector)]
    const next = (items.findIndex(el => !el.hidden) + 1) % items.length
    items.forEach((el, i) => { el.hidden = i !== next })
  }
  onClick('[data-next]', () => cycle('.ft-answer'))
  onClick('[data-next-host]', () => cycle('.ft-host b'))
  onClick('[data-break]', button => {
    const enabled = button.getAttribute('aria-checked') !== 'true'
    button.setAttribute('aria-checked', String(enabled))
    tour.querySelector('.ft-break').hidden = !enabled
    tour.querySelector('.ft-hours time').textContent = enabled ? '9:45' : '9:30'
  })
  mountPoll(tour)
}

/** The sample poll, in the homepage tour and on the When2meet and Doodle pages. */
function mountPoll(root) {
  root.querySelectorAll('[data-votes]').forEach(button => {
    button.addEventListener('click', () => {
      const selected = button.getAttribute('aria-pressed') !== 'true'
      button.setAttribute('aria-pressed', String(selected))
      const votes = Number(button.dataset.votes) + Number(selected)
      button.querySelector('b').textContent = votes + (votes === 1 ? ' vote' : ' votes')
    })
  })
}

function mountDirectory(directory) {
  const search = directory.querySelector('.ft-search')
  const input = search.querySelector('input')
  const clear = search.querySelector('button')
  const jump = directory.querySelector('select')
  const list = directory.querySelector('#ft-list')
  const status = list.querySelector('.ft-results')
  const reset = list.querySelector('.ft-reset')
  const chapters = [...list.querySelectorAll('section')].map(section => ({
    section,
    link: directory.querySelector('.ft-nav a[href="#' + section.id + '"]'),
    option: jump.querySelector('[value="' + section.id + '"]'),
    rows: [...section.querySelectorAll('article')].map(row => ({
      row,
      terms: (section.querySelector('h2').textContent + ' ' + row.textContent + ' ' + row.dataset.feature)
        .toLowerCase().replaceAll('-', ' '),
    })),
  }))
  search.hidden = false
  jump.parentElement.hidden = false

  let current
  function activeChapter() {
    const threshold = window.innerHeight * .3
    const visible = chapters.filter(c => !c.section.hidden)
    const active = visible.filter(c => c.section.getBoundingClientRect().top <= threshold).pop() || visible[0]
    if (active === current) return
    current?.link.removeAttribute('aria-current')
    active?.link.setAttribute('aria-current', 'location')
    current = active
  }

  function filter() {
    const query = input.value.trim().toLowerCase().replaceAll('-', ' ')
    const words = query.split(/\s+/)
    let matches = 0
    chapters.forEach(({section, link, option, rows}) => {
      let count = 0
      rows.forEach(({row, terms}) => {
        row.hidden = !words.every(word => word === 'ai' ? /\bai\b/.test(terms) : terms.includes(word))
        if (!row.hidden) count++
      })
      matches += count
      section.hidden = link.hidden = option.disabled = !count
      link.querySelector('span').textContent = count
    })
    clear.hidden = input.value.length === 0
    reset.hidden = matches > 0
    jump.disabled = matches === 0
    status.textContent = !query ? '' : matches ? matches + (matches === 1 ? ' feature found' : ' features found') : 'No matching features'
    activeChapter()
  }
  function filterFromStart() {
    filter()
    if (list.getBoundingClientRect().top < 0) list.scrollIntoView({ behavior: 'instant' })
  }
  function startOver() {
    input.value = ''
    filterFromStart()
    input.focus({ preventScroll: true })
  }
  function revealAnchor() {
    const target = document.getElementById(location.hash.slice(1))
    if (target?.closest('[hidden]')) {
      input.value = ''
      filter()
      target.scrollIntoView()
    }
  }
  input.addEventListener('input', filterFromStart)
  clear.addEventListener('click', startOver)
  reset.addEventListener('click', startOver)
  jump.addEventListener('change', () => {
    if (jump.value) location.hash = jump.value
    jump.value = ''
  })
  directory.querySelectorAll('.ft-collection a').forEach(link => link.addEventListener('click', () => {
    input.value = ''
    filter()
  }))
  window.addEventListener('hashchange', revealAnchor)
  window.addEventListener('scroll', activeChapter, { passive: true })
  window.addEventListener('resize', activeChapter)
  window.addEventListener('pageshow', () => {
    filter()
    revealAnchor()
  })
  filter()
}

marketingMenu()
document.querySelectorAll('.ft-tour').forEach(mountTour)
document.querySelectorAll('.st-poll').forEach(mountPoll)
document.querySelectorAll('.ft-directory').forEach(mountDirectory)
