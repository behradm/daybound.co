// Each account and the holiday calendar are independent POSTs. Without JS
// their actions are always visible, and the same fields are submitted.
const calendarForms = [...document.querySelectorAll('[data-cal-form]')]
const unsaved = new Set()

for (const form of calendarForms) {
  const actions = form.querySelector('.cal-actions')
  const country = form.elements.namedItem('country')
  const region = form.elements.namedItem('region')
  const count = form.querySelector('[data-keep-count]')
  const changed = field => field instanceof HTMLSelectElement
    ? [...field.options].some(o => o.selected !== o.defaultSelected)
    : field.type === 'checkbox' && field.checked !== field.defaultChecked

  function update() {
    if (country) {
      const newCountry = changed(country)
      const newLocation = newCountry || !!(region && changed(region))
      // Region codes aren't portable. Keep a draft selection for undo, but
      // don't post it with a different country, or send stale exceptions.
      if (region) {
        region.disabled = newCountry
        form.querySelector('[data-region]').hidden = newCountry
      }
      const detected = form.querySelector('[data-detection]')
      if (detected) detected.hidden = newLocation
      form.querySelector('[data-dates]').hidden = newLocation
      for (const input of form.querySelectorAll('[data-dates] input')) input.disabled = newLocation
      const hint = form.querySelector('[data-location-change]')
      hint.hidden = !newLocation
      hint.textContent = newCountry && country.value
        ? 'Save to update holidays and see available regions.'
        : 'Save to update your holiday dates.'
      if (count) {
        const kept = form.querySelectorAll('[name=keep]:checked').length
        count.textContent = kept ? ` · ${kept} kept open` : ''
      }
    }
    const dirty = [...form.elements].some(input => !input.disabled && changed(input))
    if (dirty) unsaved.add(form)
    else unsaved.delete(form)
    actions.hidden = !dirty
    const account = form.closest('.cal-account')
    if (account) {
      account.querySelector('.cal-unsaved').hidden = !dirty
      account.querySelector('.cal-summary').hidden = dirty
      const selected = form.querySelector('[data-selected-count]')
      if (selected) selected.textContent = `${form.querySelectorAll('[name=read]:checked').length} of ${form.querySelectorAll('[name=read]').length}`
    }
    const notice = form.parentElement.querySelector('.pu-notice')
    if (notice) notice.hidden = dirty
  }
  form.addEventListener('change', update)
  form.addEventListener('reset', () => requestAnimationFrame(update))
  form.addEventListener('submit', () => unsaved.delete(form))
  window.addEventListener('pageshow', update)
  update()
}

// A save reloads the page. Warn before discarding edits to another account.
window.addEventListener('beforeunload', event => {
  if (unsaved.size) event.preventDefault()
})
