/**
 * The page a contract's signers see (`/s/:token`), and the public check
 * (`/s/check`).
 *
 * No account and no session: the address itself is the proof, as in every
 * emailed link. Where the sender asked for more, a code comes first and is
 * remembered in a cookie signed for this one link. Whatever the browser
 * sends, only this person's own fields are read, and whether it is their turn
 * is decided by the database.
 */

import { Hono, type Context } from 'hono'
import { setCookie, getCookie } from 'hono/cookie'
import type { EnginePorts } from '../ports.js'
import { readCapped } from './look-routes.js'
import { rateLimitIp } from './abuse-limits.js'
import {
  CODE_ATTEMPTS, CODE_TTL_MS, MAX_SIGNATURE_BYTES, MAX_SIGNER_FILE_BYTES, accessCodeHash, blobKey, cleanLine, consentText, currentTurn, deletionDate, fileName, newId,
  oneTimeCodeHash, passToken, passValid, pngSize, readSubmission, signerFileType, tokenRecipientId, tokenValid,
  type FullContract, type Recipient, type SignatureMethod,
} from '../core/domain/signing.js'
import { newPollCode } from '../core/domain/polls.js'
import { zipStream } from '../core/zip.js'
import { isValidTimeZone } from '../core/time/zone.js'
import { hostNoteEmail, signCodeEmail } from '../core/signing-emails.js'
import { advance, contractUrl, declineContract, dropFiles, storeFile } from '../adapters/signing.js'
import { checkPage, signCodePage, signDonePage, signMessagePage, signPage, type SignPageData } from './pages/signing.js'

type Env = Record<string, unknown>
type C = Context<{ Bindings: Env }>

const DAY = 86_400_000
const PASS_MS = 12 * 3_600_000
const SUBMIT_BYTES = 2 * MAX_SIGNATURE_BYTES + 400_000

export function buildSigningRoutes(ports: EnginePorts): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>()
  const brandName = ports.config.brandName
  const secure = ports.config.baseUrl.startsWith('https://')
  const ipOf = (c: C) => (c.req.header('cf-connecting-ip') ?? '').slice(0, 60)

  // The address is a key to the contract: never cached, never passed on.
  app.use('/s/*', async (c, next) => {
    await next()
    c.res.headers.set('cache-control', 'private, no-store')
    c.res.headers.set('referrer-policy', 'no-referrer')
    c.res.headers.set('x-robots-tag', 'noindex')
  })

  const message = (c: C, title: string, text: string, status: 200 | 400 | 404 | 409 | 413 | 429 = 200) => c.html(signMessagePage({ brandName, title, text }), status)
  const lost = (c: C) => message(c, 'This link does not work', 'It may have been replaced by a newer one. Look for the latest email, or ask the sender.', 404)

  interface Visit {
    full: FullContract
    me: Recipient
    token: string
    data: SignPageData
  }

  async function visit(c: C): Promise<Visit | null> {
    const token = c.req.param('token') ?? ''
    const id = tokenRecipientId(token)
    if (!id) return null
    const repos = ports.repositories({ consistency: 'bookmark' })
    const full = await repos.signing.byRecipient(id)
    const me = full?.recipients.find((r) => r.id === id)
    if (!full || !me || full.contract.kind !== 'contract' || ['draft', 'scheduled'].includes(full.contract.status)) return null
    if (!(await tokenValid(ports.crypto, me, token))) return null
    const sender = await repos.users.byId(full.contract.userId)
    if (!sender) return null
    const deletesAt = full.contract.status === 'completed' ? deletionDate(full.contract, await repos.signing.deletionRule(sender.id)) : null
    const download = c.req.query('download') !== undefined
    return { full, me, token, data: { brandName, full, me, sender, token, deletesAt, download, uploads: await repos.signing.uploads(full.contract.id) } }
  }

  const cookieName = (me: Recipient) => `db_sign_${me.id}`
  const passed = async (c: C, me: Recipient) => me.auth === 'none' || (await passValid(ports.crypto, me, getCookie(c, cookieName(me)), ports.clock.now()))

  /** Past the link and, where asked, the code. Everything but the code page itself needs this. */
  async function allowed(c: C): Promise<Visit | null> {
    const v = await visit(c)
    return v && (await passed(c, v.me)) ? v : null
  }

  const json = (c: C, body: Record<string, unknown>, status: 200 | 400 | 403 | 409 | 413 | 429 = 200) => c.json(body, status)

  // ---- the public check ----------------------------------------------------

  app.get('/s/check', (c) => c.html(checkPage({ brandName })))
  app.post('/s/check', async (c) => {
    const limit = await ports.rateLimiter.check('sign_check:ip', rateLimitIp(c.req.header('cf-connecting-ip')), 60, 600)
    if (!limit.allowed) return json(c, { ok: false, message: 'Too many checks. Try again in a few minutes.' }, 429)
    const body = await readCapped(c.req.raw.body, 1000)
    const sha = body ? new TextDecoder().decode(body) : ''
    if (!/^[a-f0-9]{64}$/.test(sha)) return json(c, { ok: false, message: 'That file could not be read.' }, 400)
    const full = await ports.repositories({ consistency: 'unconstrained' }).signing.bySealedSha(sha)
    // Only what the file itself says already, and no email addresses.
    return json(c, full
      ? { ok: true, found: true, title: full.contract.title, sealedAt: full.contract.finishedAt, people: full.recipients.filter((r) => r.role === 'signer').map((r) => ({ name: r.name, at: r.doneAt })) }
      : { ok: true, found: false })
  })

  // ---- the page ------------------------------------------------------------

  app.get('/s/:token', async (c) => {
    const v = await visit(c)
    if (!v) return lost(c)
    const { full, me, data } = v
    const { contract } = full
    const sender = data.sender.name.trim() || data.sender.email
    if (contract.status === 'voided') return message(c, 'No longer needed', `${sender} cancelled "${contract.title}". You do not need to do anything.`)
    if (contract.status === 'declined') return message(c, 'Closed', me.status === 'declined' ? `You declined "${contract.title}". ${sender} has been told.` : `"${contract.title}" was declined, so it is closed for everyone.`)
    if (contract.status === 'expired') return message(c, 'The deadline has passed', `"${contract.title}" can no longer be signed. Ask ${sender} to send it again.`)
    if (!(await passed(c, me))) return c.html(signCodePage({ ...data, sent: c.req.query('sent') === '1' }))
    if (contract.status === 'completed' || me.status === 'done') return c.html(signDonePage({ ...data, ...(c.req.query('up') ? { notice: 'Uploaded. The sender has been told.' } : {}) }))
    if (me.role === 'copy') return message(c, 'Nothing to do yet', `You will get a copy of "${contract.title}" by email when everyone has signed.`)
    if (!currentTurn(contract, full.recipients).some((r) => r.id === me.id)) return message(c, 'Not your turn yet', 'Someone else signs first. You will get an email when it is your turn.')
    return c.html(signPage(data))
  })

  // ---- codes ---------------------------------------------------------------

  app.post('/s/:token/code', async (c) => {
    const v = await visit(c)
    if (!v) return lost(c)
    const { me, data, full, token } = v
    // Came from the "signed by everyone" email: the code must not lose the download.
    const keep = data.download ? 'download=1' : ''
    const repos = ports.repositories({ consistency: 'bookmark' })
    const now = ports.clock.now()
    const body = await readCapped(c.req.raw.body, 10_000)
    const form = new URLSearchParams(body ? new TextDecoder().decode(body) : '')
    const again = (error: string, status: 400 | 429 = 400, sent = true) => c.html(signCodePage({ ...data, sent, error }), status)

    if (form.get('send') === '1') {
      if (me.auth !== 'email') return lost(c)
      const limit = await ports.rateLimiter.check('sign_code:recipient', me.id, 5, 3600)
      if (!limit.allowed) return again('Too many codes were sent. Use the last one, or try again in an hour.', 429)
      const code = newPollCode()
      await repos.signing.setCode(me.id, await oneTimeCodeHash(ports.crypto, me.id, code), now + CODE_TTL_MS)
      const mail = signCodeEmail({ brandName, title: full.contract.title, code, ...(ports.config.supportEmail ? { supportEmail: ports.config.supportEmail } : {}) })
      await ports.email.send({ to: me.email, toName: me.name, subject: mail.subject, html: mail.html, text: mail.text })
      await repos.signing.addEvent(full.contract.id, { at: now, kind: 'code_sent', actor: me.email, ip: ipOf(c) })
      return c.redirect(`/s/${token}?sent=1${keep && `&${keep}`}`, 303)
    }

    const code = (form.get('code') ?? '').trim().slice(0, 60)
    if (me.auth === 'email') {
      if (!(await repos.signing.redeemCode(me.id, await oneTimeCodeHash(ports.crypto, me.id, code), now, CODE_ATTEMPTS))) return again('That code is wrong or too old. Ask for a new one if you need it.')
    } else if (me.auth === 'code') {
      const limit = await ports.rateLimiter.check('sign_access:recipient', me.id, 10, 3600)
      if (!limit.allowed) return again('Too many tries. Wait an hour, or ask the sender for the code.', 429)
      if (!me.accessHash || (await accessCodeHash(ports.crypto, code)) !== me.accessHash) return again('That code is not right. Ask the sender if you do not have it.')
    }
    await repos.signing.addEvent(full.contract.id, { at: now, kind: 'code_ok', actor: me.email, ip: ipOf(c) })
    setCookie(c, cookieName(me), await passToken(ports.crypto, me, now + PASS_MS), { path: '/s/', httpOnly: true, sameSite: 'Lax', secure, maxAge: PASS_MS / 1000 })
    return c.redirect(`/s/${token}${keep && `?${keep}`}`, 303)
  })

  // ---- files ---------------------------------------------------------------

  app.get('/s/:token/file/:doc', async (c) => {
    const v = await allowed(c)
    const { contract, documents, recipients } = v?.full ?? { contract: null, documents: [], recipients: [] }
    const doc = documents.find((d) => d.id === c.req.param('doc'))
    if (!v || !contract || !doc) return lost(c)
    const sealed = contract.status === 'completed'
    const turn = currentTurn(contract, recipients).some((r) => r.id === v.me.id)
    if (!sealed && !turn && v.me.status !== 'done') return lost(c)
    if (!sealed && !['sent', 'sealing'].includes(contract.status)) return lost(c)
    const file = await ports.blobStorage.get(sealed ? doc.sealedKey! : doc.sourceKey)
    if (!file) return lost(c)
    if (turn && v.me.viewedAt === null) {
      await ports.repositories({ consistency: 'bookmark' }).signing.markViewed(v.me, { at: ports.clock.now(), kind: 'viewed', actor: v.me.email, ip: ipOf(c) })
    }
    return pdf(file.bytes, sealed ? fileName(`${doc.name} signed`, 'pdf') : null)
  })

  /** Another person's signature or initials, for the page of someone who signs after them. */
  app.get('/s/:token/mark/:person/:kind', async (c) => {
    const v = await allowed(c)
    if (!v || !currentTurn(v.full.contract, v.full.recipients).some((r) => r.id === v.me.id)) return lost(c)
    const person = v.full.recipients.find((r) => r.id === c.req.param('person') && r.status === 'done')
    const key = c.req.param('kind') === 'initials' ? person?.initialsKey : person?.signatureKey
    const file = key ? await ports.blobStorage.get(key) : null
    if (!file) return lost(c)
    return new Response(file.bytes as unknown as ArrayBuffer, {
      headers: { 'content-type': 'image/png', 'content-security-policy': "default-src 'none'; sandbox", 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' },
    })
  })

  app.get('/s/:token/certificate', async (c) => {
    const v = await allowed(c)
    const key = v?.full.contract.status === 'completed' ? v.full.contract.certificateKey : null
    const file = key ? await ports.blobStorage.get(key) : null
    return v && file ? pdf(file.bytes, fileName(`${v.full.contract.title} certificate`, 'pdf')) : lost(c)
  })

  /** Every sealed PDF and the certificate in one file. */
  app.get('/s/:token/download', async (c) => {
    const v = await allowed(c)
    return (v && (await signedZip(ports, v.full))) || lost(c)
  })

  // ---- signing -------------------------------------------------------------

  app.post('/s/:token/finish', async (c) => {
    const limit = await ports.rateLimiter.check('sign_finish:ip', rateLimitIp(c.req.header('cf-connecting-ip')), 60, 600)
    if (!limit.allowed) return json(c, { ok: false, message: 'Too many tries. Wait a few minutes.' }, 429)
    const v = await allowed(c)
    if (!v) return json(c, { ok: false, message: 'This link does not work any more. Reload the page.' }, 403)
    const { full, me } = v
    const gone = () => json(c, { ok: false, message: 'This contract changed or was closed. Reload the page.' }, 409)
    if (!currentTurn(full.contract, full.recipients).some((r) => r.id === me.id)) return gone()

    const body = await readCapped(c.req.raw.body, SUBMIT_BYTES)
    if (!body) return json(c, { ok: false, message: 'That is too large.' }, 413)
    let input: Record<string, unknown> = {}
    try {
      const parsed: unknown = JSON.parse(new TextDecoder().decode(body))
      if (parsed && typeof parsed === 'object') input = parsed as Record<string, unknown>
    } catch {
      return json(c, { ok: false, message: 'The form could not be read. Reload the page.' }, 400)
    }
    const approver = me.role === 'approver'
    if (input['consent'] !== true) return json(c, { ok: false, message: 'Tick the box to agree first.' }, 400)
    const now = ports.clock.now()
    const tz = typeof input['tz'] === 'string' && isValidTimeZone(input['tz']) ? input['tz'] : v.data.sender.tz
    const read = readSubmission(full, me, input['values'], now, tz)
    if (!read.ok) return json(c, { ok: false, message: read.message, ...(read.fieldId ? { fieldId: read.fieldId } : {}) }, 400)

    const repos = ports.repositories({ consistency: 'bookmark' })
    const stored: string[] = []
    const image = async (name: 'signature' | 'initials', needed: boolean): Promise<string | null | false> => {
      if (!needed) return null
      const bytes = decodePng(input[name])
      if (!bytes) return false
      const key = blobKey(full.contract.id, name)
      await storeFile(ports, key, bytes, 'image/png')
      stored.push(key)
      return key
    }
    const drop = () => dropFiles(ports, stored)
    const signatureKey = await image('signature', read.needsSignature)
    const initialsKey = await image('initials', read.needsInitials)
    if (signatureKey === false || initialsKey === false) {
      await drop()
      return json(c, { ok: false, message: signatureKey === false ? 'Add your signature first.' : 'Add your initials first.' }, 400)
    }
    const method = (['typed', 'drawn', 'uploaded'] as const).find((m) => m === input['method']) ?? 'drawn'
    const done = await repos.signing.finish(
      me,
      {
        values: read.values, signatureKey, initialsKey, method: (signatureKey || initialsKey ? method : null) as SignatureMethod | null,
        consent: consentText(full, me), ip: ipOf(c), userAgent: cleanLine(c.req.header('user-agent'), 300),
        verifiedBy: me.auth === 'none' ? 'link' : me.auth,
      },
      { at: now, kind: approver ? 'approved' : 'signed', actor: me.email, ip: ipOf(c) },
    )
    if (!done) {
      await drop()
      return gone()
    }
    // The signature stands whatever happens next; the scheduled job finishes a step that fails here.
    await advance(ports, full.contract.id).catch((err) => console.error('[daybound] the next signing step failed', err))
    return json(c, { ok: true })
  })

  app.post('/s/:token/decline', async (c) => {
    const v = await allowed(c)
    if (!v) return lost(c)
    if (!currentTurn(v.full.contract, v.full.recipients).some((r) => r.id === v.me.id)) return c.redirect(`/s/${v.token}`, 303)
    const body = await readCapped(c.req.raw.body, 10_000)
    const reason = cleanLine(new URLSearchParams(body ? new TextDecoder().decode(body) : '').get('reason'), 500)
    await declineContract(ports, v.full, v.me, reason, ipOf(c))
    return c.redirect(`/s/${v.token}`, 303)
  })

  // ---- files asked from the signer -----------------------------------------

  app.post('/s/:token/upload', async (c) => {
    const v = await allowed(c)
    if (!v) return lost(c)
    const { full, me, token, data } = v
    const refuse = (error: string, status: 400 | 413 | 429 = 400) => c.html(signDonePage({ ...data, error }), status)
    if (me.status !== 'done' || !['sent', 'sealing', 'completed'].includes(full.contract.status)) return c.redirect(`/s/${token}`, 303)
    const limit = await ports.rateLimiter.check('sign_upload:recipient', me.id, 20, 3600)
    if (!limit.allowed) return refuse('Too many uploads. Try again in an hour.', 429)
    const type = c.req.header('content-type') ?? ''
    const body = await readCapped(c.req.raw.body, MAX_SIGNER_FILE_BYTES + 20_000)
    if (!body) return refuse('That file is too large. The limit is 10 MB.', 413)
    const form = await new Response(body, { headers: { 'content-type': type } }).formData().catch(() => null)
    const file = form?.get('file') as unknown
    const request = full.contract.uploads.find((u) => u.recipientId === me.id && u.id === form?.get('request'))
    if (!request || !(file instanceof File) || file.size === 0) return refuse('Choose a file first.')
    if (file.size > MAX_SIGNER_FILE_BYTES) return refuse('That file is too large. The limit is 10 MB.', 413)
    const bytes = new Uint8Array(await file.arrayBuffer())
    const kind = signerFileType(bytes)
    if (!kind) return refuse('Send a PDF, JPG or PNG file.')

    const repos = ports.repositories({ consistency: 'bookmark' })
    const now = ports.clock.now()
    const key = blobKey(full.contract.id, 'upload')
    await storeFile(ports, key, bytes, kind.type)
    const replaced = await repos.signing.putUpload(
      {
        id: newId(), envelopeId: full.contract.id, recipientId: me.id, requestId: request.id, fileName: fileName(cleanLine(file.name, 120), kind.ext), contentType: kind.type,
        size: bytes.length, blobKey: key, uploadedAt: now, deleteAt: now + full.contract.uploadKeepDays * DAY, deletedAt: null,
      },
      { at: now, kind: 'uploaded', actor: me.email, detail: request.label, ip: ipOf(c) },
    )
    if (!replaced) {
      await dropFiles(ports, [key])
      return lost(c)
    }
    await dropFiles(ports, replaced)
    const mail = hostNoteEmail({
      brandName, title: full.contract.title, heading: 'File received', intro: `${me.name} uploaded "${request.label}" for "${full.contract.title}".`,
      rows: [{ label: 'Deleted automatically after', value: `${full.contract.uploadKeepDays} days` }], url: contractUrl(ports, full.contract.id),
      subject: `${me.name} uploaded ${request.label}`, ...(ports.config.supportEmail ? { supportEmail: ports.config.supportEmail } : {}),
    })
    await ports.queue
      .send({ kind: 'email', message: { to: data.sender.email, toName: data.sender.name, subject: mail.subject, html: mail.html, text: mail.text } })
      .catch((err) => console.error('[daybound] upload notice failed to queue', err))
    return c.redirect(`/s/${token}?up=1`, 303)
  })

  return app
}

function decodePng(value: unknown): Uint8Array | null {
  const m = typeof value === 'string' ? /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(value) : null
  if (!m || m[1]!.length > MAX_SIGNATURE_BYTES * 1.4) return null
  try {
    const bytes = Uint8Array.from(atob(m[1]!), (ch) => ch.charCodeAt(0))
    return pngSize(bytes) ? bytes : null
  } catch {
    return null
  }
}

/** A PDF response. With a name it downloads; without, it is for the page's own viewer. */
export function pdf(bytes: Uint8Array, name: string | null): Response {
  return new Response(bytes as unknown as ArrayBuffer, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': name ? `attachment; filename="${name}"` : 'inline',
      'content-security-policy': "default-src 'none'; sandbox",
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
    },
  })
}

/**
 * A completed contract as one zip: the sealed PDFs and the signing certificate.
 * Who may have it is the route's check. Null when it is not completed, or a
 * file is gone.
 */
export async function signedZip(ports: EnginePorts, full: FullContract): Promise<Response | null> {
  const { contract, documents } = full
  if (contract.status !== 'completed' || !contract.certificateKey) return null
  const files = [
    ...documents.map((d) => ({ name: fileName(`${d.name} signed`, 'pdf'), key: d.sealedKey })),
    { name: fileName(`${contract.title} certificate`, 'pdf'), key: contract.certificateKey },
  ]
  // Looked up before answering: once the download has begun, it can only break off.
  const there = await Promise.all(files.map(async (f) => f.key !== null && (await ports.blobStorage.size(f.key)) !== null))
  if (there.includes(false)) return null
  const entries = files.map((f) => ({
    name: f.name,
    async read() {
      const file = await ports.blobStorage.get(f.key!)
      if (!file) throw new Error(`a file of contract ${contract.id} is gone`)
      return file.bytes
    },
  }))
  return new Response(zipStream(entries, contract.finishedAt ?? 0), {
    headers: {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${fileName(contract.title, 'zip')}"`,
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
    },
  })
}
