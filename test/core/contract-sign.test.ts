/** Exercise the shipped signer's radio names and progress without loading a PDF. */
import { readFileSync } from 'node:fs'
import { URL } from 'node:url'
import vm from 'node:vm'
import { expect, it } from 'vitest'

const script = readFileSync(new URL('../../assets/daybound/contract-sign.js', import.meta.url), 'utf8')
  .replace(/^import .* from '\.\/contract-pdf\.js'$/m, '')

class Element {
  textContent = ''
  title = ''
  name = ''
  checked = false
  attrs: Record<string, string> = {}
  parentElement?: Element
  classList = { toggle() {} }
  append(child: Element) { child.parentElement = this }
  setAttribute(key: string, value: string) { this.attrs[key] = value }
  querySelectorAll() { return [] }
  querySelector() { return new Element() }
  getContext() { return {} }
  addEventListener() {}
}

it('keeps same-named choices independent, counts each group once and supports old contracts', () => {
  const data = {
    documents: [{ id: 'pdf', pages: [[600, 800], [600, 800]] }], others: [],
    fields: [
      { choiceId: 'choice01', label: 'Single' }, { choiceId: 'choice01', label: 'Married', page: 1 },
      { choiceId: 'choice02', group: '' }, { choiceId: 'choice02', group: '' },
      { choiceId: 'choice03' }, { choiceId: 'choice03' },
      {}, { required: false },
      { kind: 'checkbox' }, { kind: 'checkbox' },
      { choiceId: 'choice04', required: false }, { choiceId: 'choice04', required: false },
    ].map((f, i) => ({ id: String(i), documentId: 'pdf', page: 0, kind: 'radio', group: 'Status', required: true, ...f })),
  }
  const progress = new Element()
  const root = new Element()
  const { nodes, update } = vm.runInNewContext(script + '\n;({ nodes, update })', {
    document: {
      getElementById: () => ({ textContent: JSON.stringify(data) }),
      querySelector: () => Object.assign(root, { querySelector: (s: string) => s === '[data-progress]' ? progress : new Element() }),
    },
    make: () => new Element(), place() {}, matchMedia: () => ({ matches: true }), addEventListener() {},
    showDocuments: () => new Map([['pdf/0', new Element()], ['pdf/1', new Element()]]),
  }) as { nodes: Map<string, Element>; update(): void }

  const option = (n: number) => nodes.get(String(n))!
  expect(option(1).attrs['aria-label']).toBe('Status, Married, required, page 2')
  expect(option(0).title).toBe('Status, Single')
  expect(option(2).title).toBe('Option 1')
  for (const i of [0, 2, 4, 6]) expect(option(i).name).toBe(option(i + 1).name)
  expect(new Set([0, 2, 4, 6].map(i => option(i).name)).size).toBe(4)
  expect(progress.textContent).toBe('0 of 5 done')
  for (const i of [1, 3, 5, 7, 9]) option(i).checked = true
  update()
  expect(progress.textContent).toBe('5 of 5 done')
})
