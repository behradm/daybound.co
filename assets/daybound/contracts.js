/** The contract list: choosing a PDF starts the upload. */
for (const input of document.querySelectorAll('[data-submit]')) {
  input.addEventListener('change', () => {
    if (!input.files.length) return
    input.closest('label').classList.add('is-busy')
    input.form.requestSubmit()
  })
}
