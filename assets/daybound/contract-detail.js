/** The same lazy PDF.js renderer and private PDF URLs as the editor.
 * Until the viewer is ready the document and signature links open the PDF. */
import { showDocuments, make } from './contract-pdf.js'

const reader = document.querySelector('.cd-reader')
const { files, first } = JSON.parse(document.getElementById('cd-data').textContent)
const host = reader.querySelector('[data-sheets]')
const pager = reader.querySelector('.cd-pager')
const previous = pager.querySelector('[data-prev]')
const next = pager.querySelector('[data-next]')
const links = document.querySelectorAll('.cd-detail [data-preview]')
const layers = showDocuments(host, files)
for (const layer of layers.values()) layer.parentElement.hidden = true

let selected, current, sheet, marker
function show(index, page, mark) {
  const file = files[index]
  const layer = layers.get(file.id + '/' + page)
  if (!layer) return
  const [w, h] = file.pages[page]
  selected = index
  current = page
  marker?.remove()
  if (sheet) sheet.hidden = true
  sheet = layer.parentElement
  sheet.style.setProperty('--ratio', w / h)
  sheet.hidden = false
  reader.querySelector('[data-name]').textContent = file.name
  reader.querySelector('[data-open]').href = file.url + '#page=' + (page + 1)
  pager.hidden = file.pages.length === 1
  pager.querySelector('[data-page]').textContent = 'Page ' + (page + 1) + ' of ' + file.pages.length
  previous.setAttribute('aria-disabled', String(page === 0))
  next.setAttribute('aria-disabled', String(page === file.pages.length - 1))
  for (const link of links) {
    if (!link.dataset.mark && Number(link.dataset.preview) === selected) link.setAttribute('aria-current', 'true')
    else link.removeAttribute('aria-current')
  }
  if (mark) {
    // Point to the signature with an outline outside its bounds. Never touch the image.
    const [, x, y, width, height] = mark
    marker = make('span', 'cd-mark')
    marker.style.left = x * 100 + '%'
    marker.style.top = y * 100 + '%'
    marker.style.width = width * 100 + '%'
    marker.style.height = height * 100 + '%'
    layer.append(marker)
  }
}
previous.onclick = () => show(selected, current - 1)
next.onclick = () => show(selected, current + 1)
reader.addEventListener('keydown', e => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault()
    show(selected, current + (e.key === 'ArrowLeft' ? -1 : 1))
  }
})
for (const link of links) link.addEventListener('click', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.button !== 0) return
  e.preventDefault()
  const index = Number(link.dataset.preview)
  const mark = link.dataset.mark?.split(',').map(Number)
  show(index, mark?.[0] ?? files[index].start, mark)
  reader.focus({ preventScroll: true })
  reader.scrollIntoView({ block: 'nearest' })
})
show(first, files[first].start)
reader.querySelector('[data-open-fallback]').hidden = true
host.hidden = false
