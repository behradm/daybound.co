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
  it('privacy says how calendar data is protected and that it never trains AI (pt19, Google review)', () => {
    const html = privacyPage(full)
    for (const s of ['How we protect your calendar data', 'AES-256-GCM', 'HTTPS (TLS)', 'no artificial intelligence or machine learning features', 'TypeSafe', 'create, train or improve', 'Limited Use', 'Claude or'])
      expect(html).toContain(s)
  })
  it('privacy and DPA name the company that sends our email (pt19)', () => {
    for (const html of [privacyPage(full), dpaPage(full)]) {
      expect(html).toContain('Plus Five Five, Inc. (Resend)')
      expect(html).not.toContain('sending and receiving email')
    }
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

describe('paid-service terms (pt9)', () => {
  const html = termsPage(full)
  it('states the per-person prices, VAT and Stripe invoices', () => {
    for (const s of ['€4 per person a month', '€36 per person a year', '€3 a month', 'include VAT', 'Stripe sends your invoices'])
      expect(html).toContain(s)
  })
  it('states the trial: 14 days, card up front, reminder 3 days before, automatic charge, one per account', () => {
    for (const s of ['14-day free trial', 'ask for a card', '3 days before the trial ends', 'charged automatically', 'one free trial'])
      expect(html).toContain(s)
  })
  it('charges for everyone in managed teams, automatically and pro rata', () => {
    for (const s of ['every person in the teams you manage', 'follows your teams automatically', 'pro rata']) expect(html).toContain(s)
  })
  it('renews automatically; cancel any time, effective at period end, no refund unless the law requires', () => {
    for (const s of ['renews automatically', 'Manage billing', 'end of the period you have paid for', 'unless the law requires'])
      expect(html).toContain(s)
  })
  it('gives renewed yearly consumers one month’s notice (BGB § 309 no. 9)', () => {
    expect(html).toContain('one month&rsquo;s notice')
  })
  it('says what a final failed payment stops, and that data is kept', () => {
    for (const s of ['keeps working while Stripe', 'booking pages and polls', 'API and connected AI assistants (MCP)', 'does\nnot delete your data'])
      expect(html).toContain(s)
  })
  it('announces price changes by email in advance with a right to cancel', () => {
    for (const s of ['at least 30 days before a new', 'cancel before it applies']) expect(html).toContain(s)
  })
  it('includes the consumer withdrawal instructions, the operator address and the model form', () => {
    for (const s of ['Right of withdrawal for consumers', 'within 14 days without giving any reason', 'in proportion to what has been', 'Model withdrawal form', 'Delete as appropriate', 'Example Street 1'])
      expect(html).toContain(s)
  })
  it('limits liability for slight negligence to essential obligations and typical damage', () => {
    for (const s of ['Product Liability Act', 'essential obligation', 'typical for this kind of contract']) expect(html).toContain(s)
    expect(html).not.toContain('free of charge')
  })
  it('lists the ordering steps with Stripe and well-formed lists', () => {
    expect(html).toContain('How you order')
    expect(html.match(/<ol>/g)?.length).toBe(html.match(/<\/ol>/g)?.length)
    expect(html.match(/<ul[ >]/g)?.length).toBe(html.match(/<\/ul>/g)?.length)
  })
})

describe('privacy policy payments (pt9)', () => {
  const html = privacyPage(full)
  it('names Stripe Payments Europe and what Daybound itself stores', () => {
    for (const s of ['Stripe Payments Europe, Ltd.', 'Ireland', 'never see or store your card number', 'customer and subscription ids', 'number of people'])
      expect(html).toContain(s)
  })
  it('gives the legal bases and the invoice retention', () => {
    for (const s of ['taking payment', 'issuing invoices', 'Section 147', '8 years']) expect(html).toContain(s)
  })
  it('keeps Stripe out of the DPA subprocessors: Stripe receives no guest data', () => {
    expect(html).toContain('Stripe receives no data about your guests')
    expect(dpaPage(full)).not.toContain('Stripe')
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
