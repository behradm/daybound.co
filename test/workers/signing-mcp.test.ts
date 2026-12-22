/** Contracts over MCP: from a template to an email, and never someone else's. */
import { env } from 'cloudflare:test'
import { PDF } from '@libpdf/core'
import { beforeAll, expect, it } from 'vitest'
import { buildPorts, type Env } from '../../src/index.js'
import { createSlotService } from '../../src/engine.js'
import { SIGNING_TOOLS } from '../../src/http/mcp/tools-signing.js'
import type { ToolDeps } from '../../src/http/mcp/common.js'
import type { EnginePorts, QueueMessage } from '../../src/ports.js'
import type { User } from '../../src/core/domain/types.js'
import { newId } from '../../src/core/domain/signing.js'
import { TEST_SEAL } from '../core/signing-kit.js'

const queued: QueueMessage[] = []
const ports: EnginePorts = {
  ...buildPorts({ ...env, BASE_URL: 'https://punctual.test' } as Env),
  seal: TEST_SEAL,
  queue: { async send(m: QueueMessage) { queued.push(m) }, async sendBatch(ms: QueueMessage[]) { queued.push(...ms) } },
}
const repos = ports.repositories({ consistency: 'bookmark' })
const person = (id: string) => ({ id, email: `${id}@mcp-sign.test`, name: id, tz: 'UTC', slug: id, avatarKey: null, company: null, jobTitle: null, companyUrl: null, role: 'member' as const })
let me: User, other: User, template = ''

const call = async (user: User, name: string, input: unknown): Promise<Record<string, unknown>> => {
  const tool = SIGNING_TOOLS.find((t) => t.def.name === name)!
  const res = await tool.run({ ports, slots: createSlotService(ports), auth: { repos, user } } as unknown as ToolDeps, tool.schema.parse(input))
  const text = res.content[0]!.text
  return res.isError ? { error: text } : (JSON.parse(text) as Record<string, unknown>)
}

beforeAll(async () => {
  me = (await repos.users.create(person('mcp-signer')))!
  other = (await repos.users.create(person('mcp-other')))!
  const doc = PDF.create()
  doc.addPage({ size: 'a4' })
  template = newId()
  const [docId, who] = [newId(), newId()]
  await ports.blobStorage.put(`sign/${template}/source-x`, await doc.save(), 'application/pdf')
  const now = Date.now()
  await repos.signing.create({
    contract: {
      id: template, userId: me.id, kind: 'template', status: 'draft', title: 'NDA', message: '', ordered: false, remindDays: 3, deadlineDays: 30, paymentUrl: '', uploads: [], uploadKeepDays: 30,
      fields: [{ id: newId(), documentId: docId, recipientId: who, kind: 'signature', page: 0, x: 0.1, y: 0.1, w: 0.3, h: 0.05, required: true, label: '', group: '', options: [] }],
      templateId: null, teamId: null, bookingId: null, sendAt: null, sentAt: null, expiresAt: null, finishedAt: null, reason: '', certificateKey: null, certificateSha: null, revision: 1, createdAt: now, updatedAt: now,
    },
    documents: [{ id: docId, envelopeId: template, position: 0, name: 'NDA', pages: [[595, 842]], size: 1, sourceKey: `sign/${template}/source-x`, sourceSha: 'x', sealedKey: null, sealedSha: null }],
    recipients: [{
      id: who, envelopeId: template, position: 0, role: 'signer', name: '', email: '', auth: 'none', accessHash: null, linkVersion: 1, status: 'waiting', notifiedAt: null, viewedAt: null, doneAt: null,
      remindedAt: null, reminders: 0, values: {}, signatureKey: null, initialsKey: null, method: null, consent: null, ip: null, userAgent: null, verifiedBy: null,
    }],
  }, me.email)
})

const ada = [{ name: 'Ada', email: 'Ada@example.test' }]

it('sends from a template, shows it, reminds and cancels', async () => {
  const sent = await call(me, 'send_contract', { templateId: template, people: ada })
  expect(sent).toMatchObject({ status: 'sent', people: [{ email: 'ada@example.test' }] })
  expect(queued.filter((m) => m.kind === 'email').map((m) => m.message.to)).toEqual(['ada@example.test'])
  const contractId = sent['contractId']
  expect(await call(me, 'list_contracts', { status: 'sent' })).toMatchObject({ contracts: [{ contractId }] })
  const one = await call(me, 'get_contract', { contractId })
  expect(one).toMatchObject({ people: [{ theirTurn: true }] })
  // The signing link is the signer's key; the assistant never sees it.
  expect(JSON.stringify(one)).not.toContain('/s/')
  for (const tool of ['get_contract', 'remind_contract', 'void_contract']) expect(await call(other, tool, { contractId }), tool).toHaveProperty('error')
  expect(await call(me, 'remind_contract', { contractId })).toEqual({ reminded: 1 })
  expect(await call(me, 'void_contract', { contractId, reason: 'Wrong one' })).toMatchObject({ status: 'voided' })
})

it('refuses without leaving drafts behind, and keeps a draft when asked', async () => {
  const count = async () => (await repos.signing.listForUser(me.id, 'contract', 100)).length
  const before = await count()
  expect(await call(other, 'send_contract', { templateId: template, people: ada })).toHaveProperty('error')
  expect(await call(me, 'send_contract', { templateId: template })).toHaveProperty('error')
  expect(await call(me, 'send_contract', { templateId: template, people: [{ name: 'A', email: 'nope' }] })).toHaveProperty('error')
  expect(await call(me, 'send_contract', { templateId: template, people: ada, sendAt: '2020-01-01T00:00:00Z' })).toHaveProperty('error')
  expect(await call(me, 'send_contract', { templateId: template, people: ada, bookingId: 'nope' })).toHaveProperty('error')
  expect(await count()).toBe(before)
  queued.length = 0
  expect(await call(me, 'send_contract', { templateId: template, people: ada, draftOnly: true })).toMatchObject({ status: 'draft' })
  expect(queued).toEqual([])
})
