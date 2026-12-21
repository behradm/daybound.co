import { describe, expect, it } from 'vitest'
import { LAST_PAGE, pageNumber, pageWindow } from '../../src/core/domain/paging.js'

describe('paging the bookings list', () => {
  it('takes a whole page number from 1, and the first page for anything else', () => {
    expect(pageNumber('3')).toBe(3)
    for (const raw of [undefined, '', '0', '-2', '1.5', 'two', 'Infinity']) expect(pageNumber(raw)).toBe(1)
  })

  it('caps the page, so an offset stays a short scan', () => {
    expect(pageNumber('99999999')).toBe(LAST_PAGE)
  })

  it('reads one row past the page, to know whether there is another', () => {
    expect(pageWindow(1, 8)).toEqual({ offset: 0, limit: 9 })
    expect(pageWindow(3, 8)).toEqual({ offset: 16, limit: 9 })
  })
})
