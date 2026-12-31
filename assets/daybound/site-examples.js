// The complete examples live in the article. The reader only changes which
// part is in focus. No text, data or controls are required from a server.
;(() => {
  function control(label, onClick) {
    const button = document.createElement('button')
    button.type = 'button'
    if (label) button.setAttribute('aria-label', label)
    button.addEventListener('click', onClick)
    return button
  }

  for (const room of document.querySelectorAll('.ex-room')) {
    const items = [...room.querySelectorAll('li')]
    const select = (index) => {
      room.dataset.selected = String(index)
      items.forEach((item, i) => item.firstElementChild.setAttribute('aria-pressed', String(i === index)))
    }
    items.forEach((item, i) => {
      const button = control('', () => select(i))
      button.append(...item.childNodes)
      item.append(button)
    })
    select(0)
  }

  const svg = (path) => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`

  function diagram() {
    const el = document.createElement('div')
    el.className = 'ex-route'
    el.innerHTML = svg('M4 17V6q0-1 1-1h14q1 0 1 1v11H4Zm-2 2h20') +
      '<span>' + svg('M3 12h17m-7-7 7 7-7 7') + '</span>' +
      svg('M8 18H6a4.5 4.5 0 0 1-.7-8.94A6.5 6.5 0 0 1 18 10a4 4 0 1 1 0 8H8Z')
    return el
  }

  function clock() {
    const el = document.createElement('div')
    el.className = 'ex-dial'
    el.setAttribute('aria-hidden', 'true')
    el.innerHTML = '<i></i><i></i>'
    return el
  }

  for (const story of document.querySelectorAll('.ex-story')) {
    const rows = [...story.querySelectorAll('tbody tr')]
    if (!rows.length) continue
    const mac = story.classList.contains('ex-mac')
    const audit = story.classList.contains('ex-audit')
    const frame = document.createElement('div')
    frame.className = 'ex-frame'
    const paper = document.createElement('div')
    paper.className = 'ex-paper'
    const visual = mac ? diagram() : clock()
    const detail = document.createElement('div')
    detail.className = 'ex-detail'
    detail.setAttribute('aria-live', 'polite')
    detail.setAttribute('aria-atomic', 'true')
    detail.innerHTML = '<span></span><b></b><span></span>'
    const [day, time, event] = detail.children
    const bar = document.createElement('div')
    bar.className = 'ex-bars'
    const steps = rows.map(() => bar.appendChild(document.createElement('i')))
    const nav = document.createElement('div')
    nav.className = 'ex-nav'
    let index = 0

    function select(i) {
      index = (i + rows.length) % rows.length
      rows.forEach((row, j) => {
        row.querySelector('button').setAttribute('aria-pressed', String(j === index))
        steps[j].classList.toggle('is-lit', j <= index)
      })
      const [when, what, who] = Array.from(rows[index].cells, cell => cell.lastElementChild.textContent)
      if (mac) {
        visual.classList.toggle('ex-download', index === 0)
        time.textContent = when
        event.textContent = what
      } else {
        const [date, stamp] = when.split(', ')
        day.textContent = audit ? date + ' · UTC' : date
        time.textContent = stamp
        event.textContent = who ? what + ' · ' + who : what
        const [hours, minutes] = stamp.split(':').map(Number)
        visual.style.setProperty('--hours', (hours * 30 + minutes / 2) + 'deg')
        visual.style.setProperty('--minutes', minutes * 6 + 'deg')
      }
      // Alternate the keyframe name so even repeated timestamps get feedback.
      paper.classList.toggle('ex-alt')
    }

    rows.forEach((row, i) => {
      const [when, what, who] = Array.from(row.cells, cell => cell.lastElementChild)
      const label = [when.textContent, what.textContent, who?.textContent].filter(Boolean).join(', ')
      const button = control(label, () => select(i))
      button.append(...when.childNodes)
      when.append(button)
    })
    const back = control('Previous example step', () => select(index - 1))
    const next = control('Next example step', () => select(index + 1))
    back.innerHTML = svg('M20 12H4m7-7-7 7 7 7')
    next.innerHTML = svg('M4 12h16m-7-7 7 7-7 7')
    nav.append(back, bar, next)
    paper.append(visual, detail)
    frame.append(paper, nav)
    story.prepend(frame)
    select(0)
  }
})()
