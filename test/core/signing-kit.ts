/** Shared by the contract tests: a throwaway seal certificate and small files. */
import { deflateSync } from 'node:zlib'

/** Made for these tests with scripts/make-seal-cert.sh; it seals nothing real. */
export const TEST_SEAL = {
  p12: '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',
  password: 'd7a1b4563f14121574192b73f00abcb2efa6d96b02b7440e',
}

/** A PNG with a dark diagonal on a transparent ground. */
export function png(w = 240, h = 80): Uint8Array {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const chunk = (type: string, data: Uint8Array) => {
    const body = new Uint8Array([...new TextEncoder().encode(type), ...data])
    let crc = 0xffffffff
    for (const b of body) crc = crcTable[(crc ^ b) & 0xff]! ^ (crc >>> 8)
    const out = new Uint8Array(body.length + 8)
    const v = new DataView(out.buffer)
    v.setUint32(0, data.length)
    out.set(body, 4)
    v.setUint32(body.length + 4, (crc ^ 0xffffffff) >>> 0)
    return out
  }
  const head = new Uint8Array(13)
  const hv = new DataView(head.buffer)
  hv.setUint32(0, w)
  hv.setUint32(4, h)
  head.set([8, 6, 0, 0, 0], 8)
  const raw = new Uint8Array(h * (1 + w * 4))
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (Math.abs(x / w - y / h) < 0.05) raw.set([20, 30, 120, 255], y * (1 + w * 4) + 1 + x * 4)
    }
  }
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', new Uint8Array(deflateSync(raw))), chunk('IEND', new Uint8Array())]
  return new Uint8Array(parts.flatMap((p) => [...p]))
}

/** What a zip holds, read through its table of contents as an unzip program does. */
export function unzip(zip: Uint8Array): Array<{ name: string; bytes: Uint8Array }> {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  const end = zip.length - 22
  if (v.getUint32(end, true) !== 0x06054b50) throw new Error('not a zip')
  let at = v.getUint32(end + 16, true)
  return Array.from({ length: v.getUint16(end + 10, true) }, () => {
    const size = v.getUint32(at + 20, true)
    const length = v.getUint16(at + 28, true)
    const local = v.getUint32(at + 42, true)
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + length))
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true)
    at += 46 + length
    return { name, bytes: zip.slice(start, start + size) }
  })
}
