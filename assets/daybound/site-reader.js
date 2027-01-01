// Progressive enhancement: the original article and all its examples work
// without the chapter menu or scroll-linked presentation.
(() => {
  const rail = document.querySelector('.st-rail')
  if (!rail) return
  const menu = rail.querySelector('details')
  const label = menu.querySelector('summary span')
  const list = menu.querySelector('div')
  const chapters = [...document.querySelectorAll('.st-body .st-section, .st-words, #features, .so-explore, .st-more .st-section')]
    .filter(el => el.querySelector('h2'))
    .map((el, i) => {
      el.id ||= 'part-' + (i + 1)
      const link = document.createElement('a')
      link.href = '#' + el.id
      link.textContent = el.id === 'solutions' ? 'Solutions' : el.querySelector('h2').textContent.trim()
      list.append(link)
      return { el, link }
    })
  if (!chapters.length) return
  rail.hidden = false
  document.addEventListener('click', event => {
    if (!menu.contains(event.target) || event.target.closest('a')) menu.open = false
  })
  document.addEventListener('focusin', event => {
    if (!menu.contains(event.target)) menu.open = false
  })
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      menu.open = false
      menu.querySelector('summary').focus()
    }
  })

  const wide = matchMedia('(min-width: 901px) and (min-height: 640px) and (prefers-reduced-motion: no-preference)')
  const tours = [...document.querySelectorAll('.st-tour')].map(tour => {
    const stops = [...tour.querySelectorAll('.st-stop')]
    const copy = stops.map(s => s.querySelector('.st-words'))
    let current
    function activate(index) {
      if (current === index) return
      stops.forEach((s, i) => s.classList.toggle('is-current', i === index))
      current = index
    }
    function layout() {
      tour.style.setProperty('--stops', stops.length)
      tour.classList.toggle('is-pinned', wide.matches)
      copy.forEach(el => wide.matches ? el.tabIndex = 0 : el.removeAttribute('tabindex'))
    }
    // A keyboard reader can reach every scene in order, even while pinned.
    tour.addEventListener('focusin', event => {
      if (!wide.matches || !event.target.matches(':focus-visible')) return
      const index = stops.indexOf(event.target.closest('.st-stop'))
      if (index < 0 || current === index) return
      activate(index)
      copy[index].scrollIntoView({ block: 'center', behavior: 'instant' })
    })
    layout()
    wide.addEventListener('change', () => { layout(); schedule() })
    return middle => {
      if (!wide.matches) return
      const index = copy.findLastIndex(el => el.getBoundingClientRect().top <= middle)
      activate(Math.max(index, 0))
    }
  })

  let pending = false
  let current
  function update() {
    pending = false
    const middle = (innerHeight + rail.offsetHeight) / 2
    const active = chapters.findLast(({ el }) => el.getBoundingClientRect().top < middle)
    const range = document.documentElement.scrollHeight - innerHeight
    const progress = Math.max(0, Math.min(1, scrollY / Math.max(1, range)))
    tours.forEach(change => change(middle))
    if (current !== active) {
      current?.link.removeAttribute('aria-current')
      active?.link.setAttribute('aria-current', 'location')
      label.textContent = active?.link.textContent ?? 'On this page'
      current = active
    }
    rail.style.setProperty('--read', progress)
  }
  function schedule() {
    if (!pending) requestAnimationFrame(update)
    pending = true
  }
  window.addEventListener('scroll', schedule, { passive: true })
  window.addEventListener('resize', schedule)
  new ResizeObserver(schedule).observe(document.body)
  update()
})()
