import { prices } from '../homepage/pricing.js'
import { a, list, p, section, steps, table } from './blocks.js'
import { price } from './pages-booking.js'
import type { Product, SiteContext, SitePage } from './types.js'

/**
 * Who Daybound is for. The 6 groups and their order were agreed on 01.01.2027
 * (pt27); every page that names a kind of customer uses this list. Each page
 * says what is missing for that group too.
 */
export const SOLUTION_GROUPS = [
  { title: 'Working for yourself', paths: ['/solutions/consultants', '/solutions/coaches', '/solutions/photographers'] },
  { title: 'Working as a team', paths: ['/solutions/startups', '/solutions/agencies', '/solutions/recruiters'] },
] as const

const PRODUCT_LINKS: Record<Product, string> = {
  booking: a('/products/booking', 'Booking'),
  signing: a('/products/contract-signing', 'Contract signing'),
  notes: a('/products/note-taker', 'Note taker'),
}

const status = (live: boolean) => (live ? 'Available now' : 'Upcoming')
const allLive = (c: SiteContext) => c.live.signing && c.live.notes
const onlyBooking = (c: SiteContext) => !c.live.signing && !c.live.notes

/** A working day or a job, moment by moment, with the product behind each one. */
function moments(c: SiteContext, caption: string, rows: Array<[moment: string, what: string, product: Product]>): string {
  return table(caption, ['Moment', 'What happens', 'Product', 'Status'],
    rows.map(([moment, what, product]) => [moment, what, PRODUCT_LINKS[product], status(c.live[product])]))
}

/** Words about an upcoming product that stay true before and after its launch. */
function once(c: SiteContext, product: 'signing' | 'notes', text: string): string {
  if (c.live[product]) return text
  return `Once ${product === 'signing' ? 'contract signing' : 'the note taker'} is live, ${text.charAt(0).toLowerCase()}${text.slice(1)}`
}

/** The same for a gain that needs all 3 products. */
function onceAll(c: SiteContext, text: string): string {
  return allLive(c) ? text : `Once all 3 products are live, ${text.charAt(0).toLowerCase()}${text.slice(1)}`
}

/** Goes under a table that mentions all 3 products without a status for each. */
function planned(c: SiteContext): string {
  if (allLive(c)) return ''
  const both = onlyBooking(c)
  const waiting = both ? 'Contract signing and the note taker are' : c.live.signing ? 'The note taker is' : 'Contract signing is'
  return p(`${waiting} upcoming, so what this table says about ${both ? 'them' : 'it'} is what we’re building. Booking works today.`)
}

/** Our assumption for each task, in minutes. Every page says that it is one. */
const MINUTES: Record<Product, number> = { booking: 10, signing: 15, notes: 15 }

/** What each worked example counts in a month. `people` share the work. */
const VOLUMES = {
  consultants: { people: 1, bookings: 8, contracts: 3, writeUps: 8 },
  agencies: { people: 5, bookings: 24, contracts: 5, writeUps: 24 },
  startups: { people: 1, bookings: 10, contracts: 4, writeUps: 10 },
  coaches: { people: 1, bookings: 24, contracts: 3, writeUps: 20 },
  recruiters: { people: 3, bookings: 60, contracts: 4, writeUps: 60 },
  photographers: { people: 1, bookings: 9, contracts: 5, writeUps: 6 },
}
type Volume = (typeof VOLUMES)[keyof typeof VOLUMES]

function duration(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return [hours ? `${hours} ${hours === 1 ? 'hour' : 'hours'}` : '', rest ? `${rest} minutes` : ''].filter(Boolean).join(' ')
}

const bookingMinutes = (v: Volume) => v.bookings * MINUTES.booking
const allMinutes = (v: Volume) => bookingMinutes(v) + v.contracts * MINUTES.signing + v.writeUps * MINUTES.notes

function timeTable(caption: string, rows: Array<[task: string, count: number, unit: string, product: Product]>): string {
  return table(caption, ['Task', 'How often', 'Minutes saved each time', 'Saved a month'], [
    ...rows.map(([task, count, unit, product]) => [task, `${count} ${unit}`, String(MINUTES[product]), duration(count * MINUTES[product])]),
    ['Together', '', '', duration(rows.reduce((sum, [, count, , product]) => sum + count * MINUTES[product], 0))],
  ])
}

/** 1 separate tool for each job, per person a month in US dollars, paid monthly. */
const TOOLS = [
  { job: 'Booking', plan: 'Calendly Standard', dollars: 12 },
  { job: 'Contracts', plan: 'DocuSign Personal, 5 envelopes a month', dollars: 15 },
  { job: 'Meeting notes', plan: 'Granola, paid plan', dollars: 14 },
]
const toolPrices: Array<[string, string]> = [
  ['Calendly pricing', 'https://calendly.com/pricing'],
  ['DocuSign pricing', 'https://ecom.docusign.com/en-US/plans-and-pricing/esignature'],
  ['Granola pricing', 'https://www.granola.ai/pricing'],
]
const toolTotal = (tools = TOOLS) => tools.reduce((sum, tool) => sum + tool.dollars, 0)

/** A team's total when 1 person sends every contract: 1 contract tool, the others for everyone. */
const oneSenderTotal = (people: number) =>
  TOOLS.reduce((sum, tool) => sum + tool.dollars * (tool.job === 'Contracts' ? 1 : people), 0)

function costElsewhere(people = 1): string {
  if (people === 1) {
    return table('3 separate tools for 1 person', ['Job', 'Tool and plan', 'Price, paid monthly'], [
      ...TOOLS.map(({ job, plan, dollars }) => [job, plan, `$${dollars} a month`]),
      ['Together', '3 subscriptions', `$${toolTotal()} a month`],
    ])
  }
  return table(`3 separate tools for ${people} people`, ['Job', 'Tool and plan', '1 person, paid monthly', `${people} people, paid monthly`], [
    ...TOOLS.map(({ job, plan, dollars }) => [job, plan, `$${dollars} a month`, `$${dollars * people} a month`]),
    ['Together', '3 subscriptions per person', `$${toolTotal()} a month`, `$${toolTotal() * people} a month`],
  ])
}

/** What booking costs. The price with the other 2 products isn't published yet. */
function ownPrice(c: SiteContext, people = 1): string {
  const cost = people === 1 ? price : `€${prices.monthly * people} a month for ${people} people, or €${prices.yearly * people} a year, VAT included`
  return `Daybound booking costs ${cost}.${allLive(c) ? ` See the ${a('/pricing', 'pricing page')} for what’s included.` : ' We’ll publish the price with contract signing and the note taker when they’re available.'}`
}

export const solutionPages: SitePage[] = [
  {
    path: '/solutions',
    title: 'Booking Software for Freelancers, Studios and Startups',
    description: 'See how freelancers, consultants, coaches, studios, recruiters and early startups can set up Daybound, and when another tool suits you better.',
    h1: 'Made for small teams that meet a lot of people',
    lede: 'Daybound suits people whose work starts with a call: a new client, a candidate, an investor or someone who wants a demo. Pick the kind of work closest to yours.',
    label: 'All solutions',
    kind: 'solution',
    product: 'booking',
    related: ['/products', '/products/booking', '/calendly-alternative', '/pricing'],
    faq: [
      ['My work isn’t on the list. Can I still use it?', 'Yes, if you meet people by appointment and don’t need to take payment when they book. These pages are examples, not limits.'],
      ['Is it for 1 person or for a team?', 'Both. You pay per person, and every booking feature is included either way.'],
      ['Can I use it for medical appointments in the US?', 'We don’t offer a HIPAA agreement, so don’t use it where you need one.'],
    ],
    closing: ['Try it with your own calendar', `The first 14 days are free, then ${price}.`],
    body: (c) => [
      section('Find your kind of work', table('Who Daybound is for', ['Your work', 'What people book', 'What helps most'], [
        [a('/solutions/consultants', 'Freelancers and consultants'), 'Intro calls, project reviews', 'Questions before the call, and your own design'],
        [a('/solutions/agencies', 'Studios and agencies'), 'New client calls, project meetings', 'Times when everyone you need is free'],
        [a('/solutions/startups', 'Early startups'), 'Demos, interviews, investor calls', '1 demo link that the whole team shares'],
        [a('/solutions/coaches', 'Business and career coaches'), 'Free first calls, sessions', 'Separate links for new and current clients'],
        [a('/solutions/recruiters', 'Recruiting firms'), 'First interviews, client briefings', 'Interviews shared out by round robin'],
        [a('/solutions/photographers', 'Photographers and creatives'), 'Planning calls, studio visits', 'Your own photo or video behind the page'],
      ])),
      section('3 products for the work around a call', p(
        `Someone outside your company needs a time with you. Around that call there’s often something to sign, and something to write down. You can use a separate tool for each, or do it all by email. ${c.brand} ${allLive(c) ? 'covers' : 'is being made to cover'} the 3 steps in 1 place.`,
      ), moments(c, 'Before, during and after a call', [
        ['Before the call', 'People pick a time that’s free in your calendar and answer your questions. You both get an invite.', 'booking'],
        ['During the call', 'Your Mac records and transcribes it, and no bot joins. You read the summary afterwards.', 'notes'],
        ['Before or after', 'Your own PDF goes out for signing. It can follow a booking by itself, with the guest’s name and email filled in.', 'signing'],
      ]), p('Each product works by itself, so you can start with booking. The first version of the note taker doesn’t link its notes to your bookings.')),
      section('What that could save you', p('Each page works through an example month for that kind of work. These are the totals.'),
        table('Example months, side by side', ['Example', 'In a month', 'Saved with booking alone', 'Saved with all 3'], ([
          ['/solutions/consultants', '1 consultant', VOLUMES.consultants],
          ['/solutions/coaches', '1 coach', VOLUMES.coaches],
          ['/solutions/photographers', '1 photographer', VOLUMES.photographers],
          ['/solutions/startups', '1 founder', VOLUMES.startups],
          ['/solutions/agencies', 'A studio of 5', VOLUMES.agencies],
          ['/solutions/recruiters', 'A firm of 3 recruiters', VOLUMES.recruiters],
        ] as Array<[string, string, Volume]>).map(([path, name, v]) => [
          a(path, name), `${v.bookings} bookings, ${v.contracts} contracts, ${v.writeUps} write-ups`, duration(bookingMinutes(v)), duration(allMinutes(v)),
        ])),
        p(`We assumed ${MINUTES.booking} minutes saved per booking, ${MINUTES.signing} per contract and ${MINUTES.notes} per write-up. These are not measured results. The totals for a studio or firm are for the whole team together.${onlyBooking(c) ? ' Only the “booking alone” column is possible today.' : ''}`)),
      section('When another tool suits you better', list(
        '<strong>You take payment when people book.</strong> Salons, fitness classes and paid lessons often do. Look at a tool with payments, such as Acuity Scheduling.',
        '<strong>You treat patients in the US.</strong> Choose a tool that signs a HIPAA agreement with you.',
        '<strong>You have a large sales team.</strong> If every call has to land in HubSpot or Salesforce and go to the right rep, pick a tool with those links.',
      )),
    ].join('\n'),
  },
  {
    path: '/solutions/consultants',
    title: 'Scheduling Software for Freelancers and Consultants',
    description: 'Let clients book intro calls and project reviews at times that suit you. Ask your questions first, protect your working days and keep your own design.',
    h1: 'Scheduling for freelancers and consultants',
    lede: 'Send 1 link instead of 5 emails. New clients answer your questions, pick a time you’re free and get an invite, while your working days stay yours.',
    label: 'Freelancers and consultants',
    kind: 'solution',
    product: 'booking',
    related: ['/products/booking/page-design', '/products/booking/ai-assistants', '/products/contract-signing', '/products/note-taker', '/calendly-alternative'],
    faq: [
      ['Can I stop people from booking at short notice?', 'Yes. Set how much notice you need, up to 30 days, and how far ahead people can book.'],
      ['Can I charge for a consultation?', 'Not at the moment of booking. You can send an invoice as you do now, or choose a tool that takes payment when someone books.'],
      ['I work for clients in several countries. Is that a problem?', 'No. Each client sees your free times in their own time zone.'],
      ['Can I keep project days free of calls?', 'Yes. Offer calls only on the days and hours you choose, and set the most you’ll take in a day.'],
      ['Can I use it without a website?', 'Yes. You get your own booking page with a link. Put it in your email signature or on your LinkedIn profile.'],
    ],
    sources: toolPrices,
    closing: ['Set up your intro call', `Connect your calendar and share the link. It’s free for 14 days, then ${price}.`],
    body: (c) => [
      section('Nobody pays you for the hours around the project', p(
        'You bill for the work. Finding a time for a call, digging out last year’s NDA and typing up what the client said all happen for free.',
        'They also come at the wrong moment. A prospect writes on Tuesday while you’re deep in someone else’s deadline. You answer on Friday, and by then they may have spoken to another consultant.')),
      section('1 new client, from first email to project review', moments(c, 'An example week and what follows', [
        ['Monday: a prospect writes', 'You reply with your link. They answer 3 questions, including their budget, and pick Thursday at 11:00.', 'booking'],
        ['Monday, a few minutes after they book', 'Your NDA arrives in their inbox, so you can both talk openly once it’s signed.', 'signing'],
        ['Wednesday', 'They get a reminder. You read their answers and prepare, or suggest a colleague if it isn’t a fit.', 'booking'],
        ['Thursday, on the call', 'You type a few words of your own while your Mac records both sides.', 'notes'],
        ['Thursday afternoon', 'The summary combines your notes with the transcript. You correct it, then copy the client’s goals into your proposal.', 'notes'],
        ['The week after: a yes', 'Your project agreement goes out from a template. The client signs first, and you sign last.', 'signing'],
        ['Halfway through the project', 'The client books a review from a second link, which only offers Tuesdays and Thursdays.', 'booking'],
      ]), p('We made up this client to show the steps.')),
      section('Know what the call is about', p(
        'Add your own questions to each meeting. Good ones for a first call are “What do you want to change?”, “When does it need to be done?” and “What budget do you have in mind?”. The answers come with the booking.')),
      section('Protect the days you do the work', list(
        '<strong>Pick your call hours.</strong> Keep mornings or whole days free for client work.',
        '<strong>Set a daily limit.</strong> After the number you choose, the day is closed.',
        '<strong>Add breaks.</strong> Leave time to think before the next call.',
        '<strong>Check every calendar.</strong> Connect your own account and, if the client allows it, the one they gave you. Both count as busy.',
      )),
      c.banner('Your next client can pick a time today', 'Connect Google Calendar or Outlook, choose a design and send your link.'),
      section('When the project changes', p('The same 3 steps come back during a project, most of all when a client asks for more than you agreed.'),
        table('Client meetings after the first call', ['Meeting', 'Booking', 'Contract signing', 'Note taker'], [
          ['Project review', '45 minutes, for current clients', 'Nothing to sign', 'What’s approved and what isn’t'],
          ['Call about extra work', '30 minutes, with a question about what’s new', 'A short change agreement, signed before you start', 'What the client asked to add'],
          ['Workshop', '60 minutes to plan it, with a week’s notice', 'Your workshop terms', 'Ideas from the room, recorded with the Mac on the table'],
        ]), planned(c), p('Have a lawyer look at your NDA and agreements. Ask the client before you record, above all when you’re under an NDA yourself.')),
      section('What changes when it’s 1 product', list(
        `<strong>Clients type their details once.</strong> ${once(c, 'signing', 'The name and email from the booking fill in the NDA.')}`,
        `<strong>You can look up what was said.</strong> ${once(c, 'notes', 'You can search your transcripts when a client remembers the scope differently.')}`,
        `<strong>Confidential calls stay with you.</strong> ${once(c, 'notes', 'The audio is transcribed on your Mac and never uploaded.')}`,
        `<strong>There’s less to run.</strong> ${onceAll(c, 'You have 1 company to ask for help.')}`,
      )),
      section('The unpaid time you could get back', p(
        'Take a month with 4 intro calls, 4 project reviews and 3 documents to sign: 2 NDAs and 1 project agreement.'),
      timeTable('Example month for 1 consultant', [
        ['Emails to agree a time', VOLUMES.consultants.bookings, 'calls', 'booking'],
        ['Getting a document ready, sent and signed', VOLUMES.consultants.contracts, 'documents', 'signing'],
        ['Typing up what was said', VOLUMES.consultants.writeUps, 'calls', 'notes'],
      ]), p(`We assumed the minutes; they aren’t measured.${onlyBooking(c) ? ` Booking alone accounts for ${duration(bookingMinutes(VOLUMES.consultants))}, and that’s the part you can have now.` : ''} To see what the time is worth, multiply it by your hourly rate.`)),
      section('What 3 separate subscriptions cost a freelancer', costElsewhere(), p(
        ownPrice(c),
        'Check the free plans first. If you offer 1 kind of call and use 1 calendar, Calendly’s free plan may be enough. Its paid plans can also take payment when someone books, which Daybound can’t.')),
      section('What you’ll need another tool for', p(
        'Invoices, proposals, time tracking and bookkeeping. If you want those in the same place as your bookings, look at an all-in-one such as HoneyBook or Bonsai.')),
    ].join('\n'),
  },
  {
    path: '/solutions/agencies',
    title: 'Booking Software for Design Studios and Agencies',
    description: 'Let clients book the right people at your studio or agency. Offer times when everyone is free, share new calls across the team and use your own design.',
    h1: 'Booking for studios and agencies',
    lede: 'Clients pick a time when the people they need are all free. New enquiries are shared across the team, on a page that looks like your studio.',
    label: 'Studios and agencies',
    kind: 'solution',
    product: 'booking',
    related: ['/products/booking/page-design', '/products/booking/website-embeds', '/products/contract-signing', '/products/note-taker', '/compare/cal-com-alternative'],
    faq: [
      ['Can the team have its own page?', 'Yes. Your team gets a booking page with its own look, separate from each member’s page.'],
      ['Can someone join a call only if they’re free?', 'Yes. Mark them as optional. Only required hosts decide which times are offered.'],
      ['What if the project lead is ill?', 'Add or remove a co-host after the meeting is booked. The client keeps the same meeting.'],
      ['Do clients need an account to vote on a time?', 'No. They open the poll link, mark the times that work and they’re done.'],
      ['Do freelancers on a project need a seat?', 'Only if they host meetings and their calendar has to be checked. Otherwise, agree the time with a poll.'],
    ],
    sources: toolPrices,
    closing: ['Set up your studio’s page', `Invite your team and share 1 link. It’s free for 14 days, then ${price}.`],
    body: (c) => [
      section('The client can do Tuesday. Your designer can’t', p(
        'The project lead is away on Wednesday, and the partner who took the enquiry is pitching on Thursday. Finding an hour for 4 people can take a dozen messages before any design work starts.',
        'Then the brief gets passed along. 1 partner heard what the client wants, and everyone else works from that partner’s memory of it.')),
      section('From enquiry to kick-off', moments(c, 'How a new project could start', [
        ['An enquiry on your website', 'The visitor books a new client call. Round robin gives it to the partner whose turn it is, and the booking shows up in your Slack channel.', 'booking'],
        ['The new client call', 'The partner asks about goals, deadline and budget, and doesn’t have to type it all.', 'notes'],
        ['Handing over the brief', 'The partner checks the summary and copies it into your project folder. The designer reads what the client said.', 'notes'],
        ['The client agrees', 'A partner sends the agreement from the studio’s shared template. The client signs first, and the partner signs last.', 'signing'],
        ['Planning the kick-off', 'The client only sees times when the designer and the project lead are both free.', 'booking'],
        ['The lead falls ill', 'You swap the co-host. The client keeps the same meeting.', 'booking'],
      ]), p('This is our own example, not a customer’s project.')),
      section('A page that looks like your work', p(
        `Clients judge a studio by what they see. Put your own photo or video behind the page, add your logo, and set your font and colours. Look through ${a('/products/booking/page-design', 'the designs')} to find a starting point.`,
        `You can also ${a('/products/booking/website-embeds', 'put booking on your website')}, so clients never leave it.`)),
      section('The meetings that keep a project moving', table('Example meetings for a studio', ['Meeting', 'How it’s booked', 'What gets signed', 'What’s written down'], [
        ['Kick-off', 'When every required host is free', 'The client agreement, before the meeting', 'Who does what, and by when'],
        ['Design review', 'The designer’s calendar decides, and the lead is optional', 'Approval of the design, if you want it in writing', 'Each comment, in the client’s words'],
        ['Workshop', 'A poll for your team and the client’s', 'An NDA, if outsiders join', 'Ideas that never reached the whiteboard'],
        ['End of the project', '30 minutes with the project lead', 'A support agreement for what comes next', 'What to do differently next time'],
      ]), planned(c), p('Ask your lawyer what belongs in a client agreement. Ask everyone in the meeting before you record it.')),
      section('Share the calls fairly', p(
        'Not everyone has the same room for new clients. Give a partner who is deep in a project a smaller share, and raise it again later. New, moved and cancelled bookings can go to your Slack channel, so nobody has to ask.')),
      c.banner('1 link for the whole studio', 'Teammates join by email invitation, and each person connects their own calendar.'),
      section('Why a studio would want all 3 together', list(
        `<strong>Everyone sends the same agreement.</strong> ${once(c, 'signing', 'Teammates can send a shared template, and only its owner can change the text.')}`,
        `<strong>The brief survives the handover.</strong> ${once(c, 'notes', 'The person on the call can copy the summary for the people who weren’t there.')}`,
        `<strong>You see what’s holding up a kick-off.</strong> ${once(c, 'signing', 'You can check who still has to sign, and reminders go out by themselves.')}`,
        `<strong>New colleagues have less to learn.</strong> ${onceAll(c, 'They only get used to 1 tool.')}`,
      ), p('The first version of the note taker has no shared notes. They stay on the Mac of the person who made them.')),
      section('A month in a studio of 5', p(
        'Say the studio has 8 new client calls, 16 project meetings and 5 agreements in a month. For each meeting, we count 1 person who arranges it and 1 who writes it up.'),
      timeTable('Example month for the whole studio', [
        ['Finding a time for a client and your team', VOLUMES.agencies.bookings, 'meetings', 'booking'],
        ['Sending an agreement and following up', VOLUMES.agencies.contracts, 'agreements', 'signing'],
        ['Writing the meeting notes', VOLUMES.agencies.writeUps, 'meetings', 'notes'],
      ]), p(`That is ${duration(allMinutes(VOLUMES.agencies) / VOLUMES.agencies.people)} for each of the 5 people. The minutes per task are our assumptions, so try it with your own.${onlyBooking(c) ? ` With booking, which is available now, the studio would save ${duration(bookingMinutes(VOLUMES.agencies))} of the total.` : ''}`)),
      section('What a team of 5 pays for separate tools', costElsewhere(5), p(
        `We multiplied each price by 5. If only 1 partner sends contracts, you need 1 DocuSign plan instead of 5, and the total is $${oneSenderTotal(5)}. Calendly has round robin in its Teams plan, which costs $20 per person a month instead of $12.`,
        `${ownPrice(c, 5)} Round robin, shared meetings and the team page are part of booking.`)),
      section('What you’ll need another tool for', p('Planning projects, tracking hours and sending invoices. Daybound also has no client area for files and feedback.')),
    ].join('\n'),
  },
  {
    path: '/solutions/startups',
    title: 'Scheduling for Startups: Demos, Hiring and Investors',
    description: 'Scheduling for seed and Series A startups. See a founder’s day with booking, contracts and meeting notes in one place, and the time it can save you.',
    h1: 'Scheduling for startups, from first demo to signed deal',
    lede: 'You run the demos, the interviews and the investor calls. Daybound takes over the admin around them, so more of your week goes into the product.',
    label: 'Startups',
    kind: 'solution',
    product: 'booking',
    related: ['/products/booking/website-embeds', '/products/booking/ai-assistants', '/products/contract-signing', '/products/note-taker', '/pricing'],
    faq: [
      ['Does it connect to HubSpot or Salesforce?', 'No. You can send bookings to your own software with webhooks or the REST API. If your sales process runs in one of those tools, choose a scheduler that links to it.'],
      ['Can 2 founders share 1 demo link?', 'Yes. Round robin gives each new demo to the next person in turn, and you can change how many each of you gets.'],
      ['Can we put it on our pricing page?', 'Yes. Show the calendar inside the page, or open it from a button or text link.'],
      ['Can we host it ourselves?', 'Yes. The booking app is open source under the MIT licence, and the docs explain how to run your own copy.'],
      ['Is there a free plan for startups?', 'No. There is a 14-day free trial. After that everyone pays the same price per person, with every booking feature included.'],
    ],
    sources: toolPrices,
    closing: ['Put your demo link online today', `Connect your calendar, share the link and add teammates as they join. Booking is free for 14 days, then ${price}.`],
    body: (c) => [
      section('The call is 30 minutes. The admin comes on top', p(
        'Someone asks for a demo. You send 3 times, they answer tomorrow, and 2 of the times are gone. After the call you still owe them an NDA, a summary and the next step.',
        'With 2 or 3 founders and no sales or office team, that work lands in your evenings. When it slips, a lead who wanted to buy hears nothing for a week.')),
      section('A founder’s day with Daybound', moments(c, 'From demo request to signed agreement', [
        ['A lead wants a demo', 'They pick a free time on your website. Round robin gives the call to the founder who is next.', 'booking'],
        ['Right after they book', 'Your NDA goes out by itself, with their name and email filled in. They sign on their phone.', 'signing'],
        ['Before the call', 'You read their answers to your questions. They get reminders a day and an hour before.', 'booking'],
        ['During the call', 'You listen. Your Mac writes the transcript, and no bot joins.', 'notes'],
        ['Right after the call', 'You check the summary, and copy the next steps into your email.', 'notes'],
        ['They say yes', 'You send the agreement from a template. Reminders go out until everyone has signed.', 'signing'],
      ]), p('This is an example written by us, not a customer story.')),
      section('The same tools for hiring and fundraising', table('Example meetings for a startup', ['Meeting', 'Booking', 'Contract signing', 'Note taker'], [
        ['Product demo', '1 link, shared by round robin', 'NDA after they book', 'What the customer needs, in their words'],
        ['First interview', 'Set afternoons, with 1 founder', 'Nothing to sign yet', 'The candidate’s answers, so you can compare fairly'],
        ['Panel interview', 'Only times when the whole panel is free', 'Employment or contractor agreement from a template', 'What each of you asked and heard'],
        ['Investor call', 'Its own hours, which you open while raising', 'NDA, if the investor agrees to one', 'Their questions, ready for the next version of your deck'],
      ]), planned(c), p('Ask a lawyer which terms your agreements need, and ask people before you record them.')),
      c.banner('Start with the demo link', 'Booking works today. Put it on your website and let the next lead choose a time.'),
      section('What you gain from 1 product', list(
        `<strong>A faster first reply.</strong> ${c.live.signing ? 'A lead books and gets your NDA without waiting for you.' : 'A lead books without waiting for you. Once contract signing is live, your NDA can follow by itself.'}`,
        `<strong>Less to copy.</strong> ${once(c, 'signing', 'The name and email someone enters when booking go straight into the contract.')}`,
        `<strong>Fewer suppliers.</strong> ${onceAll(c, 'You deal with 1 company for 3 jobs, instead of 3.')}`,
        `<strong>Calls stay private.</strong> ${once(c, 'notes', 'Recordings and transcripts are made on your Mac, and nobody has to let a bot into an investor call.')}`,
      ), c.live.notes ? '' : p('The first version of the note taker works on its own. Linking a note to its booking comes later.')),
      section('How much time could it save?', p(
        'Say 1 founder has 10 calls and sends 4 contracts a month. Swap in your own numbers to see what it means for you.'),
      timeTable('Example: time saved in a month', [
        ['Agreeing a time by email', VOLUMES.startups.bookings, 'calls', 'booking'],
        ['Preparing, sending and chasing a contract', VOLUMES.startups.contracts, 'contracts', 'signing'],
        ['Writing up a call and its next steps', VOLUMES.startups.writeUps, 'calls', 'notes'],
      ]), p(`The minutes are our assumptions, not measured results.${onlyBooking(c) ? ' Booking, the part you can use today, is 1 hour 40 minutes of it.' : ''}`)),
      section('What the same 3 jobs cost elsewhere', costElsewhere(), p(
        ownPrice(c),
        'To share demos by round robin in Calendly you need its Teams plan, at $20 per person a month instead of $12.',
        'These tools also do things Daybound doesn’t, and some have free plans. Compare what you need before you switch.')),
      section('Start alone, then add your team', steps(
        '<strong>Share your own link.</strong> Put it in your emails and on your website.',
        '<strong>Bring in a second person.</strong> Make the demo a team meeting, and round robin takes turns.',
        '<strong>Change the split.</strong> Give a new hire fewer demos in their first weeks.',
      ), p(`New, moved and cancelled bookings can go to your Slack channel. Your developers can use webhooks and the REST API, and you can ask ${a('/products/booking/ai-assistants', 'Claude or ChatGPT about your bookings')}.`)),
      section('When you’ll outgrow it', p(
        'Once you hire a sales team, you may want each booking to become a deal in HubSpot or Salesforce, and each call to go to a rep by region or company size. Daybound doesn’t do that.')),
    ].join('\n'),
  },
  {
    path: '/solutions/coaches',
    title: 'Scheduling Software for Business and Career Coaches',
    description: 'Give new clients a free first call and current clients their own link for sessions. Show your face, send reminders and let clients move a session themselves.',
    h1: 'Scheduling for business and career coaches',
    lede: 'New clients book a first call, and current clients book their next session. Your photo and your words are on the page, and reminders go out by themselves.',
    label: 'Coaches',
    kind: 'solution',
    product: 'booking',
    related: ['/products/booking/page-design', '/products/contract-signing', '/products/note-taker', '/compare/acuity-alternative', '/calendly-alternative'],
    faq: [
      ['Can clients pay for a session when they book?', 'No. Daybound suits coaches who send invoices or sell a programme. If clients pay per session as they book, choose a tool with payments, such as Acuity Scheduling.'],
      ['Do clients get reminders?', 'Yes, by email, a day and an hour before the session. There are no text messages.'],
      ['Can a client move a session?', 'Yes, from the link in their email. The old time opens up again and you both get an updated invite.'],
      ['Can I sell packages of sessions?', 'Not in Daybound. It doesn’t count how many sessions a client has left.'],
      ['Can I coach by phone or in person?', 'Yes. Choose phone, in person or a video link for each kind of meeting.'],
    ],
    sources: toolPrices,
    closing: ['Open your calendar to new clients', `Set up a first call with your photo and your own words. It’s free for 14 days, then ${price}.`],
    body: (c) => [
      section('The session is over, and your inbox is full again', p(
        '1 client needs to move Thursday. Another asks what she said she’d do before next time. Someone new wrote at lunch and hopes to talk this week.',
        'You have 15 minutes until the next session. That’s also when you wanted to write your notes, while you still remember how the client put it.')),
      section('1 client, from first call to fifth session', moments(c, 'How coaching with Daybound could go', [
        ['They find you', 'They see your photo, read your welcome line and book a free 20-minute call.', 'booking'],
        ['They decide to start', 'You send your coaching agreement. They tick a box for your cancellation terms, sign, and see your own Stripe or PayPal link.', 'signing'],
        ['A day before a session', 'They get a reminder. If the day no longer suits them, they pick another time without writing to you.', 'booking'],
        ['In the session', 'You look at your client, not at a notepad. If they said yes to recording, your Mac takes the notes.', 'notes'],
        ['In the 15 minutes after', 'You read the summary, take out what shouldn’t be there, and email the client their next steps.', 'notes'],
        ['Before the fifth session', 'You ask the app what your client planned to do, and it shows which session the answer came from.', 'notes'],
      ]), p('This client is made up. The payment happens at Stripe or PayPal, and Daybound doesn’t track it.')),
      section('Separate new clients from current ones', table('Example meetings for a coach', ['Meeting', 'For', 'A way to set it up'], [
        ['First call', 'New clients', '20 minutes, free, with 2 questions and a day’s notice'],
        ['Coaching session', 'Current clients', '60 minutes, with a 15-minute break to write your notes'],
        ['Quick check-in', 'Current clients', '15 minutes by phone, on Fridays'],
      ]), p('Each meeting has its own link, so you can send people the one they need. Your main page lists every active meeting. Put “for current clients” in the name of a session, so new visitors know which one to pick.')),
      section('Let people see who they’ll talk to', p(
        'Choosing a coach is personal. Put your photo, your name and a welcome line on the page, and say what happens on the first call.',
        `For example: “Pick a time for a free 20-minute call. Bring 1 thing you’d like to change.” There are more sample texts on the page about ${a('/products/booking/page-design', 'booking page design')}.`,
        'You can ask something before you meet, too. “What made you look for a coach now?” tells you more than a name and an email address.')),
      c.banner('Spend the hour coaching', 'Clients book, move and cancel sessions themselves, and you both get the updated invite.'),
      section('Booking, agreement and notes at each stage', table('The 3 products across a coaching programme', ['Stage', 'Booking', 'Contract signing', 'Note taker'], [
        ['First call', 'The link on your website', 'Nothing yet', 'Why they came, if they agree to a recording'],
        ['First session', 'The link for current clients', 'The coaching agreement, signed beforehand', 'The goals they set, in their own words'],
        ['Regular sessions', 'They book the next one before you hang up', 'Nothing new', 'Next steps for you both'],
        ['End of the programme', 'A 60-minute review', 'A new agreement, if they go on', 'What changed since the first session'],
      ]), planned(c)),
      section('Private talks need extra care', p(
        `${once(c, 'notes', 'Recordings, transcripts and summaries are made and kept on your Mac.')} ${c.live.notes ? 'You can' : 'You’ll be able to'} turn off saving the audio and keep only the text. If you connect an online AI, the meeting text goes to that company.`,
        'Always ask before you record, and accept a no. You can still type your own notes. A lawyer can tell you what your agreement should say about recording and confidentiality.')),
      section('What you and your clients gain', list(
        `<strong>An easy start.</strong> ${once(c, 'signing', 'A new client can go from first call to signed agreement without printing anything.')}`,
        `<strong>Clear next steps.</strong> ${once(c, 'notes', 'You can send them while the session is still fresh.')}`,
        '<strong>Less back and forth.</strong> Clients move their own sessions, and the old time opens up for someone else.',
      )),
      section('Time back in a month of 20 sessions', p(
        'This example has 4 first calls, 20 sessions and 3 new agreements. We count notes for the sessions only.'),
      timeTable('Example month for 1 coach', [
        ['Messages to plan a call or session', VOLUMES.coaches.bookings, 'bookings', 'booking'],
        ['Sending a coaching agreement and reminding people', VOLUMES.coaches.contracts, 'agreements', 'signing'],
        ['Writing session notes and next steps', VOLUMES.coaches.writeUps, 'sessions', 'notes'],
      ]), p(
        `The minutes are assumptions of ours, and nobody has timed them.${onlyBooking(c) ? ` Today you can use the booking part, which is ${duration(bookingMinutes(VOLUMES.coaches))}.` : ''}`,
        'If your clients keep the same hour every week, you’ll save less. Count only the first calls and the sessions that move.')),
      section('What coaches pay for 3 separate tools', costElsewhere(), p(
        ownPrice(c),
        'Calendly’s paid plans can take payment at booking. Granola also works on iPhone, Android and Windows, and the first version of our note taker is for Mac only. Choose by what you need in a normal week.')),
      section('What it doesn’t do', list(
        'Take payment at booking',
        'Count the sessions in a package',
        'Host courses or a client area',
      )),
    ].join('\n'),
  },
  {
    path: '/solutions/recruiters',
    title: 'Interview Scheduling for Small Recruiting Firms',
    description: 'Let candidates pick their own interview time. Share first interviews across your team, find a time for a panel and see each candidate’s answers up front.',
    h1: 'Interview scheduling for small recruiting firms',
    lede: 'Candidates pick a time that fits around their job. First interviews are shared across your team, and a panel only shows times when everyone can be there.',
    label: 'Recruiting firms',
    kind: 'solution',
    product: 'booking',
    related: ['/products/booking', '/products/booking/website-embeds', '/products/contract-signing', '/products/note-taker', '/compare/doodle-alternative'],
    faq: [
      ['Does it connect to our applicant tracking system?', 'There is no ready-made link. A developer can use webhooks or the REST API to pass bookings on.'],
      ['Do candidates need an account?', 'No. They open the link, choose a time and enter their details.'],
      ['Can a candidate in another country book the right time?', 'Yes. They see the free times in their own time zone.'],
      ['Can the client’s hiring manager join the interview?', 'Send a poll to agree a time with people outside your team. Hosts whose calendars are checked need to be in your Daybound team.'],
      ['Can each role have its own link?', 'Yes. Make a meeting type for each role, with its own questions, length and hosts.'],
    ],
    sources: toolPrices,
    closing: ['Send your first interview link', `Invite your team and share out the interviews. It’s free for 14 days, then ${price}.`],
    body: (c) => [
      section('Your best candidates are at work when you call', p(
        'They can’t pick up at 11:00. You leave a message, they ring back during your next interview, and 2 days are gone. The client wanted names by Friday.',
        'After 6 interviews in a day, the first one is hard to remember. You still have to write up all 6, in a way that lets the client compare them.')),
      section('1 open role, from briefing to final round', moments(c, 'How a search could run', [
        ['A client has a role to fill', 'The hiring manager books a briefing and answers your questions about the job, the salary and the start date.', 'booking'],
        ['The briefing', 'The account lead gets the must-haves on record, in the client’s own words.', 'notes'],
        ['Before you start the search', 'Your client agreement goes out with your fee terms. You see whether it’s signed.', 'signing'],
        ['You contact candidates', 'Each one picks a time from your link, early or late if that suits them. Round robin gives them the next recruiter.', 'booking'],
        ['An hour before the interview', 'The candidate gets a second reminder. If something came up, they can move it themselves.', 'booking'],
        ['First interviews', 'The recruiter listens. Each summary follows the interview template, so they’re easier to compare.', 'notes'],
        ['The final round', 'You send the client and your team a poll, and book the time that suits most people.', 'booking'],
      ]), p('We wrote this search as an example. It isn’t a customer’s.')),
      section('Give candidates hours that suit them', p(
        'Many candidates can’t talk during their working day. Give first interviews their own schedule, with early mornings or evenings, and keep client meetings in office hours.')),
      section('Set up each kind of interview', table('Example meetings for a recruiting firm', ['Meeting', 'Who hosts', 'What may need signing', 'What to keep from it'], [
        ['First interview', 'The next recruiter in turn, by round robin', 'The candidate’s permission to pass on their details', 'Experience, notice period and salary wishes'],
        ['Second interview', '2 recruiters, at times when both are free', 'Nothing new', 'Answers to the same questions for each candidate'],
        ['Client briefing', 'The account lead', 'Your client agreement', 'Must-haves, and what the client would give up'],
        ['Final round', 'Your team and the client’s, by a poll with up to 40 times', 'An NDA, if the client asks for one', 'The client’s reasons for a yes or a no'],
      ]), planned(c), p('Ask candidates before you record, and tell them who will see the notes. Rules on recording, interview questions and candidate data differ by place, so check yours with a lawyer.')),
      c.banner('Stop trading times by email', '1 link per role or per round. Candidates choose, and your calendar stays right.'),
      section('What the firm gets from 1 product', list(
        '<strong>Interviews are spread out.</strong> Round robin takes turns, and a recruiter with a full desk can get a smaller share.',
        `<strong>You can quote people correctly.</strong> ${once(c, 'notes', 'You can go back to the transcript instead of your memory.')}`,
        `<strong>Forms are easy to sign.</strong> ${once(c, 'signing', 'Candidates can do it on their phone, without an account or a printer.')}`,
        '<strong>Free times open up again.</strong> When a candidate cancels, someone else can take the slot.',
      ), p(once(c, 'notes', 'Each recruiter’s notes stay on their own Mac. To share one, you copy it or save it as a file.'))),
      section('How many hours go into arranging interviews?', p(
        'Take a firm of 3 recruiters. In a month they hold 42 first interviews, 12 second interviews and 6 client briefings, and they send 4 client agreements.'),
      timeTable('Example month for 3 recruiters together', [
        ['Finding a time with a candidate or client', VOLUMES.recruiters.bookings, 'meetings', 'booking'],
        ['Sending a client agreement and chasing it', VOLUMES.recruiters.contracts, 'agreements', 'signing'],
        ['Writing up an interview or briefing', VOLUMES.recruiters.writeUps, 'meetings', 'notes'],
      ]), p(
        `Shared by 3, that’s ${duration(allMinutes(VOLUMES.recruiters) / VOLUMES.recruiters.people)} each. The minutes are our assumptions, and we haven’t measured them. We also count 1 write-up per meeting, even when 2 recruiters were there.`,
        ...(onlyBooking(c) ? [`Booking, the part that works today, saves ${duration(bookingMinutes(VOLUMES.recruiters))} in this example, or ${duration(bookingMinutes(VOLUMES.recruiters) / VOLUMES.recruiters.people)} per recruiter.`] : []))),
      section('What separate tools cost a firm of 3', costElsewhere(3), p(
        `Each price is multiplied by 3. With 1 person sending all the client agreements, you’d need a single DocuSign plan, and the total drops to $${oneSenderTotal(3)}. Permission forms for candidates would go over its 5 envelopes.`,
        'To share interviews by round robin in Calendly you need its Teams plan, at $20 per person a month instead of $12.',
        ownPrice(c, 3))),
      section('What you’ll need another tool for', p(
        'Candidate records, job posts and tracking who is at which stage. Daybound doesn’t replace an applicant tracking system, and it has no ready-made link to one.')),
    ].join('\n'),
  },
  {
    path: '/solutions/photographers',
    title: 'Online Booking for Photographers and Creatives',
    description: 'A booking page with your own photos or video behind it. Let clients book planning calls, studio visits and viewings, on your website or from a link.',
    h1: 'Online booking for photographers and creatives',
    lede: 'Put your own work behind the calendar. Clients see your style first, then book a planning call, a studio visit or a viewing.',
    label: 'Photographers and creatives',
    kind: 'solution',
    product: 'booking',
    related: ['/products/booking/page-design', '/products/booking/website-embeds', '/products/contract-signing', '/products/note-taker', '/compare/acuity-alternative'],
    faq: [
      ['Can I take a deposit when someone books?', 'No. Use Daybound for calls and visits, and send the invoice for the shoot separately. If you need a deposit at booking, choose a tool with payments, such as Acuity Scheduling.'],
      ['Can I use a video as the background?', 'Yes. Use your own photo or video, or one from the library.'],
      ['Does it work with my website?', 'If your website lets you paste in embed code, yes. You can also link to your booking page from anywhere.'],
      ['Can I close the weekends I’m shooting?', 'Yes. Close single dates, or mark them as busy in your connected calendar.'],
      ['Can clients book the shoot itself?', 'They can book a meeting with a fixed length, such as a portrait session in your studio. For a shoot that depends on light, place or price, start with a planning call.'],
    ],
    sources: toolPrices,
    closing: ['Put your work behind your calendar', `Add a photo or video and share the link. It’s free for 14 days, then ${price}.`],
    body: (c) => [
      section('You can’t answer email with a camera in your hands', p(
        'You spend Saturday on a shoot. In the evening there are 3 new messages: a family asks about October, a café wants pictures of its menu, and someone would like “a quick chat”.',
        'You’d rather edit, so the replies wait. The date takes several more messages, and the details of the job end up spread over all of them.')),
      section('1 shoot, from enquiry to chosen photos', moments(c, 'How a job could run', [
        ['Someone likes your pictures', 'They open your booking page, with your own work behind it, and pick a time for a planning call.', 'booking'],
        ['Before the call', 'You read where they want to shoot, when, and how many people will be there.', 'booking'],
        ['The planning call', 'You talk about light, clothes and the pictures they must have. Your Mac writes it down.', 'notes'],
        ['You agree on a date', 'You fill in the date and place, and send your shoot agreement. After signing, they see your own payment link for the deposit.', 'signing'],
        ['At the shoot', 'People in the pictures sign a photo permission on their phone.', 'signing'],
        ['A week later', 'They book a viewing and choose their photos with you on a video call.', 'booking'],
      ]), p('The job is invented. The payment link leads to your own Stripe or PayPal page, and you check there whether the money arrived.')),
      section('Your portfolio is the first thing they see', p(
        'Use a photo or a short video of your work as the background. Add your logo, and choose the font and colours that go with it. On a busy picture, pick a design with a solid card so the calendar stays easy to read.',
        `${a('/products/booking/page-design', 'See the designs you can start from')}.`)),
      section('What clients can book', table('Example meetings for a photographer', ['Meeting', 'Place', 'A way to set it up'], [
        ['Planning call', 'Video or phone', '20 minutes, with questions about the date, place and number of people'],
        ['Studio visit', 'Your studio', '45 minutes, on 2 afternoons a week'],
        ['Location check', 'On site', '60 minutes, with time to travel before and after'],
        ['Choosing photos', 'Video', '45 minutes, sent after the shoot'],
      ])),
      section('Keep travel and shoot days free', p(
        'Shoots rarely fit office hours. Block up to 4 hours before or after a meeting for travel, close the days you’re away, and ask for a few days’ notice so nobody books you for tomorrow morning.')),
      c.banner('Book clients from your own website', 'Show the calendar on your contact page, or open it from a button.'),
      section('Different jobs, the same 3 steps', table('Examples for photographers and other creatives', ['Job', 'First they book', 'Then they sign', 'You keep a note of'], [
        ['Family portraits', 'A 20-minute planning call', 'A shoot agreement', 'Who is coming, and the group pictures they want'],
        ['Pictures for a brand', 'A video call with the marketing lead', 'How long and where they may use the pictures', 'The shot list, in the client’s words'],
        ['An event', 'A walk through the venue', 'Hours, overtime and delivery date', 'Who must be in the pictures'],
        ['An illustration or a film', 'A call about the idea', 'Number of changes included, and who owns the work', 'What they liked and disliked in your examples'],
      ]), planned(c), p('Usage rights and photo permissions have legal effects, so let a lawyer check your text. Ask clients before you record a call.')),
      section('What you gain with everything together', list(
        `<strong>The details are in 1 note.</strong> ${once(c, 'notes', 'You can read the planning call again the evening before the shoot.')}`,
        `<strong>No paper on location.</strong> ${once(c, 'signing', 'You send a photo permission to someone’s email, and they sign it on the spot.')}`,
        '<strong>Your style from the first click.</strong> The page where people book shows your pictures.',
      )),
      section('What you could save in a month with 5 shoots', p(
        'Here we count 6 planning calls, 3 viewings and 5 shoot agreements. Only the planning calls need a write-up.'),
      timeTable('Example month for 1 photographer', [
        ['Messages to fix a call or viewing', VOLUMES.photographers.bookings, 'appointments', 'booking'],
        ['Filling in, sending and chasing an agreement', VOLUMES.photographers.contracts, 'agreements', 'signing'],
        ['Writing down what the client wants', VOLUMES.photographers.writeUps, 'planning calls', 'notes'],
      ]), p(`The minutes are our own assumptions. They don’t come from a study.${onlyBooking(c) ? ` Of the total, ${duration(bookingMinutes(VOLUMES.photographers))} comes from booking, which you can use today.` : ''} In a busy season, replace our numbers with yours.`)),
      section('The price of 3 tools for 1 photographer', costElsewhere(), p(
        'The 5 agreements in our example use up DocuSign Personal’s 5 envelopes. Photo permissions sent one by one would need a larger plan.',
        ownPrice(c),
        'If you need a deposit before you hold a date, a booking tool with payments may suit you better.')),
      section('What you’ll need another tool for', p('Deposits at booking, invoices, photo galleries and print orders.')),
    ].join('\n'),
  },
]
