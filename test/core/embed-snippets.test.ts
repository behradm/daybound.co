import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SNIPPET_OPTIONS,
  EMBED_STYLES,
  embedSnippet,
  parseSnippetOptions,
  type SnippetOptions,
} from '../../src/http/embed-snippets.js'

const BASE = 'https://book.example/'
const PATH = '/serge/intro'
const opts = (o: Partial<SnippetOptions>): SnippetOptions => ({ ...DEFAULT_SNIPPET_OPTIONS, ...o })
const parse = (s: string) => {
  const p = new URLSearchParams(s)
  return parseSnippetOptions((k) => p.get(k))
}

describe('embed code, per style', () => {
  it('inline: the script with the page URL, before which it inserts itself (no async)', () => {
    expect(embedSnippet(BASE, PATH, opts({ style: 'inline' }))).toBe(
      '<script src="https://book.example/embed.js" data-url="https://book.example/serge/intro" data-style="inline"></script>',
    )
  })

  it('pop-up button: text and colours', () => {
    expect(embedSnippet(BASE, PATH, opts({ style: 'button', text: 'Talk to us', color: '#ff0000', textColor: '#ffffff' }))).toBe(
      '<script src="https://book.example/embed.js" data-url="https://book.example/serge/intro" data-style="button"' +
        ' data-text="Talk to us" data-color="#ff0000" data-text-color="#ffffff"></script>',
    )
  })

  it('pop-up text link: text, no colours', () => {
    const code = embedSnippet(BASE, PATH, opts({ style: 'text', text: 'Book a call', color: '#ff0000' }))
    expect(code).toContain('data-style="text" data-text="Book a call"')
    expect(code).not.toContain('data-color')
  })

  it('floating button and launcher: corner, colour, and async', () => {
    for (const style of ['badge', 'launcher'] as const) {
      const code = embedSnippet(BASE, PATH, opts({ style, position: 'left', color: '#123456' }))
      expect(code).toContain(`data-style="${style}"`)
      expect(code).toContain('data-position="left"')
      expect(code).toContain('data-color="#123456"')
      expect(code).toMatch(/ async><\/script>$/)
    }
  })

  it('page options ride on every script style', () => {
    for (const style of EMBED_STYLES.filter((s) => s !== 'iframe')) {
      const code = embedSnippet(BASE, PATH, opts({ style, theme: 'dark', hideDetails: true, accent: '#aa0000', background: '#000000' }))
      expect(code).toContain('data-theme="dark"')
      expect(code).toContain('data-hide-details="true"')
      expect(code).toContain('data-accent="#aa0000"')
      expect(code).toContain('data-background="#000000"')
    }
  })

  it('plain iframe: no script, the options on the URL, a fixed height', () => {
    expect(embedSnippet(BASE, PATH, opts({ style: 'iframe', theme: 'dark', hideDetails: true, accent: '#aa0000', height: 800 }))).toBe(
      '<iframe src="https://book.example/serge/intro?embed=1&amp;theme=dark&amp;hide_details=1&amp;accent=%23aa0000"' +
        ' title="Booking page" width="100%" height="800" frameborder="0" style="border:0;max-width:100%"></iframe>',
    )
  })
})

describe('embed code options are validated and escaped', () => {
  it('escapes the button text', () => {
    const code = embedSnippet(BASE, PATH, parse('style=button&text=%22%3E%3Cscript%3Ealert(1)%3C%2Fscript%3E'))
    expect(code).not.toContain('<script>alert')
    expect(code).toContain('data-text="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"')
  })

  it('rejects anything but #rrggbb colours, and unknown styles, themes and corners', () => {
    const o = parse(
      'style=evil&theme=neon&position=top&color=red&text_color=%23abcdef&colors=1&accent=url(x)&bg=%23fff&height=99999',
    )
    expect(o).toEqual(DEFAULT_SNIPPET_OPTIONS)
  })

  it('ignores the page colours unless "use different colours" is ticked', () => {
    expect(parse('accent=%23aa0000&bg=%23000000')).toMatchObject({ accent: null, background: null })
    expect(parse('colors=1&accent=%23aa0000&bg=%23000000')).toMatchObject({ accent: '#aa0000', background: '#000000' })
  })

  it('caps the text and strips control characters', () => {
    expect(parse(`text=${'a'.repeat(100)}`).text).toHaveLength(60)
    expect(parse('text=a%0Ab').text).toBe('a b')
    expect(parse('text=%20%20').text).toBe('Book a meeting')
  })

  it('escapes the URL too (a slug never has quotes, but the path is not trusted here)', () => {
    expect(embedSnippet(BASE, '/a"b/c', opts({}))).toContain('data-url="https://book.example/a&quot;b/c"')
  })
})
