// The cost calculators in /guides (pt24). The prices sit in the page itself, in
// data-plans, so the table and the calculator can't disagree. Without this
// script the calculator stays hidden and the price table does the job.
(() => {
  for (const form of document.querySelectorAll('.st-calculator')) {
    const plans = JSON.parse(form.dataset.plans)
    const { plan, people, billing, sends } = form.elements
    const output = form.querySelector('output')
    for (const button of form.querySelectorAll('[data-step]')) {
      const field = button.parentElement.querySelector('input')
      button.addEventListener('click', () => {
        field.stepUp(Number(button.dataset.step))
        show()
      })
    }
    const money = value => value.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2 })
    const show = () => {
      for (const input of form.querySelectorAll('input[type=number]')) {
        input.previousElementSibling.disabled = Number(input.value) <= Number(input.min)
        input.nextElementSibling.disabled = Number(input.value) >= Number(input.max)
      }
      const chosen = plans[plan.value]
      const count = Math.max(1, Math.floor(Number(people.value) || 1))
      if (chosen.max && count > chosen.max) {
        output.textContent = `${chosen.name} is for ${chosen.max === 1 ? '1 person' : `up to ${chosen.max} people`}. Pick another plan.`
        return
      }
      const yearly = billing.value === 'yearly'
      let year = chosen[billing.value] * count * 12
      const sent = sends ? Math.max(0, Math.floor(Number(sends.value) || 0)) : 0
      if (chosen.sendsMax && sent > chosen.sendsMax) {
        output.textContent = `${chosen.name} stops at ${chosen.sendsMax} a month. Pick another plan.`
        return
      }
      const extra = chosen.extra
        ? Math.max(0, yearly ? sent * 12 - chosen.extra.perYear * count : (sent - chosen.extra.perMonth * count) * 12)
        : 0
      if (extra) year += extra * chosen.extra[billing.value]
      const amount = document.createElement('strong')
      amount.textContent = money(year / 12)
      if (amount.textContent.length > 8) amount.className = 'st-long-price'
      output.replaceChildren(amount, ` a month, ${money(year)} a year${extra ? `, including ${extra.toLocaleString('en-US')} extra` : ''}`)
    }
    form.addEventListener('input', show)
    form.addEventListener('submit', event => event.preventDefault())
    form.hidden = false
    show()
  }
})()
