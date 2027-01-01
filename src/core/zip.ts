/**
 * A small zip writer: files are stored as they are, not compressed (PDFs
 * already are). It holds one file in memory at a time, so a contract's whole
 * download never has to fit in the Worker at once. No ZIP64: under 4 GB.
 */

export interface ZipEntry {
  name: string
  read(): Promise<Uint8Array>
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** Names that unpack safely: no folders, nothing hidden or unprintable, and no two alike. */
export function zipNames(names: string[]): string[] {
  const taken = new Set<string>()
  return names.map((name) => {
    const safe = name.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '_').replace(/^[ .]+/, '').trim() || 'file'
    const dot = safe.lastIndexOf('.')
    const [base, ext] = dot > 0 ? [safe.slice(0, dot), safe.slice(dot)] : [safe, '']
    let out = safe
    // Without regard to case: Mac and Windows would overwrite one with the other.
    for (let n = 2; taken.has(out.toLowerCase()); n++) out = `${base} (${n})${ext}`
    taken.add(out.toLowerCase())
    return out
  })
}

/** Bytes of a record: each field is [size in bytes, value], little-endian, then the name. */
function record(fields: Array<[2 | 4, number]>, name: Uint8Array = new Uint8Array()): Uint8Array {
  const out = new Uint8Array(fields.reduce((n, [size]) => n + size, 0) + name.length)
  const view = new DataView(out.buffer)
  let at = 0
  for (const [size, value] of fields) {
    if (size === 2) view.setUint16(at, value, true)
    else view.setUint32(at, value, true)
    at += size
  }
  out.set(name, at)
  return out
}

/** The zip as a stream. `at` is the time written on every file (UTC). A file that cannot be read fails the stream. */
export function zipStream(entries: ZipEntry[], at: number): ReadableStream<Uint8Array> {
  const names = zipNames(entries.map((e) => e.name)).map((n) => new TextEncoder().encode(n))
  const d = new Date(at)
  const time = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1)
  const date = (Math.max(d.getUTCFullYear() - 1980, 0) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate()
  const directory: Uint8Array[] = []
  let offset = 0
  let next = 0

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (next < entries.length) {
        const name = names[next]!
        const bytes = await entries[next]!.read()
        next++
        // Version 2.0, names in UTF-8 (flag 0x800), stored; then time, checksum and both sizes.
        const common: Array<[2 | 4, number]> = [[2, 20], [2, 0x800], [2, 0], [2, time], [2, date], [4, crc32(bytes)], [4, bytes.length], [4, bytes.length], [2, name.length], [2, 0]]
        const head = record([[4, 0x04034b50], ...common], name)
        directory.push(record([[4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]], name))
        offset += head.length + bytes.length
        controller.enqueue(head)
        controller.enqueue(bytes)
        return
      }
      for (const entry of directory) controller.enqueue(entry)
      const size = directory.reduce((n, e) => n + e.length, 0)
      controller.enqueue(record([[4, 0x06054b50], [2, 0], [2, 0], [2, directory.length], [2, directory.length], [4, size], [4, offset], [2, 0]]))
      controller.close()
    },
  })
}
