import { LOOK_FONTS, LOOK_PRESETS } from '../../../core/domain/look-presets.js'
import { poll } from '../homepage/highlights.js'
import { prices } from '../homepage/pricing.js'
import { a, featured, list, p, section, steps, table } from './blocks.js'
import type { SitePage } from './types.js'

const calendly: [string, string] = ['Calendly pricing', 'https://calendly.com/pricing']
const cal: [string, string] = ['Cal.com pricing', 'https://cal.com/pricing']
const calClosed: [string, string] = ['Cal.com: going closed source', 'https://cal.com/blog/cal-com-goes-closed-source-why']
const calPolls: [string, string] = ['Cal.com polls', 'https://cal.com/polls']
const acuity: [string, string] = ['Acuity Scheduling pricing', 'https://acuityscheduling.com/pricing']
const savvycalPolls: [string, string] = ['SavvyCal meeting polls', 'https://savvycal.com/meeting-polls']
const rallly: [string, string] = ['Rallly pricing', 'https://rallly.co/pricing']
const ralllyHome: [string, string] = ['Rallly', 'https://rallly.co/']
const calendlyPolls: [string, string] = ['Calendly meeting polls', 'https://calendly.com/scheduling/meeting-polls']

const ourPrice = `€${prices.monthly} a month or €${prices.yearly} a year, VAT included`
const design = `${LOOK_PRESETS.length} designs, ${LOOK_FONTS.length} fonts, colours, logo, photo or video background`
const embeds = 'Inside a page, button, text link, corner button, chat-style panel'

const tryPoll = () => section('Try a poll',
  p('Tap the days that would work for you. This is a sample, so nothing is saved.'),
  `<div class="st-poll" role="group" aria-label="Sample poll">${poll()}</div>`)

const pollSteps = (brand: string) => section(`How a ${brand} poll works`, steps(
  'You pick up to 40 possible times. Your calendar shows when you’re busy.',
  'You share 1 link. Up to 100 people can vote, without an account.',
  'You can mark people who must attend, and offer up to 6 places to choose from.',
  'You pick the winning time, and everyone gets a calendar invite.',
))

export const bookingComparisons: SitePage[] = [
  {
    path: '/calendly-alternative',
    title: 'Calendly Alternatives for One-Person Businesses',
    description: 'Compare Calendly alternatives by price, free plan, page design, website embeds and team scheduling, and see when staying with Calendly is the better choice.',
    h1: 'Calendly alternatives, compared',
    lede: 'Calendly works well and has a free plan. You may want something else if you need a second meeting type, a page that looks like your own, or a lower price for several people.',
    label: 'Calendly alternatives',
    kind: 'compare',
    product: 'booking',
    related: ['/guides/calendly-pricing', '/compare/cal-com-alternative', '/compare/acuity-alternative', '/products/booking', '/pricing'],
    closing: ['See how your own page would look', 'Connect your calendar, pick a design and share the link. The first 14 days are free.'],
    faq: [
      ['Which Calendly alternatives have a free plan?', 'Cal.com’s free plan has unlimited meeting types and calendars for 1 person. TidyCal’s free plan has unlimited meeting types with 1 calendar.'],
      ['Which alternative is open source?', 'Daybound is open source under the MIT licence, and you can run your own copy. Cal.com closed its main code in April 2026 and offers a separate open edition for self-hosting, Cal.diy.'],
      ['Can I move my bookings from Calendly?', 'There is no import. Set up your new page, share the new link, and keep Calendly open until the meetings already booked have taken place.'],
      ['Do clients need an account to book?', 'Not with Calendly and not with Daybound.'],
    ],
    sources: [
      calendly,
      ['Calendly: turn off branding', 'https://calendly.com/help/how-to-turn-off-calendly-branding-on-your-scheduling-page'],
      ['Calendly: customise your embed', 'https://calendly.com/help/how-to-customize-your-embed'],
      cal,
      calClosed,
      acuity,
      ['TidyCal pricing', 'https://tidycal.com/pricing'],
      ['SavvyCal pricing', 'https://savvycal.com/pricing'],
      ['YouCanBookMe pricing', 'https://youcanbook.me/pricing'],
      ['Google Calendar appointment schedules', 'https://support.google.com/calendar/answer/16287038'],
    ],
    body: (c) => [
      section('The options side by side', table('Calendly and its alternatives', ['Tool', 'Free plan', 'First paid plan', 'Good for'], [
        ['Calendly', '1 meeting type, 1 calendar', '$12 per person a month, or $10 billed yearly', 'Links to many other apps'],
        [featured(a('/products/booking', c.brand)), 'No. 14-day trial', `${ourPrice}, per person`, 'A page in your own style, on your website'],
        ['Cal.com', 'Unlimited meeting types, 1 person', '$16 per person a month, or $12 billed yearly', 'Working alone on a free plan'],
        ['Acuity Scheduling', 'No. 7-day trial', '$20 a month, or $16 billed yearly, with 1 calendar', 'Appointments paid at booking, classes'],
        ['TidyCal', 'Unlimited meeting types, 1 calendar', '$29 once, or $12 a month', 'Paying once'],
        ['SavvyCal', 'Polls only, no bookings', '$12 per person a month, or $10 billed yearly', 'Free polls plus paid booking links'],
        ['YouCanBookMe', '30 bookings a month, 1 calendar', '$9 a month, or $8.10 billed yearly', 'A simple page with your own logo'],
        ['Google Calendar', '1 booking page', 'Part of paid Google plans', 'People who live in Google Calendar'],
      ])),
      section(`${c.brand} and Calendly in detail`, table(`${c.brand} compared with Calendly`, ['', featured(c.brand), 'Calendly'], [
        ['1 person, yearly', `€${prices.yearly}, VAT included`, '$120 before tax, Standard'],
        ['3 people with round robin, yearly', `€${prices.yearly * 3}, VAT included`, '$576 before tax, Teams'],
        ['Meeting types', 'Unlimited', '1 on Free, unlimited on paid plans'],
        ['Page design', design, 'Logo on every plan. Embed colours on paid plans'],
        ['The maker’s name on the page', `A small “Scheduling by ${c.brand}” line`, 'Can be removed from Standard'],
        ['Website embeds', embeds, 'Inside a page, pop-up text, pop-up button'],
        ['Round robin', 'Yes', 'From Teams'],
        ['Several hosts in 1 meeting', 'Yes', 'From Standard'],
        ['Meeting polls', 'Yes', 'On every plan'],
        ['Payment at booking', 'No', 'From Standard, with Stripe or PayPal'],
        ['Open source', 'Yes, MIT', 'No open source version found'],
      ])),
      section('When to stay with Calendly', list(
        'The free plan covers what you do: 1 kind of meeting and 1 calendar.',
        'Clients pay you while booking.',
        'You depend on its links to tools such as HubSpot, Salesforce or Zapier.',
        'You send leads to different people with a form.',
      )),
      section(`When ${c.brand} fits better`, list(
        `Your booking page should ${a('/products/booking/page-design', 'look like your own brand')}.`,
        `You want clients to book ${a('/products/booking/website-embeds', 'on your own website')}.`,
        'You want round robin for a small team without a higher plan.',
        `You’d like to ${a('/products/booking/ai-assistants', 'manage bookings from Claude or ChatGPT')}.`,
      )),
      section('How to switch', steps(
        'Connect the same calendar, so nobody can book a time that’s taken.',
        'Rebuild your meeting types: length, breaks, questions and place.',
        'Replace the Calendly link in your email signature, profiles and website.',
        'Keep Calendly running until its last booked meeting is over, then cancel.',
      ), p(`Not sure what you pay now? Use the ${a('/guides/calendly-pricing', 'Calendly price calculator')}.`)),
    ].join('\n'),
  },
  {
    path: '/compare/when2meet-alternative',
    title: 'When2meet Alternative: Polls With Invites',
    description: 'Looking for a When2meet alternative? Try a sample group poll, compare free and paid options, and see how to turn the winning time into a calendar invite.',
    h1: 'A When2meet alternative that books the meeting',
    lede: 'When2meet is a free, simple way to see when a group is available. With these alternatives people vote on times you suggest, and some tools then send the calendar invite.',
    label: 'When2meet alternative',
    kind: 'compare',
    product: 'booking',
    related: ['/compare/doodle-alternative', '/products/booking', '/calendly-alternative', '/pricing'],
    closing: ['Polls and bookings in 1 place', 'Send a poll for the group call, and a booking link for everything else. The first 14 days are free.'],
    faq: [
      ['Is there a free alternative?', 'Yes. Cal.com, SavvyCal and Rallly offer free polls, and Calendly includes them in its free plan.'],
      ['Do voters need an account?', 'Not with the alternatives on this page. We couldn’t confirm it for When2meet from its website.'],
      ['Is Daybound free for polls?', 'No. The organiser needs a paid plan or the 14-day trial. Voting is free.'],
    ],
    sources: [['When2meet', 'https://www.when2meet.com/'], calPolls, savvycalPolls, rallly, ralllyHome, calendlyPolls, ['Calendly: meeting polls overview', 'https://calendly.com/help/meeting-polls-overview']],
    body: (c) => [
      tryPoll(),
      section('When2meet and other poll tools', table('Group poll tools', ['Tool', 'Price for polls', 'Limits', 'Ads'], [
        ['When2meet', 'Free', 'None stated', 'Not stated'],
        [featured(c.brand), `In the plan: ${ourPrice}`, '40 times, 100 voters', 'No'],
        ['Cal.com', 'Free', 'No limit on polls', 'No'],
        ['SavvyCal', 'Free', 'No limit on polls or voters', 'No'],
        ['Rallly', 'Free, or $10 a month for more', '3 open polls on the free plan', 'No'],
        ['Calendly', 'Free', '40 times, 40 voters', 'No'],
      ])),
      section('Which one should you use?', list(
        '<strong>A one-off with friends or classmates:</strong> When2meet or another free tool is all you need.',
        '<strong>Client or team meetings:</strong> a short list of times is quick to answer, and the invite goes out once you’ve chosen.',
        `<strong>You also need a booking page:</strong> ${c.brand} has both in 1 plan. If you only need polls, a free tool makes more sense.`,
      )),
      pollSteps(c.brand),
    ].join('\n'),
  },
  {
    path: '/compare/cal-com-alternative',
    title: 'Cal.com Alternative for Small Teams',
    description: 'Compare Cal.com and Daybound on price, free plan, page design, team scheduling, payments and open source, and see which one fits a small business.',
    h1: 'A Cal.com alternative for small teams',
    lede: 'Cal.com has a generous free plan for 1 person. Daybound costs less per person for teams, and gives you more ways to design the page.',
    label: 'Cal.com alternative',
    kind: 'compare',
    product: 'booking',
    related: ['/calendly-alternative', '/products/booking/page-design', '/pricing', '/guides/calendly-pricing'],
    closing: ['Try it with your team', 'Invite a teammate, set up round robin and take a test booking. The first 14 days are free.'],
    faq: [
      ['Is Cal.com still open source?', 'Its main product isn’t. The company closed the code in April 2026. It keeps a separate open edition, Cal.diy, which you have to host yourself.'],
      ['Is Daybound open source?', 'Yes, under the MIT licence. You can use our hosted version or run your own copy.'],
      ['Is Cal.com free?', 'For 1 person, yes, with unlimited meeting types and calendars. Teams need a paid plan.'],
    ],
    sources: [cal, ['Cal.com embeds', 'https://cal.com/embed'], calClosed, ['Cal.diy', 'https://github.com/calcom/cal.diy'], calPolls],
    body: (c) => [
      section('Side by side', table(`${c.brand} and Cal.com`, ['', featured(c.brand), 'Cal.com'], [
        ['Free plan', 'No. 14-day trial', 'Yes, for 1 person'],
        ['Team price per person', ourPrice, '$16 a month, or $12 a month billed yearly'],
        ['Round robin and shared meetings', 'Yes', 'From Teams'],
        ['Page design', design, 'Brand colour, logo, light or dark'],
        ['Website embeds', embeds, 'Inside a page, floating button, pop-up'],
        ['Payment at booking', 'No', 'Yes, on every plan'],
        ['Group polls', 'In the plan', 'Free'],
        ['Open source', 'Yes, MIT', 'Main product closed. Separate self-hosted edition'],
      ])),
      section('When Cal.com is the better choice', list(
        'You work alone and want a free plan.',
        'You take payment when people book.',
        'You need a plan for a larger organisation.',
      )),
      section(`When ${c.brand} is the better choice`, list(
        `You want ${a('/products/booking/page-design', 'a designed page')} with your own photo or video behind it.`,
        `You’re a team of 2 or more. 3 people cost €${prices.yearly * 3} a year here, VAT included, and $432 a year on Cal.com Teams.`,
        'You want the option to run the same open source app yourself one day.',
      )),
    ].join('\n'),
  },
  {
    path: '/compare/acuity-alternative',
    title: 'Acuity Scheduling Alternative Without Payments',
    description: 'Compare Acuity Scheduling and Daybound: price, calendars, page design and payments. See when Acuity is worth it and when a simpler tool is enough.',
    h1: 'An Acuity Scheduling alternative for simpler booking',
    lede: 'Acuity takes payment while clients book, and runs classes. If you invoice separately, or your calls are free, you can use something simpler.',
    label: 'Acuity alternative',
    kind: 'compare',
    product: 'booking',
    related: ['/calendly-alternative', '/products/booking', '/products/booking/website-embeds', '/pricing'],
    closing: ['Bookings now, invoices later', 'If clients pay you after the meeting, try a page in your own style. The first 14 days are free.'],
    faq: [
      ['Does Acuity have a free plan?', 'No. It has a 7-day trial without a card.'],
      ['Can Daybound take payments like Acuity?', 'No. Daybound doesn’t take payment at booking. Stay with Acuity if you need that.'],
      ['How does Acuity charge for a team?', 'By the number of calendars: 1 on Starter, up to 6 on Standard and up to 36 on Premium.'],
    ],
    sources: [acuity, ['Acuity Scheduling features', 'https://acuityscheduling.com/features'], ['Acuity: add scheduling to your website', 'https://acuityscheduling.com/learn/add-acuity-scheduling-to-website']],
    body: (c) => [
      section('Side by side', table(`${c.brand} and Acuity Scheduling`, ['', featured(c.brand), 'Acuity Scheduling'], [
        ['1 person', ourPrice, 'Starter: $20 a month, or $16 billed yearly'],
        ['Small team', 'Same price for each person', 'Standard: $34 a month, or $27 billed yearly, up to 6 calendars'],
        ['Trial', '14 days, with a card', '7 days, no card'],
        ['Payment at booking', 'No', 'Yes: Stripe, Square, PayPal, Venmo'],
        ['Classes and workshops', 'No', 'Yes'],
        ['Page design', design, 'Logo, colours and text. Custom CSS on Premium'],
        ['Website embeds', embeds, 'Inside a page, button, booking bar'],
        ['Round robin and polls', 'Yes', 'Not on the pages we read'],
      ])),
      section('When Acuity is the better choice', list(
        'Clients pay when they book.',
        'You run classes or workshops with several places.',
        'You want 1 bill for the whole team. Acuity’s Standard plan covers up to 6 calendars for a single price.',
      )),
      section(`When ${c.brand} is the better choice`, list(
        'You offer consultations, intro calls or project meetings and invoice later.',
        `You want ${a('/products/booking/page-design', 'your own photo or video')} behind the booking page.`,
        `You want to ${a('/products/booking/website-embeds', 'show booking on your website')} in the style of your site.`,
      )),
    ].join('\n'),
  },
  {
    path: '/compare/doodle-alternative',
    title: 'Doodle Alternative for Polls and Bookings',
    description: 'Compare Doodle alternatives for finding a time with a group: free plan limits, ads, voter accounts, and which tools also give you a booking page.',
    h1: 'A Doodle alternative for polls and bookings',
    lede: 'Doodle’s free plan includes 1 group poll and 1 booking page, and shows ads. Here is what other tools offer, free and paid.',
    label: 'Doodle alternative',
    kind: 'compare',
    product: 'booking',
    related: ['/compare/when2meet-alternative', '/products/booking', '/calendly-alternative', '/pricing'],
    closing: ['Send your first poll', 'Pick a few times, share 1 link and book the winner. The first 14 days are free.'],
    faq: [
      ['Which Doodle alternative is free without ads?', 'Cal.com, SavvyCal, Rallly and Calendly all say their polls have no ads, and each has a free way to use them.'],
      ['Do people need an account to vote in Doodle?', 'No. Doodle says you can take part in a group poll without one.'],
      ['What does Daybound add to a poll?', 'Your calendar shows when you’re busy while you pick times. After the vote you book the winner, and everyone gets an invite.'],
    ],
    sources: [
      ['Doodle plans', 'https://doodle.com/en/premium'],
      ['Doodle: do I need an account?', 'https://help.doodle.com/en/articles/9457227-do-i-need-a-doodle-account-to-participate-in-a-group-poll'],
      cal, calPolls, ['SavvyCal pricing', 'https://savvycal.com/pricing'], savvycalPolls, rallly, ralllyHome, calendly, calendlyPolls,
    ],
    body: (c) => [
      section('Doodle and its alternatives', table('Poll tools', ['Tool', 'Free polls', 'Ads', 'Booking page'], [
        ['Doodle', '1 poll', 'On the free plan', 'Yes, 1 on the free plan'],
        [featured(c.brand), `No free plan. ${ourPrice}`, 'No', 'Yes'],
        ['Cal.com', 'Yes, no limit', 'No', 'Yes, free for 1 person'],
        ['SavvyCal', 'Yes, no limit', 'No', 'On paid plans'],
        ['Rallly', '3 open polls', 'No', 'Not on the pages we read'],
        ['Calendly', 'Yes', 'No', 'Yes, 1 meeting type free'],
      ])),
      tryPoll(),
      pollSteps(c.brand),
      section('When to stay with Doodle', list(
        'You run 1 poll now and then, and ads don’t bother you.',
        'Your group already knows it.',
        'You use its sign-up sheets.',
      )),
      section(`When ${c.brand} fits better`, p(
        `You organise meetings for work and also want clients to book you directly. Polls, ${a('/products/booking', 'your booking page')} and team scheduling are in 1 plan. For polls alone, a free tool is the cheaper answer.`,
      )),
    ].join('\n'),
  },
]
