// Self-contained samples. None of these controls sends or stores a booking.
function designPreview(root) {
  const design = root.querySelector('[name=design]')
  const font = root.querySelector('[name=font]')
  const corners = root.querySelector('[name=corners]')
  const card = root.querySelector('.st-pass')
  const title = card.querySelector('b')
  const art = root.querySelector('.pu-lt-art')
  const gallery = []
  function applyFont() {
    const { face, weight } = font.selectedOptions[0].dataset
    title.style.fontFamily = face
    title.style.fontWeight = weight
  }
  function showDesign() {
    art.className = 'pu-lt-art pu-lt-art-' + design.value
    card.className = 'st-pass pu-lt-mock-' + design.value
    font.value = design.selectedOptions[0].dataset.font
    applyFont()
    gallery.forEach((button, index) => {
      button.setAttribute('aria-pressed', String(index === design.selectedIndex))
    })
  }
  // The tiles and the menu both use LOOK_PRESETS in the same order.
  for (const tile of document.querySelectorAll('.st-looks li')) {
    const index = gallery.length
    const button = document.createElement('button')
    button.type = 'button'
    button.append(...tile.childNodes)
    tile.append(button)
    gallery.push(button)
    button.addEventListener('click', () => {
      design.selectedIndex = index
      showDesign()
      design.focus({ preventScroll: true })
      root.scrollIntoView({ block: 'center' })
    })
  }
  root.querySelectorAll('.st-sample button').forEach((button, i) => {
    button.hidden = false
    button.addEventListener('click', () => {
      const n = design.options.length
      design.selectedIndex = (design.selectedIndex + (i ? 1 : -1) + n) % n
      showDesign()
    })
  })
  design.addEventListener('change', showDesign)
  font.addEventListener('change', applyFont)
  corners.addEventListener('change', () => { card.dataset.corners = corners.value })
  root.querySelector('.st-dock').hidden = false
  card.dataset.corners = corners.value
  showDesign()
}

function embedPreview(root) {
  const styles = root.querySelector('.st-switch')
  const trigger = root.querySelector('.st-trigger')
  const panel = root.querySelector('#st-widget')
  const close = root.querySelector('.st-dismiss')
  const welcome = root.querySelector('.st-welcome')
  const picker = root.querySelector('.st-picker')
  function show(open) {
    const inline = ['inline', 'iframe'].includes(root.dataset.style)
    trigger.hidden = inline || open
    trigger.setAttribute('aria-expanded', String(open))
    panel.hidden = !inline && !open
    close.hidden = !open
    welcome.hidden = !open || root.dataset.style !== 'launcher'
    picker.hidden = !welcome.hidden
    if (open) close.focus()
  }
  function selectStyle() {
    root.dataset.style = styles.querySelector('input:checked').value
    show(false)
    panel.scrollTop = 0
  }
  function dismiss() {
    show(false)
    trigger.focus()
  }
  styles.hidden = false
  styles.addEventListener('change', selectStyle)
  trigger.addEventListener('click', () => show(true))
  close.addEventListener('click', dismiss)
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !close.hidden) dismiss()
  })
  welcome.querySelector('button').addEventListener('click', () => {
    welcome.hidden = true
    picker.hidden = false
    picker.querySelector('input:checked').focus()
  })
  selectStyle()
}

document.querySelectorAll('.st-design').forEach(designPreview)
document.querySelectorAll('.st-embed').forEach(embedPreview)
