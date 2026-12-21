const theme = document.querySelector('.db-theme')
const root = document.documentElement
theme.hidden = false
theme.setAttribute('aria-pressed', String(root.dataset.theme === 'dark'))
theme.addEventListener('click', () => {
  const dark = root.dataset.theme !== 'dark'
  root.dataset.theme = dark ? 'dark' : 'light'
  theme.setAttribute('aria-pressed', String(dark))
  try { localStorage.setItem('daybound.theme', root.dataset.theme) } catch { /* Per-page choice only. */ }
})

// Native disclosures still open the account menu and event actions without JS; this closes them like menus.
const closeOutside = (event) => {
  for (const panel of document.querySelectorAll('.db-more[open], .db-me[open]')) {
    if (!panel.contains(event.target)) panel.open = false
  }
}
document.addEventListener('click', closeOutside)
document.addEventListener('focusin', closeOutside)
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return
  const panel = document.querySelector('.db-more[open], .db-me[open]')
  if (!panel) return
  panel.open = false
  panel.querySelector('summary').focus()
})

for (const button of document.querySelectorAll('.db-copy')) {
  button.hidden = false
  const label = button.querySelector('span')
  let timer
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copy)
      button.dataset.copied = ''
      label.textContent = 'Copied'
      clearTimeout(timer)
      timer = setTimeout(() => {
        delete button.dataset.copied
        label.textContent = 'Copy link'
      }, 1600)
    } catch {
      const details = button.parentElement.querySelector('.db-more')
      if (details) {
        details.open = true
        const url = details.querySelector('input')
        url.focus()
        url.select()
      } else {
        window.prompt('Copy your booking link', button.dataset.copy)
      }
    }
  })
}

// Some hosts use UTC or schedule without a connected calendar. Hiding
// suggestions here doesn't change any settings or affect a different host.
const hideSetup = document.querySelector('.db-hide-setup')
if (hideSetup) {
  const panel = hideSetup.closest('.db-setup')
  const key = 'daybound.setup.hidden.' + hideSetup.dataset.host
  try { panel.hidden = localStorage.getItem(key) === '1' } catch { /* Storage is optional. */ }
  hideSetup.hidden = false
  hideSetup.addEventListener('click', () => {
    panel.hidden = true
    document.querySelector('.db-views [aria-current]').focus({ preventScroll: true })
    try { localStorage.setItem(key, '1') } catch { /* This page only. */ }
  })
}
