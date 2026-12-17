// The decorative clock is independent of the forms. Only the two preset IDs are remembered.
;(() => {
  const panel = document.querySelector('.clock')
  const find = (selector) => panel.querySelector(selector)
  const prints = [...panel.querySelectorAll('[data-print]')]
  const faces = ['modern', 'serif', 'wide', 'analogue']
  const photo = find('.photo')
  const picker = find('input[type=file]')
  const canvas = find('canvas')
  const image = find('img.art')
  const expand = find('.expand')
  const feedback = find('.feedback')
  const motion = window.matchMedia('(prefers-reduced-motion: no-preference)')
  let timeout
  let photoRequest = 0

  function announce(message) {
    clearTimeout(timeout)
    feedback.textContent = message
    timeout = setTimeout(() => { feedback.textContent = '' }, 2200)
  }

  function remember(key, value) {
    try { localStorage.setItem('daybound.clock.' + key, value) } catch { /* private browsing */ }
  }

  let lastPrint = prints[0]
  function choose(button) {
    const custom = button === photo
    for (const item of [...prints, photo]) item.setAttribute('aria-pressed', String(item === button))
    panel.dataset.art = custom ? 'photo' : button.dataset.print
    canvas.hidden = !custom
    image.hidden = custom
    if (!custom) {
      lastPrint = button
      image.src = button.querySelector('img').src
      canvas.width = canvas.height = 0
    }
  }

  // Native crossfades where available. Everything works without animation.
  function change(update) {
    if (motion.matches && document.startViewTransition) document.startViewTransition(update)
    else update()
  }

  for (const button of prints) {
    button.addEventListener('click', () => {
      photoRequest++
      if (panel.dataset.art === button.dataset.print) return
      change(() => choose(button))
      remember('print', button.dataset.print)
    })
  }
  find('.face').addEventListener('click', () => {
    const next = faces[(faces.indexOf(panel.dataset.face) + 1) % faces.length]
    change(() => { panel.dataset.face = next })
    remember('face', next)
    announce(next[0].toUpperCase() + next.slice(1))
  })

  // Never send, persist, or animate a personal photo. Decode only a still frame.
  photo.hidden = !window.createImageBitmap
  photo.addEventListener('click', () => picker.click())
  picker.addEventListener('change', async () => {
    const file = picker.files[0]
    picker.value = ''
    if (!file) return
    if (!picker.accept.split(',').includes(file.type) || file.size > 12 * 1024 * 1024) {
      announce('Choose a JPG, PNG, WebP or AVIF up to 12 MB.')
      return
    }
    const request = ++photoRequest
    let bitmap
    try {
      bitmap = await createImageBitmap(file)
      if (request !== photoRequest) return
      const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height))
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      choose(photo)
      announce('Only on this page. Your photo stays on this device.')
    } catch {
      if (request === photoRequest) announce('Couldn’t open this photo. Try another one.')
    } finally { bitmap?.close() }
  })

  // Don't bring a private image back when a shared browser restores this page from history.
  window.addEventListener('pagehide', () => {
    photoRequest++
    if (panel.dataset.art === 'photo') choose(lastPrint)
  })

  function toggle() {
    const open = document.body.classList.toggle('expanded')
    expand.title = open ? 'Close clock' : 'Expand clock'
    expand.setAttribute('aria-label', expand.title)
    expand.focus({ preventScroll: true })
  }
  expand.addEventListener('click', () => change(toggle))
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && document.body.classList.contains('expanded')) change(toggle)
  })

  try {
    const print = localStorage.getItem('daybound.clock.print')
    const face = localStorage.getItem('daybound.clock.face')
    choose(prints.find(button => button.dataset.print === print) || prints[0])
    if (faces.includes(face)) panel.dataset.face = face
  } catch { /* presets are optional */ }

  let tick
  function refresh() {
    clearTimeout(tick)
    if (document.hidden) return
    const now = new Date()
    const minutes = now.getMinutes()
    const hours = now.getHours()
    const digits = [hours, minutes].map(n => String(n).padStart(2, '0')).join(':')
    const date = now.toLocaleDateString('en-GB', { weekday: 'long', month: 'long', day: 'numeric' })
    find('time').dateTime = now.toISOString()
    find('time').setAttribute('aria-label', date + ', ' + digits)
    find('.digits').textContent = digits
    find('.date').textContent = date
    find('.hour').setAttribute('transform', 'rotate(' + (hours * 30 + minutes / 2) + ' 50 50)')
    find('.minute').setAttribute('transform', 'rotate(' + minutes * 6 + ' 50 50)')
    tick = setTimeout(refresh, 60000 - now.getTime() % 60000)
  }
  document.addEventListener('visibilitychange', refresh)
  refresh()
  find('.clock-ui').hidden = false
})()
