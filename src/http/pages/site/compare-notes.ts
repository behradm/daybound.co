import { a, featured, list, p, section, table } from './blocks.js'
import type { SitePage } from './types.js'

const granola: [string, string] = ['Granola pricing', 'https://www.granola.ai/pricing']
const granolaSecurity: [string, string] = ['Granola security', 'https://www.granola.ai/security']
const otter: [string, string] = ['Otter pricing', 'https://otter.ai/pricing']
const jamie: [string, string] = ['Jamie pricing', 'https://www.meetjamie.ai/pricing']
const krisp: [string, string] = ['Krisp pricing', 'https://krisp.ai/pricing/']
const krispSecurity: [string, string] = ['Krisp meeting assistant security', 'https://krisp.ai/security-for-ai-meeting-assistant/']
const meetily: [string, string] = ['Meetily pricing', 'https://meetily.ai/pricing']
const macwhisper: [string, string] = ['MacWhisper', 'https://www.macwhisper.com/']
const fathom: [string, string] = ['Fathom pricing', 'https://www.fathom.ai/pricing']
const fireflies: [string, string] = ['Fireflies pricing', 'https://fireflies.ai/pricing']

const ourRow = (brand: string) => [
  featured(a('/products/note-taker', brand)), 'No', 'On your Mac', 'Mac with Apple silicon',
]

export const notesComparisons: SitePage[] = [
  {
    path: '/compare/granola-alternatives',
    title: 'Granola AI Alternatives Without a Bot',
    description: 'Compare Granola alternatives for bot-free meeting notes: where each app transcribes, what the free plan includes, and what it costs per month.',
    h1: 'Granola alternatives for bot-free notes',
    lede: 'Granola takes notes without a bot, but sends call audio to cloud services to transcribe it. These apps also work without a bot, and some keep the audio on your computer.',
    label: 'Granola alternatives',
    kind: 'compare',
    product: 'notes',
    withLaunch: true,
    related: ['/products/note-taker', '/products/note-taker/private-mac-transcription', '/compare/otter-ai-alternatives'],
    closing: ['Notes made on your own Mac', 'No bot in the call, and no audio sent to a cloud service.'],
    faq: [
      ['Does Granola record audio?', 'On Mac and Windows it transcribes in real time and says it doesn’t store the audio. On phones the audio is kept for a short time until it’s transcribed.'],
      ['Is Granola free?', 'It has a free plan. You can take as many notes as you like and see the last 30 days of them.'],
      ['Which alternatives work offline?', 'Meetily and MacWhisper can transcribe offline with models on your computer. Daybound’s note taker is built the same way.'],
    ],
    sources: [granola, granolaSecurity, ['Granola privacy policy', 'https://docs.granola.ai/help-center/policies/privacy-policy'], meetily, macwhisper, jamie, ['Jamie privacy policy', 'https://www.meetjamie.ai/privacy-policy'], krisp, krispSecurity],
    body: (c) => [
      section('The options side by side', table('Granola and its alternatives', ['App', 'Bot in the call', 'Where it transcribes', 'Works on'], [
        ['Granola', 'No', 'Cloud services', 'Mac, Windows, iPhone, Android'],
        ourRow(c.brand),
        ['Meetily', 'No', 'On your computer by default', 'Mac, Windows, Linux, iPhone'],
        ['MacWhisper', 'No', 'On your Mac, cloud optional', 'Mac, plus an iPhone and iPad app'],
        ['Jamie', 'No', 'Cloud services', 'Mac, Windows, iPhone, Android, web'],
        ['Krisp', 'Optional', 'On your computer for English on desktop, cloud for other languages', 'Mac, Windows, iPhone, Android, web'],
      ])),
      section('What they cost', table('Prices', ['App', 'Free plan', 'First paid plan'], [
        ['Granola', 'Unlimited notes, last 30 days visible', '$14 per person a month'],
        ['Meetily', 'Free, open source edition', '$10 per person a month, billed yearly'],
        ['MacWhisper', 'Free version with fewer features', '€64 once'],
        ['Jamie', '10 meetings a month, 30 minutes each', '€25 a month, or €21 billed yearly'],
        ['Krisp', '7-day trial', '$8 per person a month, billed yearly'],
      ])),
      section('Which one fits you',
        '<h3>Stay with Granola</h3>', p('It works on Mac, Windows and phones, and its free plan has no limit on the number of notes. If cloud transcription is fine for you, there may be no reason to switch.'),
        '<h3>Pick Meetily</h3>', p('You want an app that runs on your own computer and whose free edition is open source. It also covers Windows and Linux.'),
        '<h3>Pick MacWhisper</h3>', p('You mostly transcribe files on a Mac and prefer to pay once. Its automatic meeting recording is still in beta.'),
        '<h3>Pick Jamie or Krisp</h3>', p('Jamie says it keeps its data in Europe. Krisp transcribes English on your computer, and stores what you save in its cloud.'),
        `<h3>Pick ${c.brand}</h3>`, p('You use a recent Mac and want the audio, transcript and summary made on it. It has no Windows or phone app.')),
      section('Questions to ask before you switch', list(
        'Where does the audio go, and is it kept?',
        'Does the company train its own AI on your meetings? Granola does with de-identified data, and you can opt out.',
        'Can you get your old notes out?',
        'Does it run on every device you take calls on?',
      )),
    ].join('\n'),
  },
  {
    path: '/compare/otter-ai-alternatives',
    title: 'Otter AI Alternatives: Bot or No Bot',
    description: 'Compare Otter.ai alternatives by what matters in a call: whether a bot joins, where your audio is processed, free plan limits and the monthly price.',
    h1: 'Otter.ai alternatives, with or without a bot',
    lede: 'Otter’s free plan stops at 300 minutes a month and 30 minutes per conversation. Here is what other note takers allow, and how each one joins your calls.',
    label: 'Otter.ai alternatives',
    kind: 'compare',
    product: 'notes',
    withLaunch: true,
    related: ['/products/note-taker', '/compare/granola-alternatives', '/products/note-taker/private-mac-transcription', '/products/note-taker/in-person-meetings'],
    closing: ['Notes made on your own Mac', 'No bot in the call. The audio, transcript and summary stay on your computer.'],
    faq: [
      ['Does Otter need a bot?', 'No. It can send a note taker to the meeting, or record without a bot on the desktop, in Chrome or on a phone.'],
      ['Which alternative has the most generous free plan?', 'Fathom lists unlimited recordings and transcripts on its free plan, with 5 advanced or customised summaries a month.'],
      ['Which one works without internet?', 'Otter needs a connection. Meetily can transcribe and sum up offline, and Daybound’s note taker is built to do that on a Mac.'],
    ],
    sources: [otter, ['Otter: AI note takers for in-person meetings', 'https://otter.ai/blog/ai-notetaker-for-in-person-meetings'], ['Otter privacy policy', 'https://otter.ai/privacy-policy'], fathom, ['Fathom privacy', 'https://www.fathom.ai/privacy'], ['Fireflies privacy policy', 'https://fireflies.ai/privacy-policy'], ['Fathom transcription', 'https://www.fathom.ai/features/ai-transcription'], fireflies, ['Fireflies free plan', 'https://guide.fireflies.ai/articles/6176608577-learn-about-fireflies-free-plan-features'], granola, meetily],
    body: (c) => [
      section('Bot or no bot', table('How each app captures a call', ['App', 'Bot in the call', 'Free plan', 'First paid plan'], [
        ['Otter', 'Optional', '300 minutes a month, 30 minutes per conversation', '$16.99 a month, or $8.33 billed yearly'],
        [featured(a('/products/note-taker', c.brand)), 'No', a('/pricing', 'See pricing'), a('/pricing', 'See pricing')],
        ['Fathom', 'Optional. Bot-free is in beta', 'Unlimited recordings and transcripts', '$20 a month, or $16 billed yearly'],
        ['Fireflies', 'Optional', '400 minutes of storage per team', '$18 a month, or $10 billed yearly'],
        ['Granola', 'No', 'Unlimited notes, last 30 days visible', '$14 a month'],
        ['Meetily', 'No', 'Free, open source edition', '$10 a month, billed yearly'],
      ]), p('Prices are per person. Sales and short offers are left out.')),
      section('What happens to your audio', list(
        '<strong>Otter</strong> stores recordings in its cloud, and trains its own AI on de-identified recordings and on transcripts.',
        '<strong>Fathom</strong> stores recordings and runs in the United States. It trains its own AI on de-identified data unless you opt out.',
        '<strong>Fireflies</strong> stores recordings and says it doesn’t use personal information to train AI.',
        '<strong>Granola</strong> transcribes in the cloud and doesn’t store the audio on desktop.',
        `<strong>Meetily and ${c.brand}</strong> transcribe on your own computer.`,
      )),
      section('When Otter is still the better choice', p(
        'Otter works in the browser, on phones, on Windows and on Mac, and you can play back recordings anywhere. If you share transcripts with a team or work across devices, an app that keeps everything on 1 Mac will feel limiting.',
      )),
      section(`When ${c.brand} fits better`, p(
        `You take calls on a Mac, you don’t want a bot in the room, and the recording shouldn’t go to another company. Read ${a('/products/note-taker/private-mac-transcription', 'how transcribing on your Mac works')} and what still goes online.`,
      )),
    ].join('\n'),
  },
]
