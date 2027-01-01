import { describe, expect, it } from 'vitest'
import { contractPage, type ContractPageData } from '../../src/http/pages/signing.js'

const path = '/dashboard/contracts/example'

function fixture(): ContractPageData {
  const document = {
    envelopeId: 'example', size: 200, sourceKey: 'private-source', sourceSha: 'source-sha', sealedKey: 'private-seal', sealedSha: 'sealed-sha',
  }
  return {
    brandName: 'Daybound', csrf: 'detail-token', emailDelivery: 'resend', deletesAt: null, events: [], uploads: [],
    user: { id: 'host', name: 'Host', email: 'host@example.test', tz: 'UTC', slug: 'host', avatarKey: null, company: null, jobTitle: null, companyUrl: null, role: 'member', createdAt: 0 },
    full: {
      contract: {
        id: 'example', userId: 'host', kind: 'contract', status: 'completed', title: 'Sample contract', message: '', ordered: false, remindDays: 3, deadlineDays: 30,
        paymentUrl: '', uploads: [], uploadKeepDays: 30, templateId: null, teamId: null, bookingId: 'meeting', sendAt: null, sentAt: 100, expiresAt: null,
        finishedAt: 400, reason: '', certificateKey: 'private-certificate', certificateSha: 'certificate-sha', revision: 17, createdAt: 0, updatedAt: 400,
        fields: [{ id: 'mark', documentId: 'terms', recipientId: 'person', kind: 'signature', page: 1, x: .1, y: .7, w: .3, h: .08, required: true, label: '', group: '', options: [] }],
      },
      recipients: [{
        id: 'person', envelopeId: 'example', position: 0, role: 'signer', name: 'Sample', email: 'sample@example.test', auth: 'none', accessHash: null, linkVersion: 1,
        status: 'done', notifiedAt: 100, viewedAt: 200, doneAt: 300, remindedAt: null, reminders: 0, values: { field: 'private-answer' },
        signatureKey: 'private-signature', initialsKey: null, method: 'typed', consent: null, ip: null, userAgent: null, verifiedBy: 'link',
      }],
      documents: [
        { ...document, id: 'cover', name: 'Cover', position: 0, pages: [[300, 600]] },
        { ...document, id: 'terms', name: 'Terms & conditions', position: 1, pages: [[600, 800], [800, 600]] },
      ],
    },
  }
}

describe('contract detail', () => {
  it('opens the first signed page and provides direct individual downloads as well as the bundle', () => {
    const html = contractPage(fixture())
    const data = JSON.parse(/id="cd-data">(.*?)<\/script>/s.exec(html)![1]!)
    expect(data.first).toBe(1)
    expect(data.files).toEqual([
      { id: 'cover', name: 'Cover', url: path + '/file/cover', pages: [[300, 600]], start: 0 },
      { id: 'terms', name: 'Terms & conditions', url: path + '/file/terms', pages: [[600, 800], [800, 600]], start: 1 },
    ])
    expect(html).not.toContain('private-')
    expect(html).toContain('data-mark="1,0.1,0.7,0.3,0.08"')
    expect(html).toContain(`data-open href="${path}/file/terms#page=2"`)
    expect(html).toContain('Download all (.zip)')
    for (const file of ['download.zip', 'file/cover?download=1', 'file/terms?download=1', 'certificate']) {
      expect(html).toContain(`href="${path}/${file}" download`)
    }
    expect(html).toContain('Download signing certificate')
    expect(html).toContain('Download Terms &amp; conditions PDF')
    expect(html).toContain('href="/dashboard/bookings/meeting#contract"')
    expect(html).toContain('href="/s/check"')
  })

  it('never offers an incomplete bundle or marks the original as a signed PDF', () => {
    const d = fixture()
    d.full.documents[1]!.sealedKey = null
    const html = contractPage(d)
    expect(html).not.toContain('download.zip')
    expect(html).not.toContain('Show signature')
    expect(html).toContain('As sent, not signed yet · 2 pages')
    expect(html).toContain('Sealed copy · 1 page')
  })

  it('retains the inbox actions for a pending contract without implying any copy is sealed', () => {
    const d = fixture()
    Object.assign(d.full.contract, { status: 'sent', finishedAt: null, certificateKey: null })
    Object.assign(d.full.recipients[0]!, { status: 'waiting', email: d.user.email, doneAt: null })
    const html = contractPage(d)
    expect(html).toContain(`data-open href="${path}/file/cover#page=1"`)
    expect(html).not.toMatch(/data-mark=|Sealed copy|Show signature|download\.zip|Download signing certificate/)
    expect(html).toContain(`href="${path}/mine"`)
    for (const action of ['correct', 'remind', 'void', 'copy']) {
      expect(html).toContain(`action="${path}/${action}"`)
    }
    expect(html).not.toContain(`action="${path}/delete"`)
    expect(html).toContain('name="revision" value="17"')
  })

  it('only links received uploads while their files are still available', () => {
    const d = fixture()
    d.full.contract.uploads = [{ id: 'ask', label: 'Receipt', recipientId: 'person', required: true }]
    expect(contractPage(d)).toContain(`action="${path}/remind"`)
    const upload = {
      id: 'receipt', envelopeId: 'example', requestId: 'ask', recipientId: 'person', fileName: 'receipt.pdf', contentType: 'application/pdf',
      size: 1024, blobKey: 'private-blob', uploadedAt: 400, deleteAt: 600, deletedAt: null,
    }
    d.uploads = [upload]
    const html = contractPage(d)
    expect(html).toContain(`href="${path}/uploads/receipt" download aria-label="Download Receipt"`)
    expect(html).not.toContain(`action="${path}/remind"`)
    d.uploads = [{ ...upload, deletedAt: 600 }]
    expect(contractPage(d)).not.toContain('/uploads/receipt')
  })

  it('keeps the whole activity history available and escapes document names and event text', () => {
    const d = fixture()
    d.full.documents[1]!.name = '</script><img src=x>'
    d.events = Array.from({ length: 7 }, (_, at) => ({ kind: 'viewed', actor: 'Sample', detail: `<view ${at}>`, at, ip: '' }))
    const html = contractPage(d)
    expect(html).not.toContain('<img src=x>')
    expect(html).toContain('Earlier activity (3)')
    expect(html.indexOf('&lt;view 6&gt;')).toBeLessThan(html.indexOf('&lt;view 0&gt;'))
    expect(html.match(/data-event="viewed"/g)).toHaveLength(7)
    expect(d.events[0]!.at).toBe(0)
  })

  it('offers Edit, Change time and Send now on a scheduled contract, and one way of writing its time', () => {
    const d = fixture()
    const at = Date.UTC(2027, 0, 4, 19, 0)
    d.user.tz = 'America/New_York'
    Object.assign(d.full.contract, { status: 'scheduled', sendAt: at, sentAt: null, finishedAt: null, certificateKey: null })
    Object.assign(d.full.recipients[0]!, { status: 'waiting', doneAt: null, viewedAt: null, notifiedAt: null })
    d.events = [
      { kind: 'created', actor: d.user.email, detail: '', at: 1, ip: '' },
      { kind: 'scheduled', actor: d.user.email, detail: '2027-01-03 19:00 UTC', at: 2, ip: '' },
      { kind: 'edited', actor: d.user.email, detail: '', at: 3, ip: '' },
      { kind: 'rescheduled', actor: d.user.email, detail: '2027-01-04 19:00 UTC', at: 4, ip: '' },
    ]
    const html = contractPage(d)
    expect(html).toContain('data-scheduled="waiting"')
    expect(html).toContain('<strong>Goes out Jan 4, 2027, 2:00 PM</strong>')
    expect(html).toContain(`<a class="pu-btn pu-btn-ghost" href="${path}/edit">Edit</a>`)
    expect(html).toContain('<summary class="pu-btn pu-btn-ghost">Change time</summary>')
    expect(html).toContain('<summary class="pu-btn">Send now</summary>')
    expect(html).toContain('New date and time (America/New York)')
    expect(html).toContain('name="when" required value="2027-01-04T14:00"')
    for (const action of ['reschedule', 'send-now', 'void', 'copy', 'delete']) expect(html).toContain(`action="${path}/${action}"`)
    expect(html).not.toMatch(/Back to draft|unschedule|Cancel this contract|for the people you sent it to|It will not go out/)
    expect(html).toContain('<summary>Don’t send</summary>')

    const activity = html.split('cd-activity')[1]!.split('cd-manage')[0]!
    expect(activity).not.toContain('UTC')
    expect(activity).not.toContain(d.user.email)
    expect(activity).toMatch(/Scheduled for <\/span>\s*<small>Jan 3, 2027, 2:00 PM<\/small>/)
    expect(activity).toMatch(/Time changed to <\/span>\s*<small>Jan 4, 2027, 2:00 PM<\/small>/)
    expect(activity).toMatch(/data-event="edited"><span>Edited <\/span>\s*<time/)

    // Edited into something that cannot go out: said before its time, not only after.
    d.full.contract.fields = []
    expect(contractPage(d)).toContain('It will not go out until this is fixed: Sample: place a signature field.')
  })

  it('shows a contract held at its time as not sent, with the reason and the same three actions', () => {
    const d = fixture()
    Object.assign(d.full.contract, { status: 'scheduled', sendAt: Date.UTC(2027, 0, 4, 19, 0), sentAt: null, finishedAt: null, certificateKey: null, reason: 'Sample: place a <signature> field.' })
    d.events = [{ kind: 'held', actor: '', detail: 'Sample: place a <signature> field.', at: 5, ip: '' }]
    const html = contractPage(d)
    expect(html).toContain('data-scheduled="held"')
    expect(html).toContain('<strong>Not sent on Jan 4, 2027, 7:00 PM</strong><small>Sample: place a &lt;signature&gt; field.</small>')
    expect(html).toContain('<span class="ct-state" data-state="failed">Not sent</span>')
    expect(html).not.toContain('Goes out')
    expect(html).toContain('name="when" required value=""')
    expect(html.match(/place a &lt;signature&gt; field/g)).toHaveLength(2)
    expect(html).toMatch(/data-event="held"><span>Not sent <\/span>/)
    for (const action of ['edit"', 'reschedule"', 'send-now"']) expect(html).toContain(`${path}/${action}`)
  })

  it('says who signs, approves and gets a copy, with the place in line when they go in order', () => {
    const d = fixture()
    Object.assign(d.full.contract, { status: 'sent', finishedAt: null, certificateKey: null, ordered: true })
    const base = { ...d.full.recipients[0]!, status: 'waiting' as const, doneAt: null, viewedAt: null, notifiedAt: null }
    d.full.recipients = [
      { ...base, id: 'a', name: 'Ann', role: 'approver', position: 0, notifiedAt: 100 },
      { ...base, id: 'b', name: 'Bo', role: 'signer', position: 1 },
      { ...base, id: 'c', name: 'Cy', role: 'copy', position: 2 },
    ]
    const row = (html: string, name: string) => html.split(`<strong>${name}</strong>`)[1]!.split('</li>')[0]!
    const html = contractPage(d)
    expect(row(html, 'Ann')).toContain('<span class="cd-role">Approves · 1st of 2</span>')
    expect(row(html, 'Ann')).toContain('Emailed ')
    expect(row(html, 'Bo')).toContain('<span class="cd-role">Signs · 2nd of 2</span>')
    expect(row(html, 'Bo')).toContain('Waits for the others')
    expect(row(html, 'Cy')).toContain('<span class="cd-role">Gets a copy</span>')
    expect(row(html, 'Cy')).not.toContain('cd-state')
    d.full.contract.ordered = false
    expect(row(contractPage(d), 'Bo')).toContain('<span class="cd-role">Signs</span>')
  })
})
