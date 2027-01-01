/**
 * The sealed PDFs and the signing certificate as attachments of the "Signed by
 * everyone" email. Each PDF on its own: a zip gets email put in spam.
 *
 * Built when the email is sent, not when it is queued: a queue message holds
 * 128 KB at most. Whatever goes wrong here, the email goes out as queued, with
 * its button and the download starting from the page.
 */

import { fileName, type FullContract } from '../core/domain/signing.js'
import type { EmailDelivery, EmailMessage, EnginePorts } from '../ports.js'

const MB = 1024 * 1024

/**
 * The most attached to one email, all files together, before base64 adds a
 * third. Providers' limits: Resend 40 MB per email after base64, Cloudflare
 * 25 MiB, Brevo 4 MB per attachment. Kept well under, also because many
 * mailboxes refuse big email.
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
    const attachments = full && (await signedFiles(ports, full, ATTACHMENT_LIMITS[ports.config.emailDelivery]))
    if (!attachments) return message
    // The files are in the inbox: the button must not download them a second time.
    const plain = (body: string) => body.replaceAll(`${copy.link}?download=1`, copy.link)
    return { ...message, html: plain(message.html), text: plain(message.text), attachments }
  } catch (err) {
    console.error('[daybound] the signed copy could not be attached', err)
    return message
  }
}

/** Every file, named as its single download is, or nothing: never part of a contract. */
async function signedFiles(ports: EnginePorts, full: FullContract, limit: number): Promise<NonNullable<EmailMessage['attachments']> | null> {
  const { contract, documents } = full
  if (contract.status !== 'completed') return null
  const files = [
    ...documents.map((d) => ({ key: d.sealedKey, name: `${d.name} signed` })),
    { key: contract.certificateKey, name: `${contract.title} certificate` },
  ]
  // The sizes first: too much is not read at all.
  const sizes = await Promise.all(files.map(async (f) => (f.key ? ports.blobStorage.size(f.key) : null)))
  if (sizes.some((s) => s === null) || sizes.reduce<number>((sum, s) => sum + s!, 0) > limit) return null

  const taken = new Set<string>()
  const attachments = []
  let total = 0
  for (const f of files) {
    const file = await ports.blobStorage.get(f.key!)
    if (!file || (total += file.bytes.length) > limit) return null
    // Two documents of the same name stay apart in the inbox.
    let filename = fileName(f.name, 'pdf')
    for (let n = 2; taken.has(filename.toLowerCase()); n++) filename = fileName(f.name, 'pdf').replace(/\.pdf$/, ` (${n}).pdf`)
    taken.add(filename.toLowerCase())
    attachments.push({ filename, content: base64(file.bytes), contentType: 'application/pdf' })
  }
  return attachments
}

/** In pieces: one call with a whole file's bytes as arguments overflows the stack. */
function base64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}
