import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { sitePage } from '../../src/http/pages/site/catalog.js'
import { renderSitePage } from '../../src/http/pages/site/layout.js'

const opts = { brandName: 'Daybound', baseUrl: 'https://example.test', supportEmail: 'help@example.test', trialPath: '/signup' }
const before = { booking: true, signing: false, notes: false }
const after = { booking: true, signing: true, notes: true }
const solo = ['consultants', 'coaches', 'photographers']
const teams = ['startups', 'agencies', 'recruiters']
const roles = [...solo, ...teams]
const products = { booking: '/products/booking', signing: '/products/contract-signing', notes: '/products/note-taker' }

function page(path: string, live = before) {
  return renderSitePage(sitePage(path)!, { ...opts, live })
}

// Run the shipped filter script with just the selectors it needs. The button
// labels, grouping and example data all come from the rendered page.
const script = readFileSync(`${import.meta.dirname}/../../assets/daybound/site-solutions.js`, 'utf8')
function filters(html: string) {
  const buttons = [...html.matchAll(/<button [^>]*aria-pressed="(?:true|false)"([^>]*)>(.*?)<\/button>/gs)].map(([, attrs, label]) => ({
    name: attrs!.match(/aria-label="([^"]+)"/)?.[1] ?? label, pressed: false, click() {},
    setAttribute(key: string, value: string) { if (key === 'aria-pressed') this.pressed = value === 'true' },
    addEventListener(event: string, fn: () => void) { if (event === 'click') this.click = fn },
  }))
  return { buttons, hidden: true, querySelectorAll: () => buttons }
}

describe('Solutions', () => {
  it('filters the six workday examples by audience and restores all of them', () => {
    const html = page('/solutions').split('id="work"')[1]!.split('</section>')[0]!
    const cards = [...html.matchAll(/href="\/solutions\/([^"]+)" data-group="(\d+)"/g)].map(([, role, group]) =>
      ({ role, dataset: { group }, hidden: false }))
    const controls = filters(html)
    const index = { querySelector: () => controls, querySelectorAll: () => cards }
    const document = { querySelector: (s: string) => s === '.so-index' ? index : null, querySelectorAll: () => [] }
    runInNewContext(script, { document })
    expect(controls.hidden).toBe(false)
    const visible = () => cards.filter(card => !card.hidden).map(card => card.role)
    expect(visible()).toEqual(roles)
    for (const [i, expected] of [[1, solo], [2, teams], [0, roles]] as const) {
      controls.buttons[i]!.click()
      expect(visible()).toEqual(expected)
      expect(controls.buttons.map(b => b.pressed)).toEqual([0, 1, 2].map(n => n === i))
    }
  })

  it('switches between product previews and identifies upcoming tools before selecting them', () => {
    const html = page('/solutions/startups').split('class="so-sample"')[1]!.split('id="workday"')[0]!
    const controls = filters(html)
    const scenes = [...html.matchAll(/class="so-scene"([^>]*)>/g)].map(([, attrs]) => ({ hidden: attrs!.includes('hidden') }))
    const sample = { querySelector: () => controls, querySelectorAll: () => scenes }
    const document = { querySelector: (s: string) => s === '.so-sample' ? sample : null, querySelectorAll: () => [] }
    runInNewContext(script, { document })
    expect(controls.buttons.map(b => b.name)).toEqual(['Booking', 'Contract signing (upcoming)', 'Note taker (upcoming)'])
    for (const i of [1, 2, 0]) {
      controls.buttons[i]!.click()
      expect(scenes.map(scene => scene.hidden)).toEqual([0, 1, 2].map(n => n !== i))
    }
  })

  it.each(roles)('lets %s switch meetings while retaining a complete table without JS', role => {
    const html = page('/solutions/' + role).split('class="so-cases"')[1]!.split('</details>')[0]!
    expect(html).toMatch(/<details [^>]*open>/)
    const rows = [...html.matchAll(/<tr [^>]*>\s*<th scope="row"[^>]*>.*?<span>(.*?)<\/span><\/th>(.*?)<\/tr>/gs)].map(([, name, cells]) => ({
      name, querySelectorAll: () => [...cells!.matchAll(/<\/span><span>(.*?)<\/span><\/td>/g)].map(([, textContent]) => ({ textContent })),
    }))
    const controls = filters(html)
    expect(rows.length).toBeGreaterThan(1)
    expect(controls.buttons.map(b => b.name)).toEqual(rows.map(row => row.name))
    const outputs = [{ textContent: '' }, { textContent: '' }, { textContent: '' }]
    const picker = { hidden: true }
    const details = { open: true }
    const example = {
      querySelector: (s: string) => s.includes('.so-filters') ? controls : ({ '.so-picker': picker, details })[s],
      querySelectorAll: (s: string) => s === 'tbody tr' ? rows : outputs,
    }
    const document = { querySelector: () => null, querySelectorAll: (s: string) => s === '.so-cases' ? [example] : [] }
    runInNewContext(script, { document })
    expect(picker.hidden).toBe(false)
    expect(details.open).toBe(false)
    for (const [i, button] of controls.buttons.entries()) {
      if (i) button.click()
      expect(button.pressed).toBe(true)
      expect(outputs).toEqual(rows[i]!.querySelectorAll())
    }
  })

  it.each(['/solutions', ...roles.map(r => '/solutions/' + r)])('connects each %s moment to its description and product', path => {
    for (const live of [before, after, { ...before, notes: true }, { ...before, signing: true }]) {
      const html = page(path, live).split('id="workday"')[1]!.split('</article>')[0]!
      const steps = [...html.matchAll(/<input type="radio" [^>]*aria-controls="([^"]+)" aria-describedby="([^"]+)"( checked)?>/g)]
      const count = path === '/solutions' ? 3 : ['/solutions/consultants', '/solutions/recruiters'].includes(path) ? 7 : 6
      expect(steps).toHaveLength(count)
      expect(steps.filter(m => m[3])).toEqual([steps[0]])
      const seen = new Set<string>()
      for (const [, panel, description] of steps) {
        const content = html.split(`id="${panel}"`)[1]!.split('</label>')[0]!
        const detail = content.split(`id="${description}"`)[1]!
        expect(detail).toMatch(/<p>[^<]+<\/p>/)
        const [product, href] = Object.entries(products).find(([, path]) => detail.includes(`href="${path}"`))!
        seen.add(href)
        expect(detail).toContain(live[product as keyof typeof live] ? '>Available now<' : '>Upcoming<')
      }
      expect(seen).toEqual(new Set(Object.values(products)))
    }
  })

  it('lists the hub and every role after each product’s features with its own launch status', () => {
    for (const path of Object.values(products)) {
      for (const live of [before, after]) {
        const html = page(path, live)
        const explore = html.split('class="db-story so-explore"')[1]!.split('</section>')[0]!
        expect(html.indexOf('id="features"')).toBeGreaterThan(-1)
        expect(html.indexOf('id="features"')).toBeLessThan(html.indexOf('class="db-story so-explore"'))
        const links = [...explore.matchAll(/href="(\/solutions[^"]*)"/g)].map(m => m[1])
        expect(links).toEqual(['/solutions', ...roles.map(r => '/solutions/' + r)])
        expect(explore.includes('Upcoming')).toBe(!live[sitePage(path)!.product])
      }
    }
  })

  it('keeps the founder’s example month consistent across the estimator and hub', () => {
    const html = page('/solutions/startups')
    const month = html.split('class="sx-month"')[1]!.split('</details>')[0]!
    const counts = [...month.matchAll(/name="(\w+)"\s+min="0"[^>]* value="(\d+)" data-minutes="(\d+)"/g)]
    expect(counts.map(m => m.slice(1))).toEqual([['booking', '10', '10'], ['signing', '4', '15'], ['notes', '10', '15']])
    const founder = page('/solutions').split('1 founder</a>')[1]!.split('</tr>')[0]!
    for (const example of [founder, month]) {
      expect(example).toContain('1 hour 40 minutes')
      expect(example).toContain('5 hours 10 minutes')
    }
    expect(month).toMatch(/With all 3<span[^>]+>Upcoming/)
    expect(html).toContain('The minutes are our assumptions, not measured results.')
    expect(html).toContain('Linking a note to its booking comes later.')
  })
})
