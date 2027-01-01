import { Zip, ZipPassThrough } from 'fflate'
import { fileName, type FullContract } from '../core/domain/signing.js'
import type { BlobStorage } from '../ports.js'

/** Call only after checking the owner session or recipient link + access code.
 * The package contains exactly the files all signers can download separately.
 * Never include an original, a private upload, or a partial set of documents. */
export async function signedDownload(full: FullContract, storage: BlobStorage): Promise<Response | null> {
  const { contract, documents } = full
  if (contract.kind !== 'contract' || contract.status !== 'completed' || !contract.certificateKey || !documents.length) return null

  const files: { key: string; name: string }[] = []
  for (const [i, doc] of documents.entries()) {
    if (!doc.sealedKey) return null
    // Numeric prefixes keep identical and sanitised document names distinct.
    files.push({ key: doc.sealedKey, name: fileName(`${i + 1} - ${doc.name} signed`, 'pdf') })
  }
  files.push({ key: contract.certificateKey, name: 'Signing certificate.pdf' })
  const sizes = await Promise.all(files.map(f => storage.size(f.key)))
  if (sizes.some(size => !size)) return null

  // Stream unmodified PDFs with backpressure. Five large contracts and their
  // output archive buffered together could exhaust the Worker's memory.
  let index = 0
  let offset = 0
  let zip: Zip
  let entry: ZipPassThrough
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      zip = new Zip((error, chunk, final) => {
        if (error) return controller.error(error)
        controller.enqueue(chunk)
        if (final) controller.close()
      })
    },
    async pull() {
      const file = files[index]!
      const size = sizes[index]!
      const length = Math.min(1024 * 1024, size - offset)
      const bytes = await storage.getRange(file.key, offset, length)
      if (!bytes || bytes.length !== length) throw new Error('The document is no longer available.')
      if (offset === 0) {
        entry = new ZipPassThrough(file.name)
        zip.add(entry)
      }
      offset += length
      entry.push(bytes, offset === size)
      if (offset === size) {
        offset = 0
        if (++index === files.length) zip.end()
      }
    },
  })
  return new Response(body, { headers: {
    'content-type': 'application/zip',
    'content-disposition': `attachment; filename="${fileName(contract.title + ' signed', 'zip')}"`,
    'content-security-policy': "default-src 'none'; sandbox",
    'x-content-type-options': 'nosniff',
    'cache-control': 'private, no-store',
  } })
}
