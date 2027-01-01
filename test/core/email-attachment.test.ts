import { afterEach, describe, expect, it, vi } from 'vitest'

import { createBrevoSender, createCloudflareSender, createConsoleSender, createResendSender } from '../../src/adapters/email/index.js'
import { clearLocalInbox, localInboxEntries } from '../../src/adapters/email/local-inbox.js'
import { localInboxPage } from '../../src/http/pages/local-inbox.js'

const pdf = { filename: 'My NDA signed.pdf', content: 'JVBERg==', contentType: 'application/pdf' }
const certificate = { ...pdf, filename: 'Mutual NDA certificate.pdf' }
const message = { to: 'a@example.test', subject: 'Signed', html: '<p>hi</p>', text: 'hi', attachments: [pdf, certificate] }
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  clearLocalInbox()
})

describe('the PDF attachments, by provider', () => {
  const bodyOf = (call: ReturnType<typeof vi.fn>) => JSON.parse((call.mock.calls[0]![1] as RequestInit).body as string)

  it('Resend', async () => {
    const call = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', call)
    await createResendSender({ apiKey: 'k', from: 'from@example.test' }).send(message)
    expect(bodyOf(call).attachments).toEqual([pdf, certificate].map((f) => ({ filename: f.filename, content: f.content, content_type: f.contentType })))
  })
  it('Brevo', async () => {
    const call = vi.fn(async () => new Response('{}'))
    await createBrevoSender({ apiKey: 'k', from: 'from@example.test', fromName: 'F', fetch: call as unknown as typeof fetch }).send(message)
    expect(bodyOf(call).attachment).toEqual([pdf, certificate].map((f) => ({ name: f.filename, content: f.content })))
  })
  it('Cloudflare', async () => {
    const send = vi.fn(async (_: unknown) => ({}))
    await createCloudflareSender({ binding: { send } as unknown as SendEmail, from: 'from@example.test' }).send(message)
    expect(send.mock.calls[0]![0]).toMatchObject({ attachments: [pdf, certificate].map((f) => ({ filename: f.filename, content: f.content, type: f.contentType, disposition: 'attachment' })) })
  })
  it('console and the local inbox, which offers them as downloads', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    await createConsoleSender({ keepForLocalInbox: true }).send(message)
    const page = localInboxPage('Daybound', localInboxEntries())
    for (const f of [pdf, certificate]) expect(page).toContain(`<a download="${f.filename}" href="data:application/octet-stream;base64,${f.content}">`)
  })
})
