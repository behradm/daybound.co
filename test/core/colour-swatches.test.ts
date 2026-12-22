import { describe, expect, it } from 'vitest'
import { BRAND_COLOURS, PAGE_COLOURS, colourSwatches } from '../../src/http/pages/colour-swatches.js'

describe('colourSwatches', () => {
  const picker = '<input type="color" name="accent" value="#0e7c4c">'

  it('offers ten ready-made colours, then the picker for any other', () => {
    const html = colourSwatches(picker, null, 'Brand colours')
    expect(BRAND_COLOURS).toHaveLength(10)
    expect(html.match(/data-swatch="/g)).toHaveLength(10)
    expect(html).toMatch(/^<div class="pu-swatches" role="group" aria-label="Brand colours" data-swatches>/)
    expect(html.endsWith(`${picker}</div>`)).toBe(true)
    expect(html).not.toContain('aria-pressed="true"')
  })

  it('presses the current colour, whatever its case', () => {
    const html = colourSwatches(picker, '#0E7C4C', 'Brand colours')
    expect(html).toContain('data-swatch="#0e7c4c" style="--chip:#0e7c4c" aria-label="Forest" aria-pressed="true"')
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1)
  })

  it('offers page colours for a background', () => {
    const html = colourSwatches(picker, '#ffffff', 'Background colours', PAGE_COLOURS)
    expect(PAGE_COLOURS).toHaveLength(10)
    expect(html).toContain('aria-label="White" aria-pressed="true"')
    expect(html).not.toContain('aria-label="Forest"')
  })
})
