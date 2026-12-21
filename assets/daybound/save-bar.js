// Raises a form's Cancel and Save once the form differs from how the page loaded,
// lowers them again when it matches, and shows on Save how many things changed.
// Fields outside the form that belong to it (form="…") count too. `part` folds
// fields that make one change together, such as a day's times. Edits made
// without an input event, such as a drag, call the returned check themselves.
export function watchChanges(form, part = name => name) {
  const bar = document.querySelector(`[data-save-bar="${form.id}"]`)
  if (!bar) return () => {}
  const count = bar.querySelector('[data-save-count]')
  const state = () => {
    const parts = new Map()
    for (const [name, value] of new FormData(form)) {
      const key = part(name)
      parts.set(key, `${parts.get(key) ?? ''}&${name}=${typeof value === 'string' ? value : value.name}`)
    }
    return parts
  }
  const loaded = state()
  const unsaved = bar.classList.contains('is-shown')
  const check = () => {
    const now = state()
    let changes = 0
    for (const key of new Set([...loaded.keys(), ...now.keys()])) if (loaded.get(key) !== now.get(key)) changes++
    bar.classList.toggle('is-shown', unsaved || changes > 0)
    count.textContent = changes || ''
  }
  const ours = event => event.target.form === form || form.contains(event.target)
  for (const type of ['input', 'change']) document.addEventListener(type, event => { if (ours(event)) check() })
  return check
}
