// One native POST per request. Never let a second selection get lost on submit.
const forms = [...document.querySelectorAll('.sg-ask')]
function reserve(active) {
  for (const form of forms) {
    const blocked = active !== null && active !== form
    form.querySelector('.sg-drop').hidden = blocked
    form.querySelector('[data-wait]').hidden = !blocked
  }
}

for (const form of forms) {
  const drop = form.querySelector('.sg-drop')
  const input = drop.querySelector('input')
  const pick = drop.querySelector('.sg-pick')
  const selection = drop.querySelector('.sg-selection')
  const actions = form.querySelector('.sg-submit')
  const send = actions.querySelector('[type=submit]')
  const error = form.querySelector('[role=alert]')
  const wait = document.createElement('p')
  wait.dataset.wait = ''
  wait.className = 'pu-help'
  wait.hidden = true
  wait.textContent = 'Send or remove your selected file first.'
  form.append(wait)

  function render(file) {
    pick.hidden = !!file
    selection.hidden = actions.hidden = !file
    if (file) {
      selection.querySelector('[data-filename]').textContent = file.name
      selection.querySelector('[data-size]').textContent = file.size >= 1048576
        ? (file.size / 1048576).toFixed(1) + ' MB' : Math.ceil(file.size / 1024) + ' KB'
    }
  }

  function clear(message) {
    input.value = ''
    error.textContent = message
    error.hidden = !message
    render(null)
    reserve(null)
    input.focus()
  }

  input.addEventListener('change', () => {
    const file = input.files[0]
    if (!file) return clear('')
    if (!file.size) return clear('This file is empty. Choose another file.')
    if (file.size > 10 * 1024 * 1024) return clear('That file is too large. The limit is 10 MB.')
    if (file.type && !['application/pdf', 'image/jpeg', 'image/png', 'application/octet-stream'].includes(file.type)) {
      return clear('Choose a PDF, JPG or PNG file.')
    }
    error.hidden = true
    reserve(form)
    render(file)
  })
  input.addEventListener('dragover', () => drop.classList.add('is-over'))
  input.addEventListener('dragleave', () => drop.classList.remove('is-over'))
  input.addEventListener('drop', event => {
    drop.classList.remove('is-over')
    if (event.dataTransfer.files.length > 1) {
      event.preventDefault()
      clear('Choose one file at a time.')
    }
  })
  form.addEventListener('reset', () => clear(''))
  // Collapsing a replacement must release the other file pickers.
  const details = form.closest('details')
  details?.addEventListener('toggle', () => {
    if (!details.open && input.files.length) {
      clear('')
      details.querySelector('summary').focus()
    }
  })
  const label = [...send.childNodes]
  form.addEventListener('submit', () => {
    send.disabled = true
    send.textContent = 'Sending…'
    history.scrollRestoration = 'manual'
  })
  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      send.disabled = false
      send.replaceChildren(...label)
      render(input.files[0])
    }
  })
  form.classList.add('is-ready')
  actions.querySelector('[type=reset]').hidden = false
  render(input.files[0])
  if (!error.hidden) input.focus()
}
reserve(forms.find(form => form.querySelector('[type=file]').files.length) ?? null)
