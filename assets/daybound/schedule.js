// Draws each day's ranges as bars on a timeline you can drag. The time inputs
// stay what the form posts: every drag writes to them, typing in them redraws.
import { watchChanges } from './save-bar.js'

const STEP = 15
const DAY = 24 * 60
const WEEKDAYS = ['1', '2', '3', '4', '5']
const week = document.querySelector('.sc-week')
const changed = watchChanges(document.getElementById('schedule-editor'), name => name.replace(/^(day-\d)-.*/, '$1'))

if (week) {
  const [axisStart, axisEnd] = week.dataset.axis.split(' ').map(Number)
  const maxRanges = Number(week.dataset.max)
  const rows = [...week.querySelectorAll('.pu-day-row')]
  const lineOf = new WeakMap()
  const copy = document.createElement('button')
  let lastEdited = null
  let drag = null

  const clamp = (n, lo, hi) => Math.min(Math.max(n, lo), hi)
  const snap = minutes => clamp(Math.round(minutes / STEP) * STEP, 0, DAY)
  const pad = n => String(n).padStart(2, '0')
  const clock = minutes => pad(Math.floor(minutes / 60)) + ':' + pad(minutes % 60)
  const percent = minutes => (clamp(minutes, axisStart, axisEnd) - axisStart) / (axisEnd - axisStart) * 100
  // A time input cannot hold 24:00, so 23:59 stands for midnight, as on the server.
  const toInput = minutes => (minutes >= DAY ? '23:59' : clock(minutes))
  const fromInput = value => {
    const m = /^(\d\d):(\d\d)$/.exec(value)
    if (!m) return null
    const minutes = Number(m[1]) * 60 + Number(m[2])
    return minutes === DAY - 1 ? DAY : minutes
  }

  const dayName = row => row.querySelector('.pu-day-name').textContent
  const lines = row => [...row.querySelectorAll('.pu-range-row')]
  const inputs = line => line.querySelectorAll('input[type=time]')
  const enabled = row => row.querySelector('.pu-switch-input').checked
  const setEnabled = (row, on) => { row.querySelector('.pu-switch-input').checked = on }

  // The complete ranges, earliest first. A half-typed line is left as it is.
  function ranges(row) {
    return lines(row)
      .map(line => {
        const [start, end] = inputs(line)
        return { line, start: fromInput(start.value), end: fromInput(end.value) }
      })
      .filter(r => r.start !== null && r.end !== null && r.end > r.start)
      .sort((a, b) => a.start - b.start)
  }

  function write(line, start, end) {
    const [a, b] = inputs(line)
    a.value = start === null ? '' : toInput(start)
    b.value = end === null ? '' : toInput(end)
  }

  // Field names must run 0, 1, 2… per day: the server stops reading at the first gap.
  function renumber(row) {
    const day = row.dataset.day
    const name = dayName(row)
    const all = lines(row)
    all.forEach((line, i) => {
      const [start, end] = inputs(line)
      start.name = `day-${day}-start-${i}`
      end.name = `day-${day}-end-${i}`
      start.setAttribute('aria-label', `${name} range ${i + 1} start`)
      end.setAttribute('aria-label', `${name} range ${i + 1} end`)
      let remove = line.querySelector('.pu-remove-range')
      if (all.length === 1) return remove?.remove()
      if (!remove) {
        remove = document.createElement('button')
        remove.className = 'pu-btn pu-btn-ghost pu-remove-range'
        remove.type = 'submit'
        remove.name = 'remove-range'
        remove.formNoValidate = true
        remove.textContent = 'Remove'
        line.append(remove)
      }
      remove.value = `${day}-${i}`
      remove.setAttribute('aria-label', `Remove ${name} range ${i + 1}`)
    })
  }

  function addLine(row, start, end) {
    const all = lines(row)
    let line = all.find(l => [...inputs(l)].every(input => input.value === ''))
    if (!line) {
      if (all.length >= maxRanges) return null
      line = all[all.length - 1].cloneNode(true)
      all[all.length - 1].after(line)
    }
    write(line, start, end)
    renumber(row)
    return line
  }

  function dropLine(row, line) {
    if (lines(row).length > 1) line.remove()
    else write(line, null, null)
    renumber(row)
  }

  // Taking away a day's last hours takes the day off, so the switch says what the week does.
  function removeLine(row, line) {
    dropLine(row, line)
    if (ranges(row).length === 0) setEnabled(row, false)
  }

  function setRanges(row, list) {
    for (const line of lines(row).slice(1)) line.remove()
    write(lines(row)[0], null, null)
    for (const r of list) addLine(row, r.start, r.end)
    renumber(row)
  }

  // A day switched on takes the hours of the nearest working day, else 9 to 5.
  function nearestHours(row) {
    const i = rows.indexOf(row)
    const source = [...rows.slice(0, i).reverse(), ...rows.slice(i + 1)].find(r => enabled(r) && ranges(r).length)
    return source ? ranges(source) : [{ start: 9 * 60, end: 17 * 60 }]
  }

  function draw(row) {
    const track = row.querySelector('.sc-track')
    for (const bar of track.querySelectorAll('.sc-bar')) bar.remove()
    for (const r of ranges(row)) {
      const bar = document.createElement('div')
      bar.className = 'sc-bar'
      bar.style.left = percent(r.start) + '%'
      bar.style.width = percent(r.end) - percent(r.start) + '%'
      bar.innerHTML = '<span class="sc-grip sc-grip-start"></span><b></b>' +
        '<button type="button" class="sc-del" tabindex="-1" aria-label="Remove">×</button><span class="sc-grip sc-grip-end"></span>'
      bar.querySelector('b').textContent = clock(r.start) + '–' + clock(r.end)
      if (drag?.line === r.line) bar.classList.add('is-dragging')
      lineOf.set(bar, r.line)
      track.append(bar)
    }
  }

  const sameHours = (a, b) =>
    enabled(a) === enabled(b) && ranges(a).map(r => r.start + '-' + r.end).join() === ranges(b).map(r => r.start + '-' + r.end).join()
  const weekdays = () => rows.filter(r => WEEKDAYS.includes(r.dataset.day))

  function edited(row) {
    draw(row)
    changed()
    lastEdited = row
    const offer = WEEKDAYS.includes(row.dataset.day) && enabled(row) && ranges(row).length > 0 &&
      weekdays().some(other => !sameHours(other, row))
    copy.hidden = !offer
    copy.textContent = `Copy ${dayName(row)} to all weekdays`
  }

  function open(row, line) {
    for (const r of rows) r.classList.toggle('is-open', r === row)
    inputs(line)[0].focus()
  }

  week.addEventListener('pointerdown', e => {
    const track = e.target.closest('.sc-track')
    if (!track || e.button !== 0 || e.target.closest('.sc-del')) return
    const row = track.closest('.pu-day-row')
    // A day that is off switches on from its click, so a swipe that starts on it can still scroll the page.
    if (!enabled(row)) return
    e.preventDefault()
    const rect = track.getBoundingClientRect()
    const at = x => axisStart + (x - rect.left) / rect.width * (axisEnd - axisStart)
    const list = ranges(row)
    const bar = e.target.closest('.sc-bar')
    const minute = at(e.clientX)
    let current = null
    let lo
    let hi
    if (bar) {
      const i = list.findIndex(r => r.line === lineOf.get(bar))
      current = list[i]
      lo = Math.min(list[i - 1]?.end ?? axisStart, current.start)
      hi = Math.max(list[i + 1]?.start ?? axisEnd, current.end)
    } else {
      lo = list.filter(r => r.end <= minute).pop()?.end ?? axisStart
      hi = list.find(r => r.start >= minute)?.start ?? axisEnd
      if (hi - lo < STEP) return
    }
    const mode = !bar ? 'create'
      : e.target.closest('.sc-grip-start') ? 'start'
      : e.target.closest('.sc-grip-end') ? 'end'
      : 'move'
    drag = {
      row, mode, at, lo, hi, x0: e.clientX, pointer: e.pointerId, moved: false,
      line: current?.line ?? null,
      origin: current && { start: current.start, end: current.end },
      anchor: clamp(snap(minute), lo, hi),
    }
    track.setPointerCapture(e.pointerId)
  })

  week.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.pointer) return
    if (!drag.moved && Math.abs(e.clientX - drag.x0) < 4) return
    drag.moved = true
    const { mode, origin, lo, hi } = drag
    const minute = snap(drag.at(e.clientX))
    let start
    let end
    if (mode === 'move') {
      const length = origin.end - origin.start
      start = clamp(snap(origin.start + drag.at(e.clientX) - drag.at(drag.x0)), lo, hi - length)
      end = start + length
    } else if (mode === 'start') {
      start = clamp(minute, lo, origin.end - STEP)
      end = origin.end
    } else if (mode === 'end') {
      start = origin.start
      end = clamp(minute, origin.start + STEP, hi)
    } else {
      const other = clamp(minute, lo, hi)
      start = Math.min(drag.anchor, other)
      end = Math.max(drag.anchor, other, start + STEP)
      if (end > hi) [start, end] = [hi - STEP, hi]
    }
    if (drag.line) write(drag.line, start, end)
    else drag.line = addLine(drag.row, start, end)
    if (!drag.line) drag = null
    else draw(drag.row)
  })

  function finish(e, cancelled) {
    if (!drag || e.pointerId !== drag.pointer) return
    const { row, mode, moved, line, origin, lo, hi, anchor } = drag
    drag = null
    if (cancelled) {
      if (origin) write(line, origin.start, origin.end)
      else if (line) dropLine(row, line)
      return draw(row)
    }
    if (!moved && mode === 'create') {
      // A click on an empty stretch offers the hour it falls in.
      const start = clamp(Math.floor(anchor / 60) * 60, lo, hi)
      const end = Math.min(start + 60, hi)
      if (end - start >= STEP) addLine(row, start, end)
    } else if (!moved) {
      open(row, line)
    }
    edited(row)
  }
  week.addEventListener('pointerup', e => finish(e, false))
  week.addEventListener('pointercancel', e => finish(e, true))

  week.addEventListener('click', e => {
    const del = e.target.closest('.sc-del')
    const remove = e.target.closest('.pu-remove-range')
    const add = e.target.closest('.pu-add-range')
    const row = e.target.closest('.pu-day-row')
    const off = e.target.closest('.sc-track') && !enabled(row)
    if (del) {
      removeLine(row, lineOf.get(del.closest('.sc-bar')))
    } else if (remove) {
      e.preventDefault()
      removeLine(row, remove.closest('.pu-range-row'))
      if (enabled(row)) open(row, lines(row)[0])
    } else if (add) {
      e.preventDefault()
      const line = addLine(row, null, null)
      if (line) open(row, line)
    } else if (off) {
      setEnabled(row, true)
      if (ranges(row).length === 0) setRanges(row, nearestHours(row))
    } else return
    edited(row)
  })

  week.addEventListener('input', e => {
    if (e.target.type === 'time') edited(e.target.closest('.pu-day-row'))
  })

  week.addEventListener('change', e => {
    if (!e.target.matches('.pu-switch-input')) return
    const row = e.target.closest('.pu-day-row')
    if (e.target.checked && ranges(row).length === 0) setRanges(row, nearestHours(row))
    edited(row)
  })

  copy.type = 'button'
  copy.className = 'pu-btn pu-btn-ghost sc-copy'
  copy.hidden = true
  copy.addEventListener('click', () => {
    const list = ranges(lastEdited)
    for (const row of weekdays()) {
      if (row === lastEdited) continue
      setEnabled(row, true)
      setRanges(row, list)
      draw(row)
    }
    copy.hidden = true
    changed()
  })
  week.querySelector('.sc-head').append(copy)
  rows.forEach(draw)
  week.classList.add('sc-live')
}
