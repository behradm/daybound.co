// Article enhancements. The whole table and conversation can be read without JS.
(() => {
  const index = document.querySelector('.ls-index')
  if (index) {
    const filter = index.querySelector('.ls-filter')
    const search = filter.querySelector('[type=search]')
    const table = index.querySelector('.st-table')
    const preview = document.querySelector('.st-design [name=design]')
    const designs = [...index.querySelectorAll('.ls-print')].map(print => {
      const row = print.closest('tr')
      const text = [...row.cells].map(cell => cell.lastElementChild.textContent.trim()).join(' ').toLowerCase()
      if (preview) {
        const button = document.createElement('button')
        button.type = 'button'
        button.setAttribute('aria-label', 'Preview ' + print.textContent.trim())
        print.replaceWith(button)
        button.append(print)
        button.addEventListener('click', () => {
          preview.value = print.dataset.look
          preview.dispatchEvent(new Event('change', { bubbles: true }))
          preview.focus({ preventScroll: true })
          preview.closest('.st-design').scrollIntoView({ block: 'center' })
        })
      }
      return { row, text, palette: print.dataset.palette }
    })
    function update() {
      const words = search.value.toLowerCase().trim().split(/\s+/)
      const palette = filter.querySelector(':checked').value
      let count = 0
      for (const design of designs) {
        const includes = palette === 'all' || palette === design.palette
        design.row.hidden = !includes || !words.every(word => design.text.includes(word))
        if (!design.row.hidden) count++
      }
      table.hidden = count === 0
      filter.querySelector('output').value = count + (count === 1 ? ' design' : ' designs')
    }
    filter.hidden = false
    filter.addEventListener('input', () => {
      const pinned = index.getBoundingClientRect().top < filter.getBoundingClientRect().top
      update()
      if (pinned) index.scrollIntoView({ behavior: 'instant', block: 'start' })
    })
    window.addEventListener('pageshow', update)
    update()
  }

  function copyButton(holder, target, label, value = target.textContent) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'ls-copy'
    button.textContent = 'Copy'
    button.setAttribute('aria-label', 'Copy ' + label)
    const result = document.createElement('span')
    result.setAttribute('role', 'status')
    let feedback
    button.addEventListener('click', async () => {
      clearTimeout(feedback)
      try {
        await navigator.clipboard.writeText(value)
        result.textContent = 'Copied'
      } catch {
        // Browsers without clipboard permission can still copy the selection.
        window.getSelection()?.selectAllChildren(target)
        result.textContent = 'Select Copy in your browser'
      }
      feedback = setTimeout(() => { result.textContent = '' }, 3000)
    })
    holder.append(button, result)
  }
  for (const block of document.querySelectorAll('.ls-snippet')) {
    const caption = block.querySelector('.ls-caption')
    copyButton(caption, block.querySelector('code'), caption.textContent + ' code')
  }
  for (const line of document.querySelectorAll('.ls-words tbody td > span:last-child, .ls-prompts tbody th > span:last-child')) {
    const text = document.createElement('span')
    text.append(...line.childNodes)
    line.append(text)
    copyButton(line, text, text.textContent, text.textContent.replace(/^“|”$/g, ''))
  }
  const address = document.querySelector('.ls-address')
  if (address) copyButton(address.parentElement, address, 'MCP address')

  const replay = document.querySelector('.ls-replay')
  if (replay) {
    const turns = replay.nextElementSibling
    const label = replay.querySelector('span')
    const reduce = matchMedia('(prefers-reduced-motion: reduce)')
    let timer
    function finish() {
      clearTimeout(timer)
      turns.classList.remove('ls-playing')
      label.textContent = 'Replay'
      replay.hidden = reduce.matches
    }
    replay.addEventListener('click', () => {
      if (turns.classList.contains('ls-playing')) return finish()
      turns.classList.add('ls-playing')
      label.textContent = 'Show all'
      timer = setTimeout(finish, 4500)
    })
    reduce.addEventListener('change', finish)
    finish()
  }
})()
