// Local filtering only. Without JS every meeting is still reachable.
export function meetingFilter(root, items) {
  const list = items[0]?.parentElement
  if (!list) return
  function showOverflow() {
    list.classList.toggle('has-more', list.scrollHeight > list.scrollTop + list.clientHeight + 2)
  }
  list.addEventListener('scroll', showOverflow, { passive: true })
  if ('ResizeObserver' in window) new ResizeObserver(showOverflow).observe(list)
  const box = root.querySelector('.db-filter')
  if (!box) return
  const input = box.querySelector('input')
  const status = box.querySelector('[role=status]')
  // Descriptions may be clipped. Match only the visible labels and read
  // them afresh so a host can also find a newly renamed draft.
  const labels = items.map(item => item.querySelectorAll('.pu-home-item-title, .pu-home-item-meta, .pz-option-text, .pz-option-duration'))
  function filter() {
    const words = input.value.toLowerCase().trim().replace(/(\d)\s*(?:minutes?|mins?)\b/g, '$1 min').split(/\s+/)
    let matches = 0
    for (const [i, item] of items.entries()) {
      const fields = Array.from(labels[i], label => label.textContent).join(' ').toLowerCase()
      item.hidden = !words.every(word => fields.includes(word))
      if (!item.hidden) matches++
    }
    // The editor normally tabs to the current meeting, which may now be hidden.
    if (items[0].matches('button')) {
      const entry = items.find(item => !item.hidden && item.getAttribute('aria-pressed') === 'true')
        ?? items.find(item => !item.hidden)
      for (const item of items) item.tabIndex = item === entry ? 0 : -1
    }
    list.scrollTop = 0
    showOverflow()
    status.textContent = !matches ? 'No meetings found. Try another name or duration.'
      : input.value.trim() ? matches + ' of ' + items.length : ''
    status.classList.toggle('pu-sr', matches > 0)
  }
  input.addEventListener('input', filter)
  input.addEventListener('keydown', event => {
    if (event.isComposing || !['Enter', 'ArrowDown'].includes(event.key)) return
    event.preventDefault()
    const first = items.find(item => !item.hidden)
    const target = first?.querySelector('a') || first
    if (event.key === 'Enter') target?.click()
    else target?.focus()
  })
  box.hidden = false
  filter()
  return () => {
    input.value = ''
    filter()
  }
}

const overview = document.querySelector('.db-meetings')
if (overview) meetingFilter(overview, [...overview.querySelectorAll('.pu-home-list li')])
