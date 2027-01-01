/**
 * What happens to a contract: sent, signed, sealed, reminded, closed.
 *
 * The dashboard, the signing page, the AI tools and the scheduled job all
 * come through here. Each step first claims its change in the database and
 * only then emails, so a step run twice at once emails once; a step that
 * breaks off between the two is found and finished by `runSigningTasks`.
 */

import type { EnginePorts, QueueMessage, Repositories } from '../ports.js'
import type { ContractWebhookEvent, User } from '../core/domain/types.js'
import {
  LETTERS_MESSAGE, MAX_REMINDERS, acts, blobKey, cleanLine, currentTurn, linkToken, newId, openPlaces, problems, sendTimeProblem, sendTimeText, sha256Hex, unprintable,
  type Contract, type ContractKind, type FullContract, type Recipient, type SignerUpload,
} from '../core/domain/signing.js'
import { isValidEmail } from '../core/domain/booking-service.js'
import { closedEmail, completedEmail, filesReminderEmail, hostNoteEmail, signRequestEmail } from '../core/signing-emails.js'
import type { EmailContent } from '../core/email-templates.js'
import { formatInZone } from '../core/time/zone.js'
import { hasPlan } from './billing-service.js'

const DAY = 86_400_000
/** Contracts one account may send per hour: enough for any small team, not for spam. */
const SENDS_PER_HOUR = 60

/** `stale`: someone else changed or sent it in the same moment, so this attempt says nothing about the contract itself. */
export type Outcome = { ok: true } | { ok: false; message: string; stale?: true }
const fail = (message: string): { ok: false; message: string } => ({ ok: false, message })
const STALE = 'This contract was already sent or changed. Reload the page.'
const stale = (): { ok: false; message: string; stale: true } => ({ ok: false, message: STALE, stale: true })

const base = (ports: EnginePorts) => ports.config.baseUrl.replace(/\/$/, '')
export const signingUrl = async (ports: EnginePorts, r: Recipient): Promise<string> => `${base(ports)}/s/${await linkToken(ports.crypto, r)}`
export const contractUrl = (ports: EnginePorts, id: string): string => `${base(ports)}/dashboard/contracts/${id}`
const repoOf = (ports: EnginePorts): Repositories => ports.repositories({ consistency: 'bookmark' })
const senderName = (u: User) => u.name.trim() || u.email
const brand = (ports: EnginePorts) => ({ brandName: ports.config.brandName, ...(ports.config.supportEmail ? { supportEmail: ports.config.supportEmail } : {}) })

const letter = (to: { email: string; name: string }, content: EmailContent, replyTo?: string): Extract<QueueMessage, { kind: 'email' }> => ({
  kind: 'email',
  message: { to: to.email, toName: to.name, subject: content.subject, html: content.html, text: content.text, ...(replyTo ? { replyTo } : {}) },
})
const mail = (ports: EnginePorts, to: { email: string; name: string }, content: EmailContent, replyTo?: string): Promise<void> => ports.queue.send(letter(to, content, replyTo))

/** An email that must not undo or stop what already happened. */
const tell = (ports: EnginePorts, to: { email: string; name: string }, content: EmailContent, replyTo?: string) =>
  mail(ports, to, content, replyTo).catch((err) => console.error('[daybound] a contract email failed to queue', err))

/**
 * Store a contract's file. Listed for removal first: if the step breaks off
 * before a contract uses it, the scheduled job deletes it a day later.
 */
export async function storeFile(ports: EnginePorts, key: string, bytes: Uint8Array, type: string): Promise<void> {
  await repoOf(ports).signing.trackFile(key, ports.clock.now() + DAY)
  await ports.blobStorage.put(key, bytes, type)
}

/** Remove files no contract uses any more. One that fails is on the list already, and goes with the scheduled job. */
export async function dropFiles(ports: EnginePorts, keys: string[]): Promise<void> {
  for (const key of keys) await ports.blobStorage.delete(key).catch((err) => console.error(`[daybound] removing ${key} failed`, err))
}

async function webhooks(ports: EnginePorts, event: ContractWebhookEvent, full: FullContract): Promise<void> {
  const { contract: c, recipients } = full
  const hooks = await repoOf(ports).webhooks.listForUser(c.userId).catch(() => [])
  for (const hook of hooks) {
    if (!hook.events.includes(event)) continue
    await ports.queue
      .send({
        kind: 'webhook', webhookId: hook.id, event, attempt: 0,
        payload: {
          id: c.id, title: c.title, bookingId: c.bookingId, reason: c.reason,
          people: recipients.map((r) => ({ name: r.name, email: r.email, role: r.role, status: r.status })),
        },
      })
      .catch((err) => console.error('[daybound] contract webhook failed to queue', err))
  }
}

/** Files this person was asked for and has not sent. */
export const missingUploads = (c: Contract, uploads: SignerUpload[], recipientId?: string): string[] =>
  c.uploads
    .filter((u) => u.required && (!recipientId || u.recipientId === recipientId) && !uploads.some((s) => s.requestId === u.id && s.recipientId === u.recipientId))
    .map((u) => u.label)

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

/** Send a draft now, or a scheduled contract whose time has come. */
export async function sendContract(ports: EnginePorts, id: string, from: 'draft' | 'scheduled' = 'draft', expectedRevision?: number): Promise<Outcome> {
  const repos = repoOf(ports)
  const full = await repos.signing.full(id)
  if (!full || full.contract.kind !== 'contract' || full.contract.status !== from) return stale()
  const user = await repos.users.byId(full.contract.userId)
  if (!user) return fail('The sender no longer exists.')
  if (expectedRevision !== undefined && expectedRevision !== full.contract.revision) return { ...stale(), message: 'This draft changed. Reload and review it again.' }
  const ready = await mayBeSent(ports, user, full)
  if (!ready.ok) return ready
  const limit = await ports.rateLimiter.check('sign_send:user', user.id, SENDS_PER_HOUR, 3600)
  if (!limit.allowed) return fail(`You can send ${SENDS_PER_HOUR} contracts an hour. Try again later.`)

  const now = ports.clock.now()
  const { contract: c } = full
  const sent = await repos.signing.markSent(id, from, c.revision, c.deadlineDays ? now + c.deadlineDays * DAY : null, { at: now, kind: 'sent', actor: user.email })
  if (!sent) return stale()
  await advance(ports, id)
  const after = await repos.signing.full(id)
  if (after) await webhooks(ports, 'contract.sent', after)
  return { ok: true }
}

async function mayBeSent(ports: EnginePorts, user: User, full: FullContract): Promise<Outcome> {
  if (!ports.seal) return fail('Signing is not set up on this server yet: the seal certificate is missing.')
  if (!(await hasPlan(ports.billing, user))) return fail('Choose a plan to send contracts.')
  const open = problems(full)
  return open.length ? fail(open.join(' ')) : { ok: true }
}

/** Send at a later time. Checked now, so it does not fail then for something fixable today. */
export async function scheduleContract(ports: EnginePorts, id: string, sendAt: number, user: User, expectedRevision?: number): Promise<Outcome> {
  const repos = repoOf(ports)
  const now = ports.clock.now()
  const late = sendTimeProblem(sendAt, now)
  if (late) return fail(late)
  const full = await repos.signing.full(id)
  if (!full || full.contract.status !== 'draft') return stale()
  if (expectedRevision !== undefined && expectedRevision !== full.contract.revision) return { ...stale(), message: 'This draft changed. Reload and review it again.' }
  const ready = await mayBeSent(ports, user, full)
  if (!ready.ok) return ready
  return (await repos.signing.schedule(id, full.contract.revision, sendAt, { at: now, kind: 'scheduled', actor: user.email, detail: sendTimeText(sendAt) }))
    ? { ok: true }
    : stale()
}

/**
 * Another time for a scheduled contract, and nothing else: what it says is not
 * checked here but when its time comes. `changed` is false when it has that time already.
 */
export async function rescheduleContract(ports: EnginePorts, full: FullContract, sendAt: number, user: User, expectedRevision: number): Promise<Outcome & { changed?: boolean }> {
  const now = ports.clock.now()
  const { contract: c } = full
  if (c.status !== 'scheduled' || expectedRevision !== c.revision) return stale()
  const late = sendTimeProblem(sendAt, now)
  if (late) return fail(late)
  if (c.sendAt === sendAt && !c.reason) return { ok: true, changed: false }
  return (await repoOf(ports).signing.reschedule(c.id, c.revision, sendAt, { at: now, kind: 'rescheduled', actor: user.email, detail: sendTimeText(sendAt) }))
    ? { ok: true, changed: true }
    : stale()
}

/**
 * A scheduled contract whose time has come. One that cannot go out stays
 * scheduled and unsent, with the reason, and its sender is told once: the next
 * run leaves it alone until they send it or give it another time.
 */
async function sendScheduled(ports: EnginePorts, id: string, now: number): Promise<void> {
  const repos = repoOf(ports)
  const before = await repos.signing.full(id)
  if (!before) return
  // Asked again, after reading it: since this run listed it, it may have got another time, or its sender may have started changing it.
  if (!(await repos.signing.dueNow(id, now))) return
  // At the revision that was read: a change in this very moment makes this attempt void, and the next run looks again.
  const res = await sendContract(ports, id, 'scheduled', before.contract.revision)
  if (res.ok || res.stale) return
  const { contract: c } = before
  if (!(await repos.signing.hold(id, c.revision, res.message, { at: now, kind: 'held', detail: res.message }))) return
  const sender = await repos.users.byId(c.userId)
  if (!sender) return
  const due = formatInZone(c.sendAt ?? now, sender.tz, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
  try {
    await mail(ports, sender, hostNoteEmail({
      ...brand(ports), title: c.title, heading: 'Not sent',
      intro: `"${c.title}" was due to go out on ${due}. It was not sent, and nobody got an email. It stays scheduled and unsent until you fix it, then send it or choose a new time.`,
      rows: [{ label: 'Reason', value: res.message }], url: contractUrl(ports, id), subject: `Not sent: "${c.title}"`,
    }))
  } catch (err) {
    // A hold nobody hears of is worse than none: taken back, so the next run holds it again and tells them.
    await repos.signing.unhold(id, c.revision, now)
    throw err
  }
}

/** Email everyone whose turn it is, or start sealing when nobody is left. Safe to run at any time. */
export async function advance(ports: EnginePorts, id: string): Promise<void> {
  const repos = repoOf(ports)
  const full = await repos.signing.full(id)
  if (!full || full.contract.status !== 'sent') return
  const now = ports.clock.now()
  if (await repos.signing.startSealing(id, now)) {
    // If this is lost, the scheduled job starts it again.
    await ports.queue.send({ kind: 'sign.seal', envelopeId: id }).catch((err) => console.error('[daybound] sealing failed to queue', err))
    return
  }
  const sender = await repos.users.byId(full.contract.userId)
  if (!sender) return
  for (const r of currentTurn(full.contract, full.recipients)) {
    if (r.status === 'viewed' || !(await repos.signing.claimNotify(r, { at: now, kind: 'notified', actor: r.email }))) continue
    try {
      await mail(ports, r, await requestEmail(ports, full, r, sender, false), sender.email)
    } catch (err) {
      await repos.signing.unclaimNotify(r.id)
      throw err
    }
    // A run that dies before this line is taken over by the scheduled job.
    await repos.signing.notifyDone(r, now)
  }
}

async function requestEmail(ports: EnginePorts, full: FullContract, r: Recipient, sender: User, reminder: boolean): Promise<EmailContent> {
  const c = full.contract
  return signRequestEmail({
    ...brand(ports), title: c.title, sender: senderName(sender), senderEmail: sender.email, message: reminder ? '' : c.message, url: await signingUrl(ports, r),
    approver: r.role === 'approver', expiresAt: c.expiresAt, reminder, files: missingUploads(c, [], r.id),
  })
}

// ---------------------------------------------------------------------------
// Sealing (from the queue)
// ---------------------------------------------------------------------------

/**
 * One document per message, so a large contract never has to fit into one
 * run's time and memory. The last message writes the certificate, which
 * names the fingerprint of every sealed document.
 */
export async function sealNext(ports: EnginePorts, id: string): Promise<void> {
  const repos = repoOf(ports)
  const full = await repos.signing.full(id)
  if (full?.contract.status === 'completed') return tellCompleted(ports, id)
  if (!full || full.contract.status !== 'sealing') return
  if (!ports.seal) throw new Error('signing: no seal certificate configured')
  const { contract: c, documents, recipients } = full
  const { sealDocument, certificatePdf } = await import('../core/signing/pdf.js')
  const now = ports.clock.now()
  const next = documents.find((d) => !d.sealedKey)
  if (next) {
    const source = await ports.blobStorage.get(next.sourceKey)
    if (!source || (await sha256Hex(source.bytes)) !== next.sourceSha) throw new Error(`signing: the source of document ${next.id} is missing or changed`)
    const read = async (key: string | null) => {
      if (!key) return null
      const file = await ports.blobStorage.get(key)
      if (!file) throw new Error(`signing: signature ${key} is missing`)
      return file.bytes
    }
    const people = []
    for (const r of recipients) people.push({ recipient: r, signature: await read(r.signatureKey), initials: await read(r.initialsKey) })
    const sealed = await sealDocument(source.bytes, next.id, c.fields, people, ports.seal, now)
    const key = blobKey(id, 'sealed')
    await storeFile(ports, key, sealed, 'application/pdf')
    if (!(await repos.signing.setSealed(next.id, key, await sha256Hex(sealed)))) await dropFiles(ports, [key])
    await ports.queue.send({ kind: 'sign.seal', envelopeId: id })
    return
  }

  const sender = await repos.users.byId(c.userId)
  if (!sender) return
  const events = await repos.signing.events(id)
  const certificate = await certificatePdf({
    brandName: ports.config.brandName, contract: c, documents, recipients, events, sender: `${senderName(sender)} <${sender.email}>`, seal: ports.seal, now,
  })
  const key = blobKey(id, 'certificate')
  await storeFile(ports, key, certificate, 'application/pdf')
  if (!(await repos.signing.complete(id, key, await sha256Hex(certificate), { at: now, kind: 'completed' }))) {
    await dropFiles(ports, [key])
    return
  }
  await tellCompleted(ports, id)
}

/**
 * Email everyone the finished copy. Marked as done only once every email is in
 * the queue: a run that fails or breaks off is repeated by the queue, then by
 * the scheduled job. Someone may then get it twice, but nobody is left out.
 */
async function tellCompleted(ports: EnginePorts, id: string): Promise<void> {
  const repos = repoOf(ports)
  if (!(await repos.signing.claimTelling(id, ports.clock.now()))) return
  try {
    const full = await repos.signing.full(id)
    const sender = full && (await repos.users.byId(full.contract.userId))
    if (full && sender) {
      const { contract: c, recipients } = full
      const uploads = await repos.signing.uploads(id)
      const rule = await repos.signing.deletionRule(c.userId)
      const common = { ...brand(ports), deleteAfterDays: rule?.days ?? null, title: c.title, people: recipients.filter((r) => r.role === 'signer').map((r) => r.name) }
      const link = contractUrl(ports, id)
      const letters: QueueMessage[] = [{ ...letter(sender, completedEmail({ ...common, url: `${link}?download=1`, host: true, files: missingUploads(c, uploads), paymentUrl: '' })), signedCopy: { envelopeId: id, link } }]
      for (const r of recipients) {
        const theirs = await signingUrl(ports, r)
        const email = letter(r, completedEmail({
          ...common, url: `${theirs}?download=1`, host: false, files: missingUploads(c, uploads, r.id), paymentUrl: r.role === 'signer' ? c.paymentUrl : '',
        }), sender.email)
        // An access code the sender gave them in another way guards the files: they are not put in the mailbox without it.
        letters.push(r.auth === 'code' ? email : { ...email, signedCopy: { envelopeId: id, link: theirs } })
      }
      // A batch goes in whole or not at all; five emails stay well under its size limit.
      for (let i = 0; i < letters.length; i += 5) await ports.queue.sendBatch(letters.slice(i, i + 5))
      await webhooks(ports, 'contract.completed', full)
    }
    await repos.signing.endTelling(id, ports.clock.now())
  } catch (err) {
    await repos.signing.endTelling(id, null)
    throw err
  }
}

// ---------------------------------------------------------------------------
// Closing and correcting
// ---------------------------------------------------------------------------

/** Tell the people who had the link that it is off. */
async function tellClosed(ports: EnginePorts, full: FullContract, sender: User, reason: string, except?: string): Promise<void> {
  for (const r of full.recipients) {
    if (r.notifiedAt === null || r.id === except) continue
    await tell(ports, r, closedEmail({ ...brand(ports), title: full.contract.title, sender: senderName(sender), reason }), sender.email)
  }
}

export async function voidContract(ports: EnginePorts, full: FullContract, user: User, reason: string): Promise<Outcome> {
  const ok = await repoOf(ports).signing.close(full.contract.id, 'voided', reason, { at: ports.clock.now(), kind: 'voided', actor: user.email, detail: reason })
  if (!ok) return fail('This contract can no longer be cancelled.')
  await tellClosed(ports, full, user, reason)
  return { ok: true }
}

export async function declineContract(ports: EnginePorts, full: FullContract, me: Recipient, reason: string, ip: string): Promise<boolean> {
  const repos = repoOf(ports)
  if (!(await repos.signing.decline(me, reason, { at: ports.clock.now(), kind: 'declined', actor: me.email, detail: reason, ip }))) return false
  const sender = await repos.users.byId(full.contract.userId)
  if (sender) {
    const c = full.contract
    await tell(ports, sender, hostNoteEmail({
      ...brand(ports), title: c.title, heading: 'Declined', intro: `${me.name} declined "${c.title}". It is closed for everyone.`,
      rows: [{ label: 'Reason', value: reason || 'None given' }], url: contractUrl(ports, c.id), subject: `${me.name} declined "${c.title}"`,
    }), me.email)
    await tellClosed(ports, full, sender, `${me.name} declined.`, me.id)
  }
  const after = await repos.signing.full(full.contract.id)
  if (after) await webhooks(ports, 'contract.declined', after)
  return true
}

export async function correctRecipient(ports: EnginePorts, full: FullContract, recipientId: string, name: string, email: string, user: User): Promise<Outcome> {
  const r = full.recipients.find((x) => x.id === recipientId)
  if (!r) return fail('That person is not on this contract.')
  if (!name || !isValidEmail(email)) return fail('Enter a name and a valid email address.')
  if (unprintable(name).length) return fail(LETTERS_MESSAGE)
  const ok = await repoOf(ports).signing.correct(r, name, email, { at: ports.clock.now(), kind: 'corrected', actor: user.email, detail: `${r.name} <${r.email}> to ${name} <${email}>` })
  if (!ok) return fail(`${r.name} has already acted, so their details cannot change.`)
  await advance(ports, full.contract.id)
  return { ok: true }
}

/** Remind people now (`before` = now), or the ones not reminded since `before`. Returns how many got an email. */
export async function remind(ports: EnginePorts, id: string, before: number, actor: string, automatic: boolean): Promise<number> {
  const repos = repoOf(ports)
  const full = await repos.signing.full(id)
  if (!full) return 0
  const { contract: c, recipients } = full
  const sender = await repos.users.byId(c.userId)
  if (!sender) return 0
  const now = ports.clock.now()
  const uploads = await repos.signing.uploads(id)
  const turn = new Set(currentTurn(c, recipients).map((r) => r.id))
  let count = 0
  for (const r of recipients) {
    const files = r.status === 'done' && ['sent', 'sealing', 'completed'].includes(c.status) ? missingUploads(c, uploads, r.id) : []
    const signs = turn.has(r.id) && r.notifiedAt !== null
    if (!acts(r) || (!signs && !files.length)) continue
    if (automatic && (r.reminders >= MAX_REMINDERS || (r.remindedAt ?? r.doneAt ?? r.notifiedAt ?? now) > before)) continue
    if (!(await repos.signing.claimReminder(r, before, { at: now, kind: 'reminded', actor, detail: r.email }))) continue
    await tell(ports, r,
      signs
        ? await requestEmail(ports, full, r, sender, true)
        : filesReminderEmail({ ...brand(ports), title: c.title, sender: senderName(sender), url: await signingUrl(ports, r), files }),
      sender.email)
    count++
  }
  return count
}

// ---------------------------------------------------------------------------
// Copies and deletion
// ---------------------------------------------------------------------------

export interface CopyOptions {
  id?: string
  kind: ContractKind
  title?: string
  bookingId?: string
  /** Fills the template's open places, in order. */
  people?: Array<{ name: string; email: string }>
}

/** A new draft or template from any contract, with its own copy of the files. */
export async function copyContract(ports: EnginePorts, source: FullContract, user: User, o: CopyOptions): Promise<string> {
  const id = o.id ?? newId()
  const now = ports.clock.now()
  const c = source.contract
  const fill = [...(o.people ?? [])]
  const open = new Set(openPlaces(source.recipients).map((r) => r.id))
  const people = new Map<string, string>()
  const recipients = source.recipients.map((r): Recipient => {
    const fresh = newId()
    people.set(r.id, fresh)
    // Never carry a previous client's identity or private code into a reusable template.
    const reuse = c.kind === 'contract' && o.kind === 'template'
    const blank = { name: '', email: '' }
    const fallback = c.kind === 'template' && o.kind === 'contract' ? blank : r
    const who = reuse ? blank : open.has(r.id) ? fill.shift() ?? fallback : r
    return {
      ...r, accessHash: reuse ? null : r.accessHash, id: fresh, envelopeId: id, name: who.name, email: who.email.toLowerCase(), linkVersion: 1, status: 'waiting', notifiedAt: null, viewedAt: null, doneAt: null,
      remindedAt: null, reminders: 0, values: {}, signatureKey: null, initialsKey: null, method: null, consent: null, ip: null, userAgent: null, verifiedBy: null,
    }
  })
  const docs = new Map<string, string>()
  const documents = []
  for (const d of source.documents) {
    const file = await ports.blobStorage.get(d.sourceKey)
    if (!file) throw new Error(`signing: the source of document ${d.id} is missing`)
    const key = blobKey(id, 'source')
    await storeFile(ports, key, file.bytes, 'application/pdf')
    const fresh = newId()
    docs.set(d.id, fresh)
    documents.push({ ...d, id: fresh, envelopeId: id, sourceKey: key, sealedKey: null, sealedSha: null })
  }
  const contract: Contract = {
    ...c, id, userId: user.id, kind: o.kind, status: 'draft', title: o.title ?? c.title,
    fields: c.fields.map((f) => ({ ...f, documentId: docs.get(f.documentId) ?? '', recipientId: people.get(f.recipientId) ?? '' })),
    uploads: c.uploads.map((u) => ({ ...u, recipientId: people.get(u.recipientId) ?? '' })),
    templateId: c.kind === 'template' && o.kind === 'contract' ? c.id : null, teamId: null, bookingId: o.bookingId ?? null,
    sendAt: null, sentAt: null, expiresAt: null, finishedAt: null, reason: '', certificateKey: null, certificateSha: null, revision: 1, createdAt: now, updatedAt: now,
  }
  if (!(await repoOf(ports).signing.create({ contract, documents, recipients }, user.email))) {
    await dropFiles(ports, documents.map((d) => d.sourceKey))
  }
  return id
}

/** Every file a contract holds. */
export async function contractBlobs(repos: Repositories, full: FullContract): Promise<string[]> {
  return [
    ...full.documents.flatMap((d) => [d.sourceKey, d.sealedKey]),
    ...full.recipients.flatMap((r) => [r.signatureKey, r.initialsKey]),
    ...(await repos.signing.uploads(full.contract.id)).filter((u) => u.deletedAt === null).map((u) => u.blobKey),
    full.contract.certificateKey,
  ].filter((k): k is string => k !== null)
}

/**
 * Before an account goes: open contracts are cancelled, so signers are told
 * and no link asks for a signature nobody will receive. Returns the files to
 * remove once the rows are gone.
 */
export async function closeAccountContracts(ports: EnginePorts, user: User): Promise<string[]> {
  const repos = repoOf(ports)
  const blobs: string[] = []
  for (const kind of ['contract', 'template'] as const) {
    for (const { contract } of await repos.signing.listForUser(user.id, kind, 100_000)) {
      const full = await repos.signing.full(contract.id)
      if (!full) continue
      if (contract.status === 'sent' || contract.status === 'scheduled') await voidContract(ports, full, user, 'The sender closed their account.')
      blobs.push(...(await contractBlobs(repos, full)))
    }
  }
  return blobs
}

export async function deleteContract(ports: EnginePorts, full: FullContract): Promise<Outcome> {
  const repos = repoOf(ports)
  const c = full.contract
  if (c.kind === 'template') {
    const rules = await repos.signing.rulesForTemplate(c.id)
    if (rules.some((r) => r.userId === c.userId)) return fail('A meeting type sends this template. Turn that off first.')
    if (rules.length) return fail('A teammate\u2019s meeting type sends this template. Stop sharing it first.')
  }
  const blobs = await contractBlobs(repos, full)
  if (!(await repos.signing.remove(c.id))) return fail('This contract is out for signing. Cancel it first.')
  await dropFiles(ports, blobs)
  return { ok: true }
}

export interface TemplateSend {
  templateId: string
  people?: Array<{ name: string; email: string }> | undefined
  bookingId?: string | undefined
  title?: string | undefined
  /** Epoch milliseconds. */
  sendAt?: number | undefined
  draftOnly?: boolean | undefined
}
export type TemplateSendResult = { ok: true; full: FullContract } | { ok: false; reason: 'template' | 'booking' | 'invalid' | 'refused'; message: string }

/**
 * A contract from a template, for the API and the AI tools. With `key`, a
 * request repeated after a lost answer finds the contract the first one made
 * instead of sending a second.
 */
export async function sendFromTemplate(ports: EnginePorts, user: User, input: TemplateSend, key?: string): Promise<TemplateSendResult> {
  const no = (reason: 'template' | 'booking' | 'invalid' | 'refused', message: string): TemplateSendResult => ({ ok: false, reason, message })
  const repos = repoOf(ports)
  const id = key ? (await sha256Hex(new TextEncoder().encode(`${user.id}|${key}`))).slice(0, 24) : newId()
  const before = key ? await repos.signing.full(id) : null
  // Made but not sent, and untouched since: the first request broke off in between.
  const unfinished = before?.contract.status === 'draft' && before.contract.updatedAt === before.contract.createdAt
  if (before && (!unfinished || input.draftOnly)) return { ok: true, full: before }

  if (!before) {
    const template = (await repos.signing.mayUseTemplate(input.templateId, user.id)) ? await repos.signing.full(input.templateId) : null
    if (!template) return no('template', `No template with id "${input.templateId}".`)
    const booking = input.bookingId ? await repos.bookings.byId(input.bookingId) : null
    if (input.bookingId && !(booking && (booking.hostUserId === user.id || booking.hostUserIds.includes(user.id)))) return no('booking', `No booking of yours with id "${input.bookingId}".`)
    const people = (input.people ?? (booking ? [{ name: booking.guestName, email: booking.guestEmail }] : [])).map((p) => ({ name: cleanLine(p.name, 100), email: p.email.trim().toLowerCase() }))
    const places = openPlaces(template.recipients)
    if (people.length !== places.length) return no('invalid', `This template needs ${places.length} ${places.length === 1 ? 'person' : 'people'} in \`people\`; you gave ${people.length}.`)
    const wrong = people.find((p) => !isValidEmail(p.email))
    if (wrong) return no('invalid', `"${wrong.email}" is not a valid email address.`)
    const title = cleanLine(input.title, 150)
    if (unprintable(title).length) return no('invalid', `Title: ${LETTERS_MESSAGE}`)
    await copyContract(ports, template, user, { id, kind: 'contract', people, ...(title ? { title } : {}), ...(booking ? { bookingId: booking.id } : {}) })
  }
  if (!input.draftOnly) {
    const res = input.sendAt !== undefined ? await scheduleContract(ports, id, input.sendAt, user) : await sendContract(ports, id)
    if (!res.ok) {
      const now = await repos.signing.full(id)
      // Nothing went out: no stray draft either, or every retry would add one.
      if (now?.contract.status === 'draft') await deleteContract(ports, now)
      // Otherwise the same request, sent twice at once, got there first.
      if (!now || now.contract.status === 'draft') return no('refused', res.message)
    }
  }
  const made = await repos.signing.full(id)
  return made ? { ok: true, full: made } : no('refused', 'This contract was deleted in the meantime.')
}

// ---------------------------------------------------------------------------
// Contracts that follow a booking
// ---------------------------------------------------------------------------

/** Why a template cannot go out by itself after a booking, or null. */
export function ruleProblem(template: FullContract): string | null {
  const open = openPlaces(template.recipients)
  if (open.some(r => r.email.trim())) return 'Correct the recipient email or select Booking guest.'
  if (open.length !== 1) return 'Leave exactly 1 person without an email in the template. The guest who books fills that place.'
  const filled = { ...template, recipients: template.recipients.map((r) => (r.id === open[0]!.id ? { ...r, name: 'Guest', email: 'guest@example.com' } : r)) }
  return problems(filled)[0] ?? null
}

async function sendForBooking(ports: EnginePorts, bookingId: string, envelopeId: string): Promise<void> {
  const repos = repoOf(ports)
  const now = ports.clock.now()
  const settle = (to: 'sent' | 'stopped' | 'failed', reason = '') => repos.signing.settleBooking(bookingId, 'sending', to, reason, now)
  const booking = await repos.bookings.byId(bookingId)
  if (!booking || booking.status !== 'confirmed') return void (await settle('stopped', 'The meeting was cancelled or moved.'))
  const failed = async (user: User | null, reason: string) => {
    if (!(await settle('failed', reason)) || !user) return
    await tell(ports, user, hostNoteEmail({
      ...brand(ports), title: '', heading: 'A contract was not sent', intro: `The contract for your meeting with ${booking.guestName} could not be sent.`,
      rows: [{ label: 'Reason', value: reason }], url: `${base(ports)}/dashboard/bookings/${encodeURIComponent(bookingId)}`, subject: `Contract for ${booking.guestName} was not sent`,
    }))
  }
  // An earlier run may have got as far as creating it, or even sending it.
  let made = await repos.signing.full(envelopeId)
  if (!made) {
    const rule = await repos.signing.rule(booking.eventTypeId)
    const template = rule && (await repos.signing.full(rule.templateId))
    const user = rule && (await repos.users.byId(rule.userId))
    if (rule && user && !(template && (await repos.signing.mayUseTemplate(template.contract.id, user.id)))) {
      return failed(user, 'The contract template was deleted, or is no longer shared with you. Choose another one for this meeting type.')
    }
    if (!rule || !template || !user) return void (await settle('stopped', 'Turned off for this meeting type.'))
    const problem = ruleProblem(template)
    if (problem) return failed(user, problem)
    await copyContract(ports, template, user, { id: envelopeId, kind: 'contract', bookingId, people: [{ name: booking.guestName.trim(), email: booking.guestEmail }] })
    made = await repos.signing.full(envelopeId)
  }
  if (!made) return
  const user = await repos.users.byId(made.contract.userId)
  if (made.contract.status === 'draft') {
    const res = await sendContract(ports, envelopeId)
    // Someone may have sent this draft by hand in the meantime.
    if (!res.ok && (await repos.signing.full(envelopeId))?.contract.status === 'draft') return failed(user, res.message)
  }
  await settle('sent')
}

async function bookingTasks(ports: EnginePorts, now: number): Promise<void> {
  // One booking's trouble never holds up the others.
  const log = (err: unknown) => console.error('[daybound] a contract after a booking failed', err)
  const repos = repoOf(ports)
  for (const stuck of await repos.signing.stuckBookings(now)) {
    if (stuck.envelopeId && (await repos.signing.claimStuck(stuck.bookingId, now))) await sendForBooking(ports, stuck.bookingId, stuck.envelopeId).catch(log)
  }
  for (const { bookingId, rule } of await repos.signing.dueBookings(now, 25)) {
    // A moved meeting is a new booking: what was sent or stopped for the old one still holds.
    const booking = await repos.bookings.byId(bookingId)
    const before = booking?.rescheduleOf ? await repos.signing.bookingSend(booking.rescheduleOf) : null
    if (before && (before.status === 'sent' || before.status === 'stopped')) {
      await repos.signing.claimBooking({ ...before, bookingId, updatedAt: now })
      if (before.envelopeId) await repos.signing.moveToBooking(before.envelopeId, bookingId)
      continue
    }
    const envelopeId = newId()
    if (await repos.signing.claimBooking({ bookingId, userId: rule.userId, envelopeId, status: 'sending', reason: '', updatedAt: now })) {
      await sendForBooking(ports, bookingId, envelopeId).catch(log)
    }
  }
}

// ---------------------------------------------------------------------------
// Every five minutes
// ---------------------------------------------------------------------------

export async function runSigningTasks(ports: EnginePorts, now: number): Promise<void> {
  const repos = repoOf(ports)
  /** One contract's trouble never holds up the others. */
  const each = async <T>(items: T[], run: (item: T) => Promise<unknown>) => {
    for (const item of items) await run(item).catch((err) => console.error('[daybound] a contract task failed', err))
  }

  await each(await repos.signing.dueIds('expired', now), async (id) => {
    const full = await repos.signing.full(id)
    if (!full || !(await repos.signing.close(id, 'expired', 'The deadline passed.', { at: now, kind: 'expired' }))) return
    const sender = await repos.users.byId(full.contract.userId)
    if (!sender) return
    const late = full.recipients.filter((r) => acts(r) && r.status !== 'done').map((r) => r.name)
    await tell(ports, sender, hostNoteEmail({
      ...brand(ports), title: full.contract.title, heading: 'Deadline passed', intro: `"${full.contract.title}" was not signed in time and is closed.`,
      rows: [{ label: 'Not signed by', value: late.join(', ') }], url: contractUrl(ports, id), subject: `Not signed in time: "${full.contract.title}"`,
    }))
    await tellClosed(ports, full, sender, 'The deadline passed.')
  })

  await each(await repos.signing.dueIds('scheduled', now), (id) => sendScheduled(ports, id, now))

  await bookingTasks(ports, now).catch((err) => console.error('[daybound] contracts after bookings failed', err))
  await each(await repos.signing.dueIds('stalled', now), (id) => advance(ports, id))
  await each(await repos.signing.dueIds('stuck', now), async (id) => {
    if (await repos.signing.retrySealing(id, now)) await ports.queue.send({ kind: 'sign.seal', envelopeId: id })
  })
  await each(await repos.signing.dueIds('untold', now), (id) => tellCompleted(ports, id))
  await each(await repos.signing.reminderIds(now, MAX_REMINDERS), async (id) => {
    const full = await repos.signing.full(id)
    if (full?.contract.remindDays) await remind(ports, id, now - full.contract.remindDays * DAY, 'Automatic', true)
  })
  await each(await repos.signing.uploadsToDelete(now, 50), async (u) => {
    // The file first: a row that says "deleted" must be true.
    await ports.blobStorage.delete(u.blobKey)
    await repos.signing.uploadDeleted(u, { at: now, kind: 'upload_deleted' })
  })
  // Their files are listed for removal in the same transaction, and go in the next step.
  await each(await repos.signing.outdatedIds(now, 50), (id) => repos.signing.removeOutdated(id, now))
  await each(await repos.signing.trash(now, 200), async (t) => {
    try {
      if (!t.used) await ports.blobStorage.delete(t.key)
    } catch (err) {
      await repos.signing.postponeTrash(t.id, now + 3_600_000)
      throw err
    }
    await repos.signing.untrash(t.id)
  })
}

/** The host's "do not send it" for one meeting. False when it is already out or on its way. */
export async function stopBooking(ports: EnginePorts, bookingId: string, user: User): Promise<boolean> {
  return repoOf(ports).signing.claimBooking({ bookingId, userId: user.id, envelopeId: null, status: 'stopped', reason: '', updatedAt: ports.clock.now() })
}

/** Undo that, or try a failed one again. Sends now when its time has passed. */
export async function resumeBooking(ports: EnginePorts, bookingId: string): Promise<void> {
  const repos = repoOf(ports)
  const booking = await repos.bookings.byId(bookingId)
  const rule = booking && (await repos.signing.rule(booking.eventTypeId))
  await repos.signing.clearBooking(bookingId)
  if (!booking || !rule) return
  const now = ports.clock.now()
  if (rule.timing === 'after' && booking.endUtc > now) return
  const envelopeId = newId()
  if (await repos.signing.claimBooking({ bookingId, userId: rule.userId, envelopeId, status: 'sending', reason: '', updatedAt: now })) await sendForBooking(ports, bookingId, envelopeId)
}
