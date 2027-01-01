import { PDF } from '@libpdf/core'
import { unzipSync } from 'fflate'
import { expect, it, vi } from 'vitest'
import type { ContractDocument, FullContract } from '../../src/core/domain/signing.js'
import { signedDownload } from '../../src/http/contract-download.js'
import { createFakeBlobStorage } from '../../src/testing/fakes.js'

const chunk = 1024 * 1024
const full: FullContract = {
  contract: { title: 'Agreement', kind: 'contract', status: 'completed', certificateKey: 'cert' } as FullContract['contract'],
  documents: ['first', 'second'].map((sealedKey, position): ContractDocument => ({
    id: sealedKey, envelopeId: 'example', name: 'Terms', position, pages: [[595, 842]], size: 1, sourceKey: 'original', sourceSha: '', sealedKey, sealedSha: '',
  })),
  recipients: [],
}

async function fixture() {
  const storage = createFakeBlobStorage()
  const pdf = PDF.create()
  pdf.addPage({ size: 'a4' })
  const first = await pdf.save()
  // Legal whitespace before the end marker leaves the PDF offsets intact.
  const end = Buffer.from(first).lastIndexOf('%%EOF')
  const second = Buffer.concat([first.subarray(0, end), Buffer.alloc(chunk, 32), first.subarray(end)])
  pdf.addPage({ size: 'a4' })
  const cert = await pdf.save()
  for (const [key, bytes] of Object.entries({ first, second, cert })) await storage.put(key, bytes, 'application/pdf')
  return { storage, first, second, cert }
}

it('streams both same-named PDFs byte for byte across the range boundary, then the certificate', async () => {
  const { storage, first, second, cert } = await fixture()
  const read = vi.spyOn(storage, 'getRange')
  const response = await signedDownload(full, storage)
  const entries = unzipSync(new Uint8Array(await response!.arrayBuffer()))
  expect(Object.keys(entries)).toEqual(['1 - Terms signed.pdf', '2 - Terms signed.pdf', 'Signing certificate.pdf'])
  expect(entries['1 - Terms signed.pdf']).toEqual(first)
  expect(second.equals(entries['2 - Terms signed.pdf']!)).toBe(true)
  expect(entries['Signing certificate.pdf']).toEqual(cert)
  expect(read).toHaveBeenCalledWith('second', chunk, second.length - chunk)
})

it.each(['second', 'cert'])('refuses a partial archive before reading any bytes if %s is missing', async key => {
  const { storage } = await fixture()
  await storage.delete(key)
  const read = vi.spyOn(storage, 'getRange')
  expect(await signedDownload(full, storage)).toBeNull()
  expect(read).not.toHaveBeenCalled()
})

it('errors the response if a later range disappears after preflight', async () => {
  const { storage } = await fixture()
  const read = storage.getRange
  storage.getRange = (key, offset, length) => offset ? Promise.resolve(null) : read(key, offset, length)
  const response = await signedDownload(full, storage)
  await expect(response!.arrayBuffer()).rejects.toThrow('no longer available')
})
