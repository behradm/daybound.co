import type { FeatureGroup } from '../homepage/features.js'

/**
 * What the 2 upcoming products can do, in the same shape as the booking list.
 * Signing was read from the code of pt17, the note taker from the app of pt22.
 * Leave out anything the first version can't do: links to shared notes, the
 * phone app and Windows aren't ready.
 */
export const signingFeatures: FeatureGroup[] = [
  {
    id: 'prepare',
    print: 'page',
    title: 'Prepare a contract',
    features: [
      { id: 'contract-pdfs', title: 'Several PDFs in 1 contract', copy: 'Put up to 5 PDFs in 1 contract, up to 10 MB each. Everyone signs the whole set in one go.' },
      { id: 'contract-fields', title: 'Fields for each signer', copy: 'Place signatures, initials, text, numbers, checkboxes, choices and dropdowns, and say who fills in which. Dates, names and email addresses fill in by themselves.' },
      { id: 'recipients', title: 'Signers, approvers and copies', copy: 'Add up to 25 people, including yourself. Approvers say yes without signing. People on copy only get the finished documents.' },
      { id: 'templates', title: 'Templates', copy: 'Set up an NDA or agreement once and leave a spot open for each new client. You can also turn an earlier contract into a template.' },
      { id: 'shared-templates', title: 'Team templates', copy: 'Share a template with your team. Teammates can send it and make their own copy, and only the owner can change the original.' },
    ],
  },
  {
    id: 'send',
    print: 'bookings',
    title: 'Send it',
    features: [
      { id: 'signing', title: 'Send without a booking', copy: 'Upload a PDF or open a template, choose who signs, add a message and check everything before it goes out.' },
      { id: 'scheduled-sends', title: 'Send now or later', copy: 'Send right away, or pick a date and time in your own time zone. You can take a scheduled contract back to change it.' },
      { id: 'signing-order', title: 'Signing order', copy: 'Invite everyone at once or one after another. Each person gets an email when it’s their turn.' },
      { id: 'contract-automation', title: 'Send after a booking', copy: 'Link a template to a meeting type. It goes out after someone books or when the meeting is due to end, with the guest’s name and email filled in.' },
      { id: 'booking-contracts', title: 'Stop it for 1 booking', copy: 'Open a booking to see its contract. Stop a planned send when a guest doesn’t show up, or turn it back on.' },
    ],
  },
  {
    id: 'sign',
    print: 'website',
    title: 'For the person who signs',
    features: [
      { id: 'signature-options', title: 'Type, draw or upload', copy: 'Clients sign on a phone or computer, without an account. They type or draw a signature, or upload a picture of one.' },
      { id: 'signing-access', title: 'Access codes', copy: 'For an extra check, ask for a code you share yourself, or for a one-time code sent to the signer’s email.' },
      { id: 'file-requests', title: 'Files after signing', copy: 'Ask for a PDF, JPG or PNG of up to 10 MB, such as an ID. Only you can open it, and you can see what’s still missing.' },
      { id: 'payment-links', title: 'Payment link', copy: 'Show your own Stripe or PayPal link after signing. The payment happens there, and Daybound doesn’t track it.' },
    ],
  },
  {
    id: 'track',
    print: 'availability',
    title: 'Keep track',
    features: [
      { id: 'contract-reminders', title: 'Reminders and deadlines', copy: 'Set a deadline and how often to remind people. You can also send a reminder yourself.' },
      { id: 'contract-changes', title: 'Corrections and cancelling', copy: 'Correct the name or email of someone who hasn’t signed yet, and their old link stops working. Cancel a contract and say why.' },
      { id: 'contract-history', title: 'Status and history', copy: 'See who opened, signed, approved or declined, and when. Reminders, uploads and changes are in the same timeline.' },
    ],
  },
  {
    id: 'proof',
    print: 'account',
    title: 'Proof and storage',
    features: [
      { id: 'signing-certificate', title: 'Sealed PDF and certificate', copy: 'When everyone is done, each person gets a link to the sealed PDFs and a certificate that says who signed and when.' },
      { id: 'verification', title: 'Check a signed file', copy: 'Choose a PDF on the check page to see whether it’s the unchanged copy. The file itself stays on your device.' },
      { id: 'contract-retention', title: 'Automatic deletion', copy: 'Keep uploaded files for 7, 30, 90 or 365 days. You can also have finished contracts deleted after a time you choose.' },
    ],
  },
  {
    id: 'connect',
    print: 'ai',
    title: 'AI and developer tools',
    features: [
      { id: 'contract-mcp', title: 'Contracts in your AI assistant', copy: 'Ask Claude or ChatGPT who still has to sign. With your permission it can send a template, remind people or cancel a contract.' },
      { id: 'contract-api', title: 'Contracts API', copy: 'Send contracts from your templates with your own software, check their progress and download the sealed PDFs.' },
      { id: 'contract-webhooks', title: 'Webhooks', copy: 'Tell your own app when a contract is sent, completed or declined.' },
    ],
  },
]

export const notesFeatures: FeatureGroup[] = [
  {
    id: 'record',
    print: 'bookings',
    title: 'Record',
    features: [
      { id: 'no-bot', title: 'No bot in the call', copy: 'The app records your microphone and the sound of the call on your Mac. Nothing joins the meeting.' },
      { id: 'auto-record', title: 'Starts by itself', copy: 'For a calendar meeting you accepted that has a call link, recording starts after a 5-second countdown you can cancel. You can turn this off.' },
      { id: 'record-offer', title: 'Offers to take notes', copy: 'When a Zoom, Teams or Google Meet call starts that isn’t in your calendar, a card asks whether to record it.' },
      { id: 'auto-stop', title: 'Asks before it stops', copy: 'When the call seems over, you get 30 seconds to keep going before the recording ends.' },
      { id: 'in-person', title: 'In-person meetings', copy: 'Record a room with 1 microphone. After the meeting the app tells voices apart and labels them Speaker 1, Speaker 2 and so on.' },
      { id: 'upload-audio', title: 'Upload a recording', copy: 'Add an MP3, M4A or WAV file, and get a transcript and summary as you would for a call.' },
    ],
  },
  {
    id: 'transcript',
    print: 'website',
    title: 'Transcript',
    features: [
      { id: 'live-text', title: 'Live transcript', copy: 'Read along while people talk. If your Mac is too slow for that, the transcript is written right after the meeting.' },
      { id: 'languages', title: '99 languages', copy: 'Pick the language of your meetings and the app downloads a speech model for it. Quality differs between languages.' },
      { id: 'mixed-languages', title: 'Several languages in 1 call', copy: 'Choose “Several languages” when people switch. The app listens for the language and follows along.' },
      { id: 'speaker-names', title: 'Names from the call', copy: 'With your permission, the app reads who is speaking from the Zoom, Teams or Google Meet window and adds the name to the transcript.' },
      { id: 'dictionary', title: 'Your own words', copy: 'Add names and terms so they’re spelled your way, and set replacements for words that are often misheard.' },
      { id: 'dictation', title: 'Dictation', copy: 'Press a shortcut and talk. Your words appear where you’re typing, in any app, using the same speech model.' },
    ],
  },
  {
    id: 'summary',
    print: 'page',
    title: 'Summary',
    features: [
      { id: 'your-notes', title: 'Your notes and the AI’s', copy: 'Type while you listen. The summary uses your notes together with the transcript.' },
      { id: 'summary-templates', title: '9 templates', copy: 'General, 1:1, standup, sales call, interview, customer check-in, user research, project planning and retrospective. The app picks one and you can switch.' },
      { id: 'own-templates', title: 'Your own templates', copy: 'Describe in plain words how a summary should look, and when to use it.' },
      { id: 'summary-language', title: 'Summary language', copy: 'Get summaries in the language of the meeting, or always in the one you choose.' },
      { id: 'rewrite', title: 'Write it again', copy: 'Ask for a new version with a note such as “shorter” or “in Spanish”.' },
    ],
  },
  {
    id: 'find',
    print: 'availability',
    title: 'Find things again',
    features: [
      { id: 'ask', title: 'Ask your meetings', copy: 'Ask a question about 1 meeting, a folder or all of them. The answer links to the meetings it came from.' },
      { id: 'note-search', title: 'Search', copy: 'Search titles, notes and transcripts.' },
      { id: 'folders', title: 'Folders', copy: 'Sort meetings by client or project.' },
      { id: 'mac-calendar', title: 'Your Mac’s calendar', copy: 'See upcoming meetings, and let their titles and guests fill in your notes. The app reads your calendars and never changes them.' },
    ],
  },
  {
    id: 'keep',
    print: 'account',
    title: 'Keep and move your notes',
    features: [
      { id: 'copy-notes', title: 'Copy', copy: 'Copy the summary, your notes or the transcript into an email or document.' },
      { id: 'markdown', title: 'A file for each meeting', copy: 'Save a copy of every meeting as a Markdown file, a plain text format, in a folder you choose. It’s updated when the note changes.' },
      { id: 'obsidian', title: 'Obsidian', copy: 'Point that folder at your Obsidian vault, and your meetings are there with their date and guests.' },
      { id: 'backup', title: 'Backup', copy: 'Put meetings, notes, transcripts and saved audio in 1 file, and bring them back from it.' },
      { id: 'granola-import', title: 'Import from Granola', copy: 'Bring in your Granola meetings by signing in, or with the CSV file Granola emails you.' },
    ],
  },
  {
    id: 'private',
    print: 'ai',
    title: 'Privacy and AI',
    features: [
      { id: 'on-your-mac', title: 'Stays on your Mac', copy: 'Recordings, transcripts and notes are made and stored on your computer. The audio is never uploaded.' },
      { id: 'offline', title: 'Works offline', copy: 'Once the models are downloaded, you can record, transcribe and sum up without internet.' },
      { id: 'audio-off', title: 'Don’t keep the audio', copy: 'Turn off saving recordings, and keep only the transcript and notes.' },
      { id: 'own-model', title: 'Choose the AI model', copy: 'Summaries use a model on your Mac. You can switch to Ollama, LM Studio, Claude Code or Codex. With an online AI, the meeting text goes to that company.' },
      { id: 'notes-mcp', title: 'Connect an AI app', copy: 'Let an AI app on your Mac read your meetings. This is off until you turn it on, and making changes is a separate switch.' },
    ],
  },
]
