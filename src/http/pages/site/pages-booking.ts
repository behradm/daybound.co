import { bookingScenes } from './tour-booking.js'
import { stop, tour } from './tour.js'
import { LOOK_FONTS, LOOK_PRESETS } from '../../../core/domain/look-presets.js'
import { DEFAULT_SNIPPET_OPTIONS, EMBED_STYLES, EMBED_STYLE_LABELS, embedSnippet } from '../../embed-snippets.js'
import { lookTilesCss } from '../../look-render.js'
import { escapeHtml } from '../booking.js'
import { featureCount } from '../homepage/features.js'
import { prices } from '../homepage/pricing.js'
import { a, featured, list, p, section, steps, table } from './blocks.js'
import type { SitePage } from './types.js'

export const price = `€${prices.monthly} per person a month, or €${prices.yearly} a year, VAT included`
const trial: [string, string] = ['Try it with your own calendar', `Set up your page, share the link and take real bookings. It’s free for 14 days, then ${price}.`]

export const bookingPage: SitePage = {
  path: '/products/booking',
  title: 'Online Booking Page for Small Businesses',
  description: `A booking page with your own photos, colours and logo. Google Calendar and Outlook sync, website embeds, team scheduling and polls. ${featureCount} features in 1 plan.`,
  h1: 'A booking page that looks like your business',
  lede: 'Share a link or put booking on your website. Clients see the times you’re free, pick one, and you both get a calendar invite.',
  label: 'Booking',
  kind: 'product',
  product: 'booking',
  directory: true,
  related: ['/products/booking/page-design', '/products/booking/website-embeds', '/products/booking/ai-assistants', '/calendly-alternative', '/pricing'],
  faq: [
    ['Do my clients need an account?', 'No. They open your link, choose a time and enter their details.'],
    ['Which calendars does it work with?', 'Google Calendar and Outlook. You can connect more than one account and choose which calendars are checked for conflicts.'],
    ['Can someone book a time when I’m busy?', 'Times that clash with the calendars you chose to check are not offered. You can also block breaks, days off and short-notice bookings.'],
    ['What if my client lives in another time zone?', 'They see your free times in their own time zone, and can switch to another one.'],
    ['Can clients move or cancel a meeting themselves?', 'Yes, from the link in their email. You both get an updated invite, and the old time is free again.'],
    ['Can I have different kinds of meetings?', 'Yes, as many as you like. Each has its own link, length, place, questions and rules.'],
    ['Can I use it with a team?', 'Yes. You pay per person. Teams can take turns hosting, or meet a client together, and have their own booking page.'],
    ['Does it make video call links?', 'It makes a new Google Meet link for each booking once Google Calendar is connected. For any other video tool, add your own fixed link.'],
    ['Can I take payment when someone books?', 'No. If you need clients to pay at the moment of booking, pick a tool that offers it, such as Acuity Scheduling or Calendly’s paid plans.'],
    ['Is there a free plan?', 'No. There is a 14-day free trial, and you add a card when you sign up. We email you 3 days before it ends.'],
    ['Can I get my data out?', 'Yes. Download your profile, bookings, guest details and settings in one file, any time.'],
  ],
  closing: trial,
  body: (c) => [
    section('How online booking works', steps(
      '<strong>Connect your calendar.</strong> Google Calendar or Outlook. Times when you’re busy are never offered.',
      '<strong>Set up a meeting.</strong> Choose its length, place, questions, breaks between calls and how much notice you need.',
      '<strong>Share it.</strong> Send the link, or copy the embed code for your website.',
      '<strong>Meet.</strong> You and your guest get a calendar invite. Your guest gets a reminder a day before and an hour before.',
    )),
    tour(
      stop(bookingScenes.paint, 'Make the page your own',
        p(`Start with one of ${LOOK_PRESETS.length} designs. Add your logo and a welcome line, pick from ${LOOK_FONTS.length} fonts, and set your colours. You can also put your own photo or video behind the page.`,
          'A photographer can show their work and a coach can show their face, so a new client knows they’re in the right place.',
          `${a('/products/booking/page-design', `See all ${LOOK_PRESETS.length} booking page designs`)}.`)),
      stop(bookingScenes.embed, 'Take bookings on your website',
        p('Show the calendar inside a page, open it from a button or a text link, or keep it in the corner like a chat window. Clients book without leaving your site.',
          'You pick a style in the dashboard, see a preview with your real page and copy the code.',
          `${a('/products/booking/website-embeds', 'See every style and how to add it')}.`)),
      stop(bookingScenes.hours, 'Decide when people can book you', list(
        '<strong>Hours:</strong> set your week, and give a meeting its own schedule if it needs one.',
        '<strong>Breaks:</strong> keep up to 4 hours free before or after a meeting.',
        '<strong>Notice:</strong> stop last-minute bookings, with up to 30 days’ notice.',
        '<strong>Limits:</strong> cap the number of meetings a day and how far ahead people can book.',
        '<strong>Days off:</strong> close a single date or change its hours.',
      )),
    ),
    c.banner(...trial),
    tour(
      stop(bookingScenes.team, 'Share meetings across a team',
        p('With round robin, new bookings go to your teammates in turn, and you can give someone a bigger or smaller share. For a call that needs several of you, clients only see times when every required host is free.',
          'Your team gets its own booking page and its own look. Admins can set each member’s hours, and add or remove a co-host after a meeting is booked.')),
      stop(bookingScenes.poll, 'Find a time for a group',
        p('Send a poll with up to 40 times. Up to 100 people can vote without an account. You mark who must attend, pick the winning time and everyone gets an invite.',
          `If polls are what you came for, compare ${a('/compare/when2meet-alternative', 'When2meet and other poll tools')} or ${a('/compare/doodle-alternative', 'Doodle and its alternatives')}.`)),
      stop(bookingScenes.assistant, 'Run your bookings from Claude or ChatGPT',
        p('Connect your AI assistant and ask what’s on this week. If you allow changes, it can book, move or cancel a meeting, close a day or update your booking page.',
          `${a('/products/booking/ai-assistants', 'See what you can ask')}.`)),
    ),
    section('Who uses a page like this', table('Examples by kind of work', ['Your work', 'A way to set it up'], [
      [a('/solutions/consultants', 'Freelancer or consultant'), 'A 30-minute intro call with 3 questions, a day’s notice and a break after each call'],
      [a('/solutions/coaches', 'Coach'), 'A link for new clients and a longer one for current clients, with your photo behind both'],
      [a('/solutions/agencies', 'Studio or agency'), 'A team page where project calls need the designer and the project lead'],
      [a('/solutions/startups', 'Startup'), '1 demo link that the founders share, and interviews when the whole panel is free'],
      [a('/solutions/recruiters', 'Recruiting firm'), 'First interviews shared across the team with round robin'],
      [a('/solutions/photographers', 'Photographer'), 'Planning calls and studio visits, with your own work behind the calendar'],
    ]), p('These are examples written by us, not customer stories.')),
  ].join('\n'),
  more: (c) => [
    section('How it compares', table('Booking tools compared', ['', featured(c.brand), 'Calendly', 'Cal.com', 'Acuity Scheduling'], [
      ['Free plan', 'No. 14-day trial', '1 meeting type, 1 calendar', 'Yes, for 1 person', 'No. 7-day trial'],
      ['First paid plan', `€${prices.monthly} a month or €${prices.yearly} a year, VAT included`, '$12 a month, or $10 billed yearly', '$16 a month, or $12 billed yearly', '$20 a month, or $16 billed yearly'],
      ['Round robin', 'Yes', 'From Teams', 'From Teams', 'Not on the pages we read'],
      ['Photo or video background', 'Yes', 'Not on the pages we read', 'Not on the pages we read', 'Not on the pages we read'],
      ['Payment at booking', 'No', 'From Standard', 'Yes', 'Yes'],
    ]), p(`Prices are per person, except Acuity’s, which is for 1 calendar. Read more about ${a('/calendly-alternative', 'Calendly')}, ${a('/compare/cal-com-alternative', 'Cal.com')} and ${a('/compare/acuity-alternative', 'Acuity')}.`)),
    section('What it doesn’t do', list(
      'No free plan. After the 14-day trial, bookings need a paid plan.',
      'No payment at the time of booking.',
      'No built-in Zoom or Microsoft Teams connection. You can add your own fixed video link. Google Meet links are made for you.',
      'Reminders go out by email, not by text message.',
    )),
  ].join('\n'),
  sources: [
    ['Calendly pricing', 'https://calendly.com/pricing'],
    ['Cal.com pricing', 'https://cal.com/pricing'],
    ['Acuity Scheduling pricing', 'https://acuityscheduling.com/pricing'],
  ],
}

const looks = () => `<style>${lookTilesCss()}</style>
<ul class="st-looks">${LOOK_PRESETS.map((look) => `<li><span class="pu-lt st-look" aria-hidden="true"><span class="pu-lt-art pu-lt-art-${look.id}"><i></i><i></i><i></i></span><span class="pu-lt-mock pu-lt-mock-${look.id}"><span class="pu-lt-h">Aa</span><span class="pu-lt-l"></span><span class="pu-lt-l"></span><span class="pu-lt-b"></span></span></span>${escapeHtml(look.name)}</li>`).join('')}</ul>`

const fontName = (id: string) => LOOK_FONTS.find((font) => font.id === id)?.name ?? ''
const codeBlock = (code: string) => `<pre><code>${escapeHtml(code)}</code></pre>`

export const bookingCapabilities: SitePage[] = [
  {
    path: '/products/booking/page-design',
    title: `Booking Page Design: ${LOOK_PRESETS.length} Examples to Start From`,
    description: `See ${LOOK_PRESETS.length} booking page designs. Pick one, then change the font, colours and logo, or use your own photo or video as the background.`,
    h1: 'Booking page design',
    lede: `${LOOK_PRESETS.length} designs to start from. Change the font, colours and corners, add your logo, or put your own photo or video behind the page.`,
    label: 'Booking page design',
    kind: 'capability',
    product: 'booking',
    css: ['site-lessons.css'],
    js: ['site-lessons.js'],
    related: ['/products/booking/website-embeds', '/products/booking', '/calendly-alternative'],
    faq: [
      ['Do I need to know design or code?', 'No. You choose a design and change it in Settings. A preview shows your page before you save.'],
      ['Can I use my own photo or video?', 'Yes. Upload your own, or pick one from the library.'],
      ['Can I use my brand’s own font?', `Not a font file of your own. You choose from ${LOOK_FONTS.length} fonts.`],
      ['Can each meeting have its own design?', 'The design belongs to your whole page. A meeting type can have its own logo. A team has its own design, separate from yours.'],
      ['Can I change the design later?', 'Yes, at any time. Your links stay the same.'],
      ['Does the page say Daybound on it?', 'Yes, there is a small “Scheduling by Daybound” line.'],
    ],
    closing: ['See your own page in one of these', `Pick a design, add your logo and share the link. It’s free for 14 days, then ${price}.`],
    body: (c) => [
      section(`The ${LOOK_PRESETS.length} booking page designs`, looks()),
      section('Every design, described',
        `<div class="ls-index"><div class="ls-filter" hidden>
          <input type="search" aria-label="Search designs and fonts" placeholder="Search designs and fonts">
          <div class="ls-palette" role="group" aria-label="Card colour">
            <label><input type="radio" name="palette" value="all" checked><span>All</span></label>
            <label><input type="radio" name="palette" value="light"><span>Light</span></label>
            <label><input type="radio" name="palette" value="dark"><span>Dark</span></label>
          </div>
          <output aria-live="polite"></output>
        </div>`,
        table('Designs and their fonts', ['Design', 'What it looks like', 'Font'],
          LOOK_PRESETS.map((look) => [
            `<span class="ls-print" data-look="${look.id}" data-palette="${look.scheme}">
              <span class="pu-lt" aria-hidden="true"><span class="pu-lt-art pu-lt-art-${look.id}"><i></i><i></i><i></i></span></span>${escapeHtml(look.name)}
            </span>`,
            escapeHtml(look.tagline),
            `<span class="ls-type pu-lt-mock-${look.id}"><span class="pu-lt-h">${escapeHtml(fontName(look.font))}</span></span>`,
          ])),
        '</div>',
        p('The font is only where a design starts. You can switch to another one.')),
      section('What you can change', table('Design options', ['Part', 'Your options'], [
        ['Background', 'A ready-made design, a photo or video from the library, or your own photo or video'],
        ['Font', LOOK_FONTS.map((font) => escapeHtml(font.name)).join(', ')],
        ['Colours', 'Your accent colour and background colour'],
        ['Corners', 'Sharp, soft or round'],
        ['Logo', 'One for your page, and a different one for each meeting if you like'],
        ['Words', 'A headline and a welcome line'],
        ['You', 'Your photo, name, job title, company and a link to your website'],
      ])),
      section('How to design your booking page', steps(
        'Open Settings and choose a design. The preview shows it on your own page.',
        'Set your accent colour to the main colour of your website.',
        'Pick the font closest to the one you already use.',
        'Add your logo and photo, then write a headline and 1 welcome line.',
        'Save, and open your link on a phone to see what clients see.',
      )),
      c.banner('Start from a design you like', 'Setting up a page takes a calendar, a logo and a few choices. The first 14 days are free.'),
      section('Which design fits your work?', table('Starting points', ['You want', 'Try'], [
        ['Something quiet', 'Sunrise, Dune or Mist'],
        ['A dark page', 'Midnight, Zigzag or Eclipse'],
        ['Strong colour', 'Prism, Bloom or Vinyl'],
        ['A technical feel', 'Blueprint or Midnight'],
        ['Your own work on show', 'Your own photo or video as the background'],
      ]), p('These are our suggestions. Every design works for every kind of business.')),
      section('Tips for a page people book from', list(
        '<strong>Match your website.</strong> Use the same logo, font and main colour, so the step from your site to your booking page feels like one place.',
        '<strong>Show your face or your work.</strong> A photo tells a new client they’re in the right spot.',
        '<strong>Keep the calendar easy to read.</strong> On a busy photo, pick a calmer image or a design with a solid card.',
        '<strong>Name the meeting plainly.</strong> “30-minute intro call” says more than “Discovery session”.',
        '<strong>Say what happens on the call.</strong> 1 or 2 sentences are enough.',
        '<strong>Offer few choices.</strong> If you have many meeting types, link to the one each client needs.',
      )),
      section('Words you can copy', '<div class="ls-words">', table('Sample headlines and welcome lines', ['Your work', 'Headline', 'Welcome line'], [
        ['Coach', 'Let’s find out if we’re a fit', 'Pick a time for a free 20-minute call. Bring 1 thing you’d like to change.'],
        ['Designer', 'Tell me about your project', 'We’ll talk about what you need, your deadline and your budget.'],
        ['Consultant', 'Book a first call', '30 minutes to look at your question. You’ll leave with a next step.'],
        ['Startup founder', 'See the product', '30 minutes with a founder. Tell us what you use today, and we’ll show you the parts that matter.'],
      ]), '</div>'),
      section('The same design on your website', p(`When you ${a('/products/booking/website-embeds', 'put booking on your own site')}, you can keep this design or give the embed its own colours.`)),
    ].join('\n'),
  },
  {
    path: '/products/booking/website-embeds',
    title: 'Add a Booking Widget to Your Website',
    description: 'Put online booking on your website: inside a page, in a pop-up, as a floating button or as a corner panel. Copy the code and paste it into your site.',
    h1: 'Put booking on your own website',
    lede: 'Add a booking widget and clients can book without leaving your site. Pick a style, copy 1 piece of code and paste it where you want it.',
    label: 'Website embeds',
    kind: 'capability',
    product: 'booking',
    css: ['site-lessons.css'],
    js: ['site-lessons.js'],
    related: ['/products/booking/page-design', '/products/booking', '/pricing'],
    faq: [
      ['Does it work with my website builder?', 'It works wherever you can paste your own HTML code. Some builders only allow that on paid plans. If yours blocks scripts, use the plain iframe.'],
      ['Do I need a developer?', 'No, if you can edit your site and paste code into it. You don’t have to change the code.'],
      ['Can I show all my meetings in 1 embed?', 'Yes. Embed 1 meeting type, or your page with all of them.'],
      ['Can I change the colours to match my site?', 'Yes. You choose the button text and colour, the side of the screen, and light or dark. The booking page can have its own colours in the embed.'],
      ['Do I have to paste the code again when I change a meeting?', 'No. The embed loads your live booking page, so new hours and questions show up by themselves. Copy the code again if you want a different style, button text or button colour, or if you change the meeting’s link.'],
      ['Can I use it on more than 1 page?', 'Yes. Paste it on as many pages as you like, and use a different meeting on each if you want.'],
      ['Does it work on phones?', 'Yes. The calendar fits the width of the page it sits in.'],
      ['Can clients pay in the widget?', 'No. Daybound doesn’t take payment when someone books.'],
    ],
    closing: ['Get your own code', `Connect your calendar, set up a meeting and copy the code for your site. It’s free for 14 days, then ${price}.`],
    body: (c) => [
      p(`You can ${a('/#embeds', 'try the embeds on our homepage')}. Nothing you click there books a real meeting.`),
      section('Which booking widget to use', table('Embed styles', ['Style', 'Good for'],
        EMBED_STYLES.map((style) => [EMBED_STYLE_LABELS[style].name, EMBED_STYLE_LABELS[style].help]))),
      section('Where to put it on your site', table('A style for each page', ['Page', 'Style', 'Why'], [
        ['Contact page', 'Inline', 'People came to get in touch, so show the times straight away'],
        ['Services or prices', 'Pop-up button', 'The button sits next to the service it belongs to'],
        ['Blog post or bio', 'Pop-up text link', 'It reads as part of the sentence'],
        ['Long homepage', 'Floating button', 'Booking stays in reach while people scroll'],
        ['Every page', 'Chat-style launcher', 'Visitors see who they’ll meet before they choose a time'],
      ])),
      section('How to add it', steps(
        'Open a meeting in your dashboard and choose “Embed on your website”.',
        'Pick a style. The preview shows the real page.',
        'Set the text, colour and side of the screen, if the style has them.',
        'Copy the code.',
        'Paste it into your site, in an HTML or “custom code” block, and publish.',
        'Open the page and make a test booking. You can cancel it from the email.',
      )),
      c.banner('Put your calendar on your site today', 'Sign up, connect Google Calendar or Outlook, and copy your code. The first 14 days are free.'),
      section('Steps for your website builder',
        '<div class="ls-builders">',
        builder('WordPress.com', p('Add a <strong>Custom HTML</strong> block to the page, choose “Edit HTML” and paste the code. WordPress.com says widgets like this need a paid plan with hosting features activated.'), true),
        builder('Wix', p('For a calendar inside a page, open Add Elements, choose <strong>Embed Code</strong>, then <strong>Embed HTML</strong>, and paste it under “Enter Code”.', 'For a floating button on every page, go to Settings, then <strong>Custom Code</strong>, and add the code to all pages. Your site has to be published with its own domain first.')),
        builder('Squarespace', p('Add a <strong>Code</strong> block, set it to HTML and paste the code. For a floating button on every page, paste it into the footer field under <strong>Code Injection</strong>. Squarespace offers both on its Core, Plus and Advanced plans.')),
        builder('Another builder, or your own site', p('Look for a block called “HTML”, “embed” or “custom code”. On a site you code yourself, paste it into the page where the calendar should appear.')),
        '</div>'),
      section('What the code looks like',
        example('inline', 'This one shows the calendar inside a page. Yours will have your own link.', c.baseUrl),
        example('button', 'This one is a button that opens booking over the page:', c.baseUrl),
        example('badge', 'And this one keeps a button in the corner of every page:', c.baseUrl)),
      section('If it doesn’t show up', list(
        '<strong>You see the code as text.</strong> It was pasted into a normal text block. Use an HTML block.',
        '<strong>Nothing appears.</strong> Your builder may block scripts, or only run them on the published site. Publish the page and look again, or use the plain iframe.',
        '<strong>The calendar is cut off.</strong> The block around it has a fixed height. Make it taller.',
        '<strong>There are no free times.</strong> Check your working hours and how far ahead people can book.',
      )),
      section('A link or a widget?', p(
        'A link is enough for emails, messages and social profiles. A widget helps when people are already on your website, because they can book on the page they’re reading. You can use both, and they share the same free times.',
      )),
      section('Make it match your site', p(`The embed can follow ${a('/products/booking/page-design', 'your booking page’s design')} or have its own accent and background colour. You can also hide the meeting details if your page already explains them.`)),
    ].join('\n'),
    sources: [
      ['WordPress.com: Custom HTML block', 'https://wordpress.com/support/wordpress-editor/blocks/custom-html-block/'],
      ['Wix: embedding a site or a widget', 'https://support.wix.com/en/article/wix-editor-embedding-a-site-or-a-widget'],
      ['Wix: embedding custom code', 'https://support.wix.com/en/article/embedding-custom-code-on-your-site'],
      ['Squarespace: code blocks', 'https://support.squarespace.com/hc/en-us/articles/206543167-Code-blocks'],
      ['Squarespace: code injection', 'https://support.squarespace.com/hc/en-us/articles/205815908-Using-code-injection'],
    ],
  },
  {
    path: '/products/booking/ai-assistants',
    title: 'Book Meetings With Claude or ChatGPT',
    description: 'Connect Daybound to Claude, ChatGPT or another AI assistant through MCP. Ask what’s free, then book, move or cancel meetings with your permission.',
    h1: 'Let your AI assistant handle bookings',
    lede: 'Connect Claude, ChatGPT or another assistant. Ask about your bookings, or let it book, move and cancel meetings for you.',
    label: 'AI assistants',
    kind: 'capability',
    product: 'booking',
    css: ['site-lessons.css'],
    js: ['site-lessons.js'],
    related: ['/products/booking', '/products/booking/website-embeds', '/calendly-alternative'],
    faq: [
      ['What is MCP?', 'The Model Context Protocol, a shared standard that lets AI assistants use other apps. Daybound has its own MCP connection.'],
      ['Which assistants work?', 'Claude, ChatGPT and any other assistant that can add an MCP connection. Whether you can add one may depend on your plan with that company.'],
      ['Can it do something I can’t undo?', 'It can’t delete meeting types, schedules, teams or your account, and it can’t remove teammates. It can cancel a booking if you allow changes, and a cancelled booking has to be booked again.'],
      ['Do my guests notice?', 'They get the same emails and calendar invites as when you make the change yourself.'],
      ['Can it book a time when I’m busy?', 'No. It can only book times your booking page would offer.'],
      ['Which AI company sees my data?', 'The one whose assistant you connect. What it reads from Daybound is handled under that company’s terms.'],
      ['Does it cost extra?', 'Not from us. It’s part of the plan. Your assistant may need a paid plan of its own.'],
      ['Can my clients book me through their own assistant?', 'Not through this connection. It’s for you and your account. Clients use your booking page.'],
    ],
    closing: ['Give your assistant a calendar it can use', `Connect it in 3 steps and ask what’s on this week. It’s free for 14 days, then ${price}.`],
    body: (c) => [
      section('What a conversation looks like',
        `<div class="ls-chat">
          <button type="button" class="ls-replay" hidden>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" aria-hidden="true"><path d="M3 4v6h6M3 10a9 9 0 1 1 1 7"/></svg>
            <span>Replay</span>
          </button>
          <div class="ls-turns">`,
        p('<strong>You:</strong> What’s on tomorrow?',
          '<strong>Assistant:</strong> You have 2 meetings. An intro call with Leo at 10:00, and a project review with Maya at 14:00.',
          '<strong>You:</strong> Move Maya to Thursday, same time if it’s free.',
          '<strong>Assistant:</strong> Thursday at 14:00 is free. Shall I move it?',
          '<strong>You:</strong> Yes. And I’m off on Friday.',
          '<strong>Assistant:</strong> Done. Maya’s call is on Thursday at 14:00, and she’ll get the new invite by email. Friday is closed for bookings.'),
        '</div></div>',
        p('This is a sample written by us. An assistant words its own answers.')),
      section('What you can ask', '<div class="ls-prompts">', table('Example requests', ['You say', 'What the assistant does'], [
        ['“When is my next call with Leo?”', 'Looks through your upcoming bookings'],
        ['“What did Leo answer to my questions?”', 'Opens the booking and reads the answers'],
        ['“What’s free on Thursday afternoon?”', 'Reads the open times for a meeting type'],
        ['“Book Maya for an intro call on Monday at 10.”', 'Checks the time, then books it. It needs Maya’s name and email address'],
        ['“Move my call with Maya to 3 pm.”', 'Checks that the time is free, then moves the booking. Maya gets the new invite by email'],
        ['“I’m off on Friday.”', 'Closes that day in your schedule'],
        ['“Only take calls in the morning from now on.”', 'Changes your weekly hours'],
        ['“Make a 45-minute meeting called Project review.”', 'Creates a new meeting type with its own link'],
        ['“Use the Aurora design on my page.”', 'Changes your booking page'],
      ]), '</div>'),
      section('Everything it can do', table('Actions', ['Part', 'Read only', 'Read and change'], [
        ['Bookings', 'List bookings, open 1 booking', 'Book, move and cancel'],
        ['Meeting types', 'List them with their settings, see free times', 'Create, change, switch on or off'],
        ['Hours', 'See your schedules and days off', 'Change weekly hours, set a day off or special hours'],
        ['Booking page', 'See the design and the options', 'Change the design, colours, font and words'],
        ['Profile', 'See your profile', 'Update it'],
      ])),
      c.banner('Ask your assistant about your own week', 'Connect it to your booking page and calendar. The first 14 days are free.'),
      section('You decide what it may do', list(
        '<strong>Read only:</strong> it sees your bookings and settings.',
        '<strong>Read and change:</strong> it can also book, move, cancel and update settings.',
        'It can never do more than you can do in your own dashboard.',
        'You can disconnect it at any time, under API keys, then Connected apps.',
      )),
      section('Connect Claude or ChatGPT', steps(
        'In your assistant, add a custom connector.',
        `Paste this address: <strong class="ls-address">${escapeHtml(c.baseUrl)}/mcp</strong>`,
        `Sign in to ${c.brand} and choose what it may do.`,
      ), p('Then ask “What are my next bookings?” to check that it works.', `The ${a('/docs/mcp', 'MCP guide')} lists every action and has the steps for Claude Code and API keys.`)),
      section('Good habits', list(
        'Start with read only. Allow changes once you trust how your assistant works.',
        'Say the date and the meeting type. “Tuesday the 12th, intro call” leaves less to guess than “next week”.',
        'Ask it to check with you before it cancels anything.',
      )),
      section('For developers', p(`The same bookings and free times are available through the ${a('/docs/api', 'REST API')}, with keys that only read or also make changes. Webhooks tell your app when a meeting is booked, moved or cancelled.`)),
    ].join('\n'),
  },
]

function builder(name: string, instructions: string, open = false): string {
  return `<details${open ? ' open' : ''}><summary><h3>${name}</h3></summary>${instructions}</details>`
}

function example(style: 'inline' | 'button' | 'badge', introduction: string, baseUrl: string): string {
  const options = style === 'inline' ? DEFAULT_SNIPPET_OPTIONS : { ...DEFAULT_SNIPPET_OPTIONS, style, text: 'Book a call' }
  const code = embedSnippet(baseUrl, '/your-name/intro-call', options)
  return `<div class="ls-example">${p(introduction)}
    <div class="ls-snippet"><div class="ls-caption">${EMBED_STYLE_LABELS[style].name}</div>${codeBlock(code)}</div>
  </div>`
}
