import { describe, expect, it } from 'vitest'
import { dpaPage, imprintPage, legalDetailsFromEnv, privacyPage, termsPage } from '../../src/http/pages/legal.js'
import { shellFoot } from '../../src/http/pages/booking.js'

const base = { brandName: 'Daybound', supportEmail: 'support@daybound.test', baseUrl: 'https://daybound.test' }
const full = {
  ...base,
  operator: 'Example GmbH',
  address: ['Example Street 1', '10115 Berlin', 'Germany'],
  representative: 'Jane Doe (Managing Director)',
  register: 'District Court of Berlin, HRB 1 B',
  vatId: 'DE000000000',
  phone: '+49 30 000000',
  supervisoryAuthority: 'the Berlin data protection authority',
  governingLaw: 'German law applies.',
}

describe('legalDetailsFromEnv', () => {
  it('splits the address on \\n and drops blank values', () => {
    expect(
      legalDetailsFromEnv({ LEGAL_ADDRESS: 'A 1\\n 10115 Berlin \\n\\nGermany', LEGAL_VAT_ID: '  ', LEGAL_PHONE: '+49 1' }),
    ).toEqual({ address: ['A 1', '10115 Berlin', 'Germany'], phone: '+49 1' })
  })
  it('is empty when nothing is set, so a self-hoster shows no one else’s details', () => {
    expect(legalDetailsFromEnv({})).toEqual({})
  })
})

describe('legal pages', () => {
  it('imprint names the operator, address, register and VAT id', () => {
    const html = imprintPage(full)
    for (const s of ['Example GmbH', 'Example Street 1', '10115 Berlin', 'Jane Doe', 'HRB 1 B', 'DE000000000', '+49 30 000000', 'support@daybound.test'])
      expect(html).toContain(s)
  })
  it('imprint without details shows only the brand and support email', () => {
    const html = imprintPage(base)
    expect(html).toContain('Daybound')
    expect(html).not.toContain('VAT ID')
    expect(html).not.toContain('Register:')
  })
  it('privacy names the controller, legal bases, transfers and complaint authority', () => {
    const html = privacyPage(full)
    for (const s of ['Example GmbH', 'Example Street 1', 'Article 6(1)(b)', 'Article 6(1)(f)', 'Data Privacy Framework', 'Cloudflare', 'passkey', 'the Berlin data protection authority'])
      expect(html).toContain(s)
  })
  it('privacy omits the operator authority sentence when unset', () => {
    expect(privacyPage(base)).not.toContain('the one responsible for us')
  })
  it('terms show the governing law only when set', () => {
    expect(termsPage(full)).toContain('German law applies.')
    expect(termsPage(base)).not.toContain('Governing law')
  })
  it('escapes operator text', () => {
    expect(imprintPage({ ...base, operator: '<b>x</b>' })).toContain('&lt;b&gt;x&lt;/b&gt;')
  })
  it('data processing agreement names both parties, subprocessors and breach notice', () => {
    const html = dpaPage(full)
    for (const s of ['Article 28', 'Example GmbH', 'Example Street 1', 'Cloudflare, Inc.', 'Google LLC', '30 days', '48 hours', 'Contractual Clauses'])
      expect(html).toContain(s)
  })
  it('terms bind hosts to the DPA, keep consumer law and drop the void blanket disclaimer', () => {
    const html = termsPage(full)
    expect(html).toContain('href="/dpa"')
    expect(html).toContain('mandatory laws of the country where you live')
    expect(html).toContain('gross negligence')
    expect(html).not.toContain('without warranty')
  })
  it('privacy shows the right to object, guest controller note and page-view retention', () => {
    const html = privacyPage(full)
    for (const s of ['Your right to object', 'responsible for your', '3 months', 'Article 22']) expect(html).toContain(s)
  })
})

describe('booking page footer', () => {
  it('links privacy and imprint even with branding off', () => {
    const html = shellFoot(false)
    expect(html).toContain('href="/privacy"')
    expect(html).toContain('href="/imprint"')
  })
})

describe('coming-soon page (pt9)', () => {
  it('shows the decided prices and the support address', async () => {
    const { comingSoonPage } = await import('../../src/http/pages/coming-soon.js')
    const html = comingSoonPage({ brandName: 'Daybound', supportEmail: 'support@daybound.test' })
    for (const s of ['€4 per person', '€3', 'VAT included', '14-day free trial', 'support@daybound.test']) expect(html).toContain(s)
  })
})
