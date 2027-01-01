/** Run the shipped editor against a minimal DOM and one synthetic PDF layer.
 * No signing links, network calls, or PDF rendering are needed in this suite. */
import { readFileSync } from 'node:fs'
import { URL } from 'node:url'
import vm from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { contractEditorPage, type ContractEditorData } from '../../src/http/pages/signing.js'

const script = readFileSync(new URL('../../assets/daybound/contract-editor.js', import.meta.url), 'utf8')
  .replace(/^import .* from '\.\/contract-pdf\.js'$/m, '')

function render(template: boolean, extra: Partial<ContractEditorData> = {}, contract: Partial<ContractEditorData['full']['contract']> = {}) {
  const d: ContractEditorData = {
    brandName: 'Daybound', csrf: 'token', emailDelivery: 'resend', ready: true, usedBy: 0, teams: [], bookingLabel: 'A & B',
    user: { id: 'me', name: 'Sam', email: 'sam@example.test', tz: 'UTC', slug: 'sam', avatarKey: null, company: null, jobTitle: null, companyUrl: null, role: 'member', createdAt: 0 },
    full: {
      contract: {
        id: 'draft', userId: 'me', kind: template ? 'template' : 'contract', status: 'draft', title: 'NDA', message: '', ordered: false, remindDays: 4, deadlineDays: 21, paymentUrl: '',
        fields: [], uploads: [], uploadKeepDays: 30, templateId: null, teamId: null, bookingId: null, sendAt: null, sentAt: null, expiresAt: null, finishedAt: null, reason: '',
        certificateKey: null, certificateSha: null, revision: 4, createdAt: 0, updatedAt: 0,
      },
      recipients: [{
        id: 'person', envelopeId: 'draft', position: 0, role: 'signer', name: template ? '' : 'Ada', email: template ? '' : 'ada@example.test', auth: 'none', accessHash: null,
        linkVersion: 1, status: 'waiting', notifiedAt: null, viewedAt: null, doneAt: null, remindedAt: null, reminders: 0, values: {}, signatureKey: null, initialsKey: null,
        method: null, consent: null, ip: null, userAgent: null, verifiedBy: null,
      }],
      documents: [{ id: 'pdf', envelopeId: 'draft', name: 'NDA', pages: [[600, 800]], size: 100, sourceKey: 'key', sourceSha: 'hash', position: 0, sealedKey: null, sealedSha: null }],
    },
  }
  Object.assign(d.full.contract, contract)
  return contractEditorPage({ ...d, ...extra })
}

class ElementStub {
  children: ElementStub[] = []
  dataset: Record<string, string> = {}
  style = { setProperty() {} }
  classList = { toggle() {} }
  listeners: Record<string, (e: unknown) => void> = {}
  selectors = new Map<string, ElementStub>()
  value = ''
  checked = false
  className = ''
  textContent = ''
  onclick = vi.fn()
  disabled = false
  inert = false
  hidden = false
  elements = { revision: { value: 0 } }
  onclose = vi.fn()
  submit = vi.fn()
  addEventListener(name: string, handler: (e: unknown) => void) { this.listeners[name] = handler }
  get lastElementChild() { return this.children.at(-1) }
  querySelector(key: string) {
    if (!this.selectors.has(key)) this.selectors.set(key, new ElementStub())
    return this.selectors.get(key)!
  }
  querySelectorAll(key: string) {
    if (key === '[data-copy], [data-delete]') return [this.querySelector('[data-copy]')]
    if (key.includes('button')) return ['send', 'later', 'flush', 'connect'].map((k) => this.querySelector(`[data-${k}]`))
    return []
  }
  append(...children: ElementStub[]) { this.children.push(...children) }
  prepend(...children: ElementStub[]) { this.children.unshift(...children) }
  replaceChildren(...children: ElementStub[]) { this.children = children }
  attributes: Record<string, string> = {}
  setAttribute(name: string, value: string) { this.attributes[name] = value }
  getBoundingClientRect() { return { top: 0, bottom: 0, left: 0, right: 0 } }
  focus() {}
  scrollIntoView = vi.fn()
  showModal() {}
}

async function setup(template = false, extra: Partial<ContractEditorData> = {}, volumes?: number[], contract: Partial<ContractEditorData['full']['contract']> = {}) {
  const html = render(template, extra, contract)
  const island = html.match(/id="ce-data">([^<]+)<\/script>/)![1]
  const data = JSON.parse(island!)
  const root = new ElementStub()
  if (volumes) {
    data.documents = volumes.map((length, i) => ({
      ...data.documents[0], id: 'pdf' + i, name: 'Studio agreement ' + (i + 1), pages: Array(length).fill([600, 800]),
    }))
    root.querySelector('[data-docs]').append(...volumes.map(() => new ElementStub()))
  }
  root.dataset.step = 'prepare'
  root.querySelector('[data-k="title"]').value = 'NDA'
  const layer = Object.assign(new ElementStub(), { parentElement: { dataset: { doc: 'pdf', page: '0' } } })
  const fetch = vi.fn()
  const make = (_tag: string, className = '', textContent = '') => Object.assign(new ElementStub(), { className, textContent })
  const context = {
    FormData, URLSearchParams, crypto, structuredClone, fetch, location: { search: '', assign: vi.fn() },
    document: { getElementById: () => ({ textContent: JSON.stringify(data) }), querySelector: () => root, createElementNS: make },
    getComputedStyle: () => ({ top: '86px', scrollPaddingTop: '24px' }), matchMedia: () => ({ matches: false }),
    make, showDocuments: () => new Map([['pdf/0', layer]]), place() {}, Option: class {}, IntersectionObserver: class { observe() {} },
    addEventListener() {}, setTimeout() {}, clearTimeout() {},
  }
  const api = await vm.runInNewContext(`(async () => {
    ${script}
    return { state, save, flush, touch, snapshot, add, issues, canConnect, changeRole, choices, go }
  })()`, context)
  return { api, root, layer, fetch, assign: context.location.assign, get: (name: string) => root.querySelector(`[data-${name}]`) }
}
const saved = (revision: number, ids = {}) => Response.json({ ok: true, revision, ids: { person: 'person', ...ids }, problems: [] })

describe('contract editor', () => {
  it('jumps by document, with no page picker or redundant single-PDF control', async () => {
    expect(render(true)).not.toContain('Go to page')
    expect((await setup()).get('doc-links').children).toHaveLength(0)
    const { get, fetch } = await setup(true, {}, [3, 6])
    const links = get('doc-links').children
    expect(links.map(link => link.attributes['aria-label'])).toEqual(['1 Studio agreement 1', '2 Studio agreement 2'])
    expect(links[0]!.attributes['aria-current']).toBe('true')
    links[1]!.onclick()
    expect(get('docs').children[1]!.scrollIntoView).toHaveBeenCalledWith({ block: 'start' })
    expect(links.map(link => link.attributes['aria-current'])).toEqual(['false', 'true'])
    expect(fetch).not.toHaveBeenCalled()
  })

  it('flushes the last draft edit before leaving review to choose an event', async () => {
    const { api, layer, get, fetch, assign } = await setup(true)
    api.add('signature', layer, 0, 0)
    fetch.mockResolvedValueOnce(saved(5))
    await get('connect').listeners.click!({})
    expect(fetch).toHaveBeenCalledOnce()
    expect(fetch.mock.calls[0]![0]).toBe('/dashboard/contracts/draft/save')
    expect(assign).toHaveBeenCalledWith('/dashboard/event-types?template=draft&from=review')
  })

  it('reopens review without an extra save and confirms timing against the latest revision', async () => {
    const { api, layer, root, get, fetch, assign } = await setup(true, {
      review: true, reviewIssues: [], connection: {
        eventId: 'intro', title: 'Intro', timing: 'booked', revision: 'rule-version', replacing: false, created: true,
      },
    })
    expect(root.dataset.step).toBe('review')
    expect(fetch).not.toHaveBeenCalled()
    api.add('signature', layer, 0, 0)
    const timing = root.querySelector('#ce-timing')
    timing.value = 'after'
    timing.listeners.change!({})
    expect(get('when').textContent).toContain('existing bookings')
    fetch.mockResolvedValueOnce(saved(5)).mockResolvedValueOnce(Response.json({ ok: true, to: '/dashboard/contracts?tab=templates&connected=intro' }))
    await get('connect').listeners.click!({})
    expect(fetch.mock.calls[1]![0]).toBe('/dashboard/contracts/draft/connect')
    expect(Object.fromEntries(fetch.mock.calls[1]![1].body)).toMatchObject({
      event: 'intro', timing: 'after', eventRevision: 'rule-version', revision: '5',
    })
    expect(assign).toHaveBeenCalledWith('/dashboard/contracts?tab=templates&connected=intro')
  })

  it('keeps sending and copying separate, escapes booking labels and preserves nonstandard reminder settings', () => {
    const html = render(false)
    expect(html).toContain('For A &amp; B')
    expect(html).toContain('value="4" selected>Every 4 days')
    expect(html).toContain('value="21" selected>21 days after sending')
    expect(html).toContain('data-send disabled')
    expect(html).not.toContain('data-copy>')
    const template = render(true)
    expect(template).toContain('data-connect disabled')
    expect(template).toContain('data-flush disabled')
    expect(template).not.toContain('data-send disabled')
  })

  it('edits a scheduled contract in place: no way to send from here, and the last change is saved before leaving', async () => {
    const waiting = { status: 'scheduled' as const, sendAt: Date.UTC(2027, 0, 4, 19, 0) }
    const html = render(false, {}, waiting)
    expect(html).toContain('<strong>Scheduled. Goes out Jan 4, 2027, 7:00 PM.</strong>')
    expect(html).toContain('the contract stays scheduled')
    expect(html).toContain('href="/dashboard/contracts/draft" data-exit')
    expect(html).toContain('<span>Back to contract</span>')
    expect(html).toContain('<a class="pu-btn" href="/dashboard/contracts/draft" data-done>Done</a>')
    expect(html).toContain('If anything is left to fix at that time, it is not sent and you get an email.')
    expect(html).not.toMatch(/data-send disabled|data-later disabled|data-delete>|Review &amp; send|Delete this draft/)
    const held = render(false, {}, { ...waiting, reason: 'Ada: place a <signature> field.' })
    expect(held).toContain('<strong>Not sent on Jan 4, 2027, 7:00 PM.</strong> Ada: place a &lt;signature&gt; field.')
    expect(held).not.toContain('Goes out')

    const { api, layer, get, fetch, assign } = await setup(false, {}, undefined, waiting)
    const done = Object.assign(get('done'), { href: '/dashboard/contracts/draft' })
    api.add('signature', layer, 0.5, 0.5)
    fetch.mockResolvedValueOnce(saved(5)).mockResolvedValueOnce(saved(6))
    await done.listeners.click!({ preventDefault() {} })
    expect(fetch).toHaveBeenCalledOnce()
    expect(fetch.mock.calls[0]![0]).toBe('/dashboard/contracts/draft/save')
    expect(assign).toHaveBeenCalledWith('/dashboard/contracts/draft')
    api.go('review')
    await api.flush()
    expect(get('ready').textContent).toBe('Ready to go out')
    expect(get('send').disabled).toBe(false)
    expect(fetch.mock.calls.every(([url]) => url === '/dashboard/contracts/draft/save')).toBe(true)
  })

  it('shows three template-only recipient cards and confirms before clearing saved details', async () => {
    const { api, get, layer } = await setup(true)
    const cards = () => get('people').children[0]!.children.find(n => n.className === 'ce-modes')!.children
    expect(cards().map(n => n.children[1]!.textContent)).toEqual(['Booking guest', 'Fixed recipient', 'Fill in each time'])
    expect(cards().every(n => n.children[2]!.textContent)).toBe(true)
    expect(cards().map(n => n.children[0]!.checked)).toEqual([true, false, false])
    api.add('signature', layer, 0.5, 0.5)
    const choose = (value: string) => cards().find(n => n.children[0]!.value === value)!.children[0]!.listeners.change!({})
    choose('fixed')
    expect(api.canConnect()).toBe(false)
    expect(cards().map(n => n.children[0]!.checked)).toEqual([false, true, false])
    const person = api.state.recipients[0]
    Object.assign(person, { name: 'Sam', email: 'sam@example.test' })
    choose('placeholder')
    Object.assign(get('confirm'), { returnValue: 'cancel' }).onclose()
    expect(person).toMatchObject({ mode: 'fixed', name: 'Sam', email: 'sam@example.test' })
    choose('placeholder')
    Object.assign(get('confirm'), { returnValue: 'change' }).onclose()
    expect(person).toMatchObject({ mode: 'placeholder', name: '', email: '' })
    expect(api.snapshot().fields[0].recipientId).toBe(person.id)
    expect(api.issues()[0].text).toContain('role label')
    choose('guest')
    expect(api.canConnect()).toBe(true)
    const draft = await setup()
    expect(draft.get('people').children[0]!.children.some(n => n.className === 'ce-modes')).toBe(false)
  })

  it('explains uploads, shows retention when needed and preserves optional file requests', async () => {
    const { api, get } = await setup(true)
    expect(render(true)).toContain('Only the sender can open the uploads.')
    expect(get('retention').hidden).toBe(true)
    get('add-upload').onclick()
    expect(get('request-summary').textContent).toBe('1 file requested')
    expect(get('retention').hidden).toBe(false)
    const row = get('uploads').children[0]!
    const required = row.children.find(n => n.className === 'pu-check')!.children[0]!
    expect(required.checked).toBe(true)
    required.checked = false
    required.listeners.change!({})
    expect(api.snapshot().uploads[0]).toMatchObject({ recipientId: 'person', required: false })
    row.children.find(n => n.textContent === 'Remove')!.onclick()
    expect(get('retention').hidden).toBe(true)
    expect(api.snapshot().uploads).toHaveLength(0)
  })

  it('places a required signature inside the page for a booking guest and undoes role changes', async () => {
    const { api, layer, get } = await setup(true)
    expect(api.state.recipients[0].mode).toBe('guest')
    expect(api.canConnect()).toBe(true)
    expect(api.issues()[0].stage).toBe('place')
    api.add('signature', layer, 0, 0)
    expect(api.snapshot().fields[0]).toMatchObject({ kind: 'signature', x: 0, y: 0, page: 0, recipientId: 'person', required: true })
    expect(api.issues()).toEqual([])
    api.changeRole(api.state.recipients[0], 'approver')
    expect(api.state.fields).toHaveLength(1)
    Object.assign(get('confirm'), { returnValue: 'change' }).onclose()
    expect(api.state.fields).toHaveLength(0)
    api.go('place')
    expect(get('kinds').children[0]!.disabled).toBe(true)
    expect(get('kinds').children[2]!.disabled).toBe(false)
    const undo = get('undo').lastElementChild as ElementStub & { onclick(): void }
    undo.onclick()
    expect(api.state.fields).toHaveLength(1)
    expect(api.state.recipients[0].role).toBe('signer')
  })

  it('can reassign signatures and file requests together before removing a signer', async () => {
    const { api, get, layer } = await setup()
    const first = api.state.recipients[0]
    api.state.recipients.push({ ...first, id: 'other', name: 'Sam' })
    api.state.uploads.push({ recipientId: first.id, label: 'Receipt' })
    api.add('signature', layer, 0.1, 0.2)
    api.changeRole(first, null)
    get('transfer').querySelector('select').value = 'other'
    Object.assign(get('confirm'), { returnValue: 'change' }).onclose()
    expect(api.state.recipients).toHaveLength(1)
    expect(api.snapshot().fields[0].recipientId).toBe('other')
    expect(api.snapshot().uploads[0].recipientId).toBe('other')
  })

  it('remaps pending field and upload assignments without replacing an active recipient option', async () => {
    const { api, layer, get, fetch } = await setup()
    const recipient = { id: 'temp', name: 'Sam', email: 'sam@example.test', role: 'signer', mode: 'fixed', auth: 'none' }
    api.state.recipients.push(recipient)
    api.choices()
    get('for').listeners.change!({ target: { value: 'temp' } })
    fetch.mockResolvedValueOnce(saved(5, { temp: 'actual' })).mockResolvedValueOnce(saved(6, { actual: 'actual' }))
    api.touch()
    const inFlight = api.save()
    api.state.uploads.push({ recipientId: 'temp', label: 'Receipt' })
    api.add('signature', layer, 0.5, 0.5)
    expect(await inFlight).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(2)
    const form = fetch.mock.calls[1]![1].body
    expect(form.get('revision')).toBe('5')
    const data = JSON.parse(form.get('data'))
    expect(data.fields[0].recipientId).toBe('actual')
    expect(data.uploads[0].recipientId).toBe('actual')
    expect(recipient.id).toBe('temp')
  })

  it('lets a legacy fill-in role be the booking guest only when it is the one open place', async () => {
    const { api, get } = await setup(true)
    const recipient = api.state.recipients[0]
    Object.assign(recipient, { name: 'Client', mode: 'placeholder' })
    expect(api.canConnect()).toBe(true)
    api.state.recipients.push({ ...recipient, id: 'guest2', mode: 'guest' })
    expect(api.canConnect()).toBe(false)
    expect(get('work').inert).toBe(false)
  })

  it('sends the revision from the pending save, never an old revision', async () => {
    const { api, layer, get, fetch } = await setup()
    fetch.mockResolvedValueOnce(saved(5)).mockResolvedValueOnce(Response.json({ ok: false, message: 'Conflict' }, { status: 409 }))
    api.add('signature', layer, 0.5, 0.5)
    api.save()
    await get('send').listeners.click!({})
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls[1]![0]).toBe('/dashboard/contracts/draft/send')
    expect(fetch.mock.calls[1]![1].body.get('revision')).toBe('5')
    expect(get('work').inert).toBe(true)
  })

  it('flushes before copying and blocks subsequent copies after a conflict', async () => {
    const { api, layer, get, fetch } = await setup(true)
    fetch.mockResolvedValueOnce(saved(5)).mockResolvedValueOnce(Response.json({ ok: false, message: 'Conflict' }, { status: 409 }))
    api.add('signature', layer, 0.5, 0.5)
    const form = get('copy')
    const submit = () => form.listeners.submit!({ preventDefault() {} })
    await submit()
    expect(form.elements.revision.value).toBe(5)
    expect(form.submit).toHaveBeenCalledOnce()
    api.touch()
    await submit()
    await submit()
    expect(form.submit).toHaveBeenCalledOnce()
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(get('connect').disabled).toBe(true)
  })


  it.each([false, true])('locks all actions after a stale save (template %s)', async (template) => {
    const { api, layer, get, fetch } = await setup(template)
    fetch.mockResolvedValueOnce(Response.json({ ok: false, message: 'Changed elsewhere' }, { status: 409 }))
    api.add('signature', layer, 0.5, 0.5)
    expect(await api.flush()).toBe(false)
    expect(get('work').inert).toBe(true)
    expect(get(template ? 'flush' : 'send').disabled).toBe(true)
    expect(await api.save()).toBe(false)
    expect(await api.flush()).toBe(false)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
