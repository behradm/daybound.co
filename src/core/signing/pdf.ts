/**
 * Everything that opens or writes a PDF, on LibPDF (MIT). Loaded with a
 * dynamic import by its callers: no other request pays for it.
 */

import { P12Signer, PDF, rgb, type EmbeddedFont, type PDFImage, type PDFPage } from '@libpdf/core'
import { MAX_PAGES, type Contract, type ContractDocument, type ContractEvent, type ContractField, type Recipient } from '../domain/signing.js'
import { NOTO_SANS_BASE64 } from './font.js'

const bytesOf = (base64: string): Uint8Array => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))

export interface Seal {
  /** The certificate and its key, a base64 PKCS#12 file. */
  p12: string
  password: string
}

export type Inspection = { ok: true; bytes: Uint8Array; pages: Array<[number, number]> } | { ok: false; message: string }

/** Is this PDF one that can be signed? Returns the bytes to store, with any form fields and notes made part of the page. */
export async function inspectPdf(input: Uint8Array): Promise<Inspection> {
  const no = (message: string): Inspection => ({ ok: false, message })
  if (new TextDecoder('latin1').decode(input.subarray(0, 1024)).indexOf('%PDF-') < 0) return no('That file is not a PDF.')
  try {
    const pdf = await PDF.load(input)
    if (pdf.isEncrypted) return no('This PDF is protected with a password or restrictions. Save a copy without protection and upload that.')
    const count = pdf.getPageCount()
    if (count < 1) return no('This PDF has no pages.')
    if (count > MAX_PAGES) return no(`This PDF has ${count} pages. The limit is ${MAX_PAGES}.`)
    const form = pdf.getForm()
    if (form?.getFields().some((f) => f.type === 'signature' && (f as { isSigned?: () => boolean }).isSigned?.())) {
      return no('This PDF already carries a digital signature, which placing fields on it would break. Upload the unsigned version.')
    }
    // What a viewer could change or hide (form fields, notes, layers) becomes
    // plain page content, so signers see exactly the bytes that get sealed.
    if (form || pdf.hasLayers() || pdf.getPages().some((p) => p.getAnnotations().length > 0)) pdf.flattenAll()
    const bytes = await pdf.save()
    // The saved copy must open again: better found now than when everyone has signed.
    const again = await PDF.load(bytes)
    const pages = again.getPages().map((p): [number, number] => {
      const f = frame(p)
      return [Math.round(f.width * 100) / 100, Math.round(f.height * 100) / 100]
    })
    if (pages.length !== count || pages.some(([w, h]) => !(w >= 36 && h >= 36 && w <= 14_400 && h <= 14_400))) return no('This PDF has a page size that cannot be signed.')
    return { ok: true, bytes, pages }
  } catch (err) {
    console.warn('[daybound] a PDF could not be read', err)
    return no('This PDF could not be read. Open it, save or print it as a new PDF, and upload that copy.')
  }
}

/** A page as a reader shows it, and the way from a spot on it to PDF coordinates. */
function frame(page: PDFPage): { width: number; height: number; angle: number; at(u: number, v: number): { x: number; y: number } } {
  const media = page.getMediaBox()
  const crop = page.getCropBox()
  const norm = (b: { x: number; y: number; width: number; height: number }) => ({
    x0: Math.min(b.x, b.x + b.width), y0: Math.min(b.y, b.y + b.height), x1: Math.max(b.x, b.x + b.width), y1: Math.max(b.y, b.y + b.height),
  })
  const m = norm(media)
  const c = norm(crop)
  let x0 = Math.max(m.x0, c.x0), y0 = Math.max(m.y0, c.y0), x1 = Math.min(m.x1, c.x1), y1 = Math.min(m.y1, c.y1)
  if (x1 <= x0 || y1 <= y0) ({ x0, y0, x1, y1 } = m)
  const cw = x1 - x0
  const ch = y1 - y0
  const angle = page.rotation
  const side = angle === 90 || angle === 270
  return {
    width: side ? ch : cw,
    height: side ? cw : ch,
    angle,
    at(u, v) {
      if (angle === 90) return { x: x0 + v, y: y0 + u }
      if (angle === 180) return { x: x1 - u, y: y0 + v }
      if (angle === 270) return { x: x1 - v, y: y1 - u }
      return { x: x0 + u, y: y1 - v }
    },
  }
}

const INK = rgb(0.07, 0.09, 0.2)
const GREY = rgb(0.38, 0.38, 0.42)

function wrap(font: EmbeddedFont, text: string, size: number, width: number): string[] {
  const lines: string[] = []
  let line = ''
  const fits = (s: string) => font.widthOfTextAtSize(s, size) <= width
  for (let word of text.split(' ')) {
    if (fits(line ? `${line} ${word}` : word)) {
      line = line ? `${line} ${word}` : word
      continue
    }
    if (line) lines.push(line)
    // One word wider than the line (a hash, a long name) breaks where it must.
    while (!fits(word) && word.length > 1) {
      let n = word.length - 1
      while (n > 1 && !fits(word.slice(0, n))) n--
      lines.push(word.slice(0, n))
      word = word.slice(n)
    }
    line = word
  }
  lines.push(line)
  return lines
}

/** The largest size, up to `max`, at which the text fits the box. */
function fit(font: EmbeddedFont, text: string, w: number, h: number, max: number): { size: number; lines: string[] } {
  for (let size = max; ; size -= 0.5) {
    const lines = wrap(font, text, size, w)
    if (lines.length * size * 1.2 <= h + 0.01 || (lines.length === 1 && size <= h)) return { size, lines }
    if (size <= 2) return { size, lines }
  }
}

export interface SignerMarks {
  recipient: Recipient
  signature: Uint8Array | null
  initials: Uint8Array | null
}

/** Write what everyone filled in onto one document, then seal it. */
export async function sealDocument(source: Uint8Array, documentId: string, fields: ContractField[], people: SignerMarks[], seal: Seal, now: number): Promise<Uint8Array> {
  const pdf = await PDF.load(source)
  const pages = pdf.getPages()
  const mine = fields.filter((f) => f.documentId === documentId)
  const font = pdf.embedFont(bytesOf(NOTO_SANS_BASE64))
  const images = new Map<Uint8Array, PDFImage>()

  for (const f of mine) {
    const page = pages[f.page]
    const person = people.find((p) => p.recipient.id === f.recipientId)
    if (!page || !person) throw new Error(`signing: field ${f.id} has no page or person`)
    const box = frame(page)
    const u = f.x * box.width
    const v = f.y * box.height
    const w = f.w * box.width
    const h = f.h * box.height
    /** Upright for the reader, whatever way the page is turned. */
    const text = (s: string, atU: number, baseline: number, size: number) => {
      const p = box.at(atU, baseline)
      page.drawText(s, { x: p.x, y: p.y, size, font, color: INK, ...(box.angle ? { rotate: { angle: box.angle, origin: p } } : {}) })
    }

    if (f.kind === 'signature' || f.kind === 'initials') {
      const png = f.kind === 'signature' ? person.signature : person.initials
      if (!png) throw new Error(`signing: ${f.kind} missing for field ${f.id}`)
      const image = images.get(png) ?? pdf.embedPng(png)
      images.set(png, image)
      const scale = Math.min(w / image.width, h / image.height)
      const iw = image.width * scale
      const ih = image.height * scale
      const p = box.at(u, v + h - (h - ih) / 2)
      page.drawImage(image, { x: p.x, y: p.y, width: iw, height: ih, ...(box.angle ? { rotate: { angle: box.angle, origin: p } } : {}) })
      continue
    }
    const value = person.recipient.values[f.id]
    if (!value) continue
    if (f.kind === 'checkbox' || f.kind === 'radio') {
      const s = Math.min(w, h)
      const cu = u + w / 2
      const cv = v + h / 2
      const at = (du: number, dv: number) => box.at(cu + du * s, cv + dv * s)
      if (f.kind === 'radio') page.drawCircle({ ...at(0, 0), radius: s * 0.28, color: INK })
      else {
        page.drawLine({ start: at(-0.3, 0), end: at(-0.08, 0.25), thickness: Math.max(1, s * 0.12), color: INK })
        page.drawLine({ start: at(-0.08, 0.25), end: at(0.33, -0.28), thickness: Math.max(1, s * 0.12), color: INK })
      }
      continue
    }
    const { size, lines } = fit(font, value, Math.max(4, w - 2), h, 12)
    const lead = size * 1.2
    const top = v + Math.max(0, (h - lines.length * lead) / 2)
    lines.forEach((line, i) => text(line, u + 1, top + lead * i + size * 0.95, size))
  }
  return applySeal(pdf, seal, now, 'Sealed after everyone signed')
}

async function applySeal(pdf: PDF, seal: Seal, now: number, reason: string): Promise<Uint8Array> {
  const signer = await P12Signer.create(bytesOf(seal.p12), seal.password)
  const { bytes } = await pdf.sign({ signer, reason, signingTime: new Date(now) })
  return bytes
}

const utc = (t: number | null): string => (t === null ? '' : `${new Date(t).toISOString().slice(0, 19).replace('T', ' ')} UTC`)

const EVENT_WORDS: Record<ContractEvent['kind'], string> = {
  created: 'Created', scheduled: 'Scheduled', sent: 'Sent', notified: 'Signing link emailed', viewed: 'Documents opened', code_sent: 'One-time code emailed',
  code_ok: 'Code entered correctly', signed: 'Signed', approved: 'Approved', declined: 'Declined', corrected: 'Contact details corrected', reminded: 'Reminder emailed',
  uploaded: 'File uploaded', upload_opened: 'Uploaded file opened', upload_deleted: 'Uploaded file deleted', completed: 'Completed', voided: 'Cancelled', expired: 'Deadline passed',
  edited: 'Edited before sending', rescheduled: 'Send time changed', held: 'Not sent at the planned time',
}
export const eventWords = (kind: ContractEvent['kind']): string => EVENT_WORDS[kind] ?? kind

const VERIFIED = {
  link: 'Personal link sent to this email address',
  code: 'Personal link sent to this email address, and an access code agreed with the sender',
  email: 'Personal link sent to this email address, and a one-time code sent to it',
} as const

/** The separate PDF that says who signed what, when and how. */
export async function certificatePdf(d: { brandName: string; contract: Contract; documents: ContractDocument[]; recipients: Recipient[]; events: ContractEvent[]; sender: string; seal: Seal; now: number }): Promise<Uint8Array> {
  const pdf = PDF.create()
  const font = pdf.embedFont(bytesOf(NOTO_SANS_BASE64))
  pdf.setTitle(`Signing certificate: ${d.contract.title}`)
  const left = 50
  const width = 495
  let page = pdf.addPage({ size: 'a4' })
  let y = 790
  const put = (value: string, size = 9.5, color = INK, indent = 0) => {
    // An uploaded file's name or a browser's name may hold any letter.
    const text = [...value].map((ch) => (font.canEncode(ch) ? ch : '?')).join('')
    for (const line of wrap(font, text, size, width - indent)) {
      if (y < 60) {
        page = pdf.addPage({ size: 'a4' })
        y = 790
      }
      page.drawText(line, { x: left + indent, y, size, font, color })
      y -= size * 1.45
    }
  }
  const heading = (value: string) => {
    if (y < 120) {
      page = pdf.addPage({ size: 'a4' })
      y = 790
    }
    y -= 14
    put(value, 13)
    y -= 2
  }

  put('Signing certificate', 21)
  y -= 6
  put(d.contract.title, 13)
  put(`Contract ID ${d.contract.id}`, 9, GREY)
  put(`Sent by ${d.sender}`, 9, GREY)
  put(`Sent ${utc(d.contract.sentAt)}. Sealed ${utc(d.now)}.`, 9, GREY)

  heading('Documents')
  for (const doc of d.documents) {
    put(`${doc.name} (${doc.pages.length} ${doc.pages.length === 1 ? 'page' : 'pages'})`, 10.5)
    put(`Sealed copy, SHA-256 ${doc.sealedSha ?? ''}`, 8, GREY)
    put(`As sent, SHA-256 ${doc.sourceSha}`, 8, GREY)
    y -= 4
  }

  heading('People')
  for (const r of d.recipients) {
    const what = r.role === 'signer' ? 'Signed' : r.role === 'approver' ? 'Approved' : 'Receives a copy'
    put(`${r.name} <${r.email}>`, 10.5)
    put(r.role === 'copy' ? what : `${what} ${utc(r.doneAt)}`, 9, GREY)
    if (r.role !== 'copy') {
      if (r.method) put(`Signature ${r.method}`, 9, GREY)
      if (r.verifiedBy) put(`Checked by: ${VERIFIED[r.verifiedBy]}`, 9, GREY)
      if (r.consent) put(`Agreed to: "${r.consent}"`, 9, GREY)
      put(`Network address ${r.ip || 'unknown'}. Browser ${r.userAgent || 'unknown'}`, 8, GREY)
    }
    y -= 5
  }

  heading('What happened')
  for (const e of d.events) put(`${utc(e.at)}  ${eventWords(e.kind)}${e.actor ? `: ${e.actor}` : ''}${e.detail ? ` (${e.detail})` : ''}`, 8.5, GREY)

  heading('About this certificate')
  put(
    `Each document above was sealed by ${d.brandName} with a digital certificate after the last person acted. A PDF reader shows if a sealed file was changed since. ` +
      'The signatures are simple electronic signatures under EU Regulation 910/2014 (eIDAS). They are not qualified electronic signatures.',
    8.5,
    GREY,
  )
  return applySeal(pdf, d.seal, d.now, 'Signing certificate')
}
