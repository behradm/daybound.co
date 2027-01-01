// The worked example underneath never changes. Only these local inputs feed the dial.
(() => {
  const month = document.querySelector('.sx-month')
  if (!month) return
  const form = month.querySelector('form')
  const inputs = [...form.querySelectorAll('input')]
  const dial = form.querySelector('.sx-dial')
  const primary = dial.querySelector('b')
  const booking = dial.querySelector('strong')

  function duration(minutes) {
    const hours = Math.floor(minutes / 60)
    const rest = minutes % 60
    return [hours ? hours + 'h' : '', rest || !hours ? rest + 'm' : ''].filter(Boolean).join(' ')
  }
  function count(input) {
    return Math.min(Number(input.max), Math.max(0, Math.floor(input.valueAsNumber || 0)))
  }
  function render() {
    const values = {}
    for (const input of inputs) {
      const n = count(input)
      values[input.name] = n * Number(input.dataset.minutes)
      input.previousElementSibling.disabled = n <= 0
      input.nextElementSibling.disabled = n >= Number(input.max)
    }
    const total = values.booking + values.signing + values.notes
    dial.classList.toggle('sx-empty', total === 0)
    dial.style.setProperty('--sx-book', 100 * values.booking / (total || 1) + '%')
    dial.style.setProperty('--sx-sign', 100 * (values.booking + values.signing) / (total || 1) + '%')
    primary.textContent = duration(total)
    primary.classList.toggle('sx-large', primary.textContent.length > 7)
    booking.textContent = duration(values.booking)
  }
  form.addEventListener('submit', event => event.preventDefault())
  form.addEventListener('input', event => {
    const input = event.target
    if (input.value && !input.validity.valid) input.value = count(input)
    render()
  })
  form.addEventListener('focusout', event => {
    if (event.target.matches('input')) event.target.value = count(event.target)
  })
  form.addEventListener('click', event => {
    const step = event.target.closest('[data-step]')
    if (!step) return
    const input = step.parentElement.querySelector('input')
    input.value = count(input) + Number(step.dataset.step)
    render()
  })
  form.addEventListener('reset', () => requestAnimationFrame(render))
  window.addEventListener('pageshow', render)
  render()
  month.querySelector('details').open = false
  form.hidden = false
})()
