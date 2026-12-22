/** Draws a contract's PDFs with pdf.js, each page with a layer on top for fields. */
import * as pdfjs from './vendor/pdfjs/pdf.min.mjs'

const lib = new URL('./vendor/pdfjs/', import.meta.url).href
pdfjs.GlobalWorkerOptions.workerSrc = lib + 'pdf.worker.min.mjs'

export const make = (tag, className = '', text = '') => {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}

/**
 * Pages take their final size at once, so nothing jumps; each is drawn when it
 * comes near the window. Resolves with every page's layer, before drawing.
 */
export function showDocuments(host, documents) {
  const layers = new Map()
  for (const doc of documents) {
    const section = make('section', 'cp-doc')
    section.setAttribute('aria-label', doc.name)
    if (documents.length > 1) section.append(make('h2', '', doc.name))
    let file
    const open = () => (file ??= pdfjs.getDocument({
      url: doc.url, cMapUrl: lib + 'cmaps/', standardFontDataUrl: lib + 'standard_fonts/', wasmUrl: lib + 'wasm/', iccUrl: lib + 'iccs/', isEvalSupported: false,
    }).promise)
    const draw = async (sheet, number) => {
      const page = await (await open()).getPage(number)
      const width = sheet.clientWidth * Math.min(2.5, Math.max(1.5, devicePixelRatio || 1))
      const viewport = page.getViewport({ scale: Math.min(4, width / page.getViewport({ scale: 1 }).width) })
      const canvas = make('canvas')
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      canvas.setAttribute('role', 'img')
      const label = await page.getTextContent().then((t) => t.items.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim()).catch(() => '')
      canvas.setAttribute('aria-label', `Page ${number}. ${label}`.slice(0, 20000))
      await page.render({ canvas, viewport, annotationMode: 0 }).promise
      sheet.prepend(canvas)
      sheet.dataset.drawn = ''
    }
    const near = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        near.unobserve(entry.target)
        draw(entry.target, Number(entry.target.dataset.page) + 1).catch((err) => {
          console.error(err)
          file = undefined
          if (entry.target.querySelector('.cp-fail')) return
          const again = make('button', 'pu-btn pu-btn-ghost cp-fail', 'This page did not load. Try again')
          again.type = 'button'
          again.onclick = () => { again.remove(); near.observe(entry.target) }
          entry.target.append(again)
        })
      }
    }, { rootMargin: '900px 0px' })
    doc.pages.forEach(([w, h], index) => {
      const sheet = make('div', 'cp-page')
      sheet.style.aspectRatio = `${w} / ${h}`
      sheet.style.setProperty('--w', w)
      sheet.dataset.page = index
      sheet.dataset.doc = doc.id
      const layer = make('div', 'cp-layer')
      sheet.append(layer)
      section.append(sheet)
      layers.set(`${doc.id}/${index}`, layer)
    })
    host.append(section)
    section.querySelectorAll('.cp-page').forEach((p) => near.observe(p))
  }
  return layers
}

/** Put a field where it belongs; text in it is sized as on the finished PDF. */
export function place(node, field, page) {
  node.style.left = `${field.x * 100}%`
  node.style.top = `${field.y * 100}%`
  node.style.width = `${field.w * 100}%`
  node.style.height = `${field.h * 100}%`
  node.style.setProperty('--size', Math.min(12, field.h * page[1] * 0.75))
}
