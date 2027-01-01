// These are local examples. They don't create a meeting or send a document.
(() => {
  function choose(root, show) {
    const filters = root.querySelector('.so-filters, .so-switch')
    const buttons = [...filters.querySelectorAll('button')]
    function update(index) {
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(index === i)))
      show(index)
    }
    buttons.forEach((button, i) => button.addEventListener('click', () => update(i)))
    filters.hidden = false
    update(0)
  }

  const sample = document.querySelector('.so-sample')
  if (sample) {
    const scenes = [...sample.querySelectorAll('.so-scene')]
    choose(sample, selected => {
      scenes.forEach((scene, i) => { scene.hidden = i !== selected })
    })
  }

  const index = document.querySelector('.so-index')
  if (index) {
    const covers = index.querySelectorAll('[data-group]')
    choose(index, selected => {
      for (const item of covers) item.hidden = selected !== 0 && item.dataset.group !== String(selected)
    })
  }

  document.querySelectorAll('.so-cases').forEach(root => {
    const rows = [...root.querySelectorAll('tbody tr')].map(row =>
      [...row.querySelectorAll('td > span:last-child')].map(cell => cell.textContent))
    const outputs = root.querySelectorAll('.so-triptych p')
    choose(root, index => {
      outputs.forEach((p, i) => { p.textContent = rows[index][i] })
    })
    root.querySelector('details').open = false
    root.querySelector('.so-picker').hidden = false
  })
})()
