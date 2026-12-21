/**
 * Fetching a company's website for its brand (onboarding). The reading is
 * core/domain/brand-import.ts; this is only the network, kept narrow because
 * it requests URLs a host typed from our servers:
 *
 *   - every URL, including each redirect hop, passes `siteUrl` (public
 *     names on the standard ports only) before it is requested; a public
 *     name that resolves to a private or loopback address (127.0.0.1.nip.io)
 *     is not caught here, as Workers' outbound fetch cannot reach those ranges;
 *   - one deadline covers the whole import, and every body is read through
 *     a byte counter — HTML and CSS are cut off at their cap, an image over
 *     the upload limit is refused;
 *   - nothing fetched is shown as-is: the brand is ids and a "#rrggbb", and
 *     the logo goes through the same image pipeline as an upload.
 */

import { bareHost, brandSources, readBrand, siteHeadline, siteName, siteUrl, type Brand } from '../core/domain/brand-import.js'
import { MAX_UPLOAD_BYTES, isAllowedImageType } from '../core/domain/media.js'

const DEADLINE_MS = 8000
const MAX_REDIRECTS = 4
const PAGE_MAX_BYTES = 1_500_000
const CSS_MAX_BYTES = 800_000
const USER_AGENT = 'Mozilla/5.0 (compatible; BookingPageBrandPreview/1.0)'

export interface FetchedBrand extends Brand {
  /** The host name the page was read from, after redirects — to say where the brand came from. */
  site: string
  /** The company's name (`siteName`). */
  name: string
  /** What its home page leads with, for the preview of the booking button on its site. */
  headline: string | null
  /** The stored logo's thumbnail key, when one of the site's logos could be used. */
  logoKey: string | null
}

async function request(start: URL, accept: string, signal: AbortSignal): Promise<{ url: URL; res: Response } | null> {
  let url = start
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(url.href, { redirect: 'manual', signal, headers: { accept, 'user-agent': USER_AGENT } })
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel()
      const next = siteUrl(res.headers.get('location') ?? '', url.href)
      if (!next) return null
      url = next
      continue
    }
    if (!res.ok) {
      await res.body?.cancel()
      return null
    }
    return { url, res }
  }
  return null
}

/** The body up to `max` bytes; `truncate` keeps what fits, otherwise an over-long body is null. */
async function body(res: Response, max: number, truncate: boolean): Promise<Uint8Array | null> {
  const declared = Number(res.headers.get('content-length') ?? '')
  if (!truncate && Number.isFinite(declared) && declared > max) {
    await res.body?.cancel()
    return null
  }
  if (!res.body) return new Uint8Array()
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (size + value.byteLength > max) {
      await reader.cancel()
      if (!truncate) return null
      chunks.push(value.subarray(0, max - size))
      size = max
      break
    }
    chunks.push(value)
    size += value.byteLength
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.byteLength
  }
  return out
}

async function text(url: URL, accept: string, max: number, signal: AbortSignal, types: RegExp): Promise<{ url: URL; text: string } | null> {
  const got = await request(url, accept, signal)
  if (!got) return null
  const type = (got.res.headers.get('content-type') ?? '').toLowerCase()
  if (type !== '' && !types.test(type)) {
    await got.res.body?.cancel()
    return null
  }
  const bytes = await body(got.res, max, true)
  return bytes ? { url: got.url, text: new TextDecoder().decode(bytes) } : null
}

/**
 * The brand of the site at `raw`, or null when the page cannot be read.
 * `storeLogo` keeps an image through the upload pipeline and returns its
 * thumbnail key, or null to try the site's next logo candidate.
 */
export async function fetchBrand(
  raw: string,
  storeLogo: (file: File) => Promise<string | null>,
): Promise<FetchedBrand | null> {
  const start = siteUrl(raw)
  if (!start) return null
  const signal = AbortSignal.timeout(DEADLINE_MS)
  try {
    const page = await text(start, 'text/html,application/xhtml+xml', PAGE_MAX_BYTES, signal, /html/)
    if (!page) return null
    const sources = brandSources(page.text, page.url.href)
    const sheets = await Promise.all(
      sources.stylesheets.map((href) =>
        text(new URL(href), 'text/css,*/*;q=0.1', CSS_MAX_BYTES, signal, /css|text\/plain/).then(
          (got) => got?.text ?? '',
          () => '',
        ),
      ),
    )
    const brand = readBrand(page.text, sheets)

    // A logo that fails, or the deadline arriving here, costs only the logo.
    let logoKey: string | null = null
    try {
      for (const href of sources.logos) {
        const got = await request(new URL(href), 'image/webp,image/png,image/jpeg', signal).catch(() => null)
        if (!got) continue
        const type = (got.res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
        if (!isAllowedImageType(type)) {
          await got.res.body?.cancel()
          continue
        }
        const bytes = await body(got.res, MAX_UPLOAD_BYTES, false)
        if (!bytes || bytes.byteLength === 0) continue
        logoKey = await storeLogo(new File([bytes], 'logo', { type }))
        if (logoKey) break
      }
    } catch {
      logoKey = null
    }
    const name = siteName(page.text, page.url.href)
    return { ...brand, site: bareHost(page.url.href), name, headline: siteHeadline(page.text, name), logoKey }
  } catch {
    // The deadline, a refused connection, a TLS failure: all mean "could not read the site".
    return null
  }
}
