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
  const closeOthers = (target) => {
    header.querySelectorAll('.st-menu[open]').forEach(item => {
      if (!item.contains(target)) item.open = false
    })
    if (!header.contains(target)) setMenu(false)
  }
  document.addEventListener('click', event => {
    closeOthers(event.target)
    if (event.target.closest('#sections a')) {
      for (const item of header.querySelectorAll('.st-menu[open]')) item.open = false
      setMenu(false)
    }
  })
  for (const link of header.querySelectorAll('#sections a')) {
    if (link.pathname === location.pathname && !link.hash) link.setAttribute('aria-current', 'page')
  }
  header.addEventListener('focusout', event => {
    // In the mobile list, collapsing a row on pointer-down would move the
    // next link out from under the pointer. Wait for its click instead.
    const next = event.relatedTarget
    if (next && (!header.classList.contains('open') || !header.contains(next))) closeOthers(next)
  })
  document.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' && event.target.matches('.st-menu summary')) {
      event.preventDefault()
      const disclosure = event.target.closest('details')
      disclosure.open = true
      disclosure.querySelector('a').focus()
    }
    if (event.key !== 'Escape') return
    const disclosure = header.querySelector('.st-menu[open]')
    if (disclosure) {
      const inside = disclosure.contains(document.activeElement)
      disclosure.open = false
      if (inside) disclosure.querySelector('summary').focus()
    } else if (header.classList.contains('open')) {
      setMenu(false)
      menu.focus()
    }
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
  mountExamples(tour)
}

function mountExamples(tour) {
  function onClick(selector, callback) {
    const button = tour.querySelector(selector)
    if (!button) return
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

function footerClock() {
  const button = document.querySelector('.st-dial')
  if (!button) return
  const [hour, minute] = button.querySelectorAll('path')
  const display = document.querySelector('.st-now')
  function tick() {
    const now = new Date()
    const minutes = now.getMinutes()
    minute.setAttribute('transform', 'rotate(' + minutes * 6 + ' 50 50)')
    hour.setAttribute('transform', 'rotate(' + (now.getHours() * 30 + minutes / 2) + ' 50 50)')
    if (display) display.textContent = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  }
  tick()
  button.hidden = false
  setInterval(tick, 15000)
  let print = 0
  button.addEventListener('click', () => {
    print = (print + 1) % 5
    button.dataset.print = String(print)
  })
}

marketingMenu()
footerClock()
document.querySelectorAll('.ft-tour').forEach(mountTour)
document.querySelectorAll('.st-poll').forEach(mountPoll)
document.querySelectorAll('.st-read-booking .st-tour').forEach(mountExamples)
