import { a, featured, list, p, section, table } from './blocks.js'
import type { SitePage } from './types.js'

const signwell: [string, string] = ['SignWell pricing', 'https://www.signwell.com/pricing/']
const pandadoc: [string, string] = ['PandaDoc pricing', 'https://www.pandadoc.com/pricing/']
const pandadocFree: [string, string] = ['PandaDoc free plan guide', 'https://support.pandadoc.com/en/articles/9715030-pandadoc-free-plan-guide']

const ownLimits = list(
  'PDF files only. Word files have to be saved as PDF first.',
  'Our seal shows whether a file was changed, but Adobe Reader calls its issuer “unknown”.',
  'No bulk sending, web forms, payments inside the contract or qualified signatures.',
)

export const signingComparisons: SitePage[] = [
  {
    path: '/compare/docusign-alternatives',
    title: 'DocuSign Alternatives for Small Business',
    description: 'Compare DocuSign alternatives for a small business: monthly price, how many contracts you can send, free plans, and the limits of each tool.',
    h1: 'DocuSign alternatives for small businesses',
    lede: 'DocuSign’s Standard plan costs $25 to $45 per person a month and includes about 100 envelopes a year. These tools start lower, and several don’t limit how much you send.',
    label: 'DocuSign alternatives',
    kind: 'compare',
    product: 'signing',
    withLaunch: true,
    related: ['/products/contract-signing', '/guides/docusign-pricing', '/compare/signwell-alternative', '/compare/pandadoc-alternative', '/products/contract-signing/nda-after-booking'],
    faq: [
      ['Is there a free alternative to DocuSign?', 'Yes, for low volumes. BoldSign’s free plan includes 25 envelopes a month, DocuSeal’s 10 request emails, Zoho Sign’s 5 envelopes, PandaDoc’s 5 documents and SignWell’s 3.'],
      ['Are signatures from other tools valid?', 'In the US and the EU, an electronic signature can’t be refused only because it’s electronic. Some documents have extra rules, so ask a lawyer when it matters.'],
      ['Do my clients need an account to sign?', 'Not with any tool on this page.'],
    ],
    sources: [
      ['DocuSign plans and pricing', 'https://ecom.docusign.com/en-US/plans-and-pricing/esignature'],
      ['DocuSign: plans and pricing explained', 'https://www.docusign.com/blog/docusign-plans-and-pricing'],
      signwell,
      ['BoldSign pricing', 'https://boldsign.com/electronic-signature-pricing/'],
      ['Zoho Sign pricing', 'https://www.zoho.com/sign/pricing.html'],
      ['DocuSeal pricing', 'https://www.docuseal.com/pricing'],
      pandadoc,
      pandadocFree,
    ],
    body: (c) => [
      section('The options side by side', table('DocuSign and its alternatives', ['Tool', 'First paid plan', 'What you can send', 'Free plan'], [
        ['DocuSign Personal', '$10 a month billed yearly, $15 monthly', '5 envelopes a month, 1 person', 'Signing only, plus a trial'],
        ['DocuSign Standard', '$25 billed yearly, $45 monthly', '100 a year per person on yearly billing', 'Signing only, plus a trial'],
        [featured(a('/products/contract-signing', c.brand)), a('/pricing', 'See pricing'), 'PDF contracts, up to 25 people each', a('/pricing', 'See pricing')],
        ['SignWell Light', '$10 billed yearly, $12 monthly', 'Unlimited, 1 sender', '3 documents a month'],
        ['BoldSign Growth', '$5 billed yearly, $15 monthly', '50 a month per person', '25 envelopes a month'],
        ['Zoho Sign Standard', '$10 billed yearly, $12 monthly', '25 a month per person', '5 envelopes a month'],
        ['DocuSeal Pro', '$20 monthly, $200 a year', 'Unlimited', '10 request emails a month'],
        ['PandaDoc Starter', '$19 billed yearly, $35 monthly', 'Unlimited in the app', '5 documents a month'],
      ]), p('Prices are per person a month. SignWell’s is per account with 1 sender.')),
      section('Which one fits you',
        '<h3>Stay with DocuSign</h3>', p('Your clients ask for it by name, you need to check a signer’s ID, or you rely on its links to other business software.'),
        '<h3>Pick SignWell</h3>', p('You want unlimited documents for 1 person at a low price. Finished PDFs carry a seal that Adobe trusts.'),
        '<h3>Pick BoldSign</h3>', p('You want the largest free plan on this page: 25 envelopes a month with reminders. Sign-ups with a personal email address start at 5.'),
        '<h3>Pick Zoho Sign</h3>', p('You already use Zoho’s other apps.'),
        '<h3>Pick DocuSeal</h3>', p('You want open source software that you can run on your own server.'),
        '<h3>Pick PandaDoc</h3>', p(`You send quotes and proposals as well as contracts. Read ${a('/compare/pandadoc-alternative', 'how PandaDoc compares')}.`),
        `<h3>Pick ${c.brand}</h3>`, p(`You book calls and send contracts, and want both in 1 place. A meeting type can ${a('/products/contract-signing/nda-after-booking', 'send your NDA by itself')} after someone books.`)),
      section(`The limits of ${c.brand}`, ownLimits),
      section('What to check before you switch', list(
        'How does it count? DocuSign counts an envelope when you send it, signed or not.',
        'What happens at the limit? Some tools stop, others bill you.',
        'Can you download signed files and their certificates from your old account? Do that before you cancel.',
      )),
    ].join('\n'),
  },
  {
    path: '/compare/pandadoc-alternative',
    title: 'PandaDoc Alternative for Simple Contracts',
    description: 'Compare PandaDoc with a simpler way to get contracts signed. See prices, free plan limits, and what PandaDoc does that a signing tool does not.',
    h1: 'A PandaDoc alternative for simple contracts',
    lede: 'PandaDoc builds quotes and proposals and gets them signed. If your contract is already a finished PDF, you may only need the signing part.',
    label: 'PandaDoc alternative',
    kind: 'compare',
    product: 'signing',
    withLaunch: true,
    related: ['/products/contract-signing', '/compare/docusign-alternatives', '/compare/signwell-alternative', '/guides/docusign-pricing'],
    faq: [
      ['Does PandaDoc have a free plan?', 'Yes. You can send 5 documents a month, each to 2 people, and keep 5 templates.'],
      ['Does PandaDoc limit documents on paid plans?', 'Not for documents you create in its app. Documents made through its API, bulk sending or forms use paid credits.'],
      ['Can I move my templates?', 'You can’t import PandaDoc templates into Daybound. Export the document as a PDF, upload it and place the fields again.'],
    ],
    sources: [pandadoc, pandadocFree, ['PandaDoc: file formats', 'https://support.pandadoc.com/en/articles/11197006-create-a-document-new-experience']],
    body: (c) => [
      section('Side by side', table(`PandaDoc and ${c.brand}`, ['', 'PandaDoc', featured(c.brand)], [
        ['Price', 'Starter $19 a month billed yearly or $35 monthly. Business $49 or $65. Per person', a('/pricing', 'See pricing')],
        ['Free plan', '5 documents a month, 2 people each', a('/pricing', 'See pricing')],
        ['Files', 'PDF, Word, Excel, PowerPoint and images', 'PDF'],
        ['Signing order', 'Yes', 'Yes'],
        ['Automatic reminders', 'From Business', 'Yes'],
        ['Templates', '5 on Starter, unlimited on Business', 'Yes'],
        ['Quotes, price tables and payments', 'Yes', 'No. You can add a payment link you made in Stripe or PayPal'],
        ['Links to sales software (CRM)', 'Yes, depending on the plan', 'No'],
        ['Send a contract after a booking', 'Not on the pages we read', 'Yes, built in'],
      ])),
      section('When PandaDoc is the better choice', list(
        'You write proposals and quotes inside the tool, with products and prices.',
        'You want clients to pay inside the document.',
        'Your sales team works in a CRM and needs the 2 connected.',
        'You sign Word, Excel or PowerPoint files.',
      )),
      section(`When ${c.brand} is enough`, list(
        'Your agreement is a PDF that rarely changes.',
        'You want automatic reminders without a $49 plan.',
        'Contracts follow a call, and people book that call with you online.',
      )),
      section(`The limits of ${c.brand}`, ownLimits),
    ].join('\n'),
  },
  {
    path: '/compare/signwell-alternative',
    title: 'SignWell Alternative With Booking Built In',
    description: 'Compare SignWell and Daybound for sending contracts: price, templates, file types and seals, and which one suits a one-person business better.',
    h1: 'A SignWell alternative with booking built in',
    lede: 'SignWell is a low-cost signing tool with a free plan. Daybound makes sense when the contract belongs to a meeting: clients book, and the contract goes out by itself.',
    label: 'SignWell alternative',
    kind: 'compare',
    product: 'signing',
    withLaunch: true,
    related: ['/products/contract-signing', '/products/contract-signing/nda-after-booking', '/compare/docusign-alternatives', '/compare/pandadoc-alternative'],
    faq: [
      ['Is SignWell free?', 'It has a free plan with 3 documents a month, 1 sender and 1 template.'],
      ['Which one has the stronger seal?', 'SignWell. Its seal is trusted by Adobe, so Adobe Reader recognises it. Daybound’s seal shows changes to the file, but its issuer appears as “unknown”.'],
      ['Do both keep a record of the signing?', 'Yes. Both record each step with its time.'],
    ],
    sources: [signwell, ['SignWell: uploading documents', 'https://help.signwell.com/article/286-preparing-and-uploading-documents']],
    body: (c) => [
      section('Side by side', table(`SignWell and ${c.brand}`, ['', 'SignWell', featured(c.brand)], [
        ['Price', 'Light $10 a month billed yearly or $12 monthly, 1 sender. Business $30 or $36, 3 senders', a('/pricing', 'See pricing')],
        ['Free plan', '3 documents a month', a('/pricing', 'See pricing')],
        ['Templates', '5 on Light, unlimited on Business', 'Yes, and you can share them with your team'],
        ['Files', 'PDF, Word, PowerPoint, Excel, Pages, images', 'PDF'],
        ['Signing order and reminders', 'Yes', 'Yes'],
        ['Access code for signers', 'From Business', 'Yes'],
        ['Seal', 'Trusted by Adobe', 'Made by us. Adobe Reader shows “unknown”'],
        ['Bulk sending', 'On paid plans', 'No'],
        ['Booking page', 'Not on the pages we read', 'Yes'],
      ])),
      section('When SignWell is the better choice', list(
        'You need a seal that Adobe Reader recognises.',
        'You sign Word files, or send the same document to a long list.',
        'You want to start on a free plan.',
        'You only need signing and already have a booking tool you like.',
      )),
      section(`When ${c.brand} is the better choice`, list(
        `Every new client starts with a call, and you want ${a('/products/contract-signing/nda-after-booking', 'the NDA sent after they book')}.`,
        'You want 1 account for your booking page and your contracts.',
        'You want to protect a contract with an access code without a $30 plan.',
      )),
      section(`The limits of ${c.brand}`, ownLimits),
    ].join('\n'),
  },
]
