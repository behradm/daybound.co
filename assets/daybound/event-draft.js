// A round trip through the template editor stays in the same tab. Only a
// random reference goes into URLs. Keep the form and its CSRF token separate.
const params = new URLSearchParams(location.search)
const key = id => 'daybound:event:' + id
const identifier = params.get('eventDraft') || document.querySelector('input[name=eventDraft]')?.value

function draft() {
  if (!identifier || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(identifier)) return null
  try {
    const saved = JSON.parse(sessionStorage.getItem(key(identifier)))
    if (saved?.fields && Array.isArray(saved.hosts) && Array.isArray(saved.open) && /^\/dashboard\/event-types\/[\w-]+$/.test(saved.path)) return saved
  } catch {}
  return null
}

// The editor can only go back to an event form, never a caller-provided URL.
export function eventReturn(templateId) {
  const saved = draft()
  if (!saved) return null
  const query = new URLSearchParams({ eventDraft: identifier })
  if (templateId) query.set('template', templateId)
  return saved.path + '?' + query + '#contract'
}

const cancel = document.querySelector('[data-event-cancel]')
if (cancel) cancel.href = eventReturn() || '/dashboard'

export function restoreEvent(form) {
  const saved = draft()
  if (!saved || saved.user !== form.dataset.user || saved.path !== location.pathname) return
  const controls = [...form.elements]
  for (const template of form.querySelectorAll('template[data-alternative-mode]')) {
    controls.push(...template.content.querySelectorAll('[name]'))
  }
  for (const control of controls) {
    if (!control.name || control.name === 'csrf' || control.type === 'submit') continue
    if (params.has('template') && ['template', 'sendContract'].includes(control.name)) continue
    if (!Object.hasOwn(saved.fields, control.name)) continue
    const value = saved.fields[control.name]
    if (control.type === 'checkbox') control.checked = value
    else if (control.tagName !== 'SELECT' || [...control.options].some(o => o.value === value)) control.value = value
  }
  // These rows may have been rearranged with the event editor's Move buttons.
  const list = form.querySelector('[data-host-list]')
  if (list) {
    const rows = [...list.querySelectorAll('.pu-host-row')]
    const anchor = rows.at(-1)?.nextSibling
    for (const name of saved.hosts) {
      const row = rows.find(r => r.querySelector('input[type=checkbox]')?.name === name)
      if (row && anchor) list.insertBefore(row, anchor)
    }
  }
  for (const [i, details] of [...form.querySelectorAll('details')].entries()) {
    if (saved.open.includes(i)) details.open = true
  }
  sessionStorage.removeItem(key(identifier))
  history.replaceState(history.state, '', location.pathname + '#contract')
}

export function editTemplate(form, link) {
  // Without scripts, the link opens separately and leaves the event intact.
  link.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button) return
    // Shared and connected templates have a read-only page. Preview them in a separate tab.
    if (link.hasAttribute('data-edit-template') && !link.hasAttribute('data-resume')) return
    const id = crypto.randomUUID()
    const fields = Object.create(null)
    for (const control of form.elements) {
      if (!control.name || control.name === 'csrf' || control.type === 'submit') continue
      fields[control.name] = control.type === 'checkbox' ? control.checked : control.value
    }
    const hosts = [...form.querySelectorAll('.pu-host-row input[type=checkbox]')].map(c => c.name)
    const open = [...form.querySelectorAll('details')].flatMap((d, i) => d.open ? [i] : [])
    const action = new URL(form.action).pathname
    const path = action === '/dashboard/event-types' ? action + '/new' : action
    try {
      sessionStorage.setItem(key(id), JSON.stringify({ user: form.dataset.user, path, fields, hosts, open }))
    } catch {
      return
    }
    event.preventDefault()
    const target = new URL(link.href)
    target.searchParams.set('eventDraft', id)
    location.assign(target)
  })
}
