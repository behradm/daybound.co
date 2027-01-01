// The timeline and arrow keys already work through the native radio group.
// Supplement them with buttons that keep focus in place for repeated paging.
for (const journey of document.querySelectorAll('.sj-journey')) {
  const controls = journey.querySelector('.sj-controls')
  const steps = [...journey.querySelectorAll('.sj-step input')]
  const announcement = document.createElement('span')
  announcement.className = 'sj-announcement'
  announcement.setAttribute('role', 'status')
  controls.append(announcement)
  controls.hidden = false

  const [back, next] = controls.querySelectorAll('button')
  function move(delta) {
    const index = steps.findIndex(step => step.checked)
    const target = steps[(index + delta + steps.length) % steps.length]
    target.checked = true
    const panel = document.getElementById(target.getAttribute('aria-controls'))
    const product = panel.querySelector('.sj-product')
    announcement.textContent = [
      target.labels[0].querySelector('.sj-title').textContent,
      product.querySelector('a').textContent,
      product.querySelector('.st-status').textContent,
      panel.querySelector('p').textContent,
    ].join('. ')
  }
  back.addEventListener('click', () => move(-1))
  next.addEventListener('click', () => move(1))
}
