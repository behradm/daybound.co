/**
 * Contracts end to end, on real D1 and storage with the real queue consumer:
 * upload, place, send, sign, seal; after a booking; files, codes, links.
 */

import { env } from 'cloudflare:test'
import { unzipSync } from 'fflate'
import { PDF } from '@libpdf/core'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { buildRouter } from '../../src/http/router.js'
import { createD1Repositories } from '../../src/adapters/d1/repositories.js'
import { createWebCrypto } from '../../src/adapters/crypto/webcrypto.js'
import { handleOne } from '../../src/adapters/queue/consumer.js'
import { createR2BlobStorage } from '../../src/adapters/storage/r2-blob.js'
import { closeAccountContracts, copyContract, runSigningTasks, sendContract, signingUrl, storeFile } from '../../src/adapters/signing.js'
import { createApiKey } from '../../src/core/domain/auth-flows.js'
import { createSlotService } from '../../src/engine.js'
import { SESSION_COOKIE_NAME } from '../../src/core/domain/auth-service.js'
import { sendTimeText, type FullContract } from '../../src/core/domain/signing.js'
import { formatInZone, toWallClock } from '../../src/core/time/zone.js'
import { createFakeEmailSender, createFakeRateLimiter, fakeConfig } from '../../src/testing/fakes.js'
import type { EnginePorts, EmailMessage, QueueMessage, RequestScope } from '../../src/ports.js'
import { TEST_SEAL, png } from '../core/signing-kit.js'

const db = env.DB
const BASE = 'https://punctual.test'
const DAY = 86_400_000
const HOST = 'usr_sign_host'
const OTHER = 'usr_sign_other'
const ET = 'et_sign'
const key = (n: number) => btoa(String.fromCharCode(...Array.from({ length: 32 }, (_, i) => (n * 31 + i * 7) & 0xff)))
const crypto_ = createWebCrypto({ keys: { 1: key(1) }, currentVersion: 1, signingKey: key(9) })
let shift = 0
const now = () => Date.now() + shift
const queued: QueueMessage[] = []
const email = createFakeEmailSender()
const storage = createR2BlobStorage(env.AVATARS)
const ports = {
  repositories: (scope: RequestScope) => createD1Repositories(db, scope),
  calendars: { get: () => null, available: () => [] },
  oauth: { forProvider: () => null, redirectUri: () => BASE },
  email, crypto: crypto_, seal: TEST_SEAL,
  cache: { async get() { return null }, async put() {}, async delete() {} },
  blobCache: { async get() { return null }, async put() {} },
  blobStorage: storage,
  clock: { now },
  queue: { async send(m: QueueMessage) { queued.push(m) }, async sendBatch(ms: QueueMessage[]) { queued.push(...ms) } },
  rateLimiter: createFakeRateLimiter(),
  config: fakeConfig({ baseUrl: BASE }),
} as unknown as EnginePorts
const app = buildRouter(ports, createSlotService(ports))
const signing = () => createD1Repositories(db, { consistency: 'bookmark' }).signing

const sessions: Record<string, { cookie: string; csrf: string }> = {}
const get = (path: string, cookie = '') => app.fetch(new Request(path.startsWith('http') ? path : `${BASE}${path}`, { headers: { cookie }, redirect: 'manual' }))
const post = (path: string, body: Record<string, string | File>, who = HOST) => {
  const form = new FormData()
  form.append('csrf', sessions[who]!.csrf)
  for (const [k, v] of Object.entries(body)) form.append(k, v)
  return app.fetch(new Request(`${BASE}${path}`, { method: 'POST', body: form, headers: { cookie: sessions[who]!.cookie }, redirect: 'manual' }))
}
async function drain(): Promise<EmailMessage[]> {
  const mails: EmailMessage[] = []
  while (queued.length) {
    const m = queued.shift()!
    if (m.kind === 'email') mails.push(m.message)
    else await handleOne(m, ports)
  }
  return mails
}
const linkIn = (m: EmailMessage) => /https:\/\/punctual\.test\/s\/[a-z0-9]{24}\.[A-Za-z0-9_-]+/.exec(m.text)![0]

let samplePdf: File
const image = `data:image/png;base64,${btoa(String.fromCharCode(...png()))}`

interface Setup {
  people: Array<{ name: string; email: string; role?: string; auth?: string; accessCode?: string }>
  ordered?: boolean
  uploads?: Array<{ person: number; label: string }>
  paymentUrl?: string
  kind?: 'contract' | 'template'
}
/** A contract through the real pages: upload, then one save, as the editor does. */
async function make(o: Setup, who = HOST): Promise<FullContract> {
  const res = await post('/dashboard/contracts', { kind: o.kind ?? 'contract', file: samplePdf }, who)
  expect(res.status, await res.clone().text()).toBe(303)
  const id = res.headers.get('location')!.split('/').pop()!
  const full = (await signing().full(id))!
  const people = o.people.map((p, i) => ({ role: 'signer', auth: 'none', ...p, id: `new${i}` }))
  const at = (i: number) => ({ documentId: full.documents[0]!.id, page: 0, x: 0.1, y: 0.1 + i * 0.1, w: 0.3, h: 0.05, label: '', group: '', options: [], required: true })
  const data = {
    title: 'Mutual NDA', message: 'Hello', ordered: !!o.ordered, remindDays: '3', deadlineDays: '30', paymentUrl: o.paymentUrl ?? '', uploadKeepDays: '30', recipients: people,
    fields: people.filter((p) => p.role === 'signer').flatMap((p, i) => [{ ...at(i), id: `s${i}`, kind: 'signature', recipientId: p.id }, { ...at(i), x: 0.5, id: `t${i}`, kind: 'text', recipientId: p.id }]),
    uploads: (o.uploads ?? []).map((u, i) => ({ id: `u${i}`, recipientId: people[u.person]!.id, label: u.label, required: true })),
  }
  const saved = await (await post(`/dashboard/contracts/${id}/save`, { revision: String(full.contract.revision), data: JSON.stringify(data) }, who)).json<Record<string, unknown>>()
  expect(saved).toMatchObject({ ok: true })
  return (await signing().full(id))!
}
const send = async (id: string, body: Record<string, string> = {}) => (await post(`/dashboard/contracts/${id}/send`, { revision: String((await signing().full(id))?.contract.revision), ...body })).json<Record<string, unknown>>()
const finish = async (link: string, full: FullContract, address: string, cookie = '', more: Record<string, unknown> = {}) => {
  const me = full.recipients.find((r) => r.email === address)!
  const values = Object.fromEntries(full.contract.fields.filter((f) => f.recipientId === me.id && f.kind === 'text').map((f) => [f.id, `Text of ${me.name}`]))
  const res = await app.fetch(new Request(`${link}/finish`, {
    method: 'POST', headers: { 'content-type': 'application/json', cookie, 'cf-connecting-ip': '203.0.113.9' },
    body: JSON.stringify({ consent: true, tz: 'Europe/Berlin', method: 'typed', signature: image, initials: null, values, ...more }),
  }))
  return { status: res.status, body: await res.json<Record<string, unknown>>() }
}
const status = async (id: string) => (await signing().full(id))!.contract.status
const sha = async (b: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b as unknown as ArrayBuffer))].map((x) => x.toString(16).padStart(2, '0')).join('')

beforeAll(async () => {
  const doc = PDF.create()
  doc.addPage({ size: 'a4' })
  doc.addPage({ size: 'a4' })
  samplePdf = new File([(await doc.save()) as unknown as ArrayBuffer], 'My NDA.pdf', { type: 'application/pdf' })
  for (const id of [HOST, OTHER]) {
    const token = crypto_.randomToken(32)
    const idHash = await crypto_.hash(token)
    sessions[id] = { cookie: `${SESSION_COOKIE_NAME}=${token}`, csrf: await crypto_.hash(`csrf|${idHash}`) }
    const t = Date.now()
    await db.batch([
      db.prepare('INSERT INTO users (id,email,name,tz,slug,created_at) VALUES (?,?,?,?,?,?)').bind(id, `${id}@sign.test`, id === HOST ? 'Hanna Host' : 'Otto Other', 'Europe/Berlin', id.replace(/_/g, '-'), t),
      db.prepare('INSERT INTO sessions (id_hash,user_id,expires_at,absolute_expires_at,bookmark,created_at) VALUES (?,?,?,?,?,?)').bind(idHash, id, t + 400 * DAY, t + 400 * DAY, null, t),
    ])
  }
  await db.prepare("INSERT INTO event_types (id,owner_user_id,scheduling_type,slug,title,duration_minutes,location_type,active,created_at) VALUES (?,?,'personal','intro','Intro call',30,'google_meet',1,?)").bind(ET, HOST, Date.now()).run()
})
beforeEach(() => {
  queued.length = 0
  shift = 0
})

describe('from PDF to sealed copy', () => {
  it('two people sign in order, and everyone gets the same sealed file', async () => {
    const full = await make({ people: [{ name: 'Ada Byron', email: 'ada@example.test' }, { name: 'Jürgen Groß', email: 'juergen@example.test' }, { name: 'Lee', email: 'lee@example.test', role: 'copy' }], ordered: true, paymentUrl: 'https://buy.stripe.com/test' })
    const id = full.contract.id
    expect(await send(id)).toMatchObject({ ok: true })
    const first = await drain()
    expect(first.map((m) => m.to)).toEqual(['ada@example.test'])
    const ada = linkIn(first[0]!)
    const second = full.recipients[1]!
    const early = await signingUrl(ports, second)
    expect(await (await get(early)).text()).toContain('Not your turn yet')
    expect((await get(`${early}/file/${full.documents[0]!.id}`)).status).toBe(404)
    expect((await finish(early, full, second.email)).status).toBe(409)

    const page = await get(ada)
    expect(page.headers.get('cache-control')).toContain('no-store')
    expect(page.headers.get('referrer-policy')).toBe('no-referrer')
    const reader = await page.text()
    expect(reader).toContain('data-sign')
    expect(reader).toContain('/daybound/signer.css')
    expect(reader).toContain('class="sg-brand"')
    expect(reader).toContain('data-meter')
    expect(reader).not.toContain('download.zip')
    expect((await get(`${ada}/file/${full.documents[0]!.id}`)).status).toBe(200)

    expect((await finish(ada, full, 'ada@example.test', '', { consent: false })).status).toBe(400)
    expect((await finish(ada, full, 'ada@example.test', '', { signature: null })).body).toMatchObject({ ok: false, message: 'Add your signature first.' })
    expect((await finish(ada, full, 'ada@example.test')).body).toEqual({ ok: true })
    expect((await finish(ada, full, 'ada@example.test')).status).toBe(409)
    expect(await (await get(ada)).text()).toContain('https://buy.stripe.com/test')

    expect((await get(`${ada}/download.zip`)).status).toBe(404)
    const next = await drain()
    expect(next.map((m) => m.to)).toEqual(['juergen@example.test'])
    expect((await finish(linkIn(next[0]!), full, 'juergen@example.test')).body).toEqual({ ok: true })
    const last = await drain()
    expect(await status(id)).toBe('completed')
    expect(last.map((m) => m.to).sort()).toEqual(['ada@example.test', 'juergen@example.test', 'lee@example.test', `${HOST}@sign.test`].sort())

    const done = (await signing().full(id))!
    const mine = await get(`${ada}/file/${done.documents[0]!.id}`)
    const bytes = new Uint8Array(await mine.arrayBuffer())
    expect(mine.headers.get('content-disposition')).toContain('attachment')
    const theirs = new Uint8Array(await (await get(`/dashboard/contracts/${id}/file/${done.documents[0]!.id}`, sessions[HOST]!.cookie)).arrayBuffer())
    expect(await sha(theirs)).toBe(await sha(bytes))
    expect(await sha(bytes)).toBe(done.documents[0]!.sealedSha)
    expect(new TextDecoder('latin1').decode(bytes)).toContain('ETSI.CAdES.detached')
    const cert = await get(`${ada}/certificate`)
    expect(cert.status).toBe(200)
    const certificate = new Uint8Array(await cert.arrayBuffer())
    const hostZip = `/dashboard/contracts/${id}/download.zip`
    expect((await get(hostZip, sessions[OTHER]!.cookie)).status).toBe(404)
    expect((await get(`${ada}x/download.zip`)).status).toBe(404)
    for (const res of [await get(`${ada}/download.zip`), await get(hostZip, sessions[HOST]!.cookie)]) {
      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toBe('application/zip')
      expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="Mutual NDA signed.zip"/)
      expect(res.headers.get('cache-control')).toContain('no-store')
      const entries = unzipSync(new Uint8Array(await res.arrayBuffer()))
      expect(Object.keys(entries)).toEqual(['1 - My NDA signed.pdf', 'Signing certificate.pdf'])
      expect(await sha(entries['1 - My NDA signed.pdf']!)).toBe(await sha(bytes))
      expect(await sha(entries['Signing certificate.pdf']!)).toBe(await sha(certificate))
    }

    const check = async (hash: string) => (await app.fetch(new Request(`${BASE}/s/check`, { method: 'POST', body: hash }))).json<Record<string, unknown>>()
    const found = await check(await sha(bytes))
    expect(found).toMatchObject({ found: true, title: 'Mutual NDA' })
    expect(JSON.stringify(found)).not.toContain('@')
    bytes[bytes.length - 5]! ^= 1
    expect(await check(await sha(bytes))).toEqual({ ok: true, found: false })

    const trail = (await signing().events(id)).map((e) => e.kind)
    for (const k of ['created', 'sent', 'notified', 'viewed', 'signed', 'completed']) expect(trail).toContain(k)
    expect(trail.filter((k) => k === 'signed')).toHaveLength(2)
    const html = await (await get(`/dashboard/contracts/${id}`, sessions[HOST]!.cookie)).text()
    expect(html).toContain('Sealed copy')
  })

  it('shows each signer what the others filled in, and whose fields are open', async () => {
    const full = await make({ people: [{ name: 'Ada Byron', email: 'ada@example.test' }, { name: 'Ben', email: 'ben@example.test' }], ordered: true })
    const [a, b] = full.recipients
    await send(full.contract.id)
    const first = linkIn((await drain())[0]!)
    const island = async (link: string) => {
      const html = await (await get(link)).text()
      return { html, data: JSON.parse(/id="sg-data">(.*?)<\/script>/s.exec(html)![1]!) as { others: Array<Record<string, unknown>> } }
    }
    const before = await island(first)
    expect(before.data.others.map((o) => [o['kind'], o['who'], o['value'], o['image']])).toEqual([['signature', 'Ben', undefined, undefined], ['text', 'Ben', undefined, undefined]])
    expect(before.html).toContain('also after I sign')
    expect((await get(`${first}/mark/${b!.id}/signature`)).status).toBe(404)
    await finish(first, full, 'ada@example.test')
    expect((await signing().full(full.contract.id))!.recipients[0]!.consent).toContain('also after I sign')

    const second = linkIn((await drain())[0]!)
    const { data } = await island(second)
    expect(data.others.find((o) => o['kind'] === 'text')).toMatchObject({ who: 'Ada Byron', value: 'Text of Ada Byron' })
    const mark = data.others.find((o) => o['kind'] === 'signature')!['image'] as string
    const shown = await get(mark)
    expect(shown.headers.get('content-type')).toBe('image/png')
    expect(new Uint8Array(await shown.arrayBuffer())).toEqual(new Uint8Array(png()))
    expect((await get(mark.replace(second.split('/s/')[1]!, first.split('/s/')[1]!))).status).toBe(404)
    expect((await get(`${second}/mark/${a!.id}/initials`)).status).toBe(404)
  })

  it('finished-copy emails survive a queue that fails halfway', async () => {
    const full = await make({ people: Array.from({ length: 6 }, (_, i) => ({ name: `P${i}`, email: `p${i}@example.test` })) })
    const id = full.contract.id
    await send(id)
    for (const m of await drain()) await finish(linkIn(m), full, m.to)
    const seal = { kind: 'sign.seal', envelopeId: id } as const
    const everyone = [...full.recipients.map((r) => r.email), `${HOST}@sign.test`].sort()
    let batches = 0
    const broken = { ...ports, queue: { ...ports.queue, async sendBatch(ms: QueueMessage[]) { if (batches++) throw new Error('queue down'); queued.push(...ms) } } } as EnginePorts
    queued.length = 0
    await handleOne(seal, broken)
    await expect(handleOne(seal, broken)).rejects.toThrow('queue down')
    expect(await status(id)).toBe('completed')
    queued.length = 0

    // The queue tries the message again.
    await handleOne(seal, ports)
    expect((await drain()).map((m) => m.to).sort()).toEqual(everyone)
    // Once done, neither the queue nor the scheduled job repeats it.
    await handleOne(seal, ports)
    shift = 3_600_000
    await runSigningTasks(ports, now())
    expect((await drain()).filter((m) => everyone.includes(m.to))).toEqual([])

    // A run that died without a trace is found by the scheduled job.
    await db.prepare('UPDATE sign_envelopes SET told_at = NULL, sealing_at = ? WHERE id = ?').bind(now(), id).run()
    await runSigningTasks(ports, now())
    expect(queued).toEqual([])
    shift += 11 * 60_000
    await Promise.all([runSigningTasks(ports, now()), runSigningTasks(ports, now())])
    expect((await drain()).map((m) => m.to).sort()).toEqual(everyone)
  })

  it('two at the same moment both count, and it is sealed once', async () => {
    const full = await make({ people: [{ name: 'A', email: 'a@example.test' }, { name: 'B', email: 'b@example.test' }] })
    await send(full.contract.id)
    const mails = await drain()
    expect(mails).toHaveLength(2)
    const results = await Promise.all(mails.map((m) => finish(linkIn(m), full, m.to)))
    expect(results.map((r) => r.status)).toEqual([200, 200])
    expect(queued.filter((m) => m.kind === 'sign.seal')).toHaveLength(1)
    await drain()
    expect(await status(full.contract.id)).toBe('completed')
  })

  it('an approver approves without signing', async () => {
    const full = await make({ people: [{ name: 'Boss', email: 'boss@example.test', role: 'approver' }, { name: 'A', email: 'a@example.test' }], ordered: true })
    await send(full.contract.id)
    const [m] = await drain()
    expect((await finish(linkIn(m!), full, 'boss@example.test', '', { signature: null })).body).toEqual({ ok: true })
    const [n] = await drain()
    expect(n!.to).toBe('a@example.test')
  })
})

describe('everything in one zip', () => {
  const zipOf = async (res: Response) => Object.entries(unzipSync(new Uint8Array(await res.arrayBuffer()))).map(([name, bytes]) => ({ name, bytes }))
  /** The link of the "signed by everyone" email to this address, as it is written there. */
  const copyLink = (mails: EmailMessage[], to: string) => /https:\/\/punctual\.test\/\S+\?download=1/.exec(mails.find((m) => m.to === to)!.text)![0]
  const START = '/daybound/contract-download.js'

  it('gives the signer and the sender every sealed PDF and the certificate', async () => {
    const full = await make({ people: [{ name: 'A', email: 'zip@example.test' }] })
    const id = full.contract.id
    const path = `/dashboard/contracts/${id}`
    // A second PDF with the same name as the first.
    expect(await (await post(`${path}/documents`, { file: samplePdf, revision: String(full.contract.revision) })).json()).toEqual({ ok: true })
    await send(id)
    const link = linkIn((await drain())[0]!)

    // Not completed: as for the single files.
    expect((await get(`${link}/download.zip`)).status).toBe(404)
    expect((await get(`${path}/download.zip`, sessions[HOST]!.cookie)).status).toBe(404)
    expect(await (await get(`${link}?download=1`)).text()).not.toContain(START)

    await finish(link, full, 'zip@example.test')
    const mails = await drain()
    expect(copyLink(mails, 'zip@example.test')).toBe(`${link}?download=1`)
    expect(copyLink(mails, `${HOST}@sign.test`)).toBe(`${BASE}${path}?download=1`)

    const done = (await signing().full(id))!
    const res = await get(`${link}/download.zip`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/zip')
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="Mutual NDA signed.zip"')
    expect(res.headers.get('cache-control')).toContain('no-store')
    const files = await zipOf(res)
    expect(files.map((f) => f.name)).toEqual(['1 - My NDA signed.pdf', '2 - My NDA signed.pdf', 'Signing certificate.pdf'])
    expect(await sha(files[0]!.bytes)).toBe(done.documents[0]!.sealedSha)
    expect(await sha(files[1]!.bytes)).toBe(done.documents[1]!.sealedSha)
    expect(await sha(files[2]!.bytes)).toBe(done.contract.certificateSha)

    const mine = await get(`${path}/download.zip`, sessions[HOST]!.cookie)
    expect(mine.headers.get('content-type')).toBe('application/zip')
    expect((await zipOf(mine)).map((f) => f.name)).toEqual(files.map((f) => f.name))

    // Only from the email does it start by itself; the button is always there.
    for (const [page, cookie, button] of [[link, '', `${link.slice(BASE.length)}/download.zip`], [path, sessions[HOST]!.cookie, `${path}/download.zip`]] as const) {
      const plain = await (await get(page, cookie)).text()
      expect(plain).toContain(`href="${button}" download data-download-all`)
      expect(plain).toContain('Download all (.zip)')
      expect(plain).not.toContain(START)
      expect(await (await get(`${page}?download=1`, cookie)).text()).toContain(START)
    }

    // A wrong token, another account, nobody signed in.
    expect((await get(`${link.slice(0, -4)}AAAA/download.zip`)).status).toBe(404)
    expect((await get(`${BASE}/s/nonsense/download.zip`)).status).toBe(404)
    expect((await get(`${path}/download.zip`, sessions[OTHER]!.cookie)).status).toBe(404)
    expect((await get(`${path}/download.zip`)).headers.get('location')).toBe('/login')

    // A file that is gone: no half a zip.
    await storage.delete(done.documents[1]!.sealedKey!)
    expect((await get(`${link}/download.zip`)).status).toBe(404)
    expect((await get(`${path}/download.zip`, sessions[HOST]!.cookie)).status).toBe(404)
  })

  it('brings a signed-out sender back to the download after the email sign-in', async () => {
    const path = `/dashboard/contracts/${'b2'.repeat(12)}?download=1`
    await db.prepare('UPDATE users SET onboarded_at = ? WHERE id = ?').bind(now(), HOST).run()
    /** `other`: the link is opened in a browser that never saw the dashboard page. */
    const signInByEmail = async (returnCookie: string, other = false) => {
      const asked = await app.fetch(new Request(`${BASE}/login`, { method: 'POST', body: new URLSearchParams({ email: `${HOST}@sign.test` }), headers: { cookie: returnCookie } }))
      expect(asked.status).toBe(200)
      const link = new URL(/https:\/\/punctual\.test\/auth\/callback\?\S+/.exec(email.sent.at(-1)!.text)![0])
      const kept = other ? '' : returnCookie
      // The emailed link shows "Sign in as …?", then its button.
      const page = await get(link.href, kept)
      const html = await page.text()
      const nonce = /name="nonce" value="([^"]*)"/.exec(html)![1]!
      const to = /name="to" value="([^"]*)"/.exec(html)?.[1]
      const body = new URLSearchParams({ token: link.searchParams.get('token')!, nonce, ...(to ? { to } : {}) })
      return app.fetch(new Request(`${BASE}/auth/callback`, { method: 'POST', body, headers: { cookie: [page.headers.get('set-cookie')!.split(';')[0], kept].filter(Boolean).join('; ') }, redirect: 'manual' }))
    }

    const sent = await get(path)
    expect(sent.headers.get('location')).toBe('/login')
    const returnCookie = sent.headers.get('set-cookie')!.split(';')[0]!
    // The sign-in page itself must not forget it.
    expect((await get('/login', returnCookie)).headers.get('set-cookie')).not.toContain('daybound_return')
    expect((await signInByEmail(returnCookie)).headers.get('location')).toBe(path)
    // Opened on another device: the link itself carries the page.
    expect((await signInByEmail(returnCookie, true)).headers.get('location')).toBe(path)
    expect((await signInByEmail('')).headers.get('location')).toBe('/dashboard')

    // Unfinished onboarding still comes first.
    await db.prepare('UPDATE users SET onboarded_at = NULL WHERE id = ?').bind(HOST).run()
    expect((await signInByEmail(returnCookie)).headers.get('location')).toBe('/dashboard/welcome')

    // Not a visit, or not a page under /dashboard/: nothing is remembered.
    expect((await get('/dashboard')).headers.get('set-cookie')).toBeNull()
    const image = await app.fetch(new Request(`${BASE}${path}`, { headers: { 'sec-fetch-dest': 'image' }, redirect: 'manual' }))
    expect(image.headers.get('set-cookie')).toBeNull()

    // A link someone tampered with leads nowhere else.
    const forged = await get('/auth/callback?token=x&to=https://evil.test/')
    expect(await forged.text()).not.toContain('evil.test')
    await db.prepare('UPDATE users SET onboarded_at = ? WHERE id = ?').bind(now(), HOST).run()
    await app.fetch(new Request(`${BASE}/login`, { method: 'POST', body: new URLSearchParams({ email: `${HOST}@sign.test` }) }))
    const link = new URL(/https:\/\/punctual\.test\/auth\/callback\?\S+/.exec(email.sent.at(-1)!.text)![0])
    const page = await get(`${link.href}&to=//evil.test`)
    const html = await page.text()
    expect(html).not.toContain('evil.test')
    const body = new URLSearchParams({ token: link.searchParams.get('token')!, nonce: /name="nonce" value="([^"]*)"/.exec(html)![1]!, to: '//evil.test/dashboard/' })
    const done = await app.fetch(new Request(`${BASE}/auth/callback`, { method: 'POST', body, headers: { cookie: page.headers.get('set-cookie')!.split(';')[0]! }, redirect: 'manual' }))
    expect(done.headers.get('location')).toBe('/dashboard')
  })

  it('asks for the code first, and starts the download after it', async () => {
    const full = await make({ people: [{ name: 'A', email: 'gate@example.test', auth: 'code', accessCode: 'blue-42' }] })
    await send(full.contract.id)
    const link = linkIn((await drain())[0]!)
    const enter = (path: string, body: Record<string, string>) => app.fetch(new Request(path, { method: 'POST', body: new URLSearchParams(body), redirect: 'manual' }))
    const first = await enter(`${link}/code`, { code: 'blue-42' })
    await finish(link, full, 'gate@example.test', first.headers.get('set-cookie')!.split(';')[0]!)
    const url = copyLink(await drain(), 'gate@example.test')

    expect((await get(`${link}/download.zip`)).status).toBe(404)
    expect((await get(`${link}/download.zip`, `db_sign_${full.recipients[0]!.id}=forged`)).status).toBe(404)
    const page = await (await get(url)).text()
    expect(page).toContain(`action="${link.slice(BASE.length)}/code?download=1"`)
    expect(page).not.toContain(START)
    const ok = await enter(`${link}/code?download=1`, { code: 'blue-42' })
    expect(ok.headers.get('location')).toBe(`${link.slice(BASE.length)}?download=1`)
    const cookie = ok.headers.get('set-cookie')!.split(';')[0]!
    expect(await (await get(url, cookie)).text()).toContain(START)
    expect((await get(`${link}/download.zip`, cookie)).status).toBe(200)
  })
})

describe('the signed PDFs attached to the email', () => {
  type Queued = Extract<QueueMessage, { kind: 'email' }>
  /** A completed contract, and its "signed by everyone" emails as they wait in the queue. */
  const completed = async (people: Setup['people']) => {
    const full = await make({ people })
    await send(full.contract.id)
    for (const m of await drain()) {
      const cookie = full.recipients.find((r) => r.email === m.to)!.auth === 'code'
        ? (await app.fetch(new Request(`${linkIn(m)}/code`, { method: 'POST', body: new URLSearchParams({ code: 'blue-42' }), redirect: 'manual' }))).headers.get('set-cookie')!.split(';')[0]!
        : ''
      await finish(linkIn(m), full, m.to, cookie)
    }
    let waiting: Queued[] = []
    while (queued.length) {
      const m = queued.shift()!
      if (m.kind === 'email') waiting.push(m)
      else await handleOne(m, ports)
    }
    waiting = waiting.filter((m) => m.message.subject.startsWith('Signed'))
    return { id: full.contract.id, to: (address: string) => waiting.find((m) => m.message.to === address)!, waiting }
  }
  /** What the provider is handed for one queued email. */
  const delivered = async (m: Queued, through: EnginePorts = ports, attempt = 1) => {
    await handleOne(m, through, attempt)
    return email.sent.at(-1)!
  }

  it('goes to the sender and everyone signing or getting a copy, and the button no longer downloads again', async () => {
    const { id, to, waiting } = await completed([{ name: 'A', email: 'att@example.test' }, { name: 'C', email: 'copy@example.test', role: 'copy' }])
    // A queue message holds 128 KB: the file is not in it.
    for (const m of waiting) expect(JSON.stringify(m).length).toBeLessThan(40_000)
    const done = (await signing().full(id))!
    for (const address of ['att@example.test', 'copy@example.test', `${HOST}@sign.test`]) {
      const queuedMail = to(address)
      const mail = await delivered(queuedMail)
      expect(mail.attachments!.map((f) => [f.filename, f.contentType])).toEqual([['My NDA signed.pdf', 'application/pdf'], ['Mutual NDA certificate.pdf', 'application/pdf']])
      const [signed, certificate] = mail.attachments!.map((f) => Uint8Array.from(atob(f.content), (ch) => ch.charCodeAt(0)))
      expect(await sha(signed!)).toBe(done.documents[0]!.sealedSha)
      expect(await sha(certificate!)).toBe(done.contract.certificateSha)
      const button = queuedMail.signedCopy!.link
      expect(queuedMail.message.text).toContain(`${button}?download=1`)
      expect(mail.text).toContain(button)
      expect(mail.html).toContain(`href="${button}"`)
      expect(mail.text + mail.html).not.toContain('download=1')
    }
  })

  it('keeps two documents of one name apart, and counts them together', async () => {
    const full = await make({ people: [{ name: 'A', email: 'two@example.test' }] })
    const path = `/dashboard/contracts/${full.contract.id}`
    await post(`${path}/documents`, { file: samplePdf, revision: String(full.contract.revision) })
    await send(full.contract.id)
    await finish(linkIn((await drain())[0]!), full, 'two@example.test')
    let m: Queued | undefined
    while (queued.length) {
      const next = queued.shift()!
      if (next.kind !== 'email') await handleOne(next, ports)
      else if (next.message.to === 'two@example.test' && next.message.subject.startsWith('Signed')) m = next
    }
    expect((await delivered(m!)).attachments!.map((f) => f.filename)).toEqual(['My NDA signed.pdf', 'My NDA signed (2).pdf', 'Mutual NDA certificate.pdf'])
    // Each file fits; the three together do not: none is attached.
    const big = { ...ports, blobStorage: { ...storage, size: async () => 4 * 1024 * 1024 } } as unknown as EnginePorts
    expect((await delivered(m!, big)).attachments).toBeUndefined()
  })

  it('leaves them off, with the download from the page, when they are too large, a file is gone, or sending keeps failing', async () => {
    const { id, to } = await completed([{ name: 'A', email: 'big@example.test' }])
    const m = to('big@example.test')
    const asQueued = async (through?: EnginePorts, attempt?: number) => {
      const mail = await delivered(m, through, attempt)
      expect(mail.attachments).toBeUndefined()
      expect(mail).toEqual(m.message)
      expect(mail.text).toContain('?download=1')
    }
    const withStorage = (more: Partial<typeof storage>) => ({ ...ports, blobStorage: { ...storage, ...more } }) as unknown as EnginePorts

    // Over the limit: not even read.
    await asQueued(withStorage({ size: async () => 11 * 1024 * 1024, get: async () => { throw new Error('read') } }))
    // Brevo takes less than the others.
    const four = { size: async () => 2 * 1024 * 1024 }
    await asQueued({ ...withStorage(four), config: { ...ports.config, emailDelivery: 'brevo' } } as EnginePorts)
    // Building it breaks off half way.
    await asQueued(withStorage({ get: async () => { throw new Error('storage down') } }))
    // Third try: the email matters more than the file.
    expect((await delivered(m, ports, 2)).attachments).toHaveLength(2)
    await asQueued(ports, 3)
    // A file is gone.
    await storage.delete((await signing().full(id))!.contract.certificateKey!)
    await asQueued()
  })

  it('is not put in the mailbox of someone who needs an access code', async () => {
    const { to } = await completed([{ name: 'A', email: 'locked@example.test', auth: 'code', accessCode: 'blue-42' }])
    expect(to('locked@example.test').signedCopy).toBeUndefined()
    expect(to(`${HOST}@sign.test`).signedCopy).toBeDefined()
  })
})

describe('the editor', () => {
  it('refuses a file that is not a PDF, and saves from an old window', async () => {
    const res = await post('/dashboard/contracts', { kind: 'contract', file: new File(['hello'], 'x.pdf') })
    expect(res.status).toBe(400)
    const full = await make({ people: [{ name: 'A', email: 'a@example.test' }] })
    const old = await post(`/dashboard/contracts/${full.contract.id}/save`, { revision: '1', data: '{}' })
    expect(old.status).toBe(409)
    expect((await signing().full(full.contract.id))!.recipients).toHaveLength(1)
  })
  it('adds and removes a second PDF, with its fields', async () => {
    const full = await make({ people: [{ name: 'A', email: 'a@example.test' }] })
    const path = `/dashboard/contracts/${full.contract.id}`
    expect(await (await post(`${path}/documents`, { file: samplePdf, revision: String(full.contract.revision) })).json()).toEqual({ ok: true })
    const two = (await signing().full(full.contract.id))!
    expect(two.documents).toHaveLength(2)
    expect(await (await post(`${path}/documents/remove`, { revision: String(two.contract.revision), document: two.documents[0]!.id })).json()).toEqual({ ok: true })
    const one = (await signing().full(full.contract.id))!
    expect(one.documents.map((d) => d.id)).toEqual([two.documents[1]!.id])
    expect(one.contract.fields).toEqual([])
    expect(await storage.get(two.documents[0]!.sourceKey)).toBeNull()
    expect(await send(full.contract.id)).toMatchObject({ ok: false })
  })
  it('is closed to everyone else', async () => {
    const full = await make({ people: [{ name: 'A', email: 'a@example.test' }] })
    const path = `/dashboard/contracts/${full.contract.id}`
    expect((await get(path, sessions[OTHER]!.cookie)).status).toBe(404)
    expect((await get(`${path}/file/${full.documents[0]!.id}`, sessions[OTHER]!.cookie)).status).toBe(404)
    for (const action of ['send', 'delete', 'copy', 'void', 'save']) expect((await post(`${path}/${action}`, {}, OTHER)).status, action).toBe(404)
    expect((await get(path)).status).not.toBe(200)
    expect((await get(`/avatars/${full.documents[0]!.sourceKey}`)).status).toBe(404)
  })
})

describe('sending later, reminding, closing', () => {
  it('goes out at its time, reminds, then expires', async () => {
    const full = await make({ people: [{ name: 'A', email: 'later@example.test' }] })
    const id = full.contract.id
    expect(await send(id, { at: String(now() + 2 * DAY) })).toMatchObject({ ok: true })
    await runSigningTasks(ports, now())
    expect(await drain()).toEqual([])
    shift = 2 * DAY + 60_000
    await runSigningTasks(ports, now())
    const [first] = await drain()
    expect(first!.to).toBe('later@example.test')
    shift += 3 * DAY + 60_000
    await Promise.all([runSigningTasks(ports, now()), runSigningTasks(ports, now())])
    expect((await drain()).filter((m) => m.to === 'later@example.test')).toHaveLength(1)
    shift += 40 * DAY
    await runSigningTasks(ports, now())
    expect(await status(id)).toBe('expired')
    expect((await drain()).map((m) => m.to)).toContain(`${HOST}@sign.test`)
    expect(await (await get(linkIn(first!))).text()).toContain('deadline has passed')
  })
  it('a declined or cancelled contract cannot be signed', async () => {
    const full = await make({ people: [{ name: 'A', email: 'a@example.test' }, { name: 'B', email: 'b@example.test' }] })
    await send(full.contract.id)
    const [a, b] = await drain()
    const res = await app.fetch(new Request(`${linkIn(a!)}/decline`, { method: 'POST', body: new URLSearchParams({ reason: 'Clause <4>' }) }))
    expect(res.status).toBe(303)
    expect(await status(full.contract.id)).toBe('declined')
    expect((await finish(linkIn(b!), full, 'b@example.test')).status).toBe(409)
    expect((await drain()).map((m) => m.to)).toContain(`${HOST}@sign.test`)
    expect(await (await get(`/dashboard/contracts/${full.contract.id}`, sessions[HOST]!.cookie)).text()).toContain('Clause &lt;4&gt;')

    const other = await make({ people: [{ name: 'A', email: 'a@example.test' }] })
    await send(other.contract.id)
    const [m] = await drain()
    await post(`/dashboard/contracts/${other.contract.id}/void`, { reason: 'Wrong file' })
    expect(await status(other.contract.id)).toBe('voided')
    expect((await finish(linkIn(m!), other, 'a@example.test')).status).toBe(409)
  })
  it('correcting an address kills the old link', async () => {
    const full = await make({ people: [{ name: 'A', email: 'wrong@example.test' }] })
    await send(full.contract.id)
    const [m] = await drain()
    await post(`/dashboard/contracts/${full.contract.id}/correct`, { person: full.recipients[0]!.id, name: 'A', email: 'right@example.test' })
    const [n] = await drain()
    expect(n!.to).toBe('right@example.test')
    expect((await get(linkIn(m!))).status).toBe(404)
    expect((await get(linkIn(n!))).status).toBe(200)
  })
})

describe('a scheduled contract', () => {
  const TZ = 'Europe/Berlin'
  /** Scheduled for in 2 days. The shared test account may upload 60 PDFs an hour, so some of these belong to the other one. */
  const later = async (to = 'planned@example.test', who = HOST) => {
    const full = await make({ people: [{ name: 'A', email: to }] }, who)
    const path = `/dashboard/contracts/${full.contract.id}`
    const at = Math.floor((now() + 2 * DAY) / 60_000) * 60_000
    expect(await (await post(`${path}/send`, { revision: String(full.contract.revision), at: String(at) }, who)).json()).toMatchObject({ ok: true })
    return { id: full.contract.id, path, at }
  }
  const stored = async (id: string) => (await signing().full(id))!
  const trail = async (id: string) => (await signing().events(id)).map((e) => e.kind)
  const page = async (path: string, who = HOST) => (await get(path, sessions[who]!.cookie)).text()
  /** What the editor sends: the whole contract, with one thing changed. */
  const edit = async (id: string, change: (data: Record<string, unknown>) => void = () => {}, who = HOST) => {
    const { contract: c, recipients } = await stored(id)
    const data: Record<string, unknown> = {
      title: c.title, message: c.message, ordered: c.ordered, remindDays: c.remindDays ?? '', deadlineDays: c.deadlineDays ?? '', paymentUrl: c.paymentUrl, uploadKeepDays: c.uploadKeepDays,
      recipients: recipients.map((r) => ({ id: r.id, role: r.role, name: r.name, email: r.email, auth: r.auth })), fields: c.fields, uploads: c.uploads,
    }
    change(data)
    return post(`/dashboard/contracts/${id}/save`, { revision: String(c.revision), data: JSON.stringify(data) }, who)
  }
  const act = async (id: string, action: string, body: Record<string, string> = {}, who = HOST) =>
    post(`/dashboard/contracts/${id}/${action}`, { revision: String((await stored(id)).contract.revision), ...body }, who)
  const local = (t: number) => {
    const w = toWallClock(t, TZ)
    const two = (n: number) => String(n).padStart(2, '0')
    return `${w.year}-${two(w.month)}-${two(w.day)}T${two(w.hour)}:${two(w.minute)}`
  }
  const shown = (t: number) => formatInZone(t, TZ, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })

  it('is edited in place: still scheduled, same time, and the trail says so once', async () => {
    const { id, path, at } = await later()
    const html = await page(path)
    expect(html).toContain(`Goes out ${shown(at)}`)
    for (const action of [`href="${path}/edit"`, `action="${path}/reschedule"`, `action="${path}/send-now"`, 'Change time', 'Send now']) expect(html).toContain(action)
    expect(html).not.toMatch(/Back to draft|\/unschedule|Cancel this contract/)

    const editor = await get(`${path}/edit`, sessions[HOST]!.cookie)
    expect(editor.status).toBe(200)
    const form = await editor.text()
    expect(form).toContain(`Scheduled. Goes out ${shown(at)}.`)
    expect(form).toContain('data-done')
    expect(form).not.toMatch(/data-send[ >]|data-later[ >]|data-delete[ >]/)

    // The editor saves on its way to Review too: that is no edit.
    expect(await (await edit(id)).json()).toMatchObject({ ok: true })
    expect(await trail(id)).toEqual(['created', 'scheduled'])
    for (const title of ['Mutual NDA v2', 'Mutual NDA v3']) expect(await (await edit(id, (d) => { d['title'] = title })).json()).toMatchObject({ ok: true, problems: [] })
    const before = await stored(id)
    expect(await (await post(`${path}/documents`, { file: samplePdf, revision: String(before.contract.revision) })).json()).toEqual({ ok: true })
    const after = await stored(id)
    expect(after.contract).toMatchObject({ status: 'scheduled', sendAt: at, title: 'Mutual NDA v3', reason: '' })
    expect(after.documents).toHaveLength(2)
    expect(await trail(id)).toEqual(['created', 'scheduled', 'edited'])

    // A later sitting is a new line; so is an edit after something else happened.
    shift = 2 * 3_600_000
    await edit(id, (d) => { d['message'] = 'See clause 4' })
    expect(await trail(id)).toEqual(['created', 'scheduled', 'edited', 'edited'])
    const activity = (await page(path)).split('cd-activity')[1]!
    expect(activity.match(/data-event="scheduled"/g)).toHaveLength(1)
    expect(activity).toContain(`<small>${shown(at)}</small>`)
    expect(activity).not.toContain('UTC')

    // It still goes out by itself, as edited.
    shift = 2 * DAY + 120_000
    await runSigningTasks(ports, now())
    const [mail] = await drain()
    expect(mail).toMatchObject({ to: 'planned@example.test' })
    expect(mail!.subject).toContain('Mutual NDA v3')
    expect(await status(id)).toBe('sent')
    expect((await get(`${path}/edit`, sessions[HOST]!.cookie)).headers.get('location')).toBe(path)
    expect((await edit(id, (d) => { d['title'] = 'Too late' })).status).toBe(409)
  })

  it('gets another time and nothing else, read in the sender\u2019s time zone', async () => {
    const { id, path, at } = await later('moved@example.test')
    const next = at + 3 * DAY + 90 * 60_000
    const moved = await act(id, 'reschedule', { when: local(next) })
    expect(moved.headers.get('location')).toBe(`${path}?note=retimed`)
    expect((await stored(id)).contract).toMatchObject({ status: 'scheduled', sendAt: next })
    expect((await signing().events(id)).at(-1)).toMatchObject({ kind: 'rescheduled', detail: sendTimeText(next) })

    // The same time again is not a change.
    expect((await act(id, 'reschedule', { when: local(next) })).headers.get('location')).toBe(path)
    expect(await trail(id)).toEqual(['created', 'scheduled', 'rescheduled'])
    const html = await page(path)
    expect(html).toContain(`Goes out ${shown(next)}`)
    expect(html).toContain(`value="${local(next)}"`)
    expect(html.split('cd-activity')[1]).toContain(`Time changed to </span>\n      <small>${shown(next)}</small>`)

    for (const when of [local(now() - DAY), local(now() + 400 * DAY), 'soon', '']) expect((await act(id, 'reschedule', { when })).status, when).toBe(400)
    expect((await post(`${path}/reschedule`, { revision: '1', when: local(next + DAY) })).status).toBe(400)
    expect((await stored(id)).contract.sendAt).toBe(next)

    // Its first time passes: nothing goes out.
    const { recipients } = await stored(id)
    await runSigningTasks(ports, now() + 2 * DAY + 120_000)
    await drain()
    expect(await status(id)).toBe('scheduled')
    expect((await stored(id)).recipients).toEqual(recipients)
  })

  it('goes out at once with Send now, through the usual send', async () => {
    const { id, path } = await later()
    expect((await post(`${path}/send-now`, { revision: '1' })).status).toBe(400)
    expect(await status(id)).toBe('scheduled')
    const res = await act(id, 'send-now')
    expect(res.headers.get('location')).toBe(`${path}?note=sent`)
    expect((await stored(id)).contract).toMatchObject({ status: 'sent', sendAt: null })
    expect((await drain()).map((m) => m.to)).toEqual(['planned@example.test'])
    expect(await trail(id)).toEqual(['created', 'scheduled', 'sent', 'notified'])
    // Sent once: its old time means nothing now.
    expect((await act(id, 'send-now')).status).toBe(400)
    await runSigningTasks(ports, now() + 2 * DAY + 120_000)
    expect((await trail(id)).filter((k) => k === 'sent' || k === 'notified')).toEqual(['sent', 'notified'])
  })

  it('is held at its time when it cannot go out, says why once, and waits for the sender', async () => {
    const { id, path, at } = await later('held@example.test')
    // Edited into something the editor would flag: a signer with no signature field.
    expect(await (await edit(id, (d) => { d['fields'] = [] })).json()).toMatchObject({ ok: true, problems: ['A: place a signature field.'] })
    expect(await page(path)).toContain('It will not go out until this is fixed: A: place a signature field.')

    shift = 2 * DAY + 120_000
    await runSigningTasks(ports, now())
    const mails = (await drain()).filter((m) => m.subject.startsWith('Not sent') || m.to === 'held@example.test')
    expect(mails.map((m) => m.to)).toEqual([`${HOST}@sign.test`])
    expect(mails[0]!.subject).toBe('Not sent: "Mutual NDA"')
    expect(mails[0]!.text).toContain('A: place a signature field.')
    expect(mails[0]!.text).toContain('nobody got an email')
    expect(mails[0]!.text).toContain(`${BASE}${path}`)
    expect((await stored(id)).contract).toMatchObject({ status: 'scheduled', sendAt: at, reason: 'A: place a signature field.' })
    expect((await signing().events(id)).at(-1)).toMatchObject({ kind: 'held', detail: 'A: place a signature field.' })

    // Not tried again, and no second email.
    shift += 600_000
    await Promise.all([runSigningTasks(ports, now()), runSigningTasks(ports, now())])
    expect((await drain()).filter((m) => m.subject.startsWith('Not sent') || m.to === 'held@example.test')).toEqual([])
    expect((await trail(id)).filter((k) => k === 'held')).toHaveLength(1)

    const html = await page(path)
    expect(html).toContain(`Not sent on ${shown(at)}`)
    expect(html).toContain('data-state="failed">Not sent')
    expect(html).not.toContain('Goes out')
    expect(await page('/dashboard/contracts')).toContain('data-state="failed">Not sent')
    expect(await (await get(`${path}/edit`, sessions[HOST]!.cookie)).text()).toContain(`Not sent on ${shown(at)}.`)

    // Still broken: Send now refuses, and it stays where it is.
    const refused = await act(id, 'send-now')
    expect(refused.status).toBe(400)
    expect(await refused.text()).toContain('A: place a signature field.')
    expect(await drain()).toEqual([])

    // Fixed in the editor, it stays held until the sender decides.
    const { documents, recipients } = await stored(id)
    const mark = { id: 'fixedsignature1', documentId: documents[0]!.id, recipientId: recipients[0]!.id, kind: 'signature', page: 0, x: 0.1, y: 0.1, w: 0.3, h: 0.05, label: '', group: '', options: [], required: true }
    expect(await (await edit(id, (d) => { d['fields'] = [mark] })).json()).toMatchObject({ ok: true, problems: [] })
    await runSigningTasks(ports, now())
    expect((await drain()).filter((m) => m.subject.startsWith('Not sent') || m.to === 'held@example.test')).toEqual([])
    expect(await status(id)).toBe('scheduled')
    expect((await act(id, 'send-now')).headers.get('location')).toBe(`${path}?note=sent`)
    expect((await drain()).map((m) => m.to)).toEqual(['held@example.test'])
    expect((await stored(id)).contract).toMatchObject({ status: 'sent', reason: '' })
  })

  it('a new time ends the hold, and it goes out then', async () => {
    const { id, path } = await later('retimed@example.test')
    const { fields } = (await stored(id)).contract
    await edit(id, (d) => { d['fields'] = [] })
    shift = 2 * DAY + 120_000
    await runSigningTasks(ports, now())
    expect((await drain()).filter((m) => m.subject.startsWith('Not sent')).map((m) => m.to)).toEqual([`${HOST}@sign.test`])
    await edit(id, (d) => { d['fields'] = fields })
    const next = Math.floor((now() + DAY) / 60_000) * 60_000
    expect((await act(id, 'reschedule', { when: local(next) })).headers.get('location')).toBe(`${path}?note=retimed`)
    expect((await stored(id)).contract).toMatchObject({ status: 'scheduled', sendAt: next, reason: '' })
    expect(await page(path)).toContain(`Goes out ${shown(next)}`)
    expect(await trail(id)).toEqual(['created', 'scheduled', 'edited', 'held', 'edited', 'rescheduled'])
    shift += DAY + 120_000
    await runSigningTasks(ports, now())
    expect((await drain()).filter((m) => m.to === 'retimed@example.test')).toHaveLength(1)
    expect(await status(id)).toBe('sent')
  })

  it('is held, not sent, when the server cannot send at its time', async () => {
    const { id } = await later('unsealed@example.test', OTHER)
    await runSigningTasks({ ...ports, seal: undefined } as unknown as EnginePorts, now() + 2 * DAY + 120_000)
    const mine = (await drain()).filter((m) => m.to === `${OTHER}@sign.test` || m.to === 'unsealed@example.test')
    expect(mine.map((m) => m.to)).toEqual([`${OTHER}@sign.test`])
    expect(mine[0]!.text).toContain('seal certificate is missing')
    expect((await stored(id)).contract).toMatchObject({ status: 'scheduled' })
    expect((await stored(id)).contract.reason).toContain('seal certificate is missing')
  })

  it('is not sent with Don\u2019t send: nobody is told, and it is closed', async () => {
    const { id, path } = await later('never@example.test', OTHER)
    const html = await page(path, OTHER)
    expect(html).toContain('<summary>Don’t send</summary>')
    expect(html).not.toContain('for the people you sent it to')
    const res = await act(id, 'void', { reason: 'ignored' }, OTHER)
    expect(res.headers.get('location')).toBe(`${path}?note=unsent`)
    expect((await stored(id)).contract).toMatchObject({ status: 'voided', reason: '' })
    expect(await drain()).toEqual([])
    expect(await page(`${path}?note=unsent`, OTHER)).toContain('Cancelled. Nothing was sent.')
    await runSigningTasks(ports, now() + 3 * DAY)
    expect((await drain()).filter((m) => m.to === 'never@example.test')).toEqual([])
  })

  it('keeps its new time against a run that picked it up under the old one', async () => {
    const { id, path, at } = await later('raced@example.test', OTHER)
    // Not sendable either: a run on the old time must not hold it for that.
    await edit(id, (d) => { d['fields'] = [] }, OTHER)
    const old = (await stored(id)).contract.revision
    const next = at + 3 * DAY
    expect((await act(id, 'reschedule', { when: local(next) }, OTHER)).headers.get('location')).toBe(`${path}?note=retimed`)
    expect((await stored(id)).contract.revision).toBe(old + 1)

    // The run listed it as due just before the time changed.
    const listed = {
      ...ports,
      repositories: (scope: RequestScope) => {
        const repos = ports.repositories(scope)
        return { ...repos, signing: { ...repos.signing, dueIds: async (what: 'scheduled', t: number) => (what === 'scheduled' ? [id] : repos.signing.dueIds(what, t)) } }
      },
    } as unknown as EnginePorts
    await runSigningTasks(listed, at + 120_000)
    // Or had read it already: what it read is no longer the contract.
    expect(await sendContract(ports, id, 'scheduled', old)).toMatchObject({ ok: false, stale: true })
    expect(await signing().hold(id, old, 'Old time', { at: now(), kind: 'held' })).toBe(false)
    expect((await drain()).filter((m) => m.to === 'raced@example.test' || m.subject.startsWith('Not sent'))).toEqual([])
    expect((await stored(id)).contract).toMatchObject({ status: 'scheduled', sendAt: next, reason: '' })
    expect(await trail(id)).toEqual(['created', 'scheduled', 'edited', 'rescheduled'])
  })

  it('waits while its sender is changing it, and goes out once they have stopped', async () => {
    const { id, at } = await later('midway@example.test', OTHER)
    const { fields } = (await stored(id)).contract
    const mine = async () => (await drain()).filter((m) => m.to === 'midway@example.test' || m.subject.startsWith('Not sent'))
    // A minute before its time the sender is halfway through a change: as it stands it could not go out.
    shift = 2 * DAY - 60_000
    await edit(id, (d) => { d['fields'] = [] }, OTHER)
    shift = at - Date.now() + 120_000
    await runSigningTasks(ports, now())
    expect(await mine()).toEqual([])
    expect((await stored(id)).contract).toMatchObject({ status: 'scheduled', reason: '' })
    // Still at it, 9 minutes on. Even a save that changes nothing says the editor is open.
    shift += 9 * 60_000
    await edit(id, (d) => { d['fields'] = fields }, OTHER)
    await edit(id, () => {}, OTHER)
    shift += 9 * 60_000
    await runSigningTasks(ports, now())
    expect(await mine()).toEqual([])
    expect(await status(id)).toBe('scheduled')
    // 10 quiet minutes later it goes out, as they left it.
    shift += 2 * 60_000
    await runSigningTasks(ports, now())
    expect((await mine()).map((m) => m.to)).toEqual(['midway@example.test'])
    expect((await stored(id)).contract).toMatchObject({ status: 'sent', fields })
    expect((await trail(id)).filter((k) => k === 'held')).toEqual([])
  })

  it('swaps a PDF in one step: it never holds both, and the fields move over', async () => {
    const { id, path } = await later('swap@example.test', OTHER)
    const before = await stored(id)
    const old = before.documents[0]!
    const file = new File([await samplePdf.arrayBuffer()], 'Final NDA.pdf', { type: 'application/pdf' })
    expect((await post(`${path}/documents/replace`, { file, document: old.id, revision: String(before.contract.revision) }, HOST)).status).toBe(404)
    expect((await post(`${path}/documents/replace`, { file, document: old.id, revision: '1' }, OTHER)).status).toBe(409)
    expect((await post(`${path}/documents/replace`, { file: new File(['no'], 'x.pdf'), document: old.id, revision: String(before.contract.revision) }, OTHER)).status).toBe(400)
    expect(await stored(id)).toEqual(before)
    expect(await (await post(`${path}/documents/replace`, { file, document: old.id, revision: String(before.contract.revision) }, OTHER)).json()).toEqual({ ok: true })
    const after = await stored(id)
    expect(after.documents).toHaveLength(1)
    expect(after.documents[0]).toMatchObject({ name: 'Final NDA', position: old.position })
    expect(after.documents[0]!.id).not.toBe(old.id)
    expect(after.contract).toMatchObject({ status: 'scheduled', sendAt: before.contract.sendAt, revision: before.contract.revision + 1 })
    expect(after.contract.fields).toEqual(before.contract.fields.map((f) => ({ ...f, documentId: after.documents[0]!.id })))
    expect(await storage.get(old.sourceKey)).toBeNull()
    expect(await storage.get(after.documents[0]!.sourceKey)).not.toBeNull()
    expect(await trail(id)).toEqual(['created', 'scheduled', 'edited'])
    // The only PDF can be replaced, not removed.
    expect((await post(`${path}/documents/remove`, { document: after.documents[0]!.id, revision: String(after.contract.revision) }, OTHER)).status).toBe(400)
    expect(await page(`${path}/edit`, OTHER)).toContain('10 minutes after your last change')
  })

  it('tells the sender of a hold even when the email could not be queued at first', async () => {
    const { id } = await later('untold@example.test', OTHER)
    await edit(id, (d) => { d['fields'] = [] }, OTHER)
    shift = 2 * DAY + 120_000
    const down = { ...ports, queue: { async send() { throw new Error('queue down') }, async sendBatch() { throw new Error('queue down') } } } as unknown as EnginePorts
    await runSigningTasks(down, now())
    expect((await stored(id)).contract).toMatchObject({ status: 'scheduled', reason: '' })
    expect(await trail(id)).toEqual(['created', 'scheduled', 'edited'])
    shift += 300_000
    await runSigningTasks(ports, now())
    const told = (await drain()).filter((m) => m.subject.startsWith('Not sent'))
    expect(told.map((m) => m.to)).toEqual([`${OTHER}@sign.test`])
    expect((await stored(id)).contract.reason).toBe('A: place a signature field.')
    expect(await trail(id)).toEqual(['created', 'scheduled', 'edited', 'held'])
  })

  it('is closed to every other account', async () => {
    const { id, path, at } = await later()
    const before = await stored(id)
    expect((await get(`${path}/edit`, sessions[OTHER]!.cookie)).status).toBe(404)
    expect((await get(`${path}/edit`)).status).not.toBe(200)
    const revision = String(before.contract.revision)
    for (const [action, body] of [['reschedule', { when: local(at + DAY) }], ['send-now', {}], ['void', {}], ['documents/remove', { document: before.documents[0]!.id }]] as const) {
      expect((await post(`${path}/${action}`, { revision, ...body }, OTHER)).status, action).toBe(404)
    }
    expect((await edit(id, (d) => { d['title'] = 'Theirs now' }, OTHER)).status).toBe(404)
    expect((await post(`${path}/documents`, { file: samplePdf, revision }, OTHER)).status).toBe(404)
    // Without the session's token, even the owner's request is refused.
    const form = new FormData()
    form.append('revision', revision)
    const forged = await app.fetch(new Request(`${BASE}${path}/send-now`, { method: 'POST', body: form, headers: { cookie: sessions[HOST]!.cookie }, redirect: 'manual' }))
    expect(forged.status).toBe(403)
    expect(await stored(id)).toEqual(before)
    expect(await trail(id)).toEqual(['created', 'scheduled'])
    expect(await drain()).toEqual([])
  })
})

describe('extra checks', () => {
  it('asks for the access code before anything of the contract shows', async () => {
    const full = await make({ people: [{ name: 'A', email: 'a@example.test', auth: 'code', accessCode: 'blue-42' }] })
    expect(full.recipients[0]!.accessHash).toBeTruthy()
    expect(JSON.stringify(full)).not.toContain('blue-42')
    await send(full.contract.id)
    const [m] = await drain()
    const link = linkIn(m!)
    expect(await (await get(link)).text()).not.toContain('sg-data')
    expect((await get(`${link}/download.zip`)).status).toBe(404)
    expect((await get(`${link}/file/${full.documents[0]!.id}`)).status).toBe(404)
    expect((await finish(link, full, 'a@example.test')).status).toBe(403)
    const enter = (code: string) => app.fetch(new Request(`${link}/code`, { method: 'POST', body: new URLSearchParams({ code }), redirect: 'manual' }))
    expect((await enter('red')).status).toBe(400)
    const ok = await enter('blue-42')
    expect(ok.status).toBe(303)
    const cookie = ok.headers.get('set-cookie')!.split(';')[0]!
    expect(await (await get(link, cookie)).text()).toContain('sg-data')
    expect((await finish(link, full, 'a@example.test', cookie)).body).toEqual({ ok: true })
  })
  it('emails a one-time code that works once, and stops guessing', async () => {
    const full = await make({ people: [{ name: 'A', email: 'a@example.test', auth: 'email' }] })
    await send(full.contract.id)
    const [m] = await drain()
    const link = linkIn(m!)
    const form = (body: Record<string, string>) => app.fetch(new Request(`${link}/code`, { method: 'POST', body: new URLSearchParams(body), redirect: 'manual' }))
    const ask = async () => {
      await form({ send: '1' })
      return /\b\d{6}\b/.exec(email.sent.at(-1)!.text)![0]
    }
    const code = await ask()
    expect((await form({ code })).status).toBe(303)
    expect((await form({ code })).status).toBe(400)
    const fresh = await ask()
    for (let i = 0; i < 5; i++) await form({ code: fresh === '000000' ? '111111' : '000000' })
    expect((await form({ code: fresh })).status).toBe(400)
  })
})

describe('files from the signer', () => {
  it('are asked after signing, private to the host, and deleted in time', async () => {
    const full = await make({ people: [{ name: 'A', email: 'files@example.test' }], uploads: [{ person: 0, label: 'Photo of your ID' }] })
    const id = full.contract.id
    await send(id)
    const [m] = await drain()
    const link = linkIn(m!)
    const request = full.contract.uploads[0]!.id
    const give = (file: File) => {
      const form = new FormData()
      form.append('request', request)
      form.append('file', file)
      return app.fetch(new Request(`${link}/upload`, { method: 'POST', body: form, redirect: 'manual' }))
    }
    await give(new File([png() as unknown as ArrayBuffer], 'id.png'))
    expect(await signing().uploads(id)).toEqual([])
    await finish(link, full, 'files@example.test')
    await drain()
    expect(await status(id)).toBe('completed')
    const pendingFiles = await (await get(link)).text()
    expect(pendingFiles).toContain('Photo of your ID')
    expect(pendingFiles).toContain('Upload 1 required file')
    expect(pendingFiles).not.toContain('You can close this page.')
    shift = 3 * DAY + 60_000
    await runSigningTasks(ports, now())
    expect((await drain()).map((x) => x.to)).toContain('files@example.test')

    expect((await give(new File(['<html>'], 'id.png'))).status).toBe(400)
    expect((await give(new File([png() as unknown as ArrayBuffer], 'id"x.png'))).status).toBe(303)
    const receipt = await (await get(link)).text()
    expect(receipt).toContain('You can close this page.')
    const [upload] = await signing().uploads(id)
    expect(receipt).toContain(`Received · ${upload!.fileName}`)
    expect(receipt).toContain('Download all (.zip)')
    expect(receipt).toContain('>Replace</summary>')
    const bundle = await get(`${link}/download.zip`)
    expect(Object.keys(unzipSync(new Uint8Array(await bundle.arrayBuffer())))).toEqual(['1 - My NDA signed.pdf', 'Signing certificate.pdf'])
    expect((await get(`/dashboard/contracts/${id}/uploads/${upload!.id}`, sessions[OTHER]!.cookie)).status).toBe(404)
    const file = await get(`/dashboard/contracts/${id}/uploads/${upload!.id}`, sessions[HOST]!.cookie)
    expect(file.status).toBe(200)
    expect(file.headers.get('content-disposition')).toMatch(/^attachment/)
    expect((await signing().events(id)).map((e) => e.kind)).toContain('upload_opened')

    shift += 31 * DAY
    await runSigningTasks(ports, now())
    expect(await storage.get(upload!.blobKey)).toBeNull()
    expect((await get(`/dashboard/contracts/${id}/uploads/${upload!.id}`, sessions[HOST]!.cookie)).status).toBe(404)
  })
})

describe('design workflow safeguards', () => {
  it('keeps the event reference through upload and retry, never taking a return URL', async () => {
    const eventDraft = crypto.randomUUID()
    const url = '/dashboard/contracts?tab=templates&eventDraft=' + eventDraft
    const page = await (await get(url, sessions[HOST]!.cookie)).text()
    expect(page).toContain('data-event-cancel')
    expect(page).toContain(`name="eventDraft" value="${eventDraft}"`)
    expect(await (await get(url + 'evil', sessions[HOST]!.cookie)).text()).not.toContain('data-event-cancel')
    const retry = await post('/dashboard/contracts', { kind: 'template', eventDraft })
    expect(await retry.text()).toContain('data-event-cancel')
    const success = await post('/dashboard/contracts', { kind: 'template', eventDraft, file: samplePdf })
    expect(success.headers.get('location')).toContain('?eventDraft=' + eventDraft)
  })

  it('refuses to send or schedule a different revision and sanitises copied template identities', async () => {
    const full = await make({ people: [{ name: 'Dana', email: 'dana@example.test', auth: 'code', accessCode: 'test-secret' }] })
    const path = `/dashboard/contracts/${full.contract.id}`
    expect((await post(path + '/send', {})).status).toBe(409)
    expect((await post(path + '/send', { revision: '1', at: String(now() + DAY) })).status).toBe(409)
    expect((await post(path + '/copy', { revision: '1' })).status).toBe(400)
    expect(await status(full.contract.id)).toBe('draft')
    const copy = await post(path + '/copy', { kind: 'template', revision: String(full.contract.revision) })
    const saved = await signing().full(copy.headers.get('location')!.split('/').pop()!)
    expect(saved!.recipients[0]).toMatchObject({ name: '', email: '', accessHash: null })
  })

  it('creates a single reviewable booking draft for the host and surfaces its status on Overview', async () => {
    const template = await make({ kind: 'template', people: [{ name: '', email: '' }] })
    // Keep this draft newer than the preceding retention tests' future-dated records.
    shift = 60 * DAY
    const id = 'bk_design'
    await db.prepare(`INSERT INTO bookings (id,event_type_id,host_user_id,host_user_ids_json,guest_name,guest_email,guest_timezone,start_utc,end_utc,status,created_at,manage_token_hash)
      VALUES (?,?,?,?,?,?,?,?,?,'confirmed',?,?)`).bind(id, ET, HOST, JSON.stringify([HOST]), 'Ava Guest', 'ava@example.test', 'Europe/London', now()+DAY, now()+DAY+1800000, now(), 'hash-design').run()
    const path = `/dashboard/bookings/${id}`
    const form = { do: 'draft', template: template.contract.id }
    expect((await post(path + '/contract', form, OTHER)).status).toBe(404)
    expect(await (await get(path, sessions[HOST]!.cookie)).text()).toContain('Prepare contract')
    const draft = await post(path + '/contract', form)
    const result = await signing().full(draft.headers.get('location')!.split('/').pop()!)
    expect(result!.contract).toMatchObject({ status: 'draft', bookingId: id })
    expect(result!.recipients[0]).toMatchObject({ name: 'Ava Guest', email: 'ava@example.test' })
    await post(path + '/contract', form)
    expect(await signing().forBooking(id)).toHaveLength(1)
    const overview = await signing().overview(HOST, HOST + '@sign.test', [id], now())
    expect(overview.bookings).toContainEqual({ id, label: 'Draft' })
    expect(overview.items.some(i => i.contract.id === result!.contract.id)).toBe(true)
    await db.prepare('UPDATE bookings SET status=? WHERE id=?').bind('cancelled', id).run()
  })
})

describe('contract settings on event types', () => {
  const editor = async (target: string) => (await get(`/dashboard/event-types/${target}`, sessions[HOST]!.cookie)).text()
  const basics = { title: 'Planning', slug: 'planning', durationMinutes: '30', locationType: 'google_meet', active: '1' }

  it('returns to the editable template after creating the first event, then connects only on confirmation', async () => {
    const { contract } = await make({ kind: 'template', people: [{ name: '', email: '' }] }, OTHER)
    const page = (path: string) => get(path, sessions[OTHER]!.cookie)
    const base = `/dashboard/contracts/${contract.id}`
    const choose = await page(`/dashboard/event-types?template=${contract.id}&from=review`)
    const url = choose.headers.get('location')!
    expect(url).toBe(`/dashboard/event-types/new?forTemplate=${contract.id}`)
    const html = await (await page(url)).text()
    expect(html).toContain('Create &amp; return')
    expect(html).toContain('Mutual NDA')
    expect(html).not.toContain('id="sendContract"')
    expect(html).toContain(`href="${base}?step=review">Cancel`)
    expect((await get(url, sessions[HOST]!.cookie)).status).toBe(404)
    const form = { ...basics, slug: 'review-first-event', forTemplate: contract.id }
    const invalid = await post('/dashboard/event-types', { ...form, title: '' }, OTHER)
    expect(invalid.status).toBe(400)
    expect(await invalid.text()).toContain(`name="forTemplate" value="${contract.id}"`)
    const created = await post('/dashboard/event-types', form, OTHER)
    expect(created.status).toBe(303)
    const back = created.headers.get('location')!
    const event = new URL(back, BASE).searchParams.get('event')!
    expect(back).toBe(`${base}?step=review&event=${event}&created=1`)
    expect(await signing().rule(event)).toBeNull()
    const review = await (await page(back)).text()
    expect(review).toContain('Event type created')
    expect(review).toContain('Connect &amp; finish')
    expect(review).toContain('>Hello</textarea>')
    expect(review).toContain('>Planning</h2>')
    const data = JSON.parse(review.match(/id="ce-data">([^<]+)<\/script>/)![1]!)
    expect(data.review).toBe(true)
    expect(data.connection.eventId).toBe(event)
    expect(data.fields).toHaveLength(2)
    expect((await page(`${base}?step=review&event=${ET}`)).status).toBe(404)
    const connect = { event, eventRevision: data.connection.revision, revision: String(contract.revision), timing: 'after' }
    expect((await post(base + '/connect', { ...connect, event: ET }, OTHER)).status).toBe(404)
    expect((await post(base + '/connect', { ...connect, timing: 'unknown' }, OTHER)).status).toBe(400)
    expect((await post(base + '/connect', { ...connect, revision: '0' }, OTHER)).status).toBe(409)
    expect(await signing().rule(event)).toBeNull()
    const confirmed = await post(base + '/connect', connect, OTHER)
    expect(await confirmed.json()).toEqual({ ok: true, to: `/dashboard/contracts?tab=templates&connected=${event}` })
    expect(await signing().rule(event)).toMatchObject({ templateId: contract.id, timing: 'after', userId: OTHER })
    expect((await post(base + '/connect', connect, OTHER)).status).toBe(409)
    await signing().deleteRule(event)
    await db.prepare('DELETE FROM event_types WHERE id=?').bind(event).run()
  })

  it('chooses an existing event inside review and refuses to replace a connection made in another tab', async () => {
    const { contract } = await make({ kind: 'template', people: [{ name: '', email: '' }] })
    const path = `/dashboard/contracts/${contract.id}`
    const chooser = await (await get(`/dashboard/event-types?template=${contract.id}&from=review`, sessions[HOST]!.cookie)).text()
    expect(chooser).toContain(`${path}?step=review&amp;event=${ET}`)
    expect(chooser).toContain(`/dashboard/event-types/new?forTemplate=${contract.id}`)
    const review = async () => (await get(`${path}?step=review&event=${ET}`, sessions[HOST]!.cookie)).text()
    const revision = (html: string) => JSON.parse(html.match(/id="ce-data">([^<]+)<\/script>/)![1]!).connection.revision
    const connect = { event: ET, eventRevision: revision(await review()), revision: String(contract.revision), timing: 'booked' }
    const other = await make({ kind: 'template', people: [{ name: '', email: '' }] })
    await post(`/dashboard/event-types/${ET}/contract`, { template: other.contract.id, timing: 'after' })
    expect((await post(path + '/connect', connect)).status).toBe(409)
    expect((await signing().rule(ET))?.templateId).toBe(other.contract.id)
    const refreshed = await review()
    expect(refreshed).toContain('Replace &amp; finish')
    expect((await post(path + '/connect', { ...connect, eventRevision: revision(refreshed) })).status).toBe(200)
    expect((await signing().rule(ET))?.templateId).toBe(contract.id)
    await signing().deleteRule(ET)
  })

  it('starts off on new and existing events and only preselects a template on an explicit link', async () => {
    const template = (await make({ kind: 'template', people: [{ name: '', email: '' }] })).contract.id
    for (const target of ['new', ET]) {
      const html = await editor(target)
      const form = html.slice(html.indexOf('id="event-editor"'), html.indexOf('</form>', html.indexOf('id="event-editor"')))
      expect(form).toContain('>Send contract</span>')
      expect(form).toMatch(/id="sendContract"[^>]+/)
      expect(form).not.toMatch(/id="sendContract"[^>]+checked/)
      expect(form).toContain('existing bookings that haven’t ended yet')
      expect(form).toContain('Mutual NDA · Ready')
      expect(form).toContain('data-new-template')
    }
    const path = `/dashboard/event-types?template=${template}`
    const chooser = await (await get(path, sessions[HOST]!.cookie)).text()
    expect(chooser).toContain(`/dashboard/event-types/new?template=${template}#contract`)
    expect(chooser).toContain(`/dashboard/event-types/${ET}?template=${template}#contract`)
    expect((await get(path, sessions[OTHER]!.cookie)).status).toBe(404)
    const proposed = await editor(`${ET}?template=${template}`)
    expect(proposed).toMatch(/id="sendContract"[^>]+checked/)
    expect(proposed).toContain(`value="${template}" selected`)
    expect(proposed).toContain('class="db-savebar is-shown"')
    expect(await signing().rule(ET)).toBeNull()
  })

  it('keeps the event draft reference through a template upload', async () => {
    const eventDraft = crypto.randomUUID()
    const upload = await (await get(`/dashboard/contracts?tab=templates&eventDraft=${eventDraft}`, sessions[HOST]!.cookie)).text()
    expect(upload).toContain(`name="eventDraft" value="${eventDraft}"`)
    expect(upload).toContain('data-event-cancel')
    const response = await post('/dashboard/contracts', { kind: 'template', file: samplePdf, eventDraft })
    expect(response.headers.get('location')).toContain(`?eventDraft=${eventDraft}`)
    expect(await editor('new')).toContain('Needs setup')
  })

  it('explains what guests receive when the signing role is assigned to someone else', async () => {
    for (const [role, text] of [['approver', 'review and approve'], ['copy', 'finished PDF by email']] as const) {
      const { contract } = await make({
        kind: 'template', people: [{ name: 'Owner', email: 'owner@example.test' }, { name: '', email: '', role }],
      })
      const html = await editor(`new?template=${contract.id}`)
      const status = html.slice(html.indexOf('id="ct-readiness"')).split('</p>')[0]
      expect(status).toContain(text)
      expect(status).not.toContain('email to sign')
    }
  })

  it('validates both parts before writing, keeps the choices after errors, and saves or removes a rule with the event', async () => {
    const template = (await make({ kind: 'template', people: [{ name: '', email: '' }] })).contract.id
    const unready = (await make({ kind: 'template', people: [{ name: 'Fixed', email: 'fixed@example.test' }] })).contract.id
    const data = { ...basics, contractSettings: '1', sendContract: '1', template, timing: 'after' }
    const invalid = await post('/dashboard/event-types', { ...data, title: '' })
    expect(invalid.status).toBe(400)
    const html = await invalid.text()
    expect(html).toContain(`value="${template}" selected`)
    expect(html).toContain('value="after" selected')
    for (const other of [unready, '', 'not-ours']) {
      expect((await post('/dashboard/event-types', { ...data, template: other })).status).toBe(400)
    }
    expect((await post('/dashboard/event-types', data, OTHER)).status).toBe(400)
    expect(await db.prepare("SELECT id FROM event_types WHERE slug='planning'").first()).toBeNull()
    expect((await post('/dashboard/event-types', data)).status).toBe(302)
    const id = (await db.prepare("SELECT id FROM event_types WHERE slug='planning'").first<string>('id'))!
    const path = `/dashboard/event-types/${id}`
    expect(await signing().rule(id)).toMatchObject({ templateId: template, timing: 'after', userId: HOST })
    expect((await post(path, { ...data, timing: 'booked', template: unready, title: 'Rejected' })).status).toBe(400)
    expect(await db.prepare('SELECT title FROM event_types WHERE id=?').bind(id).first('title')).toBe('Planning')
    expect((await signing().rule(id))!.timing).toBe('after')
    expect((await post(path, { ...data, timing: 'booked' })).status).toBe(302)
    expect((await signing().rule(id))!.timing).toBe('booked')
    expect((await post(path, basics)).status).toBe(302)
    expect((await signing().rule(id))!.templateId).toBe(template)
    expect((await post(path, { ...basics, contractSettings: '1' })).status).toBe(302)
    expect(await signing().rule(id)).toBeNull()
  })
})

describe('after a booking', () => {
  const book = async (id: string, start: number, more: { rescheduleOf?: string; status?: string } = {}) => {
    await db.prepare(
      `INSERT INTO bookings (id,event_type_id,host_user_id,host_user_ids_json,guest_name,guest_email,guest_timezone,start_utc,end_utc,status,reschedule_of,created_at,manage_token_hash)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(id, ET, HOST, JSON.stringify([HOST]), 'Grace Guest', 'grace@example.test', 'Europe/London', start, start + 1_800_000, more.status ?? 'confirmed', more.rescheduleOf ?? null, now(), `hash-${id}`).run()
  }
  let template: FullContract
  beforeAll(async () => {
    shift = 0
    template = await make({ kind: 'template', people: [{ name: '', email: '' }], uploads: [{ person: 0, label: 'Photo of your ID' }] })
    const res = await post(`/dashboard/event-types/${ET}/contract`, { template: template.contract.id, timing: 'after' })
    expect(res.headers.get('location')).toContain('contract=saved')
    const editor = await (await get(`/dashboard/event-types/${ET}?contract=saved`, sessions[HOST]!.cookie)).text()
    expect(editor).toContain('Sends Mutual NDA after the meeting')
  })
  it('shows event names and timing on the template, and the linked template on each event', async () => {
    const id = template.contract.id
    const open = async (path: string) => (await get(path, sessions[HOST]!.cookie)).text()
    const url = '/dashboard/contracts?tab=templates'
    const list = await open(url + '&connected=' + ET)
    expect(list).toContain('Mutual NDA connected to Intro call.')
    expect(list).toContain('Booking guest · Connected to 1 event type')
    expect(list).toContain(`href="/dashboard/event-types/${ET}#contract"`)
    expect(list).toContain('Intro call</span><small>After meeting')
    expect(list).toContain('Connect another')
    const overview = await open('/dashboard')
    expect(overview).toContain(`class="db-et-template" href="/dashboard/contracts/${id}"`)
    expect(overview).toContain('Mutual NDA</span>')
    expect(overview).toContain('<small>After meeting</small>')
    expect(await open(url + '&connected=unknown')).not.toContain('Mutual NDA connected to')

    const team = 'sign_links_team'
    await db.prepare('INSERT INTO teams (id,slug,name,created_at) VALUES (?,?,?,?)').bind(team, 'links-team', 'Admin team', now()).run()
    await db.prepare("INSERT INTO team_members (team_id,user_id,role) VALUES (?,?,'owner')").bind(team, HOST).run()
    const events = ['et_alpha', 'et_zulu']
    try {
      for (const event of events) {
        await db.prepare("INSERT INTO event_types (id,owner_team_id,scheduling_type,slug,title,duration_minutes,location_type,active,created_at) VALUES (?,?,'collective',?,?,30,'google_meet',1,?)")
          .bind(event, team, event, event + ' <Zoom>', now()).run()
        expect(await signing().setRule({ eventTypeId: event, templateId: id, userId: HOST, timing: 'booked', enabledAt: now() })).toBe(true)
      }
      const many = await open(url)
      expect(many).toContain('Connected to 3 event types')
      expect(many).toContain('et_alpha &lt;Zoom&gt;</span><small>On booking')
      expect(many).toContain('<details><summary>1 more')
      expect(many).toContain('et_zulu &lt;Zoom&gt;')
      expect(await open('/dashboard/contracts/' + id)).toContain('et_zulu &lt;Zoom&gt;')
      await db.prepare("UPDATE team_members SET role='member' WHERE team_id=?").bind(team).run()
      expect(await open(url)).not.toContain('et_alpha')
    } finally {
      await db.batch([
        db.prepare('DELETE FROM sign_rules WHERE event_type_id IN (?,?)').bind(...events),
        db.prepare('DELETE FROM event_types WHERE owner_team_id=?').bind(team),
        db.prepare('DELETE FROM team_members WHERE team_id=?').bind(team),
        db.prepare('DELETE FROM teams WHERE id=?').bind(team),
      ])
    }
  })

  it('freezes connected templates and refuses to connect a revision that changed', async () => {
    const c = template.contract
    const rule = (await signing().rule(ET))!
    expect(await signing().setRule({ ...rule, timing: 'booked' }, c.revision - 1)).toBe(false)
    expect((await signing().rule(ET))!.timing).toBe('after')
    const path = `/dashboard/contracts/${c.id}`
    const page = await (await get(path, sessions[HOST]!.cookie)).text()
    expect(page).toContain('Edit a copy')
    expect(page).not.toContain('ce-data')
    expect((await post(path + '/documents', { revision: String(c.revision), file: samplePdf })).status).toBe(409)
    expect(await signing().removeDocument(c.id, template.documents[0]!.id, now(), c.revision)).toBe(false)
    expect(await signing().saveDraft(c.id, c.revision, { ...c, title: 'Accidental change', recipients: template.recipients }, now())).toBe(false)
    expect((await signing().full(c.id))!.contract.title).toBe(c.title)
    const copy = await post(path + '/copy', { revision: String(c.revision), kind: 'template' })
    expect(copy.headers.get('location')).not.toBe(path)
    expect((await signing().rule(ET))!.templateId).toBe(c.id)
  })
  const of = async (booking: string) => (await signing().forBooking(booking))[0]

  it('sends the template when the meeting has ended, once, with the guest filled in', async () => {
    await book('bk_after', now() + 3_600_000)
    await runSigningTasks(ports, now())
    expect(await of('bk_after')).toBeUndefined()
    expect(await (await get('/dashboard/bookings/bk_after', sessions[HOST]!.cookie)).text()).toContain('goes out when the meeting ends')
    shift = 2 * 3_600_000
    await Promise.all([runSigningTasks(ports, now()), runSigningTasks(ports, now())])
    const mails = await drain()
    expect(mails.map((m) => m.to)).toEqual(['grace@example.test'])
    const made = (await signing().full((await of('bk_after'))!.id))!
    expect(made.recipients[0]).toMatchObject({ name: 'Grace Guest', email: 'grace@example.test' })
    expect((await finish(linkIn(mails[0]!), made, 'grace@example.test')).body).toEqual({ ok: true })
    expect(await (await get(linkIn(mails[0]!))).text()).toContain('Photo of your ID')
    await runSigningTasks(ports, now())
    expect(await signing().forBooking('bk_after')).toHaveLength(1)
  })
  it('sends nothing for a cancelled meeting, or one the host stopped', async () => {
    await book('bk_gone', now() + 3_600_000, { status: 'cancelled' })
    await book('bk_noshow', now() + 3_600_000)
    expect((await post('/dashboard/bookings/bk_noshow/contract', { do: 'stop' }, OTHER)).status).toBe(404)
    await post('/dashboard/bookings/bk_noshow/contract', { do: 'stop' })
    shift = 2 * 3_600_000
    await runSigningTasks(ports, now())
    expect(await drain()).toEqual([])
    await post('/dashboard/bookings/bk_noshow/contract', { do: 'resume' })
    expect((await drain()).map((m) => m.to)).toEqual(['grace@example.test'])
  })
  it('a moved meeting keeps the contract it already got', async () => {
    await db.prepare("UPDATE bookings SET status='rescheduled' WHERE id='bk_after'").run()
    await book('bk_moved', now() + 3_600_000, { rescheduleOf: 'bk_after' })
    shift = 2 * 3_600_000
    await runSigningTasks(ports, now())
    expect(await drain()).toEqual([])
    expect(await signing().forBooking('bk_moved')).toHaveLength(1)
  })
  it('protects a template a meeting type sends, and refuses one with no open place', async () => {
    await post(`/dashboard/contracts/${template.contract.id}/delete`, {})
    expect(await signing().full(template.contract.id)).not.toBeNull()
    const fixed = await make({ kind: 'template', people: [{ name: 'A', email: 'a@example.test' }] })
    const res = await post(`/dashboard/event-types/${ET}/contract`, { template: fixed.contract.id, timing: 'after' })
    expect(res.headers.get('location')).toContain('contract=unready')
    expect((await signing().rule(ET))!.templateId).toBe(template.contract.id)
  })
})

describe('a template shared with a team', () => {
  const TEAM = 'team_sign'
  const member = (user: string) => db.prepare("INSERT INTO team_members (team_id,user_id,role) VALUES (?,?,'admin')").bind(TEAM, user).run()
  const leave = (user: string) => db.prepare('DELETE FROM team_members WHERE team_id = ? AND user_id = ?').bind(TEAM, user).run()
  const page = async (path: string, who: string) => get(path, sessions[who]!.cookie)

  it('can be used by teammates, changed only by its owner, and only while both are in the team', async () => {
    const full = await make({ kind: 'template', people: [{ name: '', email: '' }] })
    const id = full.contract.id
    const share = (team: string) => post(`/dashboard/contracts/${id}/share`, { team })
    await db.prepare('INSERT INTO teams (id,slug,name,created_at) VALUES (?,?,?,?)').bind(TEAM, 'sign-team', 'Design team', now()).run()
    expect((await share(TEAM)).status).toBe(400)
    await member(HOST)
    await member(OTHER)
    expect((await page(`/dashboard/contracts/${id}`, OTHER)).status).toBe(404)
    expect(await (await page(`/dashboard/contracts/${id}`, HOST)).text()).toContain('Everyone in Design team')
    expect((await share(TEAM)).status).toBe(200)

    const list = await (await page('/dashboard/contracts?tab=templates', OTHER)).text()
    expect(list).toContain('From Hanna Host, Design team')
    const shown = await (await page(`/dashboard/contracts/${id}`, OTHER)).text()
    expect(shown).toContain('Hanna Host shares this template with you')
    expect(shown).not.toContain('ce-data')
    expect((await page(`/dashboard/contracts/${id}/file/${full.documents[0]!.id}`, OTHER)).status).toBe(200)
    for (const what of ['save', 'delete', 'share', 'send', 'documents/remove']) expect((await post(`/dashboard/contracts/${id}/${what}`, { revision: '2', data: '{}', team: '' }, OTHER)).status, what).toBe(404)

    const made = (await post(`/dashboard/contracts/${id}/copy`, { kind: 'contract', revision: String(full.contract.revision) }, OTHER)).headers.get('location')!.split('/').pop()!
    expect((await signing().full(made))!.contract).toMatchObject({ userId: OTHER, teamId: null, templateId: id })
    // What a teammate makes from it is theirs alone.
    expect((await page(`/dashboard/contracts/${made}`, HOST)).status).toBe(404)

    for (const [gone, back] of [[OTHER, OTHER], [HOST, HOST]] as const) {
      await leave(gone)
      expect((await page(`/dashboard/contracts/${id}`, OTHER)).status).toBe(404)
      expect(await signing().sharedTemplates(OTHER, 10)).toEqual([])
      expect((await post(`/dashboard/contracts/${id}/copy`, { kind: 'contract', revision: String(full.contract.revision) }, OTHER)).status).toBe(404)
      await member(back)
      expect((await page(`/dashboard/contracts/${id}`, OTHER)).status).toBe(200)
    }
  })

  it('sent by a teammate\u2019s meeting type stops with a reason once it is not shared any more', async () => {
    const full = await make({ kind: 'template', people: [{ name: '', email: '' }] })
    const id = full.contract.id
    await post(`/dashboard/contracts/${id}/share`, { team: TEAM })
    await db.prepare("INSERT INTO event_types (id,owner_user_id,scheduling_type,slug,title,duration_minutes,location_type,active,created_at) VALUES ('et_other',?,'personal','call','Call',30,'google_meet',1,?)").bind(OTHER, now()).run()
    const set = await post('/dashboard/event-types/et_other/contract', { template: id, timing: 'booked' }, OTHER)
    expect(set.headers.get('location')).toContain('contract=saved')
    const library = '/dashboard/contracts?tab=templates&connected=et_other'
    const other = await (await page(library, OTHER)).text()
    expect(other).toContain('data-filter="live team"')
    expect(other).toContain('/dashboard/event-types/et_other#contract')
    expect(other).toContain('Call</span><small>On booking')
    expect(await (await page(library, HOST)).text()).not.toContain('/dashboard/event-types/et_other')
    expect(await (await page(library, HOST)).text()).not.toContain('Mutual NDA connected to Call')
    await post(`/dashboard/contracts/${id}/delete`, {})
    expect(await signing().full(id)).not.toBeNull()

    const book = (booking: string) => db.prepare(
      `INSERT INTO bookings (id,event_type_id,host_user_id,host_user_ids_json,guest_name,guest_email,guest_timezone,start_utc,end_utc,status,created_at,manage_token_hash)
       VALUES (?,'et_other',?,?,'Gus Guest','gus@example.test','Europe/London',?,?,'confirmed',?,?)`,
    ).bind(booking, OTHER, JSON.stringify([OTHER]), now() + DAY, now() + DAY + 1_800_000, now() + 1000, `hash-${booking}`).run()
    await book('bk_shared1')
    await runSigningTasks(ports, now())
    expect((await drain()).map((m) => m.to)).toContain('gus@example.test')

    await post(`/dashboard/contracts/${id}/share`, { team: '' })
    expect(await (await page('/dashboard/event-types/et_other', OTHER)).text()).toContain('no longer shared with you')
    expect(await (await page(library, OTHER)).text()).not.toContain('/dashboard/event-types/et_other')
    expect(await (await page('/dashboard', OTHER)).text()).not.toContain(`class="db-et-template" href="/dashboard/contracts/${id}"`)
    await book('bk_shared2')
    await runSigningTasks(ports, now())
    expect((await drain()).map((m) => m.to)).toEqual([`${OTHER}@sign.test`])
    expect(await signing().bookingSend('bk_shared2')).toMatchObject({ status: 'failed' })
    await db.prepare("DELETE FROM bookings WHERE event_type_id = 'et_other'").run()
    // Nobody can send it any more, so its owner may delete it.
    await post(`/dashboard/contracts/${id}/delete`, {})
    expect(await signing().full(id)).toBeNull()
  })
})

describe('deleting finished contracts by themselves', () => {
  const rule = (days: string) => post('/dashboard/contracts/deletion', { days })

  it('takes only closed contracts, after the time set and never in the first 7 days', async () => {
    const closed = await make({ people: [{ name: 'A', email: 'a@example.test' }] })
    const open = await make({ people: [{ name: 'B', email: 'b@example.test' }] })
    const template = await make({ kind: 'template', people: [{ name: '', email: '' }] })
    for (const f of [closed, open]) await send(f.contract.id)
    const link = linkIn((await drain()).find((m) => m.to === 'a@example.test')!)
    await finish(link, closed, 'a@example.test')
    await drain()
    const id = closed.contract.id
    expect(await status(id)).toBe('completed')
    const start = Date.now()
    await db.prepare('UPDATE sign_envelopes SET finished_at = ? WHERE id = ?').bind(start - 100 * DAY, id).run()
    await db.prepare('UPDATE sign_envelopes SET expires_at = NULL, remind_days = NULL WHERE id = ?').bind(open.contract.id).run()

    expect((await rule('5')).status).toBe(400)
    await runSigningTasks(ports, now())
    expect(await status(id)).toBe('completed')
    expect((await rule('90')).status).toBe(303)
    expect(await (await get('/dashboard/contracts', sessions[HOST]!.cookie)).text()).toContain('will be deleted on')
    expect(await (await get(link)).text()).toContain('It is deleted here on')
    shift = 6 * DAY
    await rule('90') // The same choice again does not start the 7 days anew.
    await runSigningTasks(ports, now())
    expect(await status(id)).toBe('completed')

    // Turned off between finding a contract and deleting it: it stays.
    shift = 8 * DAY
    expect(await signing().outdatedIds(now(), 50)).toContain(id)
    await rule('never')
    expect(await signing().removeOutdated(id, now())).toBe(false)
    expect((await signing().full(id))!.recipients).toHaveLength(1)

    await rule('90')
    await runSigningTasks(ports, now())
    expect(await status(id)).toBe('completed')
    shift = 16 * DAY
    await runSigningTasks(ports, now())
    expect(await signing().full(id)).toBeNull()
    expect((await env.AVATARS.list({ prefix: `sign/${id}/` })).objects).toEqual([])
    expect((await get(link)).status).toBe(404)
    shift = 400 * DAY
    await runSigningTasks(ports, now())
    expect(await status(open.contract.id)).toBe('sent')
    expect(await signing().full(template.contract.id)).not.toBeNull()
    await drain()
    shift = 0
    await rule('never')
  })

  it('tells signers in the email', async () => {
    await rule('365')
    const full = await make({ people: [{ name: 'A', email: 'a@example.test' }] })
    await send(full.contract.id)
    await finish(linkIn((await drain())[0]!), full, 'a@example.test')
    expect((await drain()).find((m) => m.to === 'a@example.test')!.text).toContain('deleted here after 1 year')
    await rule('never')
  })
})

describe('the REST API', () => {
  it('sends from a template once, follows it, and hands out the signed PDF', async () => {
    const repos = createD1Repositories(db, { consistency: 'bookmark' })
    const keyFor = async (id: string, scopes: string[]) => (await createApiKey({ repos, crypto: crypto_ }, { userId: id, name: 'test', scopes, now: now() })).raw
    const [mine, theirs, reader] = [await keyFor(HOST, ['*']), await keyFor(OTHER, ['*']), await keyFor(HOST, ['read'])]
    const api = (method: string, path: string, raw = mine, body?: unknown, headers: Record<string, string> = {}) =>
      app.fetch(new Request(`${BASE}/api/v1${path}`, { method, headers: { authorization: `Bearer ${raw}`, 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) }))
    const data = async (r: Response) => (await r.json<{ data: Record<string, unknown> }>()).data

    const template = await make({ kind: 'template', people: [{ name: 'Client', email: '' }] })
    const body = { templateId: template.contract.id, people: [{ name: 'Ada', email: 'Ada@example.test' }], title: 'Order 1042' }
    expect((await api('GET', '/contract-templates')).status).toBe(200)
    expect(JSON.stringify(await data(await api('GET', '/contract-templates')))).toContain('"placeholder":"Client"')

    expect((await api('POST', '/contracts', reader, body)).status).toBe(403)
    expect((await api('POST', '/contracts', theirs, body)).status).toBe(404)
    expect((await api('POST', '/contracts', mine, { ...body, people: [] })).status).toBe(400)
    expect((await api('POST', '/contracts', mine, { ...body, people: [{ name: 'A', email: 'nope' }] })).status).toBe(400)
    expect((await api('POST', '/contracts', mine, { ...body, sendAt: '2030-01-01T09:00' })).status).toBe(400)
    expect((await api('POST', '/contracts', mine, { ...body, sendAt: '2020-01-01T09:00:00Z' })).status).toBe(409)
    expect(await drain()).toEqual([])

    const once = { 'idempotency-key': 'order-1042' }
    const answers = await Promise.all([1, 2, 3].map(() => api('POST', '/contracts', mine, body, once)))
    expect(answers.map((r) => r.status)).toEqual([201, 201, 201])
    const ids = new Set(await Promise.all(answers.map(async (r) => (await data(r))['id'] as string)))
    expect(ids.size).toBe(1)
    const [id] = [...ids] as [string]
    const mails = await drain()
    expect(mails.map((m) => m.to)).toEqual(['ada@example.test'])
    expect((await data(await api('POST', '/contracts', mine, body, once)))['id']).toBe(id)
    expect(await drain()).toEqual([])

    const full = (await signing().full(id))!
    const file = `/contracts/${id}/documents/${full.documents[0]!.id}`
    const before = await api('GET', `/contracts/${id}`)
    const text = await before.text()
    expect(text).toContain('"status":"sent"')
    expect(text).not.toContain('/s/')
    expect((await api('GET', file)).status).toBe(409)
    for (const [method, path] of [['GET', `/contracts/${id}`], ['GET', file], ['POST', `/contracts/${id}/remind`], ['POST', `/contracts/${id}/void`]] as const) {
      expect((await api(method, path, theirs, method === 'POST' ? {} : undefined)).status, path).toBe(404)
    }
    expect(await data(await api('POST', `/contracts/${id}/remind`, mine, {}))).toEqual({ reminded: 1 })
    await finish(linkIn(mails[0]!), full, 'ada@example.test')
    await drain()
    const pdf = await api('GET', file)
    expect(pdf.headers.get('content-type')).toBe('application/pdf')
    expect(await sha(new Uint8Array(await pdf.arrayBuffer()))).toBe((await signing().full(id))!.documents[0]!.sealedSha)
    expect((await api('GET', `/contracts/${id}/certificate`)).status).toBe(200)
    expect((await api('POST', `/contracts/${id}/void`, mine, {})).status).toBe(409)
    expect((await api('GET', '/contracts?status=nope')).status).toBe(400)
    expect(JSON.stringify(await data(await api('GET', '/contracts?status=completed')))).toContain(id)

    // A first request that died before sending is finished by the second.
    const late = { 'idempotency-key': 'order-2' }
    const draft = await data(await api('POST', '/contracts', mine, { ...body, draftOnly: true }, late))
    expect(draft['status']).toBe('draft')
    expect(await data(await api('POST', '/contracts', mine, body, late))).toMatchObject({ id: draft['id'], status: 'sent' })
    expect(await data(await api('POST', `/contracts/${draft['id'] as string}/void`, mine, { reason: 'Wrong' }))).toMatchObject({ status: 'voided', reason: 'Wrong' })
    await drain()
  })
})

describe('a step that breaks off', () => {
  /** Files under this contract that are still in storage. */
  const filesOf = async (id: string) => (await env.AVATARS.list({ prefix: `sign/${id}/` })).objects.map((o) => o.key)
  /** Storage that takes files but cannot delete them, like a run that dies after the database change. */
  const noDelete = { ...ports, blobStorage: { ...storage, delete: async () => { throw new Error('storage down') } } } as unknown as EnginePorts
  const broken = buildRouter(noDelete, createSlotService(noDelete))
  const signed = async () => {
    const full = await make({ people: [{ name: 'A', email: 'a@example.test' }], uploads: [{ person: 0, label: 'Photo of your ID' }] })
    await send(full.contract.id)
    const link = linkIn((await drain())[0]!)
    await finish(link, full, 'a@example.test')
    await drain()
    const upload = (to: typeof app) => {
      const form = new FormData()
      form.append('request', full.contract.uploads[0]!.id)
      form.append('file', new File([png() as unknown as ArrayBuffer], 'id.png', { type: 'image/png' }))
      return to.fetch(new Request(`${link}/upload`, { method: 'POST', body: form, redirect: 'manual' }))
    }
    return { full, id: full.contract.id, upload }
  }

  it('a replaced upload is removed later when it could not be at once', async () => {
    const { id, upload } = await signed()
    expect((await upload(app)).status).toBe(303)
    expect((await upload(broken)).status).toBe(303)
    const uploads = async () => (await filesOf(id)).filter((k) => k.includes('/upload-'))
    expect(await uploads()).toHaveLength(2)
    // Storage still down: the file stays listed.
    await runSigningTasks(noDelete, now())
    expect(await uploads()).toHaveLength(2)
    shift = 2 * 3_600_000
    await runSigningTasks(ports, now())
    expect(await uploads()).toEqual([(await signing().uploads(id))[0]!.blobKey])
    // A day later the listing made before storing comes due: files in use stay.
    const before = await filesOf(id)
    shift = 2 * DAY
    await runSigningTasks(ports, now())
    expect(await filesOf(id)).toEqual(before)
  })

  it('a deleted contract loses every file, also when storage failed at first', async () => {
    const { full, id, upload } = await signed()
    await upload(app)
    expect((await filesOf(id)).length).toBe(5) // source, sealed, certificate, signature, upload
    const form = new FormData()
    form.append('csrf', sessions[HOST]!.csrf)
    await broken.fetch(new Request(`${BASE}/dashboard/contracts/${full.contract.id}/delete`, { method: 'POST', body: form, headers: { cookie: sessions[HOST]!.cookie }, redirect: 'manual' }))
    expect(await signing().full(id)).toBeNull()
    expect((await filesOf(id)).length).toBe(5)
    await runSigningTasks(ports, now())
    expect(await filesOf(id)).toEqual([])
  })

  it('a closed account loses every file, also when nothing ran after the rows went', async () => {
    const full = await make({ people: [{ name: 'A', email: 'a@example.test' }] })
    await db.prepare('UPDATE sign_envelopes SET user_id = ? WHERE id = ?').bind(OTHER, full.contract.id).run()
    expect(await createD1Repositories(db, { consistency: 'bookmark' }).account.deleteUser(OTHER, now())).toBe('deleted')
    expect(await filesOf(full.contract.id)).toHaveLength(1)
    await runSigningTasks(ports, now())
    expect(await filesOf(full.contract.id)).toEqual([])
  })

  it('a file stored for a contract that never came is removed after a day', async () => {
    const orphan = `sign/${'z'.repeat(24)}/source-x`
    await storeFile(ports, orphan, png(), 'application/pdf')
    await runSigningTasks(ports, now())
    expect(await storage.get(orphan)).not.toBeNull()
    shift = DAY + 60_000
    await runSigningTasks(ports, now())
    expect(await storage.get(orphan)).toBeNull()
  })

  it('a first email whose run died goes out later, without reminders', async () => {
    const full = await make({ people: [{ name: 'A', email: 'a@example.test' }] })
    const id = full.contract.id
    await db.prepare('UPDATE sign_envelopes SET remind_days = NULL WHERE id = ?').bind(id).run()
    await send(id)
    expect(await drain()).toHaveLength(1)
    // As the dead run leaves it: taken on, never queued.
    await db.prepare('UPDATE sign_recipients SET mailed_at = NULL WHERE envelope_id = ?').bind(id).run()
    shift = 5 * 60_000
    await runSigningTasks(ports, now())
    expect(await drain()).toEqual([])
    shift = 11 * 60_000
    await Promise.all([runSigningTasks(ports, now()), runSigningTasks(ports, now())])
    expect((await drain()).map((m) => m.to)).toEqual(['a@example.test'])
    shift = 60 * 60_000
    await runSigningTasks(ports, now())
    expect(await drain()).toEqual([])
  })

  it('two runs that pick up the same meeting leave one whole contract', async () => {
    const template = (await signing().full((await signing().rule(ET))!.templateId))!
    const user = (await createD1Repositories(db, { consistency: 'bookmark' }).users.byId(HOST))!
    const booked = 'bk_twice'
    await db.prepare(
      `INSERT INTO bookings (id,event_type_id,host_user_id,host_user_ids_json,guest_name,guest_email,guest_timezone,start_utc,end_utc,status,created_at,manage_token_hash)
       VALUES (?,?,?,?,'Grace Guest','grace@example.test','Europe/London',?,?,'confirmed',?,'hash-twice')`,
    ).bind(booked, ET, HOST, JSON.stringify([HOST]), now() - 7_200_000, now() - 3_600_000, now()).run()
    const id = 'twice0000000000000000000'
    await db.prepare("INSERT INTO sign_booking_sends (booking_id,user_id,envelope_id,status,reason,updated_at) VALUES (?,?,?,'sending','',?)").bind(booked, HOST, id, now() - 11 * 60_000).run()
    await Promise.all([1, 2, 3].map(() => runSigningTasks(ports, now())))
    expect((await drain()).map((m) => m.to)).toEqual(['grace@example.test'])

    // Even past the claim, a second copy under the same id adds nothing.
    await Promise.all([1, 2].map(() => copyContract(ports, template, user, { id, kind: 'contract', people: [{ name: 'X', email: 'x@example.test' }] })))
    const made = (await signing().full(id))!
    expect(made.recipients.map((r) => r.email)).toEqual(['grace@example.test'])
    expect(made.documents).toHaveLength(1)
    expect(await filesOf(id)).toEqual([made.documents[0]!.sourceKey])
    expect((await signing().bookingSend(booked))!.status).toBe('sent')
  })
})

describe('leaving', () => {
  it('a copy has its own files and people', async () => {
    const full = await make({ people: [{ name: 'A', email: 'a@example.test' }] })
    const user = (await createD1Repositories(db, { consistency: 'bookmark' }).users.byId(HOST))!
    const copy = (await signing().full(await copyContract(ports, full, user, { kind: 'template' })))!
    expect(copy.recipients[0]!.id).not.toBe(full.recipients[0]!.id)
    await post(`/dashboard/contracts/${full.contract.id}/delete`, {})
    expect(await signing().full(full.contract.id)).toBeNull()
    expect(await storage.get(full.documents[0]!.sourceKey)).toBeNull()
    expect(await storage.get(copy.documents[0]!.sourceKey)).not.toBeNull()
  })
  it('closing the account cancels what is open and leaves no rows', async () => {
    const full = await make({ people: [{ name: 'A', email: 'a@example.test' }] })
    await send(full.contract.id)
    await drain()
    const repos = createD1Repositories(db, { consistency: 'bookmark' })
    const files = await closeAccountContracts(ports, (await repos.users.byId(HOST))!)
    expect(files).toContain(full.documents[0]!.sourceKey)
    expect((await drain()).map((m) => m.to)).toContain('a@example.test')
    await db.prepare("DELETE FROM bookings WHERE host_user_id = ?").bind(HOST).run()
    expect(await repos.account.deleteUser(HOST, now())).toBe('deleted')
    for (const t of ['sign_envelopes', 'sign_documents', 'sign_recipients', 'sign_uploads', 'sign_events', 'sign_rules', 'sign_booking_sends', 'sign_settings']) {
      expect((await db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first<{ n: number }>())!.n, t).toBe(0)
    }
  })
})
