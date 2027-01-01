// Public calendar only. Leave all forms and time links (which can place a
// hold) to the browser. The server is still the only source of availability.
const card = document.querySelector('.pu-wrap')
const motion = matchMedia('(prefers-reduced-motion: no-preference)')
const metadata = 'link[rel=canonical], meta[name=description], meta[property^="og:"], meta[name^="twitter:"]'
const live = document.createElement('div')
live.className = 'pu-sr'
live.setAttribute('role', 'status')
card.after(live)
let current
let rendered = location.pathname + location.search

function stop() {
  current?.abort()
  card.removeAttribute('aria-busy')
  card.querySelector('[data-waiting]')?.removeAttribute('data-waiting')
}

// Keep the background video, cover, photo and timezone in place on a date
// change. The server's hidden date fields must follow the new selection.
function calendar(next, link) {
  const grid = card.querySelector('.pu-grid')
  const incoming = next.querySelector('.pu-grid')
  const month = grid.querySelector('h2').textContent !== incoming.querySelector('h2').textContent
  const picker = card.querySelector('.pu-tz-form')
  picker.querySelectorAll('input[type=hidden]').forEach(input => input.remove())
  picker.prepend(...next.querySelectorAll('.pu-tz-form input[type=hidden]'))
  if (!month) incoming.dataset.day = ''
  else incoming.dataset.direction = link?.getAttribute('aria-label') === 'Previous month' ? 'back' : 'forward'
  grid.replaceWith(incoming)
  const times = incoming.lastElementChild
  live.textContent = month ? incoming.querySelector('h2').textContent : times.textContent.trim().split('\n')[0]
  if (!link) return
  if (link.matches('.pu-day')) {
    const title = times.querySelector('h2') || times
    title.tabIndex = -1
    title.focus({ preventScroll: true })
    if (times.getBoundingClientRect().top > innerHeight - 140) {
      times.scrollIntoView({ behavior: motion.matches ? 'smooth' : 'instant', block: 'start' })
    }
  } else {
    incoming.querySelector(`a[aria-label="${link.getAttribute('aria-label')}"]`)?.focus({ preventScroll: true })
  }
}

async function visit(url, link) {
  stop()
  current = new AbortController()
  const { signal } = current
  card.setAttribute('aria-busy', 'true')
  link?.setAttribute('data-waiting', '')
  try {
    const response = await fetch(url, { signal, mode: 'same-origin', redirect: 'error' })
    if (!response.ok || !response.headers.get('content-type')?.startsWith('text/html')) throw Error()
    const page = new DOMParser().parseFromString(await response.text(), 'text/html')
    const next = page.querySelector('body[data-booking] > .pu-wrap')
    if (!next?.querySelector('.db-meetings, .pu-grid')) throw Error()
    // A long overview has its own accessible search. Reattach its controls
    // after returning from a meeting, even on a direct meeting link.
    const overview = next.querySelector('.db-meetings')
    const filters = overview?.querySelector('.db-filter') && await import('./meeting-filter.js')
    if (signal.aborted) return
    const previous = card.getBoundingClientRect().top
    if (link && url !== location.href) history.pushState(null, '', url)
    rendered = location.pathname + location.search
    const same = card.querySelector('.pu-grid') && next.querySelector('.pu-grid') &&
      card.querySelector('.pu-tz-form')?.getAttribute('action') === next.querySelector('.pu-tz-form')?.getAttribute('action')
    if (same) {
      calendar(next, link)
    } else {
      // Follow the original links within one host's public page. Preserve
      // the host's painted backdrop and update the page title and share URL.
      document.title = page.title
      document.head.querySelectorAll(metadata).forEach(node => node.remove())
      document.head.append(...page.head.querySelectorAll(metadata))
      next.querySelectorAll('script').forEach(node => node.remove())
      card.replaceChildren(...next.childNodes)
      if (filters) filters.meetingFilter(overview, [...overview.querySelectorAll('li')])
      const heading = card.querySelector('.db-options-head :is(h1,h2), .pu-event-header > h1')
      if (heading) {
        heading.tabIndex = -1
        heading.focus({ preventScroll: true })
      }
      if (link && scrollY) scrollTo({ top: 0, behavior: motion.matches ? 'smooth' : 'instant' })
    }
    // The card centres itself. Ease out a change in height without scaling
    // text or re-rasterising the host's cover to fit a screenshot.
    const shift = previous - card.getBoundingClientRect().top
    if (motion.matches && card.animate && shift && Math.abs(shift) < 180) {
      card.animate([{ translate: '0 ' + shift + 'px' }, { translate: '0 0' }],
        { duration: 310, easing: 'cubic-bezier(.2,.75,.25,1)' })
    }
  } catch {
    // No enhanced navigation on error pages, redirects or failed requests.
    if (!signal.aborted) location.assign(url)
  } finally {
    if (!signal.aborted) stop()
  }
}

card.addEventListener('click', event => {
  const link = event.target.closest('a[href]')
  if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  if (link.target || link.origin !== location.origin) return
  if (card.hasAttribute('aria-busy') && link.matches('.pu-slot')) return event.preventDefault()
  if (!link.matches('.pu-home-item, .db-all-meetings, .pu-grid a.pu-day, .pu-grid a.pu-btn')) {
    stop()
    return
  }
  event.preventDefault()
  visit(link.href, link)
})
window.addEventListener('pagehide', stop)
window.addEventListener('popstate', () => {
  stop()
  if (location.pathname + location.search !== rendered) visit(location.href)
})
