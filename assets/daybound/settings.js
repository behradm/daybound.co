const settings = document.querySelector('.db-settings')
const tabs = settings.querySelectorAll('.db-tabs a')

function updateSection() {
  const target = document.getElementById(location.hash.slice(1))
  const current = target?.closest('.db-pane')?.id || settings.dataset.section
  for (const link of tabs) {
    if (link.hash === '#' + current) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
  if (target instanceof HTMLDetailsElement) target.open = true
}

updateSection()
window.addEventListener('hashchange', updateSection)

// Postbacks may have opened a disclosure below the fold. Announce the
// message and show it without pulling a visible error out of context.
const error = settings.querySelector('.db-pane[data-current] .pu-err')
if (error && error.getClientRects().length) {
  error.tabIndex = -1
  error.focus({ preventScroll: true })
  error.scrollIntoView({ block: 'nearest' })
}

const channel = settings.querySelector('.pu-channel-add form')
function showService() {
  const kind = channel.elements.namedItem('kind').value
  for (const panel of channel.querySelectorAll('[data-service]')) {
    panel.hidden = panel.dataset.service !== kind
    // A previous, invalid Slack URL must not block a Telegram submission.
    for (const input of panel.querySelectorAll('input')) input.disabled = panel.hidden
  }
}
channel.addEventListener('change', showService)
showService()
window.addEventListener('pageshow', () => {
  updateSection()
  showService()
})
