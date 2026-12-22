// Raises a form's Cancel and Save once the form differs from how the page loaded,
// lowers them again when it matches, and shows on Save how many things changed.
// Fields outside the form that belong to it (form="…") count too. `part` folds
// fields that make one change together, such as a day's times. Edits made
// without an input event, such as a drag, call the returned check themselves;
// it returns the number of changes. After a save that keeps the page, `check.reset(sent)`
// takes the FormData that was sent as the saved state: edits made meanwhile still count.
export function watchChanges(form, part = name => name) {
  const bar = document.querySelector(`[data-save-bar="${form.id}"]`)
  if (!bar) return () => 0
  const count = bar.querySelector('[data-save-count]')
  const state = (data = new FormData(form)) => {
    const parts = new Map()
    for (const [name, value] of data) {
      const key = part(name)
      parts.set(key, `${parts.get(key) ?? ''}&${name}=${typeof value === 'string' ? value : value.name}`)
    }
    return parts
  }
  let loaded = state()
  let unsaved = bar.classList.contains('is-shown')
  const check = () => {
    const now = state()
    let changes = 0
    for (const key of new Set([...loaded.keys(), ...now.keys()])) if (loaded.get(key) !== now.get(key)) changes++
    bar.classList.toggle('is-shown', unsaved || changes > 0)
    count.textContent = changes || ''
    return changes
  }
  const ours = event => event.target.form === form || form.contains(event.target)
  for (const type of ['input', 'change']) document.addEventListener(type, event => { if (ours(event)) check() })
  check.reset = sent => {
    loaded = state(sent)
    unsaved = false
    check()
  }
  return check
}

// A snack fades out by itself (save-bar.css). Without motion it shows still, since the page's
// reduced-motion rule would end the fade, and hide it, at once; so it is taken away after as long.
export function dismissSnack(snack) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) setTimeout(() => snack.remove(), 4000)
}

const snack = document.querySelector('.db-snack')
if (snack) dismissSnack(snack)
// The snack says "saved" once; a reload must not say it again.
if (new URLSearchParams(location.search).has('saved')) history.replaceState(history.state, '', location.pathname)
