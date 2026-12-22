import { writeFileSync } from 'node:fs'
import { PDF, rgb } from '@libpdf/core'
import { describe, expect, it } from 'vitest'
import { certificatePdf, inspectPdf, sealDocument } from '../../src/core/signing/pdf.js'
import type { Contract, ContractField, Recipient } from '../../src/core/domain/signing.js'
import { TEST_SEAL, png } from './signing-kit.js'

const NOW = Date.UTC(2026, 11, 22, 10)
const keep = (name: string, bytes: Uint8Array) => {
  if (process.env['SIGN_OUT']) writeFileSync(`${process.env['SIGN_OUT']}/${name}.pdf`, bytes)
}

const me = { id: 'r'.repeat(24), name: 'Zoë Żółć-Şahin Ελένη Иванова', email: 'zoe@example.test', role: 'signer', values: {} } as unknown as Recipient
const field = (id: string, kind: ContractField['kind'], page: number, x: number, y: number, w: number, h: number): ContractField =>
  ({ id, kind, page, x, y, w, h, documentId: 'doc', recipientId: me.id, required: true, label: '', group: '', options: [] })

async function rotated(): Promise<Uint8Array> {
  const pdf = PDF.create()
  for (const angle of [0, 90, 180, 270] as const) {
    const p = pdf.addPage({ size: 'a4' })
    p.drawText(`Page turned ${angle}`, { x: 60, y: 400, size: 20, color: rgb(0.6, 0, 0) })
    p.setRotation(angle)
  }
  return pdf.save()
}

describe('sealing a PDF', () => {
  it('puts every field where it was placed, on pages turned any way', async () => {
    const seen = await inspectPdf(await rotated())
    if (!seen.ok) throw new Error(seen.message)
    expect(seen.pages.map(([w, h]) => w > h)).toEqual([false, true, false, true])

    const fields = [0, 1, 2, 3].flatMap((p) => [
      field(`sig${p}`, 'signature', p, 0.1, 0.1, 0.3, 0.08),
      field(`name${p}`, 'name', p, 0.5, 0.1, 0.4, 0.03),
      field(`text${p}`, 'text', p, 0.1, 0.8, 0.3, 0.08),
      field(`box${p}`, 'checkbox', p, 0.8, 0.8, 0.03, 0.03),
    ])
    const values = Object.fromEntries(
      [0, 1, 2, 3].flatMap((p) => [[`name${p}`, me.name], [`text${p}`, 'A longer answer that needs more than one line to fit in its box on the page'], [`box${p}`, 'on']]),
    )
    const out = await sealDocument(seen.bytes, 'doc', fields, [{ recipient: { ...me, values }, signature: png(), initials: null }], TEST_SEAL, NOW)
    keep('rotated', out)
    const again = await PDF.load(out)
    expect(again.getPageCount()).toBe(4)
    for (const page of again.getPages()) {
      // Letters only: on a turned page the extractor reads them in another order.
      const text = page.extractText().text
      for (const ch of 'ŻółćŞЕλένηИванова'.replace('Е', 'Ε')) expect(text).toContain(ch)
    }
    expect(new TextDecoder('latin1').decode(out)).toContain('ETSI.CAdES.detached')
  })

  it('refuses files that cannot be signed, in words', async () => {
    expect(await inspectPdf(new TextEncoder().encode('hello'))).toMatchObject({ ok: false, message: 'That file is not a PDF.' })
    const locked = PDF.create()
    locked.addPage({ size: 'a4' })
    locked.setProtection({ userPassword: 'x', ownerPassword: 'y' })
    const res = await inspectPdf(await locked.save())
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.message).toContain('protected')
    const sealed = PDF.create()
    sealed.addPage({ size: 'a4' })
    const done = await sealDocument(await sealed.save(), 'doc', [], [], TEST_SEAL, NOW)
    const twice = await inspectPdf(done)
    expect(twice).toMatchObject({ ok: false })
    if (!twice.ok) expect(twice.message).toContain('digital signature')
    expect((await inspectPdf(new TextEncoder().encode('%PDF-1.7\nnothing here'))).ok).toBe(false)
  })

  it('keeps a page whose content leaves the drawing state changed', async () => {
    // As several PDF printers write it: a scale that is never undone.
    const content = '0.5 0 0 -0.5 0 842 cm 0 0 1 rg'
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /CropBox [50 50 545 792] /Contents 4 0 R /Resources << >> >>',
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ]
    let body = '%PDF-1.4\n'
    const at: number[] = []
    objects.forEach((o, i) => {
      at.push(body.length)
      body += `${i + 1} 0 obj\n${o}\nendobj\n`
    })
    const xref = body.length
    body += `xref\n0 5\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
    const seen = await inspectPdf(new TextEncoder().encode(body))
    if (!seen.ok) throw new Error(seen.message)
    expect(seen.pages).toEqual([[495, 742]])
    const out = await sealDocument(seen.bytes, 'doc', [field('name', 'name', 0, 0, 0, 0.6, 0.05)], [{ recipient: { ...me, values: { name: me.name } }, signature: null, initials: null }], TEST_SEAL, NOW)
    keep('unbalanced', out)
    const line = (await PDF.load(out)).getPage(0)!.findText('Żółć')[0]!
    expect(line.bbox.y).toBeGreaterThan(740)
  })

  it('writes a certificate that names everyone', async () => {
    const out = await certificatePdf({
      brandName: 'Daybound',
      contract: { id: 'c1', title: 'Mutual NDA', sentAt: NOW } as Contract,
      documents: [{ id: 'doc', name: 'NDA', pages: [[595, 842]], sealedSha: 'a'.repeat(64), sourceSha: 'b'.repeat(64) } as never],
      recipients: [{ ...me, doneAt: NOW, method: 'drawn', verifiedBy: 'email', consent: 'I agree.', ip: '203.0.113.9', userAgent: 'Browser' }],
      events: Array.from({ length: 80 }, (_, i) => ({ at: NOW + i, kind: 'viewed' as const, actor: me.email, detail: i ? '' : 'شناسنامه.pdf', ip: '' })),
      sender: 'Host <host@example.test>',
      seal: TEST_SEAL,
      now: NOW,
    })
    keep('certificate', out)
    const pdf = await PDF.load(out)
    expect(pdf.getPageCount()).toBeGreaterThan(1)
    const text = pdf.extractText().map((p) => p.text).join(' ').replace(/\s+/g, ' ')
    expect(text).toContain('zoe@example.test')
    expect(text).toContain('a'.repeat(64))
    expect(text).toContain('Signed 2026-12-22 10:00:00 UTC')
  })
})
