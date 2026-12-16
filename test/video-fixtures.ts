/**
 * The smallest files that have a real video container's structure, built
 * by hand: enough for the signature check to read, no picture in them.
 */

const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0))

function box(type: string, ...payload: Array<number[] | Uint8Array>): number[] {
  const body = payload.flatMap((p) => [...p])
  const size = 8 + body.length
  return [(size >>> 24) & 255, (size >>> 16) & 255, (size >>> 8) & 255, size & 255, ...ascii(type), ...body]
}

/**
 * An MP4: `ftyp`, then `moov` with one track whose handler is `handler`
 * ("vide" for video) and whose sample entry is `codec` ("avc1" = H.264).
 * `pad` appends an `mdat` box of that many bytes, to make a file of a size.
 */
export function mp4(codec = 'avc1', brand = 'isom', handler = 'vide', pad = 0): Uint8Array {
  const ftyp = box('ftyp', ascii(brand), [0, 0, 2, 0], ascii('isom'))
  const hdlr = box('hdlr', [0, 0, 0, 0], [0, 0, 0, 0], ascii(handler), new Array(13).fill(0))
  const entry = box(codec, new Array(8).fill(0))
  const stsd = box('stsd', [0, 0, 0, 0], [0, 0, 0, 1], entry)
  const moov = box('moov', box('trak', box('mdia', hdlr, box('minf', box('stbl', stsd)))))
  const head = [...ftyp, ...moov]
  if (pad <= 0) return new Uint8Array(head)
  const out = new Uint8Array(head.length + 8 + pad)
  out.set(head, 0)
  const size = 8 + pad
  out.set([(size >>> 24) & 255, (size >>> 16) & 255, (size >>> 8) & 255, size & 255, ...ascii('mdat')], head.length)
  return out
}

/** A WebM header: EBML magic, then a DocType element naming `docType`. */
export function webm(docType = 'webm'): Uint8Array {
  const doc = ascii(docType)
  return new Uint8Array([
    0x1a, 0x45, 0xdf, 0xa3, 0x9f,
    0x42, 0x86, 0x81, 0x01,
    0x42, 0xf7, 0x81, 0x01,
    0x42, 0x82, 0x80 | doc.length, ...doc,
    0x42, 0x87, 0x81, 0x04,
    0x18, 0x53, 0x80, 0x67, 0x01, 0, 0, 0, 0, 0, 0, 0,
  ])
}
