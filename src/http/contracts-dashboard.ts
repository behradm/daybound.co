/**
 * Contracts in the dashboard: list, editor, one contract, and the setting
 * that sends a contract after a booking. The work itself is in
 * adapters/signing.ts.
 */

import type { Context, MiddlewareHandler } from 'hono'
import type { EnginePorts } from '../ports.js'
import type { App, Vars } from './dashboard-routes.js'
import {
  DELETE_AFTER_CHOICES, DELETION_GRACE_MS, MAX_DOCUMENTS, MAX_DOCUMENT_BYTES, accessCodeHash, blobKey, cleanLine, currentTurn, deletionDate, fileName, newId, problems, readDraft, sha256Hex, unprintable,
  type ContractDocument, type FullContract,
} from '../core/domain/signing.js'
import {
  copyContract, correctRecipient, deleteContract, dropFiles, remind, resumeBooking, ruleProblem, scheduleContract, sendContract, signingUrl, stopBooking, storeFile, voidContract,
} from '../adapters/signing.js'
import type { Booking, EventType, Team, User } from '../core/domain/types.js'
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
  editableEventType(c: Ctx): Promise<EventType | null>
  /** A booking this user may see, or null. */
  visibleBooking(c: Ctx): Promise<Booking | null>
}

export const PDF_TOO_LARGE = 'That PDF is larger than 10 MB. Make a smaller copy and try again.'
/** The upload forms the dashboard's general size limit must let through. */
export const isContractUpload = (path: string): boolean => /^\/dashboard\/contracts(?:\/[a-z0-9]+\/documents)?$/.test(path)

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

  async function list(c: Ctx, tab: 'contract' | 'template', extra: { error?: string; notice?: string } = {}, status: 200 | 400 | 429 = 200) {
    const { signing } = c.get('repos')
    const me = c.get('user').id
    if (tab === 'template') {
      const [items, shared, teams] = await Promise.all([signing.listForUser(me, tab, 200), signing.sharedTemplates(me, 200), teamsOf(c)])
      return c.html(contractsPage({ ...chrome(c), tab, items, shared, teams, ready: ready(), ...extra }), status)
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
    if (typeof doc === 'string') return list(c, kind, { error: doc }, 400)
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
    return to(c, id)
  })

  const NOTES: Record<string, string> = {
    sent: 'Sent. Everyone gets an email when it is their turn.', scheduled: 'Scheduled.', reminded: 'Reminder sent.', nobody: 'There is nobody to remind right now.',
    corrected: 'Saved, and a new link was emailed.', voided: 'Cancelled. The people who had the link were told.',
  }

  async function show(c: Ctx, full: FullContract, extra: { error?: string } = {}, status: 200 | 400 = 200): Promise<Response> {
    const repos = c.get('repos')
    c.header('cache-control', 'private, no-store')
    if (full.contract.status === 'draft') {
      const usedBy = full.contract.kind === 'template' ? (await repos.signing.rulesForTemplate(full.contract.id)).length : 0
      return c.html(contractEditorPage({ ...chrome(c), full, ready: ready(), usedBy, teams: full.contract.kind === 'template' ? await teamsOf(c) : [] }), status)
    }
    const note = NOTES[c.req.query('note') ?? '']
    return c.html(
      contractPage({ ...chrome(c), full, events: await repos.signing.events(full.contract.id), uploads: await repos.signing.uploads(full.contract.id),
        deletesAt: deletionDate(full.contract, await repos.signing.deletionRule(c.get('user').id)), ...(note && !extra.error ? { notice: note } : {}), ...extra }),
      status,
    )
  }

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
    if (full.contract.status !== 'draft') return json(c, { ok: false, message: 'This contract was already sent.' }, 409)
    if (full.documents.length >= MAX_DOCUMENTS) return json(c, { ok: false, message: `A contract holds up to ${MAX_DOCUMENTS} PDFs.` }, 400)
    const doc = await storePdf(c, form, full.contract.id)
    if (typeof doc === 'string') return json(c, { ok: false, message: doc }, 400)
    if (!(await c.get('repos').signing.addDocument(full.contract.id, doc, MAX_DOCUMENTS, ports.clock.now()))) {
      await dropFiles(ports, [doc.sourceKey])
      return json(c, { ok: false, message: 'This contract changed. Reload the page.' }, 409)
    }
    await advanceBookmark(c)
    return json(c, { ok: true })
  })

  post('documents/remove', async (c, full, form) => {
    const doc = full.documents.find((d) => d.id === form.get('document'))
    if (!doc) return json(c, { ok: false, message: 'That file is gone already.' }, 409)
    if (full.documents.length === 1) return json(c, { ok: false, message: 'A contract needs at least 1 PDF. Add the new one first.' }, 400)
    if (!(await c.get('repos').signing.removeDocument(full.contract.id, doc.id, ports.clock.now()))) return json(c, { ok: false, message: 'This contract changed. Reload the page.' }, 409)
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
    if (full.contract.status !== 'draft' || Number(form.get('revision')) !== full.contract.revision) return json(c, { ok: false, message: CHANGED }, 409)
    const read = readDraft(raw, full)
    if (!read.ok) return json(c, { ok: false, message: read.message }, 400)
    for (const r of read.draft.recipients) {
      const code = read.codes[r.id]
      if (code) r.accessHash = await accessCodeHash(ports.crypto, code)
    }
    const repos = c.get('repos')
    // A template that a meeting type sends must stay sendable: it goes out with nobody watching.
    const rules = full.contract.kind === 'template' ? await repos.signing.rulesForTemplate(full.contract.id) : []
    if (!(await repos.signing.saveDraft(full.contract.id, full.contract.revision, read.draft, ports.clock.now()))) return json(c, { ok: false, message: CHANGED }, 409)
    const saved = (await repos.signing.full(full.contract.id))!
    const open = rules.length ? [ruleProblem(saved)].filter((p): p is string => p !== null) : problems(saved, { template: saved.contract.kind === 'template' })
    return json(c, { ok: true, revision: saved.contract.revision, ids: read.ids, problems: open, inUse: rules.length > 0 })
  })

  post('send', async (c, full, form) => {
    const at = Number(form.get('at'))
    const res = form.get('at') ? await scheduleContract(ports, full.contract.id, at, c.get('user')) : await sendContract(ports, full.contract.id)
    return res.ok ? json(c, { ok: true, to: `/dashboard/contracts/${full.contract.id}?note=${form.get('at') ? 'scheduled' : 'sent'}` }) : json(c, res, 400)
  })

  // ---- one contract --------------------------------------------------------

  post('unschedule', async (c, full) => {
    await c.get('repos').signing.unschedule(full.contract.id, ports.clock.now(), '')
    return to(c, full)
  })
  post('remind', async (c, full) => {
    const limit = await ports.rateLimiter.check('sign_remind:contract', full.contract.id, 5, 86_400)
    if (!limit.allowed) return show(c, full, { error: 'You reminded them 5 times today. Try again tomorrow.' }, 400)
    const count = await remind(ports, full.contract.id, ports.clock.now(), c.get('user').email, false)
    return to(c, full, count ? 'reminded' : 'nobody')
  })
  post('void', async (c, full, form) => {
    const res = await voidContract(ports, full, c.get('user'), cleanLine(form.get('reason'), 500))
    return res.ok ? to(c, full, 'voided') : show(c, full, { error: res.message }, 400)
  })
  post('correct', async (c, full, form) => {
    const res = await correctRecipient(ports, full, String(form.get('person') ?? ''), cleanLine(form.get('name'), 100), cleanLine(form.get('email'), 254).toLowerCase(), c.get('user'))
    return res.ok ? to(c, full, 'corrected') : show(c, full, { error: res.message }, 400)
  })
  post('copy', async (c, full, form) => {
    const kind = form.get('kind') === 'template' ? 'template' : 'contract'
    return to(c, await copyContract(ports, full, c.get('user'), { kind }))
  }, usable)
  post('share', async (c, full, form) => {
    const teamId = String(form.get('team') ?? '') || null
    return (await c.get('repos').signing.shareTemplate(full.contract.id, teamId, ports.clock.now()))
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
    const repos = c.get('repos')
    const back = (q: string) => c.redirect(`/dashboard/event-types/${encodeURIComponent(eventType.id)}?contract=${q}#contract`, 303)
    const templateId = String(form.get('template') ?? '')
    const timing = form.get('timing') === 'booked' ? 'booked' : 'after'
    const before = await repos.signing.rule(eventType.id)
    if (!templateId) await repos.signing.deleteRule(eventType.id)
    else if (templateId === 'keep' && before) await repos.signing.setRule({ ...before, timing, enabledAt: ports.clock.now() })
    else {
      const template = await repos.signing.full(templateId)
      if (!template || !(await repos.signing.mayUseTemplate(templateId, c.get('user').id))) return back('gone')
      if (ruleProblem(template)) return back('unready')
      await repos.signing.setRule({ eventTypeId: eventType.id, userId: c.get('user').id, templateId, timing, enabledAt: ports.clock.now() })
    }
    await advanceBookmark(c)
    return back('saved')
  })

  app.post('/dashboard/bookings/:id/contract', requireSession, async (c) => {
    const form = await c.req.formData()
    if (!(await csrfOk(c, form))) return csrfRejected(c)
    const booking = await deps.visibleBooking(c)
    if (!booking) return notFound(c)
    if (form.get('do') === 'stop') await stopBooking(ports, booking.id, c.get('user'))
    else await resumeBooking(ports, booking.id)
    await advanceBookmark(c)
    return c.redirect(`/dashboard/bookings/${encodeURIComponent(booking.id)}#contract`, 303)
  })
}

/** For the event type editor. */
export async function eventContractData(c: Ctx, eventTypeId: string, user: User): Promise<EventContractData> {
  const repos = c.get('repos')
  const [rule, mine, shared] = await Promise.all([repos.signing.rule(eventTypeId), repos.signing.listForUser(user.id, 'template', 200), repos.signing.sharedTemplates(user.id, 200)])
  const templates = [...mine.map((t) => ({ id: t.contract.id, title: t.contract.title })), ...shared.map((t) => ({ id: t.contract.id, title: `${t.contract.title} (${t.owner})` }))]
  const others = rule !== null && rule.userId !== user.id
  const state = c.req.query('contract')
  let error = state === 'gone' ? 'That template no longer exists.' : ''
  if (rule?.userId === user.id && !templates.some((t) => t.id === rule.templateId)) error = 'The template this meeting type sends was deleted, or is no longer shared with you. Choose another one.'
  if (state === 'unready') {
    error = 'That template is not ready to go out by itself. It needs a signature field for everyone who signs, and exactly 1 person without an email: the guest who books fills that place.'
  }
  return { templates, rule, others, ...(error ? { error } : {}), saved: state === 'saved' }
}

/** For a booking's page. Only this user's own contracts are linked. */
export async function bookingContractData(c: Ctx, booking: Booking, user: User): Promise<BookingContractData> {
  const repos = c.get('repos')
  const [rule, send, contracts] = await Promise.all([repos.signing.rule(booking.eventTypeId), repos.signing.bookingSend(booking.id), repos.signing.forBooking(booking.id)])
  const start = rule?.timing === 'after' ? booking.endUtc : booking.createdAt
  return {
    planned: rule && !send && booking.status === 'confirmed' && start >= rule.enabledAt ? { timing: rule.timing } : null,
    send,
    contracts: contracts.filter((x) => x.userId === user.id),
  }
}

