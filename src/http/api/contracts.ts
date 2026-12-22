/**
 * Contracts in the REST API: send one from a template, follow it, fetch the
 * signed PDF. Fields are placed on a template in the dashboard; from there
 * another program can do the rest. Only the caller's own contracts, and the
 * templates they may use. Files uploaded by signers stay in the dashboard.
 */

import type { Context, Hono } from 'hono'
import { z } from 'zod'
import { isValidEmail } from '../../core/domain/booking-service.js'
import { cleanLine, currentTurn, fileName, type Contract, type FullContract, type Recipient } from '../../core/domain/signing.js'
import { contractUrl, missingUploads, remind, sendFromTemplate, voidContract } from '../../adapters/signing.js'
import type { EnginePorts } from '../../ports.js'
import { API_CONTRACT_USER_LIMIT, limitFor } from '../abuse-limits.js'
import { pdf } from '../signing-routes.js'
import { instantJson, notFound, problem, readBody, toInstant, type ApiEnv } from './rest.js'

const STATUSES = ['draft', 'scheduled', 'sent', 'sealing', 'completed', 'declined', 'voided', 'expired'] as const

const instant = (t: number | null) => (t === null ? null : instantJson(t))
const personJson = (r: Pick<Recipient, 'name' | 'email' | 'role' | 'status'>) => ({ name: r.name, email: r.email, role: r.role, status: r.status })
const contractJson = (ports: EnginePorts, c: Contract) => ({
  id: c.id, title: c.title, status: c.status, reason: c.reason, templateId: c.templateId, bookingId: c.bookingId, createdAt: instantJson(c.createdAt), sendAt: instant(c.sendAt),
  sentAt: instant(c.sentAt), signBy: instant(c.expiresAt), finishedAt: instant(c.finishedAt), dashboardUrl: contractUrl(ports, c.id),
})

export function mountContractApi(app: Hono<ApiEnv>, ports: EnginePorts): void {
  type Ctx = Context<ApiEnv>
  const files = (id: string) => `${ports.config.baseUrl.replace(/\/$/, '')}/api/v1/contracts/${id}`

  /** Another account's id looks like no id. */
  const own = async (c: Ctx): Promise<FullContract | null> => {
    const { repos, user } = c.get('auth')
    const full = await repos.signing.full(c.req.param('id') ?? '')
    return full && full.contract.kind === 'contract' && full.contract.userId === user.id ? full : null
  }
  const fullJson = (full: FullContract) => {
    const { contract: c, documents, recipients } = full
    const turn = new Set(currentTurn(c, recipients).map((r) => r.id))
    return {
      ...contractJson(ports, c),
      people: recipients.map((r) => ({ ...personJson(r), theirTurn: turn.has(r.id), emailedAt: instant(r.notifiedAt), openedAt: instant(r.viewedAt), doneAt: instant(r.doneAt) })),
      documents: documents.map((d) => ({ id: d.id, name: d.name, pages: d.pages.length, signedPdfUrl: c.status === 'completed' ? `${files(c.id)}/documents/${d.id}` : null })),
      certificateUrl: c.status === 'completed' ? `${files(c.id)}/certificate` : null,
    }
  }

  app.get('/contract-templates', async (c) => {
    const { repos, user } = c.get('auth')
    const [mine, shared] = await Promise.all([repos.signing.listForUser(user.id, 'template', 200), repos.signing.sharedTemplates(user.id, 200)])
    return c.json({
      data: [...mine.map((t) => ({ ...t, owner: null })), ...shared].map(({ contract, people, owner }) => ({
        id: contract.id, title: contract.title, sharedBy: owner,
        // Whom POST /contracts must name, in this order; the others are fixed in the template.
        peopleToFill: people.filter((p) => !isValidEmail(p.email)).map((p) => ({ role: p.role, placeholder: p.name })),
        fixedPeople: people.filter((p) => isValidEmail(p.email)).map((p) => ({ name: p.name, email: p.email, role: p.role })),
      })),
    })
  })

  app.get('/contracts', async (c) => {
    const { repos, user } = c.get('auth')
    const status = c.req.query('status')
    if (status !== undefined && !STATUSES.some((s) => s === status)) return problem(400, 'Invalid request', `\`status\` must be one of ${STATUSES.join(', ')}.`)
    const items = await repos.signing.listForUser(user.id, 'contract', 1000)
    return c.json({ data: items.filter((i) => !status || i.contract.status === status).slice(0, 200).map(({ contract, people }) => ({ ...contractJson(ports, contract), people: people.map(personJson) })) })
  })

  app.get('/contracts/:id', async (c) => {
    const full = await own(c)
    if (!full) return notFound('contract')
    const { repos } = c.get('auth')
    const [uploads, events] = await Promise.all([repos.signing.uploads(full.contract.id), repos.signing.events(full.contract.id)])
    return c.json({
      data: {
        ...fullJson(full), filesMissing: missingUploads(full.contract, uploads),
        history: events.map((e) => ({ at: instantJson(e.at), what: e.kind, by: e.actor, detail: e.detail })),
      },
    })
  })

  const createBody = z
    .object({
      templateId: z.string().min(1).max(60),
      people: z.array(z.object({ name: z.string().trim().min(1).max(100), email: z.string().trim().max(254) }).strict()).max(25).optional(),
      bookingId: z.string().max(100).optional(),
      title: z.string().trim().min(1).max(150).optional(),
      sendAt: z.union([z.number(), z.string()]).optional(),
      draftOnly: z.boolean().optional(),
    })
    .strict()

  app.post('/contracts', async (c) => {
    const { user } = c.get('auth')
    const perUser = limitFor(ports.config, 'api:contracts:user', API_CONTRACT_USER_LIMIT)
    const check = await ports.rateLimiter.check('api:contracts:user', user.id, perUser.limit, perUser.windowSeconds)
    if (!check.allowed) {
      const retryAfter = Math.max(1, Math.ceil((check.resetAt - ports.clock.now()) / 1000))
      return problem(429, 'Too many requests', `Contract limit reached. Retry in ${retryAfter} seconds.`, { headers: { 'retry-after': String(retryAfter) } })
    }
    const parsed = await readBody(c.req.raw, createBody)
    if (!parsed.ok) return parsed.response
    const { sendAt, ...rest } = parsed.data
    const at = sendAt === undefined ? undefined : toInstant(sendAt)
    if (at === null) return problem(400, 'Invalid request', '`sendAt` must be ISO-8601 with an offset, or epoch milliseconds.')
    const key = c.req.header('idempotency-key')
    if (key && key.length > 200) return problem(400, 'Invalid request', 'The Idempotency-Key header has at most 200 characters.')
    const res = await sendFromTemplate(ports, user, { ...rest, sendAt: at }, key || undefined)
    if (res.ok) return c.json({ data: fullJson(res.full) }, 201)
    if (res.reason === 'template') return notFound('template')
    if (res.reason === 'booking') return notFound('booking')
    return res.reason === 'invalid' ? problem(400, 'Invalid request', res.message) : problem(409, 'Not sent', res.message)
  })

  app.post('/contracts/:id/remind', async (c) => {
    const full = await own(c)
    if (!full) return notFound('contract')
    const limit = await ports.rateLimiter.check('sign_remind:contract', full.contract.id, 5, 86_400)
    if (!limit.allowed) return problem(429, 'Too many requests', 'They were reminded 5 times today. Try again tomorrow.')
    return c.json({ data: { reminded: await remind(ports, full.contract.id, ports.clock.now(), c.get('auth').user.email, false) } })
  })

  app.post('/contracts/:id/void', async (c) => {
    const full = await own(c)
    if (!full) return notFound('contract')
    const parsed = await readBody(c.req.raw, z.object({ reason: z.string().max(500).optional() }).strict())
    if (!parsed.ok) return parsed.response
    const res = await voidContract(ports, full, c.get('auth').user, cleanLine(parsed.data.reason, 500))
    if (!res.ok) return problem(409, 'Not cancelled', res.message)
    const after = await own(c)
    return after ? c.json({ data: fullJson(after) }) : notFound('contract')
  })

  const signedFile = async (key: string | null | undefined, name: string): Promise<Response> => {
    const file = key ? await ports.blobStorage.get(key) : null
    return file ? pdf(file.bytes, name) : notFound('file')
  }
  const UNSIGNED = () => problem(409, 'Not signed yet', 'The signed PDF exists once everyone has signed.')
  app.get('/contracts/:id/documents/:document', async (c) => {
    const full = await own(c)
    const doc = full?.documents.find((d) => d.id === c.req.param('document'))
    if (!full || !doc) return notFound('document')
    return full.contract.status === 'completed' ? signedFile(doc.sealedKey, fileName(`${doc.name} signed`, 'pdf')) : UNSIGNED()
  })
  app.get('/contracts/:id/certificate', async (c) => {
    const full = await own(c)
    if (!full) return notFound('contract')
    return full.contract.status === 'completed' ? signedFile(full.contract.certificateKey, fileName(`${full.contract.title} certificate`, 'pdf')) : UNSIGNED()
  })
}
