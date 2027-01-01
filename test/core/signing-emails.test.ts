import { describe, expect, it } from 'vitest'
import { render } from '../../src/core/email-templates.js'
import { closedEmail, completedEmail, filesReminderEmail, hostNoteEmail, signCodeEmail, signRequestEmail } from '../../src/core/signing-emails.js'

const base = { brandName: 'Daybound', title: 'Studio agreement', supportEmail: 'help@example.test' }
const url = 'https://example.test/s/example'
const request = {
  ...base, sender: 'Studio', senderEmail: 'studio@example.test', message: 'Please review.',
  approver: false, expiresAt: Date.UTC(2027, 0, 6), reminder: false, files: ['Proof of identity'], url,
}
const complete = {
  ...base, url, host: false, people: ['Signer one', 'Signer two'], files: ['ID'], paymentUrl: 'https://example.test/pay', deleteAfterDays: 30,
}

describe('Daybound signing correspondence', () => {
  it('applies the image-free, dark-aware letterhead to all six signing emails only', () => {
    const letters = [
      signRequestEmail(request),
      signCodeEmail({ ...base, code: '012345' }),
      completedEmail(complete),
      filesReminderEmail(request),
      closedEmail({ ...request, reason: 'The deadline passed.' }),
      hostNoteEmail({ ...base, heading: 'File received', intro: 'All files received.', subject: 'File received', url }),
    ]
    for (const { html, text } of letters) {
      expect(html).toContain('>daybound</td>')
      expect(html).toContain('prefers-color-scheme:dark')
      expect(html).toContain('max-width:600px')
      expect(html).toContain('#181815')
      expect(html).toContain('#faf9f6')
      expect(html).not.toMatch(/#0e7c4c|#0f1512|<img|<svg|<script|url\(|display:(flex|grid)|monospace/i)
      expect(html).toContain(base.supportEmail)
      expect(text).toContain(base.supportEmail)
    }
    const ordinary = render({ ...base, preheader: 'Preview', heading: 'Booking', intro: 'Booked', rows: [], ctas: [{ label: 'Open', url, primary: true }] }, 'Booking')
    expect(ordinary.html).not.toContain('Contract signing')
    expect(ordinary.html).toContain('content="light"')
  })

  it('explains when to upload, including on reminders, and keeps the personal link warning', () => {
    for (const approver of [true, false]) {
      const mail = signRequestEmail({ ...request, reminder: true, approver })
      const action = approver ? 'Read and approve' : 'Read and sign'
      const upload = approver ? 'Upload after approval' : 'Upload after signing'
      for (const body of [mail.html, mail.text]) {
        expect(body).toContain(upload)
        expect(body).toContain('Proof of identity')
        expect(body).toContain('6 January 2027')
        expect(body).toContain(action)
        expect(body).toContain('This link is personal. Do not forward it')
        expect(body).not.toContain('Then send')
      }
      expect(mail.text).toContain(`${action}: ${url}`)
    }
  })

  it('keeps a code in a single text run, without empty detail or action sections', () => {
    const code = signCodeEmail({ ...base, code: '012345' })
    expect(code.html).toContain('>012345</h1>')
    expect(code.html).not.toContain('<a ')
    expect(code.html).not.toContain('<td class="db-label')
    expect(code.text).toMatch(/^012345\n/)
    expect(code.text).toContain('15 minutes')
  })

  it.each([
    { files: ['ID'], heading: 'One file left to upload', action: 'Upload file' },
    { files: ['ID', 'Signed NDA'], heading: '2 files left to upload', action: 'Upload files' },
  ])('prioritises required uploads for signers and approvers without starting a ZIP download ($heading)', ({ files, heading, action }) => {
    const download = `${url}?download=1`
    const copy = completedEmail({ ...complete, files, url: download })
    const reminder = filesReminderEmail({ ...request, files })
    for (const mail of [copy, reminder]) {
      expect(mail.html).toContain(`${heading}</h1>`)
      expect(mail.html).toContain(`class="db-button" href="${url}"`)
      expect(mail.text.split('\n')).toContain(`${action}: ${url}`)
      expect(mail.text).toContain(files.join(', '))
      expect(mail.text).not.toContain('You signed')
    }
    expect(copy.text).toContain(`Get your copy: ${download}`)
    expect(copy.html).toContain(`href="${download}" class="db-ink"`)
    expect(copy.text).toContain(`Pay now: ${complete.paymentUrl}`)
    expect(reminder.text).not.toContain('download=1')
  })

  it('preserves both completed-copy actions and the retention notice', () => {
    const mail = completedEmail({ ...complete, files: [] })
    expect(mail.html).toContain(`class="db-button" href="${url}"`)
    expect(mail.text).not.toContain('Upload file')
    expect(mail.html).toContain(`href="${complete.paymentUrl}"`)
    expect(mail.text).toContain(`Get your copy: ${url}`)
    expect(mail.text).toContain(`Pay now: ${complete.paymentUrl}`)
    expect(mail.text).toContain('the contract is deleted here after')
    const host = completedEmail({ ...complete, host: true, paymentUrl: '' })
    expect(host.html).toContain('Open the contract')
    expect(host.text).toContain('Still to come: ID')
    expect(host.text).not.toContain('Upload file')
    expect(host.text).toContain('Your rule deletes finished contracts')
    expect(host.html).not.toContain('Pay now')
  })

  it('escapes all user fields, strips header breaks and rejects unsafe action links in both parts', () => {
    const bad = '<img src=x onerror=bad()>'
    const mail = signRequestEmail({ ...request, brandName: bad, sender: bad, title: 'Title\r\nBcc: extra', message: bad, url: 'javascript:bad()' })
    expect(mail.html).not.toContain(bad)
    expect(mail.html).toContain('&lt;img')
    expect(mail.subject).not.toMatch(/[\r\n]/)
    expect(mail.html).not.toContain('javascript:')
    expect(mail.text).not.toContain('javascript:')
    expect(completedEmail({ ...complete, paymentUrl: 'data:bad' }).html).not.toContain('Pay now')
  })
})
