/**
 * Paging for the overview's bookings list: the page asked for, and the rows
 * it covers. Pages are capped so a hand-typed number cannot turn into a long
 * scan of a busy host's history.
 */

export const BOOKINGS_PER_PAGE = 5
export const LAST_PAGE = 500

/** A whole page number from 1 to `LAST_PAGE`; anything else is the first page. */
export function pageNumber(raw: string | undefined): number {
  const n = Number(raw)
  return Number.isInteger(n) && n >= 1 ? Math.min(n, LAST_PAGE) : 1
}

/** The rows of `page`, plus one more so the list knows whether a next page exists. */
export function pageWindow(page: number, size: number): { offset: number; limit: number } {
  return { offset: (page - 1) * size, limit: size + 1 }
}
