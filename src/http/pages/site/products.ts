import { LOOK_PRESETS } from '../../../core/domain/look-presets.js'
import { featureCount, featureGroups } from '../homepage/features.js'
import { plans, prices } from '../homepage/pricing.js'
import { showcase } from './showcase.js'
import { a, list, p, section, steps, table } from './blocks.js'
import { notesFeatures, signingFeatures } from './feature-lists.js'
import { bookingCapabilities, bookingPage, price } from './pages-booking.js'
import { notesCapabilities, notesPage } from './pages-notes.js'
import { signingCapabilities, signingPage } from './pages-signing.js'
import type { LiveProducts, Product, SitePage } from './types.js'

const status = (live: LiveProducts, product: Product) => (live[product] ? 'Available now' : 'Upcoming')
const total = (groups: typeof signingFeatures) => groups.reduce((sum, group) => sum + group.features.length, 0)

export const productPages: SitePage[] = [
  {
    path: '/products',
    title: 'Booking, Contracts and Meeting Notes',
    description: 'Daybound makes tools for one-person businesses and small teams: online booking today, with contract signing and a private note taker to come.',
    h1: 'Tools for the work around your meetings',
    lede: 'Book the call, send the contract, keep the notes. Booking is available today. Contract signing and the note taker are upcoming.',
    label: 'All products',
    kind: 'product',
    product: 'booking',
    related: ['/pricing', '/calendly-alternative', '/products/booking/ai-assistants'],
    faq: [
      ['Which products can I use today?', 'Booking. Contract signing and the note taker are marked “Upcoming” wherever they’re not available yet.'],
      ['Do I need all 3?', 'No. Each one works by itself.'],
      ['Who is Daybound for?', 'One-person businesses and small teams that meet people outside their company: freelancers, consultants, coaches, studios, recruiters, photographers and early startups. It isn’t built for large companies with purchasing and admin rules.'],
      ['Does everything work with Google and Microsoft?', 'Booking connects to Google Calendar and Outlook. The note taker reads the calendars on your Mac.'],
      ['Is it open source?', 'The booking app is, under the MIT licence.'],
    ],
    closing: ['Start with the booking page', `It’s available today. Try it free for 14 days, then ${price}.`],
    body: (c) => [
      table('Daybound products', ['Product', 'What it does', 'Features', 'Status'], [
        [a('/products/booking', 'Booking'), 'A booking page in your own style. Clients pick a time that is free in your calendar.', a('/products/booking#features', `All ${featureCount}`), status(c.live, 'booking')],
        [a('/products/contract-signing', 'Contract signing'), 'Upload a PDF, place the fields and send it. Everyone gets a sealed copy.', a('/products/contract-signing#features', `All ${total(signingFeatures)}`), status(c.live, 'signing')],
        [a('/products/note-taker', 'Note taker'), 'A Mac app that records and transcribes your calls on your own computer, with no bot in the meeting.', a('/products/note-taker#features', `All ${total(notesFeatures)}`), status(c.live, 'notes')],
      ]),
      section('Who it’s for', p(
        `${c.brand} is for one-person businesses and small teams whose work starts with a call: ${a('/solutions/consultants', 'freelancers and consultants')}, ${a('/solutions/agencies', 'studios and agencies')}, ${a('/solutions/startups', 'early startups')}, ${a('/solutions/coaches', 'coaches')}, ${a('/solutions/recruiters', 'recruiting firms')} and ${a('/solutions/photographers', 'photographers and other creatives')}. If you book a call, send an agreement and write up what was said, these 3 products cover those 3 steps.`,
      )),
      section('One client, from first call to follow-up', steps(
        '<strong>Leo finds your website and books a call.</strong> He sees your free times in his own time zone. You both get an invite.',
        '<strong>He gets your NDA by email.</strong> It goes out by itself after he books, and he signs it on his phone.',
        '<strong>You talk.</strong> The note taker records on your Mac, and no bot joins the call.',
        '<strong>You follow up.</strong> The summary lists what you agreed, and you send the contract from a template.',
      ), ...(c.live.signing && c.live.notes ? [] : [p('Booking works today. The steps that use contract signing and the note taker follow when those products are live.')])),
      '<div class="st-suite">',
      section('Booking', `<div class="st-plate">${showcase('/products/booking')}</div>`, p(
        `Clients book from your link or on your website. Choose one of ${LOOK_PRESETS.length} designs, connect Google Calendar or Outlook, and set your hours, breaks and limits. Teams can share meetings out, and groups can vote on a time.`,
        `Look at ${a('/products/booking/page-design', 'the designs')}, ${a('/products/booking/website-embeds', 'the website widgets')} or ${a('/products/booking/ai-assistants', 'what an AI assistant can do for you')}.`)),
      section('Contract signing', `<div class="st-plate">${showcase('/products/contract-signing')}</div>`, p(
        `Turn a PDF into a contract people can sign on a phone. Templates, signing order and reminders save you the chasing, and the certificate shows who signed and when. ${a('/products/contract-signing', 'See contract signing')}.`)),
      section('Note taker', `<div class="st-plate">${showcase('/products/note-taker')}</div>`, p(
        `Get a transcript and a summary of each call without sending the audio anywhere. It also works for meetings in person, and you can ask questions about past meetings. ${a('/products/note-taker', 'See the note taker')}.`)),
      '</div>',
      section('How they fit together', list(
        `<strong>Booking and contracts:</strong> a meeting type ${c.live.signing ? 'can' : 'will be able to'} send a contract by itself, right after someone books or when the meeting ends.`,
        '<strong>Booking and AI assistants:</strong> Claude, ChatGPT and other assistants can already read your bookings and make changes you allow.',
        '<strong>Booking and notes:</strong> the first version of the note taker works on its own. Linking a note to its booking comes later.',
      )),
      section('What you’ll need another tool for', p(
        `${c.brand} has no invoices, bookkeeping or client management, and it doesn’t take payment when someone books. If you want proposals, invoices and projects in one place, an all-in-one such as HoneyBook, Bonsai or Dubsado is closer to what you’re after.`,
      )),
      section('Price', p(`Booking costs ${price}. You can try it free for 14 days. The full terms are on the ${a('/pricing', 'pricing page')}.`)),
    ].join('\n'),
  },
  bookingPage,
  signingPage,
  notesPage,
  {
    path: '/pricing',
    closing: ['Try everything for 14 days', `Every feature is included from the first day. After the trial you pay ${price}.`],
    title: `Pricing: €${prices.monthly} per Person a Month`,
    description: `Daybound booking costs ${price}. Every feature included, with a 14-day free trial.`,
    h1: 'One price, every feature',
    lede: `${price}. Try it free for 14 days.`,
    label: 'Pricing',
    kind: 'pricing',
    product: 'booking',
    related: ['/products/booking', '/guides/calendly-pricing', '/calendly-alternative', '/products'],
    faq: [
      ['Do I need a card for the trial?', 'Yes. You add a card when you sign up. You pay nothing for 14 days. We email you 3 days before the trial ends, and you can cancel before then.'],
      ['What happens after the trial?', 'Your plan starts, monthly or yearly, whichever you picked. Without a plan, your booking page stops taking new bookings.'],
      ['How do teams pay?', 'Per person. Every person on your team has the same features.'],
      ['How do I cancel?', 'From your billing settings, or with the “Cancel contracts here” link at the bottom of the site.'],
      ['Is VAT included?', 'Yes. The price you see is the price you pay.'],
      ['Is there a free plan?', 'No. If you need only 1 kind of meeting and 1 calendar, Calendly’s free plan may be enough for you.'],
      ['Do guests or clients pay for anything?', 'No. Only people who host meetings need a seat.'],
      ['What about contract signing and the note taker?', 'They are upcoming and have no price on this page yet. This price is for booking.'],
    ],
    body: (c) => [
      plans(c.trialPath),
      section('What it comes to', table('Price by team size', ['People', 'Billed monthly, per year', 'Billed yearly'],
        [1, 2, 5, 10].map((n) => [String(n), `€${prices.monthly * 12 * n}`, `€${prices.yearly * n}`]))),
      section('What’s included',
        p(`All ${featureCount} features, on both ways of paying. There is no higher plan. ${a('/products/booking#features', 'See the full list')}.`),
        table('Features in the price', ['Part', 'What you get'], featureGroups.map((group) => [group.title, group.features.map((feature) => feature.title).join(', ')]))),
      section('How the trial works', steps(
        'You sign up, add a card and pick monthly or yearly.',
        'You use every feature for 14 days and pay nothing.',
        'We email you 3 days before the trial ends.',
        'Cancel before the end and you’re not charged. Otherwise your plan starts.',
      )),
      section('Monthly or yearly?', p(`Yearly costs €${prices.yearly} per person, which is €${prices.monthly * 12 - prices.yearly} less than 12 monthly payments. Monthly makes sense if you only need a booking page for a season.`)),
      section('What other tools charge', p(`We keep 2 guides with prices checked on the companies’ own websites: ${a('/guides/calendly-pricing', 'Calendly pricing')} and ${a('/guides/docusign-pricing', 'DocuSign pricing')}. You can also ${a('/calendly-alternative', 'compare Calendly and its alternatives')}, including the free ones.`)),
    ].join('\n'),
  },
]

export const capabilityPages: SitePage[] = [...bookingCapabilities, ...signingCapabilities, ...notesCapabilities]
