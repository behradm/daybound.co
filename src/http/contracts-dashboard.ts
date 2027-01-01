/**
 * Contracts in the dashboard: list, editor, one contract, and the setting
 * that sends a contract after a booking. The work itself is in
 * adapters/signing.ts.
 */

import type { Context, MiddlewareHandler } from 'hono'
import { signedDownload } from './contract-download.js'
import type { EnginePorts } from '../ports.js'
import type { App, Vars } from './dashboard-routes.js'
import {
  DELETE_AFTER_CHOICES, DELETION_GRACE_MS, MAX_DOCUMENTS, MAX_DOCUMENT_BYTES, accessCodeHash, blobKey, cleanLine, currentTurn, deletionDate, fileName, isEditable, newId, problems, readDraft, sameDraft,
  sha256Hex, unprintable,
  type ContractDocument, type FullContract,
} from '../core/domain/signing.js'
import {
  copyContract, correctRecipient, deleteContract, dropFiles, remind, rescheduleContract, resumeBooking, ruleProblem, scheduleContract, sendContract, signingUrl, stopBooking, storeFile, voidContract,
} from '../adapters/signing.js'
import type { Booking, EventType, Team, User } from '../core/domain/types.js'
import { localTimeToInstant } from '../core/time/zone.js'
import { MAX_CONTRACT_REQUEST_BYTES } from './abuse-limits.js'
import { capUndeclaredBody } from './look-routes.js'
import { pdf } from './signing-routes.js'
import { contractEditorPage, contractPage, contractsPage, sharedTemplatePage, type BookingContractData, type EventContractData } from './pages/signing.js'

type Env = Record<string, unknown>
type Ctx = Context<{ Bindings: Env; Variables: Vars }>

export interface ContractDashboardDeps {
  ports: EnginePorts
  requireSession: MiddlewareHandler<{ Bindings: Env; Variables: Vars }>
  csrfOk(c: Ctx, form: FormData): Promise<boolean>
  csrfRejected(c: Ctx): Response | Promise<Response>
  advanceBookmark(c: Ctx): Promise<void>
  notFound(c: Ctx): Response | Promise<Response>
  /** An event type this user may edit, or null. */
  editableEventType(c: Ctx, id?: string): Promise<EventType | null>
  /** A booking this user may see, or null. */
  visibleBooking(c: Ctx): Promise<Booking | null>
}

export const PDF_TOO_LARGE = 'That PDF is larger than 10 MB. Make a smaller copy and try again.'
/** The upload forms the dashboard's general size limit must let through. */
export const isContractUpload = (path: string): boolean => /^\/dashboard\/contracts(?:\/[a-z0-9]+\/documents(?:\/replace)?)?$/.test(path)

/** The event editor only receives availability, never a shared template's recipient data. */
export async function templateChoices(c: Ctx, userId: string) {
  return (await c.get('repos').signing.templateOptions(userId)).map((full) => ({
    id: full.contract.id, title: full.contract.title, shared: full.contract.userId !== userId,
    problem: ruleProblem(full), revision: full.contract.revision, guestRole: full.recipients.find(r => !r.email)?.role,
  }))
}

const eventRef = (id: unknown) => typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id) ? id : ''

export function mountContractDashboard(app: App, deps: ContractDashboardDeps): void {
  const { ports, requireSession, csrfOk, csrfRejected, advanceBookmark, notFound } = deps
  const chrome = (c: Ctx) => ({
    brandName: ports.config.brandName, user: c.get('user'), csrf: c.get('csrf'), emailDelivery: ports.config.emailDelivery,
    ...(ports.config.emailProblem ? { emailProblem: ports.config.emailProblem } : {}),
  })
  const ready = () => ports.seal !== undefined
  const json = (c: Ctx, body: Record<string, unknown>, status: 200 | 400 | 409 = 200) => c.json(body, status)

  const own = async (c: Ctx): Promise<FullContract | null> => {
    const id = c.req.param('id') ?? ''
    const full = /^[a-z0-9]{24}$/.test(id) ? await c.get('repos').signing.full(id) : null
    return full?.contract.userId === c.get('user').id ? full : null
  }

  /** Their own, or a template a teammate shares with them: to look at and to copy, not to change. */
  const usable = async (c: Ctx): Promise<FullContract | null> => {
    const mine = await own(c)
    if (mine) return mine
    const id = c.req.param('id') ?? ''
    return /^[a-z0-9]{24}$/.test(id) && (await c.get('repos').signing.mayUseTemplate(id, c.get('user').id)) ? c.get('repos').signing.full(id) : null
  }
  const teamsOf = async (c: Ctx): Promise<Team[]> => {
    const { teams } = c.get('repos')
    const found = await Promise.all((await teams.memberships(c.get('user').id)).map((m) => teams.byId(m.teamId)))
    return found.filter((t): t is Team => t !== null)
  }

  /** Session, CSRF, and the contract is theirs. */
  const post = (path: string, run: (c: Ctx, full: FullContract, form: FormData) => Promise<Response>, find = own) =>
    app.post(`/dashboard/contracts/:id/${path}`, requireSession, async (c) => {
      const form = await c.req.formData()
      if (!(await csrfOk(c, form))) return csrfRejected(c)
      const full = await find(c)
      if (!full) return notFound(c)
      const res = await run(c, full, form)
      await advanceBookmark(c)
      return res
    })
  const to = (c: Ctx, full: FullContract | string, note = '') => c.redirect(`/dashboard/contracts/${typeof full === 'string' ? full : full.contract.id}${note ? `?note=${note}` : ''}`, 303)

  async function list(c: Ctx, tab: 'contract' | 'template', extra: { error?: string; notice?: string; eventDraft?: string } = {}, status: 200 | 400 | 429 = 200) {
    const { signing } = c.get('repos')
    const me = c.get('user').id
    const eventDraft = tab === 'template' ? extra.eventDraft || eventRef(c.req.query('eventDraft')) : ''
    if (eventDraft || c.req.query('new') === '1') {
      return c.html(contractsPage({ ...chrome(c), tab, items: [], ready: ready(), ...extra, eventDraft, uploadOnly: true }), status)
    }
    if (tab === 'template') {
      const [items, shared, teams, links] = await Promise.all([
        signing.listForUser(me, tab, 200), signing.sharedTemplates(me, 200), teamsOf(c), signing.templateLinks(me),
      ])
      const connected = links.find(l => l.eventId === c.req.query('connected'))
      const notice = connected ? `${connected.templateTitle} connected to ${connected.title}. It will be sent ${connected.timing === 'booked' ? 'when guests book' : 'after the meeting'}.` : ''
      return c.html(contractsPage({ ...chrome(c), tab, items, shared, teams, links, ready: ready(), notice, ...extra }), status)
    }
    const [items, rule] = await Promise.all([signing.listForUser(me, tab, 200), signing.deletionRule(me)])
    // Older than the rule allows already: these go on the first day it works.
    const start = rule?.days ? rule.setAt + DELETION_GRACE_MS : 0
    const soon = rule?.days && start > ports.clock.now() ? { at: start, count: await signing.closedBefore(me, start - rule.days * 86_400_000) } : null
    return c.html(contractsPage({ ...chrome(c), tab, items, rule, soon, ready: ready(), ...extra }), status)
  }

  /** The uploaded PDF, checked and stored, or why not. */
  async function storePdf(c: Ctx, form: FormData, envelopeId: string): Promise<ContractDocument | string> {
    const file = form.get('file') as unknown
    if (!(file instanceof File) || file.size === 0) return 'Choose a PDF first.'
    if (file.size > MAX_DOCUMENT_BYTES) return PDF_TOO_LARGE
    const limit = await ports.rateLimiter.check('sign_document:user', c.get('user').id, 60, 3600)
    if (!limit.allowed) return 'Too many uploads. Try again in an hour.'
    const { inspectPdf } = await import('../core/signing/pdf.js')
    const seen = await inspectPdf(new Uint8Array(await file.arrayBuffer()))
    if (!seen.ok) return seen.message
    const key = blobKey(envelopeId, 'source')
    await storeFile(ports, key, seen.bytes, 'application/pdf')
    return {
      id: newId(), envelopeId, position: 0, name: cleanLine(file.name.replace(/\.pdf$/i, ''), 100) || 'Document', pages: seen.pages, size: seen.bytes.length,
      sourceKey: key, sourceSha: await sha256Hex(seen.bytes), sealedKey: null, sealedSha: null,
    }
  }

  app.get('/dashboard/contracts', requireSession, (c) =>
    list(c, c.req.query('tab') === 'templates' ? 'template' : 'contract', c.req.query('note') === 'deleted' ? { notice: 'Deleted.' } : c.req.query('note') === 'rule' ? { notice: 'Saved.' } : {}))

  /** Delete finished contracts after a while, or never. */
  app.post('/dashboard/contracts/deletion', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const days = Number(form.get('days'))
    if (form.get('days') !== 'never' && !DELETE_AFTER_CHOICES.includes(days)) return list(c, 'contract', { error: 'Choose one of the times in the list.' }, 400)
    await c.get('repos').signing.setDeletionRule(c.get('user').id, form.get('days') === 'never' ? null : days, ports.clock.now())
    await advanceBookmark(c)
    return c.redirect('/dashboard/contracts?note=rule#deletion', 303)
  })

  app.post('/dashboard/contracts', requireSession, async (c) => {
    const tooBig = await capUndeclaredBody(c, MAX_CONTRACT_REQUEST_BYTES, PDF_TOO_LARGE, ports.config.brandName)
    if (tooBig) return tooBig
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const user = c.get('user')
    const kind = form.get('kind') === 'template' ? 'template' : 'contract'
    const id = newId()
    const doc = await storePdf(c, form, id)
    const eventDraft = kind === 'template' ? eventRef(form.get('eventDraft')) : ''
    if (typeof doc === 'string') return list(c, kind, { error: doc, eventDraft }, 400)
    const now = ports.clock.now()
    const title = unprintable(doc.name).length ? 'Contract' : doc.name
    const person = (position: number, name: string, email: string) => ({
      id: newId(), envelopeId: id, position, role: 'signer' as const, name, email, auth: 'none' as const, accessHash: null, linkVersion: 1, status: 'waiting' as const, notifiedAt: null,
      viewedAt: null, doneAt: null, remindedAt: null, reminders: 0, values: {}, signatureKey: null, initialsKey: null, method: null, consent: null, ip: null, userAgent: null, verifiedBy: null,
    })
    await c.get('repos').signing.create(
      {
        contract: {
          id, userId: user.id, kind, status: 'draft', title, message: '', ordered: false, remindDays: 3, deadlineDays: 30, paymentUrl: '', fields: [], uploads: [], uploadKeepDays: 30,
          templateId: null, teamId: null, bookingId: null, sendAt: null, sentAt: null, expiresAt: null, finishedAt: null, reason: '', certificateKey: null, certificateSha: null, revision: 1, createdAt: now, updatedAt: now,
        },
        documents: [doc],
        recipients: [person(0, '', '')],
      },
      user.email,
    )
    await advanceBookmark(c)
    return eventDraft ? c.redirect(`/dashboard/contracts/${id}?eventDraft=${eventDraft}`, 303) : to(c, id)
  })

  const NOTES: Record<string, string> = {
    sent: 'Sent. Everyone gets an email when it is their turn.', scheduled: 'Scheduled.', reminded: 'Reminder sent.', nobody: 'There is nobody to remind right now.',
    corrected: 'Saved, and a new link was emailed.', voided: 'Cancelled. The people who had the link were told.',
    retimed: 'New time saved.', unsent: 'Cancelled. Nothing was sent.',
  }
  /** A date and time typed in the sender's own time zone, as `<input type="datetime-local">` sends it. */
  const localTime = (value: unknown, tz: string): number | null => {
    const m = /^(\d{4}-\d\d-\d\d)T(\d\d):(\d\d)/.exec(String(value ?? ''))
    if (!m || Number(m[2]) > 23 || Number(m[3]) > 59) return null
    try {
      return localTimeToInstant(m[1]!, Number(m[2]) * 60 + Number(m[3]), tz)
    } catch {
      return null
    }
  }

  // A template stays editable until the last click in Review. The opaque
  // revision covers an existing rule without exposing another sender's data.
  async function connectionFor(c: Ctx, id: string) {
    const event = id && await deps.editableEventType(c, id)
    if (!event) return null
    const rule = await c.get('repos').signing.rule(event.id)
    const revision = await sha256Hex(new TextEncoder().encode(JSON.stringify([event.id, event.title, event.ownerTeamId, rule])))
    return { event, rule, revision }
  }

  async function show(c: Ctx, full: FullContract, extra: { error?: string; edit?: boolean } = {}, status: 200 | 400 = 200): Promise<Response> {
    const repos = c.get('repos')
    c.header('cache-control', 'private, no-store')
    if (full.contract.status === 'draft' || extra.edit) {
      const rules = full.contract.kind === 'template' ? await repos.signing.rulesForTemplate(full.contract.id) : []
      const teams = full.contract.kind === 'template' ? await teamsOf(c) : []
      if (rules.length) {
        const links = (await repos.signing.templateLinks(c.get('user').id)).filter(l => l.templateId === full.contract.id)
        return c.html(sharedTemplatePage({ ...chrome(c), full, live: { count: rules.length, links, teams } }), status)
      }
      const booking = full.contract.bookingId ? await repos.bookings.byId(full.contract.bookingId) : null
      const event = booking ? await repos.eventTypes.byId(booking.eventTypeId) : null
      const bookingLabel = booking ? [booking.guestName, event?.title].filter(Boolean).join(' · ') : ''
      const review = full.contract.kind === 'template' && !c.req.query('eventDraft') && c.req.query('step') === 'review'
      const eventId = review && c.req.query('event')
      const target = eventId ? await connectionFor(c, eventId) : null
      if (eventId && !target) return notFound(c)
      return c.html(contractEditorPage({
        ...chrome(c), full, ready: ready(), usedBy: 0, teams, bookingLabel,
        review, reviewIssues: review ? problems(full, { template: true }) : undefined,
        connection: target ? {
          eventId: target.event.id, title: target.event.title, timing: target.rule?.timing ?? 'booked', revision: target.revision,
          replacing: !!target.rule, created: c.req.query('created') === '1',
        } : undefined,
      }), status)
    }
    const note = NOTES[c.req.query('note') ?? '']
    // Read from the primary: signers and the mail queue write outside this session, so its bookmark can be older than what they did.
    const latest = ports.repositories({ consistency: 'bookmark' }).signing
    return c.html(
      contractPage({ ...chrome(c), full: (await latest.full(full.contract.id)) ?? full, events: await latest.events(full.contract.id), uploads: await latest.uploads(full.contract.id),
        deletesAt: deletionDate(full.contract, await repos.signing.deletionRule(c.get('user').id)), download: c.req.query('download') !== undefined, ...(note && !extra.error ? { notice: note } : {}), ...extra }),
      status,
    )
  }

  /** A scheduled contract in the editor. It stays scheduled. */
  app.get('/dashboard/contracts/:id/edit', requireSession, async (c) => {
    const full = await own(c)
    if (!full) return notFound(c)
    // Read from the primary: the scheduled job may have sent it a moment ago.
    const latest = (await ports.repositories({ consistency: 'bookmark' }).signing.full(full.contract.id)) ?? full
    return latest.contract.status === 'scheduled' ? show(c, latest, { edit: true }) : to(c, full)
  })

  app.get('/dashboard/contracts/:id', requireSession, async (c) => {
    const full = await usable(c)
    if (!full) return notFound(c)
    if (full.contract.userId === c.get('user').id) return show(c, full)
    c.header('cache-control', 'private, no-store')
    const owner = await c.get('repos').users.byId(full.contract.userId)
    return c.html(sharedTemplatePage({ ...chrome(c), full, owner: owner?.name.trim() || owner?.email || 'A teammate' }))
  })

  // ---- files ---------------------------------------------------------------

  app.get('/dashboard/contracts/:id/file/:doc', requireSession, async (c) => {
    const full = await usable(c)
    const doc = full?.documents.find((d) => d.id === c.req.param('doc'))
    if (!full || !doc) return notFound(c)
    const sealed = full.contract.status === 'completed' && doc.sealedKey
    const file = await ports.blobStorage.get(sealed || doc.sourceKey)
    return file ? pdf(file.bytes, c.req.query('download') ? fileName(sealed ? `${doc.name} signed` : doc.name, 'pdf') : null) : notFound(c)
  })
  app.get('/dashboard/contracts/:id/download.zip', requireSession, async (c) => {
    const full = await own(c)
    return (full && await signedDownload(full, ports.blobStorage)) ?? notFound(c)
  })

  app.get('/dashboard/contracts/:id/certificate', requireSession, async (c) => {
    const full = await own(c)
    const file = full?.contract.certificateKey ? await ports.blobStorage.get(full.contract.certificateKey) : null
    return full && file ? pdf(file.bytes, fileName(`${full.contract.title} certificate`, 'pdf')) : notFound(c)
  })
  app.get('/dashboard/contracts/:id/uploads/:upload', requireSession, async (c) => {
    const full = await own(c)
    if (!full) return notFound(c)
    const repos = c.get('repos')
    const upload = (await repos.signing.uploads(full.contract.id)).find((u) => u.id === c.req.param('upload') && u.deletedAt === null)
    const file = upload && (await ports.blobStorage.get(upload.blobKey))
    if (!upload || !file) return notFound(c)
    const label = full.contract.uploads.find((u) => u.id === upload.requestId)?.label ?? ''
    await repos.signing.addEvent(full.contract.id, { at: ports.clock.now(), kind: 'upload_opened', actor: c.get('user').email, detail: label })
    // Always a download: a stranger's file never opens as a page of this site.
    return new Response(file.bytes as unknown as ArrayBuffer, {
      headers: {
        'content-type': upload.contentType, 'content-disposition': `attachment; filename="${upload.fileName}"`, 'content-security-policy': "default-src 'none'; sandbox",
        'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store',
      },
    })
  })

  /** The host's own signing page, when they are one of the signers. */
  app.get('/dashboard/contracts/:id/mine', requireSession, async (c) => {
    const full = await own(c)
    const me = full && currentTurn(full.contract, full.recipients).find((r) => r.email === c.get('user').email.toLowerCase())
    return me ? c.redirect(await signingUrl(ports, me), 302) : notFound(c)
  })

  app.post('/dashboard/contracts/:id/documents', requireSession, async (c) => {
    const tooBig = await capUndeclaredBody(c, MAX_CONTRACT_REQUEST_BYTES, PDF_TOO_LARGE, ports.config.brandName)
    if (tooBig) return tooBig
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const full = await own(c)
    if (!full) return notFound(c)
    if (!isEditable(full.contract)) return json(c, { ok: false, message: 'This contract was already sent.' }, 409)
    if (Number(form.get('revision')) !== full.contract.revision) return json(c, { ok: false, message: CHANGED }, 409)
    if (full.documents.length >= MAX_DOCUMENTS) return json(c, { ok: false, message: `A contract holds up to ${MAX_DOCUMENTS} PDFs.` }, 400)
    const doc = await storePdf(c, form, full.contract.id)
    if (typeof doc === 'string') return json(c, { ok: false, message: doc }, 400)
    if (!(await c.get('repos').signing.addDocument(full.contract.id, doc, MAX_DOCUMENTS, ports.clock.now(), full.contract.revision, c.get('user').email))) {
      await dropFiles(ports, [doc.sourceKey])
      return json(c, { ok: false, message: 'This contract changed. Reload the page.' }, 409)
    }
    await advanceBookmark(c)
    return json(c, { ok: true })
  })

  /** A new PDF in place of one already there, in one step: the contract never holds both, so it can never go out with both. */
  app.post('/dashboard/contracts/:id/documents/replace', requireSession, async (c) => {
    const tooBig = await capUndeclaredBody(c, MAX_CONTRACT_REQUEST_BYTES, PDF_TOO_LARGE, ports.config.brandName)
    if (tooBig) return tooBig
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const full = await own(c)
    if (!full) return notFound(c)
    if (!isEditable(full.contract)) return json(c, { ok: false, message: 'This contract was already sent.' }, 409)
    if (Number(form.get('revision')) !== full.contract.revision) return json(c, { ok: false, message: CHANGED }, 409)
    const old = full.documents.find((d) => d.id === form.get('document'))
    if (!old) return json(c, { ok: false, message: 'That file is gone already.' }, 409)
    const doc = await storePdf(c, form, full.contract.id)
    if (typeof doc === 'string') return json(c, { ok: false, message: doc }, 400)
    if (!(await c.get('repos').signing.replaceDocument(full.contract.id, old.id, doc, ports.clock.now(), full.contract.revision, c.get('user').email))) {
      await dropFiles(ports, [doc.sourceKey])
      return json(c, { ok: false, message: 'This contract changed. Reload the page.' }, 409)
    }
    await dropFiles(ports, [old.sourceKey])
    await advanceBookmark(c)
    return json(c, { ok: true })
  })

  post('documents/remove', async (c, full, form) => {
    if (Number(form.get('revision')) !== full.contract.revision) return json(c, { ok: false, message: CHANGED }, 409)
    const doc = full.documents.find((d) => d.id === form.get('document'))
    if (!doc) return json(c, { ok: false, message: 'That file is gone already.' }, 409)
    if (full.documents.length === 1) return json(c, { ok: false, message: 'A contract needs at least 1 PDF. Replace it instead.' }, 400)
    if (!(await c.get('repos').signing.removeDocument(full.contract.id, doc.id, ports.clock.now(), full.contract.revision, c.get('user').email))) return json(c, { ok: false, message: 'This contract changed. Reload the page.' }, 409)
    await dropFiles(ports, [doc.sourceKey])
    return json(c, { ok: true })
  })

  // ---- the editor ----------------------------------------------------------

  const CHANGED = 'This contract was changed in another window. Reload the page to continue.'

  post('save', async (c, full, form) => {
    let raw: unknown = null
    try {
      raw = JSON.parse(String(form.get('data') ?? ''))
    } catch {
      return json(c, { ok: false, message: 'The page sent something unreadable. Reload it.' }, 400)
    }
    if (!isEditable(full.contract) || Number(form.get('revision')) !== full.contract.revision) return json(c, { ok: false, message: CHANGED }, 409)
    const read = readDraft(raw, full)
    if (!read.ok) return json(c, { ok: false, message: read.message }, 400)
    for (const r of read.draft.recipients) {
      const code = read.codes[r.id]
      if (code) r.accessHash = await accessCodeHash(ports.crypto, code)
    }
    const repos = c.get('repos')
    // A template that a meeting type sends must stay sendable: it goes out with nobody watching.
    const rules = full.contract.kind === 'template' ? await repos.signing.rulesForTemplate(full.contract.id) : []
    if (rules.length) return json(c, { ok: false, message: 'This template now sends automatically. Reload and edit a copy to keep the live version intact.' }, 409)
    // The editor also saves on its way to Review: only a real change is an edit.
    const editor = sameDraft(full, read.draft) ? undefined : c.get('user').email
    if (!(await repos.signing.saveDraft(full.contract.id, full.contract.revision, read.draft, ports.clock.now(), editor))) return json(c, { ok: false, message: CHANGED }, 409)
    const saved = await repos.signing.full(full.contract.id)
    if (!saved || saved.contract.revision !== full.contract.revision + 1) return json(c, { ok: false, message: CHANGED }, 409)
    return json(c, { ok: true, revision: saved.contract.revision, ids: read.ids, problems: problems(saved, { template: saved.contract.kind === 'template' }), inUse: false })
  })

  post('connect', async (c, full, form) => {
    const { contract } = full
    if (contract.kind !== 'template' || contract.status !== 'draft') return notFound(c)
    if (Number(form.get('revision')) !== contract.revision) return json(c, { ok: false, message: CHANGED }, 409)
    const target = await connectionFor(c, String(form.get('event') ?? ''))
    if (!target) return notFound(c)
    const stale = () => json(c, { ok: false, message: 'The event type or template changed. Reload the page and review the connection again.' }, 409)
    if (form.get('eventRevision') !== target.revision) return stale()
    const timing = form.get('timing')
    if (timing !== 'booked' && timing !== 'after') return json(c, { ok: false, message: 'Choose when to send the contract.' }, 400)
    const problem = ruleProblem(full)
    if (problem) return json(c, { ok: false, message: problem }, 400)
    const connected = await c.get('repos').signing.setRule({
      eventTypeId: target.event.id, userId: c.get('user').id, templateId: contract.id, timing, enabledAt: ports.clock.now(),
    }, contract.revision, target.rule)
    if (!connected) return stale()
    return json(c, { ok: true, to: `/dashboard/contracts?tab=templates&connected=${encodeURIComponent(target.event.id)}` })
  })

  post('send', async (c, full, form) => {
    const revision = Number(form.get('revision'))
    if (revision !== full.contract.revision) return json(c, { ok: false, message: CHANGED }, 409)
    const at = Number(form.get('at'))
    const res = form.get('at') ? await scheduleContract(ports, full.contract.id, at, c.get('user'), revision) : await sendContract(ports, full.contract.id, 'draft', revision)
    return res.ok ? json(c, { ok: true, to: `/dashboard/contracts/${full.contract.id}?note=${form.get('at') ? 'scheduled' : 'sent'}` }) : json(c, res, 400)
  })

  // ---- one contract --------------------------------------------------------

  // A scheduled contract: another time, or out at once. Neither makes it a draft again.
  post('reschedule', async (c, full, form) => {
    const at = localTime(form.get('when'), c.get('user').tz)
    if (at === null) return show(c, full, { error: 'Choose a date and time.' }, 400)
    const res = await rescheduleContract(ports, full, at, c.get('user'), Number(form.get('revision')))
    return res.ok ? to(c, full, res.changed ? 'retimed' : '') : show(c, full, { error: res.message }, 400)
  })
  post('send-now', async (c, full, form) => {
    const res = await sendContract(ports, full.contract.id, 'scheduled', Number(form.get('revision')))
    return res.ok ? to(c, full, 'sent') : show(c, full, { error: res.message }, 400)
  })
  post('remind', async (c, full) => {
    const limit = await ports.rateLimiter.check('sign_remind:contract', full.contract.id, 5, 86_400)
    if (!limit.allowed) return show(c, full, { error: 'You reminded them 5 times today. Try again tomorrow.' }, 400)
    const count = await remind(ports, full.contract.id, ports.clock.now(), c.get('user').email, false)
    return to(c, full, count ? 'reminded' : 'nobody')
  })
  post('void', async (c, full, form) => {
    // Nothing of a scheduled contract has gone out: nobody is told, so there is no reason to give them.
    const unsent = full.contract.status === 'scheduled'
    const res = await voidContract(ports, full, c.get('user'), unsent ? '' : cleanLine(form.get('reason'), 500))
    return res.ok ? to(c, full, unsent ? 'unsent' : 'voided') : show(c, full, { error: res.message }, 400)
  })
  post('correct', async (c, full, form) => {
    const res = await correctRecipient(ports, full, String(form.get('person') ?? ''), cleanLine(form.get('name'), 100), cleanLine(form.get('email'), 254).toLowerCase(), c.get('user'))
    return res.ok ? to(c, full, 'corrected') : show(c, full, { error: res.message }, 400)
  })
  post('copy', async (c, full, form) => {
    if (Number(form.get('revision')) !== full.contract.revision) return list(c, full.contract.kind, { error: CHANGED }, 400)
    const kind = form.get('kind') === 'template' ? 'template' : 'contract'
    return to(c, await copyContract(ports, full, c.get('user'), { kind }))
  }, usable)
  post('share', async (c, full, form) => {
    const teamId = String(form.get('team') ?? '') || null
    const ok = await c.get('repos').signing.shareTemplate(full.contract.id, teamId, ports.clock.now())
    if (form.has('live')) return ok ? to(c, full) : list(c, 'template', { error: 'You are no longer in that team.' }, 400)
    return ok
      ? json(c, { ok: true })
      : json(c, { ok: false, message: 'You are no longer in that team. Reload the page.' }, 400)
  })
  post('delete', async (c, full) => {
    const res = await deleteContract(ports, full)
    if (!res.ok) return full.contract.status === 'draft' ? list(c, full.contract.kind, { error: res.message }, 400) : show(c, full, { error: res.message }, 400)
    return c.redirect(`/dashboard/contracts?note=deleted${full.contract.kind === 'template' ? '&tab=templates' : ''}`, 303)
  })

  // ---- after a booking -----------------------------------------------------

  app.post('/dashboard/event-types/:id/contract', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const eventType = await deps.editableEventType(c)
    if (!eventType) return notFound(c)
    const back = (q: string) => c.redirect(`/dashboard/event-types/${encodeURIComponent(eventType.id)}?contract=${q}#contract`, 303)
    // Older tabs still have the separate Save button.
    form.set('sendContract', form.get('template') ? '1' : '0')
    if (!form.has('timing')) form.set('timing', 'after')
    const data = await eventContractData(c, eventType.id, ready(), form)
    if (data.error) return back(data.templates.some(t => t.id === data.selected) ? 'unready' : 'gone')
    if (!(await saveEventContract(c, eventType.id, data, ports.clock.now()))) return back('changed')
    await advanceBookmark(c)
    return back('saved')
  })

  app.post('/dashboard/bookings/:id/contract', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const booking = await deps.visibleBooking(c)
    if (!booking) return notFound(c)
    if (form.get('do') === 'draft') {
      const user = c.get('user')
      const id = String(form.get('template') ?? '')
      const { signing } = c.get('repos')
      if (!canPrepare(booking, user) || !(await signing.mayUseTemplate(id, user.id))) return notFound(c)
      const template = await signing.full(id)
      const data = await bookingContractData(c, booking, user)
      if (!template || ruleProblem(template) || !data.templates?.some((t) => t.id === id)) {
        return c.redirect(`/dashboard/bookings/${encodeURIComponent(booking.id)}?contract=changed#contract`, 303)
      }
      const draft = await copyContract(ports, template, user, {
        kind: 'contract', bookingId: booking.id, people: [{ name: booking.guestName, email: booking.guestEmail }],
      })
      await advanceBookmark(c)
      return to(c, draft)
    }
    if (form.get('do') === 'stop') await stopBooking(ports, booking.id, c.get('user'))
    else await resumeBooking(ports, booking.id)
    await advanceBookmark(c)
    return c.redirect(`/dashboard/bookings/${encodeURIComponent(booking.id)}#contract`, 303)
  })
}

/** Read a choice beyond the library's first page, checking access before exposing any details. */
export async function eventTemplate(c: Ctx, id: string) {
  const { signing } = c.get('repos')
  const user = c.get('user')
  if (!/^[a-z0-9]{24}$/.test(id) || !(await signing.mayUseTemplate(id, user.id))) return null
  const full = await signing.full(id)
  if (!full) return null
  return {
    id, title: full.contract.title, shared: full.contract.userId !== user.id, revision: full.contract.revision,
    problem: ruleProblem(full), guestRole: full.recipients.find(r => !r.email)?.role,
  }
}

/** A link from Templates preselects a draft. Only the event form POST commits it. */
export async function eventContractData(c: Ctx, eventTypeId: string | null, ready: boolean, form?: FormData): Promise<EventContractData> {
  const user = c.get('user')
  const [rule, templates] = await Promise.all([
    eventTypeId ? c.get('repos').signing.rule(eventTypeId) : null,
    templateChoices(c, user.id),
  ])
  const others = rule !== null && rule.userId !== user.id
  const posted = form && (form.has('contractSettings') || form.has('sendContract'))
  const fromLibrary = !form && c.req.query('template')
  const enabled = posted ? form.get('sendContract') === '1' : !!(fromLibrary || rule)
  const selected = posted ? String(form.get('template') ?? '') : fromLibrary || (others ? 'keep' : rule?.templateId ?? '')
  const timing = posted && enabled ? form.get('timing') : rule?.timing ?? 'booked'
  const state = !form && c.req.query('contract')
  let error = state === 'gone' ? 'That template is no longer available.' : ''
  if (state === 'changed') error = 'Event type saved. The template changed while you were saving. Review the contract settings and save again.'
  if (state === 'unready') error = 'Finish setting up the booking guest and signature fields in that template.'
  if (enabled && selected && selected !== 'keep' && !templates.some(t => t.id === selected)) {
    const extra = await eventTemplate(c, selected)
    if (extra) templates.push(extra)
  }
  const picked = templates.find(t => t.id === selected)
  if (enabled && !(others && selected === 'keep')) {
    if (!selected) error = 'Choose a template or turn off Send contract.'
    else if (!picked) error = 'The template was deleted or is no longer shared with you. Choose another template.'
    else if (picked.problem && posted) error = picked.problem
  }
  if (enabled && timing !== 'after' && timing !== 'booked') error = 'Choose when to send the contract.'
  return {
    templates, rule, others, selected, enabled, ready, error, timing: timing === 'after' ? 'after' : 'booked',
    dirty: !!(fromLibrary || (!form && c.req.query('eventDraft'))), saved: state === 'saved',
  }
}

/** Keep an existing rule intact on ordinary event edits, including forms loaded before the switch existed. */
export async function saveEventContract(c: Ctx, eventTypeId: string, d: EventContractData, now: number): Promise<boolean> {
  const { signing } = c.get('repos')
  if (!d.enabled) {
    if (d.rule) await signing.deleteRule(eventTypeId)
    return true
  }
  if (d.others && d.selected === 'keep' && d.rule) {
    if (d.rule.timing === d.timing) return true
    const template = await signing.full(d.rule.templateId)
    if (!template || ruleProblem(template) || !(await signing.mayUseTemplate(d.rule.templateId, d.rule.userId))) return false
    return signing.setRule({ ...d.rule, timing: d.timing, enabledAt: now }, template.contract.revision)
  }
  const picked = d.templates.find(t => t.id === d.selected)
  if (!picked || picked.problem) return false
  if (!d.others && d.rule?.templateId === picked.id && d.rule.timing === d.timing) return true
  return signing.setRule({
    eventTypeId, userId: c.get('user').id, templateId: picked.id, timing: d.timing, enabledAt: now,
  }, picked.revision)
}

const canPrepare = (b: Booking, user: User) =>
  b.status === 'confirmed' && (b.hostUserId === user.id || b.hostUserIds.includes(user.id))

/** For a booking's page. Only this user's own contracts are linked. */
export async function bookingContractData(c: Ctx, booking: Booking, user: User): Promise<BookingContractData> {
  const repos = c.get('repos')
  const [rule, send, contracts] = await Promise.all([repos.signing.rule(booking.eventTypeId), repos.signing.bookingSend(booking.id), repos.signing.forBooking(booking.id)])
  const start = rule?.timing === 'after' ? booking.endUtc : booking.createdAt
  const planned = rule && !send && booking.status === 'confirmed' && start >= rule.enabledAt ? { timing: rule.timing } : null
  const offer = canPrepare(booking, user) && !planned && !send && !contracts.length
  return {
    planned,
    ...(offer ? { templates: (await templateChoices(c, user.id)).filter((t) => !t.problem) } : {}),
    changed: c.req.query('contract') === 'changed',
    send,
    contracts: contracts.filter((x) => x.userId === user.id),
  }
}

