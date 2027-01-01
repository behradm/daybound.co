import { afterEach, describe, expect, it, vi } from 'vitest'

import { createBrevoSender, createCloudflareSender, createConsoleSender, createResendSender } from '../../src/adapters/email/index.js'
import { clearLocalInbox, localInboxEntries } from '../../src/adapters/email/local-inbox.js'
import { localInboxPage } from '../../src/http/pages/local-inbox.js'

const zip = { filename: 'Mutual NDA signed.zip', content: 'UEsDBA==', contentType: 'application/zip' }
const message = { to: 'a@example.test', subject: 'Signed', html: '<p>hi</p>', text: 'hi', attachments: [zip] }
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  clearLocalInbox()
})

describe('a zip attachment, by provider', () => {
  const bodyOf = (call: ReturnType<typeof vi.fn>) => JSON.parse((call.mock.calls[0]![1] as RequestInit).body as string)

  it('Resend', async () => {
    const call = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', call)
    await createResendSender({ apiKey: 'k', from: 'from@example.test' }).send(message)
    expect(bodyOf(call).attachments).toEqual([{ filename: zip.filename, content: zip.content, content_type: zip.contentType }])
  })
  it('Brevo', async () => {
    const call = vi.fn(async () => new Response('{}'))
    await createBrevoSender({ apiKey: 'k', from: 'from@example.test', fromName: 'F', fetch: call as unknown as typeof fetch }).send(message)
    expect(bodyOf(call).attachment).toEqual([{ name: zip.filename, content: zip.content }])
  })
  it('Cloudflare', async () => {
    const send = vi.fn(async (_: unknown) => ({}))
    await createCloudflareSender({ binding: { send } as unknown as SendEmail, from: 'from@example.test' }).send(message)
    expect(send.mock.calls[0]![0]).toMatchObject({ attachments: [{ filename: zip.filename, content: zip.content, type: zip.contentType, disposition: 'attachment' }] })
  })
  it('console and the local inbox, which offers it as a download', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    await createConsoleSender({ keepForLocalInbox: true }).send(message)
    expect(localInboxPage('Daybound', localInboxEntries())).toContain(`<a download="${zip.filename}" href="data:application/octet-stream;base64,${zip.content}">`)
  })
})
