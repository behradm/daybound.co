// The server renders every free time. The client only changes which day is
// visible and keeps selections from other weeks until the final server check.
const form = document.querySelector('#pl-form')
const find = selector => form.querySelector(selector)
const eventType = find('#et')
const range = find('#pl-range')
const search = document.querySelector('#pl-search')
const startDate = range.querySelector('[name=from]')
const endDate = range.querySelector('[name=to]')
const title = find('#title')
const feedback = find('[data-feedback]')
const review = find('[data-picks]')
const guide = find('[data-guide]')
const submit = find('.pl-review [type=submit]')
const jump = find('.pl-jump')
const { today, limit, days } = form.dataset
const drafts = new Map()
const dayMs = 86400000
const shift = (date, n) => new Date(Date.parse(date) + n * dayMs).toISOString().slice(0, 10)
let calendar = find('[data-poll-times]')
let selected
let request

function picked() {
  return [...selected.values()].sort((a, b) => a.start - b.start)
}

function summary() {
  const choices = picked()
  const count = choices.length
  const label = count === 1 ? '1 time selected' : count + ' times selected'
  find('.pl-count').hidden = false
  find('.pl-count strong').textContent = label
  find('[data-clear]').hidden = !count
  jump.querySelector('span').textContent = count ? label : 'Pick at least 2 times'
  guide.hidden = count >= 2
  guide.textContent = count ? 'Choose at least one more time.' : 'Pick at least two times to give guests a choice.'
  submit.disabled = !!request || count < 2 || count > Number(limit)
  review.replaceChildren()
  let group
  let previous
  for (const choice of choices) {
    if (previous !== choice.date) {
      previous = choice.date
      const heading = document.createElement('h3')
      heading.textContent = choice.day
      group = document.createElement('div')
      review.append(heading, group)
    }
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.dataset.remove = choice.start
    remove.setAttribute('aria-label', 'Remove ' + choice.day + ' at ' + choice.time)
    remove.textContent = choice.time
    group.append(remove)
  }
  for (const button of calendar.querySelectorAll('[data-day]')) {
    const n = choices.filter(choice => choice.date === button.dataset.day).length
    button.querySelector('i').textContent = n || ''
    button.setAttribute('aria-label', button.dataset.label + (n ? ', ' + n + ' selected' : ''))
  }
}

function showDay(active) {
  for (const button of calendar.querySelectorAll('[data-day]')) {
    button.setAttribute('aria-pressed', String(button === active))
  }
  for (const panel of calendar.querySelectorAll('.pl-day')) {
    panel.hidden = panel.dataset.date !== active?.dataset.day
  }
}

function choiceFor(input) {
  const panel = input.closest('.pl-day')
  return {
    day: panel.dataset.label, date: panel.dataset.date, start: input.value,
    time: input.nextElementSibling.textContent.trim(),
  }
}

function mount() {
  const { event, from, to } = calendar.dataset
  if (!drafts.has(event)) drafts.set(event, new Map())
  selected = drafts.get(event)
  const available = new Set()
  for (const input of calendar.querySelectorAll('[name=start]')) {
    if (input.checked) selected.set(input.value, choiceFor(input))
    available.add(input.value)
    input.checked = selected.has(input.value)
  }
  for (const [key, choice] of selected) {
    if (choice.date >= from && choice.date <= to && !available.has(key)) {
      selected.delete(key)
      feedback.textContent = 'A time is no longer free. Check your choices before sharing.'
    }
  }
  for (const button of calendar.querySelectorAll('[data-day]')) {
    button.dataset.label = button.getAttribute('aria-label')
  }
  if (event) {
    range.hidden = true
    startDate.value = from
    endDate.value = to
    find('[data-cancel-range]').hidden = false
    find('.pl-calendar-nav').hidden = false
    find('.pl-dates').hidden = false
    const firstChoice = calendar.querySelector('[name=start]:checked')?.closest('.pl-day').dataset.date
    const day = firstChoice && calendar.querySelector(`[data-day="${firstChoice}"]`)
    showDay(day || calendar.querySelector('[data-day]:not(:disabled)'))
    find('[data-summary-facts]').textContent = eventType.selectedOptions[0].dataset.facts
    find('[name=et][type=hidden]').value = event
  }
  summary()
}

async function loadWeek(from, focusMove, to) {
  request?.abort()
  const controller = new AbortController()
  request = controller
  submit.disabled = true
  calendar.inert = true
  calendar.setAttribute('aria-busy', 'true')
  feedback.textContent = 'Checking your calendar…'
  try {
    const params = new URLSearchParams({ et: eventType.value, from })
    if (to) params.set('to', to)
    const response = await fetch('/dashboard/polls/new?' + params, {
      headers: { 'X-Poll-Times': '1' }, signal: controller.signal,
    })
    if (!response.ok || response.redirected) throw new Error()
    const html = new DOMParser().parseFromString(await response.text(), 'text/html')
    const next = html.querySelector('[data-poll-times]')
    if (controller.signal.aborted) return
    if (!next?.dataset.event || next.dataset.event !== eventType.value) {
      throw new Error(next?.querySelector('[role=alert]')?.textContent)
    }
    feedback.textContent = ''
    calendar.replaceWith(next)
    calendar = next
    request = null
    mount()
    if (focusMove) {
      const button = focusMove === 'dates' ? find('.pl-month') : find(`[data-move="${focusMove}"]`)
      const focus = button.disabled ? find('[data-day]:not(:disabled)') || find('[data-move="7"]') : button
      focus.focus({ preventScroll: true })
    } else if (!feedback.textContent) {
      feedback.textContent = selected.size ? 'Restored your times for this event type.' : 'Choose times for this event type.'
    }
  } catch (error) {
    if (controller.signal.aborted) return
    eventType.value = calendar.dataset.event || ''
    feedback.textContent = error.message && error.name === 'Error' ? error.message :
      'Couldn’t load your free times. Your choices are still here. Please try again.'
    request = null
    calendar.inert = false
    calendar.removeAttribute('aria-busy')
    summary()
  }
}

eventType.addEventListener('change', () => {
  if (eventType.value) loadWeek(calendar.dataset.from || today, null, calendar.dataset.to)
})

search.addEventListener('submit', event => {
  event.preventDefault()
  loadWeek(startDate.value, 'dates', endDate.value)
})
startDate.addEventListener('change', () => {
  if (startDate.value && (startDate.value > endDate.value || Date.parse(endDate.value) - Date.parse(startDate.value) >= Number(days) * dayMs)) {
    endDate.value = shift(startDate.value, 6)
  }
})
find('.pl-picker').addEventListener('click', event => {
  const button = event.target.closest('button')
  if (!button || request) return
  const { move, day } = button.dataset
  if (button.matches('.pl-month, [data-cancel-range]')) {
    range.hidden = !range.hidden
    find('.pl-month').setAttribute('aria-expanded', String(!range.hidden))
    feedback.textContent = ''
    startDate.value = calendar.dataset.from
    endDate.value = calendar.dataset.to
    const target = range.hidden ? find('.pl-month') : startDate
    target.focus()
  } else if (move) {
    const start = move === '7' ? shift(calendar.dataset.to, 1)
      : move === 'today' ? today : shift(calendar.dataset.from, -7)
    loadWeek(start < today ? today : start, move)
  } else if (day) {
    showDay(button)
    feedback.textContent = ''
  }
})

form.addEventListener('change', event => {
  const input = event.target
  if (input.name !== 'start') return
  feedback.textContent = ''
  if (input.checked) {
    const choice = choiceFor(input)
    const span = [...selected.values(), choice].map(slot => Date.parse(slot.date))
    if (selected.size >= Number(limit) || Math.max(...span) - Math.min(...span) >= Number(days) * dayMs) {
      input.checked = false
      feedback.textContent = selected.size >= Number(limit)
        ? `Choose up to ${limit} times. Remove one to add another.`
        : `Keep all times within ${days} days of each other. Remove an earlier or later choice to continue.`
      return
    }
    selected.set(input.value, choice)
  } else selected.delete(input.value)
  summary()
})

function remove(start) {
  if (start) selected.delete(start)
  else selected.clear()
  for (const input of calendar.querySelectorAll('[name=start]')) input.checked = selected.has(input.value)
  feedback.textContent = ''
  summary()
}
review.addEventListener('click', event => {
  const button = event.target.closest('[data-remove]')
  if (!button) return
  const index = [...review.querySelectorAll('button')].indexOf(button)
  remove(button.dataset.remove)
  const remaining = review.querySelectorAll('button')
  const target = remaining[index] || remaining[index - 1] || find('[aria-pressed=true]') || eventType
  target.focus()
})
find('[data-clear]').addEventListener('click', () => {
  remove()
  const target = find('[aria-pressed=true]') || eventType
  target.focus()
})
function updateTitle() {
  find('[data-title]').textContent = title.value.trim() || 'Your poll'
  title.setCustomValidity(title.value && !title.value.trim() ? 'Give your meeting a name.' : '')
}
title.addEventListener('input', updateTitle)

// Post only the inclusive date window actually needed, even across weeks.
// Dates outside the current view have no corresponding checkbox in the DOM.
form.addEventListener('formdata', ({ formData }) => {
  const choices = picked()
  if (!choices.length) return
  formData.set('from', choices[0].date)
  formData.set('to', choices.at(-1).date)
  formData.delete('start')
  for (const choice of choices) formData.append('start', choice.start)
})
form.addEventListener('submit', event => {
  if (submit.disabled) event.preventDefault()
})

mount()
updateTitle()
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(([entry]) => { jump.hidden = entry.isIntersecting })
  observer.observe(find('.pl-review'))
}
