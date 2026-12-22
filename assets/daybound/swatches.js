// Ready-made colours beside a colour picker (pages/colour-swatches.ts).
// Choosing one sets the picker as choosing in it would, so each page's own
// handling of the picker follows. Which one is pressed follows the picker
// however it changes: picked, typed as hex, or set by a look.

function show(group) {
  const picker = group.querySelector('input[type=color]')
  let preset = false
  for (const swatch of group.querySelectorAll('[data-swatch]')) {
    const on = swatch.dataset.swatch === picker.value.toLowerCase()
    swatch.setAttribute('aria-pressed', String(on))
    preset ||= on
  }
  group.toggleAttribute('data-preset', preset)
  group.toggleAttribute('data-ready', true)
}
const showAll = () => document.querySelectorAll('[data-swatches]').forEach(show)

document.addEventListener('click', (event) => {
  const swatch = event.target instanceof Element && event.target.closest('[data-swatch]')
  if (swatch) {
    const picker = swatch.closest('[data-swatches]').querySelector('input[type=color]')
    picker.value = swatch.dataset.swatch
    for (const type of ['input', 'change']) picker.dispatchEvent(new Event(type, { bubbles: true }))
  }
  showAll()
})
// After each page's own handlers, on the document, which may set a picker without an event.
for (const type of ['input', 'change']) document.addEventListener(type, showAll)
// Boxes filled from a template (onboarding's and Personalise's editors).
new MutationObserver(showAll).observe(document.body, { childList: true, subtree: true })
showAll()
