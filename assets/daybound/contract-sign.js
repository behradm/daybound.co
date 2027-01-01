/** The signing page: fields over the pages, the signature pad, and the send. */
import { make, place, showDocuments } from './contract-pdf.js'

const data = JSON.parse(document.getElementById('sg-data').textContent)
const root = document.querySelector('[data-sign]')
const $ = (name) => root.querySelector(`[data-${name}]`)
const layers = showDocuments($('docs'), data.documents)
const docs = $('docs')
const zoom = $('zoom')
for (const [i, section] of docs.querySelectorAll('.cp-doc').entries()) section.id = `sg-doc-${i}`
zoom.onclick = () => {
  const large = docs.classList.toggle('is-large')
  zoom.setAttribute('aria-pressed', String(large))
  zoom.querySelector('span').textContent = large ? 'Fit to width' : 'Enlarge'
  docs.scrollLeft = 0
}
const pages = new Map(data.documents.map((d) => [d.id, d.pages]))
const order = new Map(data.documents.map((d, i) => [d.id, i]))
const marks = { signature: null, initials: null }
let method = 'typed'
let missing = false

const fields = [...data.fields].sort((a, b) => order.get(a.documentId) - order.get(b.documentId) || a.page - b.page || a.y - b.y || a.x - b.x)
const KIND = { signature: 'Signature', initials: 'Initials', text: 'Text', number: 'Number', checkbox: 'Checkbox', radio: 'Choice', dropdown: 'Choose' }
const nodes = new Map()

// These are only this recipient’s fields. Older documents grouped options by
// their shared name. Keep that namespace separate from the new choice IDs.
const groupKey = (f) => f.kind === 'radio' && f.choiceId ? `choice-${f.choiceId}` : f.group ? `${f.kind}-${f.group}` : `field-${f.id}`
const groups = new Map()
for (const f of fields) {
  const key = groupKey(f)
  if (!groups.has(key)) groups.set(key, [])
  groups.get(key).push(f)
}
const together = (f) => groups.get(groupKey(f))

// What others filled in, exactly as it ends up in the sealed copy; or whose field it is while that is open.
for (const f of data.others) {
  const open = !f.image && f.value === undefined
  if (!open && !f.image && !f.value) continue
  const box = make('div', `sf sf-other${open ? ' is-open' : ''}`)
  const name = f.label || KIND[f.kind] || { name: 'Name', email: 'Email', date: 'Date signed' }[f.kind]
  if (f.image) {
    const image = new Image()
    image.src = f.image
    image.alt = `${name} of ${f.who}`
    // Nobody agrees to a page that hides part of it.
    image.onerror = () => { missing = true; box.textContent = 'Did not load' }
    box.append(image)
  } else if (open) box.textContent = f.kind === 'checkbox' || f.kind === 'radio' ? '' : f.who
  else box.textContent = f.kind === 'checkbox' ? '✓' : f.kind === 'radio' ? '●' : f.value
  box.title = open ? `${name}: ${f.who} fills this in` : `${name}, filled in by ${f.who}`
  place(box, f, pages.get(f.documentId)[f.page])
  layers.get(`${f.documentId}/${f.page}`).append(box)
  // Long text shrinks to its field, as in the sealed copy, so all of it can be read.
  if (!open && !f.image) {
    for (let size = parseFloat(box.style.getPropertyValue('--size')); size > 3 && (box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1);) box.style.setProperty('--size', (size -= 0.5))
  }
}

for (const f of fields) {
  const page = pages.get(f.documentId)[f.page]
  const box = make('div', `sf sf-${f.kind}`)
  let name = f.label || KIND[f.kind] || ''
  let input = null
  if (f.kind === 'signature' || f.kind === 'initials') {
    input = make('button', '', f.kind === 'signature' ? 'Sign' : 'Initials')
    input.type = 'button'
    input.onclick = () => openPad(f.kind)
  } else if (f.kind === 'name' || f.kind === 'email') box.textContent = f.kind === 'name' ? data.name : data.email
  else if (f.kind === 'date') box.textContent = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date())
  else if (f.kind === 'dropdown') {
    input = make('select')
    input.append(new Option(f.label || 'Choose', ''), ...f.options.map((o) => new Option(o, o)))
  } else if (f.kind === 'checkbox' || f.kind === 'radio') {
    input = make('input')
    input.type = f.kind
    if (f.kind === 'radio') {
      const options = together(f)
      input.name = groupKey(f)
      name = [f.group, f.label || `Option ${options.indexOf(f) + 1}`].filter(Boolean).join(', ')
      input.title = name
    }
  } else {
    input = make(f.h * page[1] > 30 && f.kind === 'text' ? 'textarea' : 'input')
    input.maxLength = f.max
    input.placeholder = f.label || (f.kind === 'number' ? '0' : 'Text')
    if (f.kind === 'number') input.inputMode = 'decimal'
  }
  if (input) {
    const required = f.kind === 'radio' ? together(f).some((g) => g.required) : f.required
    input.setAttribute('aria-label', `${name}${required ? ', required' : ''}, page ${f.page + 1}`)
    input.addEventListener('input', update)
    input.addEventListener('change', update)
    box.append(input)
    nodes.set(f.id, input)
  }
  place(box, f, page)
  layers.get(`${f.documentId}/${f.page}`).append(box)
}

const valueOf = (f) => {
  const n = nodes.get(f.id)
  if (!n) return ''
  if (f.kind === 'signature' || f.kind === 'initials') return marks[f.kind] ? 'on' : ''
  return n.type === 'checkbox' || n.type === 'radio' ? (n.checked ? 'on' : '') : n.value.trim()
}
// A required group counts once, even when its options span pages.
const todo = [...groups.values()].filter((group) => nodes.has(group[0].id) && group.some((g) => g.required)).map((group) => group[0])
const complete = (f) => together(f).some((g) => valueOf(g))

function update() {
  const done = todo.filter(complete).length
  const meter = $('meter')
  meter.hidden = !todo.length
  meter.max = todo.length || 1
  meter.value = done
  $('progress').textContent = todo.length ? `${done} of ${todo.length} done` : ''
  for (const f of fields) nodes.get(f.id)?.parentElement.classList.toggle('is-done', !!valueOf(f))
  $('next').textContent = done === todo.length ? 'Review' : done ? 'Next' : 'Start'
}

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
function goTo(node) {
  node.scrollIntoView({ block: 'center', behavior: calm })
  node.focus({ preventScroll: true })
}
$('next').onclick = () => {
  const next = todo.find((f) => !complete(f))
  if (next) goTo(nodes.get(next.id))
  else {
    $('end').scrollIntoView({ block: 'center', behavior: calm })
    $('consent').focus({ preventScroll: true })
  }
}

// ---- the signature pad ------------------------------------------------------

const pad = $('pad')
const canvas = $('canvas')
const ctx = canvas.getContext('2d')
const typed = pad.querySelector('#sg-typed')
const picture = pad.querySelector('#sg-image')
const INK = '#14204f'
let kind = 'signature'
let mode = 'typed'
let filled = false
const STORE = 'daybound.signature'
const stored = () => { try { return JSON.parse(localStorage.getItem(STORE)) ?? {} } catch { return {} } }

const help = { typed: 'Type your name. It is drawn as your signature.', drawn: 'Draw with your finger, pen or mouse.', uploaded: 'Use a dark signature on white paper.' }
function wipe() {
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  filled = false
}
function setMode(next) {
  mode = next
  for (const b of pad.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode))
  for (const p of pad.querySelectorAll('[data-panel]')) p.hidden = p.dataset.panel !== mode
  $('pad-help').textContent = help[mode]
  wipe()
  if (mode === 'typed') drawTyped()
}
async function drawTyped() {
  const text = typed.value.trim()
  try { await document.fonts.load('600 150px "Caveat Variable"', text || 'a') } catch { /* The system's own handwriting font then. */ }
  if (mode !== 'typed') return
  wipe()
  if (!text) return
  let size = 170
  do ctx.font = `600 ${size}px "Caveat Variable", cursive`
  while (ctx.measureText(text).width > canvas.width - 60 && (size -= 5) > 20)
  ctx.fillStyle = INK
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, canvas.width / 2, canvas.height / 2)
  filled = true
}
typed.addEventListener('input', drawTyped)
for (const b of pad.querySelectorAll('[data-mode]')) b.onclick = () => setMode(b.dataset.mode)
$('clear').onclick = () => {
  typed.value = ''
  picture.value = ''
  wipe()
}

let pen = null
const spot = (e) => {
  const r = canvas.getBoundingClientRect()
  return [((e.clientX - r.left) * canvas.width) / r.width, ((e.clientY - r.top) * canvas.height) / r.height]
}
canvas.addEventListener('pointerdown', (e) => {
  if (mode !== 'drawn') return setMode('drawn')
  canvas.setPointerCapture(e.pointerId)
  pen = spot(e)
  ctx.beginPath()
  ctx.fillStyle = INK
  ctx.arc(...pen, 3.5, 0, 7)
  ctx.fill()
  filled = true
})
canvas.addEventListener('pointermove', (e) => {
  if (!pen) return
  for (const p of e.getCoalescedEvents?.() ?? [e]) {
    const at = spot(p)
    ctx.beginPath()
    ctx.strokeStyle = INK
    ctx.lineWidth = 7
    ctx.lineCap = 'round'
    ctx.moveTo(...pen)
    ctx.lineTo(...at)
    ctx.stroke()
    pen = at
  }
})
for (const end of ['pointerup', 'pointercancel']) canvas.addEventListener(end, () => { pen = null })

picture.addEventListener('change', async () => {
  const file = picture.files[0]
  if (!file) return
  wipe()
  try {
    const image = await createImageBitmap(file)
    const scale = Math.min((canvas.width - 20) / image.width, (canvas.height - 20) / image.height)
    const [w, h] = [image.width * scale, image.height * scale]
    ctx.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h)
    // White paper becomes see-through, so the contract's own line stays visible.
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
    for (let i = 0; i < pixels.data.length; i += 4) {
      const light = Math.min(pixels.data[i], pixels.data[i + 1], pixels.data[i + 2])
      if (light > 150) pixels.data[i + 3] = Math.min(pixels.data[i + 3], Math.max(0, (215 - light) * 4))
    }
    ctx.putImageData(pixels, 0, 0)
    filled = true
  } catch {
    $('pad-help').textContent = 'That picture could not be read. Try a JPG or PNG.'
  }
})

/** Cut to the ink, so it fills its field; null when there is none. */
function cut() {
  const { data: px } = ctx.getImageData(0, 0, canvas.width, canvas.height)
  let [x0, y0, x1, y1] = [canvas.width, canvas.height, -1, -1]
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      if (px[(y * canvas.width + x) * 4 + 3] < 20) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  if (x1 < 0) return null
  const out = make('canvas')
  out.width = x1 - x0 + 13
  out.height = y1 - y0 + 13
  out.getContext('2d').drawImage(canvas, 6 - x0, 6 - y0)
  return out.toDataURL('image/png')
}

async function openPad(which) {
  kind = which
  const initials = which === 'initials'
  pad.querySelector('h2').textContent = initials ? 'Your initials' : 'Your signature'
  $('use').textContent = initials ? 'Use initials' : 'Use signature'
  $('typed-label').textContent = initials ? 'Your initials' : 'Your name'
  typed.value = initials ? data.name.split(/\s+/).map((w) => [...w][0] ?? '').join('') : data.name
  picture.value = ''
  setMode('typed')
  pad.showModal()
  const before = stored()[which]
  $('remember').checked = !!before
  if (!before?.image) return
  const image = new Image()
  image.src = before.image
  try { await image.decode() } catch { return }
  setMode(before.method)
  await new Promise((r) => setTimeout(r, 60))
  wipe()
  const scale = Math.min(1, (canvas.width - 40) / image.width, (canvas.height - 40) / image.height)
  ctx.drawImage(image, (canvas.width - image.width * scale) / 2, (canvas.height - image.height * scale) / 2, image.width * scale, image.height * scale)
  filled = true
}
$('use').onclick = () => {
  const image = filled ? cut() : null
  if (!image) {
    $('pad-help').textContent = 'Nothing here yet. Type, draw or upload it first.'
    return
  }
  marks[kind] = image
  if (kind === 'signature' || !marks.signature) method = mode
  try {
    const all = stored()
    if ($('remember').checked) all[kind] = { image, method: mode }
    else delete all[kind]
    localStorage.setItem(STORE, JSON.stringify(all))
  } catch { /* Not remembered then. */ }
  for (const f of fields) {
    if (f.kind !== kind) continue
    const shown = new Image()
    shown.src = image
    shown.alt = `Your ${kind}`
    nodes.get(f.id).replaceChildren(shown)
  }
  pad.close()
  update()
}

// ---- finish -----------------------------------------------------------------

const error = $('error')
const say = (text, fieldId) => {
  error.textContent = text
  error.hidden = !text
  if (fieldId && nodes.has(fieldId)) goTo(nodes.get(fieldId))
}
$('finish').onclick = async (e) => {
  const button = e.currentTarget
  say('')
  if (missing) return say('Part of the document did not load. Reload the page, then sign.')
  const open = todo.find((f) => !complete(f))
  if (open) return say(`Something is missing on page ${open.page + 1}.`, open.id)
  if (!$('consent').checked) {
    $('consent').focus()
    return say('Tick the box to agree first.')
  }
  button.disabled = true
  try {
    const res = await fetch(`/s/${data.token}/finish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        consent: true, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, method, signature: marks.signature, initials: marks.initials,
        values: Object.fromEntries(fields.map((f) => [f.id, valueOf(f)])),
      }),
    })
    const body = await res.json()
    if (body.ok) {
      leaving = true
      // Open the next step at the top, even after a long document.
      history.scrollRestoration = 'manual'
      location.replace(location.pathname + location.search)
      return
    }
    say(body.message, body.fieldId)
  } catch {
    say('That did not go through. Check your connection and try again.')
  }
  button.disabled = false
}

let leaving = false
root.querySelector('.sg-decline form').addEventListener('submit', () => { leaving = true })
addEventListener('beforeunload', (e) => { if (!leaving && fields.some((f) => valueOf(f))) e.preventDefault() })
update()
