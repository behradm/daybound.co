import { describe, expect, it } from 'vitest'
import {
  embedCarry,
  embedCss,
  embedHiddenInputs,
  embedLook,
  embedOptionsFromForm,
  embedOptionsFromQuery,
} from '../../src/http/embed-options.js'

const q = (s: string) => embedOptionsFromQuery(new URLSearchParams(s))

describe('embed options on the booking page URL', () => {
  it('are only read on the embedded copy', () => {
    expect(q('theme=dark&accent=%23112233')).toBeNull()
    expect(q('embed=true&theme=dark')).toBeNull()
    expect(q('embed=1')).toMatchObject({ theme: null, hideDetails: false, accent: null, background: null })
  })

  it('reads every documented option', () => {
    const o = q(
      'embed=1&theme=dark&hide_details=1&accent=%23AA0000&bg=%23fafafa&name=Ada&email=ada%40example.com' +
        '&q_agenda=Pricing&utm_source=newsletter&utm_campaign=winter',
    )
    expect(o).toEqual({
      theme: 'dark',
      hideDetails: true,
      accent: '#aa0000',
      background: '#fafafa',
      name: 'Ada',
      email: 'ada@example.com',
      answers: [['agenda', 'Pricing']],
      utm: [
        ['utm_source', 'newsletter'],
        ['utm_campaign', 'winter'],
      ],
    })
  })

  it('drops anything that is not a valid value instead of passing it on', () => {
    const o = q(
      'embed=1&theme=purple&accent=red&bg=%23fff&accent2=%23000000&name=' +
        encodeURIComponent('x'.repeat(201)) +
        '&q_bad%20key=1&q_ok=' +
        encodeURIComponent('line\u0000break') +
        '&utm_source=' +
        encodeURIComponent('y'.repeat(256)),
    )!
    expect(o.theme).toBeNull()
    expect(o.accent).toBeNull()
    expect(o.background).toBeNull()
    expect(o.name).toBeNull()
    expect(o.answers).toEqual([])
    expect(o.utm).toEqual([])
  })

  it('caps prefilled answers at 10', () => {
    const many = Array.from({ length: 15 }, (_, i) => `q_a${i}=v${i}`).join('&')
    expect(q(`embed=1&${many}`)!.answers).toHaveLength(10)
  })

  it('carries the same options on every link, URL-encoded', () => {
    const o = q('embed=1&theme=light&accent=%23123456&name=A%26B&utm_medium=x%3Cy')
    expect(embedCarry(o)).toBe('embed=1&theme=light&accent=%23123456&name=A%26B&utm_medium=x%3Cy')
    expect(embedCarry(null)).toBe('embed=1')
  })

  it('escapes hidden inputs and leaves the prefill out of the confirm form', () => {
    const o = q('embed=1&name=%22%3E%3Cscript%3E&email=a%40b.c&q_agenda=x&utm_source=%22%3E')
    const withPrefill = embedHiddenInputs(o, { prefill: true })
    expect(withPrefill).toContain('name="name" value="&quot;&gt;&lt;script&gt;"')
    expect(withPrefill).not.toContain('<script>')
    const confirm = embedHiddenInputs(o, { prefill: false })
    expect(confirm).not.toContain('name="name"')
    expect(confirm).not.toContain('name="email"')
    expect(confirm).not.toContain('name="q_agenda"')
    expect(confirm).toContain('name="utm_source" value="&quot;&gt;"')
    expect(confirm.startsWith('<input type="hidden" name="embed" value="1">')).toBe(true)
  })

  it('reads the same options back from a posted form', () => {
    const form = new FormData()
    form.set('embed', '1')
    form.set('theme', 'dark')
    form.set('bg', '#000000')
    form.set('q_agenda', 'typed answer')
    form.set('file', new Blob(['x']))
    const o = embedOptionsFromForm(form)!
    expect(o.theme).toBe('dark')
    expect(o.background).toBe('#000000')
    expect(o.answers).toEqual([['agenda', 'typed answer']])
  })

  it('puts the embed colours on top of the owner look, and makes one when there is none', () => {
    const own = { accent: '#111111', background: null, backgroundImageKey: null }
    expect(embedLook(own, q('embed=1'))).toBe(own)
    expect(embedLook(own, q('embed=1&accent=%23222222'))).toEqual({ ...own, accent: '#222222' })
    expect(embedLook(null, q('embed=1&bg=%23333333'))).toMatchObject({ accent: null, background: '#333333' })
    expect(embedLook(null, null)).toBeNull()
  })

  it('hides the details but keeps the time zone picker', () => {
    expect(embedCss(q('embed=1'))).toBe('')
    const css = embedCss(q('embed=1&hide_details=1'))
    expect(css).toContain('.pu-event-header>:not(.pu-meta)')
    expect(css).toContain('.pu-meta>li:not(:last-child)')
  })
})
