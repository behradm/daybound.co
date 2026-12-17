/**
 * Avatar/team-logo upload rules: the allowed image types, the size
 * cap, and content-addressed key derivation.
 *
 * Pure — no R2, no Workers imports, so it runs in `test/core`. `deriveBlobKey`
 * uses `crypto.subtle`, a global in both Workers and Node 20+ (same reasoning
 * as `adapters/crypto/webcrypto.ts`'s header comment), which is what keeps
 * this file import-free rather than needing an adapter of its own.
 */

/** Images only. Covers every common export path (phone camera, screenshot, design tool) without inviting SVG (script-executable) or GIF (unbounded frame count). */
export const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
export type AllowedImageType = (typeof ALLOWED_IMAGE_TYPES)[number]

/**
 * 5 MB. Generous for a profile photo or a logo exported from a phone camera
 * or a marketing tool, while still bounding two costs: the memory a
 * server-side resize needs (`@cf-wasm/photon` decodes the whole image to raw
 * RGBA pixels — a few MB of encoded JPEG can be tens of MB decoded, and a
 * Worker has a 128 MB cap) and the R2 storage a self-hoster never signed up
 * to run a media library on.
 */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024

const EXTENSION_FOR: Record<AllowedImageType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
}

export function isAllowedImageType(contentType: string): contentType is AllowedImageType {
  return (ALLOWED_IMAGE_TYPES as readonly string[]).includes(contentType)
}

/**
 * SHA-256 of the raw bytes, hex, plus the type's extension.
 *
 * Content-addressed on purpose: re-uploading identical bytes (the same host
 * re-saving their profile photo, or two hosts using the same stock logo)
 * resolves to the same key, so storage never grows on a re-upload and the
 * upload route can skip the resize entirely on a hit — see
 * `dashboard-routes.ts`.
 */
export async function deriveBlobKey(bytes: Uint8Array, contentType: AllowedImageType): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return `${toHex(new Uint8Array(digest))}.${EXTENSION_FOR[contentType]}`
}

/**
 * The derived thumbnail's key for a given original key — one deterministic
 * transform, so the upload route and every renderer agree on it without a
 * second stored column. `User.avatarKey`/`Team.logoKey` hold THIS key (what
 * is actually displayed); the original stays in R2 under its own key,
 * recoverable by reversing this suffix if a future feature needs the
 * full-resolution source, but nothing in this pass links to it directly.
 */
export function thumbKeyFor(originalKey: string): string {
  return `${originalKey.replace(/\.[^./]+$/, '')}-thumb.webp`
}

/**
 * The uncropped sibling of a square thumbnail: same source, original
 * proportions, `FIT_HEIGHT` tall. Derived from the thumb key so a logo's
 * one stored key still finds both renderings.
 */
export function fitKeyFor(thumbKey: string): string {
  return thumbKey.replace(/-thumb\.webp$/, '-fit.webp')
}

/**
 * A booking-page background's full-size rendering: same source as the
 * thumbnail, at most BACKGROUND_MAX_DIMENSION on its long side, re-encoded
 * as JPEG (no metadata survives the decode). JPEG, not WebP like the other
 * renderings, because the WebP encoder here is lossless only: a 1920 px
 * photo came out 1.1–3.3 MB as WebP against 0.2–0.4 MB as JPEG at
 * BACKGROUND_JPEG_QUALITY (measured 16.12.2026). Derived from the thumb
 * key, like `fitKeyFor`, so the one stored key finds every rendering.
 */
export function backgroundKeyFor(thumbKey: string): string {
  return thumbKey.replace(/-thumb\.webp$/, '-bg.jpg')
}
export const BACKGROUND_MAX_DIMENSION = 1920
export const BACKGROUND_JPEG_QUALITY = 82
export const BACKGROUND_CONTENT_TYPE = 'image/jpeg'

/** A stored thumbnail key — the only shape a page may build an image URL from. */
export const THUMB_KEY_PATTERN = /^[a-f0-9]{64}-thumb\.webp$/

/** The original's key candidates for a thumb key — the extension is not stored, so the caller tries each. */
export function originalKeyCandidates(thumbKey: string): string[] {
  const base = thumbKey.replace(/-thumb\.webp$/, '')
  return ['png', 'jpg', 'webp'].map((ext) => `${base}.${ext}`)
}

/** How a logo is shown: a square crop in a round mask, or its own proportions aligned by height. */
export type LogoShape = 'circle' | 'natural'
export function isLogoShape(value: string): value is LogoShape {
  return value === 'circle' || value === 'natural'
}

/** The square pixel size every avatar/logo thumbnail is resized to. */
export const THUMB_DIMENSION = 256
/** Height of the uncropped "fit" thumbnail; width follows the source's proportions, capped at FIT_MAX_WIDTH. */
export const FIT_HEIGHT = 256
export const FIT_MAX_WIDTH = 1024
export const THUMB_CONTENT_TYPE = 'image/webp'

/**
 * Pixel budget for a decode. `@cf-wasm/photon` decodes straight to raw RGBA
 * in wasm linear memory — a highly compressible image (a solid-color PNG,
 * say) can stay tiny on disk while decoding to gigabytes, so `MAX_UPLOAD_BYTES`
 * alone does not bound decode memory. `resizeToSquareThumbnail` holds two
 * same-scale buffers at once for most of its work (the decoded image and its
 * square crop — the resize step's own output is tiny, THUMB_DIMENSION on a
 * side, and all three are freed together only at the very end), so the real
 * peak is roughly `2 * pixels * 4` bytes (RGBA) against a Worker's 128 MB
 * isolate cap. 12,000,000 — a 4000x3000 photo, the single most common phone-
 * camera default resolution — peaks at ~96 MB, leaving ~32 MB of headroom
 * for isolate/wasm overhead either side of the decode.
 */
export const MAX_DECODED_PIXELS = 12_000_000

/**
 * Reads width/height from just the file header — PNG's IHDR chunk, a JPEG's
 * first SOF marker, or a WebP's VP8/VP8L/VP8X chunk — without decoding a
 * single pixel, so a decompression-bomb upload can be rejected before
 * `resizeToSquareThumbnail` ever allocates decode memory for it. Returns
 * `null` for anything that doesn't parse as a well-formed header of the
 * given type; the caller treats that the same as "too large" — a header
 * malformed enough to fail this SHOULD also fail photon's real decode, so
 * this is not narrowing what content is accepted, only when memory for it
 * gets allocated.
 */
export function readImageDimensions(
  bytes: Uint8Array,
  contentType: AllowedImageType,
): { width: number; height: number } | null {
  switch (contentType) {
    case 'image/png':
      return readPngDimensions(bytes)
    case 'image/jpeg':
      return readJpegDimensions(bytes)
    case 'image/webp':
      return readWebpDimensions(bytes)
  }
}

/** 8-byte signature, then the first chunk is always IHDR: 4-byte length, "IHDR", 4-byte width, 4-byte height (big-endian). */
function readPngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (bytes.length < 24) return null
  for (let i = 0; i < PNG_SIGNATURE.length; i++) if (bytes[i] !== PNG_SIGNATURE[i]) return null
  if (bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52) return null // "IHDR"
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { width: view.getUint32(16, false), height: view.getUint32(20, false) }
}

/**
 * Scans marker segments from the SOI (0xFFD8) for the first Start-Of-Frame
 * marker (0xC0-0xCF, excluding the reserved/non-frame 0xC4 DHT, 0xC8 JPG,
 * 0xCC DAC) and reads its 2-byte height then 2-byte width (big-endian,
 * right after the segment's 2-byte length and 1-byte sample precision).
 * Every other segment is skipped by its own declared length, so this never
 * touches entropy-coded scan data. Bounded iteration count: a marker scan
 * over attacker-controlled bytes must terminate even on malformed input.
 */
function readJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  const SOF_MARKERS = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])
  const STANDALONE = new Set([0xd8, 0xd9, 0x01])
  let offset = 2
  for (let iterations = 0; iterations < 1000 && offset + 1 < bytes.length; iterations++) {
    if (bytes[offset] !== 0xff) return null
    const marker = bytes[offset + 1]!
    if (marker === 0xda) return null // Start of scan — no SOF seen before entropy data, malformed for our purposes.
    if (STANDALONE.has(marker) || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2
      continue
    }
    if (offset + 3 >= bytes.length) return null
    const segmentLength = (bytes[offset + 2]! << 8) | bytes[offset + 3]!
    if (SOF_MARKERS.has(marker)) {
      if (offset + 9 >= bytes.length) return null
      const height = (bytes[offset + 5]! << 8) | bytes[offset + 6]!
      const width = (bytes[offset + 7]! << 8) | bytes[offset + 8]!
      return { width, height }
    }
    offset += 2 + segmentLength
  }
  return null
}

/** 12-byte "RIFF"+size+"WEBP" header, then one chunk: VP8X (extended), VP8L (lossless) or VP8 (lossy) — each packs width/height differently. */
function readWebpDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 30) return null
  if (String.fromCharCode(...bytes.slice(0, 4)) !== 'RIFF') return null
  if (String.fromCharCode(...bytes.slice(8, 12)) !== 'WEBP') return null
  const fourCc = String.fromCharCode(...bytes.slice(12, 16))
  const chunk = bytes.slice(20)

  if (fourCc === 'VP8X') {
    // flags(1) + reserved(3), then 24-bit LE (canvas width - 1), 24-bit LE (canvas height - 1).
    const width = (chunk[4]! | (chunk[5]! << 8) | (chunk[6]! << 16)) + 1
    const height = (chunk[7]! | (chunk[8]! << 8) | (chunk[9]! << 16)) + 1
    return { width, height }
  }
  if (fourCc === 'VP8L') {
    // Signature byte (0x2F), then 14 bits (width - 1) + 14 bits (height - 1), packed little-endian.
    if (chunk[0] !== 0x2f) return null
    const b1 = chunk[1]!,
      b2 = chunk[2]!,
      b3 = chunk[3]!,
      b4 = chunk[4]!
    const width = (b1 | ((b2 & 0x3f) << 8)) + 1
    const height = ((b2 >> 6) | (b3 << 2) | ((b4 & 0x0f) << 10)) + 1
    return { width, height }
  }
  if (fourCc === 'VP8 ') {
    // 3-byte frame tag (chunk[0..3)), then the 3-byte start code
    // 0x9d 0x01 0x2a at chunk[3..6), then two 14-bit little-endian
    // dimensions at chunk[6..8) and chunk[8..10).
    if (chunk[3] !== 0x9d || chunk[4] !== 0x01 || chunk[5] !== 0x2a) return null
    const width = (chunk[6]! | (chunk[7]! << 8)) & 0x3fff
    const height = (chunk[8]! | (chunk[9]! << 8)) & 0x3fff
    return { width, height }
  }
  return null
}

function toHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i++) out += bytes[i]!.toString(16).padStart(2, '0')
  return out
}

/**
 * The instance's company logo — one per deployment, set by an admin. It is
 * the OPERATOR's mark: it heads only the operator's own surfaces (the
 * instance home page in index mode, the admin page), never a customer's
 * team, profile or booking page or its social card — Daybound is hosted
 * for many customers (pt6 walkthrough). Stored in `instance_settings` under these keys
 * (an empty key means "removed": the settings table has no delete).
 */
export const COMPANY_LOGO_KEY = 'company_logo_key'
export const COMPANY_LOGO_SHAPE = 'company_logo_shape'

export interface CompanyLogo {
  key: string
  shape: LogoShape
}

export function companyLogoFrom(key: unknown, shape: unknown): CompanyLogo | null {
  if (typeof key !== 'string' || key === '') return null
  return { key, shape: shape === 'natural' ? 'natural' : 'circle' }
}

// ---------------------------------------------------------------------------
// Booking-page background video
// ---------------------------------------------------------------------------

/**
 * A background video is stored exactly as uploaded — nothing here can
 * re-encode video — so what it IS must be decided from its own bytes, never
 * from the type the browser declared (a renamed HTML or SVG file declares
 * whatever its sender likes). Two containers pass:
 *
 *   - MP4 whose every video track is H.264 (`avc1`/`avc3`). The `ftyp` brand
 *     must be an MP4 one — the same box layout also wraps HEIC and AVIF
 *     images and QuickTime files — and the tracks are read from `moov`, so
 *     an HEVC or AV1 file that most browsers cannot play is refused with a
 *     message that says what to export instead.
 *   - WebM: the EBML magic and a `webm` DocType (not `matroska`).
 *
 * The stored type comes from the signature, and so does the key's
 * extension; the media route serves by that extension with `nosniff`, so
 * the bytes can never be interpreted as anything but that video type.
 */
export type VideoContainer = 'mp4' | 'webm'

/** 20 MB: a short, compressed loop. The file is buffered once in the Worker (128 MB cap) to hash and store it. */
export const MAX_VIDEO_BYTES = 20 * 1024 * 1024

export const VIDEO_CONTENT_TYPE: Record<VideoContainer, string> = { mp4: 'video/mp4', webm: 'video/webm' }

/** `{sha256 hex}-v.mp4` or `-v.webm` — the only shape a page may build a video URL from. */
export const VIDEO_KEY_PATTERN = /^[a-f0-9]{64}-v\.(mp4|webm)$/

export function isVideoKey(value: unknown): value is string {
  return typeof value === 'string' && VIDEO_KEY_PATTERN.test(value)
}

/** The container a stored video key names, or null when it is not a video key. */
export function videoContainerOfKey(key: string): VideoContainer | null {
  const m = VIDEO_KEY_PATTERN.exec(key)
  return m ? (m[1] as VideoContainer) : null
}

export async function deriveVideoKey(bytes: Uint8Array, container: VideoContainer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer)
  return `${toHex(new Uint8Array(digest))}-v.${container}`
}

export type VideoSniff =
  | { ok: true; container: VideoContainer }
  | { ok: false; reason: 'not_video' | 'codec' }

/** Brands an MP4 file may declare as its major brand. Deliberately not `qt  ` (QuickTime), `heic`, `avif`, `mif1`. */
const MP4_BRANDS = new Set(['isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'M4V ', 'mmp4', 'MSNV', 'dash'])

const fourCc = (b: Uint8Array, at: number): string =>
  at + 4 <= b.length ? String.fromCharCode(b[at]!, b[at + 1]!, b[at + 2]!, b[at + 3]!) : ''
const u32 = (b: Uint8Array, at: number): number =>
  at + 4 <= b.length ? ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0 : -1

/**
 * The child boxes of an ISO-BMFF container between `start` and `end`.
 * Bounded: a box walk over attacker-controlled bytes must terminate, so a
 * size that does not advance, or runs past its parent, ends the walk.
 */
function boxes(b: Uint8Array, start: number, end: number): Array<{ type: string; start: number; end: number }> {
  const out: Array<{ type: string; start: number; end: number }> = []
  let at = start
  for (let i = 0; i < 4096 && at + 8 <= end; i++) {
    let size = u32(b, at)
    let header = 8
    if (size === 1) {
      // 64-bit size: only its low half can matter under a 20 MB cap.
      if (at + 16 > end || u32(b, at + 8) !== 0) break
      size = u32(b, at + 12)
      header = 16
    } else if (size === 0) {
      size = end - at
    }
    if (size < header || at + size > end) break
    out.push({ type: fourCc(b, at + 4), start: at + header, end: at + size })
    at += size
  }
  return out
}

/** The sample-entry format of each VIDEO track in an MP4's `moov` (e.g. "avc1"); empty when none is found. */
export function mp4VideoCodecs(bytes: Uint8Array): string[] {
  const child = (parent: { start: number; end: number }, type: string) => boxes(bytes, parent.start, parent.end).find((x) => x.type === type)
  const moov = boxes(bytes, 0, bytes.length).find((x) => x.type === 'moov')
  if (!moov) return []
  const codecs: string[] = []
  for (const trak of boxes(bytes, moov.start, moov.end)) {
    if (trak.type !== 'trak') continue
    const mdia = child(trak, 'mdia')
    const hdlr = mdia && child(mdia, 'hdlr')
    // hdlr: version/flags (4), pre_defined (4), then the handler type.
    if (!mdia || !hdlr || fourCc(bytes, hdlr.start + 8) !== 'vide') continue
    const minf = child(mdia, 'minf')
    const stbl = minf && child(minf, 'stbl')
    const stsd = stbl && child(stbl, 'stsd')
    // stsd: version/flags (4), entry_count (4), then entries: size (4), format (4).
    codecs.push(stsd ? fourCc(bytes, stsd.start + 12) : '')
  }
  return codecs
}

/** What the file's own bytes say it is. The declared content type is not an input. */
export function sniffVideo(bytes: Uint8Array): VideoSniff {
  // WebM: EBML magic, then a DocType element (ID 0x4282) saying "webm" in the header.
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    const limit = Math.min(bytes.length - 6, 64)
    for (let i = 4; i < limit; i++) {
      if (bytes[i] === 0x42 && bytes[i + 1] === 0x82 && bytes[i + 2] === 0x84 && fourCc(bytes, i + 3) === 'webm') {
        return { ok: true, container: 'webm' }
      }
    }
    return { ok: false, reason: 'not_video' }
  }
  // MP4: the first box is `ftyp` with an MP4 major brand.
  if (bytes.length >= 12 && fourCc(bytes, 4) === 'ftyp' && MP4_BRANDS.has(fourCc(bytes, 8))) {
    const codecs = mp4VideoCodecs(bytes)
    if (codecs.length === 0) return { ok: false, reason: 'not_video' }
    return codecs.every((c) => c === 'avc1' || c === 'avc3') ? { ok: true, container: 'mp4' } : { ok: false, reason: 'codec' }
  }
  return { ok: false, reason: 'not_video' }
}

export const VIDEO_ERRORS = {
  missing: 'Choose a video to upload',
  tooLarge: 'That video is larger than 20 MB. Shorten it or export it smaller.',
  notVideo: 'MP4 or WebM videos only',
  codec: 'This MP4 is not H.264, which not every browser plays. Export it as MP4 (H.264) or WebM.',
} as const

/**
 * One byte range of a `Range` request against an object of `size` bytes.
 * `none` = no usable Range header (serve the whole object); `invalid` =
 * a range that cannot be satisfied (416). Multi-range requests are served
 * whole, which the spec allows.
 */
export function parseByteRange(
  header: string | null | undefined,
  size: number,
): { kind: 'none' } | { kind: 'invalid' } | { kind: 'range'; start: number; end: number } {
  if (!header) return { kind: 'none' }
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!m || (m[1] === '' && m[2] === '')) return { kind: 'none' }
  if (m[1] === '') {
    const suffix = Number(m[2])
    if (!Number.isSafeInteger(suffix) || suffix === 0 || size === 0) return { kind: 'invalid' }
    return { kind: 'range', start: Math.max(0, size - suffix), end: size - 1 }
  }
  const start = Number(m[1])
  const end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
  if (!Number.isSafeInteger(start) || start >= size || end < start) return { kind: 'invalid' }
  return { kind: 'range', start, end }
}
