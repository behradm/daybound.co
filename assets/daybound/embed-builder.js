// The GET form is also the fallback if a live update fails. Both preview and
// code use the same validated server-side generator.
const form = document.getElementById('pu-embed-form')
const code = document.getElementById('pu-embed-code')
let preview = document.getElementById('pu-embed-preview')
const openPreview = document.getElementById('eb-open')
const updateButton = document.getElementById('embed-update')
const live = document.getElementById('embed-status')
const copyButtons = document.querySelectorAll('[data-embed-copy]')
const base = form.getAttribute('action')
const initialOwner = form.elements.namedItem('owner')?.value
let debounce, request, notice

function notify(text) {
  clearTimeout(notice)
  live.textContent = text
  notice = setTimeout(() => { live.textContent = '' }, 3200)
}

// Full-width inline previews need a real desktop canvas, even when the
// editor only has half a screen. Keep launchers at their native hit size.
const stage = preview.parentElement
let incoming
// The old sample stays visible until the new sample (including its booking
// iframe) has loaded. A slow preview must never block copying fresh code.
function showPreview(url) {
  const next = preview.cloneNode(false)
  incoming = next
  next.removeAttribute('id')
  next.inert = true
  next.dataset.incoming = ''
  fitFrame(next, form.elements.namedItem('style').value)
  next.src = url
  next.addEventListener('load', () => {
    if (incoming !== next) return
    const old = preview
    old.removeAttribute('id')
    next.id = 'pu-embed-preview'
    delete next.dataset.incoming
    next.closest('.eb-preview').setAttribute('aria-busy', 'false')
    next.inert = false
    preview = next
    incoming = null
    fitPreview()
    if (matchMedia('(prefers-reduced-motion: no-preference)').matches && next.animate) {
      next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' })
        .finished.then(() => old.remove(), () => old.remove())
    } else old.remove()
  }, { once: true })
  stage.append(next)
}
function fitFrame(frame, style) {
  const full = ['inline','iframe'].includes(style)
  const w = stage.clientWidth
  if (full && w && w < 1040 && stage.dataset.size !== 'phone') {
    frame.style.cssText = 'position:absolute;inset:0;max-width:none;transform-origin:top left;transition:none;' +
      'width:1040px;height:' + stage.clientHeight * 1040 / w + 'px;transform:scale(' + w / 1040 + ')'
  } else frame.style.cssText = ''
}
function fitPreview() {
  fitFrame(preview, new URL(preview.src).searchParams.get('style') || 'inline')
  if (incoming) fitFrame(incoming, form.elements.namedItem('style').value)
}
if ('ResizeObserver' in window) new ResizeObserver(fitPreview).observe(stage)
else window.addEventListener('resize', fitPreview)
fitPreview()

function fields() {
  const style = form.elements.namedItem('style').value
  for (const item of form.querySelectorAll('[data-for]')) {
    item.hidden = !item.dataset.for.split(' ').includes(style)
  }
  document.getElementById('eb-palette').hidden = !form.elements.namedItem('colors').checked
  // A temporarily invalid height must not block switching to a pop-up.
  for (const input of form.querySelectorAll('.eb-fields input, .eb-fields select')) {
    input.disabled = !!input.closest('[hidden]')
  }
}

function pending(updating) {
  for (const button of copyButtons) button.disabled = updating
  if (updating) code.value = ''
  code.disabled = updating
  if (updating) {
    incoming?.remove()
    incoming = null
  }
  preview.inert = updating || !!incoming
  preview.closest('.eb-preview').setAttribute('aria-busy', String(preview.inert))
  if (updating) openPreview.removeAttribute('href')
  else openPreview.href = (incoming ?? preview).src
}

async function refresh(query) {
  const current = new AbortController()
  request = current
  try {
    const response = await fetch(base + '/code?' + query, {
      signal: current.signal, credentials: 'same-origin', redirect: 'error',
    })
    if (!response.ok || !response.headers.get('content-type')?.startsWith('text/plain')) throw Error()
    const snippet = await response.text()
    if (current.signal.aborted) return
    history.replaceState(null, '', base + '?' + query)
    showPreview(base + '/preview?' + query)
    code.value = snippet
    pending(false)
  } catch {
    if (current.signal.aborted) return
    preview.closest('.eb-preview').setAttribute('aria-busy', 'false')
    updateButton.hidden = false
    code.placeholder = 'Select Update preview to retry.'
    notify('Couldn’t load your changes. Select Update preview to retry.')
  }
}

function update(event) {
  clearTimeout(debounce)
  request?.abort()
  fields()
  pending(true)
  updateButton.hidden = true
  if (!form.checkValidity()) {
    preview.closest('.eb-preview').setAttribute('aria-busy', 'false')
    code.placeholder = 'Check the highlighted field to update the code.'
    return
  }
  code.placeholder = 'Updating…'
  const query = new URLSearchParams(new FormData(form)).toString()
  if (form.elements.namedItem('owner')?.value !== initialOwner) {
    // Refresh the public URL and no-meetings notice along with the embed.
    location.assign(base + '?' + query)
  } else {
    debounce = setTimeout(() => refresh(query), event.target.matches('select, [type=radio], [type=checkbox]') ? 0 : 300)
  }
}

for (const pair of form.querySelectorAll('.eb-colour')) {
  const picker = pair.parentElement.querySelector('[type=color]')
  const hex = pair.querySelector('[type=text]')
  hex.hidden = false
  picker.addEventListener('input', () => {
    hex.setCustomValidity('')
    hex.value = picker.value
  })
  hex.addEventListener('input', () => {
    const value = hex.value.replace(/^#/, '')
    if (/^[0-9a-f]{6}$/i.test(value)) {
      picker.value = '#' + value
      hex.setCustomValidity('')
    } else {
      hex.setCustomValidity('Enter a six-digit hex colour, such as #181815.')
    }
  })
  hex.addEventListener('change', () => { if (hex.reportValidity()) hex.value = picker.value })
}

for (const button of copyButtons) {
  button.hidden = false
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code.value)
      notify('Embed code copied')
    } catch {
      code.focus()
      code.select()
      notify('Code selected. Use your device’s Copy command.')
    }
  })
}

const sizes = form.querySelector('.eb-sizes')
sizes.hidden = false
for (const button of sizes.querySelectorAll('button')) {
  button.addEventListener('click', () => {
    for (const option of sizes.children) option.setAttribute('aria-pressed', String(button === option))
    stage.dataset.size = button.dataset.size
    fitPreview()
  })
}

code.addEventListener('click', () => code.select())
document.getElementById('embed-height').addEventListener('change', (event) => event.target.reportValidity())
form.addEventListener('input', update)
form.addEventListener('submit', event => { if (updateButton.hidden) event.preventDefault() })
updateButton.hidden = true
fields()
