import { readFileSync } from 'node:fs'
import { URL, URLSearchParams } from 'node:url'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('../../assets/daybound/event-draft.js', import.meta.url), 'utf8').replaceAll('export function ', 'function ')
const origin = 'https://daybound.test'
const path = '/dashboard/event-types'
const id = '076c52b0-93fb-4c33-846d-977824a4ec78'

/** Load each page afresh, sharing only this tab’s session storage. */
function tab() {
  const values = new Map<string, string>()
  const sessionStorage = {
    getItem: (key: string) => values.get(key),
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  }
  let next = ''
  const page = (url: string) => vm.runInNewContext(source + '\n;({eventReturn,restoreEvent,editTemplate})', {
    URL, URLSearchParams, sessionStorage, crypto: { randomUUID: () => id },
    location: Object.assign(new URL(url, origin), { assign: (target: URL) => { next = String(target) } }),
    document: { querySelector: () => null }, history: { replaceState() {} },
  })
  const open = (form: object) => {
    const link = {
      href: origin + '/dashboard/contracts?tab=templates',
      hasAttribute: () => false,
      addEventListener: (_: string, click: (e: object) => void) => click({ preventDefault() {} }),
    }
    page(path).editTemplate(form, link)
    return page(next)
  }
  return { page, open, values }
}

const form = (action: string, user = 'host') => ({
  action: origin + action, dataset: { user }, querySelectorAll: () => [], querySelector: () => null,
  elements: [
    { name: 'csrf', value: 'server-token' }, { name: 'title', value: 'Private draft' },
    { name: 'active', type: 'checkbox', checked: false }, { name: 'sendContract', type: 'checkbox', checked: true },
    { name: 'template', value: 'old' }, { name: 'timing', value: 'after' }, { name: 'minNoticeMinutes', value: '360' },
    { name: 'questions', value: 'Organisation | text | required' },
  ],
})

describe('return from template creation', () => {
  it.each([path, path + '/evt_1'])('restores unsaved fields for %s while retaining the new template and fresh CSRF token', action => {
    const { open, page, values } = tab()
    const before = form(action)
    const template = open(before)
    const target = template.eventReturn('newTemplate')
    expect(target).toBe((action === path ? path + '/new' : action) + '?eventDraft=' + id + '&template=newTemplate#contract')
    expect([...values.values()][0]).not.toContain('server-token')
    const after = form(action)
    for (const control of after.elements) {
      if (control.type === 'checkbox') control.checked = true
      else control.value = control.name === 'template' ? 'newTemplate' : control.name === 'csrf' ? 'fresh' : ''
    }
    page(target).restoreEvent(after)
    expect(after.elements.map(c => c.checked ?? c.value)).toEqual([
      'fresh', 'Private draft', false, true, 'newTemplate', 'after', '360', 'Organisation | text | required',
    ])
    expect(values.size).toBe(0)
  })

  it('restores the original choice on cancel, and never restores on another account or event', () => {
    const { open, page } = tab()
    const event = path + '/evt_1'
    const target = open(form(event)).eventReturn()
    const other = form(event, 'someone-else')
    other.elements[4]!.value = ''
    page(target).restoreEvent(other)
    expect(other.elements[4]!.value).toBe('')
    other.dataset.user = 'host'
    page(target.replace('evt_1', 'evt_2')).restoreEvent(other)
    expect(other.elements[4]!.value).toBe('')
    page(target).restoreEvent(other)
    expect(other.elements[4]!.value).toBe('old')
  })
})
