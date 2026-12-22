import type { Print } from './feature-art.js'

/** Shipped capabilities, grouped by the task a visitor wants to accomplish.
 * Proofs are in dev-docs/evidence/pt7-DBA_Homepage_Features. */
export interface Feature {
  /** Public deep link, shared by the homepage and the feature index. */
  id: string
  title: string
  copy: string
}

export interface FeatureGroup {
  id: Print
  title: string
  features: Feature[]
}

export const featureGroups: FeatureGroup[] = [
  {
    id: 'page',
    title: 'Your booking page',
    features: [
      { id: 'meeting-types', title: 'Meeting types', copy: 'Give each meeting type a link with its own length, description and questions for guests. You can also add a different logo for each one.' },
      { id: 'looks', title: 'Ready-made looks', copy: 'Pick one of 20 designs for your booking page and preview it before you save.' },
      { id: 'branding', title: 'Your brand', copy: 'Add your logo, choose one of 9 fonts, set your accent and background colours and write a welcome line.' },
      { id: 'background', title: 'Photo or video background', copy: 'Put your own photo or video behind your booking page.' },
      { id: 'profile', title: 'Your name and photo', copy: 'Show your photo, name, job title and company, with a link to your website.' },
      { id: 'all-meetings', title: 'One page for all meetings', copy: 'One link lists all your active meeting types, so guests pick the one they need. Teams get one too.' },
      { id: 'time-zones', title: 'Local time zones', copy: 'Guests see your free times in their own time zone and can switch to another.' },
      { id: 'link-previews', title: 'Link previews', copy: 'When you share your link in a chat or on social media, it shows a preview card with your name and the meeting length.' },
    ],
  },
  {
    id: 'contracts',
    title: 'Contracts and signatures',
    features: [
      { id: 'signing', title: 'Send a contract manually', copy: 'Send a contract without a booking. Upload a PDF or use a template, choose who signs, add a personal message and review everything before sending.' },
      { id: 'contract-pdfs', title: 'Multiple PDFs', copy: 'Include up to five PDFs in one contract, up to 10 MB per file. Place fields on each page and send the whole set together.' },
      { id: 'contract-fields', title: 'Fields for each signer', copy: 'Assign signatures, initials, text, numbers, checkboxes, radio buttons or dropdowns to the right person. Choose which answers are required. Dates, names and email addresses fill in automatically.' },
      { id: 'recipients', title: 'Signers, approvers and copies', copy: 'Invite up to 25 people, including yourself. Approvers can review without signing. People on copy get the finished documents.' },
      { id: 'signing-order', title: 'Signing order', copy: 'Invite everyone at once or set an order. Each person gets an email when it’s their turn to sign or approve.' },
      { id: 'templates', title: 'Reusable templates', copy: 'Set up an NDA or agreement once. Keep regular recipients in place and leave a spot for each new client. You can also save a previous contract as a template or copy it to a new draft.' },
      { id: 'shared-templates', title: 'Team templates', copy: 'Share a template with a team. Teammates can use it for individual sends or bookings and make their own copies. Only the owner can edit the original.' },
      { id: 'scheduled-sends', title: 'Send now or later', copy: 'Send immediately or choose a date and time in your time zone. Return a scheduled contract to drafts to make changes before it goes out.' },
      { id: 'contract-automation', title: 'Automatic sends after a booking', copy: 'Connect a template to a meeting type and choose when to send it, right after booking or at the scheduled end of the meeting. The guest’s name and email fill the open spot.' },
      { id: 'booking-contracts', title: 'Exceptions for individual bookings', copy: 'Open a booking to check the contract, stop a planned send if the guest misses the meeting, or turn it back on for that booking.' },
      { id: 'signing-access', title: 'Access codes', copy: 'Clients open a personal email link without a Daybound account. For an extra check, require an access code you share separately or a one-time email code.' },
      { id: 'signature-options', title: 'Electronic signatures', copy: 'On a phone or computer, signers can type, draw or upload a signature. They can review the PDFs, complete their fields and consent to signing electronically, or decline.' },
      { id: 'contract-reminders', title: 'Reminders and deadlines', copy: 'Set a signing deadline and a reminder schedule. You can also send a reminder yourself to anyone who still needs to sign or provide a required file.' },
      { id: 'contract-changes', title: 'Corrections and cancellations', copy: 'Correct the name or email of a recipient who hasn’t finished and replace their old link. Cancel a scheduled or pending contract and explain why.' },
      { id: 'contract-history', title: 'Status and audit trail', copy: 'See who has opened, signed, approved or declined a document. Review the timeline of invitations, reminders, file uploads and changes.' },
      { id: 'signing-certificate', title: 'Sealed PDFs and signing certificate', copy: 'Once everyone has finished, each recipient gets a link to download the sealed PDFs and a signing certificate that records who signed and when.' },
      { id: 'verification', title: 'Verify a signed document', copy: 'Check a PDF against the sealed copy on record. The file stays in your browser. The check page shows who signed and when if the file matches.' },
      { id: 'file-requests', title: 'File uploads after signing', copy: 'Ask for required or optional supporting files, such as a PDF, JPG or PNG up to 10 MB. Track what’s missing separately from signature status. Only the sender can open the uploaded files.' },
      { id: 'contract-retention', title: 'Automatic deletion', copy: 'Choose how long to keep uploads, from 7 to 365 days. Separately, set an automatic deletion period for finished contracts and their signed copies.' },
      { id: 'payment-links', title: 'Payment links', copy: 'Show a Stripe or PayPal link after signing. The payment provider handles the transaction. Daybound doesn’t track payment status.' },
      { id: 'contract-mcp', title: 'Contracts through MCP', copy: 'Ask your AI assistant which signatures or files are missing. With permission it can prepare, send or schedule a template, remind recipients and cancel a pending contract.' },
      { id: 'contract-api', title: 'Contracts REST API', copy: 'List templates, create drafts, send or schedule contracts, check progress and send reminders from your app. You can also cancel pending requests and download sealed PDFs and certificates.' },
      { id: 'contract-webhooks', title: 'Contract webhooks', copy: 'Notify your app when a contract is sent, completed or declined, so it can update the client record automatically.' },
    ],
  },
  {
    id: 'availability',
    title: 'Calendars and availability',
    features: [
      { id: 'calendar-sync', title: 'Calendar sync', copy: 'Connect one or more Google Calendar or Outlook accounts. Choose which calendars to check for conflicts and where to add new bookings.' },
      { id: 'working-hours', title: 'Working hours', copy: 'Set your weekly hours and keep several schedules, picking one per meeting type. Take a day off or change the hours of a single date.' },
      { id: 'booking-rules', title: 'Booking rules', copy: 'Add a buffer before or after meetings and set a minimum notice period. Limit how far ahead guests can book and how many calls you take per day.' },
      { id: 'meeting-places', title: 'Where you meet', copy: 'Meet in person, by phone or with a video link. Choose Google Meet with Google Calendar connected to generate a new link for each booking.' },
    ],
  },
  {
    id: 'website',
    title: 'On your website',
    features: [
      { id: 'inline-embed', title: 'Booking inside your page', copy: 'Show the booking calendar right inside a page of your website.' },
      { id: 'popup-embed', title: 'Pop-up button or text link', copy: 'Open booking in a pop-up from a button or a text link. Write your own wording and pick the button colour.' },
      { id: 'launcher', title: 'Floating button and corner panel', copy: 'Keep a booking button on every page, or a panel that opens in the corner like a chat window. Choose its text, colour and side.' },
      { id: 'embed-code', title: 'Embed code', copy: 'Pick a style in your dashboard, preview it and copy the code. Embed one meeting type or all of them.' },
    ],
  },
  {
    id: 'teams',
    title: 'Teams and groups',
    features: [
      { id: 'team-invites', title: 'Invite your team', copy: 'Teammates join by accepting an email invitation. Admins manage the team and can set each member’s hours.' },
      { id: 'round-robin', title: 'Round robin', copy: 'Take turns hosting new meetings. Adjust each person’s share to suit their workload.' },
      { id: 'collective', title: 'Collective meetings', copy: 'Offer only the times when every required host is free. Optional hosts join when they can.' },
      { id: 'team-page', title: 'Team booking page', copy: 'Your team gets its own page and its own look, separate from each member’s.' },
      { id: 'polls', title: 'Group polls', copy: 'Guests vote on times and places without making an account. Choose who must attend and book the winning time.' },
    ],
  },
  {
    id: 'bookings',
    title: 'Bookings and reminders',
    features: [
      { id: 'emails', title: 'Confirmation emails', copy: 'You and your guest get an email with a calendar invite whenever a meeting is booked, moved or cancelled.' },
      { id: 'reminders', title: 'Reminders', copy: 'Guests get two email reminders, a day and an hour before the meeting.' },
      { id: 'reschedule', title: 'Reschedule or cancel', copy: 'Guests can move or cancel individual bookings from the link in their email. You can do the same from your dashboard.' },
      { id: 'co-hosts', title: 'Change hosts', copy: 'On a team booking, add or remove a co-host after the meeting is booked.' },
      { id: 'digest', title: 'Morning summary', copy: 'On days with confirmed bookings, get your agenda by email at an hour you choose.' },
      { id: 'chat-alerts', title: 'Slack and Telegram', copy: 'Post new, moved and cancelled bookings to a Slack channel or a Telegram chat, for you or your whole team.' },
      { id: 'insights', title: 'Insights', copy: 'See how many meetings were booked, moved or cancelled, for each meeting type.' },
    ],
  },
  {
    id: 'ai',
    title: 'AI and developer tools',
    features: [
      { id: 'mcp', title: 'Connect your AI assistant (MCP)', copy: 'Ask Claude, ChatGPT or another AI assistant about bookings and outstanding signatures. With your permission it can book, move or cancel meetings and change your hours, meeting types and booking page.' },
      { id: 'ai-sign-in', title: 'App permissions', copy: 'Connect by signing in and approving the app, with no key to copy. Choose read only or read and change, and disconnect it any time.' },
      { id: 'api', title: 'API keys and REST API', copy: 'Create API keys that only read, or also book, move and cancel. Use them with bookings, availability, meeting types and contracts.' },
      { id: 'webhooks', title: 'Webhooks', copy: 'Send a notification to your app whenever someone books, moves or cancels a meeting.' },
    ],
  },
  {
    id: 'account',
    title: 'Your account',
    features: [
      { id: 'sign-in', title: 'Passwordless sign-in', copy: 'Sign in with a link sent to your email, or with Google or Microsoft. Add a passkey for next time and sign out of every device at once.' },
      { id: 'export', title: 'Download your data', copy: 'Download your profile, bookings, guest details and settings in one file, any time.' },
      { id: 'delete', title: 'Close your account', copy: 'Delete your account yourself from Settings.' },
      { id: 'open-source', title: 'Open source', copy: 'Daybound’s code is public under the MIT licence, so anyone can check how it works.' },
    ],
  },
]

export const featureCount = featureGroups.reduce((total, group) => total + group.features.length, 0)
