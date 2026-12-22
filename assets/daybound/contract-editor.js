/** The contract editor. It keeps the whole draft here and saves it as one piece. */
import { make, place, showDocuments } from './contract-pdf.js'

const data = JSON.parse(document.getElementById('ce-data').textContent)
const root = document.querySelector('[data-editor]')
const $ = (name) => root.querySelector(`[data-${name}]`)
const id = () => crypto.randomUUID().replace(/-/g, '').slice(0, 24)
const state = { recipients: data.recipients, fields: data.fields, uploads: data.uploads }
const pages = new Map(data.documents.map((d) => [d.id, d.pages]))
const layers = showDocuments($('docs'), data.documents)
const INKS = ['#6943ed', '#c2410c', '#0f766e', '#be185d', '#1d4ed8', '#4d7c0f', '#7e22ce', '#9f1239']
const inkOf = (personId) => INKS[Math.max(0, state.recipients.findIndex((r) => r.id === personId)) % INKS.length]
const LABEL = { signature: 'Signature', initials: 'Initials', date: 'Date signed', name: 'Name', email: 'Email', text: 'Text', number: 'Number', checkbox: 'Checkbox', radio: 'Single choice', dropdown: 'Dropdown' }
// Width and height in points.
const SIZE = { signature: [170, 46], initials: [60, 36], date: [110, 18], name: [160, 18], email: [180, 18], text: [160, 20], number: [90, 20], checkbox: [16, 16], radio: [16, 16], dropdown: [140, 20] }
let forId = null
let armed = null
let selected = null

// ---- saving -----------------------------------------------------------------

let revision = data.revision
let timer
let dirty = false
let running = null
let stopped = false
let open = []
const note = $('saved')

const setting = (key) => {
  const n = root.querySelector(`[data-k="${key}"]`)
  return n.type === 'checkbox' ? n.checked : n.value
}
const post = async (path, entries) => {
  const form = new FormData()
  form.append('csrf', data.csrf)
  for (const [k, v] of Object.entries(entries)) form.append(k, v)
  const res = await fetch(`${data.path}/${path}`, { method: 'POST', body: form })
  if (!(res.headers.get('content-type') ?? '').includes('json')) return { ok: false, message: res.status === 413 ? 'That PDF is larger than 10 MB.' : 'You may be signed out. Reload the page.' }
  return res.json()
}
function touch() {
  dirty = true
  if (stopped) return
  note.textContent = 'Saving…'
  clearTimeout(timer)
  timer = setTimeout(save, 700)
}
/** Saves until nothing is left to save. True when everything is stored. */
function save() {
  clearTimeout(timer)
  running ??= (async () => {
    while (dirty && !stopped) {
      dirty = false
      const codes = new Map(state.recipients.map((r) => [r, r.accessCode]))
      let res
      try {
        res = await post('save', {
          revision,
          data: JSON.stringify({
            title: setting('title'), message: setting('message'), ordered: setting('ordered'), remindDays: setting('remindDays'), deadlineDays: setting('deadlineDays'),
            paymentUrl: setting('paymentUrl'), uploadKeepDays: setting('uploadKeepDays'), recipients: state.recipients, fields: state.fields, uploads: state.uploads,
          }),
        })
      } catch {
        res = { ok: false, message: 'Not saved: no connection.', retry: true }
      }
      if (!res.ok) {
        dirty = true
        note.textContent = 'Not saved'
        problems([res.message], true)
        // Another window won: saving again would only lose its work.
        if (/another window|signed out/.test(res.message)) stopped = true
        if (res.retry) timer = setTimeout(save, 5000)
        return false
      }
      revision = res.revision
      // The server gives new people their own ids.
      const real = (old) => res.ids[old] ?? old
      for (const r of state.recipients) {
        if (codes.get(r) && codes.get(r) === r.accessCode) {
          r.accessCode = ''
          r.hasCode = true
        }
        r.id = real(r.id)
      }
      for (const x of [...state.fields, ...state.uploads]) x.recipientId = real(x.recipientId)
      forId = real(forId)
      open = res.problems
      problems(res.inUse && open.length ? ['A meeting type sends this template, and it cannot go out like this.', ...open] : [], false)
    }
    note.textContent = 'Saved'
    return true
  })().finally(() => { running = null })
  return running
}
const flush = async () => {
  if (running) await running
  return dirty ? save() : !stopped
}
function problems(list, focus) {
  const box = $('problems')
  box.hidden = !list.length
  box.replaceChildren(...list.map((t) => make('p', '', t)))
  if (list.length && focus) box.scrollIntoView({ block: 'nearest' })
}
addEventListener('beforeunload', (e) => { if (dirty || running) e.preventDefault() })
for (const n of root.querySelectorAll('[data-k]')) n.addEventListener(n.matches('input:not([type=checkbox]), textarea') ? 'input' : 'change', touch)

const share = $('share')
let shared = share?.value
share?.addEventListener('change', async () => {
  const res = await post('share', { team: share.value }).catch(() => ({ ok: false, message: 'Not saved: no connection.' }))
  if (res.ok) shared = share.value
  else {
    share.value = shared
    problems([res.message], true)
  }
})

// ---- people -----------------------------------------------------------------

function field(label, input) {
  const wrap = make('label', '', label)
  wrap.append(input)
  return wrap
}
function input(value, on, attrs = {}) {
  const n = Object.assign(make('input'), attrs, { value })
  n.addEventListener('input', () => { on(n.value); touch() })
  return n
}
function select(options, value, on) {
  const n = make('select')
  for (const [v, text] of options) n.append(new Option(text, v, false, v === value))
  n.addEventListener('change', () => { on(n.value); touch() })
  return n
}
const button = (text, on, className = 'sg-link') => {
  const n = make('button', className, text)
  n.type = 'button'
  n.onclick = on
  return n
}

function people() {
  const host = $('people')
  host.replaceChildren(...state.recipients.map((r, i) => {
    const card = make('fieldset', 'ce-person')
    card.style.setProperty('--ink', inkOf(r.id))
    card.append(make('legend', '', r.name || `Person ${i + 1}`))
    const legend = card.firstChild
    const email = input(r.email, (v) => { r.email = v }, { type: 'email', maxLength: 254, autocomplete: 'off', placeholder: data.template ? 'Filled in when used' : '' })
    const name = input(r.name, (v) => { r.name = v; legend.textContent = v || `Person ${i + 1}`; choices() }, { maxLength: 100, autocomplete: 'off', placeholder: data.template ? 'Filled in when used' : '' })
    card.append(field('Name', name), field('Email', email))
    card.append(field('Does what', select([['signer', 'Signs'], ['approver', 'Approves, without signing'], ['copy', 'Gets a copy']], r.role, (v) => {
      r.role = v
      if (v === 'copy') state.fields = state.fields.filter((f) => f.recipientId !== r.id)
      if (v === 'approver') state.fields = state.fields.filter((f) => f.recipientId !== r.id || !['signature', 'initials'].includes(f.kind))
      people(); choices(); draw(); uploads()
    })))
    if (r.role !== 'copy') {
      card.append(field('Extra check', select([['none', 'None, the link is enough'], ['email', 'One-time code by email'], ['code', 'Access code I give them']], r.auth, (v) => { r.auth = v; people() })))
      if (r.auth === 'code') card.append(field('Access code', input(r.accessCode ?? '', (v) => { r.accessCode = v }, { maxLength: 40, autocomplete: 'off', placeholder: r.hasCode ? 'Set. Type to change it' : 'At least 4 characters' })))
    }
    const row = make('div', 'ce-row')
    if (!r.email && data.me.email && !data.template && !state.recipients.some((x) => x.email === data.me.email)) row.append(button('This is me', () => { Object.assign(r, data.me); people(); choices(); touch() }))
    if (i > 0) row.append(button('Move up', () => { state.recipients.splice(i - 1, 0, ...state.recipients.splice(i, 1)); people(); choices(); draw(); touch() }))
    if (state.recipients.length > 1) row.append(button('Remove', () => {
      state.recipients.splice(i, 1)
      state.fields = state.fields.filter((f) => f.recipientId !== r.id)
      state.uploads = state.uploads.filter((u) => u.recipientId !== r.id)
      people(); choices(); draw(); uploads(); touch()
    }))
    card.append(row)
    return card
  }))
}
$('add-person').onclick = () => {
  if (state.recipients.length >= data.limits.people) return
  state.recipients.push({ id: id(), role: 'signer', name: '', email: '', auth: 'none', hasCode: false })
  people(); choices(); touch()
  $('people').lastElementChild.querySelector('input').focus()
}
const acting = () => state.recipients.filter((r) => r.role !== 'copy')
const titleOf = (r) => r.name || r.email || `Person ${state.recipients.indexOf(r) + 1}`

function choices() {
  const list = acting()
  if (!list.some((r) => r.id === forId)) forId = list[0]?.id ?? null
  const pick = $('for')
  pick.replaceChildren(...list.map((r) => new Option(titleOf(r), r.id, false, r.id === forId)))
  root.style.setProperty('--ink', inkOf(forId))
  const approver = list.find((r) => r.id === forId)?.role === 'approver'
  for (const b of $('kinds').children) b.disabled = !forId || (approver && ['signature', 'initials'].includes(b.dataset.kind))
}
$('for').addEventListener('change', (e) => { forId = e.target.value; choices() })

// ---- fields -----------------------------------------------------------------

const clamp = (v, max) => Math.max(0, Math.min(max, v))
function add(kind, layer, cx, cy) {
  if (state.fields.length >= data.limits.fields) return problems([`Place up to ${data.limits.fields} fields.`], true)
  const sheet = layer.parentElement
  const page = pages.get(sheet.dataset.doc)[sheet.dataset.page]
  const w = Math.min(0.9, SIZE[kind][0] / page[0])
  const h = Math.min(0.9, SIZE[kind][1] / page[1])
  // A new button joins the last group, so three clicks make one question.
  const last = state.fields.findLast((f) => f.kind === 'radio' && f.recipientId === forId)
  const f = {
    id: id(), documentId: sheet.dataset.doc, recipientId: forId, kind, page: Number(sheet.dataset.page), x: clamp(cx - w / 2, 1 - w), y: clamp(cy - h / 2, 1 - h), w, h,
    required: kind !== 'checkbox', label: '', group: kind === 'radio' ? last?.group || 'Choice 1' : '', options: kind === 'dropdown' ? ['Option 1', 'Option 2'] : [],
  }
  state.fields.push(f)
  selected = f.id
  draw()
  touch()
  layers.get(`${f.documentId}/${f.page}`).querySelector(`[data-id="${f.id}"]`)?.focus({ preventScroll: true })
}

function draw() {
  for (const layer of layers.values()) layer.replaceChildren()
  if (!state.fields.some((f) => f.id === selected)) selected = null
  for (const f of state.fields) {
    const layer = layers.get(`${f.documentId}/${f.page}`)
    if (!layer) continue
    const who = state.recipients.find((r) => r.id === f.recipientId)
    const node = make('div', `cf cf-${f.kind}${f.id === selected ? ' is-on' : ''}`)
    node.dataset.id = f.id
    node.tabIndex = 0
    node.setAttribute('role', 'button')
    node.setAttribute('aria-label', `${LABEL[f.kind]} for ${who ? titleOf(who) : ''}, page ${f.page + 1}. Arrow keys move it, Delete removes it.`)
    node.style.setProperty('--ink', inkOf(f.recipientId))
    node.append(make('span', '', f.label || LABEL[f.kind]), make('i'))
    place(node, f, pages.get(f.documentId)[f.page])
    node.addEventListener('pointerdown', (e) => move(e, f, node, layer))
    node.addEventListener('focus', () => pick(f.id))
    node.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 0.02 : 0.002
      const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
      if (by) {
        e.preventDefault()
        f.x = clamp(f.x + by[0], 1 - f.w)
        f.y = clamp(f.y + by[1], 1 - f.h)
        place(node, f, pages.get(f.documentId)[f.page])
        touch()
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        remove(f)
      }
    })
    layer.append(node)
  }
  panel()
}
function remove(f) {
  state.fields = state.fields.filter((x) => x !== f)
  draw()
  touch()
}
function pick(fieldId) {
  if (selected === fieldId) return
  selected = fieldId
  for (const n of root.querySelectorAll('.cf')) n.classList.toggle('is-on', n.dataset.id === selected)
  panel()
}
function move(e, f, node, layer) {
  if (e.button) return
  e.preventDefault()
  e.stopPropagation()
  node.focus({ preventScroll: true })
  pick(f.id)
  const size = e.target.tagName === 'I'
  const box = layer.getBoundingClientRect()
  const start = { ...f, px: e.clientX, py: e.clientY }
  node.setPointerCapture(e.pointerId)
  const go = (m) => {
    const dx = (m.clientX - start.px) / box.width
    const dy = (m.clientY - start.py) / box.height
    if (size) {
      f.w = Math.max(0.015, Math.min(1 - f.x, start.w + dx))
      f.h = Math.max(0.01, Math.min(1 - f.y, start.h + dy))
    } else {
      f.x = clamp(start.x + dx, 1 - f.w)
      f.y = clamp(start.y + dy, 1 - f.h)
    }
    place(node, f, pages.get(f.documentId)[f.page])
  }
  node.addEventListener('pointermove', go)
  const end = () => {
    node.removeEventListener('pointermove', go)
    if (f.x !== start.x || f.y !== start.y || f.w !== start.w || f.h !== start.h) touch()
  }
  node.addEventListener('pointerup', end, { once: true })
  node.addEventListener('pointercancel', end, { once: true })
}

/** What the selected field can be set to. */
function panel() {
  const host = $('field')
  const f = state.fields.find((x) => x.id === selected)
  host.hidden = !f
  if (!f) return
  const redraw = () => {
    const n = root.querySelector(`.cf[data-id="${f.id}"] span`)
    if (n) n.textContent = f.label || LABEL[f.kind]
  }
  const parts = [make('h3', '', LABEL[f.kind])]
  parts.push(field('For', select(acting().filter((r) => r.role === 'signer' || !['signature', 'initials'].includes(f.kind)).map((r) => [r.id, titleOf(r)]), f.recipientId, (v) => { f.recipientId = v; draw() })))
  if (['text', 'number', 'checkbox', 'radio', 'dropdown'].includes(f.kind)) {
    parts.push(field('Label', input(f.label, (v) => { f.label = v; redraw() }, { maxLength: 80, placeholder: 'For example: Company' })))
    const need = make('label', 'pu-check')
    const box = Object.assign(make('input'), { type: 'checkbox', checked: f.required })
    box.addEventListener('change', () => { f.required = box.checked; touch() })
    need.append(box, f.kind === 'checkbox' && f.group ? ' At least 1 of the group is needed' : ' Must be filled in')
    parts.push(need)
  }
  if (f.kind === 'checkbox' || f.kind === 'radio') parts.push(field(f.kind === 'radio' ? 'Question (buttons with the same name belong together)' : 'Group (optional)', input(f.group, (v) => { f.group = v }, { maxLength: 40 })))
  if (f.kind === 'dropdown') {
    const area = Object.assign(make('textarea'), { rows: 4, value: f.options.join('\n') })
    area.addEventListener('input', () => { f.options = area.value.split('\n').map((v) => v.trim()).filter(Boolean); touch() })
    parts.push(field('Choices, one per line', area))
  }
  parts.push(button('Remove field', () => remove(f)))
  host.replaceChildren(...parts)
}

/** The layer under a point on screen, and where on it. */
function under(x, y) {
  for (const layer of layers.values()) {
    const r = layer.getBoundingClientRect()
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return { layer, x: (x - r.left) / r.width, y: (y - r.top) / r.height }
  }
  return null
}
function arm(kind) {
  armed = kind
  root.classList.toggle('is-armed', !!kind)
  for (const b of $('kinds').children) b.setAttribute('aria-pressed', String(b.dataset.kind === kind))
}
for (const kind of data.kinds) {
  const b = make('button', '', LABEL[kind])
  b.type = 'button'
  b.dataset.kind = kind
  b.setAttribute('aria-pressed', 'false')
  let dragged = false
  b.addEventListener('pointerdown', (e) => {
    if (e.button || b.disabled) return
    dragged = false
    const from = [e.clientX, e.clientY]
    let ghost = null
    const go = (m) => {
      if (!ghost && Math.hypot(m.clientX - from[0], m.clientY - from[1]) > 6) {
        ghost = make('div', 'ce-ghost', LABEL[kind])
        root.append(ghost)
        dragged = true
      }
      if (ghost) ghost.style.translate = `${m.clientX}px ${m.clientY}px`
    }
    const end = (m) => {
      removeEventListener('pointermove', go)
      removeEventListener('pointerup', end)
      removeEventListener('pointercancel', end)
      ghost?.remove()
      const at = dragged && m.type === 'pointerup' ? under(m.clientX, m.clientY) : null
      if (at) add(kind, at.layer, at.x, at.y)
    }
    addEventListener('pointermove', go)
    addEventListener('pointerup', end)
    addEventListener('pointercancel', end)
  })
  b.addEventListener('click', (e) => {
    if (dragged) return void (dragged = false)
    // From the keyboard there is no pointer to click with: it goes on the page in view.
    if (e.detail === 0) {
      const middle = innerHeight / 2
      const near = [...layers.values()].sort((p, q) => {
        const gap = (l) => { const r = l.getBoundingClientRect(); return Math.max(r.top - middle, middle - r.bottom, 0) }
        return gap(p) - gap(q)
      })[0]
      const r = near.getBoundingClientRect()
      return add(kind, near, 0.5, clamp((middle - r.top) / r.height, 0.95))
    }
    arm(armed === kind ? null : kind)
  })
  $('kinds').append(b)
}
$('docs').addEventListener('pointerdown', (e) => {
  if (!armed) return void (e.target.closest('.cf') || pick(null))
  const at = under(e.clientX, e.clientY)
  if (!at) return
  e.preventDefault()
  add(armed, at.layer, at.x, at.y)
  arm(null)
})
addEventListener('keydown', (e) => { if (e.key === 'Escape') arm(null) })

// ---- files ------------------------------------------------------------------

$('doc-list').replaceChildren(...data.documents.map((d) => {
  const row = make('li')
  row.append(make('span', '', d.name), make('small', '', `${d.pages.length} ${d.pages.length === 1 ? 'page' : 'pages'}`))
  if (data.documents.length > 1) {
    row.append(button('Remove', async () => {
      if (!(await flush())) return
      const res = await post('documents/remove', { document: d.id })
      res.ok ? location.reload() : problems([res.message], true)
    }))
  }
  return row
}))
const addDoc = $('add-doc')
addDoc.hidden = data.documents.length >= data.limits.documents
addDoc.querySelector('input').addEventListener('change', async (e) => {
  const file = e.target.files[0]
  if (!file || !(await flush())) return
  note.textContent = 'Uploading…'
  const res = await post('documents', { file }).catch(() => ({ ok: false, message: 'The upload did not go through. Try again.' }))
  if (res.ok) return location.reload()
  note.textContent = 'Saved'
  e.target.value = ''
  problems([res.message], true)
})

function uploads() {
  $('uploads').replaceChildren(...state.uploads.map((u, i) => {
    const row = make('fieldset', 'ce-person')
    row.style.setProperty('--ink', inkOf(u.recipientId))
    row.append(
      field('What', input(u.label, (v) => { u.label = v }, { maxLength: 80, placeholder: 'For example: Photo of your ID' })),
      field('From', select(acting().map((r) => [r.id, titleOf(r)]), u.recipientId, (v) => { u.recipientId = v })),
      button('Remove', () => { state.uploads.splice(i, 1); uploads(); touch() }),
    )
    return row
  }))
}
$('add-upload').onclick = () => {
  if (!acting().length || state.uploads.length >= 10) return
  state.uploads.push({ id: id(), recipientId: acting()[0].id, label: '', required: true })
  uploads()
  $('uploads').lastElementChild.querySelector('input').focus()
}

// ---- sending ----------------------------------------------------------------

async function send(entries, trigger) {
  trigger.disabled = true
  try {
    dirty = true
    if (!(await flush())) return
    if (open.length) return problems(open, true)
    const res = await post('send', entries)
    if (res.ok) location.href = res.to
    else problems([res.message], true)
  } catch {
    problems(['That did not go through. Check your connection, then reload the page to see if it was sent.'], true)
  } finally {
    trigger.disabled = false
  }
}
$('send')?.addEventListener('click', (e) => send({}, e.currentTarget))
const later = $('later-dialog')
$('later')?.addEventListener('click', () => {
  const soon = new Date(Date.now() + 86_400_000)
  soon.setMinutes(0, 0, 0)
  const at = later.querySelector('input')
  at.value = new Date(soon - soon.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
  later.showModal()
})
$('later-ok')?.addEventListener('click', (e) => {
  const at = new Date(later.querySelector('input').value).getTime()
  if (!at) return
  later.close()
  send({ at }, e.currentTarget)
})
root.querySelector('[data-flush]')?.addEventListener('click', async (e) => {
  e.preventDefault()
  const form = e.currentTarget.form
  if (await flush()) form.submit()
})

people()
choices()
uploads()
draw()
