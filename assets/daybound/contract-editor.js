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
let placing = null

// Older drafts used the displayed name to link radio buttons. Give each set
// its own identity once, so renaming or reassigning it never merges two sets.
const legacyGroups = new Map()
for (const f of state.fields) {
  if (f.kind !== 'radio' || f.choiceId) continue
  const key = JSON.stringify([f.recipientId, f.group || null])
  if (!f.group || !legacyGroups.has(key)) legacyGroups.set(key, id())
  f.choiceId = legacyGroups.get(key)
}

const choiceHelp = 'Choose one, like ○\u00a0Single or ○\u00a0Married.'
const optionsFor = (f) => state.fields.filter(g => g.kind === 'radio' && g.choiceId === f.choiceId && g.recipientId === f.recipientId)
const activeField = () => state.fields.find(f => f.id === selected)
const choiceTitle = (f) => f.group.trim() || 'Single choice'
const optionTitle = (f) => f.label.trim() || `Option ${optionsFor(f).indexOf(f) + 1}`
const fieldTotal = (fields) => new Set(fields.map(f => f.kind === 'radio' ? `${f.recipientId}/${f.choiceId}` : f.id)).size

// ---- saving -----------------------------------------------------------------

const roles = [['signer', 'Signs'], ['approver', 'Approves'], ['copy', 'Gets a copy']]
const roleOf = (r) => roles.find(([v]) => v === r.role)[1]
const mark = (f) => ['signature', 'initials'].includes(f.kind)
const acting = () => state.recipients.filter((r) => r.role !== 'copy')
const dynamic = () => state.recipients.filter((r) => r.mode !== 'fixed')
const inOrder = () => $('sequential').checked && acting().length > 1
const turn = (r) => inOrder() ? acting().indexOf(r) + 1 : 0
function titleOf(r) {
  const letter = String.fromCharCode(65 + state.recipients.indexOf(r))
  if (r.mode === 'guest') return dynamic().length > 1 ? `Guest ${letter}` : 'Booking guest'
  return r.name.trim() || r.email.trim() || (state.recipients.length > 1 ? `Recipient ${letter}` : 'Recipient')
}
function assignment(r) {
  const position = turn(r)
  const title = titleOf(r)
  if (position) return `${position} · ${title}`
  if (!acting().some(other => other !== r && titleOf(other) === title)) return title
  return `${title} · ${r.email.trim() || String.fromCharCode(65 + state.recipients.indexOf(r))}`
}
function deliveryHint() {
  const copy = state.recipients.some(r => r.role === 'copy') ? ' Copy recipients only get the finished document.' : ''
  const all = copy ? 'Signers and approvers get their invitations at the same time.' : 'Everyone gets their invitation at the same time.'
  return (inOrder() ? 'Each person gets an invitation when the previous person finishes.' : all) + copy
}
const count = (n, item) => `${n} ${item}${n === 1 ? '' : 's'}`
const signature = (r) => state.fields.some((f) => f.recipientId === r.id && f.kind === 'signature')
const fieldCount = (r) => count(fieldTotal(state.fields.filter(f => f.recipientId === r.id)), 'field')
const setting = (key) => {
  const n = root.querySelector(`[data-k="${key}"]`)
  return n.type === 'checkbox' ? n.checked : n.value
}

let revision = data.revision
let timer
let dirty = false
let running = null
let stopped = false
let busy = false
let open = data.reviewIssues ?? []
let saveError = false
const note = $('saved')
const serverIds = new Map()
const real = (key) => serverIds.get(key) ?? key
const share = $('share')
let shared = share?.value
let returnToEvent = null
if (data.template && new URLSearchParams(location.search).has('eventDraft')) {
  const { eventReturn } = await import('./event-draft.js')
  const back = eventReturn()
  if (back) {
    returnToEvent = eventReturn
    $('exit').href = back
    $('exit').querySelector('span').textContent = 'Back to event'
    $('connect').textContent = 'Use for this event'
  }
}

function problems(list, focus = false) {
  const box = $('problems')
  box.hidden = !list.length
  box.replaceChildren(...list.map((t) => make('p', '', t)))
  if (stopped) box.append(button('Reload latest version', () => { dirty = false; location.reload() }))
  if (list.length && focus) box.scrollIntoView({ block: 'nearest' })
}
function fail(res) {
  if (res.conflict) {
    stopped = true
    clearTimeout(timer)
    note.textContent = 'Editing paused'
    $('work').inert = true
    for (const n of root.querySelectorAll('button, input, select, textarea')) n.disabled = true
    for (const dialog of root.querySelectorAll('dialog[open]')) dialog.close()
  }
  problems([res.message], true)
}
async function post(path, entries) {
  const form = new FormData()
  form.append('csrf', data.csrf)
  form.append('revision', revision)
  for (const [k, v] of Object.entries(entries)) form.append(k, v)
  const res = await fetch(`${data.path}/${path}`, { method: 'POST', body: form })
  if (!(res.headers.get('content-type') ?? '').includes('json')) return { ok: false, conflict: res.status !== 413, message: res.status === 413 ? 'That PDF is larger than 10 MB.' : 'The session may have ended. Reload to continue.' }
  return { ...await res.json(), conflict: res.status === 409 }
}
function touch() {
  if (stopped) return
  $('undo').hidden = true
  open = []
  saveError = false
  dirty = true
  note.textContent = 'Saving…'
  refresh()
  clearTimeout(timer)
  timer = setTimeout(save, 700)
}
/** Keep browser IDs stable in options, handlers and undo history. Translate
 * only when sending a snapshot, even for edits made during an earlier save. */
function snapshot() {
  const assigned = (x) => ({ ...x, recipientId: real(x.recipientId) })
  return {
    title: setting('title'), message: setting('message'), ordered: $('sequential').checked, remindDays: setting('remindDays'), deadlineDays: setting('deadlineDays'),
    paymentUrl: setting('paymentUrl'), uploadKeepDays: setting('uploadKeepDays'),
    recipients: state.recipients.map(({ id, role, name, email, auth, accessCode }) => ({ id: real(id), role, name, email, auth, accessCode })),
    fields: state.fields.map(assigned), uploads: state.uploads.map(assigned),
  }
}
async function saveDraft() {
  while (dirty && !stopped) {
    dirty = false
    const draft = snapshot()
    const res = await post('save', { data: JSON.stringify(draft) }).catch(() => ({ ok: false, message: 'No connection. Retrying in 5 seconds.', retry: true }))
    if (!res.ok) {
      dirty = true
      note.textContent = 'Not saved'
      saveError = true
      fail(res)
      refresh()
      if (res.retry) timer = setTimeout(save, 5000)
      return false
    }
    saveError = false
    revision = res.revision
    for (const r of state.recipients) {
      const sent = draft.recipients.find((x) => x.id === real(r.id))
      if (!sent) continue
      serverIds.set(r.id, res.ids[sent.id])
      r.hasCode = sent.auth === 'code' && (!!sent.accessCode?.trim() || r.hasCode)
      if (sent.accessCode?.trim() && sent.accessCode === r.accessCode) {
        r.accessCode = ''
        const n = root.querySelector(`[data-code="${r.id}"]`)
        if (n) { n.value = ''; n.placeholder = 'Set. Type to change it' }
      }
    }
    if (!dirty) open = res.problems
    problems([])
  }
  if (stopped) return false
  note.textContent = 'Saved'
  refresh()
  return true
}
function save() {
  clearTimeout(timer)
  if (stopped) return Promise.resolve(false)
  running ??= saveDraft().finally(() => { running = null })
  return running
}
async function flush() {
  if (running && !(await running)) return false
  return !stopped && (!dirty || save())
}
/** Freeze the draft between the final save and a mutation/navigation. */
async function commit(action) {
  if (busy || stopped) return
  busy = true
  $('work').inert = true
  try {
    if (await flush()) await action()
  } catch {
    fail({ message: 'The connection failed. Reload to check the latest version before trying again.', conflict: true })
  } finally {
    busy = false
    $('work').inert = stopped
  }
}
addEventListener('beforeunload', (e) => { if (dirty || running) { e.preventDefault(); e.returnValue = true } })
for (const n of root.querySelectorAll('[data-k]')) n.addEventListener(n.matches('input:not([type=checkbox]), textarea') ? 'input' : 'change', touch)
share?.addEventListener('change', async () => {
  await commit(async () => {
    const res = await post('share', { team: share.value })
    if (res.ok) shared = share.value
    else fail(res)
  })
  share.value = shared
})

// ---- recipients -------------------------------------------------------------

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
function select(options, value, on, autosave = true) {
  const n = make('select')
  for (const [v, text] of options) n.append(new Option(text, v, false, v === value))
  n.addEventListener('change', () => { on(n.value); if (autosave) touch() })
  return n
}
function button(text, on, className = 'sg-link') {
  const n = make('button', className, text)
  n.type = 'button'
  n.onclick = on
  return n
}
function initials(r) {
  const name = r.name.trim() || r.email.split('@')[0]
  return name.split(/\s+/).slice(0, 2).map(word => word.match(/\p{L}/u)?.[0]).join('').toUpperCase()
}
function badge(r) {
  const position = turn(r)
  const n = make('span', 'ce-badge', position ? String(position) : initials(r))
  if (position) n.classList.toggle('is-turn', true)
  else n.setAttribute('aria-hidden', 'true')
  n.style.setProperty('--ink', inkOf(r.id))
  return n
}
function changePeople() {
  people()
  choices()
  uploads()
  draw()
  touch()
}
function confirmChange(title, text, label, targets, apply) {
  const dialog = $('confirm')
  dialog.returnValue = ''
  dialog.querySelector('h2').textContent = title
  $('consequence').textContent = text
  $('transfer').hidden = !targets.length
  const picker = $('transfer').querySelector('select')
  picker.required = !!targets.length
  picker.replaceChildren(new Option('Choose what to do', ''), ...targets.map((r) => new Option(`Reassign to ${assignment(r)}`, r.id)), new Option('Remove assigned items', 'remove'))
  $('confirm-change').textContent = label
  dialog.onclose = () => { if (!stopped && dialog.returnValue === 'change') apply(picker.value === 'remove' ? '' : picker.value) }
  dialog.showModal()
}
function changeRole(r, role) {
  const fields = state.fields.filter((f) => f.recipientId === r.id && (role === 'approver' ? mark(f) : role !== 'signer'))
  const files = role && role !== 'copy' ? [] : state.uploads.filter((u) => u.recipientId === r.id)
  const affected = [...fields, ...files]
  const apply = (to) => {
    const prev = structuredClone(state)
    if (role) r.role = role
    else state.recipients.splice(state.recipients.indexOf(r), 1)
    if (to) for (const x of affected) x.recipientId = to
    else {
      state.fields = state.fields.filter((f) => !fields.includes(f))
      state.uploads = state.uploads.filter((u) => !files.includes(u))
    }
    if (role === 'copy') Object.assign(r, { auth: 'none', accessCode: '', hasCode: false })
    changePeople()
    if (role) $('people').children[state.recipients.indexOf(r)].querySelector('.ce-role select').focus({ preventScroll: true })
    const undo = $('undo')
    undo.hidden = false
    undo.replaceChildren(make('span', '', affected.length ? `${count(affected.length, 'item')} ${to ? 'reassigned' : 'removed'}.` : role ? 'Role updated.' : 'Recipient removed.'), button('Undo', () => {
      Object.assign(state, prev)
      changePeople()
    }))
  }
  if (!affected.length && role && !(r.auth === 'code' && role === 'copy')) return apply('')
  const targets = affected.length ? acting().filter((x) => x !== r && (x.role === 'signer' || !fields.some(mark))) : []
  const items = [fields.length && count(fields.length, 'field'), files.length && count(files.length, 'file request')].filter(Boolean).join(' and ')
  const consequence = items ? `${items} will be removed${targets.length ? ' unless you reassign them' : ''}.`
    : role ? 'Copy recipients receive the completed PDF without verification.' : 'This recipient will no longer take part.'
  confirmChange(`${role ? 'Change the role of' : 'Remove'} ${titleOf(r)}?`, consequence, role ? 'Change role' : 'Remove recipient', targets, apply)
}
for (const r of state.recipients) r.mode = data.template && !r.email ? r.name ? 'placeholder' : 'guest' : 'fixed'

const recipientModes = [
  ['guest', 'Booking guest', 'Use the guest’s booking details or enter them for a one-time send.'],
  ['fixed', 'Fixed recipient', 'Save one person’s details for every send.'],
  ['placeholder', 'Fill in each time', 'Name a role now. Choose the person when you send.'],
]
function recipientPicker(r, index) {
  const group = make('div', 'ce-modes')
  group.setAttribute('role', 'radiogroup')
  group.setAttribute('aria-label', `Recipient type for ${assignment(r)}`)
  for (const [value, title, description] of recipientModes) {
    const card = make('label', 'ce-mode')
    const radio = Object.assign(make('input'), { type: 'radio', name: `recipient-type-${r.id}`, value, checked: r.mode === value })
    radio.addEventListener('change', () => {
      const update = () => {
        Object.assign(r, { mode: value, name: '', email: '' })
        changePeople()
        $('people').children[index].querySelector('input[type=radio]:checked').focus()
      }
      if (!r.name && !r.email) return update()
      // The browser has already checked the new choice. Restore the saved
      // choice until the user explicitly agrees to clear these details.
      const previous = group.querySelector(`input[value="${r.mode}"]`)
      previous.checked = true
      previous.focus()
      const clear = r.mode === 'fixed' ? 'the saved name and email' : 'the role label'
      confirmChange('Change recipient type?', `This clears ${clear}. Assigned fields and file requests stay in place.`, 'Change type', [], update)
    })
    card.append(radio, make('strong', '', title), make('small', '', description))
    group.append(card)
  }
  return group
}

$('order').addEventListener('change', changePeople)
function moveRecipient(r, direction) {
  const other = acting()[turn(r) - 1 + direction]
  if (!other) return
  // Copies have no turn. Leave them in place when swapping two signers or approvers.
  const list = state.recipients
  const from = list.indexOf(r)
  const to = list.indexOf(other)
  list[from] = other
  list[to] = r
  changePeople()
  const card = $('people').children[to]
  card.querySelector('.ce-shift button:not(:disabled)').focus({ preventScroll: true })
  card.scrollIntoView({ block: 'nearest' })
}
function people() {
  const host = $('people')
  $('order').hidden = acting().length < 2
  $('order-hint').hidden = $('order').hidden
  $('order-hint').textContent = deliveryHint()
  $('add-person').disabled = state.recipients.length >= data.limits.people
  host.replaceChildren(...state.recipients.map((r, i) => {
    const card = make('fieldset', 'ce-recipient')
    card.style.setProperty('--ink', inkOf(r.id))
    card.dataset.recipient = r.id
    const legend = make('legend', 'pu-sr', assignment(r))
    card.append(legend)
    const row = make('div', 'ce-recipient-row')
    const recipientName = () => data.template && r.mode === 'guest' ? 'Who receives this?' : titleOf(r)
    const who = make('strong', '', recipientName())
    const role = select(roles, r.role, (value) => { role.value = r.role; changeRole(r, value) }, false)
    role.setAttribute('aria-label', `Role for ${assignment(r)}`)
    const action = make('div', 'ce-role')
    action.append(role)
    const avatar = badge(r)
    row.append(avatar, who, action)
    card.append(row)
    if (data.template) card.append(recipientPicker(r, i))
    const pair = make('div', 'ce-pair')
    const names = () => {
      who.textContent = recipientName()
      if (!turn(r)) avatar.textContent = initials(r)
      legend.textContent = assignment(r)
      role.setAttribute('aria-label', `Role for ${legend.textContent}`)
      choices()
      uploads()
    }
    if (r.mode !== 'fixed' && dynamic().length > 1) {
      card.append(make('p', 'pu-help', 'To connect an event, keep one guest and set all other recipients to fixed.'))
    } else if (r.mode === 'placeholder') {
      card.append(make('p', 'pu-help', 'If you connect an event, the booking guest fills this role.'))
    }
    if (r.mode !== 'guest') {
      pair.append(field(r.mode === 'fixed' ? 'Name' : 'Role label', input(r.name, (v) => { r.name = v; names() }, { maxLength: 100, autocomplete: 'off', placeholder: r.mode === 'fixed' ? 'Full name' : 'Client' })))
      if (r.mode === 'fixed') pair.append(field('Email', input(r.email, (v) => { r.email = v; names() }, { type: 'email', maxLength: 254, autocomplete: 'off', placeholder: 'name@example.com' })))
      card.append(pair)
    }
    const actions = make('div', 'ce-actions')
    if (r.mode === 'fixed' && data.me.email && !state.recipients.some((x) => x.email === data.me.email)) actions.append(button('This is me', () => { Object.assign(r, data.me); changePeople() }))
    const position = turn(r)
    if (position) {
      const shift = make('div', 'ce-shift')
      for (const direction of [-1, 1]) {
        const move = button(direction < 0 ? '↑' : '↓', () => moveRecipient(r, direction), '')
        move.title = direction < 0 ? 'Move up' : 'Move down'
        move.setAttribute('aria-label', move.title)
        move.disabled = direction < 0 ? position === 1 : position === acting().length
        shift.append(move)
      }
      actions.append(shift)
    }
    if (state.recipients.length > 1) actions.append(button('Remove', () => changeRole(r, null)))
    if (r.role !== 'copy') {
      const opts = make('details', 'ce-options')
      opts.open = r.auth !== 'none'
      opts.append(make('summary', '', 'Verification'))
      opts.append(field('Before opening', select([['none', 'Email link only'], ['email', 'One-time code by email'], ['code', 'Access code I provide']], r.auth, (v) => {
        r.auth = v
        r.accessCode = ''
        people()
      })))
      if (r.auth === 'code') {
        const code = input(r.accessCode ?? '', (v) => { r.accessCode = v }, { type: 'password', maxLength: 40, autocomplete: 'new-password', placeholder: r.hasCode ? 'Set. Type to change it' : 'At least 4 characters' })
        code.dataset.code = r.id
        opts.append(field('Access code', code))
      }
      actions.prepend(opts)
    }
    card.append(actions)
    return card
  }))
}
$('add-person').onclick = () => {
  if (state.recipients.length >= data.limits.people) return
  state.recipients.push({ id: id(), role: 'signer', mode: 'fixed', name: '', email: '', auth: 'none', hasCode: false })
  changePeople()
  $('people').lastElementChild.querySelector('.ce-pair input').focus()
}
function choices() {
  const list = acting()
  if (!list.some((r) => r.id === forId)) forId = list[0]?.id ?? null
  const pick = $('for')
  pick.replaceChildren(...list.map((r) => new Option(`${assignment(r)} · ${roleOf(r)}`, r.id, false, r.id === forId)))
  root.style.setProperty('--ink', inkOf(forId))
  const approver = list.find((r) => r.id === forId)?.role === 'approver'
  for (const b of $('kinds').children) b.disabled = !forId || (approver && mark(b.dataset))
  arm(null)
}
$('for').addEventListener('change', (e) => { forId = e.target.value; pick(null); choices() })

// ---- fields -----------------------------------------------------------------

const clamp = (v, max) => Math.max(0, Math.min(max, v))
function add(kind, layer, cx, cy) {
  if (stopped || busy || !forId || !layer) return
  if (state.fields.length >= data.limits.fields) return problems([`Place up to ${data.limits.fields} fields.`], true)
  const sheet = layer.parentElement
  const page = pages.get(sheet.dataset.doc)[sheet.dataset.page]
  const w = Math.min(0.9, SIZE[kind][0] / page[0])
  const h = Math.min(0.9, SIZE[kind][1] / page[1])
  const f = {
    id: id(), documentId: sheet.dataset.doc, recipientId: forId, kind, page: Number(sheet.dataset.page), x: clamp(cx - w / 2, 1 - w), y: clamp(cy - h / 2, 1 - h), w, h,
    required: kind !== 'checkbox', label: '', group: '', ...(kind === 'radio' ? { choiceId: id() } : {}), options: kind === 'dropdown' ? ['Option 1', 'Option 2'] : [],
  }
  state.fields.push(f)
  selected = f.id
  draw()
  touch()
  layers.get(`${f.documentId}/${f.page}`).querySelector(`[data-id="${f.id}"]`)?.focus({ preventScroll: true })
}

function describeField(node, f) {
  const who = state.recipients.find(r => r.id === f.recipientId)
  const name = f.kind === 'radio' ? `${choiceTitle(f)} · ${optionTitle(f)}` : LABEL[f.kind]
  node.title = `${name} · ${who ? titleOf(who) : ''}`
  node.setAttribute('aria-label', `${name} for ${who ? titleOf(who) : ''}, page ${f.page + 1}. Arrow keys move it, Delete removes it.`)
}

function draw() {
  for (const layer of layers.values()) layer.replaceChildren()
  const active = activeField()
  if (!active) selected = null
  const group = active?.kind === 'radio' ? optionsFor(active) : []
  for (const f of state.fields) {
    if (f.unplaced) continue
    const layer = layers.get(`${f.documentId}/${f.page}`)
    if (!layer) continue
    const node = make('div', `cf cf-${f.kind}${f.id === selected ? ' is-on' : ''}`)
    node.dataset.id = f.id
    node.classList.toggle('is-related', group.includes(f))
    describeField(node, f)
    node.tabIndex = 0
    node.setAttribute('role', 'button')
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
  if (f.kind === 'radio') {
    arm(null)
    const options = optionsFor(f)
    const index = options.indexOf(f)
    selected = (options[index + 1] ?? options[index - 1])?.id ?? null
  }
  state.fields = state.fields.filter((x) => x !== f)
  draw()
  touch()
}
function pick(fieldId) {
  if (selected === fieldId) return
  if (placing) arm(null)
  selected = fieldId
  highlightFields()
  panel()
}
function highlightFields() {
  const f = activeField()
  const related = new Set(f?.kind === 'radio' ? optionsFor(f).map(o => o.id) : [])
  for (const n of root.querySelectorAll('.cf')) {
    n.classList.toggle('is-on', n.dataset.id === selected)
    n.classList.toggle('is-related', related.has(n.dataset.id))
  }
}
function move(e, f, node, layer) {
  if (e.button) return
  e.preventDefault()
  e.stopPropagation()
  node.focus({ preventScroll: true })
  pick(f.id)
  const size = e.target.tagName === 'I'
  arm(null)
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
  node.addEventListener('lostpointercapture', end, { once: true })
}

/** What the selected field can be set to. */
function panel() {
  const host = $('field')
  const f = activeField()
  host.className = f?.kind === 'radio' ? 'ce-choice' : ''
  host.hidden = !f
  if (!f) { host.replaceChildren(); return }
  const redraw = () => {
    const n = root.querySelector(`.cf[data-id="${f.id}"] span`)
    if (n) n.textContent = f.label || LABEL[f.kind]
  }
  const heading = make('div', 'ce-section-title')
  heading.append(make('h3', '', LABEL[f.kind]), button('Done', () => pick(null)))
  if (f.kind === 'radio') return choicePanel(host, heading, f)
  const parts = [heading]
  if (['name', 'email', 'date'].includes(f.kind)) parts.push(make('p', 'pu-help', 'Daybound fills this in automatically.'))
  parts.push(field('Assigned to', select(acting().filter((r) => r.role === 'signer' || !['signature', 'initials'].includes(f.kind)).map((r) => [r.id, assignment(r)]), f.recipientId, (v) => { f.recipientId = v; forId = v; choices(); draw() })))
  if (['text', 'number', 'checkbox', 'dropdown'].includes(f.kind)) {
    parts.push(field('Label', input(f.label, (v) => { f.label = v; redraw() }, { maxLength: 80, placeholder: 'For example: Company' })))
    const need = make('label', 'pu-check')
    const box = Object.assign(make('input'), { type: 'checkbox', checked: f.required })
    box.addEventListener('change', () => { f.required = box.checked; touch() })
    need.append(box, f.kind === 'checkbox' && f.group ? ' At least 1 of the group is needed' : ' Must be filled in')
    parts.push(need)
  }
  if (f.kind === 'checkbox') parts.push(field('Group (optional)', input(f.group, (v) => { f.group = v }, { maxLength: 40 })))
  if (f.kind === 'dropdown') {
    const area = Object.assign(make('textarea'), { rows: 4, value: f.options.join('\n') })
    area.addEventListener('input', () => { f.options = area.value.split('\n').map((v) => v.trim()).filter(Boolean); touch() })
    parts.push(field('Choices, one per line', area))
  }
  parts.push(button('Remove field', () => remove(f)))
  host.replaceChildren(...parts)
  host.scrollTop = 0
}

// A choice is edited as one field, but each option has its own position on a PDF.
function addOption(f) {
  if (busy || stopped) return
  if (state.fields.length >= data.limits.fields) return problems([`Place up to ${data.limits.fields} fields.`], true)
  const options = optionsFor(f)
  const next = { ...f, id: id(), label: '', required: options.some(o => o.required), unplaced: true }
  state.fields.push(next)
  arm(null)
  pick(next.id)
  touch()
  const control = $('field').querySelector(`[data-option="${next.id}"] input`)
  control.focus({ preventScroll: true })
  control.scrollIntoView({ block: 'nearest' })
}

function placeOption(f, layer, cx, cy) {
  if (busy || stopped || !state.fields.includes(f)) return
  const { doc, page } = layer.parentElement.dataset
  const before = pages.get(f.documentId)[f.page]
  const after = pages.get(doc)[page]
  f.w = Math.min(.9, f.w * before[0] / after[0])
  f.h = Math.min(.9, f.h * before[1] / after[1])
  f.documentId = doc
  f.page = Number(page)
  f.x = clamp(cx - f.w / 2, 1 - f.w)
  f.y = clamp(cy - f.h / 2, 1 - f.h)
  delete f.unplaced
  selected = f.id
  arm(null)
  draw()
  touch()
  layer.querySelector(`[data-id="${f.id}"]`)?.focus({ preventScroll: true })
}

function showOption(f) {
  arm(null)
  pick(f.id)
  const node = root.querySelector(`.cf[data-id="${f.id}"]`)
  node?.scrollIntoView({ block: 'center' })
  node?.focus({ preventScroll: true })
}

function choicePanel(host, heading, f) {
  const options = optionsFor(f)
  const name = input(f.group, v => {
    for (const o of options) o.group = v
    syncNames()
  }, { maxLength: 40, placeholder: 'Marital status' })
  const rows = make('div', 'ce-options')
  const placed = options.filter(o => !o.unplaced)
  const caption = make('div', 'ce-option-caption')
  caption.append(make('strong', '', 'Options'), make('span', '', options.length < 2 ? 'Add one more' : `${placed.length} of ${options.length} placed`))
  const addButton = button('+ Add option', () => addOption(activeField()), 'ce-option-add')
  const labels = []
  function syncNames() {
    for (const o of options) {
      const node = root.querySelector(`.cf[data-id="${o.id}"]`)
      if (node) describeField(node, o)
    }
  }
  name.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); labels[0].focus() }
  })
  for (const [i, o] of options.entries()) {
    const row = make('div', 'ce-option')
    row.dataset.option = o.id
    const label = input(o.label, v => { o.label = v; syncNames() }, {
      maxLength: 80, placeholder: `Option ${i + 1}`,
    })
    labels.push(label)
    label.setAttribute('aria-label', `Option ${i + 1}`)
    label.addEventListener('focus', () => {
      arm(null)
      selected = o.id
      highlightFields()
    })
    label.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing) return
      e.preventDefault()
      if (labels[i + 1]) labels[i + 1].focus()
      else addOption(o)
    })
    const action = make('button', 'ce-option-position', o.unplaced ? 'Place' : 'Placed')
    action.type = 'button'
    action.title = o.unplaced ? 'Drag onto the PDF or select where to place it' : `Show on page ${o.page + 1}`
    action.setAttribute('aria-label', o.unplaced ? `Place option ${i + 1}` : `Show option ${i + 1} on page ${o.page + 1}`)
    if (o.unplaced) {
      row.classList.toggle('is-pending', true)
      enablePlacement(action, 'radio', o)
    } else action.onclick = () => showOption(o)
    const removeButton = button('×', () => remove(o), 'ce-option-remove')
    removeButton.setAttribute('aria-label', `Remove option ${i + 1}`)
    removeButton.title = 'Remove option'
    row.append(label, action, removeButton)
    rows.append(row)
  }
  const recipient = select(acting().map(r => [r.id, assignment(r)]), f.recipientId, v => {
    for (const o of options) o.recipientId = v
    forId = v
    choices()
    draw()
  })
  const need = make('label', 'pu-check')
  const box = Object.assign(make('input'), { type: 'checkbox', checked: options.some(o => o.required) })
  box.addEventListener('change', () => {
    for (const o of options) o.required = box.checked
    touch()
  })
  need.append(box, ' Required')
  const clear = button('Remove group', () => {
    if (options.length === 1) return remove(f)
    confirmChange(`Remove ${choiceTitle(f)}?`, `All ${options.length} options will be removed.`, 'Remove group', [], () => {
      state.fields = state.fields.filter(o => !options.includes(o))
      arm(null)
      draw()
      touch()
    })
  })
  const footer = make('div', 'ce-choice-footer')
  footer.append(need, clear)
  const help = make('p', 'ce-option-help', 'Drag “Place” onto the PDF or tap it to start.')
  help.hidden = placed.length === options.length
  const prevScroll = host.scrollTop
  host.replaceChildren(heading, make('p', 'ce-choice-help', choiceHelp), field('Group name', name),
    caption, rows, addButton, help, field('Assigned to', recipient), footer)
  host.scrollTop = prevScroll
}

/** The layer under a point on screen, and where on it. */
function under(x, y) {
  for (const layer of layers.values()) {
    const r = layer.getBoundingClientRect()
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return { layer, x: (x - r.left) / r.width, y: (y - r.top) / r.height }
  }
  return null
}
// Keep the document titles in the PDF visible below the sticky toolbar.
function paperTop() {
  const tools = root.querySelector('.ce-tools')
  const top = parseFloat(getComputedStyle(tools).top) || 0
  return top + (matchMedia('(max-width: 860px)').matches ? tools.offsetHeight : 0) + 8
}
function paperMiddle() {
  return (innerHeight + paperTop()) / 2
}
if (data.documents.length > 1) {
  const strip = $('doc-links')
  const sections = [...$('docs').children]
  let current = -1
  function highlight(index) {
    if (index === current) return
    if (current >= 0) strip.children[current].setAttribute('aria-current', 'false')
    current = index
    const active = strip.children[index]
    active.setAttribute('aria-current', 'true')
    // Scroll just the list. Moving the page here would interrupt PDF scrolling.
    const item = active.getBoundingClientRect()
    const view = strip.getBoundingClientRect()
    if (item.left < view.left || item.right > view.right) strip.scrollLeft += item.left - view.left
    if (item.top < view.top || item.bottom > view.bottom) strip.scrollTop += item.top - view.top
  }
  data.documents.forEach((doc, index) => {
    const link = button('', () => {
      if (activeField()?.kind !== 'radio') { arm(null); pick(null) }
      const section = sections[index]
      // The dashboard already reserves scroll padding above all targets.
      section.style.scrollMarginTop = Math.max(0, paperTop() - (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0)) + 'px'
      section.scrollIntoView({ block: 'start' })
      highlight(index)
    }, 'ce-doc-link')
    link.title = doc.name
    link.setAttribute('aria-label', `${index + 1} ${doc.name}`)
    // On a narrow screen, keep a filename's distinguishing suffix visible.
    const title = make('strong')
    const chars = Array.from(doc.name)
    if (chars.length > 16) {
      title.append(make('bdi', '', chars.slice(0, -7).join('')), make('bdi', '', chars.slice(-7).join('')))
    } else title.append(make('bdi', '', doc.name))
    link.append(make('span', '', String(index + 1)), title)
    strip.append(link)
  })
  $('jump').hidden = false
  const trackDocument = () => {
    if (root.dataset.step !== 'place') return
    const middle = paperMiddle()
    const index = sections.findLastIndex(section => section.getBoundingClientRect().top <= middle)
    highlight(Math.max(0, index))
  }
  addEventListener('scroll', trackDocument, { passive: true })
  addEventListener('resize', trackDocument)
  highlight(0)
}

function arm(kind, option = null) {
  if (kind && !option) pick(null)
  armed = kind
  placing = option
  root.classList.toggle('is-armed', !!kind)
  root.classList.toggle('is-placing', !!option)
  const hint = $('hint')
  if (option) {
    hint.replaceChildren(make('span', '', `Tap the PDF to place “${optionTitle(option)}”.`), button('Cancel', () => arm(null)))
  } else {
    hint.textContent = !forId ? 'Add a signer in Prepare to place fields.' : kind
      ? `Tap the PDF to place ${LABEL[kind]} for ${titleOf(state.recipients.find(r => r.id === forId))}.`
      : 'Drag a field onto the PDF, or choose one and tap the page.'
  }
  for (const b of $('kinds').children) b.setAttribute('aria-pressed', String(!option && b.dataset.kind === kind))
}
const paths = {
  signature: 'M3 17Q10 1 11 6C12 10 4 22 12 14S11 19 17 14Q20 11 21 14M3 20H21',
  initials: 'M2 19L7 5L12 19M4 14H10M15 5V19H18Q25 16 18 12Q24 6 18 5ZM15 12H18',
  date: 'M4 6H20V20H4ZM4 10H20M8 3V7M16 3V7M8 15H11',
  name: 'M8 8a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M5 20Q5 14 12 14T19 20',
  email: 'M3 5H21V19H3ZM3 6L12 13L21 6',
  text: 'M5 8V5H19V8M12 5V19M8 19H16',
  number: 'M10 4L6 20M18 4L14 20M4 9H21M3 15H20',
  checkbox: 'M4 4H20V20H4ZM8 12L11 15L16 9',
  radio: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',
  dropdown: 'M3 5H21V19H3ZM8 10L12 14L16 10',
}
for (const kind of data.kinds) {
  const b = make('button', '', LABEL[kind])
  b.type = 'button'
  b.dataset.kind = kind
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  path.setAttribute('d', paths[kind])
  svg.append(path)
  b.prepend(svg)
  b.setAttribute('aria-pressed', 'false')
  if (kind === 'radio') {
    b.title = choiceHelp
    b.setAttribute('aria-description', choiceHelp)
    const explain = () => { if (!armed) $('hint').textContent = choiceHelp }
    const reset = () => { if (!armed) arm(null) }
    b.addEventListener('mouseenter', explain)
    b.addEventListener('mouseleave', reset)
    b.addEventListener('focus', explain)
    b.addEventListener('blur', reset)
  }
  enablePlacement(b, kind)
  $('kinds').append(b)
}

function enablePlacement(b, kind, option = null) {
  const drop = (layer, x, y) => {
    if (option) return placeOption(option, layer, x, y)
    arm(null)
    add(kind, layer, x, y)
  }
  let dragged = false
  b.addEventListener('pointerdown', (e) => {
    if (e.button || b.disabled) return
    dragged = false
    if (e.pointerType === 'touch') return
    const from = [e.clientX, e.clientY]
    let ghost = null
    const go = (m) => {
      if (!ghost && Math.hypot(m.clientX - from[0], m.clientY - from[1]) > 6) {
        ghost = make('div', 'ce-ghost', option ? optionTitle(option) : LABEL[kind])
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
      if (at) drop(at.layer, at.x, at.y)
    }
    addEventListener('pointermove', go)
    addEventListener('pointerup', end)
    addEventListener('pointercancel', end)
  })
  b.addEventListener('click', (e) => {
    if (dragged && e.detail) return void (dragged = false)
    // From the keyboard there is no pointer to click with: it goes on the page in view.
    if (e.detail === 0 && layers.size) {
      // A keyboard placement starts beside the last option. Arrow keys fine-tune it.
      const prev = option && optionsFor(option).findLast(o => !o.unplaced)
      if (prev) {
        const offset = prev.y + 2.5 * prev.h < 1 ? 2 : -1
        const layer = layers.get(`${prev.documentId}/${prev.page}`)
        drop(layer, prev.x + prev.w / 2, prev.y + prev.h * offset)
        layer.querySelector(`[data-id="${option.id}"]`)?.scrollIntoView({ block: 'center' })
        return
      }
      const middle = paperMiddle()
      const near = [...layers.values()].sort((p, q) => {
        const gap = (l) => { const r = l.getBoundingClientRect(); return Math.max(r.top - middle, middle - r.bottom, 0) }
        return gap(p) - gap(q)
      })[0]
      const r = near.getBoundingClientRect()
      return drop(near, 0.5, clamp((middle - r.top) / r.height, 0.95))
    }
    if (option) {
      selected = option.id
      highlightFields()
      arm('radio', option)
    } else arm(armed === kind ? null : kind)
  })
}
// A touch scroll must never plant a field.
$('docs').addEventListener('click', (e) => {
  if (e.target.closest('.cf, .cp-fail')) return
  if (!armed) return pick(null)
  const at = under(e.clientX, e.clientY)
  if (!at) return
  e.preventDefault()
  if (placing) return placeOption(placing, at.layer, at.x, at.y)
  const kind = armed
  arm(null)
  add(kind, at.layer, at.x, at.y)
})
addEventListener('keydown', (e) => { if (e.key === 'Escape') { arm(null); pick(null) } })

// ---- files ------------------------------------------------------------------

const updateDocument = (path, entries) => commit(async () => {
  note.textContent = 'Updating…'
  const res = await post(path, entries)
  if (res.ok) return location.reload()
  note.textContent = 'Saved'
  fail(res)
})
$('doc-list').replaceChildren(...data.documents.map((d) => {
  const row = make('li')
  row.append(make('strong', 'ce-pdf', 'PDF'), make('span', '', d.name), make('small', '', count(d.pages.length, 'page')))
  if (data.documents.length > 1) {
    row.append(button('Remove', () => {
      const n = state.fields.filter((f) => f.documentId === d.id).length
      confirmChange(`Remove ${d.name}?`, n ? `This also removes ${count(n, 'field')} from the PDF.` : 'This cannot be undone.', 'Remove PDF', [], () => updateDocument('documents/remove', { document: d.id }))
    }))
  }
  return row
}))
const addDoc = $('add-doc')
addDoc.hidden = data.documents.length >= data.limits.documents
addDoc.querySelector('input').addEventListener('change', async (e) => {
  const file = e.target.files[0]
  if (file) await updateDocument('documents', { file })
  e.target.value = ''
})

function uploads() {
  $('request-summary').textContent = state.uploads.length
    ? count(state.uploads.length, 'file') + ' requested'
    : 'Collect supporting documents from signers or approvers.'
  $('retention').hidden = !state.uploads.length
  $('add-upload').disabled = !acting().length || state.uploads.length >= 10
  $('uploads').replaceChildren(...state.uploads.map((u, i) => {
    const row = make('div', 'ce-request')
    row.setAttribute('role', 'group')
    row.setAttribute('aria-label', `File request ${i + 1}`)
    const description = Object.assign(make('textarea'), {
      value: u.description ?? '', rows: 2, maxLength: 500,
      placeholder: 'Explain what to send and why you need it.',
    })
    description.addEventListener('input', () => { u.description = description.value; touch() })
    row.style.setProperty('--ink', inkOf(u.recipientId))
    const required = make('label', 'pu-check')
    const box = Object.assign(make('input'), { type: 'checkbox', checked: u.required })
    box.addEventListener('change', () => { u.required = box.checked; touch() })
    required.append(box, ' Required')
    const actions = make('div', 'ce-request-actions')
    actions.append(required, button('Remove', () => { state.uploads.splice(i, 1); uploads(); touch() }))
    row.append(
      field('File requested', input(u.label, (v) => { u.label = v }, { maxLength: 80, placeholder: 'Proof of address' })),
      field('From', select(acting().map((r) => [r.id, assignment(r)]), u.recipientId, (v) => { u.recipientId = v; row.style.setProperty('--ink', inkOf(v)) })),
      field('Description (optional)', description),
      actions,
    )
    return row
  }))
}
$('add-upload').onclick = () => {
  if (!acting().length || state.uploads.length >= 10) return
  state.uploads.push({ id: id(), recipientId: acting()[0].id, label: '', required: true })
  uploads()
  touch()
  $('uploads').lastElementChild.querySelector('input').focus()
}

// ---- steps and review -------------------------------------------------------

function go(stage, initial = false) {
  if (busy || stopped) return
  root.dataset.step = stage
  for (const n of root.querySelectorAll('[data-stage]')) n.hidden = n.dataset.stage !== stage
  for (const n of root.querySelectorAll('nav [data-go]')) {
    if (n.dataset.go === stage) n.setAttribute('aria-current', 'step')
    else n.removeAttribute('aria-current')
  }
  arm(null)
  pick(null)
  if (stage === 'place') draw()
  if (stage === 'review' && !initial) {
    // Returning from the event chooser already includes a fresh checklist.
    dirty = true
    note.textContent = 'Saving…'
    save()
  }
  refresh()
  root.querySelector(`[data-heading="${stage}"]`).focus({ preventScroll: true })
  root.scrollIntoView({ block: 'start' })
}
for (const n of root.querySelectorAll('[data-go]')) n.onclick = () => go(n.dataset.go)
$('exit').addEventListener('click', (e) => {
  if (stopped || e.metaKey || e.ctrlKey || e.shiftKey) return
  e.preventDefault()
  commit(() => location.assign($('exit').href))
})

function issues() {
  const list = []
  const issue = (text, stage, person, f) => list.push({ text, stage, person, f })
  if (!setting('title').trim()) issue('Give the document a title.', 'prepare')
  if (!state.recipients.some((r) => r.role === 'signer')) issue('Add a signer.', 'prepare')
  for (const r of state.recipients) {
    if (r.mode === 'fixed' && (!r.name.trim() || !/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(r.email.trim()))) issue(`Add a name and a valid email for ${titleOf(r)}.`, 'prepare', r)
    if (r.mode === 'placeholder' && !r.name.trim()) issue(`Give ${titleOf(r)} a role label.`, 'prepare', r)
    if (r.auth === 'code' && !r.hasCode && !(r.accessCode?.trim().length >= 4)) issue(`Set an access code for ${titleOf(r)}.`, 'prepare', r)
    if (r.role === 'signer' && !signature(r)) issue(`Place a signature for ${titleOf(r)}.`, 'place', r)
  }
  if (state.uploads.some((u) => !u.label.trim())) issue('Name each requested file.', 'prepare')
  const checked = new Set()
  for (const f of state.fields) {
    if (f.kind === 'dropdown' && new Set(f.options).size < 2) issue(`Add two dropdown choices on page ${f.page + 1}.`, 'place', null, f)
    if (f.kind !== 'radio' || checked.has(f)) continue
    const options = optionsFor(f)
    for (const o of options) checked.add(o)
    const pending = options.find(o => o.unplaced)
    if (pending) issue(`Place “${optionTitle(pending)}” in ${choiceTitle(f)}.`, 'place', null, pending)
    else if (options.length < 2) issue(`Add another option to ${choiceTitle(f)}.`, 'place', null, f)
  }
  if (!list.length) for (const text of open) issue(text, 'prepare')
  return list
}
const canConnect = () => dynamic().length === 1
function fix({ stage, person, f }) {
  go(stage)
  if (stage === 'prepare') {
    const missing = state.uploads.findIndex((u) => !u.label.trim())
    if (!person && missing >= 0) {
      $('request-settings').open = true
      $('uploads').children[missing].querySelector('input').focus()
    } else if (person) root.querySelector(`[data-recipient="${person.id}"]`)?.scrollIntoView({ block: 'center' })
    else root.querySelector('#ce-title').focus()
  } else if (f?.unplaced) {
    pick(f.id)
    arm('radio', f)
    layers.get(`${f.documentId}/${f.page}`)?.scrollIntoView({ block: 'center' })
  } else if (f) {
    const n = root.querySelector(`.cf[data-id="${f.id}"]`)
    n?.focus({ preventScroll: true })
    n?.scrollIntoView({ block: 'center' })
  } else if (person) {
    forId = person.id
    choices()
    arm('signature')
  }
}
function refresh() {
  if (stopped) return
  const list = issues()
  const step = root.dataset.step
  if (step === 'prepare') {
    const missing = list.find((x) => x.stage === 'prepare')
    const checks = [
      [true, count(data.documents.length, 'PDF')],
      [!missing, missing?.text || count(state.recipients.length, 'recipient')],
      [!list.some((x) => x.stage === 'place'), list.find((x) => x.stage === 'place')?.text || count(fieldTotal(state.fields), 'field')],
    ]
    $('checks').replaceChildren(...checks.map(([ok, text]) => make('li', ok ? 'is-ready' : '', text)))
  } else if (step === 'place') {
    // A saved draft may have pending options without any circle on the page.
    const pending = list.filter(i => i.f?.kind === 'radio')
    $('unfinished').hidden = !pending.length
    $('unfinished').replaceChildren(...pending.map(i => button(i.text, () => fix(i))))
    $('progress').replaceChildren(...acting().map((r) => {
      const row = make('li')
      const pickPerson = button('', () => { pick(null); forId = r.id; choices() }, 'ce-pick')
      pickPerson.append(badge(r), make('span', '', titleOf(r)), make('small', '', r.role === 'signer' && !signature(r) ? 'Needs signature' : fieldCount(r)))
      row.append(pickPerson)
      return row
    }))
  } else {
    $('summary').textContent = setting('title')
    $('sequence').hidden = state.recipients.length < 2
    $('sequence').textContent = deliveryHint()
    $('reviewed').replaceChildren(...state.recipients.map((r) => {
      const row = make('li')
      const name = make('div')
      const details = [r.mode === 'guest' && canConnect() ? 'Details from the booking' : r.mode !== 'fixed' ? 'Entered when used' : r.email, r.auth === 'code' ? 'Access code' : r.auth === 'email' ? 'Email verification' : '']
      name.append(make('strong', '', titleOf(r)), make('small', '', details.filter(Boolean).join(' · ')))
      const requests = state.uploads.filter((u) => u.recipientId === r.id)
      for (const u of requests) {
        const file = make('small', 'ce-review-request')
        file.append(make('b', '', u.label), u.required ? ' · Required file' : ' · Optional file')
        if (u.description?.trim()) file.append(make('span', '', u.description.trim()))
        name.append(file)
      }
      row.append(badge(r), name, make('span', '', roleOf(r) + (r.role === 'copy' ? '' : ` · ${fieldCount(r)}`)))
      return row
    }))
    $('ready').textContent = saveError ? 'Changes not saved' : list.length ? `${count(list.length, 'item')} to fix` : data.template ? 'Template ready' : data.ready ? 'Ready to send' : 'Draft prepared'
    $('issues').replaceChildren(...list.map((i) => {
      const li = make('li')
      li.append(button(i.text, () => fix(i)))
      return li
    }))
    if (data.template) {
      if ($('flush')) $('flush').disabled = saveError || !!list.length
      $('connect').disabled = saveError || !!list.length || !canConnect()
      const guest = dynamic()[0]
      const guestInfo = guest?.mode === 'placeholder' ? `The booking guest fills the “${titleOf(guest)}” role.` : 'The guest’s details come from the booking.'
      $('connect-info').textContent = canConnect()
        ? `${guestInfo} ${data.connection ? 'Once connected, edit a copy to change this template.' : returnToEvent ? 'Return to your event to confirm when to send.' : 'Choose an event type and when to send.'}`
        : 'To connect an event, choose one booking guest and set all other recipients to fixed.'
    } else $('send').disabled = $('later').disabled = saveError || !!list.length || !data.ready
  }
}

// ---- sending ----------------------------------------------------------------

function send(entries) {
  return commit(async () => {
    if (!data.ready || issues().length) return
    const res = await post('send', entries)
    if (res.ok) location.assign(res.to)
    else fail(res)
  })
}
$('send')?.addEventListener('click', () => send({}))
const later = $('later-dialog')
$('later')?.addEventListener('click', () => {
  const soon = new Date(Date.now() + 86_400_000)
  soon.setMinutes(0, 0, 0)
  const at = later.querySelector('input')
  at.value = new Date(soon - soon.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
  later.showModal()
})
later.querySelector('form').addEventListener('submit', (e) => {
  if (e.submitter?.value !== 'schedule') return
  e.preventDefault()
  const at = new Date(later.querySelector('input').value).getTime()
  if (!at) return
  later.close()
  send({ at })
})
const chooser = `/dashboard/event-types?template=${encodeURIComponent(data.id)}&from=review`
if (data.connection) {
  const timing = root.querySelector('#ce-timing')
  const explain = () => {
    $('when').textContent = timing.value === 'after'
      ? 'Includes existing bookings that haven’t ended yet. You can stop a send on the individual booking.'
      : 'Only new bookings will receive this contract.'
  }
  timing.addEventListener('change', explain)
  explain()
  $('change-event').onclick = () => commit(() => location.assign(chooser))
  $('skip-event').onclick = () => commit(() => location.assign($('exit').href))
}
$('connect')?.addEventListener('click', () => commit(async () => {
  if (issues().length || !canConnect()) return
  if (data.connection) {
    const res = await post('connect', {
      event: data.connection.eventId, eventRevision: data.connection.revision, timing: root.querySelector('#ce-timing').value,
    })
    if (res.ok) location.assign(res.to)
    else fail(res)
    return
  }
  const to = returnToEvent ? returnToEvent(data.id) : chooser
  if (to) location.assign(to)
  else problems(['Your event draft is no longer available. Open the event and choose this saved template.'], true)
}))
for (const form of root.querySelectorAll('[data-copy], [data-delete]')) {
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    return commit(() => {
      if (form === $('copy') && issues().length) return
      form.elements.revision.value = revision
      form.submit()
    })
  })
}

people()
choices()
uploads()
draw()
if (data.review) go('review', true)
else refresh()
