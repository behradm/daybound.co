/**
 * Daybound: /dev/inbox — the emails a local dev server would have sent.
 * Only routed when isLocalInbox() holds (adapters/email/local-inbox.ts).
 */

import type { LocalInboxEntry } from '../../adapters/email/local-inbox.js'
import { escapeHtml } from './booking.js'

const URL_PATTERN = /https?:\/\/[^\s<>"']+/g

/** Escape the text, then turn each link into a clickable one. */
function linkify(text: string): string {
  let out = ''
  let last = 0
  for (const match of text.matchAll(URL_PATTERN)) {
    const url = match[0]
    const start = match.index ?? 0
    out += escapeHtml(text.slice(last, start))
    out += `<a href="${escapeHtml(url)}">${escapeHtml(url)}</a>`
    last = start + url.length
  }
  return out + escapeHtml(text.slice(last))
}

/**
 * Each attachment as a download link carrying its own bytes (a data: URL),
 * so nothing is stored or routed for it. Only base64 characters and a fixed
 * MIME type go into the href; the filename is escaped.
 */
function attachmentLinks(e: LocalInboxEntry): string {
  const links = (e.attachments ?? [])
    .filter((a) => /^[A-Za-z0-9+/]*={0,2}$/.test(a.content))
    .map((a) => {
      const mime = a.contentType.startsWith('text/calendar') ? 'text/calendar' : 'application/octet-stream'
      return `<a download="${escapeHtml(a.filename)}" href="data:${mime};base64,${a.content}">${escapeHtml(a.filename)}</a> <span style="color:#666">(${escapeHtml(a.contentType)})</span>`
    })
  return links.length === 0 ? '' : `\n  <p style="margin:.8rem 0 0">Attachments: ${links.join(' · ')}</p>`
}

export function localInboxPage(brandName: string, entries: LocalInboxEntry[]): string {
  const items =
    entries.length === 0
      ? '<p>No emails yet. Sign in at <a href="/login">/login</a> and refresh this page.</p>'
      : entries
          .map(
            (e) => `<article style="border:1px solid #ddd;border-radius:10px;padding:1rem;margin:1rem 0">
  <p style="margin:0;color:#666;font-size:.85rem">${escapeHtml(new Date(e.at).toISOString())} · to ${escapeHtml(e.to)}</p>
  <h2 style="margin:.4rem 0 .8rem;font-size:1.05rem">${escapeHtml(e.subject)}</h2>
  <pre style="white-space:pre-wrap;font:inherit;margin:0">${linkify(e.text)}</pre>${attachmentLinks(e)}
</article>`,
          )
          .join('\n')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Local inbox · ${escapeHtml(brandName)}</title>
</head>
<body style="font-family:system-ui,sans-serif;max-width:720px;margin:2rem auto;padding:0 1rem">
<h1>Local inbox</h1>
<p>Emails are not sent while running locally. Newest first; cleared when the dev server restarts.</p>
${items}
</body>
</html>`
}
