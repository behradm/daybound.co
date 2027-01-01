import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32 as nodeCrc32 } from 'node:zlib'
import { describe, expect, it } from 'vitest'

import { crc32, zipNames, zipStream } from '../../src/core/zip.js'
import { unzip } from './signing-kit.js'

const text = (s: string) => new TextEncoder().encode(s)
const collect = async (stream: ReadableStream<Uint8Array>) => new Uint8Array(await new Response(stream).arrayBuffer())
const entry = (name: string, bytes: Uint8Array) => ({ name, read: async () => bytes })

describe('the zip writer', () => {
  it('computes CRC-32 as zlib does', () => {
    expect(crc32(text('123456789'))).toBe(0xcbf43926)
    const big = Uint8Array.from({ length: 100_000 }, (_, i) => (i * 7) & 0xff)
    expect(crc32(big)).toBe(nodeCrc32(big))
    expect(crc32(new Uint8Array())).toBe(0)
  })

  it('makes a file the unzip program reads, with every byte as it was', async () => {
    const files = [
      entry('My NDA signed.pdf', Uint8Array.from({ length: 70_000 }, (_, i) => (i * 13) & 0xff)),
      entry('My NDA signed.pdf', text('the second one')),
      entry('empty.pdf', new Uint8Array()),
    ]
    const dir = mkdtempSync(join(tmpdir(), 'zip-'))
    try {
      const path = join(dir, 'a.zip')
      writeFileSync(path, await collect(zipStream(files, Date.UTC(2027, 0, 1, 10, 30))))
      // -t reads every file and compares its checksum.
      expect(execFileSync('unzip', ['-t', path]).toString()).toContain('No errors detected')
      execFileSync('unzip', ['-q', path, '-d', join(dir, 'out')])
      expect(new Uint8Array(readFileSync(join(dir, 'out', 'My NDA signed.pdf')))).toEqual(await files[0]!.read())
      expect(readFileSync(join(dir, 'out', 'My NDA signed (2).pdf'), 'utf8')).toBe('the second one')
      expect(readFileSync(join(dir, 'out', 'empty.pdf'))).toHaveLength(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('keeps names inside the folder they are unpacked to, and apart from each other', () => {
    expect(zipNames(['../../etc/passwd', 'a\\b.pdf', 'x\u0000y.pdf', '.hidden', '', ' . '])).toEqual(['_.._etc_passwd', 'a_b.pdf', 'x_y.pdf', 'hidden', 'file', 'file (2)'])
    expect(zipNames(['a.pdf', 'A.pdf', 'a (2).pdf', 'a.pdf'])).toEqual(['a.pdf', 'A (2).pdf', 'a (2) (2).pdf', 'a (3).pdf'])
  })

  it('reads one file at a time, and fails when one cannot be read', async () => {
    const read: string[] = []
    const lazy = (name: string) => ({ name, read: async () => (read.push(name), text(name)) })
    const reader = zipStream([lazy('1'), lazy('2'), lazy('3')], 0).getReader()
    await reader.read()
    expect(read.length).toBeLessThan(3)
    while (!(await reader.read()).done);
    expect(read).toEqual(['1', '2', '3'])

    await expect(collect(zipStream([{ name: 'gone', read: async () => { throw new Error('gone') } }], 0))).rejects.toThrow('gone')
    expect(unzip(await collect(zipStream([entry('ü.pdf', text('u'))], 0)))).toEqual([{ name: 'ü.pdf', bytes: text('u') }])
  })
})
