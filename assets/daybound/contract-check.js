/** The public check: the file's fingerprint is made here; the file itself is never sent. */
const input = document.getElementById('check')
const out = document.querySelector('[data-result]')
const line = (tag, text, className = '') => Object.assign(document.createElement(tag), { textContent: text, className })
const day = (t) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeStyle: 'short' }).format(t)

input.addEventListener('change', async () => {
  const file = input.files[0]
  if (!file) return
  out.replaceChildren(line('p', 'Checking…'))
  try {
    const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
    const sha = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
    const body = await (await fetch('/s/check', { method: 'POST', body: sha })).json()
    if (!body.ok) return out.replaceChildren(line('p', body.message, 'pu-err'))
    if (!body.found) return out.replaceChildren(line('p', 'No match. This file was changed, was never sealed here, or its sender deleted the contract.', 'pu-err'))
    const list = document.createElement('ul')
    for (const p of body.people) list.append(line('li', `${p.name}, signed ${day(p.at)}`))
    out.replaceChildren(line('p', `Original and unchanged: "${body.title}", completed ${day(body.sealedAt)}.`, 'pu-notice'), list)
  } catch {
    out.replaceChildren(line('p', 'The check did not work. Try again.', 'pu-err'))
  }
})
