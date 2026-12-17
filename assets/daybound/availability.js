// Bring only the selected booking page's calendar into the profile. Its normal
// links remain the fallback for no script, a failed request or opening a new tab.
;(() => {
  const panel = document.querySelector('.db-availability')
  if (!panel) return
  const dates = panel.querySelector('.db-dates')
  const status = panel.querySelector('.db-status')
  const links = [...document.querySelectorAll('.db-meetings a.pu-home-item')].filter(link => link.origin === location.origin)
  if (!links.length || !window.fetch || !window.AbortController) return
  let selected, pending, zone, failed
  const path = link => new URL(link.href)
  const isSmall = () => matchMedia('(max-width: 860px)').matches
  const embedded = document.body.hasAttribute('data-embedded') && window.parent !== window

  // Rebuild from a current meeting link, never a URL supplied by history.
  // The link already carries this embed's options and any guest prefill.
  function restore(state) {
    const saved = state?.dayboundCalendar
    const match = links.find(link => link.pathname === saved?.path)
    const meeting = match || links[0]
    const url = path(meeting)
    if (match) {
      for (const key of ['date', 'month', 'tz']) {
        if (typeof saved[key] === 'string') url.searchParams.set(key, saved[key])
      }
    }
    zone = url.searchParams.get('tz')
    load(url, meeting)
  }

  function remember(meeting, picker, trigger) {
    try {
      const form = new FormData(picker)
      const dayboundCalendar = { path: meeting.pathname, month: form.get('month'), date: form.get('date'), tz: zone }
      const state = { ...history.state, dayboundCalendar }
      if (trigger && !embedded) history.pushState(state, '')
      else history.replaceState(state, '')
    } catch { /* History may be unavailable in a restricted frame. */ }
  }

  async function load(url, meeting, trigger) {
    if (url.origin !== location.origin || url.pathname !== meeting.pathname) return
    if (!url.searchParams.has('month') && !url.searchParams.has('date')) url.searchParams.set('first', '1')
    pending?.abort()
    const request = pending = new AbortController()
    panel.hidden = false
    selected = meeting
    for (const link of links) {
      if (link === meeting) link.setAttribute('aria-current', 'true')
      else link.removeAttribute('aria-current')
    }
    dates.inert = true
    dates.setAttribute('aria-busy', 'true')
    status.textContent = 'Finding available times…'
    try {
      const response = await fetch(url, { signal: request.signal, credentials: 'omit', redirect: 'error' })
      if (!response.ok) throw new Error()
      const doc = new DOMParser().parseFromString(await response.text(), 'text/html')
      const grid = doc.querySelector('[data-booking] .pu-wrap > .pu-grid')
      const picker = doc.querySelector('.pu-tz-form')
      if (!grid || !picker) throw new Error()
      if (request !== pending) return
      // The form's normal action still works if the script becomes unavailable.
      const input = picker.querySelector('select')
      // The server streams the timezone form before it knows the first
      // available day. Carry the actual selection into history and zone edits.
      const active = grid.querySelector('a.pu-day[aria-selected=true]')
      const date = picker.querySelector('input[name=date]')
      if (date && active) date.value = path(active).searchParams.get('date')
      input.removeAttribute('onchange')
      zone = input.value
      input.addEventListener('change', () => {
        zone = input.value
        const to = path(meeting)
        to.search = new URLSearchParams(new FormData(picker))
        load(to, meeting, 'zone')
      })
      const title = document.createElement('h2')
      title.textContent = meeting.querySelector('.pu-home-item-title').textContent
      const head = document.createElement('div')
      head.className = 'db-date-title'
      head.append(title, picker)
      const hosts = doc.querySelector('.pu-hosts')
      dates.replaceChildren(head, ...(hosts ? [hosts] : []), grid)
      failed = null
      status.textContent = ''
      dates.inert = false
      dates.removeAttribute('aria-busy')
      remember(meeting, picker, trigger)
      // The fetched page's own embed script never runs in this document.
      if (embedded) window.parent.postMessage({ t: 'daybound:step:1', s: 'calendar' }, '*')
      if (trigger) {
        const target = trigger === 'zone' ? input
          : trigger === 'day' ? grid.lastElementChild : grid.firstElementChild
        if (target !== input) target.tabIndex = -1
        target.focus({ preventScroll: true })
        const anchor = trigger === 'meeting' ? head : target
        const { top } = anchor.getBoundingClientRect()
        if ((isSmall() && trigger !== 'zone') || top < 0 || top >= window.innerHeight) {
          anchor.scrollIntoView({ block: 'start' })
        }
      }
    } catch (error) {
      if (request !== pending) return
      // Never leave stale times usable after a switch.
      failed = meeting
      dates.replaceChildren()
      dates.inert = false
      dates.removeAttribute('aria-busy')
      const fallback = document.createElement('a')
      fallback.href = url.href
      fallback.textContent = 'Open the booking page'
      status.replaceChildren('Couldn’t load times here. ', fallback)
    }
  }

  document.querySelector('.pu-wrap').addEventListener('click', event => {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
    const link = event.target.closest('a')
    if (!link || link === failed || link.origin !== location.origin) return
    const url = path(link)
    if (links.includes(link)) {
      event.preventDefault()
      if (zone) url.searchParams.set('tz', zone)
      load(url, link, 'meeting')
    } else if (dates.contains(link) && link.pathname === selected.pathname && link.closest('.pu-grid')) {
      event.preventDefault()
      load(url, selected, url.searchParams.has('date') ? 'day' : 'month')
    }
  })
  window.addEventListener('popstate', event => restore(event.state))
  restore(history.state)
})()
