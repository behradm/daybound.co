import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('page transitions', () => {
  it('fade the content in without a cross-page view transition, which could leave a page blank (pt20)', () => {
    const css = readFileSync('assets/daybound/transitions.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    expect(css).toContain('main, [data-swapped] { animation: db-fade-in')
    expect(css).not.toContain('view-transition')
  })
})
