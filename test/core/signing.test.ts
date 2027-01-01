import { describe, expect, it } from 'vitest'
import { dashboardReturnPath } from '../../src/core/domain/auth-service.js'
import {
  cleanLine, currentTurn, fileName, isEditable, isHeld, linkToken, maxChars, paymentLink, problems, readDraft, readSubmission, sameDraft, sendTimeOf, sendTimeProblem, sendTimeText, signerFileType,
  tokenRecipientId, tokenValid,
  type ContractField, type FullContract, type Recipient,
} from '../../src/core/domain/signing.js'
import { ruleProblem } from '../../src/adapters/signing.js'
import { createWebCrypto } from '../../src/adapters/crypto/webcrypto.js'
import { png } from './signing-kit.js'

const ID = (n: number) => String(n).padStart(24, 'a')
const DOC = ID(900)
const field = (n: number, who: string, kind: ContractField['kind'], more: Partial<ContractField> = {}): ContractField => ({
  id: ID(n), documentId: DOC, recipientId: who, kind, page: 0, x: 0.1, y: 0.1, w: 0.3, h: 0.03, required: true, label: '', group: '', options: [], ...more,
})
const person = (n: number, more: Partial<Recipient> = {}): Recipient => ({
  id: ID(n), envelopeId: ID(1), position: n, role: 'signer', name: `Person ${n}`, email: `p${n}@example.test`, auth: 'none', accessHash: null, linkVersion: 1, status: 'waiting', notifiedAt: null,
  viewedAt: null, doneAt: null, remindedAt: null, reminders: 0, values: {}, signatureKey: null, initialsKey: null, method: null, consent: null, ip: null, userAgent: null, verifiedBy: null, ...more,
})
const contract = (recipients: Recipient[], fields: ContractField[], more: Partial<FullContract['contract']> = {}): FullContract => ({
  contract: {
    id: ID(1), userId: 'u', kind: 'contract', status: 'draft', title: 'NDA', message: '', ordered: false, remindDays: 3, deadlineDays: 30, paymentUrl: '', fields, uploads: [], uploadKeepDays: 30,
    templateId: null, teamId: null, bookingId: null, sendAt: null, sentAt: null, expiresAt: null, finishedAt: null, reason: '', certificateKey: null, certificateSha: null, revision: 1, createdAt: 0, updatedAt: 0, ...more,
  },
  documents: [{ id: DOC, envelopeId: ID(1), position: 0, name: 'NDA', pages: [[595, 842]], size: 1, sourceKey: 'k', sourceSha: 's', sealedKey: null, sealedSha: null }],
  recipients,
})

describe('payment links', () => {
  it('takes Stripe and PayPal only, over https', () => {
    for (const ok of ['https://buy.stripe.com/abc', 'https://paypal.me/ada/20', 'https://www.paypal.com/invoice/p/#X']) expect(paymentLink(ok), ok).not.toBeNull()
    for (const bad of ['http://buy.stripe.com/abc', 'https://stripe.com.evil.test/x', 'https://evil.test/paypal.com', 'javascript:alert(1)', 'https://buy.stripe.com@evil.test/']) expect(paymentLink(bad), bad).toBeNull()
  })
})

describe('what a draft may hold', () => {
  const full = contract([person(2)], [])
  const draft = (more: Record<string, unknown> = {}) => ({
    title: 'NDA', message: '', ordered: false, remindDays: '3', deadlineDays: '', paymentUrl: '', uploadKeepDays: '30', uploads: [],
    recipients: [{ id: ID(2), role: 'signer', name: 'Ada', email: 'ADA@example.test', auth: 'none' }, { id: 'new-one', role: 'copy', name: '', email: '', auth: 'none' }],
    fields: [{ ...field(5, ID(2), 'signature') }], ...more,
  })
  it('keeps known ids, gives new people their own, and never trusts one from another contract', () => {
    const r = readDraft(draft(), full)
    if (!r.ok) throw new Error(r.message)
    expect(r.draft.recipients[0]).toMatchObject({ id: ID(2), email: 'ada@example.test' })
    expect(r.draft.recipients[1]!.id).toMatch(/^[a-z0-9]{24}$/)
    expect(r.ids['new-one']).toBe(r.draft.recipients[1]!.id)
    const foreign = readDraft(draft({ recipients: [{ id: ID(77), role: 'signer', name: 'A', email: 'a@example.test', auth: 'none' }], fields: [] }), full)
    if (!foreign.ok) throw new Error(foreign.message)
    expect(foreign.draft.recipients[0]!.id).not.toBe(ID(77))
  })
  it('refuses fields for nobody, on no page, or outside it', () => {
    const inside = (r: ReturnType<typeof readDraft>) => !r.ok || r.draft.fields.every((f) => f.page === 0 && f.x >= 0 && f.x + f.w <= 1.0001 && f.y + f.h <= 1.0001 && f.recipientId === ID(2) && f.documentId === DOC)
    for (const bad of [{ page: 7 }, { x: 5 }, { x: -1 }, { w: 9 }, { recipientId: 'x' }, { documentId: 'x' }, { x: 'NaN' }]) {
      expect(inside(readDraft(draft({ fields: [{ ...field(5, ID(2), 'signature'), ...bad }] }), full)), JSON.stringify(bad)).toBe(true)
    }
  })
  it('survives nonsense', () => {
    for (const x of [null, 3, [], {}, { recipients: 5, fields: 'x', uploads: null }]) expect(() => readDraft(x, full)).not.toThrow()
  })
})

describe('ready to send', () => {
  it('needs a signature field for each signer and an address for everyone', () => {
    expect(problems(contract([person(2)], [field(5, ID(2), 'signature')]))).toEqual([])
    expect(problems(contract([person(2)], []))).not.toEqual([])
    expect(problems(contract([person(2, { email: '' })], [field(5, ID(2), 'signature')]))).not.toEqual([])
    expect(problems(contract([person(2, { role: 'copy' })], []))).not.toEqual([])
  })
  it('lets a template follow a booking only with exactly 1 open place', () => {
    const f = [field(5, ID(2), 'signature'), field(6, ID(3), 'signature')]
    expect(ruleProblem(contract([person(2, { name: '', email: '' }), person(3)], f, { kind: 'template' }))).toBeNull()
    expect(ruleProblem(contract([person(2), person(3)], f, { kind: 'template' }))).toContain('exactly 1')
    expect(ruleProblem(contract([person(2, { email: '' }), person(3, { email: '' })], f, { kind: 'template' }))).toContain('exactly 1')
  })
})

describe('turns', () => {
  it('goes one by one when ordered, all at once when not', () => {
    const people = [person(2, { status: 'done' }), person(3), person(4), person(5, { role: 'copy' })]
    const ids = (ordered: boolean) => currentTurn(contract(people, [], { status: 'sent', ordered }).contract, people).map((r) => r.id)
    expect(ids(true)).toEqual([ID(3)])
    expect(ids(false)).toEqual([ID(3), ID(4)])
  })
})

describe('what a signer sends', () => {
  const me = person(2, { name: 'Ada Byron' })
  const submit = (fields: ContractField[], values: unknown) => readSubmission(contract([me, person(3)], fields, { status: 'sent' }), me, values, Date.UTC(2026, 11, 22, 23, 30), 'Europe/Berlin')
  it('fills name, email and date itself, in the signer\'s timezone, whatever is sent', () => {
    const r = submit([field(5, me.id, 'name'), field(6, me.id, 'email'), field(7, me.id, 'date')], { [ID(5)]: 'Mallory', [ID(6)]: 'm@x.test', [ID(7)]: '1 January 1999' })
    if (!r.ok) throw new Error(r.message)
    expect(r.values[ID(5)]).toBe('Ada Byron')
    expect(r.values[ID(6)]).toBe(me.email)
    expect(r.values[ID(7)]).toContain('23')
  })
  it('never writes into someone else\'s field', () => {
    const r = submit([field(5, ID(3), 'text')], { [ID(5)]: 'forged' })
    expect(r).toMatchObject({ ok: true, values: {} })
  })
  it('checks required, numbers, choices, groups and letters', () => {
    expect(submit([field(5, me.id, 'text')], {})).toMatchObject({ ok: false, fieldId: ID(5) })
    expect(submit([field(5, me.id, 'number')], { [ID(5)]: 'abc' }).ok).toBe(false)
    expect(submit([field(5, me.id, 'number')], { [ID(5)]: '1.250,50' }).ok).toBe(true)
    expect(submit([field(5, me.id, 'dropdown', { options: ['A', 'B'] })], { [ID(5)]: 'C' }).ok).toBe(false)
    expect(submit([field(5, me.id, 'text')], { [ID(5)]: '你好' }).ok).toBe(false)
    const radios = [field(5, me.id, 'radio', { group: 'q' }), field(6, me.id, 'radio', { group: 'q' })]
    expect(submit(radios, {}).ok).toBe(false)
    expect(submit(radios, { [ID(5)]: 'on' }).ok).toBe(true)
    expect(submit(radios, { [ID(5)]: 'on', [ID(6)]: 'on' }).ok).toBe(false)
  })
  it('limits text to what fits its box', () => {
    const f = field(5, me.id, 'text')
    expect(submit([f], { [ID(5)]: 'x'.repeat(maxChars(f, [595, 842]) + 1) }).ok).toBe(false)
  })
})

describe('links and files', () => {
  const key = btoa(String.fromCharCode(...Array.from({ length: 32 }, (_, i) => i)))
  const crypto_ = createWebCrypto({ keys: { 1: key }, currentVersion: 1, signingKey: key })
  it('a link works for its own person and version only', async () => {
    const token = await linkToken(crypto_, person(2))
    expect(tokenRecipientId(token)).toBe(ID(2))
    expect(await tokenValid(crypto_, person(2), token)).toBe(true)
    expect(await tokenValid(crypto_, person(2, { linkVersion: 2 }), token)).toBe(false)
    expect(await tokenValid(crypto_, person(3), token)).toBe(false)
  })
  it('knows a file by its content, not its name', () => {
    expect(signerFileType(png())).toMatchObject({ type: 'image/png' })
    expect(signerFileType(new TextEncoder().encode('%PDF-1.7\n....'))).toMatchObject({ type: 'application/pdf' })
    expect(signerFileType(new TextEncoder().encode('<html><script>'))).toBeNull()
  })
  it('makes names safe for a header', () => {
    expect(fileName('a"\r\nx: y/../é', 'pdf')).toMatch(/^[A-Za-z0-9 ._()-]+\.pdf$/)
    expect(cleanLine(' a\u0000\n b ', 10)).toBe('a b')
  })
})

describe('the address kept through a sign-in', () => {
  const good = `/dashboard/contracts/${'a1'.repeat(12)}?download=1`
  it('is a page under /dashboard/ on this site, and nothing else', () => {
    for (const ok of [good, '/dashboard/settings', '/dashboard/bookings/bk_1?moved=1']) expect(dashboardReturnPath(ok)).toBe(ok)
    for (const bad of [
      null, '', '/dashboard', '/login', `https://evil.test${good}`, `//evil.test${good}`, `/${good}`, '/dashboardx/a', '/dashboard//evil.test', '/dashboard/\\evil.test', '/\\evil.test/dashboard/',
      '/dashboard/../login', '/dashboard/%2e%2e/login', '/dashboard/a/..', `${good}\n`, '/dashboard/a b', '/dashboard/\t/x', `${good}#x`, `${good}&to=//evil.test`,
      encodeURIComponent(good), `/dashboard/${'a'.repeat(5000)}`,
    ]) expect(dashboardReturnPath(bad), String(bad)).toBeNull()
  })
})

describe('a contract waiting for its time', () => {
  it('can still be edited, and is held only with a reason', () => {
    const of = (more: Partial<FullContract['contract']>) => contract([person(2)], [], more).contract
    expect(['draft', 'scheduled', 'sent', 'sealing', 'completed', 'voided'].map((status) => isEditable(of({ status: status as FullContract['contract']['status'] })))).toEqual([true, true, false, false, false, false])
    expect(isHeld(of({ status: 'scheduled' }))).toBe(false)
    expect(isHeld(of({ status: 'scheduled', reason: 'No plan.' }))).toBe(true)
    expect(isHeld(of({ status: 'draft', reason: 'Not sent as planned.' }))).toBe(false)
  })

  it('keeps its send time readable in the trail and reads it back', () => {
    const at = Date.UTC(2027, 0, 4, 19, 0)
    expect(sendTimeText(at + 59_000)).toBe('2027-01-04 19:00 UTC')
    expect(sendTimeOf('2027-01-04 19:00 UTC')).toBe(at)
    for (const other of ['', 'Wrong file', '2027-01-04 19:00', '2027-13-40 19:00 UTC']) expect(sendTimeOf(other), other).toBeNull()
    expect(sendTimeProblem(1001, 1000)).toBeNull()
    for (const bad of [1000, 999, NaN, 1000 + 367 * 86_400_000]) expect(sendTimeProblem(bad, 1000), String(bad)).toBe('Choose a time in the next 12 months.')
  })

  it('tells a save that changes something from one that does not', () => {
    const full = contract([person(2)], [field(10, ID(2), 'signature')])
    const sent = (more: Record<string, unknown> = {}) => {
      const r = full.recipients[0]!
      const read = readDraft({
        title: 'NDA', message: '', ordered: false, remindDays: '3', deadlineDays: '30', paymentUrl: '', uploadKeepDays: '30', uploads: [],
        recipients: [{ id: r.id, role: r.role, name: r.name, email: r.email, auth: r.auth }], fields: full.contract.fields, ...more,
      }, full)
      if (!read.ok) throw new Error(read.message)
      return read.draft
    }
    expect(sameDraft(full, sent())).toBe(true)
    expect(sameDraft(full, sent({ title: 'NDA 2' }))).toBe(false)
    expect(sameDraft(full, sent({ deadlineDays: '' }))).toBe(false)
    expect(sameDraft(full, sent({ fields: [] }))).toBe(false)
    expect(sameDraft(full, sent({ fields: [{ ...full.contract.fields[0]!, x: 0.2 }] }))).toBe(false)
    expect(sameDraft(full, sent({ recipients: [{ id: ID(2), role: 'signer', name: 'Someone Else', email: 'p2@example.test', auth: 'none' }] }))).toBe(false)
    expect(sameDraft(full, sent({ recipients: [{ id: ID(2), role: 'signer', name: 'Person 2', email: 'p2@example.test', auth: 'none' }, { id: 'new', role: 'copy', name: 'C', email: 'c@example.test', auth: 'none' }] }))).toBe(false)
  })
})
