/** Arrived from the "signed by everyone" email: start the zip. The button stays for when a browser holds it back. */
const button = document.querySelector('[data-download-all]')
if (button) {
  // Only once: a reload or "back" must not download it again.
  history.replaceState(history.state, '', location.pathname)
  button.click()
}
