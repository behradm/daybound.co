/* This sample uses only the visitor's local date and time zone. No API calls,
   holds, contact details or bookings. A configured real event uses /embed.js. */
(() => {
  const find = (selector) => document.querySelector(selector)
  const poster = find('.poster')
  const showcase = find('.showcase')
  const cinema = find('.cinema')
  const expand = find('.expand')
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const videos = [...poster.querySelectorAll('video')]
  const toggle = find('.motion')
  let animate = !motion.matches && !navigator.connection?.saveData
  let inView = false
  let current = videos[0]

  // Only request the active clip once it's visible. Its poster stays visible
  // if autoplay is blocked or the visitor prefers less motion or data.
  function updateControl() {
    toggle.hidden = !current || !!current.error
    const playing = current && !current.paused
    toggle.classList.toggle('running', !!playing)
    toggle.setAttribute('aria-label', playing ? 'Pause background' : 'Play background')
  }

  function playback() {
    current = videos.find(video => video.dataset.scene === poster.dataset.look)
    for (const video of videos) {
      if (video !== current || !inView || !animate || document.hidden || video.error) {
        video.pause()
        continue
      }
      if (!video.src) video.src = video.dataset.src
      video.play().catch(updateControl)
    }
    updateControl()
  }

  for (const video of videos) {
    video.addEventListener('playing', () => {
      video.classList.add('ready')
      updateControl()
    })
    video.addEventListener('pause', updateControl)
    video.addEventListener('error', () => {
      video.classList.remove('ready')
      updateControl()
    })
  }
  toggle.addEventListener('click', () => {
    animate = current.paused
    playback()
  })
  motion.addEventListener('change', () => {
    animate = !motion.matches && !navigator.connection?.saveData
    playback()
  })
  document.addEventListener('visibilitychange', playback)
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting
    playback()
  }).observe(poster)

  const swatches = document.querySelectorAll('.swatch')
  const paper = find('.paper')
  for (const swatch of swatches) {
    swatch.addEventListener('click', () => {
      const scene = swatch.dataset.print
      if (poster.dataset.look === scene) return
      poster.dataset.look = scene
      find('.example').dataset.look = scene
      find('.welcome-art').style.backgroundImage = 'url("' + swatch.querySelector('img').src + '")'
      for (const layer of paper.children) layer.classList.toggle('active', layer.dataset.scene === scene)
      find('.identity').style.backgroundImage = find('.welcome-art').style.backgroundImage
      for (const item of swatches) item.setAttribute('aria-pressed', String(item.dataset.print === scene))
      playback()
    })
  }
  find('.swatches').hidden = false

  // Keep the actual preview in the dialog, including the selected time.
  if (cinema.showModal) {
    expand.hidden = false
    expand.addEventListener('click', () => {
      if (cinema.open) return cinema.close()
      showcase.style.height = showcase.offsetHeight + 'px'
      expand.setAttribute('aria-label', 'Exit full screen')
      cinema.append(poster)
      cinema.showModal()
      playback()
    })
    cinema.addEventListener('close', () => {
      showcase.prepend(poster)
      showcase.style.height = ''
      expand.setAttribute('aria-label', 'Full screen preview')
      poster.querySelector('.exit:not([hidden]), .expand:not([hidden])').focus({ preventScroll: true })
      playback()
    })
  }

  poster.addEventListener('pointermove', (event) => {
    if (motion.matches || event.pointerType !== 'mouse') return
    const box = poster.getBoundingClientRect()
    const x = (event.clientX - box.left) / box.width - 0.5
    const y = (event.clientY - box.top) / box.height - 0.5
    paper.style.transform = 'translate(' + x * 5 + '%, ' + y * 5 + '%)'
  })
  poster.addEventListener('pointerleave', () => { paper.style.transform = '' })

  function setupCalendar(card) {
    const get = selector => card.querySelector(selector)
    const days = get('.days')
    const slots = get('.slots')
    const reserve = get('[data-demo="reserve"]')
    const [previous, next] = get('.pagers').children
    const start = new Date()
    // Start on a nearby weekday. Local noon avoids shifting a date across DST.
    start.setHours(12, 0, 0, 0)
    start.setDate(start.getDate() + 1)
    while (start.getDay() === 0 || start.getDay() === 6) start.setDate(start.getDate() + 1)
    const times = [
      ['9:00 am', '11:30 am', '2:00 pm'],
      ['10:00 am', '1:30 pm', '4:00 pm'],
      ['9:30 am', '12:00 pm', '3:30 pm'],
      ['10:30 am', '2:00 pm', '4:30 pm'],
      ['9:00 am', '1:00 pm', '3:00 pm'],
    ]
    const format = (date, options) => date.toLocaleDateString('en-GB', options)
    let week = 0
    let selected = 1

    function dateAt(index) {
      const date = new Date(start)
      const crossesWeekend = date.getDay() + index > 5
      date.setDate(start.getDate() + week * 7 + index + (crossesWeekend ? 2 : 0))
      return date
    }

    function chooseTime(time, button) {
      const day = format(dateAt(selected), {weekday:'short', day:'numeric', month:'short'})
      if (reserve) {
        for (const slot of slots.children) slot.setAttribute('aria-pressed', String(slot === button))
        reserve.querySelector('span').textContent = time
        reserve.dataset.booking = day + ' · ' + time
        return
      }
      get('.review strong').textContent = day + ' · ' + time
      get('.schedule').hidden = true
      get('.review').hidden = false
      const back = get('.back')
      get('.follow-call').focus({preventScroll: true})
      back.onclick = () => {
        get('.review').hidden = true
        get('.schedule').hidden = false
        button.focus({preventScroll: true})
      }
    }

    function select(index) {
      selected = index
      const offset = zoneFormat.formatToParts(dateAt(index)).find(part => part.type === 'timeZoneName')?.value
      get('.zone span').textContent = zoneName + (offset ? ' (' + offset + ')' : '')
      Array.from(days.children).forEach((button, i) => {
        button.setAttribute('aria-pressed', String(i === selected))
      })
      slots.replaceChildren(...times[(selected + week) % times.length].map(time => {
        const button = document.createElement('button')
        button.type = 'button'
        button.textContent = time
        button.addEventListener('click', () => chooseTime(time, button))
        return button
      }))
      if (reserve) chooseTime(slots.firstChild.textContent, slots.firstChild)
    }

    function renderWeek() {
      previous.disabled = week === 0
      next.disabled = week === 8
      const first = dateAt(0)
      const last = dateAt(4)
      get('.month strong').textContent = first.getMonth() === last.getMonth()
        ? format(first, {month:'long', year:'numeric'})
        : format(first, {month:'short'}) + ' – ' + format(last, {month:'short', year:'numeric'})
      days.replaceChildren(...times.map((_, i) => {
        const date = dateAt(i)
        const button = document.createElement('button')
        button.type = 'button'
        button.setAttribute('aria-label', format(date, {weekday:'long', day:'numeric', month:'long'}))
        const label = document.createElement('span')
        label.textContent = format(date, {weekday:'short'})
        button.append(label, String(date.getDate()))
        button.addEventListener('click', () => select(i))
        return button
      }))
      select(selected)
    }

    previous.addEventListener('click', () => { week--; renderWeek() })
    next.addEventListener('click', () => { week++; renderWeek() })
    get('.pagers').hidden = false
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    const zoneName = zone.split('/').pop().replaceAll('_', ' ')
    const zoneFormat = new Intl.DateTimeFormat('en-GB', {timeZoneName:'shortOffset'})
    renderWeek()
    if (reserve) {
      // Keep the decorative card in step with the local calendar.
      find('.agenda .navline b').textContent = get('.month strong').textContent
      find('.agenda .demo-days').querySelectorAll('span').forEach((item, index) => {
        item.firstChild.textContent = format(dateAt(index), {weekday:'short'})
        item.querySelector('b').textContent = dateAt(index).getDate()
      })
    }
  }

  // The host site is a self-contained sample, so the pop-up only covers
  // the example and the visitor can always try a different format.
  function setupEmbeds() {
    const example = find('.example')
    const formats = document.querySelectorAll('.formats button')
    const panel = find('.embedded')
    const welcome = find('.welcome')
    const teaser = find('.welcome button')
    const calendar = find('.embedded .sample')
    const close = find('.dismiss')
    const button = find('.site-cta')
    const badge = find('.floating')
    const launcher = find('.launcher')
    let trigger = launcher

    function display(state, focus = false) {
      const format = example.dataset.format
      example.dataset.state = state
      const expanded = state !== 'closed'
      launcher.setAttribute('aria-expanded', String(expanded))
      launcher.setAttribute('aria-label', expanded ? 'Close corner panel' : 'Open corner panel')
      panel.hidden = !expanded
      welcome.hidden = state !== 'welcome'
      calendar.hidden = state !== 'calendar'
      close.hidden = format === 'inline'
      trigger.inert = expanded && format !== 'launcher'
      if (!focus) return
      const target = !expanded ? trigger : state === 'welcome' ? teaser :
        calendar.querySelector('.review:not([hidden]) .follow-call, .schedule:not([hidden]) .days [aria-pressed="true"]')
      target.focus({preventScroll: true})
    }

    function choose(format) {
      for (const tab of formats) tab.setAttribute('aria-pressed', String(tab.dataset.format === format))
      example.dataset.format = format
      button.hidden = format !== 'button' && format !== 'text'
      badge.hidden = format !== 'badge'
      launcher.hidden = format !== 'launcher'
      trigger = !launcher.hidden ? launcher : !badge.hidden ? badge : button
      display(format === 'inline' ? 'calendar' : format === 'launcher' ? 'welcome' : 'closed')
    }

    for (const tab of formats) tab.addEventListener('click', () => choose(tab.dataset.format))
    for (const el of [button, badge, teaser]) el.addEventListener('click', () => display('calendar', true))
    launcher.addEventListener('click', () => display(panel.hidden ? 'welcome' : 'closed', true))
    close.addEventListener('click', () => display('closed', true))
    example.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !panel.hidden && !close.hidden) display('closed', true)
    })
    example.addEventListener('click', event => {
      if (!panel.hidden && !close.hidden && !panel.contains(event.target) &&
          !trigger.contains(event.target)) display('closed', true)
    })
    choose('launcher')
    find('.embeds').hidden = false
    find('a[href="#embeds"]').hidden = false
  }

  document.querySelectorAll('.sample').forEach(setupCalendar)
  setupEmbeds()
})()
