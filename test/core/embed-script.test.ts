/**
 * The served `/embed.js`, run for real against a small fake DOM in a fresh
 * `node:vm` context: what it inserts for each style, which messages it
 * accepts, the dialog's keyboard behaviour, and that it leaves exactly one
 * global behind. A fake rather than a browser because the project has no DOM
 * library; the fake implements only what the script touches, so a script
 * change that reaches for more fails here loudly.
 */
import { gzipSync } from 'node:zlib'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'
import { EMBED_CLOSE_TYPE, EMBED_MESSAGE_TYPE, EMBED_STEP_TYPE, embedPageSnippet, embedScript } from '../../src/http/embed.js'

const ORIGIN = 'https://book.example'

type Listener = (e: Record<string, unknown>) => void

class FakeEl {
  tagName: string
  className = ''
  id = ''
  type = ''
  href = ''
  src = ''
  title = ''
  loading = ''
  tabIndex = -1
  textContent = ''
  innerHTML = ''
  hidden = false
  dataset: Record<string, string> = {}
  style: Record<string, string> = {}
  attrs: Record<string, string> = {}
  children: FakeEl[] = []
  parentNode: FakeEl | null = null
  onclick: ((e: Record<string, unknown>) => void) | null = null
  onfocus: (() => void) | null = null
  contentWindow: object | null
  constructor(
    tag: string,
    private doc: FakeDoc,
  ) {
    this.tagName = tag.toUpperCase()
    this.contentWindow = tag === 'iframe' ? { frame: true } : null
  }
  setAttribute(k: string, v: string) {
    this.attrs[k] = String(v)
  }
  getAttribute(k: string) {
    return this.attrs[k] ?? null
  }
  appendChild(c: FakeEl) {
    c.parentNode = this
    this.children.push(c)
    return c
  }
  insertBefore(c: FakeEl, ref: FakeEl) {
    c.parentNode = this
    this.children.splice(this.children.indexOf(ref), 0, c)
    return c
  }
  removeChild(c: FakeEl) {
    this.children.splice(this.children.indexOf(c), 1)
    c.parentNode = null
    return c
  }
  focus() {
    this.doc.activeElement = this
    this.onfocus?.()
  }
  closest(sel: string): FakeEl | null {
    const attr = /^\[([a-z-]+)\]$/.exec(sel)?.[1]
    if (!attr) return null
    let n: FakeEl | null = this
    while (n) {
      if (attr in n.attrs) return n
      n = n.parentNode
    }
    return null
  }
  click() {
    const e = { target: this, defaultPrevented: false, preventDefault() { e.defaultPrevented = true } }
    this.onclick?.(e)
    this.doc.fire('click', e)
    return e
  }
  /** Every element below this one, depth first. */
  all(): FakeEl[] {
    return this.children.flatMap((c) => [c, ...c.all()])
  }
}

class FakeDoc {
  activeElement: FakeEl | null = null
  currentScript: FakeEl | null = null
  documentElement = new FakeEl('html', this)
  head = new FakeEl('head', this)
  body = new FakeEl('body', this)
  listeners: Record<string, Listener[]> = {}
  constructor() {
    this.documentElement.appendChild(this.head)
    this.documentElement.appendChild(this.body)
  }
  createElement(tag: string) {
    return new FakeEl(tag, this)
  }
  getElementById(id: string) {
    return this.documentElement.all().find((e) => e.id === id) ?? null
  }
  addEventListener(type: string, fn: Listener) {
    ;(this.listeners[type] ??= []).push(fn)
  }
  removeEventListener(type: string, fn: Listener) {
    this.listeners[type] = (this.listeners[type] ?? []).filter((f) => f !== fn)
  }
  fire(type: string, e: Record<string, unknown>) {
    for (const fn of [...(this.listeners[type] ?? [])]) fn(e)
  }
}

function setup(search = '') {
  const document = new FakeDoc()
  const events: Array<{ type: string; detail: unknown }> = []
  const messageListeners: Listener[] = []
  const window: Record<string, unknown> = {
    location: { search },
    addEventListener(type: string, fn: Listener) {
      if (type === 'message') messageListeners.push(fn)
    },
    dispatchEvent(e: { type: string; detail: unknown }) {
      events.push(e)
    },
  }
  class CustomEvent {
    constructor(
      public type: string,
      init: { detail: unknown },
    ) {
      this.detail = init.detail
    }
    detail: unknown
  }
  const context = vm.createContext({ window, document, URLSearchParams, CustomEvent })
  const globalsBefore = Object.keys(context)
  const windowBefore = Object.keys(window)

  /** Run the served script once, as if from a `<script>` with these data attributes. */
  function load(dataset: Record<string, string>, into: FakeEl = document.body) {
    const tag = document.createElement('script')
    tag.dataset = dataset
    into.appendChild(tag)
    document.currentScript = tag
    vm.runInContext(embedScript(`${ORIGIN}/`), context)
    document.currentScript = null
    return tag
  }
  function post(data: unknown, source: unknown, origin = ORIGIN) {
    for (const fn of messageListeners) fn({ data, source, origin })
  }
  const iframes = () => document.documentElement.all().filter((e) => e.tagName === 'IFRAME')
  return { document, window, context, events, load, post, iframes, globalsBefore, windowBefore, messageListeners }
}

describe('embed.js size and footprint', () => {
  it('stays under 8 KB, and 3.5 KB gzipped', () => {
    const body = embedScript(`${ORIGIN}/`)
    expect(new TextEncoder().encode(body).byteLength).toBeLessThan(8 * 1024)
    expect(gzipSync(body).byteLength).toBeLessThan(3.5 * 1024)
  })

  it('adds exactly one global, window.Daybound, and nothing to the page scope', () => {
    const t = setup()
    t.load({ url: `${ORIGIN}/serge/intro` })
    t.load({ url: `${ORIGIN}/serge/intro`, style: 'launcher' })
    expect(Object.keys(t.window).filter((k) => !t.windowBefore.includes(k))).toEqual(['Daybound'])
    expect(Object.keys(t.context).filter((k) => !t.globalsBefore.includes(k))).toEqual([])
    expect(Object.keys(t.window.Daybound as object).sort()).toEqual(['close', 'init', 'open', 'v'])
    // One message listener however many widgets the page has.
    expect(t.messageListeners).toHaveLength(1)
  })
})

describe('embed.js styles', () => {
  it('inline: an iframe before the script, with the options on its URL', () => {
    const t = setup('?utm_source=news&other=1')
    const tag = t.load({ url: `${ORIGIN}/serge/intro`, theme: 'dark', hideDetails: 'true', accent: '#AA0000', name: 'Ada', tz: 'Europe/Berlin' })
    const [f] = t.iframes()
    expect(f).toBeDefined()
    expect(t.document.body.children.indexOf(f!)).toBe(t.document.body.children.indexOf(tag) - 1)
    const u = new URL(f!.src)
    expect(u.origin + u.pathname).toBe(`${ORIGIN}/serge/intro`)
    expect(Object.fromEntries(u.searchParams)).toEqual({
      embed: '1',
      theme: 'dark',
      hide_details: '1',
      accent: '#AA0000',
      name: 'Ada',
      utm_source: 'news',
      tz: 'Europe/Berlin',
    })
  })

  it('keeps the old data-user / data-event form working', () => {
    const t = setup()
    t.load({ user: 'serge', event: 'intro', height: '560' })
    expect(t.iframes()[0]!.src.startsWith(`${ORIGIN}/serge/intro?embed=1`)).toBe(true)
    expect(t.iframes()[0]!.style.cssText).toContain('min-height:560px')
  })

  it('ignores a data-url on another origin', () => {
    const t = setup()
    t.load({ url: 'https://evil.example/serge/intro' })
    expect(t.iframes()).toHaveLength(0)
  })

  it('button: inserts a button; a click opens a pop-up dialog, Escape closes it and focus returns', () => {
    const t = setup()
    t.load({ url: `${ORIGIN}/serge/intro`, style: 'button', text: '<b>Talk</b>', color: '#ffffff' })
    const btn = t.document.body.all().find((e) => e.className === 'dbd-b')!
    expect(btn.textContent).toBe('<b>Talk</b>')
    expect(btn.innerHTML).toBe('')
    expect(btn.style.color).toBe('#111')
    expect(t.iframes()).toHaveLength(0)
    btn.focus()
    btn.click()
    const dlg = t.document.body.all().find((e) => e.attrs.role === 'dialog')!
    expect(dlg.attrs['aria-modal']).toBe('true')
    expect(t.document.activeElement!.className).toBe('dbd-x')
    expect(t.iframes()).toHaveLength(1)
    t.document.fire('keydown', { key: 'Escape' })
    expect(t.iframes()).toHaveLength(0)
    expect(t.document.activeElement).toBe(btn)
  })

  it('the dialog traps focus between its close button and the frame', () => {
    const t = setup()
    t.load({ url: `${ORIGIN}/serge/intro`, style: 'button' })
    t.document.body.all().find((e) => e.className === 'dbd-b')!.click()
    const dlg = t.document.body.all().find((e) => e.attrs.role === 'dialog')!
    const [start, close, frame, end] = dlg.children
    expect([start!.tabIndex, end!.tabIndex]).toEqual([0, 0])
    end!.focus()
    expect(t.document.activeElement).toBe(close)
    start!.focus()
    expect(t.document.activeElement).toBe(frame)
  })

  it('text: a link to the page itself (works without the script), opening the pop-up', () => {
    const t = setup()
    t.load({ url: `${ORIGIN}/serge/intro`, style: 'text', text: 'Book' })
    const a = t.document.body.all().find((e) => e.tagName === 'A')!
    expect(a.href).toBe(`${ORIGIN}/serge/intro`)
    const e = a.click()
    expect(e.defaultPrevented).toBe(true)
    expect(t.iframes()).toHaveLength(1)
  })

  it('badge: a corner button; the close button closes the pop-up', () => {
    const t = setup()
    t.load({ url: `${ORIGIN}/serge/intro`, style: 'badge', position: 'left', text: 'Book now' })
    const badge = t.document.body.all().find((e) => e.className.includes('dbd-c'))!
    expect(badge.className).toContain('dbd-pill')
    expect(badge.className).toContain('dbd-l')
    expect(badge.textContent).toBe('Book now')
    badge.click()
    expect(t.document.body.all().some((e) => e.className === 'dbd-ov')).toBe(true)
    t.document.body.all().find((e) => e.className === 'dbd-x')!.click()
    expect(t.iframes()).toHaveLength(0)
  })

  it('launcher: a labelled round button opening the panel on its teaser, toggling aria-expanded', () => {
    const t = setup()
    t.load({ url: `${ORIGIN}/serge/intro`, style: 'launcher', text: 'Chat about a booking', color: '#000000' })
    const btn = t.document.body.all().find((e) => e.className.includes('dbd-round'))!
    expect(btn.attrs['aria-label']).toBe('Chat about a booking')
    expect(btn.attrs['aria-expanded']).toBe('false')
    expect(btn.style.color).toBe('#fff')
    btn.click()
    expect(btn.attrs['aria-expanded']).toBe('true')
    const panel = t.document.body.all().find((e) => e.className.includes('dbd-panel'))!
    expect(btn.attrs['aria-controls']).toBe(panel.id)
    expect(new URL(t.iframes()[0]!.src).searchParams.get('view')).toBe('panel')
    btn.click()
    expect(btn.attrs['aria-expanded']).toBe('false')
    expect(t.iframes()).toHaveLength(0)
  })

  it('two corner widgets on one side stack instead of overlapping', () => {
    const t = setup()
    t.load({ url: `${ORIGIN}/serge/intro`, style: 'launcher' })
    t.load({ url: `${ORIGIN}/serge/other`, style: 'badge' })
    const corners = t.document.body.all().filter((e) => e.className.includes('dbd-c'))
    expect(corners.map((c) => c.style.bottom)).toEqual(['20px', '92px'])
  })

  it('Daybound.open with prefill and UTM object; data-daybound-open on any link', () => {
    const t = setup()
    t.load({ url: `${ORIGIN}/serge/intro` })
    const api = t.window.Daybound as { open(o: object): unknown; close(): void }
    api.open({ url: `${ORIGIN}/serge/intro`, prefill: { name: 'Ada', email: 'a@b.c', answers: { agenda: 'Hi' } }, utm: { utmCampaign: 'x' } })
    const popup = t.iframes().at(-1)!
    const p = new URL(popup.src).searchParams
    expect([p.get('name'), p.get('email'), p.get('q_agenda'), p.get('utm_campaign')]).toEqual(['Ada', 'a@b.c', 'Hi', 'x'])
    api.close()
    expect(t.iframes()).toHaveLength(1)

    const link = t.document.createElement('a')
    link.setAttribute('data-daybound-open', '')
    link.dataset = { url: `${ORIGIN}/serge/intro` }
    t.document.body.appendChild(link)
    expect(link.click().defaultPrevented).toBe(true)
    expect(t.iframes()).toHaveLength(2)
  })
})

describe('embed.js accepts messages only from Daybound frames, in the expected shape', () => {
  function inline() {
    const t = setup()
    t.load({ url: `${ORIGIN}/serge/intro` })
    return { t, f: t.iframes()[0]! }
  }

  it('resizes the inline frame on a valid height', () => {
    const { t, f } = inline()
    t.post({ t: EMBED_MESSAGE_TYPE, h: 900 }, f.contentWindow)
    expect(f.style.height).toBe('900px')
  })

  it('ignores another origin, another source, a wrong shape or an out-of-range height', () => {
    const { t, f } = inline()
    t.post({ t: EMBED_MESSAGE_TYPE, h: 901 }, f.contentWindow, 'https://evil.example')
    t.post({ t: EMBED_MESSAGE_TYPE, h: 902 }, {})
    t.post(`{"t":"${EMBED_MESSAGE_TYPE}","h":903}`, f.contentWindow)
    t.post({ t: EMBED_MESSAGE_TYPE, h: '904px' }, f.contentWindow)
    t.post({ t: EMBED_MESSAGE_TYPE, h: 99999 }, f.contentWindow)
    t.post({ t: EMBED_MESSAGE_TYPE, h: 10.5 }, f.contentWindow)
    t.post(null, f.contentWindow)
    expect(f.style.height).toBeUndefined()
  })

  it('turns a known step into a window event, and nothing else', () => {
    const { t, f } = inline()
    t.post({ t: EMBED_STEP_TYPE, s: 'booked' }, f.contentWindow)
    t.post({ t: EMBED_STEP_TYPE, s: 'toString' }, f.contentWindow)
    t.post({ t: EMBED_STEP_TYPE, s: '__proto__' }, f.contentWindow)
    t.post({ t: EMBED_STEP_TYPE, s: 'booked' }, f.contentWindow, 'https://evil.example')
    expect(t.events.map((e) => e.type)).toEqual(['daybound:booked'])
  })

  it('closes a pop-up on the page\'s Escape message, only from that pop-up\'s frame', () => {
    const t = setup()
    t.load({ url: `${ORIGIN}/serge/intro`, style: 'badge' })
    t.document.body.all().find((e) => e.className.includes('dbd-c'))!.click()
    const f = t.iframes()[0]!
    t.post({ t: EMBED_CLOSE_TYPE }, {})
    t.post({ t: EMBED_CLOSE_TYPE }, f.contentWindow, 'https://evil.example')
    expect(t.iframes()).toHaveLength(1)
    t.post({ t: EMBED_CLOSE_TYPE }, f.contentWindow)
    expect(t.iframes()).toHaveLength(0)
  })
})

describe('the booking page side', () => {
  it('posts its height, its step and Escape, and carries no guest data', () => {
    const s = embedPageSnippet('booked')
    expect(s).toContain(EMBED_MESSAGE_TYPE)
    expect(s).toContain(`{t:'${EMBED_STEP_TYPE}',s:'booked'}`)
    expect(s).toContain(EMBED_CLOSE_TYPE)
    expect(s).not.toMatch(/email|name|value/)
  })
})

describe('embed.js targets a whole meeting types page too', () => {
  it('data-user alone points at /:slug, with no trailing slash', () => {
    const t = setup()
    t.load({ user: 'serge' })
    expect(t.iframes()[0]!.src.startsWith(`${ORIGIN}/serge?embed=1`)).toBe(true)
  })
  it('the launcher opens a /:slug page on its teaser view', () => {
    const t = setup()
    t.load({ url: `${ORIGIN}/serge`, style: 'launcher' })
    t.document.body.all().find((e) => e.className.includes('dbd-round'))!.click()
    const u = new URL(t.iframes()[0]!.src)
    expect([u.pathname, u.searchParams.get('view')]).toEqual(['/serge', 'panel'])
  })
})
