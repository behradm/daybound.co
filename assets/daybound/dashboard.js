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

// Native disclosures still expose navigation, event actions and selectable URLs without JS.
const menu = document.querySelector('.db-toggle')
const closeOutside = (event) => {
  const panel = document.querySelector('.db-more[open]')
  if (panel && !panel.contains(event.target)) panel.open = false
  if (menu.open && !event.target.closest('.pu-dash-header')) menu.open = false
}
document.addEventListener('click', closeOutside)
document.addEventListener('focusin', closeOutside)
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return
  const panel = document.querySelector('.db-more[open], .db-toggle[open]')
  if (!panel) return
  panel.open = false
  panel.querySelector('summary').focus()
})
matchMedia('(max-width: 900px)').addEventListener('change', () => { menu.open = false })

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
