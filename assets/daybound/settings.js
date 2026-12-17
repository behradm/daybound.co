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

const fields = settings.querySelector('.db-profile-fields')
function updateCard() {
  const value = name => fields.elements.namedItem(name).value.trim()
  const name = value('name')
  const card = settings.querySelector('.db-person')
  card.dataset.card = value('profile_card')
  card.dataset.shape = value('avatar_shape')
  card.querySelector('.pu-host-name').textContent = name
  for (const badge of settings.querySelectorAll('.db-photo > div[aria-hidden], .db-avatar > div[aria-hidden]')) {
    badge.textContent = Array.from(name)[0]?.toUpperCase() || '?'
  }
  const org = card.querySelector('.pu-host-org')
  const company = value('company')
  const url = value('company_url')
  const job = value('job_title')
  org.textContent = job && company ? job + ', ' : job
  if (company && /^https?:\/\//i.test(url) && fields.elements.namedItem('company_url').validity.valid) {
    const link = document.createElement('a')
    link.className = 'pu-host-link'
    link.href = url
    link.target = '_blank'
    link.rel = 'noopener'
    link.textContent = company
    org.append(link)
  } else org.append(company)
  card.querySelector('.db-bio').textContent = value('profile_description')
  const bio = fields.elements.namedItem('profile_description')
  settings.querySelector('[data-bio-count]').textContent = bio.value.length + ' / ' + bio.maxLength
}
fields.addEventListener('input', updateCard)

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
  updateCard()
  showService()
})
