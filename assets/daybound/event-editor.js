// The form posts the same fields with or without these editing shortcuts.
import { watchChanges } from './save-bar.js'
import { editTemplate, restoreEvent } from './event-draft.js'

const form = document.getElementById('event-editor')
restoreEvent(form)
const find = selector => form.querySelector(selector)
const field = id => find('#' + id)
const preview = find('.ev-preview')
const owners = [...preview.querySelectorAll('template[data-preview-owner]')]
const duration = field('durationMinutes')
const locationType = field('locationType')
const locationValue = field('locationValue')
const questions = field('questions')
const chosen = select => select?.selectedOptions[0]?.textContent || ''
const text = (selector, value) => { find(selector).textContent = value }
const quantity = (n, unit) => n + ' ' + unit + (n === 1 ? '' : 's')

function elapsed(minutes) {
  if (minutes > 0 && minutes % 1440 === 0) return quantity(minutes / 1440, 'day')
  if (minutes > 0 && minutes % 60 === 0) return quantity(minutes / 60, 'hour')
  return minutes + ' min'
}

// Match the server's slugify. A blank slug stays blank in the submitted form.
function slugify(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
}

function durationPicker() {
  const bar = find('.ev-times')
  const custom = duration.closest('.ev-number')
  const values = [15, 30, 45, 60, null]
  function select(minutes) {
    for (const [i, button] of [...bar.children].entries()) {
      button.setAttribute('aria-pressed', String(values[i] === minutes))
    }
    custom.hidden = minutes !== null
  }
  for (const minutes of values) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = minutes ? minutes + ' min' : 'Custom'
    button.addEventListener('click', () => {
      select(minutes)
      if (minutes) {
        duration.value = String(minutes)
        duration.dispatchEvent(new Event('input', { bubbles: true }))
      } else {
        duration.focus()
        duration.select()
      }
    })
    bar.append(button)
  }
  const choice = Number(duration.value)
  select(values.includes(choice) && !custom.querySelector('.pu-err') ? choice : null)
  bar.hidden = false
}

// Offer hours and days when the value is exact. The submitted unit is always minutes.
function noticePicker() {
  const amount = field('minNoticeMinutes')
  const unit = document.createElement('select')
  unit.setAttribute('aria-label', 'Notice unit')
  for (const [value, label] of [[1, 'min'], [60, 'hours'], [1440, 'days']]) {
    unit.add(new Option(label, value))
  }
  const minutes = Number(amount.value)
  unit.value = minutes && minutes % 1440 === 0 ? '1440' : minutes && minutes % 60 === 0 ? '60' : '1'
  amount.value = String(minutes / Number(unit.value))
  const stored = document.createElement('input')
  stored.type = 'hidden'
  stored.name = amount.name
  amount.removeAttribute('name')
  amount.parentElement.querySelector('span').replaceWith(unit)
  amount.parentElement.append(stored)
  function update() {
    unit.options[1].text = Number(amount.value) === 1 ? 'hour' : 'hours'
    unit.options[2].text = Number(amount.value) === 1 ? 'day' : 'days'
    amount.max = String(43200 / Number(unit.value))
    stored.value = String(Number(amount.value) * Number(unit.value))
  }
  unit.addEventListener('change', update)
  unit.addEventListener('input', update)
  amount.addEventListener('input', update)
  update()
}

const venues = {
  custom_link: ['Meeting URL', 'https://…'],
  phone: ['Phone number', '+44 20 1234 5678'],
  in_person: ['Address', 'Studio, street and city'],
}
let lastVenue = locationType.value
const venueValues = new Map()
function showVenue() {
  const kind = locationType.value
  if (kind !== lastVenue) {
    venueValues.set(lastVenue, locationValue.value)
    locationValue.value = venueValues.get(kind) || ''
    lastVenue = kind
  }
  const details = venues[kind]
  const wrap = locationValue.parentElement
  wrap.hidden = !details && !wrap.querySelector('.pu-err')
  locationValue.disabled = wrap.hidden
  if (details) {
    wrap.querySelector('label').textContent = details[0]
    locationValue.placeholder = details[1]
    locationValue.type = kind === 'custom_link' ? 'url' : kind === 'phone' ? 'tel' : 'text'
    locationValue.required = kind === 'custom_link'
    if (kind === 'custom_link') locationValue.pattern = 'https?://.+'
    else locationValue.removeAttribute('pattern')
  }
}

function showOwner(owner) {
  const hosts = find('[data-hosts]')
  if (!hosts) return
  const team = owner.dataset.previewOwner
  const personal = find('[data-personal-schedule]')
  if (personal) personal.hidden = !!team && !personal.querySelector('.pu-err')
  const list = find('[data-host-list]')
  if (list) {
    list.disabled = list.dataset.hostList !== team
    list.hidden = list.disabled
  }
  find('[data-owner-note]').hidden = !team || list?.dataset.hostList === team
  text('[data-host-summary]', team ? chosen(field('owner')) + ' · ' + chosen(field('schedulingType'))
    : 'You · ' + (chosen(field('scheduleId')) || 'Default') + ' schedule')
}

// Switch between attendance and weighted rotation without posting the draft.
// Park each inactive control in its template so it is neither validated nor sent.
function hostPicker() {
  const list = find('[data-host-list]')
  const kind = field('schedulingType')
  if (!list || !kind) return
  const rows = [...list.querySelectorAll('template[data-alternative-mode]')].map(template => {
    const row = template.closest('.pu-host-row')
    const schedule = row.querySelector('select[name$="-schedule"]')
    return {
      template, schedule, note: row.querySelector('.pu-host-sched-note'),
      selected: row.querySelector('input[type=checkbox]'),
    }
  })
  function update() {
    const collective = kind.value === 'collective'
    find('[data-collective]').hidden = !collective
    find('[data-round-robin]').hidden = collective
    for (const label of list.querySelectorAll('[data-mode-heading]')) {
      label.textContent = collective ? 'Attendance' : 'Weight'
    }
    const weights = []
    let hosts = 0, required = 0, total = 0
    for (const { template, schedule, note, selected } of rows) {
      note.hidden = !schedule.selectedOptions[0].defaultSelected
      const current = template.previousElementSibling
      if (current.matches('select') !== collective) {
        current.replaceWith(template.content.firstElementChild)
        template.content.append(current)
      }
      const mode = template.previousElementSibling
      if (selected.checked) hosts++
      if (collective) {
        if (selected.checked && mode.value === 'required') required++
      } else {
        const input = mode.querySelector('input')
        const weight = selected.checked ? Number(input.validity.valid && input.value || input.placeholder) : 0
        total += weight
        weights.push({ mode, weight })
      }
    }
    for (const { mode, weight } of weights) {
      const share = mode.querySelector('span') || document.createElement('span')
      share.className = 'pu-host-share'
      share.hidden = !weight
      if (weight) share.textContent = '≈ ' + Math.round(100 * weight / total) + '%'
      if (!share.parentElement) mode.append(share)
    }
    text('[data-host-count]', !hosts ? 'Select at least one host.' :
      collective && !required ? 'Choose at least one required host.' :
      quantity(hosts, 'host') + ' selected' + (collective ? ' · ' + required + ' required' : ''))
  }
  function changed() {
    find('[data-saved-hosts]').hidden = true
    find('[data-host-count]').hidden = false
    update()
  }
  kind.addEventListener('change', changed)
  list.addEventListener('input', changed)
  update()
}

function showRules() {
  const min = Number(find('input[name="minNoticeMinutes"]').value)
  const days = Number(field('maxHorizonDays').value || 60)
  const buffer = Number(field('bufferBeforeMinutes').value) + Number(field('bufferAfterMinutes').value)
  const limit = field('maxPerDay').value
  const interval = field('slotIntervalMinutes')
  interval.placeholder = duration.value
  const rules = [min ? elapsed(min) + ' notice' : 'No notice', quantity(days, 'day') + ' ahead']
  if (buffer) rules.push(elapsed(buffer) + ' buffer')
  if (limit) rules.push(limit + ' per day')
  text('[data-rule-summary]', rules.join(' · '))
  const example = find('[data-example]')
  example.hidden = !(buffer || interval.value)
  example.textContent = 'Each meeting blocks ' + elapsed(Number(duration.value) + buffer) +
    ' on your calendar. Guests see start times every ' + elapsed(Number(interval.value || duration.value)) + '.'
}

function contractPicker() {
  const section = field('contract')
  if (!section) return
  const toggle = field('sendContract')
  const templates = field('ct-template')
  const timing = field('ct-timing')
  const edit = find('[data-edit-template]')
  const help = field('ct-readiness')
  const empty = help.textContent
  function update() {
    const option = templates.selectedOptions[0]
    const problem = option?.dataset.problem || ''
    const name = option?.dataset.title
    const other = templates.value === 'keep'
    const after = timing.value === 'after'
    field('contract-config').disabled = !toggle.checked
    templates.required = toggle.checked
    templates.setCustomValidity(toggle.checked ? problem : '')
    text('[data-contract-summary]', !toggle.checked ? 'Email guests a document to sign' :
      other ? 'On, set up by a teammate' : name ? 'Sends ' + name + (after ? ' after the meeting' : ' right after booking') :
        'Choose a template to get started')
    help.textContent = problem || option?.dataset.action || (other ? 'The guest’s name and email come from the booking.' : templates.options.length > 1 ? 'Choose a template marked Ready.' : empty)
    help.classList.toggle('ev-attention', !!problem)
    edit.hidden = !name
    if (name) {
      edit.href = '/dashboard/contracts/' + encodeURIComponent(templates.value)
      const finish = !!problem && !option.hasAttribute('data-shared')
      edit.toggleAttribute('data-resume', finish)
      edit.textContent = finish ? 'Finish template' : 'View template'
    }
  }
  editTemplate(form, find('[data-new-template]'))
  editTemplate(form, edit)
  section.addEventListener('input', () => {
    section.querySelector('[data-contract-error]')?.remove()
    update()
  })
  section.addEventListener('change', update)
  window.addEventListener('pageshow', update)
  update()
}

// The old text format remains the wire format and the no-script fallback.
// If a draft is malformed, keep the exact text and the server's line error for repair.
function questionBuilder() {
  const fallback = find('[data-raw-questions]')
  if (fallback.querySelector('.pu-err')) return
  const entries = questions.value.split('\n').filter(line => line.trim()).map(line => line.split('|').map(s => s.trim()))
  const builder = find('[data-builder]')
  const list = find('[data-question-list]')
  const add = find('[data-add]')
  function sync() {
    const lines = [...list.children].map((row, i) => {
      row.querySelector('.ev-question-head span span').textContent = i + 1
      row.querySelector('[data-remove]').setAttribute('aria-label', 'Remove question ' + (i + 1))
      const label = row.querySelector('[data-label]')
      const type = row.querySelector('[data-type]').value
      const required = row.querySelector('[data-required]').checked
      const choices = row.querySelector('[data-choices]')
      const options = choices.querySelector('input')
      choices.hidden = options.disabled = type !== 'select'
      const pipe = 'Use a different character in place of |.'
      label.setCustomValidity(label.value.includes('|') ? pipe : slugify(label.value) ? '' : 'Include a letter or number.')
      options.setCustomValidity(options.value.includes('|') ? pipe : /[^,\s]/.test(options.value) ? '' : 'Add at least one choice.')
      return [label.value.trim(), type, required ? 'required' : 'optional', ...(choices.hidden ? [] : [options.value.trim()])].join(' | ')
    })
    questions.value = lines.join('\n')
    text('[data-count]', lines.length ? quantity(lines.length, 'custom question') : 'Name and email are included')
  }
  function insert([label = '', type = 'text', flag = 'optional', options = '']) {
    const row = builder.querySelector('template').content.firstElementChild.cloneNode(true)
    row.querySelector('[data-label]').value = label
    row.querySelector('[data-type]').value = type
    row.querySelector('[data-required]').checked = flag.toLowerCase() === 'required'
    row.querySelector('[data-choices] input').value = options
    row.querySelector('[data-remove]').addEventListener('click', () => {
      const next = row.nextElementSibling || row.previousElementSibling
      row.remove()
      sync()
      ;(next?.querySelector('[data-label]') || add).focus()
    })
    list.append(row)
    return row
  }
  for (const entry of entries) {
    const [label, type = 'text', flag = 'optional', choices] = entry
    if (entry.length > 4 || !slugify(label) || !['text', 'textarea', 'select'].includes(type) ||
      !['optional', 'required'].includes(flag.toLowerCase()) || (choices && type !== 'select')) return
  }
  entries.forEach(insert)
  add.addEventListener('click', () => {
    const row = insert([])
    sync()
    row.querySelector('[data-label]').focus()
  })
  list.addEventListener('input', sync)
  list.addEventListener('change', sync)
  fallback.hidden = true
  builder.hidden = false
  sync()
}

let current
function refresh() {
  const owner = owners.find(o => o.dataset.previewOwner === (field('owner')?.value || '')) || owners[0]
  if (current !== owner) {
    find('[data-identity]').replaceChildren(owner.content.cloneNode(true))
    current = owner
  }
  showOwner(owner)
  showVenue()
  showRules()
  const title = field('title').value.trim()
  const slug = field('slug')
  slug.placeholder = slugify(title) || 'event-name'
  const ending = slug.value || slug.placeholder
  text('[data-url]', location.host + '/' + owner.dataset.prefix + '/' + (/^[a-z0-9-]+$/.test(ending) ? ending : '…'))
  text('[data-title]', title || 'Your event name')
  text('[data-length]', duration.value ? elapsed(Number(duration.value)) : 'Duration')
  const details = locationValue.value.trim()
  text('[data-location]', locationType.value === 'in_person' && details ? details :
    locationType.value === 'custom_link' ? 'Online' : chosen(locationType))
  text('[data-description]', field('description').value.trim())
}

durationPicker()
noticePicker()
hostPicker()
contractPicker()
questionBuilder()
find('[data-address]').hidden = true
form.addEventListener('invalid', event => {
  const details = event.target.closest('details')
  if (details) details.open = true
}, true)
form.addEventListener('input', refresh)
form.addEventListener('change', refresh)
window.addEventListener('pageshow', refresh)
refresh()
const small = window.matchMedia('(max-width: 720px), (min-width: 901px) and (max-width: 1010px)')
const sizePreview = () => { preview.open = !small.matches }
small.addEventListener('change', sizePreview)
sizePreview()
preview.hidden = false
watchChanges(form, name => ['sendContract', 'template', 'timing'].includes(name) ? 'contract' : name)
