/**
 * Contracts over MCP: see them, send one from a template, remind, cancel.
 * Only the caller's own contracts. Uploaded files and signatures are never
 * returned; the dashboard link is where those are opened.
 */

import { z } from 'zod'
import { isValidEmail } from '../../core/domain/booking-service.js'
import { cleanLine, currentTurn, type Contract, type FullContract, type Recipient } from '../../core/domain/signing.js'
import { contractUrl, missingUploads, remind, sendFromTemplate, voidContract } from '../../adapters/signing.js'
import { API_SCOPE_READ, API_SCOPE_WRITE } from '../api/rest.js'
import { defineTool, text, toolError, type Tool, type ToolDeps } from './common.js'

const iso = (t: number | null) => (t === null ? null : new Date(t).toISOString())
const person = (r: Pick<Recipient, 'name' | 'email' | 'role' | 'status'>) => ({ name: r.name, email: r.email, role: r.role, status: r.status })
const summary = (deps: ToolDeps, c: Contract) => ({
  contractId: c.id, title: c.title, status: c.status, sentAt: iso(c.sentAt), sendAt: iso(c.sendAt), signBy: iso(c.expiresAt), finishedAt: iso(c.finishedAt),
  bookingId: c.bookingId, ...(c.reason ? { reason: c.reason } : {}), dashboardUrl: contractUrl(deps.ports, c.id),
})

/** The caller's own contract, or null: another account's id looks like no id. */
async function own(deps: ToolDeps, id: string): Promise<FullContract | null> {
  const full = await deps.auth.repos.signing.full(id)
  return full && full.contract.kind === 'contract' && full.contract.userId === deps.auth.user.id ? full : null
}
const none = (id: string) => toolError(`No contract with id "${id}". Call list_contracts for valid ids.`)
const idArgs = z.object({ contractId: z.string().min(1).max(60) }).strict()
const idProperty = { contractId: { type: 'string', description: 'The `contractId` from list_contracts.' } }

const listArgs = z.object({ status: z.enum(['draft', 'scheduled', 'sent', 'sealing', 'completed', 'declined', 'voided', 'expired']).optional() }).strict()
const listContracts = defineTool({
  def: {
    name: 'list_contracts', title: 'List contracts',
    description: 'Your newest contracts (up to 100), with who has signed. status: draft, scheduled, sent (waiting for signatures), sealing (being finished), completed (signed by everyone), declined, voided (cancelled) or expired. Example: {"status":"sent"}.',
    inputSchema: {
      type: 'object',
      properties: { status: { type: 'string', enum: listArgs.shape.status.unwrap().options, description: 'Only contracts with this status.' } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false }, scope: API_SCOPE_READ,
  },
  schema: listArgs,
  async run(deps, input) {
    const items = await deps.auth.repos.signing.listForUser(deps.auth.user.id, 'contract', 500)
    const wanted = items.filter((i) => !input.status || i.contract.status === input.status).slice(0, 100)
    return text({ contracts: wanted.map(({ contract, people }) => ({ ...summary(deps, contract), people: people.map(person) })) })
  },
})

const getContract = defineTool({
  def: {
    name: 'get_contract', title: 'Get one contract',
    description: 'One contract in full: status, each person and when they opened and signed it, files still missing from signers, and everything that happened. The signed PDF is on dashboardUrl.',
    inputSchema: { type: 'object', properties: idProperty, required: ['contractId'], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false }, scope: API_SCOPE_READ,
  },
  schema: idArgs,
  async run(deps, input) {
    const full = await own(deps, input.contractId)
    if (!full) return none(input.contractId)
    const { contract: c, documents, recipients } = full
    const [uploads, events] = await Promise.all([deps.auth.repos.signing.uploads(c.id), deps.auth.repos.signing.events(c.id)])
    const turn = new Set(currentTurn(c, recipients).map((r) => r.id))
    return text({
      ...summary(deps, c),
      message: c.message,
      documents: documents.map((d) => ({ name: d.name, pages: d.pages.length })),
      people: recipients.map((r) => ({ ...person(r), theirTurn: turn.has(r.id), emailedAt: iso(r.notifiedAt), openedAt: iso(r.viewedAt), doneAt: iso(r.doneAt), filesMissing: missingUploads(c, uploads, r.id) })),
      history: events.map((e) => ({ at: iso(e.at), what: e.kind, by: e.actor, ...(e.detail ? { detail: e.detail } : {}) })),
    })
  },
})

const listTemplates = defineTool({
  def: {
    name: 'list_contract_templates', title: 'List contract templates',
    description: 'Your contract templates, for example an NDA, and those teammates share with you (sharedBy). peopleToFill is how many people send_contract needs, in that order; the others are fixed in the template. Templates are made in the dashboard, where fields are placed on the PDF.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false }, scope: API_SCOPE_READ,
  },
  schema: z.object({}).strict(),
  async run(deps) {
    const { repos, user } = deps.auth
    const [mine, shared] = await Promise.all([repos.signing.listForUser(user.id, 'template', 100), repos.signing.sharedTemplates(user.id, 100)])
    const items = [...mine.map((t) => ({ ...t, owner: '' })), ...shared]
    return text({
      templates: items.map(({ contract, people, owner }) => ({
        templateId: contract.id, title: contract.title, ...(owner ? { sharedBy: owner } : {}),
        peopleToFill: people.filter((p) => !isValidEmail(p.email)).map((p) => ({ role: p.role, placeholder: p.name })),
        fixedPeople: people.filter((p) => isValidEmail(p.email)).map((p) => ({ name: p.name, email: p.email, role: p.role })),
        dashboardUrl: contractUrl(deps.ports, contract.id),
      })),
    })
  },
})

const sendArgs = z
  .object({
    templateId: z.string().min(1).max(60),
    people: z.array(z.object({ name: z.string().trim().min(1).max(100), email: z.string().trim().max(254) }).strict()).max(25).optional(),
    bookingId: z.string().max(100).optional(),
    title: z.string().trim().min(1).max(150).optional(),
    sendAt: z.string().datetime({ offset: true }).optional(),
    draftOnly: z.boolean().optional(),
  })
  .strict()
const send = defineTool({
  def: {
    name: 'send_contract', title: 'Send a contract from a template',
    description:
      'Send a contract made from one of your templates. The people get an email with a link to sign, at once unless sendAt or draftOnly is set, so confirm names and emails with the owner first. people fills the template\'s peopleToFill in order; with bookingId and no people, the guest of that booking is filled in. Example: {"templateId":"…","people":[{"name":"Ada Byron","email":"ada@example.com"}]}.',
    inputSchema: {
      type: 'object',
      properties: {
        templateId: { type: 'string', description: 'From list_contract_templates.' },
        people: { type: 'array', maxItems: 25, items: { type: 'object', properties: { name: { type: 'string' }, email: { type: 'string' } }, required: ['name', 'email'], additionalProperties: false } },
        bookingId: { type: 'string', description: 'Link it to this booking of yours (from list_bookings).' },
        title: { type: 'string', description: 'Defaults to the template\'s title.' },
        sendAt: { type: 'string', description: 'Send later: an ISO time with offset, e.g. "2027-01-15T09:00:00+01:00".' },
        draftOnly: { type: 'boolean', description: 'Only prepare it; the owner sends it from the dashboard.' },
      },
      required: ['templateId'], additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }, scope: API_SCOPE_WRITE, settingsWrite: true,
  },
  schema: sendArgs,
  async run(deps, input) {
    const { sendAt, ...rest } = input
    const res = await sendFromTemplate(deps.ports, deps.auth.user, { ...rest, ...(sendAt ? { sendAt: Date.parse(sendAt) } : {}) })
    if (!res.ok) {
      const hint = { template: ' Call list_contract_templates for valid ids.', booking: ' Call list_bookings for valid ids.', invalid: '', refused: '' }[res.reason]
      return toolError(`${res.reason === 'refused' ? 'Not sent. ' : ''}${res.message}${hint}`)
    }
    return text({ ...summary(deps, res.full.contract), people: res.full.recipients.map(person) })
  },
})

const remindTool = defineTool({
  def: {
    name: 'remind_contract', title: 'Remind the signers',
    description: 'Email a reminder to whoever\'s turn it is to sign, or who still has to upload a file. At most 5 times a day per contract.',
    inputSchema: { type: 'object', properties: idProperty, required: ['contractId'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }, scope: API_SCOPE_WRITE, settingsWrite: true,
  },
  schema: idArgs,
  async run(deps, input) {
    const full = await own(deps, input.contractId)
    if (!full) return none(input.contractId)
    const limit = await deps.ports.rateLimiter.check('sign_remind:contract', full.contract.id, 5, 86_400)
    if (!limit.allowed) return toolError('They were reminded 5 times today. Try again tomorrow.')
    const reminded = await remind(deps.ports, full.contract.id, deps.ports.clock.now(), deps.auth.user.email, false)
    return reminded ? text({ reminded }) : toolError('There is nobody to remind right now.')
  },
})

const voidArgs = z.object({ contractId: z.string().min(1).max(60), reason: z.string().max(500).optional() }).strict()
const voidTool = defineTool({
  def: {
    name: 'void_contract', title: 'Cancel a contract',
    description: 'Cancel a contract that is scheduled or waiting for signatures. Its links stop working and people who were emailed are told, with the reason. Cannot be undone, and does not work once everyone has signed.',
    inputSchema: { type: 'object', properties: { ...idProperty, reason: { type: 'string', description: 'Shown to the people it was sent to.' } }, required: ['contractId'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true }, scope: API_SCOPE_WRITE, settingsWrite: true,
  },
  schema: voidArgs,
  async run(deps, input) {
    const full = await own(deps, input.contractId)
    if (!full) return none(input.contractId)
    const res = await voidContract(deps.ports, full, deps.auth.user, cleanLine(input.reason, 500))
    return res.ok ? text({ contractId: full.contract.id, status: 'voided' }) : toolError(res.message)
  },
})

export const SIGNING_TOOLS: Tool[] = [listContracts, getContract, listTemplates, send, remindTool, voidTool]
