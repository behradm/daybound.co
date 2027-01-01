/**
 * Contracts: the rules, free of storage and HTTP.
 *
 * A contract holds PDFs, the people who act on them, and fields placed on the
 * pages. Field positions are fractions of the page AS SHOWN (after the PDF's
 * own rotation and cropping), measured from the top left, so the editor, the
 * signing page and the sealed PDF agree without knowing each other's units.
 */

import type { Crypto } from '../../ports.js'
import { isValidEmail } from './booking-service.js'

export type ContractKind = 'contract' | 'template'
export type ContractStatus = 'draft' | 'scheduled' | 'sent' | 'sealing' | 'completed' | 'declined' | 'voided' | 'expired'
export type RecipientRole = 'signer' | 'approver' | 'copy'
export type RecipientAuth = 'none' | 'code' | 'email'
export type RecipientStatus = 'waiting' | 'notified' | 'viewed' | 'done' | 'declined'
export type SignatureMethod = 'typed' | 'drawn' | 'uploaded'

export const FIELD_KINDS = ['signature', 'initials', 'date', 'name', 'email', 'text', 'number', 'checkbox', 'radio', 'dropdown'] as const
export type FieldKind = (typeof FIELD_KINDS)[number]
/** Filled in by Daybound, never by the signer. */
const AUTO_KINDS: ReadonlySet<FieldKind> = new Set(['date', 'name', 'email'])

export interface ContractField {
  id: string
  documentId: string
  recipientId: string
  kind: FieldKind
  page: number
  x: number
  y: number
  w: number
  h: number
  required: boolean
  label: string
  /** Checkboxes or radio buttons that belong together. */
  group: string
  options: string[]
}

/** A file asked from a signer, after they have signed. */
export interface UploadRequest {
  id: string
  recipientId: string
  label: string
  required: boolean
}

export interface Contract {
  id: string
  userId: string
  kind: ContractKind
  status: ContractStatus
  title: string
  message: string
  ordered: boolean
  remindDays: number | null
  deadlineDays: number | null
  paymentUrl: string
  fields: ContractField[]
  uploads: UploadRequest[]
  uploadKeepDays: number
  templateId: string | null
  /** On a template: the team that may use it too. */
  teamId: string | null
  bookingId: string | null
  sendAt: number | null
  sentAt: number | null
  expiresAt: number | null
  finishedAt: number | null
  reason: string
  certificateKey: string | null
  certificateSha: string | null
  revision: number
  createdAt: number
  updatedAt: number
}

export interface ContractDocument {
  id: string
  envelopeId: string
  position: number
  name: string
  /** Width and height of each page as shown, in points. */
  pages: Array<[number, number]>
  size: number
  sourceKey: string
  sourceSha: string
  sealedKey: string | null
  sealedSha: string | null
}

export interface Recipient {
  id: string
  envelopeId: string
  position: number
  role: RecipientRole
  name: string
  email: string
  auth: RecipientAuth
  accessHash: string | null
  linkVersion: number
  status: RecipientStatus
  notifiedAt: number | null
  viewedAt: number | null
  doneAt: number | null
  remindedAt: number | null
  reminders: number
  values: Record<string, string>
  signatureKey: string | null
  initialsKey: string | null
  method: SignatureMethod | null
  consent: string | null
  ip: string | null
  userAgent: string | null
  verifiedBy: 'link' | 'code' | 'email' | null
}

export interface SignerUpload {
  id: string
  envelopeId: string
  recipientId: string
  requestId: string
  fileName: string
  contentType: string
  size: number
  blobKey: string
  uploadedAt: number
  deleteAt: number
  deletedAt: number | null
}

export type ContractEventKind =
  | 'created' | 'scheduled' | 'sent' | 'notified' | 'viewed' | 'code_sent' | 'code_ok' | 'signed' | 'approved' | 'declined' | 'corrected'
  | 'reminded' | 'uploaded' | 'upload_opened' | 'upload_deleted' | 'completed' | 'voided' | 'expired'
  // A scheduled contract: changed before it went out, given a new time, or kept back at its time.
  | 'edited' | 'rescheduled' | 'held'

export interface ContractEvent {
  at: number
  kind: ContractEventKind
  actor: string
  detail: string
  ip: string
}

export interface ContractRule {
  eventTypeId: string
  userId: string
  templateId: string
  timing: 'booked' | 'after'
  enabledAt: number
}

export interface BookingSend {
  bookingId: string
  userId: string
  envelopeId: string | null
  status: 'sending' | 'sent' | 'stopped' | 'failed'
  reason: string
  updatedAt: number
}

/** "Delete my finished contracts after this long." */
export interface DeletionRule {
  days: number | null
  setAt: number
}

/** A contract with everything that hangs off it. */
export interface FullContract {
  contract: Contract
  documents: ContractDocument[]
  recipients: Recipient[]
}

export const MAX_DOCUMENTS = 5
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024
export const MAX_PAGES = 100
export const MAX_RECIPIENTS = 25
export const MAX_FIELDS = 300
export const MAX_UPLOAD_REQUESTS = 10
export const MAX_SIGNER_FILE_BYTES = 10 * 1024 * 1024
export const MAX_SIGNATURE_BYTES = 300 * 1024
export const MAX_REMINDERS = 10
export const CODE_TTL_MS = 15 * 60_000
export const CODE_ATTEMPTS = 5
export const UPLOAD_KEEP_CHOICES = [7, 30, 90, 365]
/** Finished contracts can delete themselves after this many days. */
export const DELETE_AFTER_CHOICES = [90, 365, 730, 1095, 2190, 3650]
/** After the rule changes nothing is deleted for this long, so a wrong choice can be undone. */
export const DELETION_GRACE_MS = 7 * 86_400_000
const CLOSED: ReadonlySet<ContractStatus> = new Set(['completed', 'declined', 'voided', 'expired'])

export const deleteAfterText = (days: number): string => (days < 365 ? `${days} days` : days === 365 ? '1 year' : `${Math.round(days / 365)} years`)

/** When this contract deletes itself, or null. */
export function deletionDate(c: Pick<Contract, 'kind' | 'status' | 'finishedAt'>, rule: DeletionRule | null): number | null {
  if (!rule?.days || c.kind !== 'contract' || !CLOSED.has(c.status) || c.finishedAt === null) return null
  return Math.max(c.finishedAt + rule.days * 86_400_000, rule.setAt + DELETION_GRACE_MS)
}

/** What a signer agrees to. Stored with the signature word for word, so changing it here never changes what someone agreed to. */
export const CONSENT_TEXT = 'I agree to sign these documents electronically, and that my electronic signature counts as my signature.'
export const APPROVE_TEXT = 'I have read these documents and approve them.'
/** Added when others fill in fields too: the page shows what they filled in, and marks what is still open. */
export const OTHERS_TEXT = 'I agree that other people fill in the fields marked for them, also after I sign.'

/** The exact sentence this person agrees to: shown on the page, stored with the signature. */
export const consentText = (full: FullContract, me: Recipient): string =>
  [me.role === 'approver' ? APPROVE_TEXT : CONSENT_TEXT, ...(full.contract.fields.some((f) => f.recipientId !== me.id) ? [OTHERS_TEXT] : [])].join(' ')

const OPEN: ReadonlySet<ContractStatus> = new Set(['sent'])
export const isOpen = (c: Contract): boolean => OPEN.has(c.status)
/** Nothing has gone out yet: a draft, or a contract waiting for its time. */
export const isEditable = (c: Pick<Contract, 'status'>): boolean => c.status === 'draft' || c.status === 'scheduled'
/** Its time came and it could not go out. It waits, with the reason, for the sender. */
export const isHeld = (c: Pick<Contract, 'status' | 'reason'>): boolean => c.status === 'scheduled' && c.reason !== ''
/** A scheduled contract does not go out this soon after its sender's last change: they may be in the middle of one. */
export const EDIT_QUIET_MS = 600_000
/** Longest edit session that counts as one line in the trail. */
export const EDIT_SESSION_MS = 3_600_000

/** A send time as the trail keeps it: plain in the certificate, a time again for the page. */
export const sendTimeText = (at: number): string => `${new Date(at).toISOString().slice(0, 16).replace('T', ' ')} UTC`
export function sendTimeOf(detail: string): number | null {
  const m = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d) UTC$/.exec(detail)
  const at = m ? Date.parse(`${m[1]}T${m[2]}:00Z`) : NaN
  return Number.isFinite(at) ? at : null
}
/** Why a contract cannot be sent at this time, or null. */
export const sendTimeProblem = (sendAt: number, now: number): string | null =>
  !(sendAt > now) || sendAt > now + 366 * 86_400_000 ? 'Choose a time in the next 12 months.' : null
export const acts = (r: Pick<Recipient, 'role'>): boolean => r.role !== 'copy'

export const newId = (): string => crypto.randomUUID().replace(/-/g, '').slice(0, 24)

/** Blob keys carry a random part, so a key is never written twice with different content. */
export const blobKey = (envelopeId: string, what: string): string => `sign/${envelopeId}/${what}-${newId()}`

// ---------------------------------------------------------------------------
// Text the sealed PDF can print
// ---------------------------------------------------------------------------

const PRINTABLE: ReadonlyArray<readonly [number, number]> = [
  [0x20, 0x7e], [0xa0, 0x24f], [0x259, 0x259], [0x2bb, 0x2bc], [0x2c6, 0x2dd], [0x300, 0x304], [0x306, 0x30c], [0x323, 0x323],
  [0x370, 0x3ff], [0x400, 0x45f], [0x490, 0x491], [0x4d0, 0x4ff], [0x1e00, 0x1eff], [0x2010, 0x2027], [0x2030, 0x203a],
  [0x20a0, 0x20bf], [0x2116, 0x2116], [0x2122, 0x2122], [0x2212, 0x2212],
]

/** One line, composed letters, no control characters. */
export const cleanLine = (value: unknown, max: number): string =>
  // eslint-disable-next-line no-control-regex
  String(value ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)

/** Characters the sealed PDF's font does not have. Refused up front: a contract must never carry a box where a letter was. */
export function unprintable(value: string): string[] {
  const bad = new Set<string>()
  for (const ch of value) {
    const code = ch.codePointAt(0)!
    if (!PRINTABLE.some(([a, b]) => code >= a && code <= b)) bad.add(ch)
  }
  return [...bad]
}

export const LETTERS_MESSAGE = 'Use Latin, Greek or Cyrillic letters. Other alphabets and emoji cannot be printed on the signed PDF yet.'

/** How much typed text fits a field while staying readable (6 pt). */
export function maxChars(field: Pick<ContractField, 'w' | 'h' | 'kind'>, page: readonly [number, number]): number {
  const perLine = Math.floor((field.w * page[0]) / 3.3)
  const lines = Math.max(1, Math.floor((field.h * page[1]) / 7.5))
  return Math.max(3, Math.min(1000, Math.floor(perLine * lines * (lines > 1 ? 0.85 : 1))))
}

// ---------------------------------------------------------------------------
// Payment link
// ---------------------------------------------------------------------------

const PAYMENT_HOSTS = [/^(?:[a-z0-9-]+\.)*stripe\.com$/, /^(?:[a-z0-9-]+\.)*paypal\.com$/, /^(?:www\.)?paypal\.me$/]

/** A Stripe or PayPal address, or null. */
export function paymentLink(raw: string): string | null {
  try {
    const url = new URL(raw.trim())
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
    return PAYMENT_HOSTS.some((h) => h.test(url.hostname)) ? url.href.slice(0, 1000) : null
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// The editor's draft
// ---------------------------------------------------------------------------

export interface DraftRecipient {
  id: string
  role: RecipientRole
  name: string
  email: string
  auth: RecipientAuth
  accessHash: string | null
}

export interface DraftContent {
  title: string
  message: string
  ordered: boolean
  remindDays: number | null
  deadlineDays: number | null
  paymentUrl: string
  uploadKeepDays: number
  recipients: DraftRecipient[]
  fields: ContractField[]
  uploads: UploadRequest[]
}

export type DraftResult =
  | { ok: true; draft: DraftContent; ids: Record<string, string>; codes: Record<string, string> }
  | { ok: false; message: string }

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(obj) : [])
const days = (v: unknown, max: number): number | null => {
  const n = Math.floor(Number(v))
  return Number.isFinite(n) && n >= 1 ? Math.min(n, max) : null
}

/**
 * The editor's JSON, checked. Ids the contract does not already hold are
 * replaced with fresh ones (`ids` maps old to new): a recipient's id is half
 * of their signing link, so a browser never gets to choose one.
 * `codes` holds access codes typed just now, in the clear, for the caller to hash.
 */
export function readDraft(raw: unknown, current: FullContract): DraftResult {
  const o = obj(raw)
  const no = (message: string): DraftResult => ({ ok: false, message })
  const ids: Record<string, string> = {}
  const codes: Record<string, string> = {}
  const known = new Map(current.recipients.map((r) => [r.id, r]))
  const docs = new Map(current.documents.map((d) => [d.id, d]))

  const title = cleanLine(o['title'], 150)
  if (!title) return no('Give the contract a title.')
  if (unprintable(title).length) return no(`Title: ${LETTERS_MESSAGE}`)

  const rawRecipients = list(o['recipients'])
  if (rawRecipients.length > MAX_RECIPIENTS) return no(`Add up to ${MAX_RECIPIENTS} people.`)
  const recipients: DraftRecipient[] = []
  for (const r of rawRecipients) {
    const given = String(r['id'] ?? '')
    const before = known.get(given)
    const id = before?.id ?? newId()
    if (ids[given]) return no('Two people share an id. Reload the page.')
    ids[given] = id
    const role = r['role'] === 'approver' || r['role'] === 'copy' ? r['role'] : 'signer'
    const auth: RecipientAuth = role === 'copy' ? 'none' : r['auth'] === 'code' || r['auth'] === 'email' ? r['auth'] : 'none'
    const name = cleanLine(r['name'], 100)
    if (unprintable(name).length) return no(`${name}: ${LETTERS_MESSAGE}`)
    const code = String(r['accessCode'] ?? '').trim()
    if (auth === 'code' && code) {
      if (code.length < 4 || code.length > 40) return no('An access code has 4 to 40 characters.')
      codes[id] = code
    }
    recipients.push({ id, role, name, email: cleanLine(r['email'], 254).toLowerCase(), auth, accessHash: auth === 'code' ? before?.accessHash ?? null : null })
  }
  const roleOf = new Map(recipients.map((r) => [r.id, r.role]))

  const rawFields = list(o['fields'])
  if (rawFields.length > MAX_FIELDS) return no(`Place up to ${MAX_FIELDS} fields.`)
  const fields: ContractField[] = []
  const fieldIds = new Set<string>()
  for (const f of rawFields) {
    const recipientId = ids[String(f['recipientId'] ?? '')] ?? ''
    const doc = docs.get(String(f['documentId'] ?? ''))
    const page = Number(f['page'])
    const kind = FIELD_KINDS.find((k) => k === f['kind'])
    // A field of a removed person or document goes with them.
    if (!doc || !kind || !roleOf.has(recipientId) || roleOf.get(recipientId) === 'copy') continue
    if (!Number.isInteger(page) || page < 0 || page >= doc.pages.length) continue
    if (roleOf.get(recipientId) === 'approver' && (kind === 'signature' || kind === 'initials')) continue
    const n = (k: string) => Math.max(0, Math.min(1, Number(f[k]) || 0))
    const w = Math.max(0.005, n('w'))
    const h = Math.max(0.005, n('h'))
    const label = cleanLine(f['label'], 80)
    const options = (Array.isArray(f['options']) ? f['options'] : []).map((v) => cleanLine(v, 80)).filter(Boolean).slice(0, 30)
    if (unprintable(options.join('')).length) return no(`Dropdown choices: ${LETTERS_MESSAGE}`)
    const givenId = String(f['id'] ?? '')
    const id = /^[a-z0-9]{8,32}$/.test(givenId) && !fieldIds.has(givenId) ? givenId : newId()
    fieldIds.add(id)
    fields.push({
      id, documentId: doc.id, recipientId, kind, page,
      x: Math.min(n('x'), 1 - w), y: Math.min(n('y'), 1 - h), w, h,
      required: AUTO_KINDS.has(kind) || kind === 'signature' || kind === 'initials' || f['required'] !== false,
      label,
      group: kind === 'checkbox' || kind === 'radio' ? cleanLine(f['group'], 40) : '',
      options: kind === 'dropdown' ? [...new Set(options)] : [],
    })
  }

  const uploads: UploadRequest[] = []
  for (const u of list(o['uploads']).slice(0, MAX_UPLOAD_REQUESTS)) {
    const recipientId = ids[String(u['recipientId'] ?? '')] ?? ''
    const label = cleanLine(u['label'], 80)
    if (!label || !roleOf.has(recipientId) || roleOf.get(recipientId) === 'copy') continue
    const givenId = String(u['id'] ?? '')
    uploads.push({ id: /^[a-z0-9]{8,32}$/.test(givenId) && !uploads.some((x) => x.id === givenId) ? givenId : newId(), recipientId, label, required: u['required'] !== false })
  }

  const payment = String(o['paymentUrl'] ?? '').trim()
  const paymentUrl = payment ? paymentLink(payment) : ''
  if (paymentUrl === null) return no('The payment link must be a Stripe or PayPal address, like https://buy.stripe.com/… or https://paypal.me/…')
  const keep = Number(o['uploadKeepDays'])
  return {
    ok: true,
    ids,
    codes,
    draft: {
      title,
      message: String(o['message'] ?? '').replace(/\r\n?/g, '\n').trim().slice(0, 1000),
      ordered: o['ordered'] === true,
      remindDays: days(o['remindDays'], 30),
      deadlineDays: days(o['deadlineDays'], 365),
      paymentUrl,
      uploadKeepDays: UPLOAD_KEEP_CHOICES.includes(keep) ? keep : 30,
      recipients,
      fields,
      uploads,
    },
  }
}

/** True when saving `draft` would change nothing: the editor also saves on its way to Review. */
export function sameDraft(current: FullContract, draft: DraftContent): boolean {
  const c = current.contract
  const settings = (x: Pick<Contract, 'title' | 'message' | 'ordered' | 'remindDays' | 'deadlineDays' | 'paymentUrl' | 'uploadKeepDays' | 'fields' | 'uploads'>) =>
    [x.title, x.message, x.ordered, x.remindDays, x.deadlineDays, x.paymentUrl, x.uploadKeepDays, x.fields, x.uploads]
  const people = (list: DraftRecipient[]) => list.map((r) => [r.id, r.role, r.name, r.email, r.auth, r.accessHash])
  return JSON.stringify([settings(c), people(current.recipients)]) === JSON.stringify([settings(draft), people(draft.recipients)])
}

/** Why this cannot go out yet; empty when it can. A template may leave names and emails open. */
export function problems(full: FullContract, opts: { template?: boolean } = {}): string[] {
  const { contract: c, documents, recipients } = full
  const out: string[] = []
  if (documents.length === 0) out.push('Add a PDF.')
  const acting = recipients.filter(acts)
  if (!acting.some((r) => r.role === 'signer')) out.push('Add at least 1 person who signs.')
  recipients.forEach((r, i) => {
    const who = r.name || r.email || `Person ${i + 1}`
    if (!opts.template) {
      if (!r.name) out.push(`${who}: add a name.`)
      if (!isValidEmail(r.email)) out.push(`${who}: add a valid email address.`)
      if (unprintable(r.name).length) out.push(`${who}: ${LETTERS_MESSAGE}`)
    } else if (r.email && !isValidEmail(r.email)) out.push(`${who}: that email address is not valid.`)
    if (r.role === 'signer' && !c.fields.some((f) => f.recipientId === r.id && f.kind === 'signature')) out.push(`${who}: place a signature field.`)
    if (r.auth === 'code' && !r.accessHash) out.push(`${who}: set an access code.`)
  })
  for (const f of c.fields) {
    if (f.kind === 'dropdown' && f.options.length < 2) out.push(`Page ${f.page + 1}: a dropdown needs at least 2 choices.`)
    if (f.kind === 'radio' && c.fields.filter((g) => sameGroup(f, g)).length < 2) out.push(`Page ${f.page + 1}: a single-choice group needs at least 2 buttons.`)
  }
  return [...new Set(out)]
}

/** People a template leaves open: they are filled in when it is used. */
export const openPlaces = (recipients: Recipient[]): Recipient[] => recipients.filter((r) => !isValidEmail(r.email))

const sameGroup = (a: ContractField, b: ContractField): boolean =>
  a.kind === b.kind && a.recipientId === b.recipientId && a.group !== '' && a.group === b.group

/** The people whose turn it is: everyone who acts, or with an order only the first still to act. */
export function currentTurn(c: Contract, recipients: Recipient[]): Recipient[] {
  if (c.status !== 'sent') return []
  const waiting = recipients.filter((r) => acts(r) && r.status !== 'done' && r.status !== 'declined').sort((a, b) => a.position - b.position)
  return c.ordered ? waiting.slice(0, 1) : waiting
}

// ---------------------------------------------------------------------------
// What a signer submits
// ---------------------------------------------------------------------------

export type SubmissionResult =
  | { ok: true; values: Record<string, string>; needsSignature: boolean; needsInitials: boolean }
  | { ok: false; message: string; fieldId?: string }

/** The day in words, so 03/04 never means two dates. */
export function signingDate(now: number, tz: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'long', year: 'numeric' }).format(now)
}

/** Only this person's fields count, whatever the browser sent. */
export function readSubmission(full: FullContract, me: Recipient, raw: unknown, now: number, tz: string): SubmissionResult {
  const input = obj(raw)
  const mine = full.contract.fields.filter((f) => f.recipientId === me.id)
  const pages = new Map(full.documents.map((d) => [d.id, d.pages]))
  const values: Record<string, string> = {}
  const missing = (f: ContractField): SubmissionResult => ({ ok: false, message: `Fill in ${f.label ? `"${f.label}"` : 'every required field'} on page ${f.page + 1}.`, fieldId: f.id })

  for (const f of mine) {
    const given = typeof input[f.id] === 'string' ? (input[f.id] as string) : ''
    switch (f.kind) {
      case 'signature':
      case 'initials':
        break
      case 'name':
        values[f.id] = me.name
        break
      case 'email':
        values[f.id] = me.email
        break
      case 'date':
        values[f.id] = signingDate(now, tz)
        break
      case 'checkbox':
      case 'radio':
        if (given === 'on') values[f.id] = 'on'
        break
      case 'dropdown':
        if (f.options.includes(given)) values[f.id] = given
        else if (f.required) return missing(f)
        break
      case 'number':
      case 'text': {
        const text = cleanLine(given, 2000)
        if (!text) {
          if (f.required) return missing(f)
          break
        }
        if (f.kind === 'number' && !/^-?\d[\d .,'’]*$/.test(text)) return { ok: false, message: `Enter a number on page ${f.page + 1}.`, fieldId: f.id }
        if (unprintable(text).length) return { ok: false, message: LETTERS_MESSAGE, fieldId: f.id }
        const max = maxChars(f, pages.get(f.documentId)![f.page]!)
        if (text.length > max) return { ok: false, message: `Shorten the text on page ${f.page + 1} to ${max} characters, so it fits the box.`, fieldId: f.id }
        values[f.id] = text
        break
      }
    }
  }
  for (const f of mine) {
    if (f.kind !== 'checkbox' && f.kind !== 'radio') continue
    const group = f.group ? mine.filter((g) => sameGroup(f, g)) : [f]
    const on = group.filter((g) => values[g.id] === 'on').length
    if (f.kind === 'radio' && on > 1) return { ok: false, message: `Choose only 1 option on page ${f.page + 1}.`, fieldId: f.id }
    if (group.some((g) => g.required) && on === 0) return missing(f)
  }
  return {
    ok: true,
    values,
    needsSignature: mine.some((f) => f.kind === 'signature'),
    needsInitials: mine.some((f) => f.kind === 'initials'),
  }
}

/** Width and height of a PNG, or null when the bytes are not a sane one. */
export function pngSize(b: Uint8Array): [number, number] | null {
  const head = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (b.length < 45 || b.length > MAX_SIGNATURE_BYTES || head.some((v, i) => b[i] !== v)) return null
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const w = view.getUint32(16)
  const h = view.getUint32(20)
  return w >= 1 && h >= 1 && w <= 2000 && h <= 1000 ? [w, h] : null
}

/** What an uploaded file really is, from its first bytes. Only these are accepted. */
export function signerFileType(b: Uint8Array): { type: string; ext: string } | null {
  const starts = (...v: number[]) => v.every((x, i) => b[i] === x)
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return { type: 'application/pdf', ext: 'pdf' }
  if (starts(0x89, 0x50, 0x4e, 0x47)) return { type: 'image/png', ext: 'png' }
  if (starts(0xff, 0xd8, 0xff)) return { type: 'image/jpeg', ext: 'jpg' }
  return null
}

/** Safe in a header and on every file system. */
export function fileName(name: string, ext: string): string {
  const base = name.normalize('NFKD').replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[^A-Za-z0-9 ._-]+/g, '').replace(/\s+/g, ' ').replace(/^[ .]+/, '').trim().slice(0, 80)
  return `${base || 'document'}.${ext}`
}

// ---------------------------------------------------------------------------
// Links, codes and proof
// ---------------------------------------------------------------------------

const linkPayload = (r: Pick<Recipient, 'id' | 'linkVersion'>) => `sign-link|${r.id}|${r.linkVersion}`
const passPayload = (r: Pick<Recipient, 'id' | 'linkVersion'>, until: number) => `sign-pass|${r.id}|${r.linkVersion}|${until}`

/** The secret part of a signing address. Derived, so a reminder can repeat it without anything secret being stored. */
export const linkToken = async (c: Crypto, r: Pick<Recipient, 'id' | 'linkVersion'>): Promise<string> => `${r.id}.${await c.sign(linkPayload(r))}`

export const tokenRecipientId = (token: string): string | null => /^([a-z0-9]{24})\.[A-Za-z0-9_-]{20,100}$/.exec(token)?.[1] ?? null

export const tokenValid = (c: Crypto, r: Recipient, token: string): Promise<boolean> => c.verify(linkPayload(r), token.slice(token.indexOf('.') + 1))

/** Proof that this browser gave the right code, for this link, until a set time. */
export const passToken = async (c: Crypto, r: Recipient, until: number): Promise<string> => `${until}.${await c.sign(passPayload(r, until))}`

export async function passValid(c: Crypto, r: Recipient, token: string | undefined, now: number): Promise<boolean> {
  const m = /^(\d{10,16})\.([A-Za-z0-9_-]{20,100})$/.exec(token ?? '')
  return !!m && Number(m[1]) > now && (await c.verify(passPayload(r, Number(m[1])), m[2]!))
}

/** Signed before hashing: a short code behind a bare hash falls to a database dump in a second. */
export const accessCodeHash = async (c: Crypto, code: string): Promise<string> => c.hash(await c.sign(`sign-access|${code.trim()}`))
export const oneTimeCodeHash = async (c: Crypto, recipientId: string, code: string): Promise<string> =>
  c.hash(await c.sign(`sign-code|${recipientId}|${code.trim()}`))

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer))
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('')
}
