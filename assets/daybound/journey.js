/* A local walkthrough using a fictional guest, document, signature and file.
   Only elements within the sample change. Nothing is submitted or stored. */
(() => {
  const find = selector => document.querySelector(selector)
  const all = selector => [...document.querySelectorAll(selector)]
  const poster = find('.poster')
  const template = find('#template')
  const when = find('#when')
  const request = find('#request')
  const signature = find('.signbox')
  const finish = find('[data-demo="finish"]')
  const exit = find('.exit')
  const expand = find('.expand')
  let opener
  let needsFile = false

  const hasRequest = () => request.getAttribute('aria-checked') === 'true'
  function describeRule() {
    const timing = when.value === 'booked' ? 'Once Nina books' : 'After Nina’s scheduled call'
    const next = hasRequest() ? 'Once she signs, she’ll be asked to upload a copy of her ID.' : 'Both parties will receive a signed copy.'
    find('.ruleinfo').textContent = timing + ', she’ll receive a signing link for the ' + template.value + '. ' + next
    find('.sheet-title').textContent = template.value
  }
  template.addEventListener('change', describeRule)
  when.addEventListener('change', describeRule)
  request.addEventListener('click', () => {
    request.setAttribute('aria-checked', String(!hasRequest()))
    describeRule()
  })
  describeRule()

  function sign(applied) {
    signature.setAttribute('aria-pressed', String(applied))
    finish.disabled = !applied
  }
  signature.addEventListener('click', () => sign(finish.disabled))

  function prepare(choice) {
    sign(false)
    needsFile = !!choice && hasRequest()
    const title = template.value
    all('.sim [data-title]').forEach(label => label.textContent = title)
    all('[data-choice]').forEach(label => label.textContent = choice)
    find('[data-linked]').hidden = !choice
    find('[data-when]').textContent = choice ? ' · ' + choice : ''
    find('[data-timing]').textContent = when.value === 'booked'
      ? 'Nina gets a signing link as soon as she books.'
      : 'Nina gets a signing link after the scheduled call.'
    find('[data-clause]').textContent = template.selectedIndex === 0
      ? 'Both parties agree to keep the project materials and ideas shared during our conversations confidential.'
      : 'Bloom Studio and Nina Park agree to the scope, schedule and fees in the attached project proposal.'
    find('[data-file]').hidden = true
  }

  function show(stage) {
    const playing = stage !== 'both'
    poster.classList.toggle('playing', playing)
    exit.hidden = !playing
    expand.hidden = playing || !find('.cinema').showModal
    all('[data-stage]').forEach(card => { card.hidden = card.dataset.stage !== stage })
    if (!playing) {
      opener?.focus({ preventScroll: true })
      if (opener && !poster.contains(opener)) opener.scrollIntoView({ block: 'center' })
      return
    }
    const card = find('.sim:not([hidden])')
    card.tabIndex = -1
    card.setAttribute('role', 'group')
    card.setAttribute('aria-label', card.querySelector('h3').textContent)
    card.focus({ preventScroll: true })
    if (!find('.cinema').open) poster.scrollIntoView({ block: 'center' })
  }

  exit.addEventListener('click', () => show('both'))
  poster.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !exit.hidden) {
      event.preventDefault()
      show('both')
    }
  })
  all('[data-demo]').forEach(button => button.addEventListener('click', () => {
    if (!button.closest('.sim')) opener = button
    switch (button.dataset.demo) {
      case 'book':
        show('book')
        break
      case 'reserve':
        prepare(button.dataset.booking)
        show('sent')
        break
      case 'from-web':
        prepare(find('#web-choice').textContent)
        show('sign')
        break
      case 'sign':
        prepare('')
        show('sign')
        break
      case 'advance':
        show('sign')
        break
      case 'finish':
        if (!finish.disabled) show(needsFile ? 'upload' : 'done')
        break
      case 'upload':
      case 'skip':
        find('[data-file]').hidden = button.dataset.demo !== 'upload'
        show('done')
        break
    }
  }))
  find('.calls').hidden = false
  all('.float-card').forEach(button => { button.disabled = false })
  find('.ft-action[data-demo="sign"]').hidden = false

  const ways = all('.way')
  all('.stops details').forEach((details, index) => details.addEventListener('toggle', () => {
    if (!details.open) return
    ways.forEach((way, i) => { way.hidden = i !== index })
    find('.stepstage').dataset.index = index
  }))

  function revealAutomation() {
    if (location.hash === '#booking-automation') find('#booking-automation').open = true
  }
  window.addEventListener('hashchange', revealAutomation)
  revealAutomation()

  const seats = all('[data-seats]')
  seats.forEach(button => button.addEventListener('click', () => {
    seats.forEach(option => {
      option.setAttribute('aria-pressed', String(option === button))
      document.getElementById(option.getAttribute('aria-controls')).hidden = option !== button
    })
  }))
  find('.compare .tabs').hidden = false
})()
