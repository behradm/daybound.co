/**
 * The signed copy as an attachment of the "Signed by everyone" email.
 *
 * Built when the email is sent, not when it is queued: a queue message holds
 * 128 KB at most. Whatever goes wrong here, the email goes out as queued, with
 * its button and the download starting from the page.
 */

import { fileName, type FullContract } from '../core/domain/signing.js'
import { signedDownload } from '../http/contract-download.js'
import type { EmailDelivery, EmailMessage, EnginePorts } from '../ports.js'

const MB = 1024 * 1024

/**
 * The largest zip attached, before base64 adds a third. Providers' limits for a
 * whole email: Resend 40 MB after base64, Cloudflare 25 MiB. Brevo: 4 MB per
 * attachment. Kept well under, also because many mailboxes refuse big email.
 */
export const ATTACHMENT_LIMITS: Record<EmailDelivery, number> = { resend: 10 * MB, cloudflare: 10 * MB, console: 10 * MB, brevo: 3 * MB }

/** From this try on, the queue sends without it: an attachment must not cost anyone the email. */
const LAST_TRY_WITH_IT = 2

export async function withSignedCopy(
  ports: EnginePorts,
  message: EmailMessage,
  copy: { envelopeId: string; link: string },
  attempt: number,
): Promise<EmailMessage> {
  if (attempt > LAST_TRY_WITH_IT) return message
  try {
    const full = await ports.repositories({ consistency: 'bookmark' }).signing.full(copy.envelopeId)
    const limit = ATTACHMENT_LIMITS[ports.config.emailDelivery]
    if (!full || !(await fits(ports, full, limit))) return message
    const zip = await signedDownload(full, ports.blobStorage)
    if (!zip) return message
    const bytes = new Uint8Array(await zip.arrayBuffer())
    if (bytes.length > limit) return message
    // The file is in the inbox: the button must not download it a second time.
    const plain = (body: string) => body.replaceAll(`${copy.link}?download=1`, copy.link)
    return {
      ...message,
      html: plain(message.html),
      text: plain(message.text),
      attachments: [{ filename: fileName(`${full.contract.title} signed`, 'zip'), content: base64(bytes), contentType: 'application/zip' }],
    }
  } catch (err) {
    console.error('[daybound] the signed copy could not be attached', err)
    return message
  }
}

/** Looked at before reading anything: the files' sizes already say whether they can fit. */
async function fits(ports: EnginePorts, full: FullContract, limit: number): Promise<boolean> {
  const keys = [...full.documents.map((d) => d.sealedKey), full.contract.certificateKey]
  const sizes = await Promise.all(keys.map(async (key) => (key ? ports.blobStorage.size(key) : null)))
  return sizes.every((s) => s !== null) && sizes.reduce<number>((a, s) => a + s!, 0) <= limit
}

/** In pieces: one call with a whole file's bytes as arguments overflows the stack. */
function base64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}
