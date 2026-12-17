// Daybound's own payment page (pt9, § 312j BGB): Stripe's card and address
// fields inside Daybound's page, and Daybound's own order button.
// Stripe.js (https://js.stripe.com/endive/stripe.js) is loaded before this.
//
// Order of a click on "Order with obligation to pay":
//   1. the terms box must be ticked;
//   2. the consent is recorded with Daybound (POST, CSRF-protected);
//   3. only then Stripe confirms the order, and sends the customer back to
//      /dashboard/billing/done.

const form = document.getElementById('db-pay')
const button = document.getElementById('db-pay-submit')
const terms = document.getElementById('db-pay-terms')
const errorBox = document.getElementById('db-pay-error')
const totalBox = document.querySelector('[data-stripe-total]')

function showError(message) {
  errorBox.textContent = message
  errorBox.hidden = false
}

function clearError() {
  errorBox.textContent = ''
  errorBox.hidden = true
}

async function start() {
  if (!form) return
  if (typeof window.Stripe !== 'function') {
    showError('The payment form could not load. Please check your connection, turn off any blocker for js.stripe.com, and reload the page.')
    return
  }
  const stripe = window.Stripe(form.dataset.publishableKey)
  const checkout = stripe.initCheckoutElementsSdk({
    clientSecret: form.dataset.clientSecret,
    elementsOptions: { appearance: { theme: 'stripe', variables: { colorPrimary: '#0E7C4C', borderRadius: '8px' } } },
  })
  checkout.createBillingAddressElement().mount('#db-pay-address')
  checkout.createPaymentElement().mount('#db-pay-element')

  const loaded = await checkout.loadActions()
  if (loaded.type !== 'success') {
    showError('This payment page has expired. Please go back and start again.')
    return
  }
  const { actions } = loaded
  // Stripe requires its own total on the page (actions.confirm refuses otherwise).
  const showTotal = (session) => {
    totalBox.textContent = session.total.total.amount
  }
  showTotal(actions.getSession())
  checkout.on('change', showTotal)
  button.disabled = false

  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    clearError()
    if (!terms.checked) {
      showError('Please tick the box to accept the terms of service and confirm you have read the privacy policy.')
      terms.focus()
      return
    }
    button.disabled = true
    try {
      const consent = await fetch(form.dataset.consentUrl, {
        method: 'POST',
        credentials: 'same-origin',
        body: new URLSearchParams({ csrf: form.dataset.csrf, session: form.dataset.session, terms: 'accepted' }),
      })
      if (consent.status === 409) {
        // A plan already runs for this account (another tab, a moment ago): never pay twice.
        window.location.assign('/dashboard/settings/billing')
        return
      }
      if (!consent.ok) throw new Error('consent')
    } catch {
      showError('We could not record your order. Please try again in a moment.')
      button.disabled = false
      return
    }
    const result = await actions.confirm()
    // On success Stripe has already moved the page on to /dashboard/billing/done.
    if (result.type === 'error') {
      showError(result.error.message || 'Your card was not accepted. Please check the details and try again.')
      button.disabled = false
    }
  })
}

start().catch(() => showError('The payment form could not load. Please reload the page.'))
