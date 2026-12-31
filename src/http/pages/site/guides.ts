import { prices } from '../homepage/pricing.js'
import { a, calculator, CHECKED, list, p, section, table, type PlanPrice } from './blocks.js'
import type { SitePage } from './types.js'

const calendlyPlans: PlanPrice[] = [
  { name: 'Standard', monthly: 12, yearly: 10 },
  { name: 'Standard Plus', monthly: 24, yearly: 18 },
  { name: 'Teams', monthly: 20, yearly: 16 },
  { name: 'Teams Plus', monthly: 32, yearly: 24 },
]

const docusignPlans: PlanPrice[] = [
  { name: 'Personal', monthly: 15, yearly: 10, max: 1, sendsMax: 5 },
  { name: 'Standard', monthly: 45, yearly: 25, max: 50, extra: { perYear: 100, perMonth: 10, yearly: 3.6, monthly: 5.4 } },
  { name: 'Business Pro', monthly: 65, yearly: 40, max: 50, extra: { perYear: 100, perMonth: 10, yearly: 5.8, monthly: 7.8 } },
]

export const guidePages: SitePage[] = [
  {
    path: '/guides/calendly-pricing',
    title: 'Calendly Pricing: What Each Plan Costs',
    description: 'What Calendly costs for your team size, on monthly or yearly billing. See what the free plan leaves out and which plan you need for each feature.',
    h1: 'How much does Calendly cost?',
    lede: `Calendly has a free plan for 1 person. Paid plans start at $12 per person a month, or $10 with yearly billing. Prices checked on ${CHECKED}.`,
    label: 'Calendly pricing',
    kind: 'guide',
    product: 'booking',
    related: ['/calendly-alternative', '/pricing', '/compare/cal-com-alternative', '/compare/acuity-alternative'],
    closing: ['Round robin and reminders at 1 price', 'Daybound has 1 plan with every feature in it. Try it free for 14 days.'],
    js: ['price-calculator.js'],
    faq: [
      ['Is Calendly free?', 'Yes, for 1 person with 1 event type and 1 connected calendar. Bookings are unlimited.'],
      ['Does the trial turn into a paid plan?', 'No. New users get 14 days of Teams Plus without a card, then move to the free plan.'],
      ['Are taxes included?', 'No. Calendly says the prices on its website don’t include tax.'],
      ['Do people who book with me need a paid seat?', 'No. Only the people who host meetings need a seat.'],
      ['Can I mix plans in 1 team?', 'No. Everyone in a Calendly organisation is on the same plan.'],
    ],
    sources: [
      ['Calendly pricing', 'https://calendly.com/pricing'],
      ['Calendly: choose the right plan', 'https://calendly.com/help/choose-the-right-calendly-plan-for-your-team'],
      ['Calendly: billing overview', 'https://calendly.com/help/billing-overview'],
      ['Calendly: add or remove users and seats', 'https://calendly.com/help/how-to-add-or-remove-users-and-seats'],
      ['Calendly: taxes', 'https://calendly.com/help/taxes-and-your-calendly-subscription'],
      ['Calendly: single sign-on', 'https://calendly.com/help/how-to-configure-microsoft-entra-id-saml-sso'],
    ],
    body: (c) => [
      section('Work out your price', calculator(calendlyPlans), p('Before tax. Teams gets cheaper per person above 30 people on yearly billing, which the calculator doesn’t include.')),
      section('Every Calendly plan and its price', table('Calendly prices per person', ['Plan', 'Monthly billing', 'Yearly billing', 'Per year'], [
        ['Free', '$0', '$0', '$0'],
        ...calendlyPlans.map((plan) => [plan.name, `$${plan.monthly} a month`, `$${plan.yearly} a month`, `$${plan.yearly * 12}`]),
        ['Enterprise', 'Not listed', 'From 50 people', 'From $15,000 in total'],
      ])),
      section('Which plan do you need?', table('What each plan adds', ['You want to', 'Plan you need'], [
        ['Offer 1 kind of meeting', 'Free'],
        ['Offer several kinds of meetings', 'Standard'],
        ['Check more than 1 calendar for conflicts', 'Standard, up to 6'],
        ['Send automatic reminders', 'Standard'],
        ['Take payment when someone books', 'Standard, with Stripe or PayPal'],
        ['Remove Calendly’s branding', 'Standard'],
        ['Change the colours of the website embed', 'Standard'],
        ['Have 2 hosts in the same meeting', 'Standard'],
        ['Share meetings out between hosts (round robin)', 'Teams'],
        ['Send leads to the right person with a form', 'Teams'],
        ['Use the AI note taker without a limit', 'Standard Plus or Teams Plus'],
      ])),
      section('Costs that are easy to miss', list(
        '<strong>Empty seats are billed.</strong> Removing a person doesn’t remove their seat. You lower the number of seats yourself, and it takes effect at the end of the billing period.',
        '<strong>Admins need a seat.</strong> Owners and admins count as paid users.',
        '<strong>Single sign-on is extra on Teams.</strong> It costs $3 per person a month, billed yearly.',
        '<strong>The note taker is a step up.</strong> The Plus plans cost $8 more per person a month on yearly billing, or $12 more on monthly billing.',
      )),
      section('Can you stay on the free plan?', p(
        'If you offer 1 kind of meeting and use 1 calendar, yes. Bookings have no limit, meeting polls are included and you can embed your page on your website. You’ll need a paid plan for a second meeting type or automatic reminders.',
      )),
      section(`How ${c.brand} compares`, p(
        `${c.brand} costs €${prices.monthly} per person a month, or €${prices.yearly} a year, VAT included. Every feature is in that price, including round robin, reminders and your own design. There’s no free plan and no payment at booking, so Calendly is the better choice if you need either.`,
        `See the ${a('/calendly-alternative', 'full comparison of Calendly alternatives')} or ${a('/pricing', 'our pricing')}.`,
      )),
    ].join('\n'),
  },
  {
    path: '/guides/docusign-pricing',
    title: 'DocuSign Pricing: Plans, Limits, Extras',
    description: 'What DocuSign costs for your team and number of contracts. Compare Personal, Standard and Business Pro, envelope limits and the price of going over.',
    h1: 'How much does DocuSign cost?',
    lede: `DocuSign’s Personal plan costs $10 a month paid yearly, or $15 month to month, for 1 person and 5 envelopes a month. Standard starts at $25 per person. Prices checked on ${CHECKED}.`,
    label: 'DocuSign pricing',
    kind: 'guide',
    product: 'signing',
    related: ['/products/contract-signing', '/compare/docusign-alternatives', '/compare/pandadoc-alternative', '/products'],
    closing: ['Contracts for small businesses', 'We’re building contract signing for people who send a few agreements a month.'],
    js: ['price-calculator.js'],
    faq: [
      ['What is a DocuSign envelope?', 'One sending. It can hold several documents and go to several signers, and it still counts once.'],
      ['Does an envelope count if nobody signs?', 'Yes. DocuSign counts it when you send it, whether or not it’s signed.'],
      ['Can I use DocuSign for free?', 'You can sign and store documents with a free account. For sending, DocuSign offers a free trial.'],
      ['Do signers need an account?', 'No. People who receive a document can sign it without one.'],
      ['Can I get a refund?', 'On a yearly plan, within 30 days of buying, once per customer. After that you owe the rest of the term.'],
    ],
    sources: [
      ['DocuSign plans and pricing', 'https://ecom.docusign.com/en-US/plans-and-pricing/esignature'],
      ['DocuSign: plans and pricing explained', 'https://www.docusign.com/blog/docusign-plans-and-pricing'],
      ['DocuSign: overage charges', 'https://support.docusign.com/s/articles/FAQ-Docusign-overage-charges?language=en_US'],
      ['DocuSign free account', 'https://www.docusign.com/free-account'],
    ],
    body: (c) => [
      section('Work out your price', calculator(docusignPlans, 'Envelopes you send a month'), p('Before tax. Yearly means paid up front. Extra envelopes are counted at DocuSign’s pay-as-you-go rate. The calculator adds up the allowance of everyone on your team, which DocuSign doesn’t spell out.')),
      section('Every DocuSign plan and its price', table('DocuSign prices per person a month', ['Plan', 'Paid yearly up front', 'Yearly contract, paid monthly', 'Month to month', 'People'], [
        ['Personal', '$10', '$11', '$15', '1'],
        ['Standard', '$25', '$30', '$45', 'Up to 50'],
        ['Business Pro', '$40', '$45', '$65', 'Up to 50'],
        ['Enhanced', 'Ask sales', 'Ask sales', 'Ask sales', 'More than 50'],
      ]), p('The large prices on DocuSign’s own page are the ones in the third column. They commit you to a whole year.')),
      section('How many envelopes do you get?', table('Envelope limits', ['Plan', 'Yearly plan', 'Month to month', 'Each extra envelope'], [
        ['Personal', '5 a month', '5 a month', 'Not possible. You have to upgrade'],
        ['Standard', '100 per person a year', '10 per person a month', '$3.60 yearly, $5.40 monthly'],
        ['Business Pro', '100 per person a year', '10 per person a month', '$5.80 yearly, $7.80 monthly'],
      ]), p('Buying extra envelopes ahead of time is cheaper: $3 on yearly Standard and $4.80 on yearly Business Pro. On these 2 plans DocuSign keeps sending when you go over, and bills you.')),
      section('What the Personal plan leaves out', list(
        'A second user, shared templates and team reports',
        'Your own branding',
        'Scheduled sending and signing in person',
        'Payment collection, bulk sending and web forms. These need Business Pro',
      ), p('Templates, reminders and the signing certificate are in every plan.')),
      section('3 examples', table('What small teams pay', ['Your situation', 'Plan', 'Per year'], [
        ['1 person, 4 contracts a month', 'Personal, paid yearly', '$120'],
        ['1 person, 8 contracts a month', 'Standard, paid yearly', '$300'],
        ['3 people, 20 contracts a month together', 'Standard, paid yearly', '$900'],
      ])),
      section('How to pay less', list(
        'Put related documents in 1 envelope. It counts once, however many documents and signers it has.',
        'Check the document before you send it. An envelope counts even when nobody signs.',
        'Pay yearly if you’ll need it for most of the year. Standard costs $300 a year up front and $540 month to month, so yearly is cheaper from the 7th month.',
        'If you send a few simple contracts, look at smaller tools. Several have free plans.',
      )),
      section(c.live.signing ? `Signing with ${c.brand}` : `${c.brand} is building contract signing`, p(
        `${a('/products/contract-signing', `${c.brand}’s contract signing`)} is made for small businesses that send PDFs: signing order, reminders, templates and a sealed copy.${c.live.signing ? '' : ' It’s upcoming, so you can’t use it today.'}`,
      )),
    ].join('\n'),
  },
]
