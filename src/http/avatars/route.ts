/**
 * `GET /avatars/:key` — host avatars, logos, booking-page backgrounds and
 * background videos (`{sha256}-v.mp4|webm`, see below), streamed from
 * R2 through the Worker's own origin rather than a public R2 URL, so cache
 * behaviour and invalidation stay under this app's control (same reasoning as
 * the OG card route, `src/http/og/route.ts`).
 *
 * Keys are content-addressed (`core/domain/media.ts`), which is what makes
 * the aggressive `immutable` cache-control below safe: the bytes behind a
 * given key never change, only which key a user/team row points at.
 */

import { Hono } from 'hono'
import type { EnginePorts } from '../../ports.js'
import { VIDEO_CONTENT_TYPE, parseByteRange, videoContainerOfKey, type VideoContainer } from '../../core/domain/media.js'

type Env = Record<string, unknown>

/**
 * `{sha256 hex}-thumb.webp` — the derived thumbnail only, never the
 * original an upload also stores under `{sha256 hex}.{png|jpg|webp}` (see
 * `deriveBlobKey`/`thumbKeyFor`). The original is never served: it can carry
 * EXIF (GPS, device serial, capture time) a host never agreed to publish —
 * only the re-encoded, metadata-free thumbnail is meant to be public. This
 * pattern also keeps the route from being usable as a generic "fetch any
 * key" probe against the bucket. `-fit.webp` and a booking background's
 * `-bg.jpg` (`backgroundKeyFor`) are re-encoded from decoded pixels the
 * same way, so they carry no metadata either; the `-bg` suffix is what
 * keeps an original `{hash}.jpg` unservable.
 */
const KEY_PATTERN = /^[a-f0-9]{64}-(?:(?:thumb|fit)\.webp|bg\.jpg)$/

// A year, immutable: the key IS the hash of the bytes, so nothing this route
// serves can ever change under a fixed key (contrast the OG card route's
// 1-hour TTL, which caches a RENDER that can go stale as the underlying data
// changes).
const CACHE_CONTROL = 'public, max-age=31536000, immutable'

/**
 * Headers every video response carries. The type comes from the key's
 * extension, which was set from the file's signature bytes at upload
 * (core/domain/media.ts `sniffVideo`) — never from what the uploader
 * declared — and `nosniff` stops a browser second-guessing it. The CSP is
 * for someone opening the URL directly: even then the bytes are a sandboxed
 * media document that can load and run nothing.
 */
function videoHeaders(container: VideoContainer): Record<string, string> {
  return {
    'content-type': VIDEO_CONTENT_TYPE[container],
    'cache-control': CACHE_CONTROL,
    'accept-ranges': 'bytes',
    'x-content-type-options': 'nosniff',
    'content-disposition': 'inline',
    'content-security-policy': "default-src 'none'; sandbox",
  }
}

export function buildAvatarRoutes(ports: EnginePorts): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>()

  app.get('/avatars/:key', async (c) => {
    const key = c.req.param('key')

    // A booking page's background video. Served by byte range: browsers ask
    // for a video in pieces (Safari refuses to play one from a server that
    // cannot), and a range read never loads the whole file into the Worker.
    const container = videoContainerOfKey(key)
    if (container) {
      const size = await ports.blobStorage.size(key)
      if (size === null) return c.notFound()
      const headers = videoHeaders(container)
      const range = parseByteRange(c.req.header('range'), size)
      if (range.kind === 'invalid') {
        return c.body(null, 416, { ...headers, 'content-range': `bytes */${size}` })
      }
      const start = range.kind === 'range' ? range.start : 0
      const end = range.kind === 'range' ? range.end : size - 1
      const bytes = size === 0 ? new Uint8Array(0) : await ports.blobStorage.getRange(key, start, end - start + 1)
      if (!bytes) return c.notFound()
      if (range.kind === 'range') {
        return c.body(bytes as unknown as ArrayBuffer, 206, {
          ...headers,
          'content-range': `bytes ${start}-${end}/${size}`,
          'content-length': String(bytes.length),
        })
      }
      return c.body(bytes as unknown as ArrayBuffer, 200, { ...headers, 'content-length': String(bytes.length) })
    }

    if (!KEY_PATTERN.test(key)) return c.notFound()

    const object = await ports.blobStorage.get(key)
    if (!object) return c.notFound()

    return c.body(object.bytes as unknown as ArrayBuffer, 200, {
      'content-type': object.contentType,
      'cache-control': CACHE_CONTROL,
    })
  })

  return app
}
